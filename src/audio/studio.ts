/**
 * Offline renders through the production code, for measuring and for listening later (the sandbox
 * and the harness use these; the game does not). Each render builds the real mix graph and the real
 * audio system on an OfflineAudioContext with a simulated clock, drives it as the game would, and
 * returns the channels.
 */
import { DEFAULT_SETTINGS, type GameEvent } from '../contracts/game';
import type { AudioListenerState, AudioScene } from '../contracts/systems';
import { CarLayers, type CarLayer } from './car';
import type { MusicStyle } from './composer';
import { buildMixGraph } from './graph';
import { SFX_MIX, STEMS, dbToGain, volumeToGain, type SfxId, type Stem } from './mix';
import { MusicPlayer } from './music';
import type { Rack } from './score/rack';
import { SfxPlayer } from './sfxplayer';
import type { SpriteBank } from './sprites';
import type { SoundBank } from './synth/bank';
import { offlineContextClass, renderContext } from './synth/render';
import { createAudioSystem } from './system';

export interface Render {
  channels: Float32Array[];
  sampleRate: number;
}

export function listenerState(over: Partial<AudioListenerState> = {}): AudioListenerState {
  return {
    speed: 0,
    altitude: 2,
    flow: 0,
    flowLevel: 0,
    swinging: false,
    falling: false,
    diving: false,
    wallProximity: 0,
    daylight: 0.6,
    surroundings: 'street',
    grounded: false,
    throttle: 0,
    drift: 0,
    driftLevel: 0,
    boost: 0,
    ...over,
  };
}

async function finish(ctx: OfflineAudioContext): Promise<Render> {
  const b = await renderContext(ctx);
  const channels: Float32Array[] = [];
  for (let c = 0; c < b.numberOfChannels; c++) channels.push(b.getChannelData(c).slice());
  return { channels, sampleRate: b.sampleRate };
}

/**
 * One effect variation through the whole chain (bus, reverb, master) at the default settings. It
 * plays one second in, once the master's compressors have settled (a fresh DynamicsCompressorNode
 * starts out clamping), and the render returned starts just before it.
 */
export async function renderEffectInMix(bank: SoundBank, id: SfxId, variant: number, sampleRate = 48000): Promise<Render> {
  const C = offlineContextClass()!;
  const buf = bank.sfx.get(id)![variant];
  const settle = 1;
  const ctx = new C(2, Math.ceil((settle + buf.duration + 1.3) * sampleRate), sampleRate);
  const g = buildMixGraph(ctx, ctx.destination, {
    musicIR: bank.impulse('hall', sampleRate),
    streetIR: bank.impulse('street', sampleRate),
    musicVolume: volumeToGain(DEFAULT_SETTINGS.musicVolume),
    sfxVolume: volumeToGain(DEFAULT_SETTINGS.sfxVolume),
  });
  const mix = SFX_MIX[id];
  const ui = mix.group === 'ui';
  const p = new SfxPlayer(ctx, ui ? g.ui : g.world, ui ? null : g.worldSend, 2, 2);
  p.play(0, buf, 0, settle, dbToGain(mix.gainDb), 0, 1, mix.verb, mix.priority, mix.maxVoices);
  const r = await finish(ctx);
  const from = Math.floor((settle - 0.02) * sampleRate);
  return { sampleRate, channels: r.channels.map((c) => c.slice(from)) };
}

/**
 * Each stem of the soundtrack on its own, at the flow-3 arrangement (or another style), through
 * the music bus and the master: for balancing the stems against each other.
 */
export async function renderStem(bank: SoundBank, stem: Stem, seconds: number, style: MusicStyle = 'play', sampleRate = 44100, rack: Rack | null = null): Promise<Render> {
  const C = offlineContextClass()!;
  const ctx = new C(2, Math.ceil(seconds * sampleRate), sampleRate);
  const g = buildMixGraph(ctx, ctx.destination, {
    musicIR: bank.impulse('hall', sampleRate),
    streetIR: bank.impulse('street', sampleRate),
    musicVolume: volumeToGain(DEFAULT_SETTINGS.musicVolume),
    sfxVolume: 0,
  });
  const m = new MusicPlayer(ctx, g.music, g.musicSend, bank, 0x5717c4, style, rack);
  m.energy = style === 'menu' ? 0 : 4;
  const targets = STEMS.map((s) => (s === stem ? 1 : 0));
  m.setTargets(targets, 0);
  m.start(0.05);
  for (let t = 0; t < seconds - 0.35; t += 0.05) m.pump(t);
  return finish(ctx);
}

export interface CarRenderOptions {
  seconds: number;
  /** The listener (grounded by default). */
  state?: Partial<AudioListenerState>;
  /** Called every frame to vary the state. */
  drive?: (t: number, s: AudioListenerState) => void;
  /** The scene's car level over time (1: play, 0: menu, pause, results); 1 throughout by default. */
  level?: (t: number) => number;
  /** Only these layers (all by default). */
  solo?: readonly CarLayer[];
  sampleRate?: number;
}

/**
 * The car's layers alone (engine, roar, tyres, sparks) through the effects bus and the master at
 * the default settings, updated at 60 Hz like the game: for their levels, pitch and silences.
 */
export async function renderCar(bank: SoundBank, o: CarRenderOptions): Promise<Render> {
  const C = offlineContextClass()!;
  const sr = o.sampleRate ?? 44100;
  const ctx = new C(2, Math.ceil(o.seconds * sr), sr);
  const g = buildMixGraph(ctx, ctx.destination, {
    musicIR: null,
    streetIR: bank.impulse('street', sr),
    musicVolume: 0,
    sfxVolume: volumeToGain(DEFAULT_SETTINGS.sfxVolume),
  });
  const car = new CarLayers(ctx, g.world, bank, 0x5717c4);
  if (o.solo) for (const k of Object.keys(car.model.levels) as CarLayer[]) if (!o.solo.includes(k)) car.model.levels[k] = 0;
  const s = listenerState({ grounded: true, ...o.state });
  const dt = 1 / 60;
  for (let f = 0; f * dt < o.seconds - 0.05; f++) {
    const t = f * dt;
    o.drive?.(t, s);
    car.update(dt, s, t, t, o.level ? o.level(t) : 1);
  }
  return finish(ctx);
}

/** The wind and ambience alone (no music, no effects) in a given state, for their levels. */
export function renderAmbience(bank: SoundBank, state: Partial<AudioListenerState>, seconds: number): Promise<Render> {
  return renderSession(bank, { scene: 'play', state, seconds, musicVolume: 0 });
}

export interface Scripted {
  /** Seconds into the render. */
  at: number;
  event?: GameEvent;
  scene?: AudioScene;
  state?: Partial<AudioListenerState>;
}

/** The workshop's sounds and the band's instruments, unpacked. A render cannot wait for them: without, neither is heard. */
export interface Lent {
  sprites: SpriteBank;
  rack: Rack;
}

export interface SessionOptions {
  seconds: number;
  scene: AudioScene;
  state?: Partial<AudioListenerState>;
  /** Called every frame to vary the state (a scripted run). */
  drive?: (t: number, s: AudioListenerState) => void;
  script?: Scripted[];
  musicVolume?: number;
  sfxVolume?: number;
  sampleRate?: number;
  seed?: number;
  lent?: Lent;
}

/**
 * A whole session through the real audio system at 60 updates per second: the soundtrack, the
 * wind and ambience, and any scripted events, scene changes and state changes.
 */
export async function renderSession(bank: SoundBank, o: SessionOptions): Promise<Render> {
  const C = offlineContextClass()!;
  const sr = o.sampleRate ?? 44100;
  const ctx = new C(2, Math.ceil(o.seconds * sr), sr);
  let clock = 0;
  const audio = createAudioSystem({ offlineContext: ctx, timeSource: () => clock, bank, seed: o.seed, autoUnlock: false, stockUp: false, ...o.lent });
  audio.applySettings({
    ...DEFAULT_SETTINGS,
    musicVolume: o.musicVolume ?? DEFAULT_SETTINGS.musicVolume,
    sfxVolume: o.sfxVolume ?? DEFAULT_SETTINGS.sfxVolume,
  });
  audio.setScene(o.scene);
  const s = listenerState(o.state);
  const script = [...(o.script ?? [])].sort((a, b) => a.at - b.at);
  let next = 0;
  const dt = 1 / 60;
  // Schedule up to the lookahead past the end, then stop: the tail renders on its own.
  for (let f = 0; clock < o.seconds - 0.35; f++) {
    clock = f * dt;
    while (next < script.length && script[next].at <= clock) {
      const e = script[next++];
      if (e.scene) audio.setScene(e.scene);
      if (e.state) Object.assign(s, e.state);
      if (e.event) audio.onEvent(e.event);
    }
    o.drive?.(clock, s);
    audio.update(dt, s);
  }
  return finish(ctx);
}

/** The listening and measuring presets for the soundtrack (DESIGN §13.2's table). */
export const MUSIC_PRESETS: Readonly<Record<string, Omit<SessionOptions, 'seconds'>>> = {
  menu: { scene: 'menu' },
  calm: { scene: 'play', state: { speed: 6 } },
  swinging: { scene: 'play', state: { speed: 28, swinging: true, flowLevel: 1, flow: 40 } },
  flow2: { scene: 'play', state: { speed: 32, swinging: true, flowLevel: 2, flow: 70 } },
  flow3: { scene: 'play', state: { speed: 38, swinging: true, flowLevel: 3, flow: 95 } },
  challenge: { scene: 'challenge', state: { speed: 30, swinging: true, flowLevel: 2, flow: 70 } },
  results: { scene: 'results' },
  pause: { scene: 'play', state: { speed: 30, swinging: true, flowLevel: 3, flow: 95 }, script: [{ at: 0, scene: 'pause' }] },
  // A cycle of long falls: the filter closes for four seconds, then a line catches and it opens.
  fall: {
    scene: 'play',
    state: { speed: 30, flowLevel: 3, flow: 95 },
    drive: (t, s) => {
      const phase = t % 8;
      const falling = phase >= 2 && phase < 6.5;
      s.falling = falling;
      s.swinging = !falling;
      s.speed = falling ? 20 + (phase - 2) * 7 : 30;
    },
  },
};

/** Music only (no wind or ambience): the session with effects and ambience muted. */
export function renderMusic(bank: SoundBank, preset: string, seconds: number, lent?: Lent, sampleRate = 44100): Promise<Render> {
  const p = MUSIC_PRESETS[preset];
  return renderSession(bank, { ...p, seconds, sampleRate, sfxVolume: 0, lent });
}

/**
 * About twenty-four seconds of driving: idling, pulling away, a drift charged to purple and its
 * mini-turbo, a hop, an arm shot and a swing, a hard landing, a shorter drift the other way, a
 * crash, and rolling to a stop. For listening to the car and for the bench's "drive" autoplay.
 */
export function driveScript(): { script: Scripted[]; drive: (t: number, s: AudioListenerState) => void; seconds: number } {
  const v = { x: 0, y: 0, z: 0 };
  const script: Scripted[] = [{ at: 0, scene: 'play' }];
  const at = (t: number, event: GameEvent): void => void script.push({ at: t, event });
  // A purple drift round a left turn and its boost, an orange one round a right turn and its boost.
  at(4, { type: 'driftStart', side: 'left' });
  at(4.55, { type: 'driftLevel', level: 1 });
  at(5.2, { type: 'driftLevel', level: 2 });
  at(6, { type: 'driftLevel', level: 3 });
  at(6.4, { type: 'driftEnd', level: 3 });
  at(6.4, { type: 'boost', level: 3, duration: 1.4 });
  at(9, { type: 'leap' });
  at(9.6, { type: 'landed', impact: 5, surface: 'ground', roll: false });
  at(12, { type: 'lineFired', hand: 'right', target: v });
  at(12.1, { type: 'lineAttached', hand: 'right', point: v, surface: 'wall' });
  at(14.5, { type: 'lineReleased', hand: 'right', quality: 1, perfect: true, boost: 4, streak: 1 });
  at(15.4, { type: 'landed', impact: 13, surface: 'ground', roll: false });
  at(17, { type: 'driftStart', side: 'right' });
  at(17.55, { type: 'driftLevel', level: 1 });
  at(18.2, { type: 'driftLevel', level: 2 });
  at(18.5, { type: 'driftEnd', level: 2 });
  at(18.5, { type: 'boost', level: 2, duration: 0.9 });
  at(20.5, { type: 'stumble' });
  // The tyres' texture: a footstep per 1.2 + 0.1·v metres on the ground, as the simulation counts.
  const speedAt = (t: number): number =>
    t < 1 ? 0 : t < 2.2 ? (t - 1) * 17.5 : t < 6.4 ? 21 : t < 7.8 ? 21 + 8 * Math.min(1, (t - 6.4) * 4) : t < 9 ? 29 - (t - 7.8) * 6.6 : t < 12 ? 21 : t < 15.4 ? 30 : t < 16.6 ? 12 + (t - 15.4) * 7.5 : t < 18.5 ? 21 : t < 19.4 ? 27 : t < 20.5 ? 21 : Math.max(0, 6 - (t - 20.5) * 3);
  const grounded = (t: number): boolean => !(t >= 9 && t < 9.6) && !(t >= 12.1 && t < 15.4);
  for (let t = 1.2, foot = 0; t < 23; foot ^= 1) {
    const sp = speedAt(t);
    if (grounded(t) && sp > 0.5) at(t, { type: 'footstep', foot: foot ? 'right' : 'left', surface: t > 16 && t < 20.5 ? 'roof' : 'ground', speed: sp });
    t += sp > 0.5 ? (1.2 + 0.1 * sp) / sp : 0.1;
  }
  script.sort((a, b) => a.at - b.at);
  const drive = (t: number, s: AudioListenerState): void => {
    s.speed = speedAt(t);
    s.grounded = grounded(t);
    s.swinging = t >= 12.1 && t < 14.5;
    s.falling = t >= 14.5 && t < 15.4;
    s.altitude = s.grounded ? 0 : t < 12 ? 1.2 : 8;
    s.throttle = !s.grounded ? 0 : t < 1 || t >= 20.5 ? 0 : 1;
    const leftDrift = t >= 4 && t < 6.4;
    const rightDrift = t >= 17 && t < 18.5;
    s.drift = leftDrift ? Math.min(0.9, 0.35 + (t - 4) * 0.5) : rightDrift ? -Math.min(0.8, 0.35 + (t - 17) * 0.6) : 0;
    s.driftLevel = leftDrift ? (t < 4.55 ? 0 : t < 5.2 ? 1 : t < 6 ? 2 : 3) : rightDrift ? (t < 17.55 ? 0 : t < 18.2 ? 1 : 2) : 0;
    s.boost = t >= 6.4 && t < 7.8 ? 7.8 - t : t >= 18.5 && t < 19.4 ? 19.4 - t : 0;
    s.flowLevel = t < 10 ? 0 : 1;
  };
  return { script, drive, seconds: 24 };
}

/**
 * About thirty-eight seconds of play as it might go: the menu, Play, pulling away, swinging with
 * perfect releases and rising flow, a near miss, a dive and its catch, a landing and a drive over
 * gravel with a drift and its boost, a spark, a challenge with rings and a gold medal. For
 * listening to the whole mix at once.
 */
export function demoScript(): { script: Scripted[]; drive: (t: number, s: AudioListenerState) => void } {
  const v = { x: 0, y: 0, z: 0 };
  const script: Scripted[] = [
    { at: 0, scene: 'menu' },
    { at: 1.5, event: { type: 'ui', action: 'tap' } },
    { at: 2.2, event: { type: 'ui', action: 'open' } },
    { at: 3, scene: 'play' },
  ];
  let streak = 0;
  // Swings: alternate hands every 1.2 s from 4 s to 18 s.
  for (let i = 0, t = 4; t < 18; i++, t += 1.2) {
    const hand = i % 2 ? 'right' : 'left';
    script.push({ at: t, event: { type: 'lineFired', hand, target: v } });
    script.push({ at: t + 0.1, event: { type: 'lineAttached', hand, point: v, surface: 'wall' } });
    const perfect = i % 3 !== 2;
    streak = perfect ? streak + 1 : 0;
    script.push({ at: t + 0.95, event: { type: 'lineReleased', hand, quality: perfect ? 1 : 0.5, perfect, boost: 4, streak } });
  }
  script.push({ at: 7, event: { type: 'flowLevel', level: 1, previous: 0 } });
  script.push({ at: 10.5, event: { type: 'nearMiss', distance: 0.7, speed: 34 } });
  script.push({ at: 11, event: { type: 'flowLevel', level: 2, previous: 1 } });
  script.push({ at: 13, event: { type: 'collect', kind: 'spark', id: 1, count: 4, total: 150 } });
  script.push({ at: 15, event: { type: 'flowLevel', level: 3, previous: 2 } });
  script.push({ at: 18.2, event: { type: 'diveStart' } });
  script.push({ at: 20.6, event: { type: 'lineFired', hand: 'left', target: v } });
  script.push({ at: 20.7, event: { type: 'lineAttached', hand: 'left', point: v, surface: 'roof' } });
  script.push({ at: 21.5, event: { type: 'lineReleased', hand: 'left', quality: 0.4, perfect: false, boost: 0, streak: 0 } });
  script.push({ at: 22.4, event: { type: 'landed', impact: 16, surface: 'roof', roll: true } });
  for (let i = 0, t = 23.1; t < 25; i++, t += 0.21) script.push({ at: t, event: { type: 'footstep', foot: i % 2 ? 'right' : 'left', surface: 'roof', speed: 11 } });
  script.push({ at: 23.2, event: { type: 'driftStart', side: 'left' } });
  script.push({ at: 23.75, event: { type: 'driftLevel', level: 1 } });
  script.push({ at: 24.6, event: { type: 'driftEnd', level: 1 } });
  script.push({ at: 24.6, event: { type: 'boost', level: 1, duration: 0.5 } });
  script.push({ at: 25.2, event: { type: 'zip', hand: 'right' } });
  script.push({ at: 25.6, event: { type: 'perched' } });
  script.push({ at: 26.5, event: { type: 'challengeStart', id: 'demo' } });
  script.push({ at: 26.5, scene: 'challenge' });
  for (let i = 0; i < 4; i++) script.push({ at: 28 + i * 1.6, event: { type: 'ringPassed', index: i, total: 4 } });
  script.push({ at: 33, event: { type: 'challengeEnd', id: 'demo', time: 6.5, medal: 'gold', best: true } });
  script.push({ at: 33.2, scene: 'results' });
  const drive = (t: number, s: AudioListenerState): void => {
    // The car: on its wheels pulling away, then on the roof after the roll, perched, and off.
    s.grounded = (t >= 3 && t < 4) || (t >= 22.4 && t < 26.5);
    s.throttle = s.grounded && t < 25.2 ? 1 : 0;
    s.drift = t >= 23.2 && t < 24.6 ? 0.6 : 0;
    s.driftLevel = t >= 23.75 && t < 24.6 ? 1 : 0;
    s.boost = t >= 24.6 && t < 25.1 ? 25.1 - t : 0;
    if (t < 3) {
      s.speed = 0;
      return;
    }
    if (t < 4) {
      s.speed = (t - 3) * 17;
      return;
    }
    if (t < 18) {
      s.swinging = (t - 4) % 1.2 < 0.95 && t >= 4;
      s.speed = 18 + Math.min(16, (t - 4) * 1.4) + 6 * Math.sin(((t - 4) / 1.2) * Math.PI * 2);
      s.flowLevel = t < 7 ? 0 : t < 11 ? 1 : t < 15 ? 2 : 3;
      s.altitude = 20 + 8 * Math.sin(t);
      s.wallProximity = t > 10 && t < 11 ? 1 - Math.abs(t - 10.5) * 2 : 0;
      return;
    }
    if (t < 20.7) {
      s.swinging = false;
      s.falling = true;
      s.diving = t > 18.2;
      s.speed = 25 + (t - 18) * 9;
      s.altitude = Math.max(4, 60 - (t - 18) * 20);
      return;
    }
    s.falling = false;
    s.diving = false;
    if (t < 22.4) {
      s.swinging = t < 21.5;
      s.speed = 34;
      s.altitude = 12;
      return;
    }
    s.swinging = t > 26.5 && t < 33;
    s.speed = t < 25.2 ? (t >= 24.6 ? 15 : 11) : t < 26.5 ? 0 : t < 33 ? 30 : 0;
    s.altitude = t < 26.5 ? 0 : 25;
    s.flowLevel = t < 26.5 ? 1 : 2;
  };
  return { script, drive };
}
