/**
 * The audio system (DESIGN §13, §15.8): implements the app's `AudioSystem` contract on top of the
 * sound bank, the mix graph, the music player, the ambience and the effects players.
 *
 * Lifecycle: synthesis starts at construction, offline, without an AudioContext. The context is
 * created lazily by `unlock()`, which must run inside a user gesture (iOS starts audio only then;
 * for touches that means a pointerup, touchend or click, not a touch's pointerdown). By default the
 * system also listens for gestures itself and unlocks on the first one, and again after iOS
 * interrupts audio (a call, Siri). Nothing here throws into the game loop: every entry point
 * catches, and without Web Audio every call is a no-op.
 */
import { DEFAULT_LOADOUT, type EngineId, type HornId, type Loadout } from '../contracts/cosmetics';
import type { GameEvent, Settings } from '../contracts/game';
import { DEFAULT_SETTINGS } from '../contracts/game';
import type { AudioEars, AudioListenerState, AudioScene, AudioSystem } from '../contracts/systems';
import { Rng } from '../core/rng';
import { AmbienceLayers } from './ambience';
import { CarLayers } from './car';
import type { MusicStyle } from './composer';
import { MAX_CUES, cuesForEvent, newCue, type Cue } from './eventmap';
import { FOLEY_PACKS, type FoleyId } from './foley';
import { FoleyPlayer } from './foleyplayer';
import { buildMixGraph, type MixGraph } from './graph';
import { ROLL_CALL } from './guests';
import { Intensity } from './intensity';
import { MUSIC_CUE_IDS, PAUSE, SFX_IDS, SFX_MIX, SPEECH_DUCK, STEMS, TITLE_DUCK, dbToGain, volumeToGain, type MusicCueId, type SfxId } from './mix';
import { MusicPlayer } from './music';
import { SmoothParam, duck, glide } from './params';
import { pieceOf } from './score/pieces';
import { Rack } from './score/rack';
import { STOCK, Soundtrack, piecesOf, prepareScene, type NowPlaying, type SceneName } from './score/soundtrack';
import { SfxPlayer } from './sfxplayer';
import { SPRITES, SpriteBank } from './sprites';
import { SoundBank, type BankStats } from './synth/bank';
import type { OfflineContextClass } from './synth/render';
import { TONIC, chimeHarmony, isChordTone, nextChimeMidi, pickVoicing, voicingCandidates, type Chord } from './theory';
import { SpeechPlayer } from './voice';

export type AudioContextClass = new (options?: AudioContextOptions) => AudioContext;

/** 'locked' waits for a gesture; 'suspended' is the app's own suspend(); 'unavailable' has no Web Audio. */
export type AudioState = 'locked' | 'running' | 'suspended' | 'unavailable';

export interface AudioSystemOptions {
  /** Seed for the music and the effects' variations (default fixed: the same soundtrack for all). */
  seed?: number;
  /** Sample rate the bank renders at (default 48000, the usual hardware rate). */
  sampleRate?: number;
  /** Listen for gestures and unlock on the first one, and after interruptions (default true). */
  autoUnlock?: boolean;
  /** Override the AudioContext class (tests); null means none. */
  contextClass?: AudioContextClass | null;
  /** Override the OfflineAudioContext class (tests); null means none. */
  offlineClass?: OfflineContextClass | null;
  /** Use this sound bank instead of synthesising one (offline renders, tests). */
  bank?: SoundBank;
  /**
   * Run on this context instead of creating an AudioContext: an OfflineAudioContext for renders
   * of the real mix, or a fake in tests. It counts as running, `timeSource` is its clock, and no
   * gesture listeners or timers are installed.
   */
  offlineContext?: BaseAudioContext;
  /** The clock for `offlineContext` (s). */
  timeSource?: () => number;
  /** For a film: keep the parts of the mix apart as far as the master (`MixGraph.parts`), and no music before this (audio time). */
  stems?: boolean;
  musicFrom?: number;
  /** Use these workshop sounds, these instruments, this cast instead of fetching them (offline renders share them). */
  sprites?: SpriteBank;
  rack?: Rack;
  voice?: SpeechPlayer;
  /** Fetch the game's sounds and the band while the menu is up (default: unless `sprites` are given). */
  stockUp?: boolean;
}

export interface AudioInfo {
  state: AudioState;
  scene: AudioScene;
  sampleRate: number;
  baseLatency: number;
  chord: string;
  /** What plays: 'adaptive' or a piece of the score, its section, the bar in it. */
  music: NowPlaying;
  bar: number;
  beat: number;
  style: MusicStyle;
  energy: number;
  layers: Record<string, number>;
  voices: number;
  fallCutoff: number;
  /** The car: revs 0–1 (1.15 boosting), the engine's firing frequency (Hz), its gain, the slide. */
  engine: { rpm: number; hz: number; gain: number; slide: number };
  bank: BankStats;
  /** The workshop's packs that have arrived, and the audio held in all (bytes): bank, packs, band, voices. */
  packs: string[];
  memory: number;
  held: Readonly<Record<'bank' | 'packs' | 'band' | 'voices', number>>;
}

/** The audio system the app drives, plus what the sandbox and the shell need besides the contract. */
export interface GameAudio extends AudioSystem {
  readonly bank: SoundBank;
  /** Resolves when every sound has been synthesised; never rejects. */
  readonly ready: Promise<void>;
  readonly state: AudioState;
  readonly context: AudioContext | null;
  readonly graph: MixGraph | null;
  /** The adaptive music, and the director who decides when it plays and when the band does. */
  readonly music: MusicPlayer | null;
  readonly soundtrack: Soundtrack | null;
  /** The cast. Speaks (silently) even without a context: the story runs on its clock. */
  readonly voice: SpeechPlayer;
  readonly sprites: SpriteBank;
  readonly rack: Rack;
  applyLoadout(loadout: Loadout): void;
  horn(): void;
  /** A snapshot for debugging displays (allocates; not for every frame). */
  info(): AudioInfo;
  /** Close the context and stop listening for gestures. */
  dispose(): void;
  /** The same, but whoever lent it a bank, packs, a band or a cast wants them back in one piece. */
  release(): void;
}

export function createAudioSystem(options: AudioSystemOptions = {}): GameAudio {
  return new AudioSystemImpl(options);
}

const SOUND_INDEX = Object.fromEntries([...SFX_IDS, ...MUSIC_CUE_IDS].map((id, i) => [id, i])) as Record<SfxId | MusicCueId, number>;
const GESTURES = ['pointerup', 'touchend', 'click', 'keydown'] as const;
/**
 * How much of the street is heard in each scene, and how much of the car; the music is the
 * soundtrack's business. In pause the scene underneath goes on, muffled, without the car: an engine
 * left running while the world holds still would only drone.
 */
const SCENES: Readonly<Record<SceneName, { street: number; car: number }>> = {
  menu: { street: 0, car: 0 },
  play: { street: 1, car: 1 },
  challenge: { street: 1, car: 1 },
  results: { street: 0.5, car: 0 },
  // A studio, whatever it is painted to look like.
  advert: { street: 0, car: 0 },
  title: { street: 0.25, car: 0.2 },
  dialogue: { street: 0.8, car: 0.5 },
  errand: { street: 1, car: 1 },
  chase: { street: 1, car: 1 },
  sneak: { street: 1, car: 0.8 },
  boss: { street: 0.8, car: 1 },
  float: { street: 1, car: 0.8 },
  moon: { street: 1, car: 0.5 },
  sad: { street: 0.8, car: 0.8 },
  finale: { street: 0.8, car: 0.5 },
  credits: { street: 0, car: 0.5 },
  garage: { street: 0, car: 0 },
};
/** How busy the band is at each energy of the driving (`intensity.ts`): idling, going, flowing, flying. */
const BUSY = [0.3, 0.3, 0.6, 0.85, 1] as const;
/** The band's packs, most wanted first. */
const BAND_PACKS = Object.keys(SPRITES.packs).filter((p) => p.startsWith('band-'));
const OPEN = 20000;
/** A crowd weaker than this is whoever happened to be standing there. */
const CROWD = 0.6;
/** … and so is one this soon after a high five (s): it is the one whose hand it was, and who was next to them. */
const THAT_HAND = 0.4;
/** Progress this soon after the last (s) goes without its bell. */
const COUNTING = 4;

class AudioSystemImpl implements GameAudio {
  readonly bank: SoundBank;
  readonly ready: Promise<void>;
  graph: MixGraph | null = null;
  music: MusicPlayer | null = null;
  soundtrack: Soundtrack | null = null;
  readonly voice: SpeechPlayer;
  readonly sprites: SpriteBank;
  readonly rack: Rack;
  private ctx: BaseAudioContext | null = null;
  private readonly offline: boolean;
  private readonly timeSource: (() => number) | null;
  private readonly stems: boolean;
  private readonly musicFrom: number;

  private readonly ctxClass: AudioContextClass | null;
  private readonly seed: number;
  private readonly autoUnlock: boolean;
  private failed = false;
  private wantRunning = true;
  private armed = false;
  private disposed = false;
  private silent: AudioBuffer | null = null;
  private world: SfxPlayer | null = null;
  private ui: SfxPlayer | null = null;
  private foley: FoleyPlayer | null = null;
  private amb: AmbienceLayers | null = null;
  private car: CarLayers | null = null;
  private fall: SmoothParam | null = null;
  private lift: SmoothParam | null = null;
  private hornId: HornId = DEFAULT_LOADOUT.horn;
  private engineId: EngineId = DEFAULT_LOADOUT.engine;
  private lastMiss = -Infinity;
  private lastFive = -Infinity;
  private lastObjective = -Infinity;
  private readonly intensity = new Intensity();
  private scene: AudioScene = 'menu';
  private beforePause: SceneName = 'menu';
  /** Somebody looks into the garage while the game is paused: what the pause is laid over waits. */
  private visiting = false;
  private musicVolume = DEFAULT_SETTINGS.musicVolume;
  private sfxVolume = DEFAULT_SETTINGS.sfxVolume;
  private readonly listener: AudioListenerState = {
    speed: 0,
    altitude: 0,
    flow: 0,
    flowLevel: 0,
    swinging: false,
    falling: false,
    diving: false,
    wallProximity: 0,
    daylight: 0.5,
    surroundings: 'street',
    grounded: false,
    throttle: 0,
    drift: 0,
    driftLevel: 0,
    boost: 0,
  };
  private clock = 0;
  private fallTime = 0;
  private fallCut = OPEN;
  private lastUpdateWall = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly cues: Cue[] = Array.from({ length: MAX_CUES }, newCue);
  private readonly lastVariant = new Int8Array(SFX_IDS.length).fill(-1);
  /** When each sound last played (audio clock), for the ones with a minimum gap. */
  private readonly lastPlayed = new Float64Array(SFX_IDS.length).fill(-Infinity);
  private readonly rng: Rng;
  private lastChime = -1;
  private readonly tmp = { buffer: null as AudioBuffer | null, rate: 1 };
  private readonly voicing: number[] = [];
  private readonly voicings = new Map<Chord, number[][]>();
  private warnings = 0;
  private readonly onGesture = (): void => void this.unlock();

  constructor(o: AudioSystemOptions) {
    const g = globalThis as unknown as { AudioContext?: AudioContextClass; webkitAudioContext?: AudioContextClass };
    this.ctxClass = o.contextClass === undefined ? (g.AudioContext ?? g.webkitAudioContext ?? null) : o.contextClass;
    this.seed = o.seed ?? 0x5717c4;
    this.autoUnlock = o.autoUnlock ?? true;
    this.rng = new Rng(this.seed ^ 0xe77ec7);
    this.bank = o.bank ?? new SoundBank({ sampleRate: o.sampleRate, seed: this.seed, offline: o.offlineClass });
    if (!o.bank)
      this.bank.onBatch = () => {
        this.amb?.attach();
        this.car?.attach();
      };
    this.ready = this.bank.ready;
    this.voice = o.voice ?? new SpeechPlayer({ offlineClass: o.offlineClass });
    this.voice.onLine = (id) => {
      if (this.isRunning()) this.soundtrack?.speaking(id, this.now());
    };
    this.voice.onRelease = () => {
      // The game goes on after a pause. A story tells nobody which scene it was in: it has not changed.
      if (this.scene === 'pause' || this.visiting) this.setScene(this.beforePause);
    };
    this.sprites = o.sprites ?? new SpriteBank({ offlineClass: o.offlineClass });
    this.sprites.onPack = (name) => this.onPack(name);
    // Without packs to fetch there is no band either (tests, mostly).
    this.rack = o.rack ?? new Rack({ offlineClass: o.offlineClass, fetch: o.sprites ? null : undefined });
    // The menu first: the workshop's sounds are fetched when the bank has stopped working.
    if (o.stockUp ?? !o.sprites) void this.ready.then(() => this.stockUp());
    this.offline = !!o.offlineContext;
    this.timeSource = o.timeSource ?? null;
    this.stems = o.stems ?? false;
    this.musicFrom = o.musicFrom ?? -Infinity;
    if (o.offlineContext) {
      this.ctx = o.offlineContext;
      this.build(o.offlineContext);
    } else if (!this.ctxClass) this.failed = true;
    else this.arm();
  }

  get context(): AudioContext | null {
    return this.offline ? null : (this.ctx as AudioContext | null);
  }

  get state(): AudioState {
    if (this.failed) return 'unavailable';
    if (this.offline) return 'running';
    const ctx = this.ctx;
    if (!ctx) return 'locked';
    if (ctx.state === 'running') return 'running';
    return this.wantRunning ? 'locked' : 'suspended';
  }

  // -------------------------------------------------------------------------------------------
  // AudioSystem

  unlock(): Promise<void> {
    try {
      if (this.disposed || this.offline) return Promise.resolve();
      this.wantRunning = true;
      if (!this.ctx && !this.failed) this.createContext();
      const ctx = this.ctx as AudioContext | null;
      if (!ctx) return Promise.resolve();
      // iOS: a buffer started inside the gesture is what actually opens the output.
      const src = ctx.createBufferSource();
      src.buffer = this.silent ??= ctx.createBuffer(1, 1, ctx.sampleRate);
      src.connect(ctx.destination);
      src.start(0);
      if (ctx.state === 'running') {
        this.onRunning();
        return Promise.resolve();
      }
      return new Promise<void>((resolve) => {
        let settled = false;
        const done = (): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timeout);
          if (ctx.state === 'running') this.onRunning();
          resolve();
        };
        const timeout = setTimeout(done, 1500);
        ctx.resume().then(done, done);
      });
    } catch (e) {
      this.warn(e);
      return Promise.resolve();
    }
  }

  applySettings(s: Settings): void {
    try {
      this.musicVolume = s.musicVolume;
      this.sfxVolume = s.sfxVolume;
      this.voice.setVolume(s.voiceVolume);
      const g = this.graph;
      if (!g) return;
      const now = this.now();
      glide(g.musicVolume.gain, volumeToGain(s.musicVolume), now, 0.05);
      glide(g.sfxVolume.gain, volumeToGain(s.sfxVolume), now, 0.05);
      glide(g.uiVolume.gain, volumeToGain(s.sfxVolume), now, 0.05);
    } catch (e) {
      this.warn(e);
    }
  }

  setScene(scene: AudioScene): void {
    try {
      // A second title right after another starts over; every other scene goes on.
      if (scene === this.scene && scene !== 'title') return;
      const prev = this.scene;
      if (scene === 'pause') {
        if (this.visiting) this.soundtrack?.setScene(this.beforePause, this.now());
        else this.beforePause = prev as SceneName;
      }
      this.visiting = scene === 'garage' && prev === 'pause';
      if (this.visiting && this.soundtrack) this.beforePause = this.soundtrack.lasting;
      this.scene = scene;
      this.applyScene(prev);
    } catch (e) {
      this.warn(e);
    }
  }

  applyLoadout(l: Loadout): void {
    try {
      this.hornId = l.horn;
      this.engineId = l.engine;
      const get = (): void => {
        void this.sprites.load(`horn-${this.hornId}`);
        if (this.engineId !== 'petrol') void this.sprites.load(`engine-${this.engineId}`);
      };
      // Not while the menu is still being made; and once more round in case it changed since.
      if (this.bank.loaded.size) get();
      else void this.ready.then(get);
      this.fitEngine();
    } catch (e) {
      this.warn(e);
    }
  }

  horn(): void {
    try {
      if (this.graph && this.isRunning()) this.soundHorn(this.now(), 0);
    } catch (e) {
      this.warn(e);
    }
  }

  onEvent(e: GameEvent): void {
    try {
      if (e.type === 'missionStart') this.soundtrack?.mission(e.id);
      if (!this.graph || !this.isRunning()) return;
      // On the way home the car has no arms: there is nothing to miss with.
      if (e.type === 'lineFizzled' && this.soundtrack?.current === 'sad') return;
      const now = this.now();
      let few = false;
      if (e.type === 'highFive') this.lastFive = now;
      else if (e.type === 'objective') {
        // A count that goes up with every hand: the hands are the sound of it.
        const counting = now - this.lastObjective < COUNTING;
        this.lastObjective = now;
        if (counting) return;
      } else if (e.type === 'cue' && e.position && e.strength !== undefined) few = e.strength < CROWD || now - this.lastFive < THAT_HAND;
      const n = cuesForEvent(e, this.cues, few);
      for (let i = 0; i < n; i++) this.cue(this.cues[i]);
    } catch (err) {
      this.warn(err);
    }
  }

  update(dt: number, s: AudioListenerState, ears?: AudioEars | null): void {
    try {
      const l = this.listener;
      l.speed = s.speed;
      l.altitude = s.altitude;
      l.flow = s.flow;
      l.flowLevel = s.flowLevel;
      l.swinging = s.swinging;
      l.falling = s.falling;
      l.diving = s.diving;
      l.wallProximity = s.wallProximity;
      l.daylight = s.daylight;
      l.surroundings = s.surroundings;
      l.grounded = s.grounded;
      l.throttle = s.throttle;
      l.drift = s.drift;
      l.driftLevel = s.driftLevel;
      l.boost = s.boost;
      l.crowd = s.crowd;
      l.traffic = s.traffic;
      l.lift = s.lift;
      this.foley?.hear(ears);
      const step = dt > 0 ? (dt < 0.25 ? dt : 0.25) : 0;
      this.clock += step;
      this.lastUpdateWall = wallClock();
      this.voice.update();
      if (!this.graph || !this.isRunning()) return;
      const now = this.now();
      this.tickMusic(now);
      // A long fall closes a low-pass over the music; catching a line throws it open.
      if (l.falling && !l.swinging) this.fallTime += step;
      else this.fallTime = 0;
      const target = this.fallTime < 0.8 ? OPEN : Math.max(320, OPEN * Math.pow(2, -(this.fallTime - 0.8) * 2.4));
      const k = target > this.fallCut ? Math.min(1, step * 12) : Math.min(1, step * 5);
      this.fallCut = Math.exp(Math.log(this.fallCut) + (Math.log(target) - Math.log(this.fallCut)) * k);
      this.fall?.set(this.fallCut, now, this.clock);
      // The Moon leaning in takes the street's edges away: at her full pull only what is low is left.
      const lift = Math.min(1, Math.max(0, l.lift ?? 0));
      this.lift?.set(OPEN * Math.pow(0.1, lift), now, this.clock);
      const around = SCENES[this.soundtrack?.current ?? this.under()];
      this.amb?.update(step, l, now, this.clock, around.street);
      this.car?.update(step, l, now, this.clock, this.scene === 'pause' ? 0 : around.car);
    } catch (e) {
      this.warn(e);
    }
  }

  suspend(): void {
    try {
      this.wantRunning = false;
      this.voice.sleep(true);
      const ctx = this.context;
      if (ctx && ctx.state === 'running') ctx.suspend().catch(noop);
    } catch (e) {
      this.warn(e);
    }
  }

  resume(): void {
    try {
      this.wantRunning = true;
      this.voice.sleep(false);
      const ctx = this.context;
      if (!ctx || ctx.state === 'running') return;
      // Outside a gesture iOS may refuse; then the next gesture unlocks.
      this.arm();
      ctx.resume().catch(noop);
    } catch (e) {
      this.warn(e);
    }
  }

  // -------------------------------------------------------------------------------------------
  // Extras

  info(): AudioInfo {
    const ctx = this.ctx;
    const now = ctx ? this.now() : 0;
    const pos = this.music?.position(now) ?? { bar: 0, beat: 0 };
    const layers: Record<string, number> = {};
    for (const s of STEMS) layers[s] = this.music?.target(s) ?? 0;
    const held = { bank: this.bank.stats.bytes, packs: this.sprites.memory, band: this.rack.memory, voices: this.voice.memory.bytes };
    return {
      state: this.state,
      scene: this.scene,
      sampleRate: ctx?.sampleRate ?? 0,
      baseLatency: (ctx as AudioContext | null)?.baseLatency ?? 0,
      chord: this.chordAt(now).name,
      music: this.soundtrack?.playing(now) ?? { music: '', section: 0, bar: 0 },
      bar: pos.bar,
      beat: pos.beat,
      style: this.music?.composer.currentStyle ?? 'menu',
      energy: this.intensity.energy,
      layers,
      voices: (this.world?.active(now) ?? 0) + (this.ui?.active(now) ?? 0),
      fallCutoff: Math.round(this.fallCut),
      engine: {
        rpm: round(this.car?.model.rpm ?? 0, 3),
        hz: round(this.car?.model.engineHz ?? 0, 1),
        gain: round(this.car?.model.engineGain ?? 0, 4),
        slide: round(this.car?.model.slide ?? 0, 3),
      },
      bank: this.bank.stats,
      packs: this.sprites.held,
      memory: held.bank + held.packs + held.band + held.voices,
      held,
    };
  }

  dispose(): void {
    this.release();
    this.sprites.dispose();
    this.rack.dispose();
  }

  release(): void {
    this.disposed = true;
    this.disarm();
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
    this.context?.close().catch(noop);
    this.ctx = null;
    this.graph = null;
  }

  // -------------------------------------------------------------------------------------------

  private createContext(): void {
    const C = this.ctxClass;
    if (!C) {
      this.failed = true;
      return;
    }
    let ctx: AudioContext;
    try {
      ctx = new C({ latencyHint: 'interactive' });
    } catch {
      try {
        ctx = new C();
      } catch (e) {
        this.failed = true;
        this.warn(e);
        return;
      }
    }
    this.ctx = ctx;
    ctx.onstatechange = () => this.onStateChange();
    try {
      this.build(ctx);
    } catch (e) {
      this.warn(e);
      this.failed = true;
      this.graph = null;
      ctx.close().catch(noop);
      this.ctx = null;
    }
  }

  private build(ctx: BaseAudioContext): void {
    const g = buildMixGraph(ctx, ctx.destination, {
      musicIR: this.bank.impulse('hall', ctx.sampleRate),
      streetIR: this.bank.impulse('street', ctx.sampleRate),
      musicVolume: volumeToGain(this.musicVolume),
      sfxVolume: volumeToGain(this.sfxVolume),
      stems: this.stems,
    });
    this.graph = g;
    // The adaptive music has faders of its own: the band takes its place in the story.
    const out = ctx.createGain();
    out.connect(g.music);
    const send = ctx.createGain();
    send.connect(g.musicSend);
    this.music = new MusicPlayer(ctx, out, send, this.bank, this.seed, 'menu', this.rack);
    this.soundtrack = new Soundtrack(ctx, g.music, g.musicSend, g.music.gain, this.music, [out.gain, send.gain], this.rack, this.seed, this.under());
    if (this.offline) this.soundtrack.ahead = 0;
    this.soundtrack.from = this.musicFrom;
    this.world = new SfxPlayer(ctx, g.world, g.worldSend, 40, 28);
    this.ui = new SfxPlayer(ctx, g.ui, null, 12, 9);
    this.foley = new FoleyPlayer(ctx, this.world, this.ui, this.sprites, this.seed);
    this.amb = new AmbienceLayers(ctx, g.ambience, this.bank, this.seed);
    // The car is on the effects bus (dry, close): the effects volume and pause apply to it.
    this.car = new CarLayers(ctx, g.car, this.bank, this.seed);
    this.fall = new SmoothParam(g.musicFall.frequency, 0.03, 0.03, 0.03, 5);
    this.lift = new SmoothParam(g.worldLift.frequency, 0.3, 0.05, 0.03, 5);
    for (const name of this.sprites.held) this.onPack(name);
    this.voice.attach(ctx, g, () => this.now(), () => this.isRunning());
    this.applyScene(this.scene, true);
    // Keeps the music scheduled when the game loop stops calling update() (a stall, a menu that
    // does not tick). update() itself does the scheduling whenever it runs.
    if (!this.offline) this.timer = setInterval(() => this.idlePump(), 50);
  }

  /**
   * Fetch everything the game plays, in the order it is likely to be missed: the titles' slams, which
   * come unannounced; the commercial the story opens with; what the player does; the rest of the band;
   * and then the first scenes there are. All of it before anybody has touched the screen, if they give
   * us the time: the story begins with the touch.
   */
  private async stockUp(): Promise<void> {
    if (this.disposed) return;
    for (const name of STOCK) await this.rack.prepare(pieceOf(name), true);
    await this.rack.fetchAll([...new Set(piecesOf('advert').flatMap((name) => pieceOf(name).packs))]);
    await this.sprites.loadAll([...FOLEY_PACKS, `horn-${this.hornId}`]);
    // Whoever of the band sits in with the music that is always there.
    await this.rack.prepare(ROLL_CALL, true);
    await this.rack.fetchAll(BAND_PACKS);
    for (const scene of ['advert', 'dialogue'] as const) if (!this.disposed) await prepareScene(this.rack, scene);
  }

  /** A pack of the workshop's has arrived (or the graph has, after it). */
  private onPack(name: string): void {
    if (!this.graph || !this.ctx) return;
    if (name === 'street') {
      const b = this.sprites.buffer(this.ctx, 'murmur', 0);
      if (b) this.amb?.setMurmur(b);
      // It plays for good from here on: nobody needs the pack again.
      if (b && !this.offline) this.sprites.drop('street');
    }
    if (name.startsWith('engine-')) this.fitEngine();
  }

  private fitEngine(): void {
    if (!this.ctx || !this.car) return;
    const id = this.engineId;
    const loop = id === 'petrol' ? null : this.sprites.buffer(this.ctx, `engine-${id}`, 0);
    // Until its loop is here, the engine it had runs on.
    if (loop || id === 'petrol') this.car.setEngine(id, loop, this.now());
  }

  private soundHorn(now: number, gainDb: number): void {
    const id: FoleyId = `horn-${this.hornId}`;
    if (this.sprites.has(id)) this.foley?.play(id, now, gainDb);
    else this.playSfx('horn', gainDb + 4, 0, 1, 0, now);
  }

  /** The audio clock's present. */
  private now(): number {
    return this.timeSource ? this.timeSource() : this.ctx!.currentTime;
  }

  private isRunning(): boolean {
    return this.offline || this.ctx?.state === 'running';
  }

  private applyScene(prev: AudioScene, initial = false): void {
    const g = this.graph;
    if (!g) return;
    const now = this.now();
    if (this.scene !== 'pause') this.soundtrack?.setScene(this.scene, now);
    this.voice.makeRoom(this.scene === 'title' ? TITLE_DUCK : SPEECH_DUCK);
    const paused = this.scene === 'pause';
    if (paused || prev === 'pause' || initial) {
      const tc = paused ? 0.1 : 0.15;
      glide(g.musicScene.gain, paused ? dbToGain(PAUSE.musicDb) : 1, now, tc);
      glide(g.musicPause.frequency, paused ? PAUSE.musicCutoff : OPEN, now, tc);
      glide(g.worldScene.gain, paused ? dbToGain(PAUSE.worldDb) : 1, now, tc);
      glide(g.worldPause.frequency, paused ? PAUSE.worldCutoff : OPEN, now, tc);
    }
    this.tickMusic(now);
  }

  /** The scene, or the one the pause is laid over. */
  private under(scene: AudioScene = this.scene): SceneName {
    return scene === 'pause' ? this.beforePause : scene;
  }

  /** Start the music if it has not started, update its layers, schedule what is due. */
  private tickMusic(now: number): void {
    const { music, soundtrack } = this;
    if (!music || !soundtrack || !this.isRunning()) return;
    soundtrack.begin(now);
    if (this.intensity.update(soundtrack.style, this.listener, this.clock)) music.setTargets(this.intensity.targets, now);
    music.energy = this.intensity.energy;
    soundtrack.drive(BUSY[this.intensity.energy] ?? 1, now);
    soundtrack.pump(now);
  }

  /** What anything that has to be in tune is in tune with. */
  private chordAt(t: number): Chord {
    return this.soundtrack?.chordAt(t) ?? TONIC;
  }

  private idlePump(): void {
    try {
      if (wallClock() - this.lastUpdateWall < 120) return;
      if (this.isRunning()) this.tickMusic(this.now());
    } catch (e) {
      this.warn(e);
    }
  }

  private onRunning(): void {
    this.disarm();
    if (this.ctx) this.tickMusic(this.now());
  }

  private onStateChange(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (ctx.state === 'running') this.onRunning();
    else if (this.wantRunning) this.arm();
  }

  private arm(): void {
    if (this.armed || !this.autoUnlock || this.disposed || typeof window === 'undefined') return;
    for (const t of GESTURES) window.addEventListener(t, this.onGesture, { capture: true, passive: true });
    this.armed = true;
  }

  private disarm(): void {
    if (!this.armed || typeof window === 'undefined') return;
    for (const t of GESTURES) window.removeEventListener(t, this.onGesture, { capture: true });
    this.armed = false;
  }

  // -------------------------------------------------------------------------------------------
  // Cues

  private cue(c: Cue): void {
    const now = this.now();
    switch (c.kind) {
      case 'sfx':
        this.playSfx(c.sfx, c.gainDb, c.pan, c.rate, c.delay, now);
        return;
      case 'music':
        if (c.music === 'chime') this.chime(c.value, now);
        else if (c.music === 'spark') this.spark(c.value, c.gainDb, c.delay, now);
        else if (c.music === 'sweet') this.sweet(now);
        else this.ringChord(c.value, now);
        return;
      case 'foley':
        this.foley?.play(c.foley, now, c.gainDb, c.pan, c.position, c.rate, c.delay, c.take, c.clear);
        return;
      case 'honk':
        this.foley?.honk(c.value, this.chordAt(now + c.delay), now, c.gainDb, c.position, c.delay);
        return;
      case 'horn':
        // At a near miss, but never twice in ten seconds: a joke told once.
        if (now - this.lastMiss < SFX_MIX.horn.minGap) return;
        this.lastMiss = now;
        this.soundHorn(now, -5);
        return;
      case 'hush':
        if (!this.graph) return;
        // The longer the silence, the slower the world comes back.
        duck(this.graph.musicDuck.gain, now, dbToGain(c.value), c.hold, 0.03, c.hold * 1.4);
        duck(this.graph.worldHush.gain, now, dbToGain(c.value), c.hold, 0.03, c.hold * 1.4);
        return;
      case 'gust':
        this.amb?.gust(c.value, now);
        return;
      case 'musicAction':
        this.act(c, now);
        return;
    }
  }

  /** What a cue does to the soundtrack. */
  private act(c: Cue, now: number): void {
    const s = this.soundtrack;
    switch (c.action) {
      case 'accent':
        this.music?.accent();
        return;
      case 'resolve':
        this.music?.resolve();
        return;
      case 'duck':
        if (this.graph) duck(this.graph.musicDuck.gain, now, dbToGain(c.value), c.hold);
        return;
      case 'derail':
        s?.pop(now);
        return;
      case 'cut':
        s?.cut(now);
        return;
      case 'slam':
        s?.slam(c.value, now);
        return;
      case 'answer':
        s?.answer(now);
        return;
      case 'titleOut':
        s?.titleOut(now);
        return;
      case 'five':
        s?.giantFive(now);
        return;
      case 'cheer':
        s?.cheer(now);
        return;
      case 'none':
        return;
    }
  }

  private playSfx(id: SfxId, gainDb: number, pan: number, rate: number, delay: number, now: number): void {
    const bufs = this.bank.sfx.get(id);
    if (!bufs || bufs.length === 0) return;
    const idx = SOUND_INDEX[id];
    const mix = SFX_MIX[id];
    if (mix.minGap > 0) {
      if (now - this.lastPlayed[idx] < mix.minGap) return;
      this.lastPlayed[idx] = now;
    }
    const n = bufs.length;
    // A different variation from last time.
    let v = 0;
    if (n > 1) {
      v = Math.floor(this.rng.next() * (n - 1));
      if (v >= this.lastVariant[idx]) v++;
      if (v >= n) v = 0;
    }
    this.lastVariant[idx] = v;
    const r = rate * (1 + (this.rng.next() * 2 - 1) * mix.jitter);
    const player = mix.group === 'ui' ? this.ui : this.world;
    player?.play(idx, bufs[v], now, now + delay, dbToGain(mix.gainDb + gainDb), pan, r, mix.verb, mix.priority, mix.maxVoices);
  }

  private bell(id: MusicCueId, family: 'bell' | 'keysLong', midi: number, vel: number, delay: number, pan: number, now: number): void {
    if (!this.bank.note(family, midi, this.tmp) || !this.tmp.buffer) return;
    const mix = SFX_MIX[id];
    this.world?.play(SOUND_INDEX[id], this.tmp.buffer, now, now + delay, dbToGain(mix.gainDb) * vel, pan, this.tmp.rate, mix.verb, mix.priority, mix.maxVoices);
  }

  /** The perfect-release chime: on the current chord, one step higher per perfect in a row. */
  private chime(streak: number, now: number): void {
    const chord = this.chordAt(now);
    const midi = nextChimeMidi(chord, streak, streak <= 1 ? -1 : this.lastChime);
    this.lastChime = midi;
    this.bell('chime', 'bell', midi, 1, 0, 0.15, now);
    this.bell('chime', 'bell', chimeHarmony(chord, midi), 0.5, 0.012, -0.15, now);
    if (streak >= 4) this.bell('chime', 'bell', midi + 12, 0.25, 0.024, 0, now);
  }

  /** Time to let go: one soft note of the current chord, under where the chime answers it. */
  private sweet(now: number): void {
    const chord = this.chordAt(now);
    let m = 74;
    while (m < 86 && !isChordTone(chord, m)) m++;
    this.bell('sweet', 'bell', m, 1, 0, 0, now);
  }

  /** A spark: a quick arpeggio up the current chord; the last spark runs further. */
  private spark(value: number, gainDb: number, delay: number, now: number): void {
    const chord = this.chordAt(now + delay);
    const count = value >= 2 ? 7 : 4;
    const vel = dbToGain(gainDb);
    let m = 79;
    for (let i = 0; i < count && m <= 100; m++) {
      if (!isChordTone(chord, m)) continue;
      this.bell('spark', 'bell', m, vel * (0.75 + (0.25 * i) / count), delay + i * 0.055, i % 2 ? 0.2 : -0.2, now);
      i++;
    }
  }

  /** A ring: the current chord as a bright stab; the last ring lands on the tonic. */
  private ringChord(value: number, now: number): void {
    const chord = value >= 2 ? TONIC : (this.chordAt(now));
    let cands = this.voicings.get(chord);
    if (!cands) this.voicings.set(chord, (cands = voicingCandidates(chord, 4, 62, 79)));
    pickVoicing(cands, null, 70, this.voicing);
    for (let i = 0; i < this.voicing.length; i++) this.bell('ringChord', 'keysLong', this.voicing[i], 0.9, 0.03, (i - 1.5) * 0.15, now);
    const top = this.voicing[this.voicing.length - 1] + 12;
    this.bell('ringChord', 'bell', top, 0.6, 0.03, 0, now);
    if (value >= 2) this.bell('ringChord', 'bell', 93, 0.5, 0.12, 0.2, now);
  }

  private warn(e: unknown): void {
    if (this.warnings++ < 5) console.warn('[audio]', e instanceof Error ? e.message : e);
  }
}

function noop(): void {}

function round(x: number, digits: number): number {
  const f = Math.pow(10, digits);
  return Math.round(x * f) / f;
}

function wallClock(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}
