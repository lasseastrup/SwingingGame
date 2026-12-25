/**
 * Input, the simulation's output, events and settings: the seams between the simulation and
 * everything that reacts to it (character, camera, effects, audio, UI, modes).
 *
 * Positions and directions are planet-local metres (see `contracts/world.ts`). Times from the input
 * layer are milliseconds on the `performance.now()` clock; simulation times are seconds.
 *
 * Owned by the orchestrator: change requests go through it (PLAN §3).
 */
import type { Loadout } from './cosmetics';
import { DEFAULT_LOADOUT } from './cosmetics';
import type { PropKind, TouchHow, VehicleKind } from './life';
import type { CarryId, CastId } from './story';
import type { AnchorKind, LeafSort, SurfaceKind, Vec3 } from './world';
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
 * Which controls play uses (DESIGN §2.4): two hands, or a stick and two buttons. Free driving and the
 * challenges use whichever the player has chosen; the story is always played with the stick.
 */
export type ControlScheme = 'hands' | 'stick';

/** The stick's deflection as the player sees it: x to the right, y up the screen (away from the camera); length 0..1. */
export interface StickState {
  x: number;
  y: number;
  /** From keys or a d-pad: eight ways, and nothing between them. */
  keys: boolean;
}

/** A press or release of a round button (HAND or SLAP, the stick scheme), stamped like a hand's. */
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
  /** The stick scheme: the HAND button (A), and its presses and releases since the previous frame. */
  action: HandState;
  actions: ActionEvent[];
  /** The SLAP button (B; VISION §5): slaps and high fives on the ground, tricks in the air. */
  slap: HandState;
  slaps: ActionEvent[];
}

export function newInputFrame(): InputFrame {
  return {
    left: { down: false, since: 0 },
    right: { down: false, since: 0 },
    events: [],
    pause: false,
    stick: { x: 0, y: 0, keys: false },
    action: { down: false, since: 0 },
    actions: [],
    slap: { down: false, since: 0 },
    slaps: [],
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

/**
 * The way up a house (DESIGN §3.12), with the stick: the thumb is at the house, and HAND takes hold of the edge of its
 * roof and pulls the car up on to it.
 */
export interface HaulSnapshot {
  /** The next press of HAND does that: it would take hold of `point`. */
  offered: boolean;
  /** The car is on its way up, by the arm that holds `point`. */
  on: boolean;
  /** `point` is the edge of the roof. (Of a taller house it is as far up the wall as the arm gets, and the next pull goes on from there.) */
  top: boolean;
  point: Vec3;
  /** Out of the wall there (unit, level). */
  normal: Vec3;
}

/** What the SLAP button does in the air (VISION §5): the stick picks one; centred, the car just poses. */
export type TrickId = 'frontflip' | 'backflip' | 'rollLeft' | 'rollRight' | 'spinLeft' | 'spinRight' | 'jazz';

/**
 * The trick in progress. Flips turn the car about its right axis, rolls about its forward axis, spins
 * about its up axis; `jazz` turns nothing (both hands out, wiggling).
 */
export interface TrickSnapshot {
  id: TrickId | null;
  /** How far the trick has turned the car (rad): grows from 0, 2π per turn, back to 0 when it ends on a whole turn. */
  angle: number;
  /** Whole turns finished in this trick (for `jazz`: whole half-seconds held). */
  turns: number;
}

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
   * With the stick and its one button (DESIGN §2.4): the hand the next press of HAND throws. Null with two
   * hands, where each has a button of its own.
   */
  nextHand: Hand | null;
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
  /** Metres above the ground or sea straight below, and which it is. */
  altitude: number;
  over: SurfaceKind;
  /** Gait cycle in [0, 1) while running or wall-running (0: left foot down); 0 otherwise. */
  gaitPhase: number;
  /** Perfect releases in a row. */
  perfectStreak: number;
  /** Standing on something: ground, a roof, a ledge, a perch. */
  supported: boolean;
  /** On a wall by its hands as well: HAND is held and the thumb is at the wall (DESIGN §3.7). */
  climbing: boolean;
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
  trick: TrickSnapshot;
  haul: HaulSnapshot;
  /** How strong gravity is here and now, 1 = the planet's own. Below 1 the Moon is leaning in. */
  gravityScale: number;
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
    nextHand: null,
    swingAngle: 0,
    speed: 0,
    flow: 0,
    flowLevel: 0,
    slingshotCooldown: 0,
    altitude: 0,
    over: 'ground',
    gaitPhase: 0,
    perfectStreak: 0,
    supported: false,
    climbing: false,
    throttle: 0,
    steer: 0,
    drift: 0,
    driftLevel: 0,
    boost: 0,
    trick: { id: null, angle: 0, turns: 0 },
    haul: { offered: false, on: false, top: false, point: vec3(), normal: vec3() },
    gravityScale: 1,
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
  dst.nextHand = src.nextHand;
  dst.swingAngle = src.swingAngle;
  dst.speed = src.speed;
  dst.flow = src.flow;
  dst.flowLevel = src.flowLevel;
  dst.slingshotCooldown = src.slingshotCooldown;
  dst.altitude = src.altitude;
  dst.over = src.over;
  dst.gaitPhase = src.gaitPhase;
  dst.perfectStreak = src.perfectStreak;
  dst.supported = src.supported;
  dst.climbing = src.climbing;
  dst.throttle = src.throttle;
  dst.steer = src.steer;
  dst.drift = src.drift;
  dst.driftLevel = src.driftLevel;
  dst.boost = src.boost;
  dst.trick.id = src.trick.id;
  dst.trick.angle = src.trick.angle;
  dst.trick.turns = src.trick.turns;
  dst.haul.offered = src.haul.offered;
  dst.haul.on = src.haul.on;
  dst.haul.top = src.haul.top;
  copyV(src.haul.point, dst.haul.point);
  copyV(src.haul.normal, dst.haul.normal);
  dst.gravityScale = src.gravityScale;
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
 * - `swingLow`: a moment before the car goes through the bottom of its arc, `altitude` metres above the
 *   street and about as fast as this swing gets; `swingSweet`: it has come round to where letting go pays best.
 * - `landed.impact`: speed into the surface along its normal (m/s).
 * - `side` on `wallrunStart` and `nearMiss`: which side of the hero the wall is on. `footstep.climb`: going up
 *   a wall, where each step is a hand's.
 * - `leap`: a jump off a roof edge or a perch; `respawned`: the hero was put somewhere new (views
 *   should snap rather than blend).
 * - `highFive.chain`: how many in a row, this one included; `quality`: 0–1, how square the hands met
 *   (≥ 0.8 is a *perfect* one). `who`: one of the cast, when it was not just anybody.
 * - `propHit.speed`: how fast the thing leaves (m/s). `vehicleHit.how`: bumped into, driven through,
 *   come off the hero after running into them, slapped, landed on, or grabbed as an anchor;
 *   `vehicleDown`: one that was driven through is back on the road, `speed` m/s downwards.
 * - `cue`: a moment of the story or of a system with a sound (and perhaps an effect) of its own;
 *   `position` when it happens somewhere rather than everywhere.
 */
export type GameEvent =
  // movement (simulation)
  | { type: 'lineFired'; hand: Hand; target: Vec3 }
  | { type: 'lineAttached'; hand: Hand; point: Vec3; surface: SurfaceKind; normal?: Vec3 }
  | { type: 'lineFizzled'; hand: Hand }
  | { type: 'lineReleased'; hand: Hand; quality: number; perfect: boolean; boost: number; streak: number }
  | { type: 'swingLow'; hand: Hand; speed: number; altitude: number }
  | { type: 'swingSweet'; hand: Hand }
  | { type: 'zip'; hand: Hand }
  /** The arm has hold of a house or of a marked place, and up it goes (or down, to a mark on a lower roof): all the way there (`top`), or as far up as the arm gets. */
  | { type: 'haul'; hand: Hand; top: boolean }
  | { type: 'perched' }
  | { type: 'slingshotFired' }
  | { type: 'slingshotLaunched'; speed: number }
  | { type: 'landed'; impact: number; surface: SurfaceKind; roll: boolean }
  | { type: 'footstep'; foot: Hand; surface: SurfaceKind; speed: number; climb?: boolean }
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
  // tricks (simulation, VISION §5): started; a whole turn done; let go on a whole turn (`turns` of
  // them); landed on in the middle of one
  | { type: 'trickStart'; trick: TrickId }
  | { type: 'trickTurn'; trick: TrickId; turns: number }
  | { type: 'trickEnd'; trick: TrickId; turns: number }
  | { type: 'trickBail'; trick: TrickId }
  // hands (the play layer, VISION §5)
  | { type: 'slap'; hand: Hand; position: Vec3; hit: SlapHit }
  | { type: 'highFive'; hand: Hand; position: Vec3; quality: number; chain: number; who?: CastId }
  | { type: 'propHit'; prop: PropKind; position: Vec3; speed: number; slapped: boolean }
  | { type: 'vehicleHit'; vehicle: VehicleKind; position: Vec3; speed: number; how: TouchHow }
  | { type: 'vehicleDown'; vehicle: VehicleKind; position: Vec3; speed: number }
  | { type: 'pickup'; item: CarryId; position: Vec3 }
  | { type: 'throw'; item: CarryId; position: Vec3 }
  | { type: 'caught'; item: CarryId; position: Vec3; good: boolean }
  // in among the leaves (the play layer): into a tree's crown, a little further through it, out of it
  // again; a hand that takes hold in one; a knock against its trunk, felt by all of the crown (`position`
  // is the middle of it then). `ink`: the leaves' own colour, linear; `wide`: half the crown's width (m)
  | { type: 'leaves'; what: 'in' | 'through' | 'out' | 'hold' | 'knock'; tree: number; sort: LeafSort; ink: readonly [number, number, number]; wide: number; position: Vec3; strength: number }
  // the chain and what it earns (the play layer): one more link; it banked; it broke
  | { type: 'chain'; label: string; points: number; links: number; multiplier: number }
  | { type: 'chainBanked'; fans: number; links: number; multiplier: number }
  | { type: 'chainLost' }
  | { type: 'fame'; level: number; previous: number }
  | { type: 'sticker'; id: string }
  | { type: 'unlock'; item: string }
  // the story (VISION §4)
  | { type: 'missionStart'; id: string }
  /** It is done. (One that is left in the middle says nothing: it is not over.) */
  | { type: 'missionEnd'; id: string }
  | { type: 'objective' }
  | { type: 'cue'; cue: CueId; position?: Vec3; strength?: number }
  // gameplay (modes)
  | { type: 'collect'; kind: 'spark' | 'glove' | 'bolt' | 'billboard'; id: number; count: number; total: number }
  | { type: 'ringPassed'; index: number; total: number }
  | { type: 'ringMissed'; index: number; penalty: number }
  | { type: 'challengeStart'; id: string }
  | { type: 'challengeEnd'; id: string; time: number; medal: Medal | null; best: boolean }
  // interface
  | { type: 'ui'; action: 'tap' | 'open' | 'close' | 'back' | 'toggle' };

export type GameEventType = GameEvent['type'];

/** What a slap met: nothing but air, or what kind of thing. */
export type SlapHit = 'air' | 'hand' | 'person' | 'prop' | 'vehicle' | 'wall' | 'clamp' | 'sign';

/**
 * Moments with a sound of their own that no other event covers. The first group is the advert and the
 * story, the second the crowd's voices, the third machines and small things.
 */
export type CueId =
  | 'armPop' | 'recordScratch' | 'paperShuffle' | 'lightsOn' | 'curtainFall' | 'setCrash' | 'titleSlam' | 'titleOut'
  | 'questionFall' | 'questionBounce' | 'questionAppear' | 'moonStir' | 'moonBlink' | 'moonWake' | 'giantFive' | 'hug' | 'gust' | 'float'
  | 'crowdGasp' | 'crowdCheer' | 'crowdAww' | 'crowdLaugh' | 'crowdClap' | 'crowdChant'
  | 'phoneRing' | 'phonePickUp' | 'phoneHangUp' | 'camera' | 'ticketPrint' | 'clampFly' | 'clampLock' | 'clampBreak'
  | 'moo' | 'meow' | 'purr' | 'honk' | 'splat' | 'boing' | 'bell' | 'doorbell' | 'firework' | 'timerTick' | 'timerWarn' | 'countdown' | 'go'
  | 'success' | 'fail' | 'cash' | 'equip' | 'stamp';

// ---------------------------------------------------------------------------------------------
// Settings and progress (DESIGN §7, §11, §12.4)

export type AssistLevel = 'relaxed' | 'standard' | 'pro';
export type QualityLevel = 'auto' | 'low' | 'medium' | 'high' | 'ultra';
/** `cycle`: the day goes round while you play. */
export type TimeOfDay = 'morning' | 'day' | 'golden' | 'night' | 'cycle';

export interface Settings {
  /** 0–1. */
  musicVolume: number;
  /** 0–1. */
  sfxVolume: number;
  /** 0–1: the cast (VISION §4). */
  voiceVolume: number;
  /** What the cast says, written along the bottom. */
  subtitles: boolean;
  assist: AssistLevel;
  quality: QualityLevel;
  anchorMarkers: boolean;
  cameraShake: boolean;
  reduceMotion: boolean;
  timeOfDay: TimeOfDay;
  /** The first-run tutorial has been completed or skipped. */
  tutorialDone: boolean;
  /** Which of the two the player drives with, the story apart. */
  controls: ControlScheme;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze({
  musicVolume: 0.8,
  sfxVolume: 0.9,
  voiceVolume: 1,
  subtitles: true,
  assist: 'standard',
  quality: 'auto',
  anchorMarkers: true,
  cameraShake: true,
  reduceMotion: false,
  timeOfDay: 'golden',
  tutorialDone: false,
  controls: 'stick',
});

/** How far the story has got (VISION §4). */
export interface StoryProgress {
  /** The commercial has been seen. */
  opened: boolean;
  /** Finished missions, by id. */
  done: string[];
  /** Things the story remembers between missions (who has been met, which call has been taken). */
  flags: string[];
  /** The mission somebody is in the middle of, and the beat of it they have got to: where Continue goes on. */
  bookmark: { mission: string; beat: string } | null;
}

/** Everything saved on the device besides settings. */
export interface Progress {
  /** 3 since the game has a story (ui/storage.ts migrates older progress). */
  version: 3;
  /** Best time per challenge id (s). */
  bestTimes: Record<string, number>;
  medals: Record<string, Medal>;
  /** Collected spark ids per planet seed. */
  sparks: Record<string, number[]>;
  story: StoryProgress;
  /** People who like you (VISION §5). */
  fans: number;
  /** Money. */
  bolts: number;
  /** Cosmetics owned (contracts/cosmetics.ts), and the ones worn. */
  owned: string[];
  loadout: Loadout;
  /** Stickers earned (src/meta/stickers.ts). */
  stickers: string[];
  /** Lost gloves and billboards found, per planet seed. */
  gloves: Record<string, number[]>;
  billboards: Record<string, number[]>;
  /** Running tallies for stickers and the album: high fives, props sent flying, metres swung… */
  stats: Record<string, number>;
}

export function newProgress(): Progress {
  return {
    version: 3,
    bestTimes: {},
    medals: {},
    sparks: {},
    story: { opened: false, done: [], flags: [], bookmark: null },
    fans: 0,
    bolts: 0,
    owned: [],
    loadout: { ...DEFAULT_LOADOUT },
    stickers: [],
    gloves: {},
    billboards: {},
    stats: {},
  };
}
