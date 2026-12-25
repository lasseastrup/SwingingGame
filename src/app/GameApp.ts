/**
 * The app shell (PLAN M3): one loop, one state machine, and the order every system is driven in.
 *
 *   loading → menu → dive → play ⇄ pause
 *               ↑               │  ↘
 *               └──── quit ─────┘   results (a challenge's end: Retry, Next or Menu)
 *
 * The menu shows as soon as the planet exists; the city fills in behind it (DESIGN §15.4). Play
 * before the city is ready waits under the loader. Play is the story and the city it leaves the
 * player in (VISION §4, `src/story/`); a challenge from the list dives to its start instead.
 *
 * Per frame in play: the player's input, or the story's while it holds the reins → the clock (slow
 * motion, hit-stops) → the city's life → simulation (fixed steps, then the camera rig) → the mode
 * (sparks, rings) → the play layer (hands, chain) → the story → hero posed between the last two steps
 * → camera, the chase's or the story's → effects (which face the camera) → world (shadow focus, LOD,
 * culling) → audio → HUD → render. Whatever happens on the way is an event in one queue, and every
 * event goes to everybody (`drain`).
 *
 * The harness drives the game through `window.__sandbox` (the hooks object the sandbox scenes use,
 * so `node tools/shoot.mjs game` works): `ready` once the menu is up, `playable` once Play can dive.
 */
import * as THREE from 'three';
import type { CosmeticSlot, Loadout } from '../contracts/cosmetics';
import type { ControlScheme, GameEvent, Hand, InputFrame, Settings } from '../contracts/game';
import type { HudMetaView, PhotoInfo } from '../contracts/meta';
import type { ChallengeDescriptor } from '../contracts/modes';
import type { AudioEars, AudioListenerState, AudioSystem, CharacterView, EffectsView } from '../contracts/systems';
import { createCarried } from '../character';
import { InputController } from '../input';
import { CityLife, newLifeFocus } from '../life';
import { Career, fameView } from '../meta/career';
import { Finds, placeGloves, type LostGlove } from '../meta/finds';
import { Play } from '../play';
import { FlightView } from '../play/view';
import { STORY, Story } from '../story';
import type { Elsewhere, StoryHost } from '../story/host';
import { upNext } from '../story/mission';
import { SetPieces } from '../story/sets';
import { Places } from '../story/places';
import { Robot } from '../story/robot';
import { SilentVoice } from '../story/speech';
import { noteWipe } from '../render/canvases';
import { programsOf } from '../render/programs';
import type { GameQuality } from '../render/quality';
import { addDaily, ChallengeMode, dayOf, forgetDays, FreeSwingMode, ModesView, challengesFor, createChallenge, createFreeSwing } from '../modes';
import { browserStore, collectSpark, hudInfoFromStatus, newHudInfo, standardTutorial, type UI, type UICallbacks } from '../ui';
import { drawPhotoFrame, PHOTO_INFO } from '../ui/photo/frames';
import { Bodies, LivingWorld } from '../world/bodies';
import { Underfoot } from '../world/roundWorld';
import type { CityContent } from '../world/content/types';
import { ADVERTS, FAME_ADVERTS } from '../world/signs/jokes';
import { Curtain } from './curtain';
import { Desk } from './desk';
import { FramePacer } from './framePacer';
import { browserName, describeLoss, describeRefusal, LossLog } from './losses';
import { Orbit } from './orbit';
import { PhotoMode } from './photo';
import { Pictures } from './pictures';
import { cardOf, PictureWatch } from './pictureWatch';
import { QualityControl } from './quality';
import type { CameraPose, OrbitFrame, PlayableWorld, ProgressFn, SimRuntime, StudioRuntime, WorldRuntime } from './runtime';
import { newPose } from './sim';
import { standBy } from './standBy';
import { seamOf, type Seam } from './uiSeam';
import { ViewSize } from './viewSize';

export type AppState = 'loading' | 'menu' | 'dive' | 'play' | 'pause' | 'results';

type Mode = FreeSwingMode | ChallengeMode;

/** What lives as long as the app, whichever world is loaded. */
export interface Views {
  character?: CharacterView;
  effects?: EffectsView;
  audio?: AudioSystem;
}

export interface GameAppOptions {
  /** The planet to start on. */
  seed: number;
  /** Settings for this session only, over the saved ones (the harness's `?quality=`, `?tod=`). */
  overrides?: Partial<Settings>;
  /** The interface (it shows the loader first), mounted in `container`. */
  createUi(container: HTMLElement, callbacks: UICallbacks): UI;
  /** The canvas, under the interface. */
  createRenderer(container: HTMLElement, quality: QualityControl): THREE.WebGLRenderer;
  createViews(settings: Settings): Views;
  /** The commercial's set and the garage, for the car in `views`. */
  createStudio?(renderer: THREE.WebGLRenderer, views: Views): StudioRuntime | null;
  /** A world for a seed: resolves when the planet can be drawn; the city follows (`playable`). */
  loadWorld(seed: number, renderer: THREE.WebGLRenderer, settings: Settings, quality: GameQuality, progress: ProgressFn): Promise<WorldRuntime>;
  createSim(world: PlayableWorld, settings: Settings): SimRuntime;
}

/** Which way the car turns for which shelf of the garage, and how far up the picture goes so that the price tag hides nothing of it. */
const SHELF_SHOTS: Partial<Record<CosmeticSlot | 'home', readonly [shot: string, lift: number]>> = {
  paint: ['paint', 0.1],
  gloves: ['gloves', 0.2],
  hat: ['hat', 0.42],
  eyes: ['eyes', 0.24],
  wheels: ['wheels', 0.16],
  trail: ['trail', 0.18],
};
const AT_HOME = ['home', 0.24] as const;

const DIVE_SECONDS = 2.8;
/** What each thing that happens among its leaves does to the tree itself, a share of the car's speed (`WorldRuntime.stir`). */
const STIRS: Readonly<Record<Extract<GameEvent, { type: 'leaves' }>['what'], number>> = { in: 0.75, through: 0.08, out: 0.35, hold: 0.45, knock: 1 };
/** How far round and how far up or down a player can look while driving (rad). */
const LOOK_YAW = 2.5;
const LOOK_PITCH = 0.55;
/** A frame longer than this (s) is played as this long: the game slows down rather than skips. */
const MAX_DT = 0.1;

/** Where the CPU time of the last frame went (ms), for the harness. */
interface FrameProfile {
  total: number;
  /** Input, simulation steps, camera rig and events. */
  sim: number;
  /** Hero and effects. */
  views: number;
  /** World update: LOD, culling, shadow focus. */
  world: number;
  /** Audio and HUD. */
  other: number;
  /** Submitting the frame: shadow passes, scene, post. */
  render: number;
  calls: number;
  triangles: number;
  /** The main pass alone (the scene into PostFX's target): what is on screen. */
  mainCalls: number;
  mainTriangles: number;
}

/** How often the view's size is checked against the container's, whatever the events said (s). */
const FIT_EVERY = 0.5;
/** How much of the loader's way is the city's. The rest is the wait for the graphics driver: what it has been given to compile. */
const CITY_SHARE = 0.8;
/** How many programs a driver is given at a time that has let go of the picture before. */
const GENTLE = 2;

export class GameApp {
  state: AppState = 'loading';
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(60, 1, 0.001, 10);
  readonly ui: UI;
  /** The story's and the meta-game's part of the interface. */
  readonly seam: Seam;
  readonly quality: QualityControl;
  readonly views: Views;
  world: WorldRuntime | null = null;
  sim: SimRuntime | null = null;
  private playable: PlayableWorld | null = null;
  /** Traffic, people, loose things, the sky and the cast (VISION §6). */
  life: CityLife | null = null;
  /** The story's stage furniture. */
  sets: SetPieces | null = null;
  private readonly lifeFocus = newLifeFocus();
  /** Seconds until the sound is told again how busy the street is. */
  private askStreetIn = 0;
  /** The hands, the chain, what the car carries (VISION §5), and the story it is all in (§4). */
  playing: Play | null = null;
  story: Story | null = null;
  readonly career: Career;
  /** The garage, the album, the map and the stickers. */
  readonly desk: Desk;
  /** Lost gloves and paper billboards. */
  finds: Finds | null = null;
  private gloves: readonly LostGlove[] = [];
  /** What has been thrown and has not landed yet. */
  private readonly flights = new FlightView((item) => createCarried(item));
  /**
   * The world is holding still round the car: on its stand in the garage, or while a picture is being
   * composed. Over the menu or a pause, whichever it was.
   */
  private stand: Orbit | null = null;
  private photo: PhotoMode | null = null;
  private readonly pictures = new Pictures();
  private readonly about = { night: 0, rain: 0 };
  /** Somebody to play the story while its pictures are looked at (the harness). */
  private robot: Robot | null = null;
  /** What has happened and has not been told to everybody yet. */
  private readonly queue: GameEvent[] = [];
  private readonly emit = (e: GameEvent): void => void this.queue.push(e);
  /** The story's say over the controls, and whether it wants the aids to play out of the picture. */
  private storyControls: ControlScheme | null = null;
  private staged = false;
  private readonly metaView: HudMetaView = { fame: fameView(0), bolts: 0, chain: null, fives: 0, sparks: null };
  private saveIn = 0;
  /** The game modes on this planet: Free Swing (kept for the planet, with its sparks) and the running one. */
  private content: CityContent | null = null;
  private freeSwing: FreeSwingMode | null = null;
  mode: Mode | null = null;
  /** The controls in play (`updateControls`). */
  private controls: ControlScheme = 'hands';
  private modesView: ModesView | null = null;
  private readonly modeEvents: GameEvent[] = [];
  /** A cut in progress: when the screen is dark, and what to do then. */
  private readonly input: InputController;
  private settings: Settings;
  /** The URL's settings for this session (`?quality=`, `?tod=`), kept over the saved ones. */
  private readonly overrides: Partial<Settings>;
  private seed: number;
  private loadToken = 0;
  /** Play was pressed before the city was ready. */
  private wantPlay = false;
  /** Somebody asked in the settings to be shown the ropes again. */
  private ropes = false;
  /** Nothing is left to be made for the garage: going there is a cut. */
  private garageReady = false;
  /** Somebody is in there, or at the door: which shelf is open, and none yet at first. */
  private shopping: CosmeticSlot | 'home' | null = null;
  /** Whether there is a graphics card to draw with, and what is remembered of the times there was not (DESIGN §15.8). */
  private readonly watch: PictureWatch;
  private readonly losses = new LossLog(browserStore());
  /** The loader, for everybody who wants it. */
  private readonly curtain: Curtain;
  /** What the graphics card calls itself, and when it was last painted again from nothing. */
  private readonly card: string;
  private painted: Promise<void> = Promise.resolve();

  private time = 0;
  /** Game time per frame in whole display refreshes (framePacer.ts). */
  private readonly pacer = new FramePacer(performance.now(), MAX_DT);
  /** The longest frame-to-frame time (ms) since the ?stats=1 read-out last took it. */
  private longestFrameMs = 0;
  private stateTime = 0;
  private readonly pose: CameraPose = newPose();
  private readonly chase: CameraPose = newPose();
  private readonly diveFrom: CameraPose = newPose();
  private readonly orbitFrame: OrbitFrame = { width: 1, height: 1, left: 0 };
  private orbitMeasureIn = 0;
  /** When the view's size is next checked against the container's (s). */
  private fitIn = 0;
  private wallProximity = 0;
  private readonly listener: AudioListenerState = {
    speed: 0,
    altitude: 0,
    flow: 0,
    flowLevel: 0,
    swinging: false,
    falling: false,
    diving: false,
    wallProximity: 0,
    daylight: 1,
    surroundings: 'street',
    grounded: false,
    throttle: 0,
    drift: 0,
    driftLevel: 0,
    boost: 0,
  };
  private readonly hudInfo = newHudInfo();
  private readonly objective = new THREE.Vector3();
  /** The canvas's size, which changes right before a frame is drawn and never after it. */
  private readonly view: ViewSize;
  private readonly eventLog: GameEvent[] = [];
  private readonly frameMs: number[] = [];
  private readonly profile: FrameProfile = { total: 0, sim: 0, views: 0, world: 0, other: 0, render: 0, calls: 0, triangles: 0, mainCalls: 0, mainTriangles: 0 };
  /** Frames drawn since the start (the ?stats=1 overlay takes the frame rate from it). */
  frameCount = 0;
  /** The harness's fast-forward: frames run in full but are not drawn (`h.ff`). */
  private skipDraw = false;
  private lens: ((pose: CameraPose, dt: number) => void) | null = null;

  constructor(
    private readonly container: HTMLElement,
    private readonly options: GameAppOptions,
  ) {
    this.seed = options.seed;
    this.overrides = { ...options.overrides };
    // No mode until the city is playable: nothing at the top centre of the HUD.
    this.hudInfo.mode = 'none';
    this.ui = options.createUi(container, {
      onFirstGesture: () => void this.views.audio?.unlock(),
      onPlay: () => this.play(),
      onChallenge: (id) => this.startChallenge(id),
      onPause: () => this.pause(true),
      onResume: () => this.resume(true),
      onRestart: () => this.restart(),
      onNotNow: () => this.notNow(),
      onQuit: () => this.quit(true),
      onSettingsChange: (s, key) => {
        // The player's own change of a setting wins over the URL's override of it; the others stay.
        delete this.overrides[key];
        if (key === 'quality') {
          this.quality.free();
          this.losses.forgive();
        }
        this.applySettings({ ...s, ...this.overrides });
        if (key === 'quality') this.tellQuality();
      },
      onNewPlanet: (seed) => void this.newPlanet(seed),
      onRotate: (blocked) => {
        // In play the interface has paused already; during the dive it shows nothing to pause.
        if (blocked) this.pause();
      },
      onResetProgress: () => this.resetProgress(),
      onReplayTutorial: () => void (this.ropes = true),
      onEvent: (e) => this.views.audio?.onEvent(e),
      onBeep: () => this.beep(),
      onGarageOpen: () => this.desk.openGarage(),
      onGarageClose: () => this.desk.closeGarage(),
      onGarageShelf: (slot) => this.desk.shelf(slot),
      onPreview: (slot, id) => this.desk.preview(slot, id),
      onEquip: (slot, id) => this.desk.equip(slot, id),
      onBuy: (slot, id) => this.desk.buy(slot, id),
      onAlbumOpen: () => this.desk.openAlbum(),
      onAlbumClose: () => this.desk.closeAlbum(),
      onMapOpen: () => this.desk.openMap(),
      onMapClose: () => this.desk.closeMap(),
      onMapGo: (pin) => this.desk.go(pin),
      onPhotoOpen: () => this.openPhoto(),
      onPhotoClose: () => this.closePhoto(),
      onPhotoChange: (patch) => {
        this.photo?.change(patch);
        if (this.photo && this.views.character) this.views.character.root.visible = !this.photo.state.hideHero;
        if (this.photo) this.seam.meta.photo(this.photo.state, this.photoInfo());
      },
      onPhotoMove: (dx, dy, pan, zoom) => this.photo?.move(dx, dy, pan, zoom),
      onPhotoTake: () => this.takePhoto(),
      onReload: () => this.reload(),
    });
    this.seam = seamOf(this.ui);
    this.curtain = new Curtain(this.ui.loader);
    this.settings = { ...this.ui.settings.get(), ...this.overrides };
    this.career = new Career(this.ui.progress.get(), this.emit);
    void this.pictures.load();
    this.desk = this.openDesk();
    this.quality = new QualityControl(this.settings.quality);
    // Where the graphics card keeps letting go, Auto begins with less. (Whoever has chosen gets what they chose.)
    if (this.losses.often && this.settings.quality === 'auto') this.quality.ease();
    this.quality.fit(container.clientWidth, container.clientHeight);
    try {
      this.renderer = options.createRenderer(container, this.quality);
    } catch (err) {
      // No graphics card to be had: somebody else will have to tell the player (standBy.ts).
      this.ui.dispose();
      throw err;
    }
    // Frames count their draw calls and triangles over every pass (shadows, scene, post).
    this.renderer.info.autoReset = false;
    this.card = cardOf(this.renderer.getContext() as WebGL2RenderingContext);
    if (this.losses.last) programsOf(this.renderer).width = GENTLE;
    programsOf(this.renderer).onRefused = () => this.tellQuality();
    this.watch = new PictureWatch(this.renderer.domElement, {
      ...standBy(this.ui, this.losses, () => this.reload()),
      lost: (seen) => {
        noteWipe();
        this.lost(seen);
      },
      back: () => {
        noteWipe();
        this.painted = this.repaint();
      },
    });
    this.tellQuality();
    this.input = new InputController(container, { ignore: (t) => this.ui.isUiTarget(t) });
    this.views = options.createViews(this.settings);
    this.studio = options.createStudio?.(this.renderer, this.views) ?? null;
    this.dress();

    this.installHooks();
    // The view follows the container's size however it learns of a change: the container's own
    // observer reports every new size after layout; the window's resize, a rotation and the
    // visual viewport's resize ask for a check now and over the next frames, because iOS can send
    // them before the rotated layout is in (the view kept its portrait shape, the car below the
    // screen); and a check every half second catches anything none of them reported.
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => this.view.look()).observe(container);
    const soon = () => this.fitSoon();
    window.addEventListener('resize', soon);
    window.addEventListener('orientationchange', soon);
    window.visualViewport?.addEventListener('resize', soon);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        this.pause();
        this.views.audio?.suspend();
      } else this.views.audio?.resume();
    });
    this.view = new ViewSize(container, this.renderer, () => this.resized(), (w, h) => this.quality.fit(w, h));
    this.view.settle();
  }

  async start(): Promise<void> {
    this.curtain.begin('world', 'Shaping the planet');
    this.renderer.setAnimationLoop((time) => this.frame(time));
    await this.load(this.seed);
  }

  // -------------------------------------------------------------------------------------------
  // Worlds

  private async load(seed: number): Promise<void> {
    const token = ++this.loadToken;
    this.enter('loading');
    const progress: ProgressFn = (f, label) => {
      if (token === this.loadToken) this.curtain.progress('world', f * CITY_SHARE, label);
    };
    let world: WorldRuntime;
    const { quality } = this.quality;
    try {
      world = await this.options.loadWorld(seed, this.renderer, this.settings, quality, progress);
    } catch (err) {
      console.error('The planet could not be made', err);
      this.ui.toast('The planet could not be made. Reload to try again.', 0);
      return;
    }
    if (token !== this.loadToken) {
      world.dispose();
      return;
    }
    world.applySettings(this.settings);
    // (The graphics card may have been away meanwhile, and less is asked of it now.)
    if (quality !== this.quality.quality) world.setQuality(this.quality.quality);
    this.world = world;
    this.resized();
    // The planet's shaders compile under the loader, a frame at a time, before its first draw, not
    // in the menu's first frames; the city's compile as its parts arrive (GameWorld.reveal).
    await world.precompile(this.camera);
    if (token !== this.loadToken) return;
    this.curtain.open('world');
    this.enter('menu');
    this.hooks.ready = true;
    this.hooks.info.menuAt ??= performance.now();
    document.body.dataset.ready = 'true';

    let playable: PlayableWorld;
    try {
      playable = await world.playable;
    } catch (err) {
      if (token !== this.loadToken) return;
      console.error('The city could not be built', err);
      this.ui.toast('The city could not be built. Reload to try again.', 0);
      return;
    }
    if (token !== this.loadToken) return;
    // The simulation plays in the static world with everything that moves in it.
    const bodies = new Bodies();
    this.underfoot = new Underfoot(playable.query);
    this.insight = new Underfoot(playable.leafy);
    this.sim = this.options.createSim({ ...playable, query: new LivingWorld(this.underfoot, bodies) }, this.settings);
    this.playable = playable;
    this.life = new CityLife({
      seed,
      layout: playable.layout,
      query: playable.leafy,
      solid: playable.query,
      bodies,
      quality: this.quality.quality,
      emit: this.emit,
    });
    for (const r of this.life.roots) world.dynamicGroup.add(r);
    this.sets ??= new SetPieces({ atlas: this.quality.quality.tier === 'low' || this.quality.quality.tier === 'medium' ? 1024 : 2048 });
    world.dynamicGroup.add(this.sets.group, this.flights.root);
    this.openCity(world, playable, bodies);
    const { character, effects } = this.views;
    if (character) world.dynamicGroup.add(character.root);
    if (effects) world.dynamicGroup.add(effects.root);
    // The modes: Free Swing on this planet (its sparks collected so far), the challenges it has
    // courses for, and their view (in the dynamic group: it changes with the mode).
    const content = playable.content;
    this.content = content;
    this.daily = null;
    this.tearCalendar();
    this.modesView = new ModesView(content);
    this.modesView.root.visible = false;
    world.dynamicGroup.add(this.modesView.root);
    // Its start is the shell's spawn (the same roof as content.freeSpawn, but facing east along the avenues).
    this.freeSwing = createFreeSwing(content, this.ui.progress.get(), { spawn: playable.spawn });
    this.setMode(this.freeSwing);
    // Compile what play draws (the street's life, the hero, effects, markers, sparks) while the menu
    // keeps turning, then draw it once under the menu for the buffers. All of it stays hidden till then:
    // the menu's frames would draw it, specks on the planet, and wait for its shaders in one of them. In
    // a new game the commercial comes first, and nothing in that may stall either.
    world.dynamicGroup.visible = false;
    // (Dust and sparks look which light they are in when they are told of a frame, and not before.)
    this.poseEffects(this.sim, 0, 1);
    const film = this.story && !this.ui.progress.get().story.opened ? this.studio : null;
    const painted = [0, film ? 0 : 1];
    const painting = (what: 0 | 1) => (done: number) => {
      painted[what] = done;
      if (token === this.loadToken) this.curtain.progress('world', CITY_SHARE + ((1 - CITY_SHARE) * (painted[0] + painted[1])) / 2, 'Painting the car');
    };
    // (If the graphics card goes away when one of them has just finished, that one has to begin again.)
    for (let times = -1; times !== this.watch.losses; ) {
      times = this.watch.losses;
      await Promise.all([world.precompile(this.camera, painting(0)), film?.precompile(this.renderer, ['advert'], painting(1))]);
      if (token !== this.loadToken) return;
    }
    world.dynamicGroup.visible = true;
    this.warmUp();
    this.hooks.playable = true;
    this.hooks.info.playableAt ??= performance.now();
    if (this.wantPlay && this.state === 'menu') {
      this.wantPlay = false;
      this.curtain.open('world');
      // As if it had been pressed now: a new game begins with its commercial, however early that was.
      this.play();
    }
  }

  private async newPlanet(seed: number): Promise<void> {
    if (seed === this.seed && this.world) return;
    this.seed = seed;
    this.career.count('planets');
    this.stand = null;
    this.closePhoto();
    this.wantPlay = false;
    const old = this.world;
    this.world = null;
    this.sim = null;
    this.playable = null;
    this.hooks.playable = false;
    this.views.character?.root.removeFromParent();
    this.views.effects?.root.removeFromParent();
    this.sets?.group.removeFromParent();
    this.flights.root.removeFromParent();
    this.story?.abort();
    this.story = null;
    this.finds?.dispose();
    this.finds = null;
    this.gloves = [];
    this.playing = null;
    this.life?.dispose();
    this.life = null;
    this.modesView?.root.removeFromParent();
    this.modesView?.dispose();
    this.modesView = null;
    this.mode = this.freeSwing = null;
    this.updateControls();
    this.content = null;
    this.ui.challenges.set([]);
    old?.dispose();
    this.curtain.begin('world', 'Shaping a new planet');
    await this.load(seed);
  }

  /** The play layer and the story in a new city: everything they are given to work with. */
  private openCity(world: WorldRuntime, playable: PlayableWorld, bodies: Bodies): void {
    const { life, sim, ui } = this;
    if (!life || !sim) return;
    const { audio, effects } = this.views;
    const query = new LivingWorld(this.underfoot!, bodies);
    const play = new Play({ query, bodies, crowd: life.crowd, props: life.props, traffic: life.traffic, crowns: playable.crowns, emit: this.emit }, sim);
    play.applySettings(this.settings, this.controls);
    this.playing = play;
    const projected = new THREE.Vector3();
    const app = this;
    const host: StoryHost = {
      sim,
      play,
      places: new Places(playable.layout, playable.leafy, playable.poles),
      query,
      leafy: new LivingWorld(this.insight!, bodies),
      bodies,
      traffic: life.traffic,
      crowd: life.crowd,
      props: life.props,
      sky: life.sky,
      cast: life.cast,
      pieces: this.sets!,
      look: world.look,
      ui: this.seam.story,
      voice: audio?.voice ?? new SilentVoice(),
      progress: ui.progress.get().story,
      emit: this.emit,
      music: (scene) => audio?.setScene(scene),
      burst: (kind, at, direction, scale) => effects?.burst?.(kind, at, direction, scale),
      stat: (what) => this.career.stat(what),
      horn: () => audio?.horn?.(),
      wear: (outfit) => {
        this.outfit = outfit;
        this.dress();
      },
      photograph: (w, h) => (this.skipDraw ? Promise.resolve(null) : world.photograph(w, h)),
      controls: (c) => {
        this.storyControls = c;
        this.updateControls();
      },
      staging: (on) => {
        this.staged = on;
        this.showAids();
      },
      studio: this.studio,
      elsewhere: (place) => this.visit(place),
      sunward: (out) => {
        if (world.sunward) return world.sunward(out);
        copy3(sim.current.up, out);
        return out;
      },
      project: (p, out) => {
        const v = projected.set(p.x, p.y, p.z).applyMatrix4(world.dynamicGroup.matrixWorld).applyMatrix4(this.camera.matrixWorldInverse);
        out.behind = v.z > 0;
        v.applyMatrix4(this.camera.projectionMatrix);
        out.x = ((v.x + 1) / 2) * this.view.width;
        out.y = ((1 - v.y) / 2) * this.view.height;
      },
      get screen() {
        return { width: app.view.width, height: app.view.height };
      },
    };
    host.places.survey();
    this.story = new Story(host, STORY, {
      mission: (m, first) => {
        const items = this.career.mission(m.id, m.reward.fans, m.reward.bolts, first);
        // The gloves somebody knitted are worn home. Everything else waits in the garage.
        if (m === STORY.missions[STORY.missions.length - 1]) for (const i of items) if (i.slot === 'gloves') this.career.wearIfPlain(i);
        this.dress();
        return items.map((i) => ({ name: i.name, slot: i.slot }));
      },
      save: () => ui.progress.save(),
      news: (photo, headline, m) => {
        world.signs?.photo(photo, headline);
        if (photo && m) void this.pictures.front(m.id, photo);
      },
      credits: () => void this.career.count('credits'),
      moment: (m) => this.career.moment(m.id),
      moments: (id) => this.career.stat(`moment.${id}`),
    });
    this.gloves = placeGloves(host.places, playable.content.seed);
    this.hide();
  }

  /** The city's lost property and its billboards, less what has been found on this planet. */
  private hide(): void {
    const { playing: play, sets, content, world } = this;
    const { effects } = this.views;
    if (!play || !sets || !world) return;
    this.finds?.dispose();
    const p = this.career.progress;
    const seed = String(content?.seed ?? this.seed);
    this.finds = new Finds(
      {
        pieces: sets,
        things: play.hands.things,
        boards: () => world.signs ?? null,
        paper: (b) => new THREE.Color((this.career.level / 8 >= b.fame ? FAME_ADVERTS : ADVERTS)[b.advert]?.back ?? '#ece6d8').getHex(),
        emit: this.emit,
        burst: (kind, at, direction, scale) => effects?.burst?.(kind, at, direction ?? at, scale),
        say: (text) => this.caption(text),
      },
      this.gloves,
      { gloves: (p.gloves[seed] ??= []), billboards: (p.billboards[seed] ??= []) },
    );
  }

  /** Small letters along the bottom, for as long as it takes to read them. */
  private captionLeft = 0;
  private caption(text: string): void {
    this.seam.story.finePrint(text);
    this.captionLeft = 2 + text.length * 0.045;
  }

  /** What is under the wheels: the city, or wherever the story has taken the car. */
  private underfoot: Underfoot | null = null;
  /** And what the story's camera sees of it: the city's trees have crowns there. */
  private insight: Underfoot | null = null;

  /**
   * To another world, or home again. What moves is drawn round that world's centre from now on
   * (`WorldRuntime.visit`); the city's own life waits where it is.
   */
  private visit(place: Elsewhere | null): void {
    const { life, underfoot } = this;
    if (!underfoot || (place === null) === !underfoot.away) return;
    underfoot.go(place?.query ?? null);
    this.insight?.go(place?.query ?? null);
    this.world?.visit?.(place?.centre ?? null);
    // (Out of the menu it goes straight there: then nobody is to be seen as yet.)
    if (life?.cast.root.visible) this.showPlayViews(true);
  }

  /** What the story has the car wear, over what the player chose. */
  private outfit: Partial<Loadout> | null = null;

  /** The car's looks and sounds, as chosen in the garage and overruled by the story; `trying` is only being tried on. */
  dress(trying: Partial<Loadout> | null = null): void {
    const l: Loadout = { ...this.career.progress.loadout, ...this.outfit, ...trying };
    this.views.character?.applyLoadout?.(l);
    this.views.effects?.applyLoadout?.(l);
    this.views.audio?.applyLoadout?.(l);
  }

  /** The commercial's set and the garage; while somebody is in it, it is drawn instead of the world. */
  private readonly studio: StudioRuntime | null;

  /** The car on the set: the story directs it there as it does in the city. */
  private onSet(dt: number): void {
    if (this.playing) this.views.character?.act?.(this.playing.acts.out);
    this.studio!.update(dt);
  }

  /**
   * Draw the start of play once, hidden under the menu's frame (both render in one animation
   * frame, and only the last reaches the screen), so the city's, the hero's and the effects'
   * shaders compile now rather than as the dive lands.
   */
  private warmUp(): void {
    const { world, sim } = this;
    if (!world || !sim || this.watch.state !== 'there') return;
    sim.idle(0);
    this.poseHero(sim, 0, 1);
    sim.cameraPose(this.chase);
    world.applyCamera(this.camera, this.chase, 'street');
    this.poseEffects(sim, 0, 1);
    world.update(0, this.camera, this.chase, sim.current.position);
    // The markers' and sparks' shaders compile now, not on the dive's last frames.
    this.showPlayViews(true);
    world.render(this.renderer, this.camera, 0);
    if (this.state === 'menu') {
      // And the menu's own view again, so this frame shows what the menu shows.
      this.showPlayViews(false);
      world.applyCamera(this.camera, this.pose, 'orbit');
      world.update(0, this.camera, this.pose, null);
      world.render(this.renderer, this.camera, 0);
    }
  }

  // -------------------------------------------------------------------------------------------
  // State changes

  private enter(state: AppState): void {
    const from = this.state;
    this.state = state;
    this.stateTime = 0;
    if (state !== 'pause' && state !== 'menu') {
      this.stand = this.shopping = null;
      if (this.studio?.current === 'garage') this.studio.leave();
    }
    const audio = this.views.audio;
    switch (state) {
      case 'loading':
        audio?.setScene('menu');
        break;
      case 'menu':
        this.tearCalendar();
        this.labelPlay();
        if (this.ui.screen !== 'menu') this.ui.show('menu');
        this.seam.setFinished(this.story?.finished ?? false);
        audio?.setScene('menu');
        this.orbitMeasureIn = 0;
        // The markers and the sparks would be drawn their full size from orbit.
        this.showPlayViews(false);
        break;
      case 'dive':
        this.ui.show('none');
        audio?.setScene('play');
        break;
      case 'play':
        this.showPlayViews(true);
        if (this.ui.screen !== 'play') this.ui.show('play');
        audio?.voice?.pause?.(false);
        // Coming back from a pause the story's music goes on; it knows what it was.
        if (from !== 'pause' || !this.story?.busy) audio?.setScene(this.mode instanceof ChallengeMode ? 'challenge' : 'play');
        if (this.mode === this.freeSwing) this.story?.begin();
        // The tutorial teaches the two hands: with the stick there is nothing of it to do. A mission does not wait for it.
        if (from === 'dive' && !this.settings.tutorialDone && !this.story?.busy && this.sim && this.mode instanceof FreeSwingMode && this.controls === 'hands') {
          const sim = this.sim;
          this.ui.tutorial.start(standardTutorial({ snapshot: () => sim.current, held: (h) => this.input.isDown(h) }));
        }
        break;
      case 'pause':
        audio?.voice?.pause?.(true);
        audio?.setScene('pause');
        break;
      case 'results':
        audio?.setScene('results');
        break;
    }
  }

  /** The big button goes on with the story as soon as there is one, and says where that is. */
  private labelPlay(): void {
    const { story } = this.ui.progress.get();
    const next = upNext(STORY.missions, story)?.title;
    this.ui.menu.setContinue(story.opened, story.opened && next ? `${next.lead} ${next.word}` : undefined);
  }

  /** Play (or Continue) on the menu: the story goes on where it was left, or the city is there to swing in. */
  play(): void {
    if (this.state !== 'menu') return;
    // Inside the Play button's click: a gesture iOS accepts for starting audio.
    void this.views.audio?.unlock();
    // (Not before all of it can be drawn: the dive would wait for the graphics driver, and everything else along with it.)
    if (!this.hooks.playable) {
      this.wantPlay = true;
      this.ui.show('none');
      this.curtain.close('world');
      return;
    }
    if (this.freeSwing && this.mode !== this.freeSwing) this.setMode(this.freeSwing);
    if (this.ropes) {
      this.ropes = false;
      // With the stick the ropes are the first mission. (In a new game it is what comes next anyway; and two hands have a tutorial.)
      if (this.controls !== 'hands' && this.story?.host.progress.opened) this.story.start(this.story.first.id);
    }
    this.goDown();
  }

  /** From the menu into play: a dive to wherever the story has put the car, unless that is nowhere one could dive to. */
  private goDown(): void {
    if (this.story?.ready() ?? true) this.startDive();
    else this.enter('play');
  }

  /**
   * A challenge from the list (dive to its start), or Retry and Next on the results screen (straight
   * to its start). The interface has already switched to the HUD.
   */
  startChallenge(id: string): void {
    const content = this.content;
    const challenge = content ? createChallenge(id, content, this.ui.progress.get(), this.daily) : null;
    const { playable } = this.hooks;
    if (!challenge || !playable) {
      this.ui.toast('That challenge is not ready yet.');
      if (this.state === 'menu' || !playable) this.ui.show('menu');
      return;
    }
    void this.views.audio?.unlock();
    this.ui.tutorial.stop();
    this.story?.abort();
    this.setMode(challenge);
    if (this.state === 'menu') this.startDive();
    else {
      this.input.poll();
      this.enter('play');
    }
  }

  /** The course of the day (`modes/daily.ts`), and which day that is. */
  private daily: ChallengeDescriptor | null = null;
  private today = -1;

  /** A new day has a new course, also for those who never close the game. */
  private tearCalendar(): void {
    const { content, playable } = this;
    const day = dayOf(new Date());
    if (!content || !playable || (this.daily && day === this.today)) return;
    this.today = day;
    forgetDays(this.ui.progress.get(), day);
    this.daily = addDaily(content, playable.layout, playable.leafy, day);
    this.ui.challenges.set(challengesFor(content, this.daily));
  }

  /** Run `mode`: its view and its start (the hero is put there). */
  private setMode(mode: Mode): void {
    this.mode = mode;
    this.updateControls();
    this.modesView?.setMode(mode);
    this.hudInfo.mode = mode.status.mode;
    const start = mode.start();
    this.sim?.teleport(start.position, start.heading);
    this.playing?.reset();
  }

  private startDive(): void {
    if (!this.sim) return;
    this.sim.putDown();
    this.diveFrom.position.copy(this.pose.position);
    this.diveFrom.target.copy(this.pose.target);
    this.diveFrom.up.copy(this.pose.up);
    this.diveFrom.fov = this.pose.fov;
    this.diveFrom.shift = this.pose.shift;
    this.enter('dive');
  }

  /** `uiDone`: the interface has already opened its pause screen. */
  pause(uiDone = false): void {
    if (this.state !== 'play' && this.state !== 'dive') return;
    if (!uiDone) this.ui.pause.open({ mission: this.story?.busy ?? false });
    this.enter('pause');
  }

  /** Pause → Not now: out of the mission and on in the free city, from wherever that is. Whoever has asked will wait. */
  private notNow(): void {
    this.story?.leave();
    this.resume(true);
  }

  resume(uiDone = false): void {
    if (this.state !== 'pause' || this.ui.rotate.blocked || this.watch.state !== 'there') return;
    this.input.poll(); // presses made while paused are not moves
    if (!uiDone) this.ui.show('play');
    this.enter('play');
  }

  quit(uiDone = false): void {
    if (!this.sim || (this.state !== 'pause' && this.state !== 'play' && this.state !== 'dive' && this.state !== 'results')) return;
    this.ui.tutorial.stop();
    // Free Swing carries on from where the hero is. After a challenge (or a quit during the dive) the
    // next Play starts it at its start. (And in the middle of a mission it is the story that knows.)
    const carryOn = this.mode !== null && this.mode === this.freeSwing && this.state !== 'dive';
    this.story?.abort();
    this.playing?.reset();
    if (!carryOn) {
      if (this.freeSwing) this.setMode(this.freeSwing);
      else this.sim.reset();
    }
    if (!uiDone) this.ui.show('menu');
    this.enter('menu');
  }

  /** Pause → Restart: the mode's start again (a challenge's clock and rings reset). */
  restart(): void {
    if (!this.sim || !this.mode) return;
    this.story?.abort();
    this.setMode(this.mode);
    this.input.poll();
    if (this.ui.screen !== 'play') this.ui.show('play');
    this.enter('play');
  }

  /**
   * Settings → Reset progress (the interface has cleared the medals, times and sparks): this
   * planet's sparks come back. A Free Swing in progress carries on from where the hero is.
   */
  private resetProgress(): void {
    this.labelPlay();
    const content = this.content;
    const playable = this.playable;
    if (!content || !playable) return;
    const running = this.mode === this.freeSwing;
    // The story begins again with the rest, from the next Play.
    this.story?.abort();
    this.career.progress = this.ui.progress.get();
    this.dress();
    this.hide();
    if (this.story) Object.assign(this.story.host, { progress: this.ui.progress.get().story });
    this.freeSwing = createFreeSwing(content, this.ui.progress.get(), { spawn: playable.spawn });
    if (running) {
      this.mode = this.freeSwing;
      this.modesView?.setMode(this.freeSwing);
      this.updateControls();
    }
  }

  /** Everybody about, the effects' markers and the modes' sparks and rings: shown in play, hidden from orbit. */
  private showPlayViews(on: boolean): void {
    const { life } = this;
    if (this.views.effects) this.views.effects.root.visible = on;
    if (life) {
      for (const r of life.roots) r.visible = on;
      // On another world only the cast has come along.
      if (this.underfoot?.away) for (const s of [life.traffic, life.crowd, life.props, life.sky]) s.root.visible = false;
    }
    if (this.modesView) this.modesView.root.visible = on;
    if (on) this.showAids();
  }

  /** Markers and sparks: out of the picture while a scene is on. */
  private showAids(): void {
    const away = this.underfoot?.away ?? false;
    if (this.modesView) this.modesView.root.visible = !this.staged && !away;
    this.views.effects?.applySettings(this.staged || away ? { ...this.settings, anchorMarkers: false } : this.settings);
  }

  /**
   * The controls in play (DESIGN §2.4): the setting, the stick or two hands, in a challenge as on the
   * street; the story may have its say in between. The input, the simulation and the HUD all switch
   * together.
   */
  private updateControls(): void {
    const c: ControlScheme = (this.mode === this.freeSwing ? this.storyControls : null) ?? this.settings.controls;
    this.controls = c;
    this.playing?.applySettings(this.settings, c);
    this.input.setScheme(c);
    this.sim?.setControls(c);
    this.ui.hud.setControls(c);
  }

  private applySettings(s: Settings): void {
    this.settings = s;
    this.updateControls();
    if (s.quality !== this.quality.level) {
      if (this.quality.set(s.quality)) this.followTier();
      this.view.draw(this.quality.pixelRatio);
    }
    this.world?.applySettings(s);
    this.sim?.applySettings(s);
    this.views.effects?.applySettings(s);
    this.views.audio?.applySettings(s);
  }

  /** Another tier: the world and everybody in it go over to it. */
  private followTier(): void {
    this.world?.setQuality(this.quality.quality);
    this.life?.setQuality(this.quality.quality);
  }

  // -------------------------------------------------------------------------------------------
  // The graphics card, when it is not there (DESIGN §15.8)

  /**
   * It is gone, and all that was on it. Whoever was playing finds the game paused, and nothing is drawn until
   * all of it can be again (`repaint`). If somebody was looking it was too much for the card, whatever it was:
   * less is asked of it from here on.
   */
  private lost(seen: boolean): void {
    if (seen) {
      const { width, height } = this.renderer.domElement;
      const { busy, refused } = programsOf(this.renderer);
      this.losses.note({ during: this.whereabouts, making: busy, refused: [...refused], tier: this.quality.quality.tier, width, height, card: this.card, browser: browserName(navigator.userAgent) });
      if (this.quality.ease()) this.followTier();
      this.view.draw(this.quality.pixelRatio);
    }
    this.pause();
    this.ui.progress.save();
    this.world?.onContextLost();
    this.studio?.onContextLost();
    this.story?.losePhotograph();
    this.garageReady = false;
    this.curtain.begin('picture', 'Painting it all again');
    this.tellQuality();
  }

  /**
   * It is back, and knows nothing. Everything that is drawn is compiled again, a few programs at a time and
   * behind the loader, before any of it is: to draw at once is to ask the driver for all of it in one frame,
   * which is how a second loss follows the first, and with that the browser's patience ends (pictureWatch.ts).
   */
  private async repaint(): Promise<void> {
    const { world, studio, watch } = this;
    const times = watch.losses;
    const line = programsOf(this.renderer);
    line.forget();
    line.width = Math.min(line.width, GENTLE);
    this.ui.standBy.hide();
    const set = studio?.current;
    const painted = [world ? 0 : 1, set ? 0 : 1];
    const painting = (what: 0 | 1) => (done: number) => {
      painted[what] = done;
      if (times === watch.losses) this.curtain.progress('picture', 0.8 * painted[0] + 0.2 * painted[1]);
    };
    // (The car on a set is not in the city, and will be back there without a word: the city's one too.)
    await Promise.all([world?.precompile(this.camera, painting(0), studio?.double()), set && studio.precompile(this.renderer, [set], painting(1))]);
    // (Gone again over it: then there is another one of these on its way.)
    if (times !== watch.losses) return;
    // (Not while the car is on a set: it would be put into the street for it.)
    if (this.hooks.playable && !set) this.warmUp();
    this.curtain.open('picture');
  }

  /** The page from the beginning. The story has a bookmark; all that is lost is where the car stood. */
  private reload(): void {
    this.losses.reloading();
    this.ui.prefs.flush();
    location.reload();
  }

  /** What the game is doing just now, for whoever reads about it later. */
  private get whereabouts(): string {
    const { state, studio, story } = this;
    if (state === 'loading') return 'while the planet was being made';
    if (studio?.current === 'garage') return 'in the garage';
    if (studio?.current === 'advert') return 'in the commercial';
    if (state === 'menu') return this.hooks.playable ? 'in the menu' : 'in the menu, before the city was ready';
    if (state === 'dive') return 'on the way down';
    const where = story?.mission ? `in the mission “${story.mission.id}”` : this.mode instanceof ChallengeMode ? 'in a challenge' : 'in the city';
    return state === 'play' ? where : `${where}, paused`;
  }

  /** Settings says when the quality is held back, and what the graphics card did, for somebody to read out. */
  private tellQuality(): void {
    const { most } = this.quality;
    const { last } = this.losses;
    const { refused } = programsOf(this.renderer);
    this.ui.settings.note(most, last ? describeLoss(last) : refused.size > 0 ? describeRefusal([...refused], this.card, browserName(navigator.userAgent)) : null);
  }

  // -------------------------------------------------------------------------------------------
  // The frame

  /**
   * One displayed frame, `time` its requestAnimationFrame timestamp (ms): game time advances whole
   * refresh intervals (the pacer), input keeps its wall clock, and Auto reads the frame's own time.
   * What comes of that is settled before the frame is drawn: afterwards it would wipe it (viewSize.ts).
   */
  private frame(time = performance.now()): void {
    const dt = this.pacer.next(time);
    const { raw } = this.pacer;
    if (raw * 1000 > this.longestFrameMs) this.longestFrameMs = raw * 1000;
    this.fitIn -= raw;
    if (this.fitIn <= 0) {
      this.fitIn = FIT_EVERY;
      this.view.look();
    }
    // (While the city is still being put up, how long a frame takes says nothing about the picture.)
    if (this.hooks.playable && !this.ui.loader.visible && (this.state === 'menu' || this.state === 'dive' || this.state === 'play')) {
      const r = this.quality.frame(raw);
      if (r === 'tier') this.followTier();
      if (r) this.view.draw(this.quality.pixelRatio);
      if (this.state === 'play') this.losses.play(raw);
    }
    this.step(dt, performance.now());
  }

  /**
   * The garage is got ready while somebody looks at the menu or has paused, a little every frame: its
   * door is on both screens, and behind it are a second's work of clay and a set to be lit. Whoever is
   * at the door before it is has the shelves already, and the planet behind them for that long. (So does
   * whoever has a graphics card that let go of the picture lately: that is given nothing before it is needed.)
   */
  private readyGarage(): void {
    const { studio, shopping } = this;
    const { playable } = this.hooks;
    if (!studio || this.ui.loader.visible || !((playable && !this.losses.last) || shopping)) return;
    this.garageReady ||= studio.warm(this.renderer, 'garage', shopping ? 10 : 3);
    // (Until the city is playable the car is not to be had: it is being put into it.)
    if (!this.garageReady || !shopping || !playable || studio.active) return;
    studio.enter('garage');
    // The shelves have the left half of the screen.
    studio.set('shiftX', 0.46);
    this.showSide(studio, 0);
    // Whatever was about to happen in the street is out of the picture for now.
    if (this.state === 'menu') this.showPlayViews(true);
  }

  /** The car turned to us as the shelf that is open wants it, over so many seconds. */
  private showSide(studio: StudioRuntime, seconds: number): void {
    const [shot, lift] = (this.shopping && SHELF_SHOTS[this.shopping]) || AT_HOME;
    studio.shot(shot, seconds);
    studio.set('shiftY', lift, seconds);
  }

  /** The last frame's timestamp (ms); the harness resets it when it restarts the loop. */
  get last(): number {
    return this.pacer.last;
  }
  set last(time: number) {
    this.pacer.last = time;
  }

  /** One frame of `dt` game seconds; `now` is the input clock. */
  private step(dt: number, now: number): void {
    const t0 = performance.now();
    this.time += dt;
    this.stateTime += dt;
    const { world, sim } = this;
    if (!world || this.state === 'loading' || this.watch.state !== 'there') return;
    this.view.settle();
    const prof = this.profile;
    this.renderer.info.reset();
    let t1 = t0;
    let t2 = t0;

    // (While somebody plays, it is the story that has gone in there: a set like the other one.)
    if (this.studio?.current === 'garage' && this.state !== 'play') {
      this.input.poll();
      this.studio.update(dt);
      t1 = t2 = performance.now();
    } else if (sim && (this.stand || this.photo) && (this.state === 'menu' || this.state === 'pause')) {
      this.input.poll();
      this.holdStill(sim, world, dt);
      t1 = t2 = performance.now();
    } else if (this.state === 'menu' || !sim) {
      this.input.poll(); // presses on the menu's backdrop are not moves
      world.orbitPose(this.time, this.measureOrbitFrame(dt), this.pose);
      world.applyCamera(this.camera, this.pose, 'orbit');
      t1 = t2 = performance.now();
      world.update(dt, this.camera, this.pose, null);
      this.readyGarage();
    } else if (this.state === 'dive') {
      this.input.poll();
      sim.idle(dt);
      sim.cameraPose(this.chase);
      const t = Math.min(1, this.stateTime / DIVE_SECONDS);
      const e = easeInOut(t);
      divePose(this.diveFrom, this.chase, e, this.pose);
      world.applyCamera(this.camera, this.pose, e < 0.75 ? 'orbit' : 'street');
      t1 = performance.now();
      this.poseHero(sim, dt, 1);
      // The markers and sparks would be drawn their full size from orbit: shown for the landing only, and by
      // then the street is about its business.
      if (e > 0.85) this.updateLife(sim, world, dt);
      this.showPlayViews(e > 0.85);
      this.poseEffects(sim, dt, 1);
      t2 = performance.now();
      world.update(dt, this.camera, this.pose, e > 0.5 ? sim.current.position : null);
      if (t >= 1) this.enter('play');
    } else if (this.state === 'play') {
      this.driveRobot(dt);
      const input = this.input.poll();
      let vdt = 0;
      if (input.pause) {
        this.pause();
      } else {
        for (const e of input.events) if (e.kind === 'press') this.ui.hud.press(e.hand);
        if (this.controls === 'stick') this.ui.hud.setStick(this.input.stickView, input.action.down);
        // A thumb that misses the drawing still means the button that is drawn nearest to it.
        const { hand, slap } = this.ui.hud.buttons;
        this.input.setButtons(hand.x, hand.y, slap.x, slap.y);
        this.seam.setSlap(input.slap.down);
        const { look } = this.input;
        sim.look(look.behind ? Math.PI : -look.x * LOOK_YAW, -look.y * LOOK_PITCH);
        vdt = this.runPlay(sim, world, input, dt, now);
      }
      t1 = performance.now();
      const filming = this.studio?.active ?? false;
      if (filming) this.onSet(vdt);
      else this.poseHero(sim, vdt, sim.alpha);
      sim.cameraPose(this.pose);
      this.story?.view(dt, this.pose);
      this.lens?.(this.pose, dt);
      if (filming) {
        this.story?.present();
        t2 = performance.now();
      } else {
        world.applyCamera(this.camera, this.pose, 'street');
        this.poseEffects(sim, vdt, sim.alpha);
        this.story?.present();
        if (this.playing) this.flights.update(this.playing.throws);
        this.sets?.update(dt);
        t2 = performance.now();
        world.update(dt, this.camera, this.pose, sim.current.position);
      }
    } else if (this.studio?.active) {
      const input = this.input.poll();
      if (this.state === 'pause' && input.pause && !this.ui.rotate.blocked && this.ui.screen === 'pause') this.resume();
    } else {
      // Paused, or a challenge's results: the world holds still under the screen.
      const input = this.input.poll();
      if (this.state === 'pause' && input.pause && !this.ui.rotate.blocked && this.ui.screen === 'pause') this.resume();
      t1 = performance.now();
      this.poseHero(sim, 0, sim.alpha);
      this.poseEffects(sim, 0, sim.alpha);
      t2 = performance.now();
      world.update(0, this.camera, this.pose, sim.current.position);
      this.readyGarage();
    }
    this.modesView?.update(this.state === 'play' || this.state === 'dive' ? dt : 0);
    const t3 = performance.now();

    if (this.views.audio) {
      this.updateListener(world, sim, dt);
      this.views.audio.update(dt, this.listener, this.earsAt(sim));
    }
    if (sim && (this.state === 'play' || this.state === 'pause' || this.state === 'results')) {
      this.syncHud(sim);
      this.ui.update(this.state === 'play' ? dt : 0, sim.current, this.hudInfo);
    }
    const t4 = performance.now();
    // (Behind the loader nobody sees it, and the time is better spent on what it is up for.)
    if (!this.skipDraw && !this.ui.loader.visible) {
      if (this.studio?.active) this.studio.render(this.renderer);
      else world.render(this.renderer, this.camera, dt);
    }
    const t5 = performance.now();

    prof.total = t5 - t0;
    prof.sim = t1 - t0;
    prof.views = t2 - t1;
    prof.world = t3 - t2;
    prof.other = t4 - t3;
    prof.render = t5 - t4;
    prof.calls = this.renderer.info.render.calls;
    prof.triangles = this.renderer.info.render.triangles;
    prof.mainCalls = world.mainPass.mainCalls;
    prof.mainTriangles = world.mainPass.mainTriangles;
    this.frameCount++;
    this.frameMs.push(prof.total);
    if (this.frameMs.length > 300) this.frameMs.shift();
  }

  /** One frame of play. Returns how much time passed in the city: less than `dt` in slow motion. */
  private runPlay(sim: SimRuntime, world: WorldRuntime, input: InputFrame, dt: number, now: number): number {
    const { playing: play, story, career } = this;
    const told = story !== null && this.mode === this.freeSwing;
    const gdt = play ? play.clock.frame(dt) : dt;
    if (play) play.chain.audience = career.audience;
    this.updateLife(sim, world, gdt);
    // What a mission has marked, the arms know of; a challenge has its rings.
    if (story) {
      sim.setGoals(story.goals, told ? story.goalCount : 0, !story.busy);
      sim.setMarks(story.marks, told ? story.markCount : 0, !story.busy);
    }
    sim.advance(told ? story.steer(input, now) : input, gdt, now);
    for (const e of sim.events) this.queue.push(e);
    this.runMode(sim, gdt);
    play?.update(gdt);
    this.drain();
    this.about.night = this.lifeFocus.night;
    this.about.rain = world.look.rain;
    if (told && this.state === 'play') story.update(dt, gdt, this.about);
    // Nothing is lost or found on the Moon, nor while somebody is talking.
    if (!this.staged && !this.underfoot?.away) this.finds?.update(gdt, sim.current);
    career.update(sim.current, gdt, this.about);
    if (this.freeSwing) career.best('laps', this.freeSwing.stats.laps);
    this.desk.update(dt);
    this.drain();
    if (this.captionLeft > 0 && (this.captionLeft -= dt) <= 0) this.seam.story.finePrint(null);
    for (const r of career.raised.splice(0)) this.seam.meta.fameUp(r.fame, r.unlocked);
    if (this.fameShown !== career.level && world.signs) {
      this.fameShown = career.level;
      world.signs.fame(career.level / 8);
    }
    // Fans trickle in all the time; the phone's storage hears about it now and then.
    this.saveIn -= dt;
    if (career.dirty && this.saveIn <= 0) {
      career.dirty = false;
      this.saveIn = 10;
      this.ui.progress.save();
    }
    return gdt;
  }

  /** The fame level the city's adverts are at. */
  private fameShown = -1;

  /**
   * The car on its stand, or a picture being composed: the car breathes and poses, the camera goes
   * round it, and nothing else moves.
   */
  private holdStill(sim: SimRuntime, world: WorldRuntime, dt: number): void {
    this.playing?.acts.update(dt);
    this.poseHero(sim, dt, sim.alpha);
    if (this.photo) this.photo.pose(sim.current, this.pose);
    else if (this.stand) {
      this.stand.yaw += dt * 0.22;
      this.stand.pose(sim.current, this.pose);
    }
    world.applyCamera(this.camera, this.pose, 'street');
    this.poseEffects(sim, 0, sim.alpha);
    world.update(this.photo ? 0 : dt, this.camera, this.pose, sim.current.position);
  }

  // -------------------------------------------------------------------------------------------
  // The garage's stand, photographs, the map's journeys (desk.ts)

  private openDesk(): Desk {
    const app = this;
    return new Desk({
      get meta() {
        return app.seam.meta;
      },
      career: this.career,
      pictures: this.pictures,
      save: () => this.ui.progress.save(),
      emit: (e) => {
        this.emit(e);
        // Over the menu nobody else empties the queue.
        if (this.state !== 'play') this.drain();
      },
      dress: (trying) => this.dress(trying),
      showroom: (on) => {
        const { studio } = this;
        this.views.audio?.setScene(on ? 'garage' : this.state === 'menu' ? 'menu' : this.state === 'play' ? 'play' : 'pause');
        if (studio) {
          this.shopping = on ? 'home' : null;
          if (on) this.readyGarage();
          else if (studio.current === 'garage') {
            studio.leave();
            if (this.state === 'menu') this.showPlayViews(false);
          }
          return;
        }
        this.stand = on && this.sim ? new Orbit(this.playable?.leafy ?? null, { near: 5, far: 9 }) : null;
        if (this.stand) Object.assign(this.stand, { yaw: 0.7, pitch: 0.17, distance: 6.6, panY: 0.45, fov: 42, shift: 0.2 });
        if (this.state === 'menu') this.showPlayViews(on);
      },
      pose: (side, opinion) => {
        const { studio } = this;
        if (side && this.shopping) this.shopping = side;
        if (studio?.current !== 'garage') return;
        if (side) this.showSide(studio, 0.7);
        if (opinion) studio.cue(opinion);
      },
      get missions() {
        return app.story?.missions ?? [];
      },
      get nextMission() {
        return app.story?.next ?? null;
      },
      get places() {
        return app.story?.host.places ?? null;
      },
      get layout() {
        return app.playable?.layout ?? null;
      },
      get content() {
        return app.content;
      },
      get challenges() {
        return app.content ? challengesFor(app.content, app.daily) : [];
      },
      get gloves() {
        return app.gloves;
      },
      get seed() {
        return app.content?.seed ?? app.seed;
      },
      get hero() {
        return app.hooks.playable ? (app.sim?.current ?? null) : null;
      },
      mission: (id) => {
        const { story, sim } = this;
        if (!story || !sim) return;
        if (this.freeSwing && this.mode !== this.freeSwing) this.setMode(this.freeSwing);
        if (story.start(id)) this.setOff();
      },
      course: (id) => {
        if (this.state !== 'menu') this.ui.show('play');
        this.startChallenge(id);
      },
      travel: (spot) => {
        const { story, sim } = this;
        if (!story || !sim) return;
        story.leave();
        if (this.freeSwing && this.mode !== this.freeSwing) this.setMode(this.freeSwing);
        sim.teleport(story.host.places.stand(spot), spot.ahead);
        this.playing?.reset();
        this.setOff();
      },
    });
  }

  /** Off the map: a dive from the menu, or straight on from a pause. */
  private setOff(): void {
    void this.views.audio?.unlock();
    if (this.state === 'menu') return this.goDown();
    this.input.poll();
    this.ui.show('play');
    this.enter('play');
  }

  private beep(): void {
    this.views.audio?.horn?.();
    this.career.count('horns');
  }

  private openPhoto(): void {
    const { sim, world, playing, playable } = this;
    if (!sim || !world || !playing || !playable || this.photo || !this.hooks.playable) return;
    this.photo = new PhotoMode(world, playing.acts, playable.leafy, sim.current, this.state === 'menu' ? sim.cameraPose(this.chase) : this.pose, this.settings.timeOfDay);
    if (this.state === 'menu') this.showPlayViews(true);
    this.seam.meta.photo(this.photo.state, this.photoInfo());
  }

  /** What the frames say: the paper's last headline, in the finder as on the print. */
  private photoInfo(): PhotoInfo {
    return { ...PHOTO_INFO, line: this.story?.last?.front.headline ?? PHOTO_INFO.line };
  }

  private closePhoto(): void {
    if (!this.photo) return;
    this.photo.close();
    this.photo = null;
    if (this.views.character) this.views.character.root.visible = true;
    if (this.state === 'menu') this.showPlayViews(false);
    this.seam.meta.photo(null);
  }

  private async takePhoto(): Promise<Blob | null> {
    const { photo, sim } = this;
    if (!photo || !sim) return null;
    this.career.count('photos');
    if (photo.selfie(sim.current, this.pose)) this.career.count('selfies');
    const picture = await photo.take(drawPhotoFrame, this.photoInfo());
    // One for the album.
    if (picture) void this.pictures.photo(picture).catch(() => undefined);
    return picture;
  }

  /** The harness's stand-in player, if there is one. */
  private driveRobot(dt: number): void {
    const r = this.robot;
    if (!r) return;
    r.update(dt);
    if (r.fingers.hand) this.input.pressAction();
    else this.input.releaseAction();
    if (r.fingers.slap) this.input.pressSlap();
    else this.input.releaseSlap();
    this.input.holdStick(0, r.fingers.stick);
  }

  /** The hero between the last two steps, with the suit's trim glowing as night falls. */
  private poseHero(sim: SimRuntime, dt: number, alpha: number): void {
    const character = this.views.character;
    if (!character) return;
    if (this.playing) character.act?.(this.playing.acts.out);
    character.update(sim.prev, sim.current, alpha, dt);
    if (character.setNightGlow && this.world) {
      const day = this.world.daylightAt(sim.current.position);
      character.setNightGlow(THREE.MathUtils.smoothstep(-day, -0.1, 0.3));
    }
  }

  /**
   * The city's life, before the simulation steps: moving solids are then where this frame draws them,
   * and the steps lead up to that. The hero they see is the last frame's.
   */
  private updateLife(sim: SimRuntime, world: WorldRuntime, dt: number): void {
    const life = this.life;
    if (!life) return;
    const f = this.lifeFocus;
    const s = sim.current;
    copy3(s.position, f.position);
    copy3(s.velocity, f.velocity);
    copy3(s.up, f.up);
    copy3(s.heading, f.heading);
    f.speed = s.speed;
    f.supported = s.supported;
    f.swinging = s.mode === 'swinging' || s.mode === 'slingshot';
    f.altitude = s.altitude;
    copy3(this.pose.position, f.camera);
    const v = this.objective.subVectors(this.pose.target, this.pose.position).normalize();
    copy3(v, f.cameraForward);
    f.night = THREE.MathUtils.smoothstep(-world.daylightAt(s.position), -0.1, 0.3);
    f.fame = this.career.level / 8;
    f.lift = THREE.MathUtils.clamp((1 - s.gravityScale) / 0.7, 0, 1);
    f.time += dt;
    // Away from home only the cast is about: nobody else came along.
    if (this.underfoot?.away) life.cast.update(dt, f);
    else life.update(dt, f);
  }

  /** The effects: after the hero (they read its hands and feet) and the camera (they face it). */
  private poseEffects(sim: SimRuntime, dt: number, alpha: number): void {
    this.views.effects?.update(sim.prev, sim.current, alpha, dt, this.camera);
  }

  /** Tell everybody everything that has happened, including what happens on hearing it. */
  private drain(): void {
    const { audio, character, effects } = this.views;
    const q = this.queue;
    for (let i = 0; i < q.length; i++) {
      const e = q[i];
      audio?.onEvent(e);
      character?.onEvent(e);
      effects?.onEvent(e);
      this.life?.onEvent(e);
      this.ui.onEvent(e);
      this.playing?.onEvent(e);
      this.career.onEvent(e);
      if (this.story?.running) this.story.onEvent(e);
      // The tree itself: pushed over by what goes through it, and the more by what runs into it.
      if (e.type === 'leaves' && this.sim) this.world?.stir?.(e.tree, this.sim.current.velocity, STIRS[e.what] * e.strength);
      // A slap at nothing at all, on the road, is the horn. In a turn it is the slide (DESIGN §3.10), and nobody hoots at that.
      if (e.type === 'slap' && e.hit === 'air' && this.sim?.current.supported && Math.abs(this.sim.current.steer) < 0.6) this.beep();
      // What a medal or one more glove was waiting for.
      if (e.type === 'collect' && e.kind === 'glove') this.career.recount();
      if (e.type === 'nearMiss') this.wallProximity = Math.max(this.wallProximity, 1 - e.distance / 2);
      if (this.eventLog.length < 4000) this.eventLog.push(e);
    }
    q.length = 0;
  }

  /**
   * The running mode after the simulation's steps: sparks, rings, the clock. Its events go where the
   * simulation's go, and to the modes' view; a spark is saved as it is collected, and a challenge's
   * end opens its results (the interface records the time, medal and unlocks).
   */
  private runMode(sim: SimRuntime, dt: number): void {
    const mode = this.mode;
    if (!mode) return;
    const out = this.modeEvents;
    out.length = 0;
    mode.update(dt, sim.current, sim.events, out);
    sim.setThrough(mode instanceof ChallengeMode ? mode.through : null);
    for (const e of out) {
      this.queue.push(e);
      this.modesView?.onEvent(e);
      if (e.type === 'collect' && e.kind === 'spark' && this.content) {
        if (collectSpark(this.ui.progress.get(), this.content.seed, e.id)) this.ui.progress.save();
      } else if (e.type === 'challengeEnd') {
        const { medals } = this.ui.progress.get();
        const had = medals[e.id] ?? null;
        this.ui.results.finish(e.id, e.time);
        this.career.medal(had, medals[e.id] ?? null);
        if (e.id === this.daily?.id) this.career.day(this.today);
        this.career.recount();
        this.enter('results');
      }
    }
  }

  /** The HUD's mode read-outs from the running mode, and the objective's place on the screen. */
  private syncHud(sim: SimRuntime): void {
    const info = this.hudInfo;
    this.syncMeta();
    info.mission = this.story?.busy ?? false;
    const st = this.mode?.status;
    if (!st) return;
    // Sparks, clock, rings, other progress (the Lap's gates) and Free Swing's tallies.
    hudInfoFromStatus(st, info);
    // The arrow points at a challenge's next ring or goal; Free Swing's nearest spark is left out.
    const t = info.target;
    const o = st.mode === 'challenge' ? st.objective : null;
    if (!o || !this.world || this.state !== 'play') {
      t.show = false;
      return;
    }
    const p = sim.current.position;
    const dx = o.x - p.x, dy = o.y - p.y, dz = o.z - p.z;
    t.distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const v = this.objective.set(o.x, o.y, o.z).applyMatrix4(this.world.gameGroup.matrixWorld).applyMatrix4(this.camera.matrixWorldInverse);
    // In front of the camera it looks down −z; a point behind projects mirrored (the HUD flips it back).
    t.behind = v.z > 0;
    v.applyMatrix4(this.camera.projectionMatrix);
    t.x = ((v.x + 1) / 2) * this.view.width;
    t.y = ((1 - v.y) / 2) * this.view.height;
    t.show = true;
  }

  /** Fame, bolts, the running chain and the high fives in a row. */
  private syncMeta(): void {
    const v = this.metaView;
    const p = this.career.progress;
    if (v.fame.fans !== p.fans) v.fame = fameView(p.fans);
    v.bolts = p.bolts;
    v.chain = this.playing?.chain.view() ?? null;
    v.fives = this.playing?.hands.fives ?? 0;
    const st = this.mode?.status;
    v.sparks = st?.mode === 'free' ? (st.sparks ?? null) : null;
    this.seam.meta.hud(v);
  }

  private readonly ears = { position: new THREE.Vector3(), right: new THREE.Vector3() };

  /** The camera's ears. Over the menu and on a set nothing of the city is anywhere in particular. */
  private earsAt(sim: SimRuntime | null): AudioEars | null {
    if (!sim || this.state === 'menu' || this.state === 'loading' || this.studio?.active) return null;
    const { ears, pose } = this;
    ears.position.copy(pose.position);
    ears.right.copy(pose.target).sub(pose.position).cross(pose.up).normalize();
    return ears;
  }

  private updateListener(world: WorldRuntime, sim: SimRuntime | null, dt: number): void {
    const l = this.listener;
    if (!sim || this.state === 'menu' || this.state === 'loading') {
      // Whatever was going on when somebody left for the menu is over: nothing drives, floats or passes by.
      l.speed = l.wallProximity = l.throttle = l.drift = l.boost = l.lift = 0;
      l.crowd = l.traffic = 0;
      l.swinging = l.falling = l.diving = false;
      l.grounded = true;
      this.askStreetIn = 0;
      return;
    }
    const s = sim.current;
    const vUp = s.velocity.x * s.up.x + s.velocity.y * s.up.y + s.velocity.z * s.up.z;
    l.speed = s.speed;
    l.altitude = s.altitude;
    l.flow = s.flow;
    l.flowLevel = s.flowLevel;
    l.swinging = s.mode === 'swinging' || s.mode === 'slingshot';
    l.diving = s.mode === 'diving';
    l.falling = (s.mode === 'airborne' || s.mode === 'diving') && vUp < -8;
    // Brushing a wall: a wall-run, or a near miss fading out over half a second.
    this.wallProximity = s.mode === 'wallrun' ? 1 : Math.max(0, this.wallProximity - 2 * dt);
    l.wallProximity = this.wallProximity;
    l.daylight = world.daylightAt(s.position);
    l.surroundings = world.surroundingsAt(s.position);
    l.grounded = s.supported;
    l.throttle = s.throttle;
    l.drift = s.drift;
    l.driftLevel = s.driftLevel;
    l.boost = s.boost;
    l.lift = this.lifeFocus.lift;
    // Who is about does not change from one frame to the next.
    this.askStreetIn -= dt;
    if (this.askStreetIn > 0 || !this.life) return;
    this.askStreetIn = 0.35;
    const away = this.underfoot?.away || this.studio?.active;
    l.crowd = away ? 0 : this.life.crowd.busy?.(s.position, 45);
    l.traffic = away ? 0 : this.life.traffic.busy?.(s.position, 80);
  }

  /** The space right of the menu's column, measured now and then (reading layout every frame is not free). */
  private measureOrbitFrame(dt: number): OrbitFrame {
    const f = this.orbitFrame;
    this.orbitMeasureIn -= dt;
    if (this.orbitMeasureIn <= 0) {
      this.orbitMeasureIn = 0.5;
      const w = this.container.clientWidth;
      const h = this.container.clientHeight;
      const col = this.container.querySelector('.ps-menu__col')?.getBoundingClientRect();
      f.width = w;
      f.height = h;
      // Keep the last good measure while the column is hidden (a page over the menu).
      if (col && col.width > 0) f.left = col.right + 16;
      else if (f.left === 0) f.left = w * 0.45;
    }
    return f;
  }

  /** Check the view's size now and over the next frames (a rotation's layout can arrive late). */
  private fitSoon(): void {
    // iOS may leave the page scrolled after a rotation, which shifts the fixed view off the screen.
    if (window.scrollX !== 0 || window.scrollY !== 0) window.scrollTo(0, 0);
    this.view.look();
    this.fitIn = 0;
    window.setTimeout(() => this.view.look(), 250);
    window.setTimeout(() => this.view.look(), 1000);
  }

  /**
   * The canvas has a new size, or there is a new world to be told of it. (It fills the container by CSS
   * (renderer.ts), so a size read too early only blurs or stretches the picture for a moment; it never
   * leaves it the wrong shape on the screen.)
   */
  private resized(): void {
    const { width, height, ratio } = this.view;
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.orbitMeasureIn = 0;
    this.world?.resize(width, height, ratio);
    this.studio?.resize(width, height, ratio);
  }

  /** The CPU time (ms) of the last frames, oldest first (up to 300). */
  get recentFrameMs(): readonly number[] {
    return this.frameMs;
  }

  /** The display's refresh interval (s), as the frame pacer measures it. */
  get refreshInterval(): number {
    return this.pacer.interval;
  }

  /** The longest frame-to-frame time (ms) since the last call. */
  takeLongestFrame(): number {
    const ms = this.longestFrameMs;
    this.longestFrameMs = 0;
    return ms;
  }

  /** Where the last frame's CPU time went, and its draws and triangles. */
  get lastFrame(): Readonly<FrameProfile> {
    return this.profile;
  }

  /** When the menu showed and the city became playable (ms since navigation), once they have. */
  get loadTimes(): { menuAt: number | null; playableAt: number | null } {
    const i = this.hooks.info;
    return { menuAt: (i.menuAt as number | undefined) ?? null, playableAt: (i.playableAt as number | undefined) ?? null };
  }

  // -------------------------------------------------------------------------------------------
  // Harness hooks

  private readonly hooks: { ready: boolean; playable: boolean; scene: string; info: Record<string, unknown>; [k: string]: unknown } = {
    ready: false,
    playable: false,
    scene: 'game',
    info: {},
  };

  private installHooks(): void {
    const h = this.hooks;
    window.__sandbox = h;
    h.state = () => this.state;
    h.play = () => this.play();
    h.pause = () => this.pause();
    h.resume = () => this.resume();
    h.quit = () => this.quit();
    h.press = (hand: Hand) => this.input.press(hand);
    h.release = (hand: Hand) => this.input.release(hand);
    /** The stick scheme from the harness: the action button, the stick (x right, y up, 0..1), and which controls are in play. */
    h.action = (down: boolean) => (down ? this.input.pressAction() : this.input.releaseAction());
    h.slap = (down: boolean) => (down ? this.input.pressSlap() : this.input.releaseSlap());
    h.stick = (x: number, y: number) => this.input.holdStick(x, y);
    h.controls = () => this.controls;
    h.snapshot = () => (this.sim ? structuredClone(this.sim.current) : null);
    h.gameTime = () => this.sim?.time ?? 0;
    h.challenge = (id: string) => this.startChallenge(id);
    h.mode = () => {
      const m = this.mode;
      if (!m) return null;
      return { id: m instanceof ChallengeMode ? m.id : 'free', phase: m instanceof ChallengeMode ? m.phase : null, status: structuredClone(m.status) };
    };
    h.content = () => {
      const c = this.content;
      if (!c) return null;
      return {
        seed: c.seed,
        sparks: c.sparks.length,
        challenges: challengesFor(c).map((d) => d.id),
        turnSpot: c.tutorial.turnSpot !== null,
        saved: (this.ui.progress.get().sparks[String(c.seed)] ?? []).length,
      };
    };
    /** The story from the harness: go to a mission, let a robot play it, and see where it is. */
    h.mission = (id: string, done: string[] = []) => {
      const story = this.story;
      if (!story) return false;
      const p = story.host.progress;
      p.opened = true;
      for (const d of done) if (!p.done.includes(d)) p.done.push(d);
      story.abort();
      const ok = story.start(id);
      if (this.state === 'menu') {
        this.ui.show('play');
        this.enter('play');
      }
      return ok;
    };
    /** The same for something that goes on in the street (`story/moments.ts`), after the missions in `done`. */
    h.moment = (id: string, done: string[] = []) => {
      const story = this.story;
      if (!story) return false;
      const p = story.host.progress;
      p.opened = true;
      p.done.splice(0, p.done.length, ...done);
      // (Whoever rings after them has rung.)
      for (const d of done) if (!p.flags.includes(`after.${d}`)) p.flags.push(`after.${d}`);
      story.leave();
      story.arrange(id);
      story.begin();
      if (this.state === 'menu') {
        this.ui.show('play');
        this.enter('play');
      }
      return true;
    };
    /** A script of somebody else's on the story's stage: for films (tools/trailer). */
    h.direct = (play: Parameters<Story['direct']>[0]) => {
      if (!this.story) return false;
      this.story.host.progress.opened = true;
      this.story.direct(play);
      if (this.state === 'menu') {
        this.ui.show('play');
        this.enter('play');
      }
      return true;
    };
    h.robot = (on: boolean, o: { skip?: boolean; pace?: number } = {}) => {
      const { story, sim } = this;
      this.robot = on && story && sim ? new Robot(story, { ...o, teleport: (p, a) => sim.teleport(p, a) }) : null;
      return this.robot !== null;
    };
    /** Spoken lines take as long in fast-forward as they do in the game. */
    h.gameClock = () => (this.views.audio?.voice as { follow?(clock: () => number): void } | undefined)?.follow?.(() => this.time);
    h.robotLog = () => this.robot?.log.slice() ?? [];
    /** Into the garage, once that is a cut: it is got ready a little every frame, which fast-forward does not wait for. */
    h.garage = async () => {
      await this.studio?.precompile(this.renderer, ['garage']);
      this.desk.openGarage();
    };
    h.storyState = () => {
      const st = this.story;
      return st ? { running: st.running, mission: st.mission?.id ?? null, time: +st.s.time.toFixed(2), held: st.s.hero.held, objective: st.s.objective?.view.text ?? null, done: [...st.host.progress.done], markers: st.s.markers.size } : null;
    };
    /** Seconds the app has run, whatever the state (game time: slows with long frames). */
    h.clock = () => this.time;
    // For probing from the harness (draw-call breakdowns and the like): not part of any API.
    h.app = this;
    h.events = () => this.eventLog.splice(0).map((e) => e.type);
    h.eventsFull = () => this.eventLog.splice(0).map((e) => structuredClone(e));
    h.settings = (patch: Partial<Settings>) => {
      for (const [k, v] of Object.entries(patch)) this.ui.settings.set(k as keyof Settings, v as never);
      return { ...this.settings };
    };
    h.timing = () => {
      const a = [...this.frameMs].sort((x, y) => x - y);
      const at = (q: number) => a[Math.min(a.length - 1, Math.floor(q * a.length))] ?? 0;
      return { frames: a.length, mean: a.reduce((s, x) => s + x, 0) / Math.max(1, a.length), p50: at(0.5), p95: at(0.95), max: a[a.length - 1] ?? 0 };
    };
    h.stats = () => ({
      state: this.state,
      tier: this.quality.quality.tier,
      pixelRatio: this.renderer.getPixelRatio(),
      frame: roundAll(this.profile),
      memory: { ...this.renderer.info.memory },
      programs: this.renderer.info.programs?.length ?? 0,
      heapMB: heapMB(),
      world: this.world?.stats() ?? null,
    });
    // CPU time of single frames, with the loop stopped and a pause between frames so a software
    // renderer's back-pressure is not counted as the main thread's work.
    h.measure = async (frames = 60, gapMs = 120) => {
      this.renderer.setAnimationLoop(null);
      const rows: FrameProfile[] = [];
      try {
        for (let i = 0; i < frames; i++) {
          await new Promise((r) => setTimeout(r, gapMs));
          this.step(1 / 60, performance.now());
          rows.push({ ...this.profile });
        }
      } finally {
        this.last = performance.now();
        this.renderer.setAnimationLoop((time) => this.frame(time));
      }
      const stat = (k: keyof FrameProfile) => {
        const s = rows.map((r) => r[k]).sort((a, b) => a - b);
        return { mean: +(s.reduce((x, y) => x + y, 0) / s.length).toFixed(3), p50: +s[Math.floor(s.length / 2)].toFixed(3), p95: +s[Math.floor(s.length * 0.95)].toFixed(3), max: +s[s.length - 1].toFixed(3) };
      };
      return { frames, total: stat('total'), sim: stat('sim'), views: stat('views'), world: stat('world'), other: stat('other'), render: stat('render'), calls: stat('calls'), triangles: stat('triangles'), mainCalls: stat('mainCalls'), mainTriangles: stat('mainTriangles') };
    };
    // Fast-forward: stop the loop, run `seconds` of the game at `fps` without drawing, then draw the
    // last frame. A software renderer plays a minute of the game in a second or two this way. The
    // loop stays stopped (so a screenshot shows exactly this frame) until `h.live()`.
    h.ff = (seconds: number, fps = 60, draw = true) => {
      this.renderer.setAnimationLoop(null);
      const frames = Math.max(1, Math.round(seconds * fps));
      this.skipDraw = true;
      try {
        for (let i = 0; i < frames - 1; i++) this.step(1 / fps, performance.now());
        this.skipDraw = !draw;
        this.step(1 / fps, performance.now());
      } finally {
        this.skipDraw = false;
      }
      return this.state;
    };
    /** For the film camera (tools/film.mjs): frames that nobody will see need not be drawn. */
    h.drawing = (on: boolean) => void (this.skipDraw = !on);
    /** A camera of one's own: told of every frame's view before it is used, and free to change it; null gives it back. */
    h.lens = (fn: ((pose: CameraPose, dt: number) => void) | null) => void (this.lens = fn);
    h.live = () => {
      this.last = performance.now();
      this.renderer.setAnimationLoop((time) => this.frame(time));
    };
    h.teleport = (position: number[], heading: number[]) => {
      if (!this.sim) return false;
      this.sim.teleport({ x: position[0], y: position[1], z: position[2] }, { x: heading[0], y: heading[1], z: heading[2] });
      return true;
    };
    // Onto a roof near chart (x, z), facing the centre (other districts).
    h.teleportNear = (x: number, z = 0) => {
      if (!this.sim || !this.playable) return null;
      const s = this.playable.spawnNear(x, z);
      this.sim.teleport(s.position, s.heading);
      return s.position;
    };
    // The extension object must be the one that lost the context to restore it: keep it.
    let loser: WEBGL_lose_context | null = null;
    h.loseContext = () => {
      loser = this.renderer.getContext().getExtension('WEBGL_lose_context');
      loser?.loseContext();
    };
    /** Resolves when everything has been painted again. */
    h.restoreContext = async () => {
      const back = new Promise((done) => this.renderer.domElement.addEventListener('webglcontextrestored', done, { once: true }));
      loser?.restoreContext();
      await back;
      await this.painted;
    };
    h.contextLost = () => this.watch.state !== 'there';
  }
}

function heapMB(): number | null {
  const m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  return m ? +(m.usedJSHeapSize / 1048576).toFixed(1) : null;
}

function roundAll(o: object): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(o)) out[k] = typeof v === 'number' ? +v.toFixed(3) : v;
  return out;
}

function easeInOut(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

const qa = new THREE.Vector3();
const qb = new THREE.Vector3();

function copy3(from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }): void {
  to.x = from.x;
  to.y = from.y;
  to.z = from.z;
}

/**
 * The dive from orbit to the hero: the camera's direction from the planet's centre turns along a
 * great circle while its height above the ground falls on a log scale (from thousands of metres to
 * a few, at a steady rate of zoom), so it never cuts through the planet; the look target slides
 * from the planet's centre to the hero, and the menu's sideways framing eases out.
 */
function divePose(from: CameraPose, to: CameraPose, t: number, out: CameraPose): void {
  const ground = 700;
  const ha = Math.max(1, from.position.length() - ground);
  const hb = Math.max(1, to.position.length() - ground);
  qa.copy(from.position).normalize();
  qb.copy(to.position).normalize();
  const angle = Math.acos(THREE.MathUtils.clamp(qa.dot(qb), -1, 1));
  // Most of the turn happens high up; the drop comes after.
  const turn = Math.min(1, t * 1.25);
  if (angle < 1e-6) out.position.copy(qb);
  else {
    const s = Math.sin(angle);
    out.position.copy(qa).multiplyScalar(Math.sin((1 - turn) * angle) / s).addScaledVector(qb, Math.sin(turn * angle) / s);
  }
  out.position.multiplyScalar(ground + Math.exp(Math.log(ha) * (1 - t) + Math.log(hb) * t));
  const look = THREE.MathUtils.smoothstep(t, 0.15, 0.85);
  out.target.lerpVectors(from.target, to.target, look);
  out.up.lerpVectors(from.up, to.up, THREE.MathUtils.smoothstep(t, 0.3, 1)).normalize();
  out.fov = from.fov + (to.fov - from.fov) * THREE.MathUtils.smoothstep(t, 0.4, 1);
  out.shift = from.shift * (1 - THREE.MathUtils.smoothstep(t, 0, 0.5));
}
