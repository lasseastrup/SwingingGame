/**
 * Input, the simulation's output, events and settings: the seams between the simulation and
 * everything that reacts to it (character, camera, effects, audio, UI, modes).
 *
 * Positions and directions are planet-local metres (see `contracts/world.ts`). Times from the input
 * layer are milliseconds on the `performance.now()` clock; simulation times are seconds.
 *
 * Owned by the orchestrator: change requests go through it (PLAN §3).
 */
import type { AnchorKind, SurfaceKind, Vec3 } from './world';
import { vec3 } from './world';

// ---------------------------------------------------------------------------------------------
// Input (DESIGN §2)

export type Hand = 'left' | 'right';

/** One press or release, stamped with when the finger touched or left the glass. */
export interface InputEvent {
  hand: Hand;
  kind: 'press' | 'release';
  /** Milliseconds, `performance.now()` clock (a pointer event's `timeStamp`). */
  time: number;
}

export interface HandState {
  down: boolean;
  /** When the hand last went down or up (ms). */
  since: number;
}

/**
 * Which controls play uses (DESIGN §2.4): two hands, or a stick and one action button. The stick is
 * Free Swing's only; challenges always use two hands.
 */
export type ControlScheme = 'hands' | 'stick';

/** The stick's deflection as the player sees it: x to the right, y up the screen (away from the camera); length 0..1. */
export interface StickState {
  x: number;
  y: number;
}

/** A press or release of the action button (the stick scheme), stamped like a hand's. */
export interface ActionEvent {
  kind: 'press' | 'release';
  /** Milliseconds, `performance.now()` clock. */
  time: number;
}

/** What the input layer hands the game each frame. */
export interface InputFrame {
  left: HandState;
  right: HandState;
  /** Presses and releases since the previous frame, oldest first. */
  events: InputEvent[];
  /** A pause was asked for since the previous frame (P, Esc, or the app going to the background). */
  pause: boolean;
  /** The stick scheme: the stick (zero when centred, and always in the hands scheme). */
  stick: StickState;
  /** The stick scheme: the action button, and its presses and releases since the previous frame. */
  action: HandState;
  actions: ActionEvent[];
}

export function newInputFrame(): InputFrame {
  return {
    left: { down: false, since: 0 },
    right: { down: false, since: 0 },
    events: [],
    pause: false,
    stick: { x: 0, y: 0 },
    action: { down: false, since: 0 },
    actions: [],
  };
}

// ---------------------------------------------------------------------------------------------
// Simulation output (DESIGN §3–§5)

export type PlayerMode =
  | 'running' // on a street, a roof or terrain
  | 'airborne' // no line, not diving
  | 'diving' // falling fast, nose down (§3.7)
  | 'swinging' // one or two lines attached
  | 'slingshot' // two elastic lines (§3.6)
  | 'zipping' // pulled toward an anchor (§3.5)
  | 'wallrun'
  | 'perched' // crouched on a roof edge after a zip
  | 'rolling' // a hard landing turned into a roll
  | 'stumbling' // a head-on wall hit
  | 'waterRun';

export interface RopeSnapshot {
  /** Whether the hand has a line out. `tip` and `anchor` stay meaningful up to and including the
   * snapshot in which this turns false, so a view can let go of the line where it last was. */
  active: boolean;
  /** 'flying' while the line travels out (about 0.1 s), then 'attached'. */
  phase: 'flying' | 'attached';
  anchor: Vec3;
  /** Where the end of the line is now: travelling toward the anchor, then at it. */
  tip: Vec3;
  /** Current rest length (m). */
  length: number;
  /** 0 when slack, 1 at full stretch. */
  tension: number;
  /** True for the two elastic lines of a slingshot. */
  elastic: boolean;
}

/** The anchor the aim assist currently offers one hand (§5); drawn as that hand's marker. */
export interface TargetSnapshot {
  valid: boolean;
  point: Vec3;
  normal: Vec3;
  kind: AnchorKind | 'surface';
  objectId: number;
}

export type FlowLevel = 0 | 1 | 2 | 3;

/** A drift's mini-turbo charge (DESIGN §3.10): none, blue, orange, purple. */
export type DriftLevel = 0 | 1 | 2 | 3;

export interface PlayerSnapshot {
  /** Simulation time (s). */
  time: number;
  mode: PlayerMode;
  /** Seconds since `mode` last changed. */
  modeTime: number;
  /** Centre of mass. Standing, it is STAND_HEIGHT above the contact plane along `contactNormal`. */
  position: Vec3;
  velocity: Vec3;
  /** Unit vector away from the planet's centre at `position`. */
  up: Vec3;
  /** Unit vector tangent to the planet: where the hero faces and runs. Not the velocity's direction. */
  heading: Vec3;
  /**
   * Normal of the surface in contact: the ground or roof while running or perched, the wall during a
   * wall-run. Zero when not in contact.
   */
  contactNormal: Vec3;
  /** The last surface touched. */
  surface: SurfaceKind;
  left: RopeSnapshot;
  right: RopeSnapshot;
  targetLeft: TargetSnapshot;
  targetRight: TargetSnapshot;
  /**
   * Signed angle (rad) of the main line from straight down, measured in the swing plane (the line and
   * the velocity), positive once past the bottom and rising; 0 when not swinging.
   */
  swingAngle: number;
  /** |velocity| (m/s). */
  speed: number;
  /** Flow meter 0–100 and its level (§3.8). */
  flow: number;
  flowLevel: FlowLevel;
  /** Seconds until a slingshot can fire again. */
  slingshotCooldown: number;
  /** Metres above the ground or sea straight below. */
  altitude: number;
  /** Gait cycle in [0, 1) while running or wall-running (0: left foot down); 0 otherwise. */
  gaitPhase: number;
  /** Perfect releases in a row. */
  perfectStreak: number;
  /** Standing on something: ground, a roof, a ledge, a perch. */
  supported: boolean;
  /**
   * Driving (DESIGN §3.10): how hard the car is driven, 0…1 (the stick's push on the ground; the
   * hands' run counts as 1). 0 in the air.
   */
  throttle: number;
  /** The front wheels' steer, −1…1 (+ left): how hard the driver is turning. */
  steer: number;
  /**
   * How far the car slides, −1…1: + with the nose turned left of the travel (a drift round a left
   * turn), − right, 0 while the tyres grip. A drift keeps its side from start to end.
   */
  drift: number;
  /** The mini-turbo a drift has charged so far: 0 none yet, 1 blue, 2 orange, 3 purple sparks. */
  driftLevel: DriftLevel;
  /** Boost left (s): a mini-turbo's burst of speed. 0 when there is none. */
  boost: number;
}

/** Height of the centre of mass above the ground when standing (m), shared by simulation and views. */
export const STAND_HEIGHT = 1.0;

function newRope(): RopeSnapshot {
  return { active: false, phase: 'flying', anchor: vec3(), tip: vec3(), length: 0, tension: 0, elastic: false };
}

function newTarget(): TargetSnapshot {
  return { valid: false, point: vec3(), normal: vec3(), kind: 'surface', objectId: -1 };
}

export function newPlayerSnapshot(): PlayerSnapshot {
  return {
    time: 0,
    mode: 'airborne',
    modeTime: 0,
    position: vec3(),
    velocity: vec3(),
    up: vec3(0, 1, 0),
    heading: vec3(1, 0, 0),
    contactNormal: vec3(),
    surface: 'ground',
    left: newRope(),
    right: newRope(),
    targetLeft: newTarget(),
    targetRight: newTarget(),
    swingAngle: 0,
    speed: 0,
    flow: 0,
    flowLevel: 0,
    slingshotCooldown: 0,
    altitude: 0,
    gaitPhase: 0,
    perfectStreak: 0,
    supported: false,
    throttle: 0,
    steer: 0,
    drift: 0,
    driftLevel: 0,
    boost: 0,
  };
}

/** Deep copy without allocating, for keeping the previous step for interpolation. */
export function copyPlayerSnapshot(src: PlayerSnapshot, dst: PlayerSnapshot): PlayerSnapshot {
  dst.time = src.time;
  dst.mode = src.mode;
  dst.modeTime = src.modeTime;
  copyV(src.position, dst.position);
  copyV(src.velocity, dst.velocity);
  copyV(src.up, dst.up);
  copyV(src.heading, dst.heading);
  copyV(src.contactNormal, dst.contactNormal);
  dst.surface = src.surface;
  copyRope(src.left, dst.left);
  copyRope(src.right, dst.right);
  copyTarget(src.targetLeft, dst.targetLeft);
  copyTarget(src.targetRight, dst.targetRight);
  dst.swingAngle = src.swingAngle;
  dst.speed = src.speed;
  dst.flow = src.flow;
  dst.flowLevel = src.flowLevel;
  dst.slingshotCooldown = src.slingshotCooldown;
  dst.altitude = src.altitude;
  dst.gaitPhase = src.gaitPhase;
  dst.perfectStreak = src.perfectStreak;
  dst.supported = src.supported;
  dst.throttle = src.throttle;
  dst.steer = src.steer;
  dst.drift = src.drift;
  dst.driftLevel = src.driftLevel;
  dst.boost = src.boost;
  return dst;
}

function copyV(a: Vec3, b: Vec3): void {
  b.x = a.x;
  b.y = a.y;
  b.z = a.z;
}

function copyRope(a: RopeSnapshot, b: RopeSnapshot): void {
  b.active = a.active;
  b.phase = a.phase;
  copyV(a.anchor, b.anchor);
  copyV(a.tip, b.tip);
  b.length = a.length;
  b.tension = a.tension;
  b.elastic = a.elastic;
}

function copyTarget(a: TargetSnapshot, b: TargetSnapshot): void {
  b.valid = a.valid;
  copyV(a.point, b.point);
  copyV(a.normal, b.normal);
  b.kind = a.kind;
  b.objectId = a.objectId;
}

// ---------------------------------------------------------------------------------------------
// Events: what happened this frame, for audio, effects, UI and modes

export type Medal = 'bronze' | 'silver' | 'gold';

/**
 * Units and meanings:
 * - `lineAttached.normal`: the surface's normal where the line landed (for the splat).
 * - `lineReleased.quality`: 0–1, how close to the sweet spot; `streak`: perfect releases in a row
 *   including this one (1 for the first), 0 when this release was not perfect.
 * - `landed.impact`: speed into the surface along its normal (m/s).
 * - `side` on `wallrunStart` and `nearMiss`: which side of the hero the wall is on.
 * - `leap`: a jump off a roof edge or a perch; `respawned`: the hero was put somewhere new (views
 *   should snap rather than blend).
 */
export type GameEvent =
  // movement (simulation)
  | { type: 'lineFired'; hand: Hand; target: Vec3 }
  | { type: 'lineAttached'; hand: Hand; point: Vec3; surface: SurfaceKind; normal?: Vec3 }
  | { type: 'lineFizzled'; hand: Hand }
  | { type: 'lineReleased'; hand: Hand; quality: number; perfect: boolean; boost: number; streak: number }
  | { type: 'zip'; hand: Hand }
  | { type: 'perched' }
  | { type: 'slingshotFired' }
  | { type: 'slingshotLaunched'; speed: number }
  | { type: 'landed'; impact: number; surface: SurfaceKind; roll: boolean }
  | { type: 'footstep'; foot: Hand; surface: SurfaceKind; speed: number }
  | { type: 'wallrunStart'; surface: SurfaceKind; side?: Hand }
  | { type: 'wallrunEnd' }
  | { type: 'wallJump'; hand: Hand }
  | { type: 'stumble' }
  | { type: 'diveStart' }
  | { type: 'diveEnd' }
  | { type: 'nearMiss'; distance: number; speed: number; side?: Hand }
  | { type: 'leap' }
  // driving (DESIGN §3.10): a drift starts turning to `side`, its sparks change colour, it ends
  // (a boost follows when it had charged), a mini-turbo fires
  | { type: 'driftStart'; side: Hand }
  | { type: 'driftLevel'; level: DriftLevel }
  | { type: 'driftEnd'; level: DriftLevel }
  | { type: 'boost'; level: DriftLevel; duration: number }
  | { type: 'respawned' }
  | { type: 'waterEnter' }
  | { type: 'waterExit' }
  | { type: 'flowLevel'; level: FlowLevel; previous: FlowLevel }
  // gameplay (modes)
  | { type: 'collect'; kind: 'spark'; id: number; count: number; total: number }
  | { type: 'ringPassed'; index: number; total: number }
  | { type: 'ringMissed'; index: number }
  | { type: 'challengeStart'; id: string }
  | { type: 'challengeEnd'; id: string; time: number; medal: Medal | null; best: boolean }
  // interface
  | { type: 'ui'; action: 'tap' | 'open' | 'close' | 'back' | 'toggle' };

export type GameEventType = GameEvent['type'];

// ---------------------------------------------------------------------------------------------
// Settings and progress (DESIGN §7, §11, §12.4)

export type AssistLevel = 'relaxed' | 'standard' | 'pro';
export type QualityLevel = 'auto' | 'low' | 'medium' | 'high';
export type TimeOfDay = 'morning' | 'day' | 'golden' | 'night';

export interface Settings {
  /** 0–1. */
  musicVolume: number;
  /** 0–1. */
  sfxVolume: number;
  assist: AssistLevel;
  quality: QualityLevel;
  anchorMarkers: boolean;
  cameraShake: boolean;
  reduceMotion: boolean;
  timeOfDay: TimeOfDay;
  /** The first-run tutorial has been completed or skipped. */
  tutorialDone: boolean;
  /** Free Swing's controls (challenges always use two hands). */
  controls: ControlScheme;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  musicVolume: 0.8,
  sfxVolume: 0.9,
  assist: 'standard',
  quality: 'auto',
  anchorMarkers: true,
  cameraShake: true,
  reduceMotion: false,
  timeOfDay: 'golden',
  tutorialDone: false,
  controls: 'stick',
});

/** Everything saved on the device besides settings. */
export interface Progress {
  /** 2 since the city was rebuilt as one city on the coast (ui/storage.ts migrates older progress). */
  version: 2;
  /** Best time per challenge id (s). */
  bestTimes: Record<string, number>;
  medals: Record<string, Medal>;
  /** Collected spark ids per planet seed. */
  sparks: Record<string, number[]>;
  /** Cosmetics unlocked by medals, and the one worn. */
  unlocked: string[];
  suit: string;
}
