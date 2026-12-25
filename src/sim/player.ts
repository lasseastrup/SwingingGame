/**
 * The hero: a point mass with a collision sphere, two lines and a state machine over
 * `PlayerMode` (DESIGN §2–§4, §15.5).
 *
 * One fixed step (`step`) runs, in order:
 *   into the frame of what moves with the hero (a bus underneath, a blimp overhead) → timers and
 *   buffered presses → tricks → lines in flight (attach, zip) → forces (gravity, drag, soft catch,
 *   slingshot elastic, pump, steering, running, wall-run) → integrate → line constraints → collision
 *   and support → contacts become modes (landing, roll, wall-run, bounce, water, roof edge) →
 *   heading and mode → flow, near misses, footsteps → swing angles.
 * While an arm hauls the hero up a house, or to a marked place (DESIGN §3.12), it follows its way there
 * instead, which was looked at beforehand: no forces, no contacts.
 *
 * Presses and releases arrive between steps through `press` and `release`, stamped with the
 * simulation time they happened at (DESIGN §2.2). Positions are planet-local metres; "up" is away
 * from the planet's centre wherever the hero is.
 *
 * Engine-free and allocation-free in the step (events are the only objects made, a few a second).
 */
import type { DriftLevel, FlowLevel, GameEvent, Hand, PlayerMode, TargetSnapshot, TrickId } from '../contracts/game';
import type { TouchHow } from '../contracts/life';
import type { GroundSample, RayHit, SphereContact, StreetSample, SurfaceKind, Vec3, WorldQuery } from '../contracts/world';
import { OBJECT_IDS, newGroundSample, newRayHit, newSphereContact, newStreetSample } from '../contracts/world';
import { HaulFinder, copyHaul, newHaul, type Haul } from './haul';
import { Rope } from './rope';
import { BACK, StickSwing, arcFloor, newThrough, turnAsked, type Through, type Wish } from './swing';
import { Tricks } from './tricks';
import type { Tuning } from './tuning';
import { dragCoefficient } from './tuning';
import { DEG, addScaled, clamp, copy, cross, dot, len, lerp, normalize, projectOnPlane, rotateAround, set, smoothstep, sub, v3 } from './vec';

/** Where the hero gets its anchors from: the aim assist, through the simulation. */
export interface TargetSource {
  /** The anchor the hand's marker shows now. */
  target(hand: Hand): TargetSnapshot;
  /**
   * Recompute a hand's anchor right now (a press found none; maybe one just came into view). `anything`:
   * the stick's aim, which is choosy, settles for a poor swing too.
   */
  refresh(hand: Hand, anything?: boolean): TargetSnapshot;
}

export type EventSink = (e: GameEvent) => void;

/** The hero met something that moves: for the play layer to pass on to whoever owns it. */
export interface BodyTouch {
  /** The body's `objectId`. */
  id: number;
  how: Exclude<TouchHow, 'slap'>;
  /** Where the hero was. */
  point: Vec3;
  /** The push the hero gives it (m/s, for something the hero's size). */
  impulse: Vec3;
}

/** More than this many in one frame are not worth telling. */
const MAX_TOUCHES = 6;

/**
 * Where the hero's mechanical energy goes, by cause, in J/kg (½|v|² + g·r: gravity alone moves
 * energy between the two terms and books nothing). Diagnostics for the bots (tools/bots/diagnose.mjs);
 * the game never sets one, and then nothing is measured.
 *
 * Each block of the step books its exact change to its cause; inside the forces block, drag, pump,
 * the soft catch and the slingshot's elastic are booked from their power and the remainder goes to
 * `integrate` (the integrator's own error). `other` catches anything unaccounted for (it stays 0).
 */
export interface EnergyLedger {
  /** Energy at the last mark. */
  last: number;
  boost: number;
  zip: number;
  /** Lift-off, leaps, wall-jumps. */
  jump: number;
  /** A line landing: the dive bonus (the swing carry keeps the speed). */
  attach: number;
  drag: number;
  pump: number;
  catch: number;
  elastic: number;
  integrate: number;
  /** Running and water-running: speeding up to, or slowing down to, the run speed. */
  run: number;
  /** Line constraints: the radial velocity a taut line removes, the energy guard. */
  lines: number;
  /** Steps where a line reels in or takes up stretch: the motor's pull, and the swing it carries into. */
  reel: number;
  /** Walls, roofs and the ground: the speed into a surface that a contact removes. */
  collide: number;
  /** Contacts becoming modes: rolls, head-on bounces, the end of a wall-run, roof-edge leaps. */
  contacts: number;
  perch: number;
  other: number;
}

export type LedgerCause = Exclude<keyof EnergyLedger, 'last'>;

export function newEnergyLedger(): EnergyLedger {
  return {
    last: 0,
    boost: 0,
    zip: 0,
    jump: 0,
    attach: 0,
    drag: 0,
    pump: 0,
    catch: 0,
    elastic: 0,
    integrate: 0,
    run: 0,
    lines: 0,
    reel: 0,
    collide: 0,
    contacts: 0,
    perch: 0,
    other: 0,
  };
}

interface HandControl {
  down: boolean;
  /** Simulation time of the current press (s). */
  pressTime: number;
  /** This press fired a line (or a slingshot, a leap, a wall-jump). */
  fired: boolean;
  /** A press with no anchor waits this long for one (DESIGN §2.2). */
  buffered: boolean;
  bufferUntil: number;
  /** A press during a stumble: it fires when the stumble ends, if the finger is still down. */
  waiting: boolean;
}

function newHand(): HandControl {
  return { down: false, pressTime: -1e9, fired: false, buffered: false, bufferUntil: 0, waiting: false };
}

// Constants that are mechanics, not feel: they keep the physics robust and are not tuned per profile.

/** Press buffering window (DESIGN §2.2). */
const PRESS_BUFFER = 0.15;
/** The legs follow the ground down this far when running (curvature, slopes) before it is an edge (m). */
const SNAP_DOWN = 0.35;
/** Fastest step up onto a ledge while running (m/s), so a vault is not a one-step pop. */
const STEP_UP_SPEED = 7;
/**
 * Up on to a step (`vault`) goes at least this fast (m/s) who is meant to get on it: from its edge, a wheel's breadth over it, the car is
 * over it before it has fallen back. And the top of a step may be this much lower than where it was met (m): it is round.
 */
const STEP_ON = 2.2;
const STEP_ROUND = 0.15;
/** Moving up faster than this (m/s) is a jump: the feet do not stick to the ground. */
const JUMP_SPEED = 1.0;
/** Contact normals steeper than this (n·up) are floors, flatter than −this ceilings (cos 53°). */
const FLOOR_UP = 0.6;
const CEILING_UP = -0.5;
/** Wall-run: pull into the wall so the contact holds (m/s²), and steps without contact before it ends. */
const WALL_ADHESION = 4;
const WALL_LOST_STEPS = 4;
/** And with a hand on it: enough to stay on a mast no thicker than the car's own wheels. */
const HAND_ADHESION = 45;
/** A small error of course on a wall is steered out over this long (s). */
const WALL_STRAIGHTEN = 0.12;
/**
 * Climbing, it feels this far to either side (m) whether there is wall there too, and that deep (m), and keeps
 * away from where the wall ends by leaning so far the other way (rad), which it makes up its mind to at this rate (1/s).
 */
const CORNER_SIDE = 0.9;
const CORNER_DEEP = 1.2;
const CORNER_LEAN = 0.3;
const CORNER_RATE = 10;
/** How steeply a car that comes straight at a wall goes up it at first, though the thumb says along (1: 45°). */
const BANK_RISE = 0.45;
/** Out of a crack too narrow for it the car comes no faster than this (m, twice a step at most). */
const CRACK_STEP = 0.04;
/** Letting go this long after the arm did so by itself still counts as in time (s). */
const LATE = 0.15;
/** The best part of an arc never begins before its bottom (°), however fast it is: until then, nothing is thrown. */
const SWEET_FIRST = 0;
/** An arm that winds in no faster than this (m/s) has done with it. */
const WINDS = 2;
/** A flight that will be no higher than this (m) so soon (s) is no flight: the next line at once, or it ends on the road. */
const LOW_FLIGHT = 7;
const LOW_SOON = 0.3;
/** The bottom of the arc is told this long before it (s), so that a sound can swell up to it. */
const LOW_LEAD = 0.15;
/** How far off a wall the stick's car still has it (m), and how fast it closes the gap (m/s). */
const WALL_GRIP = 0.8;
const WALL_CLOSE = 8;
/** The most a hit throws the car up a wall (m/s). */
const WALL_UP = 19;
/** What stands out of a wall by less than the last of these (m) the wheels roll over: a ledge, a pilaster, the house next door. */
const LEDGES = [0.1, 0.35, 0.7, 1.1, 1.6, 2.2] as const;
/** They feel this far ahead for it (s), lift the car over it at this pace at most (m/s², m/s), and know the wall behind it again for this long (s). */
const LEDGE_LOOK = 0.2;
const LEDGE_LIFT = 150;
const LEDGE_RISE = 12;
const LEDGE_PAST = 0.4;
/** Over the top of a wall during a wall-run: a push onto the roof (m/s). */
const MANTLE_PUSH = 3.5;
/** Peel off the wall at the end of a wall-run (m/s). */
const WALL_PEEL = 2;
/** A normal zip counts as 'zipping' for this long (s). */
const ZIP_TIME = 0.3;
/** The guided zip to a perch gives up after this long (s). */
const PERCH_ZIP_MAX = 1.6;
/** Rolling keeps speed but slows gently (m/s²). */
const ROLL_DECEL = 3;
/** Sideways grip when running: lateral velocity decays at this rate (1/s). */
const RUN_GRIP = 12;
/** A stumble on the ground skids out at this rate (1/s). */
const STUMBLE_FRICTION = 6;
/** Exit a dive below this angle (deg) or speed (m/s): hysteresis against flicker. */
const DIVE_EXIT_ANGLE = 20;
const DIVE_EXIT_SPEED = 12;
/** Flow level hysteresis: a level is lost this far below its threshold. */
const FLOW_LEVEL_HYSTERESIS = 3;
const FLOW_LEVELS = [30, 60, 90] as const;
/** Gait: metres per footstep at speed v is GAIT_BASE + GAIT_PER_MS·v. */
const GAIT_BASE = 1.2;
const GAIT_PER_MS = 0.1;
/** Near misses are looked for at 30 Hz, at most once a second. */
const NEAR_MISS_EVERY = 4;
const NEAR_MISS_COOLDOWN = 1;
/** The arms come out of the car's side windows, this far to the side of and above the centre of mass (m). */
const HAND_SIDE = 0.6;
const HAND_UP = 0.05;
/** A second line landing this soon (s) after the first makes a double swing: pivots are balanced. */
const DOUBLE_PAIR_WINDOW = 0.35;
/** Slingshot: lines this close to straight across the hero count as passed through the gap. */
const SLING_MIN_STRETCH = 0.5;
/** How often a held turn looks for room again (s), the circles it tries (× the tightest), the arc's
 * segments, and how far past each segment's end a wall still counts (m, about the body's size). */
const TURN_CHECK = 1 / 30;
const TURN_TRIES = [1, 1.4, 2, 3] as const;
const TURN_ARC_STEPS = 3;
const TURN_MARGIN = 0.8;
/**
 * A turn needs somewhere to go: past its quarter circle, this much clear ahead in the new direction
 * (m). A quarter circle fits between the middle of an avenue and its facade, and ends facing it.
 */
const TURN_EXIT = 15;
/** A line pays out in a catch only while the hero moves away from it faster than this (m/s). */
const PAY_OUT_SPEED = 1;
/** Time constant of the turn rate's easing (s), and the rate above which a held turn is turning (rad/s). */
const TURN_EASE = 0.06;
const TURN_ACTIVE = 0.05;
/**
 * A held turn settles the swing to the bottom of its arc between these angles turned (rad), or at
 * once while it waits for room; the settling eases in and out with this time constant (s).
 */
const SETTLE_FROM = 12 * DEG;
const SETTLE_TO = 40 * DEG;
const SETTLE_EASE = 0.1;
/**
 * Street-guided turns: the corner is looked for every GUIDE_STEP m along the hero's line up to
 * GUIDE_REACH ahead (and as much as GUIDE_BEHIND past it); its street must go on toward the turn for
 * GUIDE_CHECK; the turn steers at a point GUIDE_LOOKAHEAD seconds ahead along the corner (within
 * GUIDE_LOOK_MIN..MAX m), pulling up to GUIDE_ACCEL times `turnAccel`, and lets go of the corner once
 * GUIDE_DONE m down the new street.
 */
const GUIDE_STEP = 4;
const GUIDE_REACH = 48;
const GUIDE_BEHIND = 4;
const GUIDE_CHECK = 15;
const GUIDE_LOOKAHEAD = 0.5;
const GUIDE_LOOK_MIN = 8;
const GUIDE_LOOK_MAX = 18;
const GUIDE_ACCEL = 1.6;
const GUIDE_DONE = 30;
/** Hung over a corner, the swing's pivot leads the hero by at most this angle from overhead, and eases there over this long (s). */
const CORNER_LEAD = 55 * DEG;
const CORNER_EASE = 0.15;
/** Cosine of the widest angle between a cross street and the turn's side (50°). */
const GUIDE_SIDE_COS = Math.cos(50 * DEG);
/**
 * Driving (DESIGN §3.10): the gain from the angle between the nose and the stick to the turn rate
 * (1/s), so the nose eases onto the stick instead of overshooting it, and how long the wheels take to
 * turn (s). Whoever steers sharply wants to get round, so the car brakes by itself: from CORNER_FROM off
 * the nose, down to `driveCorner` of its speed by CORNER_TO, and by ABOUT_TO down to as good as nothing,
 * where it turns about on the spot. A stick further behind than BEHIND has no side: the car keeps the one
 * it is turning to.
 */
const DRIVE_GAIN = 8;
const DRIVE_WHEEL = 0.04;
const CORNER_FROM = 25 * DEG;
const CORNER_TO = 85 * DEG;
const ABOUT_TO = 140 * DEG;
const ABOUT_SPEED = 0.2;
const BEHIND = 150 * DEG;
/**
 * A drift (SLAP pressed in a turn, and held): how old the press may be (s); the stick's push below which it
 * neither starts nor goes on; how long the car must go straight before it is over, its nose at the stick and turning no faster than DRIFT_ROUND
 * (rad/s: with the thumb held over, the stick goes on round with the camera, and so does the slide); and how
 * long it lasts off the ground (s, a hop keeps it).
 */
const DRIFT_FRESH = 0.4;
const DRIFT_STICK = 0.4;
const DRIFT_SETTLE = 0.3;
const DRIFT_ROUND = 50 * DEG;
const DRIFT_AIR = 0.5;
/** A drift's slide reads as full at this angle between the nose and the travel. */
const DRIFT_FULL = 30 * DEG;
/**
 * In a drift the tyres still corner: the travel turns with the nose by this share of the nose's turn,
 * so the car slides round at speed instead of scrubbing it off sideways; the rest is the slide.
 */
const DRIFT_CARRY = 0.65;
/**
 * On the road a car goes up a wall when the thumb is at the wall, this near to straight into it, and else along it:
 * into it faster than GLANCE_FROM (m/s) it is turned that way, its nose this fast (rad/s), and keeps between
 * GLANCE_KEEP of its speed (hit square on) and nearly all of it.
 */
const WALL_MEANT = Math.cos(50 * DEG);
const GLANCE_FROM = 1.5;
const GLANCE_TURN = 16;
const GLANCE_KEEP = 0.6;
/** So long after it was last on the ground a car that hopped is still one on the road, to a wall (s). */
const ROAD_HOP = 0.25;
/** Past a tree trunk a car swerves this fast at most (m/s), and it costs this share of its speed. */
const TRUNK_SWERVE = 13;
const TRUNK_COST = 0.08;
/** Bumps into moving things slower than this are only leaning on them; faster ones than BUMP_HOP also hop (m/s). */
const BUMP_MIN = 2.5;
const BUMP_HOP = 9;
/** On its wheels a car is not thrown back by a bump as it is out of the air: this share of it. */
const BUMP_ROAD = 0.25;
/**
 * Through what gives way (DESIGN §3.11). Into it faster than CRASH_FROM (m/s) is a crash; slower is only leaning on it,
 * unless the thumb is at it: then it is shoved aside as if the car came at CRASH_LEAST.
 */
const CRASH_FROM = 1.2;
const CRASH_LEAST = 4;
/** What a family car costs of the speed it was met with, and by which power of their mass the others do. */
const CRASH_COST = 0.04;
const CRASH_HEAVY = 0.6;
/** The car's nose is this far ahead of its middle (m), and it meets things first. */
const CRASH_NOSE = 0.85;
/** What has been driven through is not there for the car for this long (s), and as long as they overlap. */
const CRASH_CLEAR = 0.5;
/** If they still do after this long it gets another push (s). */
const CRASH_AGAIN = 0.3;
/**
 * A house has an edge that a car can hang on by its belly. What moves has none: met at the rim of its roof it is as good
 * as met on top of it, or from the side, but for a contact more upright than this.
 */
const RIM = 0.98;
/** A moving thing that jumps further than this in one step was put somewhere else: let go of it (m). */
const FRAME_JUMP = 3;
/**
 * Hopped off (or on) a moving thing, the car goes on facing the way it did there for this long (s), which
 * is a hop's length, then comes round to its travel at this rate (rad/s).
 */
const RIDE_HOLD = 0.85;
const RIDE_TURN = 4;
/** The stick this far over picks a trick; nearer the middle it is jazz hands. */
const TRICK_STICK = 0.35;
/** A hero this close to a street's line, running within this angle of it, is in that street (m, °). */
const IN_STREET_MARGIN = 8;
const IN_STREET_COS = Math.cos(30 * DEG);
/**
 * Street steering: the gain from the angle off the street to the turn rate (1/s), how far ahead
 * the centring aims (m), and the slowest swing it steers (m/s).
 */
const STREET_GAIN = 3;
const STREET_LOOKAHEAD = 40;
const STREET_MIN_SPEED = 8;

/** The thumb is about in the way of the next ring (cosine of 35°): then it means that, and no house behind it. */
const AT_RING = 0.82;
/** A ring so much higher than the car (m) is worth going up a wall for. */
const RING_UP = 4;
/** The thumb is at a marked place that is no further than this from its way (cosine of 60°); at one that is only an offer, than this (35°). */
const AT_GOAL = 0.5;
const AT_OFFER = 0.82;
/** Over a marked place, no further off to a side than this share of the way down to it, there is no way about it: any thumb is at it. */
const RIGHT_OVER = 0.35;
/** Down as near as this to it is down there (m); and slower than this it needs no hand to help it down (m/s). */
const GOAL_ROOM = 12;
/**
 * A marked place no further off than this along the ground (m) needs no swing if it is down in the street, no higher
 * over it than this (m), for the car drives there; or if it is so far below the car (m), and that steeply (a slope).
 */
const NO_SWING = 35;
const IN_STREET = 4;
const BELOW = 8;
const BELOW_SLOPE = 0.5;
const SLOWLY = 11;
/** On the same roof as it and as near as this (m) is there, whatever stands beside it. */
const BY_IT = 6;
/** What an arm holds on to is what is marked, no further than this from the mark (m). */
const AT_MARK = 16;
/** Who stands no further than this in front of a wall (m) stands at its foot. */
const AT_FOOT = 3;
/** A street that goes on this much the thumb's way (cosine) is what the thumb means; looked for so far short of a house, and so much further on (m). */
const STREET_ON = 0.5;
/** With the thumb further than this off the way it goes (cosine of 22°) a fast car turns; and goes on doing so for so long after (s), if a house comes in between. */
const STRAIGHT = 0.927;
const TURN_HOLDS = 0.8;
const STREET_SHORT = 5;
const STREET_FURTHER = 18;
/** On its way up a house, the thumb pulled away from it for so long lets go (s); and faster up than this the car is not thrown then (m/s). */
const HAUL_AWAY = 0.12;
const HAUL_THROWN = 18;
/** So long after it was last on offer the way up a house can still be pressed for (s). */
const OFFER_HOLDS = 0.25;
/** Over the edge of a roof nothing is reached for until the car is down on it, or for so long (s). */
const OVER_EDGE = 1.1;
/**
 * Where an arm has hauled it to it drives gently for so long (s), or until the thumb lets go or HAND is pressed again; on
 * something that hangs in the air at this pace (m/s).
 */
const NEW_UP_HERE = 2.5;
const CREEP = 1.2;
/** On a line and slower than this (m/s) so long after it caught (s), a car only hangs there. */
const STILL = 1.5;
const STILL_FOR = 0.9;
/** What is no higher over the street than this is no roof, for who holds on to HAND (m). And off the ground for so long it has left it (s). */
const ROOF_HIGH = 5;
const LEFT_ROOF = 0.35;
/** The thumb pushes, and the car gets no faster than this for so long: there is something in its way (m/s, s). */
const BLOCKED = 5;
const BLOCKED_FOR = 0.5;

export class Player {
  // --- Physical state -------------------------------------------------------------------------
  readonly p = v3();
  readonly v = v3();
  /** Unit vector away from the planet's centre at `p`. */
  readonly up = v3(0, 1, 0);
  /** Unit tangent: where the hero faces and runs. */
  readonly heading = v3(1, 0, 0);
  mode: PlayerMode = 'airborne';
  modeTime = 0;
  /** Simulation time (s) at the start of the next step. */
  time = 0;

  readonly left = new Rope('left');
  readonly right = new Rope('right');
  private readonly handLeft = newHand();
  private readonly handRight = newHand();

  // --- Contact state --------------------------------------------------------------------------
  supported = false;
  supportSurface: SurfaceKind = 'ground';
  readonly supportNormal = v3();
  supportWater = false;
  /** Height of the centre of mass above the city ground or sea along the radius (m), and which it is. */
  altitude = 0;
  over: SurfaceKind = 'ground';
  wallContact = false;
  readonly wallNormal = v3();
  wallSurface: SurfaceKind = 'wall';
  /** Normal of the surface stood on or run along; zero when not in contact (snapshot). */
  readonly contactNormal = v3();
  surface: SurfaceKind = 'ground';

  // --- Timers and counters --------------------------------------------------------------------
  slingCooldown = 0;
  private slingTime = 0;
  private slingArmed = false;
  private readonly slingGap = v3();
  private readonly slingGapDir = v3();
  private stumbleLeft = 0;
  private rollLeft = 0;
  private zipLeft = 0;
  /** The stick's zip under way: how long it has pulled (s) and all the speed it gives (m/s). */
  private pullAge = 0;
  private readonly pullGives = v3();
  private lastZipTime = -1e9;
  private runTime = 0;
  private wallRunTime = 0;
  /** Which way there is more wall to climb on, −1 … 1 (`mindCorners`). */
  private wallSide = 0;
  private wallLost = 0;
  private wallClimb = false;
  /** The stick's car on a wall (`rideWall`): the wall it was on a step ago, and the way it is asked to go on it. */
  private readonly wallWas = v3();
  private readonly wallWay = v3();
  /** How far it is off the wall (m), how fast it is rising (m/s, below 0 back onto it), and whether something is in its way as it is. */
  private wallGap = 0;
  private wallRise = 0;
  private lifting = false;
  /** The last thing it rolled over: how far it stands out (m), and for how long that counts (s). */
  private ledge = 0;
  private ledgeLeft = 0;
  private ledgeIn = 0;
  diveTime = 0;
  perfectStreak = 0;
  private stillTime = 0;
  /** Freshly spawned: stand still until the first press instead of running off the roof. */
  standing = false;
  private nearMissCooldown = 0;
  private stepCount = 0;
  gaitPhase = 0;
  private footIndex = 0;

  // Perch (DESIGN §3.5).
  private perchZip = false;
  private perchStage = 0;
  private perchZipTime = 0;
  private readonly perchPoint = v3();
  private readonly perchWaypoint = v3();
  private readonly perchHeading = v3();

  // The way up a house (haul.ts, DESIGN §3.12): what HAND would do for the thumb as it is, and the one the car is on.
  readonly offer: Haul = newHaul();
  readonly hauling: Haul = newHaul();
  private readonly finder: HaulFinder;
  /** When it was last in a turn, fast (s). */
  private turnsAt = -Infinity;
  private haulArm: Hand = 'right';
  /** Where it takes the car, in the frame of what moves there, and how far that has come since (m). */
  private readonly haulLocal = v3();
  private readonly haulMoved = v3();
  private readonly roofWay = v3();
  /** Which way is back from there; for how long the thumb has pulled that way; until when nothing is reached for, over its edge (s). */
  private readonly haulBack = v3();
  private haulAway = 0;
  private overEdge = 0;
  /** It has come to a roof, and stays there with HAND held until it drives off it or the thumb comes down afresh. */
  private arrived = false;
  private blockedSince = 0;
  /** It is only on its way over that roof; and it is on a wall that an arm has pulled it up. */
  private passing = false;
  private pulledUp = false;
  /** For so long yet it drives as one does who has only just come up there (s). */
  private newUpHere = 0;
  /** What is offered is a marked place. */
  private toGoal = false;
  /** The last time there was an offer (s), and what it was: the edge of a roof, or a marked place. */
  private offeredAt = -Infinity;
  private offeredGoal = false;
  private readonly offered = v3();

  // --- Flow (DESIGN §3.8) -----------------------------------------------------------------------
  flow = 0;
  flowLevel: FlowLevel = 0;

  // The turning circle (steerSwing, turnRoom): the last radius found clear (0: none), when to look
  // again, and for which side.
  private turnRadius = 0;
  private turnCheckAt = -1;
  private turnSide = 0;
  /** The turn's rate now (rad/s, + to the left), easing toward what the room allows. */
  private turnRate = 0;
  /** How far this hold has turned so far (rad): the swing settles once it is a real turn. */
  private turnAngle = 0;
  /** How settled the turning swing is now (0..1 of `turnSettle`), easing toward what the turn asks. */
  private settle = 0;
  /** Street steering's turn rate now (rad/s, + to the left), and the street it last found. */
  private streetRate = 0;
  private readonly street: StreetSample = newStreetSample();
  // The street-guided turn (guideTurn): whether this hold has a corner to take, where its street
  // crosses the hero's line and which way it runs from there, and when to look for one again.
  private guiding = false;
  private guideCheckAt = -1;
  private readonly guideAt = v3();
  private readonly guideDir = v3();
  private readonly guideFrom = v3();
  /** How far short of the corner the hero still is, along the line it came in on (m), and the turn's look-ahead (m). */
  private guideLeft = 0;
  private guideLook = 0;
  private readonly guideSample: StreetSample = newStreetSample();
  private readonly probe = v3();
  /** The wall that pushed the car out last, this step (`pushOut`). */
  private readonly pushedBy = v3();

  // --- The stick and the action button (DESIGN §2.4) ------------------------------------------
  /** The stick scheme is on: the stick steers and runs, the action button fires (Simulation.setControls). */
  stickMode = false;
  /** Where the stick points (planet-local; its part along the ground counts) and how far (0..1). */
  private readonly stickDir = v3();
  private stickAmount = 0;
  /** The stick's direction along the ground at the hero, worked out where it is needed. */
  private readonly stickHere = v3();
  /** And where the thumb itself points, whatever the road makes of it: at a house, at a marked place. */
  private readonly thumbDir = v3();
  private readonly thumbHere = v3();
  /** Scratch for `angleTo` alone: its callers hold directions in the other scratch vectors. */
  private readonly angleAxis = v3();
  /**
   * The hand the action button is holding (null: up); whether its press was a jump from the ground
   * whose line is not out yet, and when the line goes out if the button is still held.
   */
  private actionHand: Hand | null = null;
  private actionJump = false;
  private actionFireAt = 0;
  /** The hand of the action button's last line: going straight on, the next is the other one. */
  private lastActionHand: Hand = 'right';

  /**
   * The button is held and no arm holds anything: another is to follow (`handOverHand`). Since when; into a
   * turn; or because there was nothing to take hold of when the thumb came down, which is no reason to wait.
   */
  private again = false;
  private againSince = 0;
  private turning = false;
  /** With the thumb over to the side of the line it hangs on: how much better the next hold would be (the aim's measure), and when that was found. */
  better = 0;
  betterAt = -1;
  private eager = false;
  /** When the thumb came down on the button, and since when the car it holds is on the road (−1: it is not). */
  private actionSince = 0;
  private downSince = -1;
  /** An arm that has let go by itself and has not said so yet (`letGo`), and since when. */
  private untold: Hand | null = null;
  private untoldAt = 0;

  /** The stick's swing: one line, honestly (swing.ts). */
  readonly swing: StickSwing;
  /** The next ring of a course, if there is one: what a thumb means that points about that way. */
  readonly through: Through = newThrough();
  private readonly wish = { dir: this.stickHere, amount: 0 };
  /** The places a mission has marked: what a thumb means that points about at one of them (`Simulation.setGoals`). */
  readonly goals: Vec3[] = Array.from({ length: 8 }, () => v3());
  goalCount = 0;
  goalsAreOffers = false;

  // --- Driving (DESIGN §3.10) -------------------------------------------------------------------
  /** How hard the car is driven (0..1) and how far its front wheels are turned (−1..1, + left). */
  throttle = 0;
  wheelSteer = 0;
  /**
   * How strong gravity is, 1 the planet's own (VISION §4: the Moon leans in). Set between steps by whoever
   * runs the simulation; a change moves no energy by itself, so the ledger is off by it for one step.
   */
  gravityScale = 1;
  // --- Hands beyond the lines, tricks, and things that move (VISION §5, §6) ---------------------
  readonly tricks = new Tricks(
    (e) => this.emit(e),
    () => this.addFlow(this.tuning.flowTrick),
  );
  /** The SLAP button: held now, and how many presses so far were slaps rather than tricks. */
  slapHeld = false;
  /** When SLAP went down (s): a press is good for one drift, and not for long. An arm held out for high fives is none. */
  private slapAt = -Infinity;
  slaps = 0;
  /**
   * Which arms there are to throw: one may be carrying a pizza, and for a while there are none
   * (VISION §4). The aim offers an arm that is not there nothing.
   */
  readonly arms = { left: true, right: true };
  /** The fastest the stick may drive the car (m/s), below its own top speed: the Normal Vehicle Test. */
  speedLimit = Infinity;
  /** Whether SLAP in free air is a trick; off, it is a slap there too (something to throw, a hand to meet). */
  tricksOn = true;
  /** What the hero met that moves, since `clearTouches`. */
  readonly touches: BodyTouch[] = Array.from({ length: MAX_TOUCHES }, () => ({ id: -1, how: 'bump' as const, point: v3(), impulse: v3() }));
  touchCount = 0;
  /** What the feet are on (its `objectId`; −1 the ground), and when that moves: the hero's place and nose in its frame. */
  private supportId = -1;
  /** What was driven through a moment ago: for how long yet it is not there for the car, and until it is pushed again (s). */
  private readonly ploughed = Array.from({ length: 12 }, () => ({ id: -1, left: 0, again: 0 }));
  private rideId = -1;
  private readonly rideLocal = v3();
  private readonly rideNose = v3();
  /** The step runs in the frame of what is ridden, or hung from: its velocity, taken out of `v` until the step's end. */
  private framed = false;
  private readonly frameV = v3();
  /** The velocity of the thing ridden at the end of the last step: the hero's own is on top of it. */
  private readonly rideV = v3();
  /** Time in the air since leaving a moving thing (s); −1 otherwise: see `updateHeading`. */
  private offRide = -1;
  /** Speed over whatever is underneath (m/s): on a bus, the car's own. */
  private groundSpeed = 0;
  private readonly bodyV = v3();
  private readonly crashV = v3();
  private readonly crashWay = v3();
  private readonly crashOwn = v3();
  /** What it is coming down on, if that is what the last `crash` was not one for. */
  private onto = -1;
  /** Of its own: whoever asks `crash` about what a ray has met is not done with that ray. */
  private readonly crashAt = v3();
  private readonly crashDown = v3();
  private readonly crashHit: RayHit = newRayHit();
  /** The drift: which way it turns (+1 left, −1 right, 0 none), how long it has charged (s), its level. */
  driftSide = 0;
  private driftTime = 0;
  driftLevel: DriftLevel = 0;
  /** How long the nose has sat at the stick (s): a drift ends after a moment of it. And off the ground. */
  private driftAligned = 0;
  private driftAir = 0;
  /** How fast the nose is coming round on the road (rad/s, + to the left). */
  private wheelTurn = 0;
  /** Off a wall it touched (`glance`): the nose still has so long (s) to come round to that way. */
  private glanceLeft = 0;
  private readonly glanceWay = v3();
  /** Since it was last on the ground (s). */
  offRoad = 0;
  /** The side a trunk is passed on (−1, 1; 0: none is), and for how long it stays that one (s). */
  private trunkSide = 0;
  private trunkLeft = 0;
  private trunkStep = -1;
  /** A mini-turbo's boost left (s). */
  boost = 0;

  private readonly turnIn = v3();
  private readonly arcFrom = v3();
  private readonly arcTo = v3();
  private readonly arcDir = v3();

  /** The release boost being pushed in (m/s in all), and how long it has been going (s). */
  private boostTotal = 0;
  private boostAge = 0;

  /** Diagnostics: set one to see where the energy goes (`EnergyLedger`); null in the game. */
  ledger: EnergyLedger | null = null;
  // Work done by the forces this step, booked to the ledger after integrating.
  private workDrag = 0;
  private workPump = 0;
  private workCatch = 0;
  private workElastic = 0;

  // --- Scratch --------------------------------------------------------------------------------
  private readonly prevP = v3();
  private readonly preV = v3();
  private readonly a = v3();
  private readonly t0 = v3();
  private readonly t1 = v3();
  private readonly t2 = v3();
  private readonly t3 = v3();
  private readonly hit: RayHit = newRayHit();
  private readonly ground: GroundSample = newGroundSample();
  /** The ground at a marked place. */
  private readonly groundThere: GroundSample = newGroundSample();
  private readonly contacts: SphereContact[] = [newSphereContact(), newSphereContact(), newSphereContact(), newSphereContact()];
  private readonly nearContacts: SphereContact[] = [newSphereContact(), newSphereContact()];
  private shrinkLeft = 0;
  private shrinkRight = 0;
  /** The energy this step may reach at most (the energy guard in `solveLines`). */
  private expectedEnergy = 0;

  constructor(
    private readonly world: WorldQuery,
    public tuning: Tuning,
    private readonly targets: TargetSource,
    private readonly emit: EventSink,
  ) {
    this.swing = new StickSwing(world, this);
    this.finder = new HaulFinder(world);
  }

  // =============================================================================================
  // Setup

  /** Put the hero at `position` (centre of mass), facing `heading`, at rest. */
  spawn(position: Vec3, heading: Vec3): void {
    copy(this.p, position);
    set(this.v, 0, 0, 0);
    this.updateUp();
    copy(this.heading, heading);
    this.normalizeHeading();
    this.left.reset();
    this.right.reset();
    this.swing.rest();
    Object.assign(this.handLeft, newHand());
    Object.assign(this.handRight, newHand());
    this.mode = 'airborne';
    this.modeTime = 0;
    this.supported = false;
    this.wallContact = false;
    this.stumbleLeft = this.rollLeft = this.zipLeft = 0;
    this.perchZip = false;
    this.offer.on = this.hauling.on = this.arrived = this.passing = this.pulledUp = false;
    this.haulAway = this.overEdge = this.newUpHere = 0;
    this.offeredAt = this.turnsAt = -Infinity;
    this.slingTime = 0;
    this.slingArmed = false;
    this.diveTime = 0;
    this.wallRunTime = 0;
    this.runTime = 0;
    this.stillTime = 0;
    this.standing = true;
    this.flow = 0;
    this.flowLevel = 0;
    this.perfectStreak = 0;
    this.slingCooldown = 0;
    this.lastZipTime = -1e9;
    this.boostTotal = 0;
    this.boostAge = 0;
    this.turnRate = 0;
    this.turnAngle = 0;
    this.settle = 0;
    this.streetRate = 0;
    this.guiding = false;
    this.guideCheckAt = -1;
    this.actionHand = null;
    this.actionJump = false;
    this.again = this.eager = false;
    this.untold = null;
    this.throttle = this.wheelSteer = 0;
    this.driftSide = this.driftTime = this.driftAligned = this.driftAir = 0;
    this.wheelTurn = this.glanceLeft = this.offRoad = this.trunkSide = this.trunkLeft = 0;
    this.driftLevel = 0;
    this.boost = 0;
    this.turnRadius = 0;
    this.turnCheckAt = -1;
    this.tricks.reset();
    this.slapHeld = false;
    this.slapAt = -Infinity;
    this.supportId = this.rideId = -1;
    for (const x of this.ploughed) {
      x.id = -1;
      x.left = 0;
    }
    this.framed = false;
    this.offRide = -1;
    this.touchCount = 0;
    // Settle onto whatever is underneath so a spawn on a roof starts running, not falling.
    this.supportCheck(1 / 120, false);
    this.setMode(this.supported ? (this.supportWater ? 'waterRun' : 'running') : 'airborne', false);
    this.noteContact();
    if (this.ledger) this.ledger.last = this.energy();
  }

  /** Contact normal for the snapshot: the surface stood on or run along. */
  private noteContact(): void {
    if (this.mode === 'wallrun') copy(this.contactNormal, this.wallNormal);
    else if (this.supported) copy(this.contactNormal, this.supportNormal);
    else set(this.contactNormal, 0, 0, 0);
  }

  /**
   * On its wheels, if there is something right under them: what is only looked at takes no steps, and would hang
   * there. (Who is in the middle of a flight stays in it.)
   */
  putDown(): void {
    if (this.mode !== 'airborne' || this.left.active || this.right.active || len(this.v) > 0.1) return;
    // As if it had stood there all along: then the legs reach down for the ground.
    this.supported = true;
    this.supportCheck(1 / 120, false);
    if (!this.supported) return;
    this.setMode(this.supportWater ? 'waterRun' : 'running', false);
    this.noteContact();
  }

  rope(hand: Hand): Rope {
    return hand === 'left' ? this.left : this.right;
  }

  handDown(hand: Hand): boolean {
    return this.hand(hand).down;
  }

  // =============================================================================================
  // Input (DESIGN §2.1, §2.2). `t` is the simulation time the finger touched or left the glass.

  press(hand: Hand, t: number): void {
    const h = this.hand(hand);
    if (h.down) return;
    this.mark('other');
    this.pressNow(hand, h, t);
    this.mark('jump');
  }

  private pressNow(hand: Hand, h: HandControl, t: number): void {
    h.down = true;
    h.pressTime = t;
    h.fired = false;
    this.standing = false;
    h.buffered = false;
    h.waiting = false;
    if (this.mode === 'stumbling') {
      h.waiting = true;
      return;
    }
    // A press during a guided zip to a perch, or a slingshot, ends it: the player takes over again.
    // A slingshot let go before the gap is no launch (no flow): only passing through it counts.
    if (this.perchZip) {
      this.perchZip = false;
      this.setMode('airborne');
    }
    if (this.mode === 'slingshot') this.endSlingshot(false);

    // Press both together (within the window): slingshot (DESIGN §3.6).
    const other = hand === 'left' ? 'right' : 'left';
    const oh = this.hand(other);
    const or = this.rope(other);
    const tgt = this.targets.target(hand);
    if (
      this.slingCooldown <= 0 &&
      oh.down &&
      oh.fired &&
      t - oh.pressTime <= this.tuning.slingWindow &&
      or.active &&
      !or.elastic &&
      !or.zipOnAttach &&
      (or.phase === 'flying' || t - or.attachedAt <= this.tuning.slingWindow) &&
      (tgt.valid || this.targets.refresh(hand).valid)
    ) {
      this.fireLine(hand, this.targets.target(hand), t);
      h.fired = true;
      this.startSlingshot();
      return;
    }
    this.pressAction(hand, t);
  }

  release(hand: Hand, t: number): void {
    const h = this.hand(hand);
    if (!h.down) return;
    h.down = false;
    h.buffered = false;
    h.waiting = false;
    const held = t - h.pressTime;
    const rope = this.rope(hand);
    const T = this.tuning;
    if (rope.active) {
      if (rope.elastic) return; // a slingshot runs on its own (DESIGN §3.6)
      if (h.fired && held <= T.tapTime) {
        // Tap: zip instead of swinging (DESIGN §3.5).
        if (rope.phase === 'flying') rope.zipOnAttach = true;
        else this.zip(rope, t);
        return;
      }
      if (rope.phase === 'flying') {
        // Held past a tap but the line has not landed (a far anchor): let it go without a swing.
        this.dropLine(rope);
        return;
      }
      this.releaseLine(rope, t);
      return;
    }
    // A tap with no line on the ground side-steps (DESIGN §2.1).
    if (!h.fired && held <= T.tapTime && this.supported && (this.mode === 'running' || this.mode === 'waterRun')) {
      const angle = (hand === 'left' ? 1 : -1) * T.sideStep * DEG;
      rotateAround(this.heading, this.heading, this.up, angle);
      rotateAround(this.v, this.v, this.up, angle);
    }
  }

  // --- The SLAP button, and what the play layer does to the hero (VISION §5) -----------------

  /**
   * SLAP pressed. In free air it is a trick, which one the stick says; on the ground, on a line or on
   * a wall it is a slap: counted here, dealt by the play layer, which knows what is there to hit.
   */
  slapPress(): void {
    if (this.slapHeld) return;
    this.slapHeld = true;
    this.slapAt = this.time;
    this.standing = false;
    if (this.tricksOn && this.inFreeAir()) this.tricks.press(this.trickWanted());
    else this.slaps++;
  }

  slapRelease(): void {
    if (!this.slapHeld) return;
    this.slapHeld = false;
    this.slapAt = -Infinity;
    this.tricks.release();
    for (const rope of this.ropes()) if (rope.active && rope.tow) this.dropLine(rope);
  }

  /** Nothing underneath, no line, no wall: room to turn over. (The hop over the edge of a roof has none: a slap there is meant for who is waiting on it.) */
  private inFreeAir(): boolean {
    return !this.supported && !this.left.active && !this.right.active && !this.perchZip && this.overEdge <= 0 && (this.mode === 'airborne' || this.mode === 'diving' || this.mode === 'zipping');
  }

  /**
   * The trick the stick asks for, judged from the way the car faces: forward and back flip, straight
   * to a side rolls that way, in between spins. With two hands there is no stick: the held side picks.
   */
  private trickWanted(): TrickId {
    if (!this.stickMode) return this.handLeft.down === this.handRight.down ? 'frontflip' : this.handLeft.down ? 'rollLeft' : 'rollRight';
    if (this.stickAmount < TRICK_STICK || !this.stickAlong()) return 'jazz';
    const off = this.angleTo(this.heading, this.stickHere) / DEG;
    const abs = Math.abs(off);
    if (abs < 32) return 'frontflip';
    if (abs > 148) return 'backflip';
    if (abs > 62 && abs < 118) return off > 0 ? 'rollLeft' : 'rollRight';
    return off > 0 ? 'spinLeft' : 'spinRight';
  }

  /**
   * A push that is not the player's doing (m/s, added): a hydrant's jet, a mattress, a cow. Upward, it
   * takes the hero off the ground.
   */
  push(dv: Vec3): void {
    this.mark('other');
    this.standing = false;
    addScaled(this.v, this.v, dv, 1);
    if (dot(dv, this.up) > JUMP_SPEED) {
      this.supported = false;
      if (this.mode === 'perched') this.setMode('airborne');
    }
    this.mark('jump');
  }

  /** Take an arm away (it is carrying something, or gone) or give it back; a line it holds is let go. */
  setArms(left: boolean, right: boolean): void {
    if (this.arms.left && !left) this.dropLine(this.left);
    if (this.arms.right && !right) this.dropLine(this.right);
    this.arms.left = left;
    this.arms.right = right;
  }

  /**
   * Hold on to a moving thing close by (`point` on it), to be pulled along the ground behind it for as
   * long as SLAP is held. False when that hand is busy, or the thing does not move.
   */
  tow(hand: Hand, objectId: number, point: Vec3): boolean {
    const rope = this.rope(hand);
    if (!this.slapHeld || rope.active || !this.arms[hand] || !this.world.toObject) return false;
    rope.reset();
    if (!this.world.toObject(objectId, point, rope.local)) return false;
    rope.active = true;
    rope.phase = 'flying';
    rope.tow = true;
    rope.bodyId = objectId;
    rope.objectId = objectId;
    rope.kind = 'body';
    rope.surface = 'prop';
    copy(rope.anchor, point);
    copy(rope.normal, this.up);
    this.handPosition(hand, rope.tip);
    rope.flightTime = rope.flightLeft = Math.max(0.06, this.distanceTo(point) / (this.tuning.lineSpeed * 0.25));
    rope.firedAt = this.time;
    this.emit({ type: 'lineFired', hand, target: { x: point.x, y: point.y, z: point.z } });
    return true;
  }

  /** Whether a vehicle is pulling the hero along. */
  get towed(): boolean {
    return this.left.towing || this.right.towing;
  }

  clearTouches(): void {
    this.touchCount = 0;
  }

  private touch(id: number, how: BodyTouch['how'], x: number, y: number, z: number): void {
    if (this.touchCount >= MAX_TOUCHES) return;
    const t = this.touches[this.touchCount++];
    t.id = id;
    t.how = how;
    copy(t.point, this.p);
    set(t.impulse, x, y, z);
  }

  // --- The stick and the action button (DESIGN §2.4) ----------------------------------------

  /** The stick scheme on or off (Simulation.setControls). Off, the stick is centred and the button up. */
  setStickMode(on: boolean): void {
    this.stickMode = on;
    if (!on) {
      this.stickAmount = 0;
      this.actionHand = null;
      this.actionJump = false;
      this.again = false;
      this.untold = null;
      this.offer.on = this.arrived = false;
      if (this.hauling.on) this.letGoHaul();
      if (this.driftSide !== 0) this.endDrift(false);
      this.boost = 0;
    }
  }

  /**
   * The stick (Simulation.setStick): a planet-local direction, of which the part along the ground
   * at the hero counts, and how far the stick is pushed (0..1; null or 0 for centred).
   */
  setStick(dir: Vec3 | null, amount: number, points: Vec3 | null = dir): void {
    if (!dir || !(amount > 0)) {
      this.stickAmount = 0;
      return;
    }
    copy(this.stickDir, dir);
    copy(this.thumbDir, points ?? dir);
    this.stickAmount = Math.min(1, amount);
  }

  /** Whether the action button is held, as the simulation knows it. */
  actionDown(): boolean {
    return this.actionHand !== null;
  }

  /**
   * The action button pressed. With the thumb at a house it is the way up that house, tap or hold (`lookUp`). Else on
   * the ground it jumps at once, and a line goes out only if the button is still held a tap later: a tap is a jump, a
   * hold a swing from the ground. Anywhere else it is a press of the hand the stick asks for (`nextHand`): a line at
   * once, a tap of it a zip, a hold a swing; a leap from a perch, a jump off a wall.
   */
  actionPress(t: number): void {
    if (this.actionHand) return;
    this.actionSince = t;
    this.downSince = -1;
    if (this.hauling.on || this.overEdge > 0) {
      // It is under way already: whoever drums on the button gets there no less.
      this.actionHand = this.haulArm;
      return;
    }
    this.arrived = false;
    this.newUpHere = 0;
    if (this.lookUp() || this.wasOffered()) this.haul(true);
    else this.setOff(t);
  }

  /** From the road a hop, and the arm after it; from anywhere else the arm. */
  private setOff(t: number): void {
    const hand = this.handNow();
    this.actionHand = hand;
    this.lastActionHand = hand;
    if (this.supported && (this.mode === 'running' || this.mode === 'waterRun' || this.mode === 'rolling')) {
      this.hop();
      this.actionJump = true;
      this.actionFireAt = t + this.tuning.tapTime;
      return;
    }
    this.press(hand, t);
  }

  private hop(): void {
    this.mark('other');
    this.standing = false;
    addScaled(this.v, this.v, this.up, this.tuning.stickJump);
    this.supported = false;
    this.mark('jump');
    this.emit({ type: 'leap' });
  }

  /** The action button let go: the end of the swing, a zip if it was a tap, nothing after a jump. */
  actionRelease(t: number): void {
    const hand = this.actionHand;
    if (!hand) return;
    this.actionHand = null;
    if (this.hauling.on) return;
    if (this.again && this.untold) {
      // The arm was a blink quicker than the thumb: that was the moment all the same.
      this.again = false;
      this.untold = null;
      this.payRelease(this.rope(hand), 1, true, false);
      return;
    }
    this.again = false;
    if (this.actionJump) {
      this.actionJump = false;
      return;
    }
    this.release(hand, t);
  }

  /**
   * The hand for the action button's next line: running on a wall, the one away from it (a jump off
   * it); else the side the stick points to, or, with the stick along the way or centred, the other
   * hand from last time, as a swing down a street takes turns. A hand with no anchor gives way to
   * one with.
   */
  nextHand(): Hand {
    if (this.hauling.on) return this.haulArm;
    let hand: Hand = this.lastActionHand === 'left' ? 'right' : 'left';
    if (this.offer.on) return this.arms[hand] ? hand : this.lastActionHand;
    if (this.mode === 'wallrun') return this.isAwayFromWall('left') ? 'left' : 'right';
    if (this.stickAmount > 0 && this.stickAlong()) {
      const f = this.t2;
      projectOnPlane(f, this.v, this.up);
      if (normalize(f, f) < 2) copy(f, this.heading);
      const off = this.angleTo(f, this.stickHere);
      // (Straight behind is no side: either arm will do, and it is not to be another one at every turn of the head.)
      if (Math.abs(off) > this.tuning.stickSide * DEG && Math.abs(off) < BEHIND) hand = off > 0 ? 'left' : 'right';
    }
    const other: Hand = hand === 'left' ? 'right' : 'left';
    if (!this.targets.target(hand).valid && this.targets.target(other).valid) hand = other;
    return hand;
  }

  /**
   * `nextHand` for a thumb that has come down. If nothing is marked for that hand, both arms look again, here
   * and now, and take what there is: whoever presses a button wants to see it do something.
   */
  private handNow(): Hand {
    const hand = this.nextHand();
    if (this.targets.target(hand).valid || this.targets.refresh(hand, true).valid || this.mode === 'wallrun') return hand;
    const other: Hand = hand === 'left' ? 'right' : 'left';
    return this.targets.refresh(other, true).valid ? other : hand;
  }

  /**
   * The button held (DESIGN §2.4). While it is, and no arm holds anything, the next hold is wanted, whatever
   * became of the last one: its arc was over, a wall took it, the car touched the road, or there was nothing
   * to reach for when the thumb came down. And with the stick pushed, the arms take turns by themselves: the
   * one that holds lets go at the end of its arc, or as soon as the stick goes over to the other side, and the
   * other reaches out: at once into a turn, else when the car falls again. Letting go in time oneself is what
   * earns the speed.
   */
  private handOverHand(hand: Hand): void {
    if (this.hauling.on) return;
    const T = this.tuning;
    const h = this.hand(hand);
    const climb = dot(this.v, this.up);
    if (this.left.active || this.right.active) {
      this.again = this.eager = false;
      this.downSince = -1;
    } else {
      if (!this.again) {
        this.again = true;
        this.turning = false;
        this.againSince = this.time;
      }
      if (h.buffered) {
        h.buffered = false;
        this.eager = true;
      }
      this.reachOn(h, climb);
      return;
    }
    const rope = this.swung();
    if (!rope || rope.hand !== hand || this.stickAmount < 0.3 || this.time - rope.attachedAt < T.minSwingTime) return;
    // What it has come for takes the car along for as long as the arm holds. Anything else that flies or drives is a
    // hold like those on the houses: it hangs from that only while the thumb rests.
    const leash = rope.hung || (rope.bodyId >= 0 && this.isMarked(rope.anchor));
    if (leash && !this.leashed(rope)) return;
    const off = this.swing.off;
    const better = this.better > T.stickGrip && this.time - this.betterAt < 0.05;
    // Pulled right back, the stick means back. The line brings the car there by itself, at the end of its arc; what stands
    // behind it does so sooner.
    const back = Math.abs(off) > BACK;
    if (back && !leash && !better) return;
    const theta = this.swing.angleOf(rope);
    const side = hand === 'left' ? 1 : -1;
    // Over to the other side, or to this one with a better hold for it than the one it has: round this corner
    // and not the next.
    const over = !leash && (back || (this.swing.turns(T) && (this.nextHand() !== hand ? -off * side > 0 : better)));
    // (Hanging there and going nowhere, with the thumb at something, is no swing any more either.)
    const still = len(this.v) < STILL && this.time - rope.attachedAt > STILL_FOR;
    const end = leash || still || (!this.winds(rope) && ((theta > this.armEnd() * DEG && climb > 0) || (theta > 20 * DEG && climb < 1.5 && len(this.v) < T.holdSlow)));
    if (!end && !over) return;
    h.down = false;
    this.letGo(rope);
    if (over) this.tellLetGo();
    this.again = true;
    this.turning = over;
    this.againSince = this.time;
  }

  /** By a marked place, or on what carries it: the basket is marked, and the arm holds the balloon. */
  private isMarked(p: Vec3): boolean {
    for (let i = 0; i < this.goalCount; i++) {
      if (len(sub(this.t0, this.goals[i], p)) < AT_MARK) return true;
    }
    return false;
  }

  /** On the ground by something that has come down, and stands there too: the car would only go round it on its line. */
  private leashed(rope: Rope): boolean {
    if (!this.supported || this.time - rope.attachedAt < STILL_FOR || !this.world.velocityOf!(rope.bodyId, this.bodyV) || len(this.bodyV) > STILL) return false;
    sub(this.t0, rope.anchor, this.p);
    return dot(this.t0, this.up) < this.tuning.minLength;
  }

  /** The arm still draws the car in under its hold: however far to a side that is by then, the swing has only begun. */
  private winds(rope: Rope): boolean {
    return rope.closes && rope.reelRate > WINDS;
  }

  /** Where the arm of a held button lets go by itself (°). A slow swing is over sooner: the rest of its arc is only waiting. */
  private armEnd(): number {
    const T = this.tuning;
    return lerp(T.holdEnd - 0.75 * T.holdSweet, T.holdEnd, smoothstep(10, 18, len(this.v)));
  }

  /** Where the best part of this swing begins (°): the last stretch before that, as long as a thumb needs to follow the light. */
  private sweetFrom(rope: Rope): number {
    const T = this.tuning;
    // (On an arc as tight as it will be by then: the arm may still be winding in.)
    const turned = ((len(this.v) * T.sweetTime) / Math.max(4, Math.min(rope.length, rope.maxLength))) / DEG;
    return Math.max(SWEET_FIRST, this.armEnd() - Math.max(T.holdSweet, turned));
  }

  /** The button is held and no arm holds anything: is it time for the next, and is there something for it? */
  private reachOn(h: HandControl, climb: number): void {
    const T = this.tuning;
    if (this.mode === 'stumbling' || this.mode === 'perched') return;
    // Every landing has its own rest.
    if (!this.supported) this.downSince = -1;
    if (this.mode === 'wallrun') {
      // Up the wall for as long as the thumb is at it, pull after pull; along it for a moment, then off it into the next swing.
      this.eager = false;
      this.againSince = this.time;
      if (this.climbs()) {
        if (this.wallRunTime >= T.haulNext && (this.toGoal || !this.inTurn()) && this.lookUp()) this.haul(false);
        return;
      }
      if (this.wallRunTime < 0.4) return;
    } else if (this.supported) {
      // Down on the road: it gets its wheels under it, and is off again; at a house, up that.
      this.eager = false;
      this.againSince = this.time;
      if (this.downSince < 0) this.downSince = this.blockedSince = this.time;
      if (this.time - this.downSince < T.holdRest) return;
      if (this.stickAmount < 0.3 || this.groundSpeed > BLOCKED) this.blockedSince = this.time;
      // On a roof it is where it was going, unless it is only passing over it, or on the way to a ring. It drives on,
      // and off the edge; but where something stands in its way that is no way to go.
      if (this.onRoof() && !this.through.on && !(this.offer.on && this.toGoal) && (this.arrived || this.groundSpeed < T.holdRoof || this.atGoal())) {
        if (!this.arrived) this.blockedSince = this.time;
        this.arrived = true;
        // (One that is only passing over takes a breath, and is off again.)
        if (this.time - (this.passing && !this.atGoal() ? this.downSince : this.blockedSince) < BLOCKED_FOR) return;
      }
      // And so it is by a marked place down in the street, all the more where an arm has just put it down there.
      if ((this.newUpHere > 0 && !this.upThere()) || (this.comesDown() && this.time - this.blockedSince < BLOCKED_FOR)) return;
      if (this.offer.on && this.lookUp()) {
        this.haul(true);
        return;
      }
      if (!this.targets.target(this.nextHand()).valid) {
        // There may be nothing overhead up there: a parapet it hops over, unless what it has come for is on this side of it.
        if (this.onRoof() && this.time - this.blockedSince >= BLOCKED_FOR && !this.atGoal()) {
          this.downSince = this.time;
          this.hop();
        }
        return;
      }
      this.downSince = this.time;
    } else {
      if (this.overEdge > 0) return;
      // Flying at a house, with nothing but its wall in the way: over that; and to a marked place even out of a turn.
      if (this.offer.on && (this.toGoal || !this.inTurn()) && this.time - this.againSince > T.haulNext && !(this.offer.down && len(this.v) < SLOWLY && this.landsAtGoal()) && this.lookUp()) {
        this.haul(false);
        return;
      }
      if (!this.eager && this.comesDown()) return;
      // High up it falls a while first: that is where the speed is, and the street. A flight that goes through
      // the next ring is left alone, and one that would go under it is over sooner.
      const fall = lerp(T.holdFall, T.holdDrop, smoothstep(20, 42, this.altitude));
      const ring = this.landsAtGoal() ? 'through' : this.flight();
      // (Into a turn it reaches at once, whether the thumb went over while an arm still held or only now.)
      const turning = this.turning || this.turns();
      if (ring === 'through' || (!this.eager && ring !== 'under' && climb > -fall && this.altitude + LOW_SOON * Math.max(0, climb) > LOW_FLIGHT && !turning && this.time - this.againSince < 2)) return;
      if (!this.targets.target(this.nextHand()).valid) return;
    }
    h.down = false;
    this.again = this.eager = false;
    this.setOff(this.time);
    // The thumb has been down for longer than this arm: letting go of it is no tap.
    if (this.actionHand) this.hand(this.actionHand).pressTime = this.actionSince;
  }

  /** How much of a turn to that hand's side the thumb asks for (0…1): what that arm went by when it looked for its hold. */
  private asksTurn(hand: Hand): number {
    if (this.stickAmount <= 0 || !this.stickAlong()) return 0;
    const f = this.t2;
    projectOnPlane(f, this.v, this.up);
    if (normalize(f, f) < 3) copy(f, this.heading);
    const off = this.angleTo(f, this.stickHere);
    return Math.abs(off) > BACK ? 1 : turnAsked(hand === 'left' ? off : -off);
  }

  /** The thumb is over to one side of the way the car goes: a turn is what is asked for. */
  private turns(): boolean {
    const wish = this.wishNow();
    return wish.amount >= 0.3 && this.swing.turnsInFlight(wish, this.tuning);
  }

  /** Where the flight the car is on now gets to at the next ring: through it, under it, or neither in the time that counts. */
  private flight(): 'through' | 'under' | 'no' {
    const { through: ring, p, v, up } = this;
    if (!ring.on || this.eager) return 'no';
    const to = this.t0;
    sub(to, ring.center, p);
    const comes = dot(v, ring.normal);
    const t = comes > 4 ? dot(to, ring.normal) / comes : -1;
    if (t <= 0 || t > 1.4) return 'no';
    addScaled(to, to, v, -t);
    addScaled(to, to, up, 0.5 * this.tuning.gravity * this.gravityScale * t * t);
    const over = -dot(to, up);
    if (len(to) < 0.8 * ring.radius) return 'through';
    return over < -0.6 * ring.radius ? 'under' : 'no';
  }

  /** On a wall with HAND held and the thumb at it: the arms have it, and up it goes. (Under a ledge too deep to get round, no more.) */
  private climbs(): boolean {
    if (!this.stickMode || !this.actionHand || this.stickAmount < 0.3 || !this.stickAlong() || dot(this.stickHere, this.wallNormal) > -0.5 || this.ringBelow()) return false;
    return this.wallRunTime < this.tuning.wallRunTime || dot(this.v, this.up) > 2;
  }

  /** The next ring of a course is not up there: the thumb means it, and the wall is only in the way. */
  private ringBelow(): boolean {
    if (!this.through.on) return false;
    sub(this.t0, this.through.center, this.p);
    return dot(this.t0, this.up) < RING_UP;
  }

  /** On a wall by its hands as well as its wheels, as the snapshot says it. */
  get climbing(): boolean {
    return this.mode === 'wallrun' && this.climbs();
  }

  // --- Up a house (haul.ts, DESIGN §3.12) ------------------------------------------------------

  /**
   * What HAND does for the thumb as it is: is it at a house, and is there a way up that one? Into `offer`. Looked at as
   * often as the arms look for their next hold, for the marker, and once more when it counts.
   */
  lookUp(): boolean {
    const { offer } = this;
    offer.on = false;
    if (!this.canHaul() || !this.looksUp()) return false;
    this.offeredAt = this.time;
    this.offeredGoal = this.toGoal;
    copy(this.offered, this.toGoal ? this.finder.goal : offer.hold);
    return true;
  }

  /**
   * It was on offer a moment ago, for so long as an eye and a thumb need between them, and the view or the car has only
   * turned a little further since: then that is what the press was meant for, and it holds good.
   */
  private wasOffered(): boolean {
    const { offer, offered, roofWay: way, finder, tuning: T } = this;
    if (this.time - this.offeredAt > OFFER_HOLDS || this.mode === 'wallrun' || !this.canHaul()) return false;
    const g = T.gravity * this.gravityScale;
    this.toGoal = this.offeredGoal;
    if (this.toGoal) return finder.findPlace(this.p, this.v, offered, g, T, offer);
    projectOnPlane(way, sub(way, offered, this.p), this.up);
    const far = normalize(way, way);
    return finder.find(this.p, this.v, way, far + 2, g, T, offer);
  }

  private looksUp(): boolean {
    const { offer, roofWay: way, tuning: T } = this;
    // A marked place up on a roof comes first.
    const goal = this.goalMeant();
    this.toGoal = goal !== null && this.finder.findPlace(this.p, this.v, goal, T.gravity * this.gravityScale, T, offer);
    // (On that very roof it drives there, unless something stands in between; and on that very bus it is there.)
    if (this.toGoal && this.supported && this.supportId === offer.objectId && (offer.down ? this.onRoof() && this.drivesTo(offer.land) : this.supportId >= OBJECT_IDS.DYNAMIC)) this.toGoal = offer.on = false;
    if (this.toGoal) return true;
    const range = this.atHouse(way);
    if (range <= 0 || !this.finder.find(this.p, this.v, way, range, T.gravity * this.gravityScale, T, offer)) return false;
    if (goal !== null && this.comesDown() && this.isBefore(goal, offer.hold)) return (offer.on = false);
    // At speed a car means the house it flies at, with the thumb where it goes: with the thumb over it turns, and the
    // house is only in between. (On a wall that is one it races along, until the wheels have turned up it.) It means a
    // street that goes on, and not the house where that bends. And on the way to a ring it swings: up a house is for a
    // car that has come to a stand in front of it.
    const flat = this.t0;
    projectOnPlane(flat, this.v, this.up);
    const speed = len(flat);
    if (speed > T.haulPast && (dot(flat, offer.out) > -0.5 * speed || dot(flat, this.thumbHere) < STRAIGHT * speed)) offer.on = false;
    else if (speed > 4 && (this.ringBelow() || (this.mode !== 'wallrun' && !this.onRoof() && this.streetGoesOn(way, offer)))) offer.on = false;
    return offer.on;
  }

  /** Nothing on the straight way there, for a car on this roof, that is higher than what it drives up on to. */
  private drivesTo(place: Vec3): boolean {
    const { t0: from, t1: way, hit, tuning: T } = this;
    addScaled(from, this.p, this.up, T.stepUpHeight + 0.1 - T.standHeight);
    const far = normalize(way, sub(way, place, from));
    return far < BY_IT || !this.world.raycast(from, way, far, hit) || hit.objectId >= OBJECT_IDS.DYNAMIC || hit.surface === 'tree';
  }

  /** Whoever only holds on to HAND is on the way round a corner, or was a moment ago: the house in between is not what the thumb is at. */
  private inTurn(): boolean {
    return this.time - this.turnsAt < TURN_HOLDS;
  }

  /** Is it in a turn, fast? */
  private mindTurns(): void {
    if (this.supported || this.mode === 'wallrun' || this.stickAmount < 0.3 || !this.thumbPoints()) return;
    projectOnPlane(this.t0, this.v, this.up);
    const speed = len(this.t0);
    if (speed > this.tuning.haulPast && dot(this.t0, this.thumbHere) < STRAIGHT * speed) this.turnsAt = this.time;
  }

  /** An arm to spare, and nothing it holds on to. */
  private canHaul(): boolean {
    return this.stickMode && !this.hauling.on && !this.left.active && !this.right.active && (this.arms.left || this.arms.right) && this.mode !== 'stumbling';
  }

  /**
   * The marked place the thumb is at: of those about its way, or right below, the nearest to it; with the thumb let go, the
   * nearest of all. (What is only an offer has to be pointed at.) Null if there is none.
   */
  private goalMeant(): Vec3 | null {
    const points = this.stickAmount > 0.3 && this.thumbPoints();
    if (this.goalsAreOffers && !points) return null;
    let best: Vec3 | null = null;
    let least = Infinity;
    for (let i = 0; i < this.goalCount; i++) {
      const g = this.goals[i];
      sub(this.t0, g, this.p);
      const below = -dot(this.t0, this.up);
      projectOnPlane(this.t0, this.t0, this.up);
      const far = normalize(this.t0, this.t0);
      if (far > this.tuning.goalReach + 20) continue;
      const same = points && (this.goalsAreOffers || far > RIGHT_OVER * below) ? dot(this.t0, this.thumbHere) : 1;
      if (same < (this.goalsAreOffers ? AT_OFFER : AT_GOAL)) continue;
      const cost = far * (1.5 - same);
      if (cost >= least) continue;
      least = cost;
      best = g;
    }
    return best;
  }

  /** On the roof the marked place is on that the thumb is at, or as good as. */
  private atGoal(): boolean {
    const g = this.goalMeant();
    return g !== null && this.isHere(g);
  }

  private isHere(goal: Vec3): boolean {
    sub(this.t0, goal, this.p);
    return Math.abs(dot(this.t0, this.up)) < 4 && len(this.t0) < 25;
  }

  /** On the way to some marked place that is not here, wherever the thumb is now. */
  private hasFurtherToGo(): boolean {
    for (let i = 0; i < this.goalCount; i++) if (this.isHere(this.goals[i])) return false;
    return this.goalCount > 0;
  }

  /** The flight the car is on comes down by a marked place: no arm is to pull it out of that. (In the air nothing comes down.) */
  private landsAtGoal(): boolean {
    const goal = this.goalMeant();
    if (!goal || this.eager || (this.finder.floats && this.distanceTo(goal) < this.tuning.goalReach)) return false;
    const { v, up, t0: to } = this;
    sub(to, goal, this.p);
    const high = dot(to, up);
    const climb = dot(v, up);
    const g = this.tuning.gravity * this.gravityScale;
    const rest = climb * climb - 2 * g * high;
    if (rest < 0) return false;
    const t = (climb + Math.sqrt(rest)) / g;
    if (t < 0 || t > 2.5) return false;
    addScaled(to, to, up, -high);
    addScaled(to, to, v, -t);
    addScaled(to, to, up, climb * t);
    return len(to) < GOAL_ROOM;
  }

  /**
   * The marked place the thumb is at is near, and no swing gets there: it is down in the street, where wheels go, or
   * well below the car. However long HAND is held, no arm is to keep the car up here.
   */
  private comesDown(): boolean {
    const goal = this.goalMeant();
    if (!goal) return false;
    sub(this.t0, goal, this.p);
    const below = -dot(this.t0, this.up);
    projectOnPlane(this.t0, this.t0, this.up);
    const far = len(this.t0);
    if (far > NO_SWING) return false;
    if (below > Math.max(BELOW, BELOW_SLOPE * far)) return true;
    this.world.groundAt(goal, this.groundThere);
    return len(goal) - this.groundThere.radius < IN_STREET;
  }

  /** What is marked down in the street is on this side of that house, or at its foot: the thumb is at that, and at no house behind it. */
  private isBefore(goal: Vec3, house: Vec3): boolean {
    const { t0, t1, up } = this;
    projectOnPlane(t0, sub(t0, goal, this.p), up);
    projectOnPlane(t1, sub(t1, house, this.p), up);
    return len(t0) < len(t1) + AT_FOOT;
  }

  /** Which way the thumb looks for a house to go up, into `way`, and how far (m): 0 when it means nothing of the kind. */
  private atHouse(way: Vec3): number {
    const { tuning: T, up } = this;
    const thumb = this.stickAmount >= 0.3 && this.thumbPoints();
    if (this.mode === 'wallrun') {
      if (!thumb || dot(this.thumbHere, this.wallNormal) > -0.5 || this.ringBelow()) return 0;
      set(way, -this.wallNormal.x, -this.wallNormal.y, -this.wallNormal.z);
      projectOnPlane(way, way, up);
      normalize(way, way);
      return 3;
    }
    if (!thumb) {
      projectOnPlane(this.t0, this.v, up);
      if (len(this.t0) > 4) return 0;
      copy(way, this.heading);
      return T.haulNear;
    }
    copy(way, this.thumbHere);
    if (this.through.on) {
      sub(this.t0, this.through.center, this.p);
      projectOnPlane(this.t0, this.t0, up);
      normalize(this.t0, this.t0);
      if (dot(this.t0, way) > AT_RING) return 0;
    }
    return this.supported ? T.haulRoad : T.haulAir;
  }

  /** The street in front of that house does not end there: it bends, and the thumb means along it. */
  private streetGoesOn(way: Vec3, h: Haul): boolean {
    const { world, probe, up, guideSample: s } = this;
    if (!world.streetAt) return false;
    // Down here in front of its wall, which may be a long way under the edge.
    sub(probe, h.hold, this.p);
    const far = dot(probe, way) - STREET_SHORT;
    addScaled(probe, this.p, way, Math.max(0, far));
    if (!world.streetAt(probe, way, s) || dot(s.direction, way) < STREET_ON || s.distance > s.halfWidth + 3) return false;
    addScaled(probe, probe, s.direction, STREET_FURTHER);
    projectOnPlane(this.t1, s.direction, up);
    normalize(this.t1, this.t1);
    return world.streetAt(probe, this.t1, s) && s.distance <= s.halfWidth + 2;
  }

  /** On top of a house, and not just on a step or something that is parked. */
  private onRoof(): boolean {
    return this.upThere() && this.supportId < OBJECT_IDS.DYNAMIC;
  }

  /** Or of something that hangs in the air. */
  private upThere(): boolean {
    return this.supported && this.supportId >= 0 && this.altitude > ROOF_HIGH;
  }

  /** One press is for the whole house, however tall: from hold to hold the arms go on up it, unless the thumb is at something else by then. */
  private pullsOn(): void {
    if (this.mode === 'wallrun' && this.wallRunTime >= this.tuning.haulNext && this.stickAmount >= 0.3 && this.lookUp()) this.haul(false);
  }

  /** Up it goes (`offer`): the arm out to the edge, and the car after it. `asked`: that is what HAND has come down for. */
  private haul(asked: boolean): void {
    const hand = this.nextHand();
    const h = this.hauling;
    // Whoever only held on to HAND, and came at speed, has nothing to do up there: it is a way over. (Pull after pull up a tower is one way.)
    if (asked || this.toGoal) this.passing = false;
    else if (!this.pulledUp) this.passing = len(this.v) > this.tuning.haulPast;
    this.pulledUp = false;
    this.tellLetGo();
    copyHaul(this.offer, h);
    this.offer.on = false;
    copy(this.haulBack, h.out);
    // (Over the edge of a roof that a marked place is on it may go from any side.)
    if (this.toGoal) {
      projectOnPlane(this.haulBack, sub(this.haulBack, this.p, this.finder.goal), this.up);
      if (normalize(this.haulBack, this.haulBack) < 1) copy(this.haulBack, h.out);
    }
    this.haulArm = this.lastActionHand = hand;
    if (this.actionHand) this.hand(this.actionHand).down = false;
    if (asked) this.actionHand = this.actionHand ?? hand;
    this.actionJump = this.again = this.eager = false;
    this.haulAway = 0;
    const rope = this.rope(hand);
    rope.reset();
    rope.active = true;
    rope.pulling = true;
    const street = h.objectId < 0 && !h.air;
    rope.kind = street ? 'surface' : h.objectId >= 0 && h.objectId < OBJECT_IDS.DYNAMIC ? 'ledge' : 'body';
    rope.objectId = h.objectId;
    rope.surface = street ? 'ground' : h.air ? 'prop' : h.top ? 'roof' : 'wall';
    rope.firedAt = this.time;
    copy(rope.anchor, h.hold);
    copy(rope.normal, h.down ? this.up : h.out);
    set(this.haulMoved, 0, 0, 0);
    if (h.objectId >= OBJECT_IDS.DYNAMIC && this.world.toObject!(h.objectId, h.hold, rope.local)) {
      rope.bodyId = h.objectId;
      this.world.toObject!(h.objectId, h.land, this.haulLocal);
    }
    this.handPosition(hand, rope.tip);
    rope.flightTime = rope.flightLeft = Math.max(1 / 120, this.distanceTo(rope.anchor) / this.tuning.lineSpeed);
    rope.length = this.distanceTo(rope.anchor);
    this.emit({ type: 'lineFired', hand, target: { x: h.hold.x, y: h.hold.y, z: h.hold.z } });
    if (this.supported) this.emit({ type: 'leap' });
    this.supported = this.standing = this.wallContact = false;
    this.zipLeft = this.boostTotal = 0;
    this.setMode('zipping');
  }

  /** One step of the way up: along the path that was found, whatever the car weighs. */
  private haulStep(dt: number): void {
    const { hauling: h, p, v } = this;
    const path = this.finder.path;
    const rope = this.rope(this.haulArm);
    // The thumb pulls away from the house, or from the place: it lets go, and flies on with what it has.
    this.haulAway = this.stickAmount > 0.5 && this.thumbPoints() && dot(this.thumbHere, this.haulBack) > 0.5 ? this.haulAway + dt : 0;
    if (!rope.active || this.haulAway > HAUL_AWAY) {
      this.letGoHaul();
      return;
    }
    // What moves takes the way there along with it.
    if (rope.bodyId >= 0 && this.world.fromObject!(rope.bodyId, this.haulLocal, this.t0)) sub(this.haulMoved, this.t0, h.land);
    copy(this.prevP, p);
    const more = path.step(dt, this.tuning, p);
    addScaled(p, p, this.haulMoved, 1);
    set(v, (p.x - this.prevP.x) / dt, (p.y - this.prevP.y) / dt, (p.z - this.prevP.z) / dt);
    this.updateUp();
    this.world.groundAt(p, this.ground);
    this.altitude = len(p) - this.ground.radius;
    this.over = this.ground.water ? 'water' : this.ground.surface;
    rope.length = this.distanceTo(rope.anchor);
    if (more) return;
    rope.active = false;
    h.on = false;
    copy(v, path.end);
    if (rope.bodyId >= 0 && this.world.velocityOf!(rope.bodyId, this.bodyV)) addScaled(v, v, this.bodyV, 1);
    if (h.top) {
      this.overEdge = OVER_EDGE;
      this.arrived = true;
      // (Unless there is something it is on the way to, and that is not here. What hangs in the air is small.)
      this.newUpHere = rope.bodyId < 0 && (this.passing || this.through.on || this.hasFurtherToGo()) ? 0 : NEW_UP_HERE;
      this.setMode('airborne');
    } else if (h.air) {
      this.setMode('airborne');
      if (rope.bodyId >= 0 && this.actionHand) this.hangOn(rope);
    } else {
      copy(this.wallNormal, h.out);
      this.wallSurface = 'wall';
      this.startWallRun(false);
      this.pulledUp = true;
    }
  }

  /** Nothing to stand on up there, but something to hold on to: for as long as HAND is held the car hangs from it. */
  private hangOn(rope: Rope): void {
    const h = this.hand(rope.hand);
    this.actionHand = rope.hand;
    h.down = h.fired = true;
    h.pressTime = this.actionSince;
    rope.active = rope.hung = true;
    rope.pulling = false;
    rope.attachedAt = this.time;
    this.swing.begin(rope, this.tuning);
    rope.maxLength = rope.targetLength = rope.length;
    this.touch(rope.bodyId, 'grab', 0, 0, 0);
    this.setMode('swinging');
  }

  /** Let go on the way up. */
  private letGoHaul(): void {
    this.hauling.on = false;
    this.rope(this.haulArm).active = false;
    addScaled(this.v, this.v, this.up, Math.min(0, HAUL_THROWN - dot(this.v, this.up)));
    this.setMode('airborne');
  }

  /** One pull of the arms up the wall, where there is no edge in reach for a longer one: what a tap is anywhere else. */
  private heave(hand: Hand): void {
    const T = this.tuning;
    addScaled(this.v, this.v, this.up, clamp(T.wallSpeed + T.wallHeave - dot(this.v, this.up), 0, T.wallHeave));
    this.wallRunTime = 0;
    this.emit({ type: 'zip', hand });
  }

  /** What the thumb asks for now, along the ground here. */
  wishNow(): Wish {
    this.wish.amount = this.stickAmount > 0 && this.stickAlong() ? this.stickAmount : 0;
    return this.wish;
  }

  /** The stick's direction along the ground at the hero, into `stickHere`; false if it has none. */
  private stickAlong(): boolean {
    projectOnPlane(this.stickHere, this.stickDir, this.up);
    return normalize(this.stickHere, this.stickHere) > 1e-3;
  }

  /** Where the thumb itself points along the ground here, into `thumbHere`; false if nowhere. */
  private thumbPoints(): boolean {
    projectOnPlane(this.thumbHere, this.thumbDir, this.up);
    return normalize(this.thumbHere, this.thumbHere) > 1e-3;
  }

  /** The signed angle from horizontal unit vector `a` to `b` about the hero's up (+ to the left). */
  private angleTo(a: Vec3, b: Vec3): number {
    cross(this.angleAxis, a, b);
    return Math.atan2(dot(this.angleAxis, this.up), dot(a, b));
  }

  /** What a press does besides firing: leap from a perch, wall-jump, lift-off; then fire or buffer. */
  private pressAction(hand: Hand, t: number): void {
    const h = this.hand(hand);
    let target = this.targets.target(hand);
    if (!target.valid) target = this.targets.refresh(hand);

    if (this.mode === 'perched') {
      // From a perch a press is a leap, line or not (DESIGN §3.5).
      this.leap();
      h.fired = true;
    } else if (this.mode === 'wallrun' && this.climbs()) {
      // The thumb is at the wall: its hands take hold there, and nothing jumps off.
      this.heave(hand);
      h.fired = true;
      return;
    } else if (this.mode === 'wallrun' && this.isAwayFromWall(hand)) {
      this.wallJump(hand);
      h.fired = true;
      // Off the wall the car is going somewhere else, and there is more in reach.
      if (this.stickMode) target = this.targets.refresh(hand, true);
    } else if (target.valid && this.supported && this.mode !== 'stumbling') {
      // Lift-off (DESIGN §3.3): jump, then the line reels in so the swing starts in the air.
      addScaled(this.v, this.v, this.up, this.tuning.liftOffJump);
      this.supported = false;
    }

    if (target.valid) {
      this.fireLine(hand, target, t);
      h.fired = true;
    } else {
      // (An arm that is not there throws nothing that could fall short. And a jump off a wall is an answer.)
      if (this.arms[hand] && !(this.stickMode && h.fired)) this.emit({ type: 'lineFizzled', hand });
      h.buffered = true;
      h.bufferUntil = t + PRESS_BUFFER;
    }
  }

  // =============================================================================================
  // The step

  step(dt: number): void {
    this.mark('other');
    this.updateUp();
    this.enterFrame(dt);
    this.tickTimers(dt);
    this.mark('jump');
    if (this.tricks.id) {
      // A line or a wall ends a trick where it is; in free air it turns on.
      if (this.inFreeAir()) this.tricks.step(dt, this.tuning, this.trickWanted());
      else if (!this.supported) this.tricks.end();
    }
    this.flyLines(dt);
    this.mark('attach');

    if (this.mode === 'perched') {
      this.perchedStep(dt);
      this.mark('perch');
      this.finishStep(dt);
      return;
    }
    if (this.perchZip) {
      this.perchZipStep(dt);
      this.mark('perch');
      this.finishStep(dt);
      return;
    }
    if (this.hauling.on) {
      this.haulStep(dt);
      this.mark('perch');
      this.finishStep(dt);
      return;
    }

    const swung = this.swung();
    if (swung) {
      this.swing.steer(swung, this.wishNow(), this.tuning, dt);
    } else {
      this.steerSwing(dt);
      this.followStreet(dt);
      this.carryStep(dt);
    }
    this.mark('other');
    this.pullStep(dt);
    this.mark('zip');
    this.boostStep(dt);
    this.mark('boost');
    copy(this.prevP, this.p);
    this.forces(dt);
    // What the energy should be after this step, for the guard in `solveLines`: now, plus the work of
    // every force but gravity at the step's mean velocity (to O(g·a·dt²)).
    const g = this.tuning.gravity * this.gravityScale;
    const anx = this.a.x + this.up.x * g;
    const any = this.a.y + this.up.y * g;
    const anz = this.a.z + this.up.z * g;
    const w0 = anx * this.v.x + any * this.v.y + anz * this.v.z;
    const e0 = this.energy();
    addScaled(this.v, this.v, this.a, dt);
    if (this.mode === 'slingshot') {
      const before = this.ledger ? dot(this.v, this.v) : 0;
      this.limitSpeed(this.tuning.slingMaxSpeed);
      if (this.ledger) this.book('elastic', 0.5 * (dot(this.v, this.v) - before));
    }
    this.expectedEnergy = e0 + 0.5 * (w0 + anx * this.v.x + any * this.v.y + anz * this.v.z) * dt;
    addScaled(this.p, this.p, this.v, dt);
    if (this.ledger) {
      this.book('drag', this.workDrag * dt);
      this.book('pump', this.workPump * dt);
      this.book('catch', this.workCatch * dt);
      this.book('elastic', this.workElastic * dt);
      this.mark('integrate');
    }
    this.solveLines(dt);
    this.solveTow(dt);
    this.mark(this.shrinkLeft > 0 || this.shrinkRight > 0 ? 'reel' : 'lines');
    copy(this.preV, this.v);
    const wasSupported = this.supported;
    this.collide(dt);
    this.mark('collide');
    this.updateUp();
    this.afterContacts(dt, wasSupported);
    this.mark('contacts');
    this.finishStep(dt);
  }

  // --- Things that move ---------------------------------------------------------------------

  /**
   * What the hero stands on or hangs from may itself be moving. The whole step then runs in its frame:
   * the hero is carried along with it first, and its velocity is taken out of the hero's until
   * `leaveFrame`. Driving on a bus is driving on a street, and a swing from a blimp is a swing, with
   * nothing in between knowing better. On the standing city none of this touches a number.
   */
  private enterFrame(dt: number): void {
    this.framed = false;
    const world = this.world;
    if (this.rideId >= 0) {
      const id = this.rideId;
      this.rideId = -1;
      const q = this.t0;
      if (!this.supported) this.offRide = 0; // jumped since
      else if (world.fromObject!(id, this.rideLocal, q) && this.distanceTo(q) < FRAME_JUMP && world.velocityOf!(id, this.frameV)) {
        this.framed = true;
        copy(this.p, q);
        this.updateUp();
        // It turns: the car on it turns too.
        world.fromObject!(id, this.rideNose, this.t1);
        sub(this.heading, this.t1, this.p);
        this.normalizeHeading();
        // What the hero moves at on it is kept: taken off the speed it had then, given the one it has
        // now. It speeds up, brakes and corners without throwing anybody off.
        addScaled(this.v, this.v, this.rideV, -1);
      }
    }
    const riding = this.framed;
    // Anchors on moving things go where those have gone; the pivots with them.
    for (const rope of this.ropes()) {
      if (!rope.active || rope.bodyId < 0) continue;
      const q = this.t0;
      const there = world.fromObject!(rope.bodyId, rope.local, q) && world.velocityOf!(rope.bodyId, this.bodyV);
      sub(this.t1, q, rope.anchor);
      if (!there || len(this.t1) > FRAME_JUMP) {
        this.dropLine(rope);
        continue;
      }
      addScaled(rope.pivot, rope.pivot, this.t1, 1);
      copy(rope.anchor, q);
      if (rope.phase === 'attached') copy(rope.tip, q);
      if (rope.attached && !this.framed) {
        this.framed = true;
        copy(this.frameV, this.bodyV);
      }
    }
    if (!this.framed || riding) return;
    addScaled(this.p, this.p, this.frameV, dt);
    this.updateUp();
    addScaled(this.v, this.v, this.frameV, -1);
  }

  /** Out of the moving frame again, and remember the place on whatever is underneath for the next step. */
  private leaveFrame(): void {
    if (this.framed) {
      addScaled(this.v, this.v, this.frameV, 1);
      this.framed = false;
    }
    const world = this.world;
    if (!this.supported || this.supportId < OBJECT_IDS.DYNAMIC || !world.toObject) return;
    if (!world.toObject(this.supportId, this.p, this.rideLocal)) return;
    addScaled(this.t0, this.p, this.heading, 1);
    world.toObject(this.supportId, this.t0, this.rideNose);
    world.velocityOf!(this.supportId, this.rideV);
    this.rideId = this.supportId;
  }

  /**
   * Into something that moves (or would, if hit): it gets the shove and the hero bounces off, keeping
   * the speed along it, with a hop when it was a hard one. No stumble and no running along it: a
   * taxi is a bumper car, not a wall. False when it is not such a thing after all.
   */
  private bump(n: Vec3, id: number): boolean {
    const V = this.bodyV;
    if (!this.world.velocityOf?.(id, V)) return false;
    if (this.framed) addScaled(V, V, this.frameV, -1);
    const vn = (this.v.x - V.x) * n.x + (this.v.y - V.y) * n.y + (this.v.z - V.z) * n.z;
    if (vn >= 0) return true;
    const floor = dot(n, this.up) > FLOOR_UP; // its roof: the feet take care of that
    const hard = !floor && -vn > BUMP_MIN;
    const firm = this.stickMode && this.onRoad() ? BUMP_ROAD : 1;
    addScaled(this.v, this.v, n, -vn * (hard ? 1 + this.tuning.bumpRestitution * firm : 1));
    if (!hard) return true;
    if (-vn > BUMP_HOP) {
      addScaled(this.v, this.v, this.up, Math.min(5, -vn * 0.25) * firm);
      this.supported = false;
    }
    this.touch(id, 'bump', n.x * vn, n.y * vn, n.z * vn);
    return true;
  }

  /**
   * The car's nose, or the rest of it, is in something that moves. If that gives way (it has a mass) the car drives
   * on through it, in its line and at hardly less than its speed, and whoever owns the other hears how it was met, and
   * gets it out of the way (DESIGN §3.11). If the car is itself the one that is run into, the other has the worst of that
   * too: it comes off the car, which does not feel it. False when they meet as solid things do after all: it does not
   * give way, the car stands on it or holds on to it, is coming down on it rather than at it, or they only touch.
   */
  private crash(n: Vec3, id: number): boolean {
    this.onto = -1;
    const mass = this.world.massOf ? this.world.massOf(id) : Infinity;
    const V = this.crashV;
    if (mass === Infinity || !this.world.velocityOf!(id, V)) return false;
    let x = this.ploughed[0];
    for (const o of this.ploughed) {
      if (o.id === id) {
        x = o;
        break;
      }
      if (o.left < x.left) x = o;
    }
    const again = x.id === id;
    if (again) {
      x.left = Math.max(x.left, 0.1);
      if (x.again > 0) return true;
    } else if ((this.supported && this.supportId === id) || (this.left.active && this.left.bodyId === id) || (this.right.active && this.right.bodyId === id)) return false;
    const { up, crashWay: way } = this;
    const high = dot(n, up);
    if (high > RIM) return again;

    const v = copy(this.crashOwn, this.v);
    if (this.framed) addScaled(v, v, this.frameV, 1);
    const own = -dot(v, n);
    projectOnPlane(way, v, up);
    const speed = normalize(way, way);
    // Over its roof line and falling faster than it flies, or with its wheels as good as on the roof: that is a landing.
    if (!again && high > 0.15 && -dot(v, up) > speed) return false;
    if (!again && this.comesDownOn(id, way)) {
      this.onto = id;
      return false;
    }
    const meant = this.stickMode ? this.stickAmount > 0.3 && this.stickAlong() && dot(this.stickHere, n) < -0.5 : this.mode === 'running' && dot(this.heading, n) < -0.7;
    const met = sub(this.crashV, v, V);
    const closing = -dot(met, n);
    if (!meant && (own < CRASH_FROM || closing <= 0)) {
      if (closing < CRASH_FROM) return again;
      this.touch(id, 'glance', -n.x * closing, -n.y * closing, -n.z * closing);
    } else {
      // What is met squarely costs a little, what is only brushed nothing.
      const square = clamp(-dot(way, n), 0, 1);
      addScaled(this.v, this.v, way, -CRASH_COST * mass ** CRASH_HEAVY * square * Math.min(speed, Math.max(0, closing)));
      projectOnPlane(met, met, up);
      if (closing < CRASH_LEAST && meant) addScaled(met, met, n, closing - CRASH_LEAST);
      this.touch(id, 'crash', met.x, met.y, met.z);
    }
    x.id = id;
    x.left = CRASH_CLEAR;
    x.again = CRASH_AGAIN;
    return true;
  }

  /**
   * Falling, with nothing to hold on to, and the roof of it less than a step over the wheels: `vault` will see to that. (It
   * looks from somewhere else and the planet is round, so a step that would only just do is left to the crash.)
   */
  private comesDownOn(id: number, way: Vec3): boolean {
    const { up, crashHit: hit, crashDown: down } = this;
    if (this.supported || this.left.active || this.right.active || dot(this.v, up) >= 0) return false;
    const { bodyRadius, standHeight, stepUpHeight } = this.tuning;
    const step = stepUpHeight - 0.05;
    const from = this.crashAt;
    addScaled(from, this.p, way, CRASH_NOSE + bodyRadius + 0.25);
    addScaled(from, from, up, step - standHeight);
    set(down, -up.x, -up.y, -up.z);
    return this.world.raycast(from, down, step, hit) && hit.objectId === id && dot(hit.normal, up) > FLOOR_UP;
  }

  /** What gives way is met by the car's nose, before the rest of it is in there. */
  private noseIn(): void {
    if (!this.world.massOf) return;
    const way = this.crashOwn;
    copy(way, this.v);
    if (this.framed) addScaled(way, way, this.frameV, 1);
    projectOnPlane(way, way, this.up);
    if (normalize(way, way) < 3) return;
    addScaled(way, this.p, way, CRASH_NOSE);
    const n = this.world.collideSphere(way, this.tuning.bodyRadius, this.contacts);
    for (let i = 0; i < n; i++) if (this.contacts[i].objectId >= OBJECT_IDS.DYNAMIC) this.crash(this.contacts[i].normal, this.contacts[i].objectId);
  }

  /** Whether the car is driving through it at the moment. */
  private isThrough(id: number): boolean {
    if (id < OBJECT_IDS.DYNAMIC) return false;
    for (const x of this.ploughed) if (x.id === id) return true;
    return false;
  }

  /**
   * Pulled along behind a vehicle: the arm is a rope on the ground. It draws in to a comfortable
   * length, and past its length the hero comes along at the vehicle's speed; steering is still theirs.
   */
  private solveTow(dt: number): void {
    for (const rope of this.ropes()) {
      if (!rope.towing) continue;
      if (!this.world.velocityOf!(rope.bodyId, this.bodyV)) continue;
      if (this.framed) addScaled(this.bodyV, this.bodyV, this.frameV, -1);
      rope.length = Math.max(rope.targetLength, rope.length - 7 * dt);
      sub(this.t0, this.p, rope.anchor);
      const d = normalize(this.t0, this.t0);
      rope.taut = d >= rope.length - 0.02;
      rope.tension = rope.taut ? 0.5 : 0;
      if (d <= rope.length) {
        // Caught up with it: the arm is as long as it needs to be.
        rope.length = Math.max(this.tuning.towMin * 0.6, Math.min(rope.length, d + 0.5));
        continue;
      }
      addScaled(this.p, this.p, this.t0, rope.length - d);
      const vr = (this.v.x - this.bodyV.x) * this.t0.x + (this.v.y - this.bodyV.y) * this.t0.y + (this.v.z - this.bodyV.z) * this.t0.z;
      if (vr > 0) {
        addScaled(this.v, this.v, this.t0, -vr);
        rope.tension = clamp(0.4 + vr * 0.3, 0.4, 1);
      }
    }
  }

  /** ½|v|² + g·r per kilogram: what the ledger follows. */
  energy(): number {
    return 0.5 * dot(this.v, this.v) + this.tuning.gravity * this.gravityScale * len(this.p);
  }

  /** Book the energy change since the last mark (less what was booked by estimate) to `cause`. */
  private mark(cause: LedgerCause): void {
    const L = this.ledger;
    if (!L) return;
    const e = this.energy();
    L[cause] += e - L.last;
    L.last = e;
  }

  /** Book an estimated amount to `cause` inside a block whose remainder goes to the block's mark. */
  private book(cause: LedgerCause, amount: number): void {
    const L = this.ledger;
    if (!L) return;
    L[cause] += amount;
    L.last += amount;
  }

  // --- Timers, buffered presses -------------------------------------------------------------

  private tickTimers(dt: number): void {
    this.driveTimers(dt);
    // The action button held past a tap since a jump from the ground: the line goes out now, from
    // the hand the stick asks for now, and reels in like a lift-off's.
    if (this.actionJump && this.actionHand && this.time >= this.actionFireAt) {
      this.actionJump = false;
      const hand = this.handNow();
      this.actionHand = hand;
      this.lastActionHand = hand;
      this.press(hand, this.time);
      // (After a hop of its own the button has long been down: letting go of it now is no tap.)
      if (this.time - this.actionSince > 2 * this.tuning.tapTime) this.hand(hand).pressTime = this.actionSince;
      const rope = this.rope(hand);
      if (rope.active && rope.phase === 'flying') {
        rope.liftOff = true;
        // The arm goes up and the car after it: a start from the road is a leap, not a slide along it.
        addScaled(this.v, this.v, this.up, Math.max(0, this.tuning.stickLeap - dot(this.v, this.up)));
      }
    }
    if (this.stickMode) this.mindTurns();
    if (this.actionHand && !this.actionJump) this.handOverHand(this.actionHand);
    else if (this.pulledUp) this.pullsOn();
    if (this.untold && this.time - this.untoldAt >= LATE) this.tellLetGo();
    this.slingCooldown = Math.max(0, this.slingCooldown - dt);
    this.nearMissCooldown = Math.max(0, this.nearMissCooldown - dt);
    for (const x of this.ploughed) {
      if (x.id < 0) continue;
      x.again -= dt;
      if ((x.left -= dt) <= 0) x.id = -1;
    }
    this.zipLeft = Math.max(0, this.zipLeft - dt);
    this.overEdge = this.supported ? 0 : Math.max(0, this.overEdge - dt);
    if (this.arrived && this.offRoad > LEFT_ROOF && this.overEdge <= 0 && !this.hauling.on) this.arrived = false;
    if (this.rollLeft > 0) this.rollLeft = Math.max(0, this.rollLeft - dt);
    if (this.stumbleLeft > 0) {
      this.stumbleLeft -= dt;
      if (this.stumbleLeft <= 0) {
        this.stumbleLeft = 0;
        this.setMode(this.supported ? 'running' : 'airborne');
        // Presses made during the stumble fire now if the finger is still down.
        for (const hand of HANDS) {
          const h = this.hand(hand);
          if (h.down && h.waiting) {
            h.waiting = false;
            this.pressAction(hand, this.time);
          }
        }
      }
    }
    for (const hand of HANDS) {
      const h = this.hand(hand);
      if (!h.buffered) continue;
      if (!h.down || this.time > h.bufferUntil) {
        h.buffered = false;
        continue;
      }
      const target = this.targets.target(hand);
      if (target.valid && !this.rope(hand).active) {
        h.buffered = false;
        if (this.supported && this.mode !== 'stumbling') {
          addScaled(this.v, this.v, this.up, this.tuning.liftOffJump);
          this.supported = false;
        }
        this.fireLine(hand, target, this.time);
        h.fired = true;
      }
    }
    if (this.mode === 'slingshot') {
      this.slingTime += dt;
      // Out of time without passing through the gap: it lets go, and that is no launch.
      if (this.slingTime > this.tuning.slingMaxTime) this.endSlingshot(false);
    }
  }

  // --- Lines ----------------------------------------------------------------------------------

  private fireLine(hand: Hand, target: TargetSnapshot, t: number): void {
    this.tellLetGo();
    const rope = this.rope(hand);
    rope.reset();
    rope.active = true;
    rope.phase = 'flying';
    copy(rope.anchor, target.point);
    copy(rope.normal, target.normal);
    rope.kind = target.kind;
    rope.objectId = target.objectId;
    if (target.objectId >= OBJECT_IDS.DYNAMIC && this.world.toObject?.(target.objectId, target.point, rope.local)) rope.bodyId = target.objectId;
    this.handPosition(hand, rope.tip);
    const d = Math.sqrt((rope.tip.x - rope.anchor.x) ** 2 + (rope.tip.y - rope.anchor.y) ** 2 + (rope.tip.z - rope.anchor.z) ** 2);
    rope.flightTime = Math.max(1 / 120, d / this.tuning.lineSpeed);
    rope.flightLeft = rope.flightTime;
    rope.firedAt = t;
    rope.liftOff = this.supported || this.mode === 'running' || this.mode === 'rolling' || this.mode === 'waterRun';
    rope.diveTime = this.mode === 'diving' ? this.diveTime : 0;
    // Surface kind for the attach event: what the ray hit, or a feature's building.
    rope.surface = target.kind === 'tree' ? 'tree' : target.kind === 'body' ? 'prop' : target.kind === 'surface' ? 'wall' : 'roof';
    this.emit({ type: 'lineFired', hand, target: { x: target.point.x, y: target.point.y, z: target.point.z } });
  }

  /** Tips travel out; a line that arrives attaches (DESIGN §2.1: about 0.1 s). */
  private flyLines(dt: number): void {
    for (const rope of this.ropes()) {
      if (!rope.active || rope.phase !== 'flying') continue;
      rope.flightLeft -= dt;
      this.handPosition(rope.hand, this.t0);
      const f = Math.max(0, rope.flightLeft / rope.flightTime);
      // The tip leaves the hand and closes on the anchor.
      rope.tip.x = rope.anchor.x + (this.t0.x - rope.anchor.x) * f;
      rope.tip.y = rope.anchor.y + (this.t0.y - rope.anchor.y) * f;
      rope.tip.z = rope.anchor.z + (this.t0.z - rope.anchor.z) * f;
      if (rope.flightLeft <= 0) this.attach(rope);
    }
  }

  private attach(rope: Rope): void {
    const T = this.tuning;
    rope.phase = 'attached';
    copy(rope.tip, rope.anchor);
    rope.attachedAt = this.time;
    if (rope.bodyId >= 0) {
      // The far end feels it: a tug toward the hero.
      sub(this.t0, this.p, rope.anchor);
      normalize(this.t0, this.t0);
      this.touch(rope.bodyId, 'grab', this.t0.x * 3, this.t0.y * 3, this.t0.z * 3);
    }
    this.tricks.airTurns = 0; // caught by a line: that flight has paid in the swing
    if (this.hauling.on) {
      rope.taut = true;
      rope.tension = 1;
      this.addFlow(T.flowZip);
      this.emit({ type: 'lineAttached', hand: rope.hand, point: { x: rope.anchor.x, y: rope.anchor.y, z: rope.anchor.z }, surface: rope.surface, normal: { x: rope.normal.x, y: rope.normal.y, z: rope.normal.z } });
      this.emit({ type: 'haul', hand: rope.hand, top: this.hauling.top });
      return;
    }
    if (rope.tow) {
      copy(rope.pivot, rope.anchor);
      rope.length = this.distanceTo(rope.anchor);
      rope.targetLength = clamp(rope.length, this.tuning.towMin, this.tuning.towMax);
      this.emit({ type: 'lineAttached', hand: rope.hand, point: { x: rope.anchor.x, y: rope.anchor.y, z: rope.anchor.z }, surface: rope.surface, normal: { x: rope.normal.x, y: rope.normal.y, z: rope.normal.z } });
      return;
    }
    if (rope.zipOnAttach) {
      this.zip(rope, this.time);
      return;
    }
    if (this.stickMode) {
      this.swing.begin(rope, T);
      this.world.groundAt(rope.anchor, this.ground);
      const high = len(rope.anchor) - this.ground.radius;
      rope.maxLength = Math.max(T.minLength, high - arcFloor(this.altitude, high, len(this.v), this.asksTurn(rope.hand), this.through, T));
      rope.targetLength = rope.length;
      rope.touchedGround = this.supported;
      this.emit({
        type: 'lineAttached',
        hand: rope.hand,
        point: { x: rope.anchor.x, y: rope.anchor.y, z: rope.anchor.z },
        surface: rope.surface,
        normal: { x: rope.normal.x, y: rope.normal.y, z: rope.normal.z },
      });
      return;
    }
    this.placePivot(rope);
    // Both hands pressed one after the other: a double swing. Balance the two pivots so the swing
    // runs straight through the gap between them (DESIGN §3.6).
    const other = rope === this.left ? this.right : this.left;
    if (!rope.elastic && other.attached && !other.elastic && this.time - other.attachedAt < DOUBLE_PAIR_WINDOW) {
      this.balancePivots(rope, other);
      this.chooseLength(other, this.distanceTo(other.pivot));
    }
    const d = Math.max(0.01, this.distanceTo(rope.pivot));
    rope.length = d;
    rope.touchedGround = this.supported;
    this.emit({
      type: 'lineAttached',
      hand: rope.hand,
      point: { x: rope.anchor.x, y: rope.anchor.y, z: rope.anchor.z },
      surface: rope.surface,
      normal: { x: rope.normal.x, y: rope.normal.y, z: rope.normal.z },
    });
    if (rope.elastic) {
      rope.restLength = Math.max(T.minLength * 0.5, d * T.slingRestFraction);
      rope.targetLength = d;
      if (this.left.attached && this.right.attached && this.left.elastic && this.right.elastic) this.armSlingshot();
      return;
    }
    const L = this.chooseLength(rope, d);
    // Moving toward the anchor would leave the line slack until well past the bottom of the arc:
    // carry that speed into the swing instead, so the arc starts now (tuning: attachCarry), over a
    // few tenths of a second rather than in one jolt (carryTime).
    if (L >= d - 1e-3) {
      rope.carryLeft = 4 * T.carryTime + T.carryOnset;
      rope.carryAge = 0;
    }

    // A line caught out of a dive starts the swing with a bonus (DESIGN §3.7).
    if (rope.diveTime > 0) {
      const bonus = T.diveBonus * clamp(rope.diveTime / T.diveBonusTime, 0, 1);
      sub(this.t0, this.p, rope.pivot);
      normalize(this.t0, this.t0);
      projectOnPlane(this.t1, this.v, this.t0);
      if (normalize(this.t1, this.t1) > 1) addScaled(this.v, this.v, this.t1, bonus);
    }
  }

  /**
   * The line's length when it lands (DESIGN §3.3), with the hero `d` from its pivot. Ground
   * clearance: the bottom of the arc stays `clearance` above the ground under the pivot. A line
   * fired from the ground also reels in so the swing starts in the air. Returns the length.
   */
  private chooseLength(rope: Rope, d: number): number {
    const T = this.tuning;
    this.world.groundAt(rope.pivot, this.ground);
    const anchorHeight = len(rope.pivot) - this.ground.radius;
    rope.maxLength = Math.max(T.minLength, anchorHeight - T.clearance);
    let L = Math.min(d, anchorHeight - T.clearance);
    if (rope.liftOff) L = Math.min(L, d * T.liftOffReel);
    L = Math.max(L, Math.min(d, T.minLength));
    rope.length = d;
    rope.targetLength = L;
    rope.takeUp = 0;
    rope.taut = false;
    rope.catchTimer = -1;
    return L;
  }

  /**
   * A double swing hangs from the bar through both pivots, like a playground swing seat. Anchors at
   * different distances ahead, or at different heights, would skew or tilt that bar and swing the
   * hero off at an angle, so both pivots move to their mean distance ahead (along the travel
   * direction) and their mean height: the swing runs straight through the gap.
   */
  private balancePivots(a: Rope, b: Rope): void {
    const f = this.t1;
    const up = this.up;
    projectOnPlane(f, this.v, up);
    if (normalize(f, f) < 2) copy(f, this.heading);
    sub(this.t2, a.pivot, this.p);
    const aheadA = dot(this.t2, f);
    const upA = dot(this.t2, up);
    sub(this.t2, b.pivot, this.p);
    const aheadB = dot(this.t2, f);
    const upB = dot(this.t2, up);
    const ahead = (aheadA + aheadB) / 2;
    const height = (upA + upB) / 2;
    addScaled(a.pivot, a.pivot, f, ahead - aheadA);
    addScaled(a.pivot, a.pivot, up, height - upA);
    addScaled(b.pivot, b.pivot, f, ahead - aheadB);
    addScaled(b.pivot, b.pivot, up, height - upB);
  }

  /** A swing ends: judge the release (DESIGN §3.4) and let go. */
  private releaseLine(rope: Rope, t: number): void {
    const T = this.tuning;
    const theta = rope.thetaAt(t) / DEG;
    const swingTime = t - rope.attachedAt;
    // Letting go of one line of a double swing is not the end of the swing: no boost, no flow.
    // (A line fired just before letting go of the old one is not a double swing yet: that release
    // is judged, so overlapping left and right still pays.)
    const other = rope === this.left ? this.right : this.left;
    const midSwing = other.attached && !other.elastic && t - other.attachedAt >= T.minSwingTime;
    if (midSwing) {
      rope.active = false;
      this.emit({ type: 'lineReleased', hand: rope.hand, quality: 0, perfect: false, boost: 0, streak: this.perfectStreak });
      return;
    }
    const earned = swingTime >= T.minSwingTime;
    if (this.stickMode) {
      // Every way of letting go is good for something: on the way up for height, low down for speed (the
      // arm gives the car a pull up as it goes, or it would be on the road before the next line). Best of
      // all is as late as one dares: just before the arm would let go by itself, which pays nothing. That
      // is where the throw goes furthest, too, and nobody has to hit it to be paid something.
      const from = rope.wasSweet ? rope.sweetFrom : this.sweetFrom(rope);
      const good = earned ? smoothstep(-5, from, theta) * (1 - 0.7 * smoothstep(T.holdEnd + 8, T.holdEnd + 30, theta)) : 0;
      const perfect = earned && theta >= from && theta <= T.holdEnd + 3;
      const speed = len(this.v);
      const climbing = speed > 1 ? dot(this.v, this.up) / speed : 0;
      // (For a swing, not for a snatch at a line: the pull up has to be worth the swing it ends.)
      if (earned && rope.taut) addScaled(this.v, this.v, this.up, T.hop * smoothstep(T.minSwingTime, T.minSwingTime + 0.5, swingTime) * (1 - smoothstep(0.1, 0.5, climbing)));
      this.payRelease(rope, perfect ? 1 : 0.6 * good, perfect, earned);
      return;
    }
    let quality = 0;
    if (earned) {
      if (theta >= T.windowMin && theta <= T.windowMax) {
        // Peaks at the window's centre (40° on every profile) and never drops to nothing inside it.
        const centre = (T.windowMin + T.windowMax) / 2;
        const half = (T.windowMax - T.windowMin) / 2;
        quality = 0.25 + 0.75 * (1 - Math.abs(theta - centre) / half);
      } else if (T.boostFloor > 0 && theta > 0) {
        quality = T.boostFloor; // Relaxed: any rising release earns part of the boost (DESIGN §7)
      }
    }
    this.payRelease(rope, quality, earned && theta >= T.perfectMin && theta <= T.perfectMax, earned);
  }

  /**
   * The arm lets go by itself: the end of the swing, and nothing to be paid for. Nothing is said of it for a
   * moment, though (`LATE`): the thumb may be about to, and then that was the release, and a good one.
   */
  private letGo(rope: Rope): void {
    rope.active = false;
    if (!rope.touchedGround) this.addFlow(this.tuning.flowSwing);
    this.untold = rope.hand;
    this.untoldAt = this.time;
  }

  private tellLetGo(): void {
    if (!this.untold) return;
    const hand = this.untold;
    this.untold = null;
    this.perfectStreak = 0;
    this.emit({ type: 'lineReleased', hand, quality: 0, perfect: false, boost: 0, streak: 0 });
  }

  /** The end of a swing: its boost, its flow, and the word that goes out about it. */
  private payRelease(rope: Rope, quality: number, perfect: boolean, earned: boolean): void {
    const T = this.tuning;
    const boost = T.releaseBoost * (1 + this.flowLevel * T.flowLevelBonus) * quality;
    if (boost > 0) {
      // Pushed in over `boostTime` (boostStep), with whatever of the last one is still to come.
      const done = this.boostTotal * smoothstep(0, T.boostTime, this.boostAge);
      this.boostTotal = this.boostTotal - done + boost;
      this.boostAge = 0;
    }
    this.perfectStreak = perfect ? this.perfectStreak + 1 : 0;
    if (earned && !rope.touchedGround) this.addFlow(T.flowSwing);
    if (perfect) this.addFlow(T.flowPerfect);
    rope.active = false;
    this.emit({ type: 'lineReleased', hand: rope.hand, quality, perfect, boost, streak: this.perfectStreak });
  }

  /** Let go of a line with no judgement (a stumble, a cancelled line). */
  private dropLine(rope: Rope): void {
    if (!rope.active) return;
    rope.active = false;
    this.emit({ type: 'lineReleased', hand: rope.hand, quality: 0, perfect: false, boost: 0, streak: this.perfectStreak });
  }

  /** Tap: a sharp pull toward the anchor, then the line detaches (DESIGN §3.5). */
  private zip(rope: Rope, t: number): void {
    this.mark('other');
    this.zipNow(rope, t);
    this.mark('zip');
  }

  private zipNow(rope: Rope, t: number): void {
    const T = this.tuning;
    const since = t - this.lastZipTime;
    let strength = since < T.zipRepeatWindow ? T.zipRepeatFactor : 1;
    // (One thumb can tap five times a second. In time with the arm it gets five times as much out of it.)
    if (this.stickMode) strength = lerp(0.1, 1, smoothstep(0.35, 1, since));
    this.lastZipTime = t;
    rope.active = false;
    this.emit({ type: 'zip', hand: rope.hand });
    this.addFlow(T.flowZip);
    if (this.stickMode) {
      this.pull(rope, strength);
      return;
    }

    if (this.findPerch(rope)) {
      // Pre-zip travel direction is the way to leap on from the perch.
      projectOnPlane(this.perchHeading, this.v, this.up);
      normalize(this.perchHeading, this.perchHeading, this.heading);
      this.perchZip = true;
      this.perchStage = 0;
      this.perchZipTime = 0;
      this.setMode('zipping');
      return;
    }
    const d = this.t0;
    sub(d, rope.anchor, this.p);
    normalize(d, d);
    // A yank to at least `zipSpeed` toward the anchor (motion away from it is cancelled, motion
    // toward it faster than that is kept, never added to), plus a lift.
    const toward = dot(this.v, d);
    const pull = T.zipSpeed * strength;
    if (toward < pull) addScaled(this.v, this.v, d, pull - toward);
    addScaled(this.v, this.v, this.up, T.zipUp * strength);
    this.zipLeft = ZIP_TIME;
    this.supported = false;
  }

  /**
   * The stick's zip: one long pull of the arm. It goes where the thumb points, as far as that is where the
   * line goes too, it takes a fall out and throws the car a little up, and it never takes speed away that
   * goes the right way. What it gives comes over `zipTime` (`pullStep`), so it is felt as an
   * arm that pulls and not as a kick.
   */
  private pull(rope: Rope, strength: number): void {
    const T = this.tuning;
    const up = this.up;
    const d = this.t1;
    sub(this.t0, rope.anchor, this.p);
    projectOnPlane(d, this.t0, up);
    if (normalize(d, d) < 0.5) copy(d, this.heading);
    const wish = this.wishNow();
    const to = this.t2;
    if (wish.amount > 0) copy(to, wish.dir);
    else {
      projectOnPlane(to, this.v, up);
      if (normalize(to, to) < 2) copy(to, d);
    }
    const off = this.angleTo(d, to);
    const most = T.zipAim * DEG;
    if (Math.abs(off) > most) rotateAround(to, d, up, clamp(off, -most, most));
    const along = dot(this.v, to);
    const goal = Math.max(along, Math.min(along + T.zipAdd * strength, T.zipTop));
    const climb = dot(this.v, up);
    // (With what the car's weight takes off it meanwhile. One that climbs faster than that already gets
    // nothing: a tap is for getting up, not for going on up for ever.)
    const lift = Math.max(climb, T.zipLift * strength + T.gravity * this.gravityScale * T.zipTime);
    const g = this.pullGives;
    // Half of what goes across the way is left: it is a turn, not a new beginning.
    projectOnPlane(g, this.v, up);
    addScaled(g, g, to, -along);
    set(g, -0.5 * g.x, -0.5 * g.y, -0.5 * g.z);
    addScaled(g, g, to, goal - along);
    addScaled(g, g, up, lift - climb);
    const all = len(g);
    if (all > T.zipMost) set(g, (g.x * T.zipMost) / all, (g.y * T.zipMost) / all, (g.z * T.zipMost) / all);
    rope.active = true;
    rope.phase = 'attached';
    rope.pulling = true;
    rope.taut = true;
    rope.tension = 1;
    rope.length = this.distanceTo(rope.anchor);
    this.pullAge = 0;
    this.zipLeft = T.zipTime + ZIP_TIME;
    this.supported = false;
  }

  /** The pull of a zip, this step. */
  private pullStep(dt: number): void {
    for (const rope of this.ropes()) {
      if (!rope.active || !rope.pulling) continue;
      const T = this.tuning;
      const before = smoothstep(0, T.zipTime, this.pullAge);
      this.pullAge += dt;
      addScaled(this.v, this.v, this.pullGives, smoothstep(0, T.zipTime, this.pullAge) - before);
      rope.length = this.distanceTo(rope.anchor);
      if (this.pullAge >= T.zipTime) rope.active = false;
      return;
    }
  }

  /**
   * A zip to an anchor near a roof edge lands perched on it. Looks for the roof above the anchor:
   * a roof corner is on the edge already; a wall point is probed from just above the edge.
   */
  private findPerch(rope: Rope): boolean {
    if (rope.bodyId >= 0) return false; // a blimp is no place to crouch: zip up to it and land
    const T = this.tuning;
    const up = this.t1;
    normalize(up, rope.anchor);
    // Horizontal part of the anchor's normal: out of the building.
    const out = this.t2;
    projectOnPlane(out, rope.normal, up);
    if (normalize(out, out) < 0.1) return false;
    const probeHeight = rope.kind === 'surface' ? T.perchRange + 0.5 : 2;
    // Start above the edge and a little inside it, then look down for a roof.
    const s = this.t0;
    set(
      s,
      rope.anchor.x + up.x * probeHeight - out.x * 0.7,
      rope.anchor.y + up.y * probeHeight - out.y * 0.7,
      rope.anchor.z + up.z * probeHeight - out.z * 0.7,
    );
    set(this.t3, -up.x, -up.y, -up.z);
    if (!this.world.raycast(s, this.t3, probeHeight + 1.5, this.hit)) return false;
    if (dot(this.hit.normal, up) < 0.8 || this.hit.surface === 'ground' || this.hit.surface === 'water') return false;
    // The roof must be above the anchor (or at it, for a corner): not a lower roof behind it.
    if (this.hit.distance > probeHeight + 0.5) return false;
    copy(this.perchPoint, this.hit.point);
    // Approach from outside and above the edge, so the path does not clip it.
    set(
      this.perchWaypoint,
      this.hit.point.x + out.x * 1.6 + up.x * (T.standHeight + 1.2),
      this.hit.point.y + out.y * 1.6 + up.y * (T.standHeight + 1.2),
      this.hit.point.z + out.z * 1.6 + up.z * (T.standHeight + 1.2),
    );
    return true;
  }

  private perchZipStep(dt: number): void {
    const T = this.tuning;
    this.perchZipTime += dt;
    const goal = this.t0;
    if (this.perchStage === 0) copy(goal, this.perchWaypoint);
    else addScaled(goal, this.perchPoint, this.up, T.standHeight);
    sub(this.t1, goal, this.p);
    const d = normalize(this.t1, this.t1);
    const stepLen = T.perchZipSpeed * dt;
    copy(this.prevP, this.p);
    if (d <= stepLen) {
      copy(this.p, goal);
      if (this.perchStage === 0) this.perchStage = 1;
      else {
        this.perch();
        return;
      }
    } else addScaled(this.p, this.p, this.t1, stepLen);
    this.v.x = this.t1.x * T.perchZipSpeed;
    this.v.y = this.t1.y * T.perchZipSpeed;
    this.v.z = this.t1.z * T.perchZipSpeed;
    // The path is meant to be clear; if something is in the way, push out and keep going, and give
    // up if the zip takes far too long.
    this.pushOut(dt);
    if (this.perchZipTime > PERCH_ZIP_MAX) {
      this.perchZip = false;
      this.setMode('airborne');
    }
  }

  private perch(): void {
    this.perchZip = false;
    set(this.v, 0, 0, 0);
    addScaled(this.p, this.perchPoint, this.up, this.tuning.standHeight);
    this.updateUp();
    copy(this.heading, this.perchHeading);
    this.normalizeHeading();
    this.supported = true;
    this.supportSurface = 'roof';
    copy(this.supportNormal, this.up);
    this.setMode('perched');
  }

  private perchedStep(dt: number): void {
    set(this.v, 0, 0, 0);
    this.steerHeading(dt);
  }

  /** From a perch: a strong jump forward (DESIGN §3.5); the press also fires a line. */
  private leap(): void {
    const T = this.tuning;
    set(this.v, 0, 0, 0);
    addScaled(this.v, this.v, this.heading, T.leapForward);
    addScaled(this.v, this.v, this.up, T.leapUp);
    this.supported = false;
    this.setMode('airborne');
    this.emit({ type: 'leap' });
  }

  // --- Slingshot (DESIGN §3.6) ---------------------------------------------------------------

  private startSlingshot(): void {
    this.left.elastic = true;
    this.right.elastic = true;
    this.slingCooldown = this.tuning.slingCooldown;
    this.slingTime = 0;
    this.slingArmed = false;
    // A line that already landed becomes elastic from where it is now.
    for (const r of this.ropes()) {
      if (r.attached) {
        copy(r.pivot, r.anchor);
        r.restLength = Math.max(this.tuning.minLength * 0.5, this.distanceTo(r.anchor) * this.tuning.slingRestFraction);
      }
    }
    this.setMode('slingshot');
    this.emit({ type: 'slingshotFired' });
    if (this.left.attached && this.right.attached) this.armSlingshot();
  }

  /** Both elastic lines are on: remember the gap the hero is flung through. */
  private armSlingshot(): void {
    const A = this.left.anchor;
    const B = this.right.anchor;
    set(this.slingGap, (A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
    // The gap's normal: from the hero toward the gap, square to the line between the anchors.
    const axis = this.t0;
    sub(axis, B, A);
    normalize(axis, axis);
    sub(this.slingGapDir, this.slingGap, this.p);
    projectOnPlane(this.slingGapDir, this.slingGapDir, axis);
    this.slingArmed = normalize(this.slingGapDir, this.slingGapDir) > SLING_MIN_STRETCH;
  }

  private endSlingshot(launched: boolean): void {
    const wasActive = this.left.elastic || this.right.elastic;
    for (const r of this.ropes()) {
      if (r.elastic) {
        r.active = false;
        r.elastic = false;
      }
    }
    this.slingArmed = false;
    if (this.mode === 'slingshot') this.setMode(this.supported ? 'running' : 'airborne');
    if (wasActive && launched) {
      this.addFlow(this.tuning.flowSling);
      this.emit({ type: 'slingshotLaunched', speed: len(this.v) });
    }
  }

  // --- Forces -------------------------------------------------------------------------------

  private forces(dt: number): void {
    const T = this.tuning;
    const a = this.a;
    const up = this.up;
    const wallrun = this.mode === 'wallrun';
    const g = T.gravity * this.gravityScale * (!wallrun ? 1 : this.stickMode ? T.wallGravity : T.wallRunGravity);
    set(a, -up.x * g, -up.y * g, -up.z * g);

    // Quadratic drag (DESIGN §3.1); diving halves it, roughly.
    const k = dragCoefficient(T, this.stickMode) * (this.mode === 'diving' ? T.diveDragFactor : 1);
    const speed = len(this.v);
    addScaled(a, a, this.v, -k * speed);
    this.workDrag = -k * speed * speed * speed;
    this.workCatch = 0;
    this.workElastic = 0;

    // Lines: the soft catch and the slingshot's elastic pull.
    const swung = this.swung();
    for (const rope of this.ropes()) {
      if (!rope.attached || swung) continue;
      sub(this.t0, this.p, rope.pivot);
      const d = normalize(this.t0, this.t0);
      if (d < 1e-6) continue;
      const vr = dot(this.v, this.t0);
      if (rope.elastic) {
        const x = d - rope.restLength;
        if (x > 0) {
          const pull = T.slingStiffness * x + T.slingDamping * vr;
          addScaled(a, a, this.t0, -pull);
          this.workElastic -= pull * vr;
        }
        rope.tension = clamp(x / Math.max(1, rope.restLength * 3), 0, 1);
      } else if (rope.catchTimer >= 0) {
        // The first moments after going taut: a stiff spring, so a fast catch has some give (§3.3).
        const x = d - rope.length;
        if (x > 0) {
          const pull = T.catchStiffness * x + T.catchDamping * vr;
          if (pull > 0) {
            addScaled(a, a, this.t0, -pull);
            this.workCatch -= pull * vr;
          }
        }
      }
    }

    this.workPump = swung ? this.swing.forces(swung, a, T, 1 + this.flowLevel * T.flowLevelBonus) : this.pump(a);
    if (this.stickMode) this.stickSteer(dt);
    else this.steer(a, dt);

    // Ground movement: drive with the stick (DESIGN §3.10), or run along the heading (§3.7).
    this.throttle = 0;
    if (this.supported && !this.left.attached && !this.right.attached) {
      this.mark('other');
      if (this.stickMode && this.mode !== 'stumbling') this.drive(dt);
      else this.groundDrive(dt);
      this.mark('run');
    }
    if (this.throttle === 0) this.wheelSteer *= Math.exp(-8 * dt);
    if (wallrun) this.wallDrive(a, dt);
  }

  /**
   * Pump (DESIGN §3.3): below the anchor and moving, a push along the direction of travel, full at
   * the bottom of the arc and nothing at horizontal, fading out as the speed nears the soft cap.
   */
  private pump(a: Vec3): number {
    const T = this.tuning;
    if (T.pump <= 0) return 0;
    const pivot = this.swingPivot(this.t1);
    if (!pivot) return 0;
    sub(this.t0, this.p, this.t1);
    const d = normalize(this.t0, this.t0);
    if (d < 1) return 0;
    const cosT = -dot(this.t0, this.up);
    if (cosT <= 0) return 0;
    projectOnPlane(this.t2, this.v, this.t0);
    const vt = normalize(this.t2, this.t2);
    if (vt < 1) return 0;
    const cap = T.swingSoftCap * (1 + this.flowLevel * T.flowLevelBonus);
    const capFactor = clamp((cap - len(this.v)) / T.capBand, 0, 1);
    const push = T.pump * cosT * capFactor;
    addScaled(a, a, this.t2, push);
    return push * vt;
  }

  /**
   * The stick in the air with no line (DESIGN §2.4). There is nothing to push against up here: it is a
   * nudge the way the stick points, until the car drifts that way about as fast as it could throw itself.
   * What speed it has, it keeps. On the ground the car drives (`drive`); on a line, the line turns it.
   */
  private stickSteer(dt: number): void {
    if (this.supported || this.stickAmount <= 0 || this.mode === 'stumbling' || this.mode === 'slingshot' || this.mode === 'wallrun' || this.mode === 'perched') return;
    if (this.left.attached || this.right.attached || !this.stickAlong()) return;
    // Over the edge of a roof it comes down where there is room for it: on a narrow one a push further would be off the other side.
    if (this.overEdge > 0 && dot(this.stickHere, this.hauling.out) < -0.3) return;
    const T = this.tuning;
    const has = dot(this.v, this.stickHere);
    const may = T.airSpeed * this.stickAmount;
    if (has < may) addScaled(this.v, this.v, this.stickHere, Math.min(T.airPush * this.stickAmount * dt, may - has));
  }

  /** Holding a side with no line: turn on the ground, lean in the air (DESIGN §2.1). */
  private steer(a: Vec3, dt: number): void {
    if (this.mode === 'stumbling' || this.mode === 'slingshot' || this.mode === 'wallrun') return;
    const sign = this.steerSign();
    if (sign === 0) return;
    if (this.supported) {
      this.steerHeading(dt);
      return;
    }
    // Air: sideways, horizontal, square to the travel direction.
    const f = this.t2;
    projectOnPlane(f, this.v, this.up);
    normalize(f, f, this.heading);
    cross(this.t0, this.up, f); // left
    addScaled(a, a, this.t0, sign * this.tuning.airSteer);
  }

  /** +1 holding only left with no line on it, −1 only right, 0 otherwise. */
  private steerSign(): number {
    const l = this.handLeft.down && !this.left.active;
    const r = this.handRight.down && !this.right.active;
    return l === r ? 0 : l ? 1 : -1;
  }

  private steerHeading(dt: number): void {
    const sign = this.steerSign();
    if (sign === 0) return;
    const angle = sign * this.tuning.turnRate * DEG * dt;
    rotateAround(this.heading, this.heading, this.up, angle);
    if (this.supported) rotateAround(this.v, this.v, this.up, angle);
  }

  /** Running and water running: the horizontal velocity follows the heading. */
  private groundDrive(dt: number): void {
    const T = this.tuning;
    const up = this.up;
    if (this.mode === 'stumbling') {
      // A stumble on the ground skids to a stop.
      const k = Math.exp(-STUMBLE_FRICTION * dt);
      const vu0 = dot(this.v, up);
      this.v.x = (this.v.x - up.x * vu0) * k + up.x * vu0;
      this.v.y = (this.v.y - up.y * vu0) * k + up.y * vu0;
      this.v.z = (this.v.z - up.z * vu0) * k + up.z * vu0;
      return;
    }
    const vu = dot(this.v, up);
    const h = this.heading;
    let along = dot(this.v, h);
    // Lateral slip dies away quickly: feet grip.
    const lx = this.v.x - up.x * vu - h.x * along;
    const ly = this.v.y - up.y * vu - h.y * along;
    const lz = this.v.z - up.z * vu - h.z * along;
    const grip = Math.exp(-RUN_GRIP * dt);
    if (this.mode === 'rolling') {
      along = Math.max(0, along - ROLL_DECEL * dt);
    } else {
      const water = this.supportWater;
      const full = water ? T.waterJogSpeed : this.runTime > T.sprintAfter ? T.sprintSpeed : T.runSpeed + (T.sprintSpeed - T.runSpeed) * smoothstep(T.sprintAfter - 0.5, T.sprintAfter, this.runTime);
      const target = this.standing ? 0 : full;
      if (along < target) along = Math.min(target, along + T.runAccel * dt);
      else along = Math.max(target, along - (water ? T.waterDecel : T.runDecel) * dt);
      // The hands' run drives the car flat out; a held side turns its wheels.
      this.throttle = this.standing ? 0 : 1;
      this.wheelSteer = this.steerSign();
    }
    this.v.x = h.x * along + lx * grip + up.x * vu;
    this.v.y = h.y * along + ly * grip + up.y * vu;
    this.v.z = h.z * along + lz * grip + up.z * vu;
  }

  /**
   * Driving (DESIGN §3.10): the car turns its nose toward the stick and goes where its nose points,
   * for the tyres take the sideways slip away at once (`driveGrip`). The stick's push is the
   * throttle, and a sharp turn is braked into without being asked: the sharper, the slower and the
   * tighter, about turn on the spot. It slides only for who wants it to: with SLAP held in a turn a
   * hand goes down on the road, the tyres let go (`driftGrip`) while the nose turns faster, and the
   * car swings round nose first, charging a mini-turbo. A boost drives it past its top speed whether
   * the stick is pushed or not. Pulled along by a vehicle it is a water-ski: with the stick let go it
   * follows the arm, and the tyres hold it loosely, so it can be steered wide and comes swinging back.
   */
  private drive(dt: number): void {
    const T = this.tuning;
    const up = this.up;
    const h = this.heading;
    const vu = dot(this.v, up);
    projectOnPlane(this.t0, this.v, up);
    const speed = len(this.t0);
    if (this.glanceLeft > 0) {
      // Off a wall: it goes along it already, and the nose comes round.
      this.glanceLeft -= dt;
      projectOnPlane(this.glanceWay, this.glanceWay, up);
      normalize(this.glanceWay, this.glanceWay, h);
      const left = this.angleTo(h, this.glanceWay);
      const turn = clamp(left, -GLANCE_TURN * dt, GLANCE_TURN * dt);
      rotateAround(h, h, up, turn);
      this.wheelTurn = 0;
      this.wheelSteer = clamp(left, -1, 1);
      this.throttle = this.stickAmount;
      if (Math.abs(left - turn) < 0.02) this.glanceLeft = 0;
      return;
    }
    const stick = this.stickAmount > 0 && this.stickAlong();
    const towed = this.towed;
    const led = !stick && towed && this.towAlong();
    let off = 0;
    if (stick || led) {
      off = this.angleTo(h, this.stickHere);
      // Straight behind is no side: a turn once begun goes on round the way it went.
      const side = this.driftSide !== 0 ? this.driftSide : Math.sign(this.wheelTurn);
      if (off * side < 0 && Math.abs(off) > BEHIND) off += side * 2 * Math.PI;
    }
    this.driftStep(off, stick, speed, dt);
    const drifts = this.driftSide !== 0;

    // Slow, it turns on the spot; fast, as much as its tyres hold.
    const max = (T.driveTurnSlow + (T.driveTurn - T.driveTurnSlow) * clamp(speed / T.driveTurnSpeed, 0, 1)) * DEG;
    const turnMax = max * (drifts ? T.driftTurn : 1);
    const want = stick || led ? clamp(off * DRIVE_GAIN, -turnMax, turnMax) : 0;
    this.wheelTurn += (want - this.wheelTurn) * (1 - Math.exp(-dt / DRIVE_WHEEL));
    const rate = this.wheelTurn;
    rotateAround(h, h, up, rate * dt);
    if (drifts) rotateAround(this.v, this.v, up, DRIFT_CARRY * rate * dt);
    this.wheelSteer = clamp(rate / (T.driveTurn * DEG), -1, 1);

    // The travel along the new nose and across it.
    let along = dot(this.v, h);
    const lx = this.v.x - up.x * vu - h.x * along;
    const ly = this.v.y - up.y * vu - h.y * along;
    const lz = this.v.z - up.z * vu - h.z * along;
    const water = this.supportWater;
    this.throttle = stick ? this.stickAmount : 0;
    const sharp = Math.abs(off);
    const eases = drifts || led ? 1 : (1 - (1 - T.driveCorner) * smoothstep(CORNER_FROM, CORNER_TO, sharp)) * (1 - (1 - ABOUT_SPEED) * smoothstep(CORNER_TO, ABOUT_TO, sharp));
    let target = Math.min(T.driveSpeed, this.speedLimit) * this.throttle * eases;
    let accel = T.driveAccel;
    if (this.newUpHere > 0) {
      // The thumb goes on pushing as it did for the way up: that is no wish to race across the roof and off its other side.
      // (What hangs in the air is hardly wider than the car: there it only creeps.)
      this.newUpHere = stick && this.arrived ? this.newUpHere - dt : 0;
      target = Math.min(target, this.supportId < OBJECT_IDS.DYNAMIC ? T.roofPace : CREEP);
    }
    if (this.boost > 0 && this.speedLimit > T.driveSpeed) {
      target = Math.max(target, T.boostSpeed * eases);
      accel = T.boostAccel;
    }
    if (water) target *= 0.75;
    // The target is the speed over the ground: a slide's sideways part counts toward it, so a drift
    // is no faster than driving straight.
    const lat2 = lx * lx + ly * ly + lz * lz;
    const targetAlong = Math.sqrt(Math.max(0, target * target - lat2));
    if (along < targetAlong) along = Math.min(targetAlong, along + accel * dt);
    else along = Math.max(targetAlong, along - (towed ? 0.15 * T.driveBrake : stick && sharp > CORNER_FROM ? T.driveCornerBrake : T.driveBrake) * dt);
    const grip = Math.exp(-(drifts ? T.driftGrip : water || towed ? T.driveWaterGrip : T.driveGrip) * dt);
    this.v.x = h.x * along + lx * grip + up.x * vu;
    this.v.y = h.y * along + ly * grip + up.y * vu;
    this.v.z = h.z * along + lz * grip + up.z * vu;
  }

  /** The way the arm pulls, along the ground, into `stickHere`; false when nothing does. */
  private towAlong(): boolean {
    const rope = this.left.towing ? this.left : this.right;
    sub(this.stickHere, rope.anchor, this.p);
    projectOnPlane(this.stickHere, this.stickHere, this.up);
    return normalize(this.stickHere, this.stickHere) > 1;
  }

  /**
   * A drift is something the player does, never something that happens to them: it starts with SLAP pressed
   * while the stick is well off the nose at speed, keeps its side and charges the mini-turbo while it lasts.
   * Whoever has had SLAP down for a while already is holding an arm out for high fives, and only steers. It
   * ends when SLAP is let go, which fires what it charged, or when the car goes straight again; when the
   * stick is let go or turned the other way, or the car slows too much.
   */
  private driftStep(off: number, stick: boolean, speed: number, dt: number): void {
    const T = this.tuning;
    if (this.driftSide === 0) {
      if (this.time - this.slapAt < DRIFT_FRESH && stick && this.stickAmount >= DRIFT_STICK && speed >= T.driftMinSpeed && Math.abs(off) >= T.driftAngle * DEG && this.mode !== 'rolling' && !this.towed) {
        this.driftSide = off > 0 ? 1 : -1;
        this.slapAt = -Infinity;
        this.driftTime = this.driftAligned = this.driftAir = 0;
        this.driftLevel = 0;
        this.emit({ type: 'driftStart', side: this.driftSide > 0 ? 'left' : 'right' });
      }
      return;
    }
    const exit = T.driftExit * DEG;
    this.driftAligned = Math.abs(off) < exit && Math.abs(this.wheelTurn) < DRIFT_ROUND ? this.driftAligned + dt : 0;
    const slow = speed < T.driftMinSpeed * 0.6;
    if (!this.slapHeld || !stick || this.stickAmount < DRIFT_STICK || off * this.driftSide < -exit || slow || this.driftAligned > DRIFT_SETTLE) {
      this.endDrift(!slow);
      return;
    }
    this.driftTime += dt;
    while (this.driftLevel < 3 && this.driftTime >= T.driftLevels[this.driftLevel as 0 | 1 | 2]) {
      this.driftLevel = (this.driftLevel + 1) as DriftLevel;
      this.emit({ type: 'driftLevel', level: this.driftLevel });
    }
  }

  /** The drift is over: a mini-turbo for what it charged, if `boost`. */
  private endDrift(boost: boolean): void {
    const level = this.driftLevel;
    this.driftSide = 0;
    this.driftTime = this.driftAligned = this.driftAir = 0;
    this.driftLevel = 0;
    this.emit({ type: 'driftEnd', level });
    if (boost && level > 0) {
      const duration = this.tuning.miniTurbo[(level - 1) as 0 | 1 | 2];
      this.boost = Math.max(this.boost, duration);
      this.emit({ type: 'boost', level, duration });
    }
  }

  /** The boost runs down; a drift ends when a line takes over or the car is off the ground too long. */
  private driveTimers(dt: number): void {
    if (this.boost > 0) this.boost = Math.max(0, this.boost - dt);
    this.offRoad = this.supported ? 0 : this.offRoad + dt;
    if (this.trunkLeft > 0) this.trunkLeft -= dt;
    else this.trunkSide = 0;
    if (!this.supported) this.glanceLeft = 0;
    if (this.driftSide === 0) return;
    if (this.left.attached || this.right.attached || !this.stickMode || this.mode === 'stumbling' || this.mode === 'wallrun') {
      this.endDrift(false);
      return;
    }
    this.driftAir = this.supported ? 0 : this.driftAir + dt;
    if (this.driftAir > DRIFT_AIR) this.endDrift(false);
  }

  /** The slide for the snapshot: −1..1 on the drift's side, 0 with no drift. */
  driftAmount(): number {
    if (this.driftSide === 0) return 0;
    projectOnPlane(this.t0, this.v, this.up);
    if (normalize(this.t0, this.t0) < 1) return this.driftSide * 0.3;
    const slide = Math.abs(this.angleTo(this.t0, this.heading));
    return this.driftSide * clamp(slide / DRIFT_FULL, 0.3, 1);
  }

  /** Wall-run: stick to the wall and keep running along it, or up it on Relaxed (DESIGN §3.7). */
  private wallDrive(a: Vec3, dt: number): void {
    if (this.stickMode) {
      this.wallSteer(a, dt);
      return;
    }
    const T = this.tuning;
    const n = this.wallNormal;
    addScaled(a, a, n, -WALL_ADHESION);
    if (this.wallClimb) {
      if (dot(this.v, this.up) < T.runSpeed) addScaled(a, a, this.up, T.runAccel);
      return;
    }
    const f = this.t2;
    projectOnPlane(f, this.v, this.up);
    projectOnPlane(f, f, n);
    const s = normalize(f, f);
    if (s > 0.5 && s < T.runSpeed) addScaled(a, a, f, T.runAccel * 0.5);
  }

  /** The stick on a wall: toward the wall is up it, along the wall is along it, away is off it. */
  private wallSteer(a: Vec3, dt: number): void {
    const T = this.tuning;
    const n = this.wallNormal;
    const means = this.wayOnWall();
    const climbs = this.climbs();
    addScaled(a, a, n, climbs ? -HAND_ADHESION : -WALL_ADHESION);
    const d = this.wallWay;
    if (dot(d, d) < 0.5) return;
    if (climbs) {
      this.mindCorners(d, 1 - smoothstep(20 * DEG, 45 * DEG, means), dt);
      normalize(d, d);
    }
    if (dot(this.v, d) < T.wallSpeed) addScaled(a, a, d, T.wallAccel * this.stickAmount);
    // Its wheels turn it that way, as they would on a road, and what speed it has comes round with it.
    const way = this.t2;
    projectOnPlane(way, this.v, n);
    const speed = normalize(way, way);
    const same = dot(way, d);
    if (same < -0.3 || same > 0.9995) return;
    const across = this.t3;
    addScaled(across, d, way, -same);
    normalize(across, across);
    addScaled(a, a, across, Math.min(T.wallTurn, (speed * Math.acos(clamp(same, -1, 1))) / WALL_STRAIGHTEN) * this.stickAmount);
  }

  /**
   * Where the thumb wants to go on the wall the car is at, into `wallWay` (a unit vector along the wall; nothing
   * when the thumb is let go or points off it). Toward the wall is up it, along the wall is along it. Returns how
   * far that is off straight up (rad).
   */
  private wayOnWall(): number {
    const T = this.tuning;
    const n = this.wallNormal;
    const d = set(this.wallWay, 0, 0, 0);
    if (this.stickAmount <= 0 || !this.stickAlong()) return Math.PI / 2;
    const at = -dot(this.stickHere, n);
    addScaled(d, this.stickHere, n, at);
    const along = normalize(d, d);
    if (at <= 0) {
      if (along < 0.1) set(d, 0, 0, 0);
      return Math.PI / 2;
    }
    // Roughly at the wall means straight up it, as roughly along a street means the street.
    const off = Math.atan2(along, at);
    const means = off * smoothstep(0.4 * T.stickSnap * DEG, 1.5 * T.stickSnap * DEG, off);
    set(d, d.x * Math.sin(means), d.y * Math.sin(means), d.z * Math.sin(means));
    addScaled(d, d, this.up, Math.cos(means));
    normalize(d, d);
    return means;
  }

  /**
   * The walls of a house stand parallel, and on a planet this small up does not: a climb straight up leans toward
   * one end of the wall, and would be round the corner before it was on the roof. So near the end of a wall `way`
   * goes away from it, as much as the thumb leaves open (`free`, 0 … 1).
   */
  private mindCorners(way: Vec3, free: number, dt: number): void {
    const n = this.wallNormal;
    const side = this.t2;
    const from = this.t0;
    cross(side, this.up, n);
    set(this.t1, -n.x, -n.y, -n.z);
    const deep = this.tuning.bodyRadius + this.wallGap + CORNER_DEEP;
    addScaled(from, this.p, side, CORNER_SIDE);
    const one = this.world.raycast(from, this.t1, deep, this.hit) ? 1 : 0;
    addScaled(from, this.p, side, -CORNER_SIDE);
    const other = this.world.raycast(from, this.t1, deep, this.hit) ? 1 : 0;
    this.wallSide += (one - other - this.wallSide) * (1 - Math.exp(-CORNER_RATE * dt));
    addScaled(way, way, side, this.wallSide * CORNER_LEAN * free);
  }

  // --- Line constraints (DESIGN §3.3) -------------------------------------------------------

  /**
   * Inextensible lines as position-based constraints: after integrating, the hero is put back on
   * the sphere of each taut line's length and the outward part of the velocity is removed. While a
   * line reels in, its length shrinks and the hero is drawn inward at the reel speed. During the
   * soft catch a line may stretch up to `maxStretch` (the spring in `forces` pulls it back); what is
   * left of the stretch after it is taken back up by position alone.
   *
   * The constraint never adds energy: over the step, the hero's energy may rise by the work of the
   * forces and no more, and any excess (the projection raising the hero, a stretch taken up) comes
   * out of the kinetic energy. Reeling is a motor and is exempt.
   */
  private solveLines(dt: number): void {
    const T = this.tuning;
    const rl = this.left;
    const rr = this.right;
    const hardL = rl.attached && !rl.elastic;
    const hardR = rr.attached && !rr.elastic;
    if (!hardL && !hardR) return;
    const swung = this.swung();
    if (swung) {
      this.shrinkLeft = this.shrinkRight = 0;
      this.swing.hold(swung, T, dt);
      if (swung.reelRate > 0) this.shrinkLeft = swung.reelRate;
      else this.keepEnergy();
      return;
    }
    // Lines take up their own slack (DESIGN §3.3): moving toward the pivot shortens the line with
    // the hero, so a line never hangs loose and then snaps taut at speed (the owner's playtest:
    // yanks). It does no work: it only follows. And a line the hero moves away from fast (a fall
    // caught, a dive, a fly-by past the anchor) pays out while the carry turns that speed along the
    // arc, up to the line's clearance limit, instead of stopping the hero short: a catch keeps the
    // speed (DESIGN §3.7: catch the dive, come out faster).
    for (const rope of this.ropes()) {
      if (!rope.attached || rope.elastic || rope.catchTimer >= 0) continue;
      sub(this.t0, this.p, rope.pivot);
      const d = normalize(this.t0, this.t0);
      if (d < rope.length) {
        rope.length = Math.max(T.minLength, d);
        continue;
      }
      if (T.attachCarry <= 0 || rope.length > rope.targetLength || d <= rope.length || rope.length >= rope.maxLength) continue;
      // Only a real fall away pays out (and only with the carry on to turn it): a plain swing drifts outward a few tenths of a m/s a step,
      // which the projection takes, as it takes what is left once the carry has turned the rest.
      const vr = dot(this.v, this.t0);
      if (vr <= PAY_OUT_SPEED) continue;
      if (rope.carryLeft <= 0) {
        if (vr <= T.catchMinSpeed) continue;
        rope.carryLeft = 4 * T.carryTime + T.carryOnset;
        rope.carryAge = 0;
      }
      rope.length = Math.min(d, rope.maxLength);
    }
    // A reel-in shrinks the line: remember how fast, for the velocity rule. (The stretch take-up
    // shrinks it too, but by position alone: see `shrink`.)
    this.shrinkLeft = hardL ? this.shrink(rl, dt) : 0;
    this.shrinkRight = hardR ? this.shrink(rr, dt) : 0;
    const motor = this.shrinkLeft > 0 || this.shrinkRight > 0;

    for (const rope of this.ropes()) {
      if (!rope.attached || rope.elastic) continue;
      // Slack → taut with real outward speed: start the soft catch instead of a hard stop.
      if (!rope.taut && rope.catchTimer < 0) {
        sub(this.t0, this.p, rope.pivot);
        const d = normalize(this.t0, this.t0);
        if (d > rope.length + rope.takeUp && dot(this.v, this.t0) > T.catchMinSpeed && rope.length >= rope.targetLength) {
          rope.catchTimer = 0;
        }
      }
    }

    const iterations = hardL && hardR ? 4 : 1;
    for (let it = 0; it < iterations; it++) {
      if (hardL) this.project(rl);
      if (hardR) this.project(rr);
    }
    for (let it = 0; it < iterations; it++) {
      if (hardL) this.radialVelocity(rl, this.shrinkLeft, dt);
      if (hardR) this.radialVelocity(rr, this.shrinkRight, dt);
    }
    // A reel-in that just finished leaves the hero flying at the anchor: swing instead (attachCarry).
    for (const rope of this.ropes()) {
      if (rope.reelDone) {
        rope.reelDone = false;
        if (rope.attached && !rope.elastic) {
          rope.carryLeft = 4 * T.carryTime + T.carryOnset;
          rope.carryAge = 0;
        }
      }
    }
    if (!motor) this.keepEnergy();
  }

  /**
   * Energy guard: over the whole step the energy may rise by the work of the forces (drag, pump,
   * the catch's spring) and no more; anything above that is the projection's doing (or a stretch
   * taken up) and comes out of the kinetic energy. Judged on the whole step, not the projection
   * alone: the projection mostly gives back height the free step lost drifting outward along
   * the line, and charging for that doubled the integrator's damping.
   */
  private keepEnergy(): void {
    const rise = this.energy() - this.expectedEnergy;
    const ke = 0.5 * dot(this.v, this.v);
    if (rise > 0 && ke > 1e-9) {
      const s = Math.sqrt(Math.max(0, 1 - rise / ke));
      this.v.x *= s;
      this.v.y *= s;
      this.v.z *= s;
    }
  }

  /** The line the stick's swing hangs from (swing.ts), or null: with two hands, or no line. */
  swung(): Rope | null {
    if (!this.stickMode) return null;
    const l = this.left.attached && !this.left.elastic;
    const r = this.right.attached && !this.right.elastic;
    return l === r ? null : l ? this.left : this.right;
  }

  /** Shrink a line by reel-in or stretch take-up this step; returns the reel-in's rate (m/s). */
  private shrink(rope: Rope, dt: number): number {
    const T = this.tuning;
    let rate = 0;
    if (rope.length > rope.targetLength) {
      // The reel builds up to speed (reelAccel): starting at full speed it was a yank.
      rope.reelRate = Math.min(T.reelSpeed, rope.reelRate + T.reelAccel * dt);
      const next = Math.max(rope.targetLength, rope.length - rope.reelRate * dt);
      rate += (rope.length - next) / dt;
      rope.length = next;
      if (next <= rope.targetLength) {
        rope.reelDone = true;
        rope.reelRate = 0;
      }
    } else rope.reelRate = 0;
    if (rope.catchTimer < 0 && rope.takeUp > 0) {
      // Position only: the limit comes in, the projection draws the hero in with it and the energy
      // guard pays for any height that gains. Taken up as a motor (a set speed toward the anchor),
      // it kicked the hero inward, left the line slack, and the line caught again: a yo-yo that
      // added energy on every catch.
      rope.takeUp = Math.max(0, rope.takeUp - T.stretchTakeUp * dt);
    }
    if (rope.catchTimer >= 0) {
      rope.catchTimer += dt;
      if (rope.catchTimer > T.softCatchTime) {
        rope.catchTimer = -1;
        // Whatever stretch is left is taken back up gently rather than snapped (never more than
        // the soft catch allows: this runs before this step's projection).
        rope.takeUp = clamp(this.distanceTo(rope.pivot) - rope.length, 0, rope.length * T.maxStretch);
      }
    }
    return rate;
  }

  /**
   * Where a landing line swings about (tuning: pivotShift): the anchor moved sideways over the hero's
   * line of travel, so the swing runs along the street whichever side its anchor is on and the hero
   * is not swung into the facade. (The line is still drawn to the anchor.)
   */
  private placePivot(rope: Rope): void {
    const T = this.tuning;
    copy(rope.pivot, rope.anchor);
    if (rope.elastic || T.pivotShift <= 0) return;
    const f = this.t1;
    projectOnPlane(f, this.v, this.up);
    if (normalize(f, f) < 2) copy(f, this.heading);
    rope.lift = 0;
    this.placePivotAlong(rope, f, 0);
    // The swing keeps the radius of the line drawn (pivotLift): raised by `h` the pivot is `want`
    // from the hero, |w + h·up| = want with w the hero's offset to it now.
    if (T.pivotLift > 0) {
      sub(this.t2, rope.pivot, this.p);
      const now = len(this.t2);
      const want = now + (this.distanceTo(rope.anchor) - now) * T.pivotLift;
      if (want > now + 1e-3) {
        const wu = dot(this.t2, this.up);
        rope.lift = -wu + Math.sqrt(wu * wu + want * want - now * now);
        addScaled(rope.pivot, rope.pivot, this.up, rope.lift);
      }
    }
  }

  /**
   * The pivot: the anchor less `pivotShift` of its sideways offset from travel direction `f` (unit),
   * raised by the rope's `lift`; then turned `settle` of the way toward straight over the hero at
   * the same distance (1: the bottom of the arc, the line as long as it was).
   */
  private placePivotAlong(rope: Rope, f: Vec3, settle: number): void {
    const d = this.t2;
    sub(d, rope.anchor, this.p);
    projectOnPlane(d, d, this.up);
    const along = dot(d, f);
    const k = this.tuning.pivotShift;
    const lift = rope.lift;
    const up = this.up;
    const pv = rope.pivot;
    pv.x = rope.anchor.x - (d.x - f.x * along) * k + up.x * lift;
    pv.y = rope.anchor.y - (d.y - f.y * along) * k + up.y * lift;
    pv.z = rope.anchor.z - (d.z - f.z * along) * k + up.z * lift;
    if (settle <= 0) return;
    sub(d, pv, this.p);
    const r = len(d);
    if (r < 1e-6) return;
    addScaled(d, d, up, (r - dot(d, up)) * settle);
    normalize(d, d);
    addScaled(pv, this.p, d, r);
  }

  /**
   * Hold to turn (DESIGN §2.1, §4): a lone line held past `turnDelay` curves the swing toward its own
   * side, harder over `turnRamp`, on a circle `turnRadius` wide (wider when fast, so the sideways
   * pull stays under `turnAccel`). The speed is kept: the horizontal velocity turns. The swing stays
   * upright in the new direction of travel (the pivot is placed over it again, and the line's length
   * follows it). Alternating hands goes straight; holding one side turns that way,
   * round a corner or a tree or anywhere, whichever anchor the line found. A double swing runs
   * straight through its gap and does not turn.
   *
   * The turn takes the tightest circle whose next quarter is clear (`turnRoom`), and waits, running
   * straight, while none is: holding a side early turns at the next opening, round the corner rather
   * than into the building before it or the one across the cross street.
   */
  private steerSwing(dt: number): void {
    const T = this.tuning;
    const l = this.left;
    const r = this.right;
    if (l.attached === r.attached || (l.attached ? l : r).elastic || T.pivotShift <= 0) {
      this.turnRate = 0; // no line, a double swing or a slingshot: no turn
      this.turnAngle = 0;
      this.settle = 0;
      this.guiding = false;
      return;
    }
    const rope = l.attached ? l : r;
    const k = smoothstep(T.turnDelay, T.turnDelay + T.turnRamp, this.time - rope.attachedAt);
    if (k <= 0) {
      this.turnRate = 0;
      this.turnAngle = 0;
      this.settle = 0;
      this.guiding = false;
      return;
    }
    const up = this.up;
    const vh = this.t1;
    projectOnPlane(vh, this.v, up);
    const speed = len(vh);
    if (speed < 3) return;
    normalize(this.t3, vh);
    const side = rope.hand === 'left' ? 1 : -1;
    // In the city the turn takes the next street on its side; off the streets, the tightest
    // clear circle (round a tree, a plaza, back the way you came).
    let want = this.guideTurn(this.t3, speed, side);
    if (Number.isNaN(want)) {
      const radius = this.turnRoom(vh, side, Math.max(T.turnRadius, (speed * speed) / T.turnAccel));
      want = radius > 0 ? side * (speed / radius) : 0;
    }
    want *= k;
    // The turn rate eases toward what the corner or the room asks (a few hundredths of a second), so
    // finding room, or losing it, does not jolt the hero sideways.
    this.turnRate += (want - this.turnRate) * (1 - Math.exp(-dt / TURN_EASE));
    // Once it is a real turn (not the S-line's few degrees), the swing settles to the bottom of its
    // arc: the hero orbits round the corner at the height the turn found them, instead of swinging
    // on up and stalling. It never unsettles while held: easing back down swung the hero back the
    // way they came. A hold that is not turning is a swing like any other (a long one, for a
    // perfect release); one waiting for its corner hangs from over it (hangOverCorner).
    const settleTo = smoothstep(SETTLE_FROM, SETTLE_TO, this.turnAngle);
    if (settleTo > this.settle) this.settle += (settleTo - this.settle) * (1 - Math.exp(-dt / SETTLE_EASE));
    const settle = T.turnSettle * this.settle;
    if (Math.abs(this.turnRate) < 1e-4 && settle < 1e-3 && !this.guiding) return;
    const angle = this.turnRate * dt;
    this.turnAngle += Math.abs(angle);
    rotateAround(this.v, this.v, up, angle);
    // The swing stays upright in the new direction of travel (the pivot is placed over it again,
    // and the line's length follows it).
    rotateAround(vh, vh, up, angle);
    normalize(vh, vh);
    if (this.guiding) {
      // Hung over the corner, the swing's line keeps its length: it is a pendulum through the
      // corner and up into the new street, released on the upswing like any other.
      this.hangOverCorner(rope, dt);
      return;
    }
    this.placePivotAlong(rope, vh, settle);
    const d = Math.max(T.minLength, this.distanceTo(rope.pivot));
    if (rope.length > rope.targetLength) {
      // Reeling in: carry on toward the target from wherever the new pivot leaves the hero.
      rope.length = Math.max(d, rope.targetLength);
    } else {
      rope.length = d;
      rope.targetLength = Math.min(d, rope.maxLength);
    }
  }

  /**
   * The street-guided turn's rate (rad/s, + to the left) for a hero moving along `f` (unit,
   * horizontal) at `speed`, turning to `side` (+1 left): 0 while the corner is still ahead, out of
   * reach, or not yet found in a street; NaN off the streets (take the circle instead).
   *
   * The corner is where the next street on that side crosses the hero's line. The turn steers at a
   * point a look-ahead down the corner (pure pursuit): along the hero's line to the crossing, then
   * along the new street's middle. It starts as the crossing comes within the look-ahead, cuts the
   * corner by a little, and comes out in the middle of the new street, facing down it.
   */
  private guideTurn(f: Vec3, speed: number, side: number): number {
    const T = this.tuning;
    const world = this.world;
    if (T.turnGuide <= 0 || !world.streetAt) return NaN;
    const up = this.up;
    const C = this.guideAt;
    const D = this.guideDir;
    const w = this.t2;
    if (this.guiding) {
      // Well down the new street: done with this corner (holding on looks for the next one).
      sub(w, this.p, C);
      if (dot(w, D) > GUIDE_DONE) this.guiding = false;
    }
    if (!this.guiding && this.time >= this.guideCheckAt) {
      this.guideCheckAt = this.time + TURN_CHECK;
      this.findCorner(f, side);
    }
    if (!this.guiding) {
      // No corner in reach. In a street, wait for one; elsewhere, turn on the circle.
      const s = this.guideSample;
      const inStreet = world.streetAt(this.p, f, s) && dot(s.direction, f) > IN_STREET_COS && s.distance < s.halfWidth + IN_STREET_MARGIN;
      return inStreet ? 0 : NaN;
    }
    // The look-ahead point: down the new street from the crossing by what is left of the look-ahead
    // at the crossing (`left` short of it along the old line), plus the hero's progress down it.
    const look = clamp(speed * GUIDE_LOOKAHEAD, GUIDE_LOOK_MIN, GUIDE_LOOK_MAX);
    sub(w, this.p, C);
    projectOnPlane(w, w, up);
    const left = Math.max(0, -dot(w, this.guideFrom));
    this.guideLeft = left;
    this.guideLook = look;
    if (left >= look) return 0; // the corner is still ahead: straight on to it
    const along = look - left + Math.max(0, dot(w, D));
    const target = this.probe;
    addScaled(target, C, D, along);
    sub(w, target, this.p);
    projectOnPlane(w, w, up);
    const reach = normalize(w, w);
    if (reach < 1e-3) return 0;
    cross(this.t0, f, w);
    const alpha = Math.atan2(dot(this.t0, up), dot(f, w));
    const rate = (2 * speed * Math.sin(alpha)) / reach;
    const max = (T.turnAccel * GUIDE_ACCEL) / speed;
    return clamp(rate, -max, max);
  }

  /**
   * A held turn with a corner to take hangs its swing from over the corner. On the way in, the
   * pivot moves over the crossing (as far ahead as the line and the ground allow), keeping the
   * line's length (it turns about the hero) and easing there rather than jumping, so the hero
   * swings down into the corner, takes the turn at the bottom of the arc, at speed, and swings on
   * up into the new street. Once the corner is within the turn's look-ahead the pivot stays put.
   */
  private hangOverCorner(rope: Rope, dt: number): void {
    const T = this.tuning;
    if (this.guideLeft <= this.guideLook) return;
    const up = this.up;
    const pv = rope.pivot;
    const w = this.t2;
    sub(w, pv, this.p);
    const r = len(w);
    if (r < 1e-3) return;
    // How far ahead the pivot may sit: the swing's bottom, r·(1 − cos θ) below the hero, must stay
    // clear of the ground, and θ at most CORNER_LEAD.
    const drop = Math.max(0, this.altitude - T.clearance);
    const cosMin = Math.max(Math.cos(CORNER_LEAD), 1 - drop / r);
    const ahead = Math.min(this.guideLeft, r * Math.sqrt(Math.max(0, 1 - cosMin * cosMin)));
    // The target, as a direction from the hero.
    const tgt = this.t0;
    const dir = this.guideFrom;
    set(tgt, dir.x * ahead, dir.y * ahead, dir.z * ahead);
    addScaled(tgt, tgt, up, Math.sqrt(Math.max(0, r * r - ahead * ahead)));
    normalize(tgt, tgt);
    normalize(w, w);
    const k = 1 - Math.exp(-dt / CORNER_EASE);
    w.x += (tgt.x - w.x) * k;
    w.y += (tgt.y - w.y) * k;
    w.z += (tgt.z - w.z) * k;
    normalize(w, w);
    addScaled(pv, this.p, w, r);
  }

  /**
   * Look for the corner of a held turn: the nearest street ahead (or just past) that crosses the
   * hero's line and runs off toward `side` for at least GUIDE_CHECK. Sets `guiding`, `guideAt` (where
   * it crosses the line) and `guideDir` (which way it runs from there).
   */
  private findCorner(f: Vec3, side: number): void {
    const world = this.world;
    const up = this.up;
    const s = this.guideSample;
    const turnIn = this.turnIn;
    cross(turnIn, up, f);
    normalize(turnIn, turnIn);
    if (side < 0) set(turnIn, -turnIn.x, -turnIn.y, -turnIn.z);
    const left = this.t0;
    for (let d = GUIDE_STEP; d <= GUIDE_REACH; d += GUIDE_STEP) {
      addScaled(this.probe, this.p, f, d);
      if (!world.streetAt!(this.probe, turnIn, s)) continue;
      // A street off to the turn's side, not the hero's own.
      if (dot(s.direction, turnIn) < GUIDE_SIDE_COS) continue;
      // Where its middle crosses the hero's line: `offset` is to the left of its direction.
      cross(left, up, s.direction);
      const fl = dot(f, left);
      if (Math.abs(fl) < 0.3) continue;
      const at = d - s.offset / fl;
      if (at < -GUIDE_BEHIND || at > GUIDE_REACH + GUIDE_STEP) continue;
      addScaled(this.guideAt, this.p, f, at);
      copy(this.guideDir, s.direction);
      copy(this.guideFrom, f);
      // It must go on that way: not a tee whose street leaves the other way only.
      addScaled(this.probe, this.guideAt, this.guideDir, GUIDE_CHECK);
      if (!world.streetAt!(this.probe, this.guideDir, s)) continue;
      if (dot(s.direction, this.guideDir) < 0.8 || s.distance > s.halfWidth + 3) continue;
      this.guiding = true;
      return;
    }
  }

  /**
   * Street steering (tuning: streetSteer): a swing that runs nearly along the street turns to run
   * along it, and a little toward its middle. It steers swings only, and not a held turn that has
   * its corner or is turning (that turn is the player's); in the air the hero flies where the last
   * swing sent them. The swing turns with the velocity (its pivots turn about the
   * hero), so the line's length and the swing's phase are kept.
   */
  private followStreet(dt: number): void {
    const T = this.tuning;
    const l = this.left;
    const r = this.right;
    const hardL = l.attached && !l.elastic;
    const hardR = r.attached && !r.elastic;
    const lone = hardL !== hardR;
    let want = 0;
    // A held turn steers once it has a corner or is turning; while it waits, the street still does
    // (round the Ring's bends, say).
    const turning = lone && (this.guiding || Math.abs(this.turnRate) > TURN_ACTIVE);
    if (T.streetSteer > 0 && this.world.streetAt && (hardL || hardR) && !turning) {
      const up = this.up;
      const vh = this.t1;
      projectOnPlane(vh, this.v, up);
      const speed = normalize(vh, vh);
      if (speed >= STREET_MIN_SPEED && this.world.streetAt(this.p, vh, this.street)) {
        const d = this.street.direction;
        // The angle from the travel to the street's direction (+ to the left), less the centring.
        cross(this.t2, vh, d);
        const off = Math.atan2(dot(this.t2, up), dot(vh, d));
        if (Math.abs(off) <= T.streetSnap * DEG) {
          const error = off - T.streetCentre * Math.atan2(this.street.offset, STREET_LOOKAHEAD);
          const max = T.streetSteer * DEG;
          want = clamp(error * STREET_GAIN, -max, max);
        }
      }
    }
    this.streetRate += (want - this.streetRate) * (1 - Math.exp(-dt / TURN_EASE));
    if (Math.abs(this.streetRate) < 1e-4) return;
    const angle = this.streetRate * dt;
    rotateAround(this.v, this.v, this.up, angle);
    for (const rope of this.ropes()) {
      if (!rope.attached || rope.elastic) continue;
      sub(this.t2, rope.pivot, this.p);
      rotateAround(this.t2, this.t2, this.up, angle);
      addScaled(rope.pivot, this.p, this.t2, 1);
    }
  }

  /**
   * The tightest turning circle, from `tightest` up to three times it, whose next quarter is clear of
   * walls at the hero's height; 0 when none is (keep straight for now). `vh` is the horizontal
   * velocity, `side` +1 for a turn to the left, −1 to the right. Re-checked a few times a second.
   */
  private turnRoom(vh: Vec3, side: number, tightest: number): number {
    if (this.time < this.turnCheckAt && this.turnSide === side) return this.turnRadius > 0 ? Math.max(this.turnRadius, tightest) : 0;
    this.turnCheckAt = this.time + TURN_CHECK;
    this.turnSide = side;
    const up = this.up;
    const f = this.t3;
    normalize(f, vh);
    // Toward the inside of the turn.
    cross(this.turnIn, up, f);
    if (side < 0) set(this.turnIn, -this.turnIn.x, -this.turnIn.y, -this.turnIn.z);
    for (let i = 0; i < TURN_TRIES.length; i++) {
      const r = tightest * TURN_TRIES[i];
      if (this.arcClear(f, r)) {
        this.turnRadius = r;
        return r;
      }
    }
    this.turnRadius = 0;
    return 0;
  }

  /**
   * Whether a quarter circle of radius `r`, leaving along `f` toward `turnIn`, runs clear of walls,
   * with TURN_EXIT clear past it.
   */
  private arcClear(f: Vec3, r: number): boolean {
    const a = this.arcFrom;
    const b = this.arcTo;
    const dir = this.arcDir;
    copy(a, this.p);
    for (let k = 1; k <= TURN_ARC_STEPS; k++) {
      const phi = (k / TURN_ARC_STEPS) * (Math.PI / 2);
      const s = Math.sin(phi) * r;
      const c = (1 - Math.cos(phi)) * r;
      set(b, this.p.x + f.x * s + this.turnIn.x * c, this.p.y + f.y * s + this.turnIn.y * c, this.p.z + f.z * s + this.turnIn.z * c);
      sub(dir, b, a);
      const d = normalize(dir, dir);
      if (d > 1e-3 && this.world.raycast(a, dir, d + TURN_MARGIN, this.hit)) {
        if (this.hit.surface !== 'ground' && this.hit.surface !== 'water') return false;
      }
      copy(a, b);
    }
    // And out of it, along the new direction.
    if (TURN_EXIT > 0 && this.world.raycast(a, this.turnIn, TURN_EXIT, this.hit)) {
      if (this.hit.surface !== 'ground' && this.hit.surface !== 'water') return false;
    }
    return true;
  }

  /** The release boost (DESIGN §3.4), pushed along the velocity over `boostTime` on a smooth curve. */
  private boostStep(dt: number): void {
    if (this.boostTotal <= 0) return;
    const T = this.tuning;
    const before = smoothstep(0, T.boostTime, this.boostAge);
    this.boostAge += dt;
    const after = smoothstep(0, T.boostTime, this.boostAge);
    const s = len(this.v);
    if (s > 0.5) addScaled(this.v, this.v, this.v, (this.boostTotal * (after - before)) / s);
    if (after >= 1) this.boostTotal = 0;
  }

  /**
   * The gradual carry (attachCarry, carryTime): the approach turns onto the arc over a few steps,
   * building up over `carryOnset` rather than starting at full strength.
   */
  private carryStep(dt: number): void {
    const T = this.tuning;
    const k = 1 - Math.exp(-dt / Math.max(1e-3, T.carryTime));
    for (const rope of this.ropes()) {
      if (rope.carryLeft <= 0) continue;
      rope.carryLeft -= dt;
      rope.carryAge += dt;
      if (!rope.attached || rope.elastic) {
        rope.carryLeft = 0;
        continue;
      }
      this.carryIntoSwing(rope, k * smoothstep(0, T.carryOnset, rope.carryAge));
    }
  }

  /**
   * Turn `fraction` of the velocity along the line (toward the anchor, or away from it in a catch)
   * into velocity along the arc, keeping the speed (attachCarry). The arc direction is the
   * velocity's own sideways part, or the heading's when that is tiny.
   */
  private carryIntoSwing(rope: Rope, fraction: number): void {
    const T = this.tuning;
    // Full carry for a line that catches a fall; less for one fired while still climbing.
    const rising = clamp(dot(this.v, this.up) / T.carryRiseSpeed, 0, 1);
    const carry = T.attachCarry * (1 - rising * (1 - T.carryWhenRising)) * fraction;
    if (carry <= 0) return;
    const n = this.t0;
    sub(n, this.p, rope.pivot);
    if (normalize(n, n) < 1e-6) return;
    const vr = dot(this.v, n);
    if (Math.abs(vr) < 1e-3) return;
    // The arc direction: the velocity's own sideways part, plus the heading (on the arc's tangent
    // plane) weighted by the speed being converted. A lift-off or a long reel is almost all pull
    // toward the anchor (and a dive almost all fall away from it), and its small sideways part is
    // noise; the heading is where the hero meant to go, so the swing starts forward rather than up
    // and back.
    const t = this.t1;
    projectOnPlane(t, this.v, n);
    projectOnPlane(this.t2, this.heading, n);
    addScaled(t, t, this.t2, Math.abs(vr));
    if (normalize(t, t) < 0.1) return;
    // Keep |v|: the inward part shrinks by `carry`, the arc part grows to make up the speed.
    const keep = vr * (1 - carry);
    const speed2 = dot(this.v, this.v);
    const along = Math.sqrt(Math.max(0, speed2 - keep * keep));
    this.v.x = t.x * along + n.x * keep;
    this.v.y = t.y * along + n.y * keep;
    this.v.z = t.z * along + n.z * keep;
  }

  private limitOf(rope: Rope): number {
    const base = rope.length + rope.takeUp;
    return rope.catchTimer >= 0 ? rope.length * (1 + this.tuning.maxStretch) : base;
  }

  private project(rope: Rope): void {
    const limit = this.limitOf(rope);
    const c = rope.pivot;
    sub(this.t0, this.p, c);
    const d = len(this.t0);
    if (d > limit && d > 1e-9) {
      const s = limit / d;
      this.p.x = c.x + this.t0.x * s;
      this.p.y = c.y + this.t0.y * s;
      this.p.z = c.z + this.t0.z * s;
    }
  }

  private radialVelocity(rope: Rope, shrinkRate: number, dt: number): void {
    const T = this.tuning;
    const limit = this.limitOf(rope);
    sub(this.t0, this.p, rope.pivot);
    const d = normalize(this.t0, this.t0);
    const base = rope.length + rope.takeUp;
    rope.taut = d >= base - 0.02;
    if (d < limit - 1e-6) {
      // Slack, or stretching inside the soft catch: the spring in `forces` does the work.
      rope.tension = rope.catchTimer >= 0 && d > rope.length ? clamp(0.5 + (d - rope.length) / (rope.length * T.maxStretch), 0, 1) : 0;
      return;
    }
    const vr = dot(this.v, this.t0);
    const maxVr = -shrinkRate;
    if (vr > maxVr) {
      addScaled(this.v, this.v, this.t0, maxVr - vr);
      // The pull this step, as an acceleration: hanging still reads about 0.5.
      rope.tension = clamp((vr - maxVr) / dt / (2 * T.gravity), 0.2, 1);
    } else rope.tension = 0.2;
  }

  // --- Collision (DESIGN §15.6) -------------------------------------------------------------

  private collide(dt: number): void {
    const T = this.tuning;
    const R = T.bodyRadius;
    const riding = this.mode === 'wallrun' && this.stickMode;
    if (riding) copy(this.wallWas, this.wallNormal);
    this.wallContact = false;

    // 1. Sweep: a step longer than the radius could carry the sphere through a thin wall or a
    //    corner, so look along the path first and stop short of the first thing on it.
    sub(this.t0, this.p, this.prevP);
    const travel = normalize(this.t0, this.t0);
    this.noseIn();
    if (travel > R * 0.5) {
      if (this.world.raycast(this.prevP, this.t0, travel + R, this.hit) && this.hit.surface !== 'ground' && this.hit.surface !== 'water' && !(this.stickMode && this.hit.surface === 'tree')) {
        const cosI = -dot(this.t0, this.hit.normal);
        const id = this.hit.objectId;
        // (Its side is no obstacle to a car that is as good as on its roof: `pushOut` lifts it up there.)
        if (cosI > 0.05 && !(id >= OBJECT_IDS.DYNAMIC && (this.crash(this.hit.normal, id) || this.onto === id))) {
          const stop = this.hit.distance - R / Math.max(0.25, cosI);
          if (stop < travel) {
            addScaled(this.p, this.prevP, this.t0, Math.max(0, stop));
            this.contact(this.hit.normal, this.hit.surface, this.hit.objectId);
          }
        }
      }
    }

    // 2. Push the sphere out of whatever it overlaps, deepest first.
    this.pushOut(dt);
    if (riding) this.rideWall(dt);

    // 3. Feet: the ground and roofs underneath.
    this.supportCheck(dt, true);
  }

  /**
   * The stick's car on a wall (DESIGN §3.7): its wheels stay on it, whatever the wall does. They roll round a bend
   * and into a corner (`rollRound`), and over whatever stands out: a ledge, a pilaster, the front of the house next
   * door. The car sees those coming, rises off the wall in time and comes down again behind them. It has left the
   * wall only where there is no wall any more.
   */
  private rideWall(dt: number): void {
    const R = this.tuning.bodyRadius;
    const was = this.wallWas;
    const n = this.wallNormal;
    const wall = this.t1;
    this.ledgeLeft -= dt;
    // The wall under the wheels. (Coming off a ledge it is that much further down.)
    const grip = Math.max(WALL_GRIP, this.wallGap + 0.1, this.ledgeLeft > 0 ? this.ledge + 0.4 : 0);
    let gap = -1;
    set(this.t0, -was.x, -was.y, -was.z);
    if (this.world.raycast(this.p, this.t0, R + grip, this.hit)) {
      projectOnPlane(wall, this.hit.normal, this.up);
      if (normalize(wall, wall) > 0.7 && dot(wall, was) > 0.8) gap = Math.max(0, this.hit.distance - R);
    }
    // Something was met that is not this wall. A face of its own, and not to be rolled over: the next wall.
    if (this.wallContact && dot(n, gap < 0 ? was : wall) < 0.97) {
      set(this.t0, -n.x, -n.y, -n.z);
      if (this.world.raycast(this.p, this.t0, R + 0.1, this.hit) && dot(this.hit.normal, n) > 0.9) {
        this.rollRound(was, n);
        this.wallGap = 0;
        this.wallRise = 0;
        this.lifting = false;
        return;
      }
    }
    this.lifting = false;
    if (gap < 0) return;
    if (dot(wall, was) < 0.999) this.rollRound(was, wall);
    copy(n, wall);
    this.wallContact = true;
    addScaled(this.v, this.v, n, -dot(this.v, n));

    const out = this.feelAhead(n, gap);
    const rise = this.lifting ? Math.min(LEDGE_RISE, (out - gap) / Math.max(dt, this.ledgeIn)) : Math.max(-WALL_CLOSE, (out - gap) / 0.1);
    this.wallRise += clamp(rise - this.wallRise, -LEDGE_LIFT * dt, LEDGE_LIFT * dt);
    let step = this.wallRise * dt;
    if (gap + step <= 0) {
      step = -gap;
      this.wallRise = 0;
    }
    this.wallGap = gap + step;
    addScaled(this.p, this.p, n, step);
  }

  /** Is anything coming that the car, `gap` metres off wall `n`, has to rise for, and how far? */
  private feelAhead(n: Vec3, gap: number): number {
    const out = this.standsOut(n, gap);
    if (out > 0) {
      this.ledge = out;
      this.ledgeLeft = LEDGE_PAST;
      this.lifting = gap < out;
    }
    return out;
  }

  /**
   * How far out of the wall something stands that is coming up under the wheels (m, a little more rather than less;
   * 0: nothing is), and in `ledgeIn` how soon it is there (s). What stands out too far to be rolled over is nothing
   * to this either: it will be met, and is a wall itself, or somebody's balcony.
   */
  private standsOut(n: Vec3, gap: number): number {
    const R = this.tuning.bodyRadius;
    const f = this.t2;
    projectOnPlane(f, this.v, n);
    let speed = normalize(f, f);
    if (speed < 3) {
      // Hardly moving: up against it, perhaps. Then it is a matter of where the car wants to go.
      copy(f, this.wallWay);
      if (dot(f, f) < 0.5) return 0;
      speed = 3;
    }
    const from = this.t0;
    let near = R + Math.max(0.8, speed * LEDGE_LOOK);
    for (let i = 0; i < LEDGES.length; i++) {
      // Feelers from close to the wall outward, until the way is free.
      addScaled(from, this.p, n, LEDGES[i] - gap - R);
      const { hit } = this;
      const blocked = this.world.raycast(from, f, near + (i ? 0.6 : 0), hit) && dot(hit.normal, f) < -0.3 && hit.surface !== 'ground' && hit.surface !== 'water';
      if (blocked) {
        near = Math.min(near, hit.distance);
        continue;
      }
      if (i === 0) return 0;
      this.ledgeIn = Math.max(0, near - R) / speed;
      return LEDGES[i];
    }
    return 0;
  }

  /**
   * From wall `was` round into wall `n`: wheels roll on, so what was level along the one is level along the other
   * and nothing is lost. The sharper the corner the more of it goes up the new wall instead, and into a square one
   * the car drives as it does into any wall (`takeWall`).
   */
  private rollRound(was: Vec3, n: Vec3): void {
    const { up, preV } = this;
    const climb = dot(preV, up);
    const level = this.t2;
    projectOnPlane(level, preV, up);
    addScaled(level, level, was, -dot(level, was));
    const s = normalize(level, level);
    const on = this.t0;
    cross(on, up, n);
    normalize(on, on);
    const straight = dot(on, level);
    const keeps = s * smoothstep(0, 0.6, Math.abs(straight));
    const rise = rampUp(climb, Math.sqrt(Math.max(0, s * s - keeps * keeps)));
    const way = straight < 0 ? -keeps : keeps;
    set(this.v, on.x * way + up.x * rise, on.y * way + up.y * rise, on.z * way + up.z * rise);
  }

  /** Resolve sphere overlaps; each contact also removes the velocity into it. */
  private pushOut(dt: number): void {
    const R = this.tuning.bodyRadius;
    const last = this.pushedBy;
    set(last, 0, 0, 0);
    for (let pass = 0; pass < 3; pass++) {
      const n = this.world.collideSphere(this.p, R, this.contacts);
      if (n === 0) break;
      for (let i = 0; i < n; i++) {
        const c = this.contacts[i];
        // Earlier pushes this pass may already have cleared this contact.
        sub(this.t1, this.p, c.point);
        const remaining = R - dot(this.t1, c.normal);
        if (remaining <= 0) continue;
        if (c.objectId >= OBJECT_IDS.DYNAMIC && this.crash(c.normal, c.objectId)) continue;
        if (this.stickMode && c.surface === 'tree') {
          this.passTrunk(c, remaining, dt);
          continue;
        }
        // (Lifted on to it: what else was touched down there is touched no more, or will be found anew.)
        if (!(this.stickMode && this.mode === 'wallrun') && this.vault(c)) break;
        const depth = Math.min(remaining, c.depth);
        // Pushed out of one wall and into the one across from it: no room.
        if (dot(last, c.normal) < -0.7) this.keepOutOfCrack(last, c.normal, depth);
        else addScaled(this.p, this.p, c.normal, depth + 1e-4);
        copy(last, c.normal);
        this.contact(c.normal, c.surface, c.objectId);
      }
    }
  }

  /**
   * A tree trunk is as thick as a leg, and nobody drives into one on purpose: the car swerves round it, on the side
   * it is on already, and hardly slows. `deep`: how far it is in it.
   */
  private passTrunk(c: SphereContact, deep: number, dt: number): void {
    // (A trunk has many sides, and each of them is a contact.)
    if (this.trunkStep === this.stepCount) return;
    this.trunkStep = this.stepCount;
    const way = this.t2;
    projectOnPlane(way, this.v, this.up);
    if (normalize(way, way) < 1) {
      // Standing at it, or as good as: it is a post.
      addScaled(this.p, this.p, c.normal, deep + 1e-4);
      addScaled(this.v, this.v, c.normal, Math.max(0, -dot(this.v, c.normal)));
      return;
    }
    const side = this.t1;
    cross(side, this.up, way); // left
    const at = dot(c.normal, side);
    if (this.trunkSide === 0) {
      // Dead ahead it is the side the thumb is on.
      const thumb = this.stickAmount > 0 && this.stickAlong() ? dot(this.stickHere, side) : 0;
      this.trunkSide = Math.abs(at) > 0.12 ? Math.sign(at) : thumb < 0 ? -1 : 1;
      addScaled(this.v, this.v, way, -TRUNK_COST * dot(this.v, way));
    }
    this.trunkLeft = 0.2;
    const step = Math.min(deep / Math.max(0.3, at * this.trunkSide), TRUNK_SWERVE * dt);
    addScaled(this.p, this.p, side, this.trunkSide * step);
  }

  /**
   * Walls stand straight up, and on a planet this small that is a little apart: between two houses there may be a
   * crack, wide at the roofs and narrow at the street. Pushed out of either wall and into the other, a car that
   * drops into it would be drawn in as deep as it goes. Where the crack is no wider than the car it ends for it:
   * there it is held, free to go along it, and lifted out again if it is in too deep already. `depth`: how far it is
   * in wall `b`, just out of wall `a`.
   */
  private keepOutOfCrack(a: Vec3, b: Vec3, depth: number): void {
    // Half way back: it is in the middle.
    addScaled(this.p, this.p, b, depth / 2);
    // Out of it is the way it opens.
    const out = this.t2;
    addScaled(out, a, b, 1);
    const opens = normalize(out, out) / 2;
    if (opens < 0.01) return;
    // (Its speed before it touched anything as well, or the wheels would take that round into the other wall.)
    addScaled(this.v, this.v, out, Math.max(0, -dot(this.v, out)));
    addScaled(this.preV, this.preV, out, Math.max(0, -dot(this.preV, out)));
    addScaled(this.p, this.p, out, Math.min(CRACK_STEP, depth / 2 / opens));
  }

  /**
   * Low clutter is vaulted, not collided with (DESIGN §3.7): what is met low on the body, ends within a step of the
   * wheels and has room on it lifts the car onto it instead of stopping it. That is for a car that goes there, or whose
   * driver means it to. One that leans at it or comes down past it stays beside it: it would be lifted, fall back,
   * and be lifted again, faster every time and never standing on anything.
   */
  private vault(c: SphereContact): boolean {
    const T = this.tuning;
    const { up, p, v, hit } = this;
    const moves = c.objectId >= OBJECT_IDS.DYNAMIC;
    const footUp = dot(p, up) - T.standHeight;
    const contactHeight = dot(c.point, up) - footUp;
    // (Under a car that stands, a contact this upright is a floor, and the wheels are on it. Under one that comes down it
    // is the edge of one, and the wheels are beside it.)
    if (contactHeight > T.stepUpHeight || dot(c.normal, up) > (moves || !this.supported ? RIM : FLOOR_UP)) return false;
    // Look down onto the obstacle from just above a step's height, a little inside it.
    const s = this.t2;
    set(s, c.point.x - c.normal.x * 0.25 + up.x * (T.stepUpHeight - contactHeight + 0.3), c.point.y - c.normal.y * 0.25 + up.y * (T.stepUpHeight - contactHeight + 0.3), c.point.z - c.normal.z * 0.25 + up.z * (T.stepUpHeight - contactHeight + 0.3));
    set(this.t1, -up.x, -up.y, -up.z);
    if (!this.world.raycast(s, this.t1, T.stepUpHeight + 0.6, hit)) return false;
    if (dot(hit.normal, up) < FLOOR_UP) return false;
    const top = dot(hit.point, up) - footUp;
    // It reaches up to where it was met at the least. What is lower is something else: the ground a house stands on.
    if (top > T.stepUpHeight || top < 0 || top < contactHeight - STEP_ROUND) return false;
    const lift = top + 0.02;
    // Is there room over it, or does it go on up? `gap`: how far the car's middle is from being over its edge.
    const on = this.t1;
    projectOnPlane(on, c.normal, up);
    normalize(on, on);
    set(on, -on.x, -on.y, -on.z);
    const gap = Math.max(0, dot(c.point, on) - dot(p, on));
    addScaled(s, p, up, lift);
    const room = this.world.raycast(s, on, gap + 0.05 + T.bodyRadius, hit) ? hit.distance : Infinity;
    if (room < gap + 0.2) return false;
    const V = this.bodyV;
    set(V, 0, 0, 0);
    if (moves && this.world.velocityOf?.(c.objectId, V) && this.framed) addScaled(V, V, this.frameV, -1);
    const into = dot(v, on) - dot(V, on);
    if (into < STEP_ON && !(moves && this.onto === c.objectId)) {
      if (room < Infinity || !this.means(on)) return false;
      // Over it before it has fallen back to its edge, and what it fell with is spent.
      addScaled(v, v, on, STEP_ON - into);
      addScaled(v, v, up, Math.max(0, dot(V, up) - dot(v, up)));
    }
    addScaled(p, p, up, lift);
    return true;
  }

  /** Whether that way, a level one, is where the car is meant to go: by the thumb, or by its own nose when it has none. */
  private means(way: Vec3): boolean {
    if (this.stickMode) return this.stickAmount > 0.3 && this.stickAlong() && dot(this.stickHere, way) > 0.5;
    return this.mode === 'running' && dot(this.heading, way) > 0.7;
  }

  /** Classify one contact normal and take the velocity into it out. */
  private contact(n: Vec3, surface: SurfaceKind, objectId: number): void {
    if (objectId >= OBJECT_IDS.DYNAMIC && this.bump(n, objectId)) {
      this.surface = surface;
      return;
    }
    // On its way over something that stands out of the wall: it waits for that, and keeps its speed for afterwards.
    if (this.lifting && this.mode === 'wallrun' && dot(n, this.wallWas) < 0.97) return;
    const upDot = dot(n, this.up);
    const vn = dot(this.v, n);
    if (vn < 0) addScaled(this.v, this.v, n, -vn);
    this.surface = surface;
    if (upDot > FLOOR_UP) return; // a floor: the feet (supportCheck) handle standing on it
    if (upDot < CEILING_UP) return;
    // A wall: keep the most head-on one this step (by the velocity before any contact).
    if (!this.wallContact || dot(this.preV, n) < dot(this.preV, this.wallNormal)) {
      this.wallContact = true;
      copy(this.wallNormal, n);
      // Walls are vertical for running along: drop any slope from the normal.
      projectOnPlane(this.wallNormal, this.wallNormal, this.up);
      normalize(this.wallNormal, this.wallNormal, n);
      this.wallSurface = surface === 'roof' ? 'wall' : surface;
    }
  }

  /**
   * The legs: is there ground or a roof within reach of the feet? Standing keeps the centre of mass
   * `standHeight` above it; landing on it is the transition into running (handled by the caller).
   */
  private supportCheck(dt: number, limitStepUp: boolean): void {
    const T = this.tuning;
    const up = this.up;
    const wasSupported = this.supported;
    this.world.groundAt(this.p, this.ground);
    const r = len(this.p);
    const hGround = r - this.ground.radius;
    this.altitude = hGround;
    this.over = this.ground.water ? 'water' : this.ground.surface;
    let h = hGround;
    let surface: SurfaceKind = this.ground.surface;
    let water = this.ground.water;
    let on = -1;
    copy(this.t2, this.ground.normal);
    const reach = T.standHeight + (wasSupported ? SNAP_DOWN : 0.05);
    set(this.t1, -up.x, -up.y, -up.z);
    if (this.world.raycast(this.p, this.t1, reach, this.hit) && this.hit.distance < h && this.hit.surface !== 'ground' && dot(this.hit.normal, up) > FLOOR_UP && !this.isThrough(this.hit.objectId)) {
      h = this.hit.distance;
      surface = this.hit.surface;
      water = false;
      on = this.hit.objectId;
      copy(this.t2, this.hit.normal);
    }
    const vu = dot(this.v, up);
    const jumping = vu > JUMP_SPEED;
    if (!jumping && h <= T.standHeight + (wasSupported ? SNAP_DOWN : 0)) {
      let lift = T.standHeight - h;
      // Running onto a step: rise over a few steps rather than in one pop.
      if (limitStepUp && wasSupported && lift > 0) lift = Math.min(lift, STEP_UP_SPEED * dt);
      addScaled(this.p, this.p, up, lift);
      if (vu < 0) addScaled(this.v, this.v, up, -vu);
      this.supported = true;
      this.supportId = on;
      this.supportSurface = surface;
      this.supportWater = water;
      copy(this.supportNormal, this.t2);
      this.surface = surface;
    } else {
      this.supported = false;
    }
    // The city ground is solid even far below the reach of the legs (a fast fall, a sweep miss).
    if (len(this.p) < this.ground.radius + T.bodyRadius) {
      const rr = len(this.p);
      const s = (this.ground.radius + T.bodyRadius) / rr;
      this.p.x *= s;
      this.p.y *= s;
      this.p.z *= s;
    }
  }

  // --- Contacts become modes ----------------------------------------------------------------

  private afterContacts(dt: number, wasSupported: boolean): void {
    const T = this.tuning;
    const anyLine = this.left.attached || this.right.attached;

    // Landing (DESIGN §3.7): from the air onto a street, roof or the sea.
    if (this.supported && !wasSupported) {
      const impact = Math.max(0, -dot(this.preV, this.up));
      for (const rope of this.ropes()) if (rope.attached) rope.touchedGround = true;
      if (this.supportId >= OBJECT_IDS.DYNAMIC && impact > 1) this.touch(this.supportId, 'land', -this.up.x * impact, -this.up.y * impact, -this.up.z * impact);
      const trick = this.tricks.land(T);
      if (trick === 'bail') {
        this.wipeOut(impact);
        return;
      }
      if (trick === 'clean') this.tricks.end();
      if (this.tricks.airTurns > 0) this.landTurns();
      if (!anyLine && this.mode !== 'stumbling') {
        const roll = impact > T.rollImpact;
        if (roll) {
          this.rollLeft = T.rollTime;
          const vu = dot(this.v, this.up);
          this.v.x = (this.v.x - this.up.x * vu) * T.rollKeep;
          this.v.y = (this.v.y - this.up.y * vu) * T.rollKeep;
          this.v.z = (this.v.z - this.up.z * vu) * T.rollKeep;
        }
        this.perfectStreak = 0;
        this.runTime = 0;
        // Face where the landing was carrying the hero.
        projectOnPlane(this.t0, this.v, this.up);
        if (normalize(this.t0, this.t0) > 1) copy(this.heading, this.t0);
        this.emit({ type: 'landed', impact, surface: this.supportSurface, roll });
        if (this.mode === 'wallrun') this.endWallRun(false);
      }
    } else if (!this.supported && wasSupported && !anyLine && (this.mode === 'running' || this.mode === 'rolling') && dot(this.v, this.up) < JUMP_SPEED) {
      // Running off a roof is a leap that keeps the speed (DESIGN §3.7).
      addScaled(this.v, this.v, this.up, T.edgeLeapUp);
      this.emit({ type: 'leap' });
    } else if (this.supported && anyLine) {
      for (const rope of this.ropes()) if (rope.attached) rope.touchedGround = true;
    }

    // Walls.
    if (this.wallContact) {
      const n = this.wallNormal;
      const speed = len(this.preV);
      const into = -dot(this.preV, n);
      const incidence = speed > 1e-6 ? Math.asin(clamp(into / speed, -1, 1)) / DEG : 0;
      const stick = this.stickMode;
      if (this.mode === 'wallrun') {
        this.wallLost = 0;
      } else if (stick && !anyLine && this.mode !== 'stumbling' && this.onRoad()) {
        // From the road a wall is a road too, for who drives at it. Who only took a corner too wide stays down here.
        if (into > T.wallTake && this.meansWall()) this.takeWall(into);
        else this.glance(into);
      } else if (stick && this.mode !== 'stumbling' && speed >= T.wallRunMinSpeed && (this.supported ? into > T.wallTake : into > (anyLine ? 2.5 : 0.5))) {
        this.takeWall(into);
      } else if (!stick && this.mode !== 'stumbling' && !this.supported && speed >= T.wallRunMinSpeed && into > 0.5) {
        if (incidence < T.wallRunAngle) {
          // A slingshot that meets a wall becomes a wall-run: its lines let go (no launch), or they
          // would put the mode straight back, a wall-run that starts and ends in the same step.
          if (this.mode === 'slingshot') this.endSlingshot(false);
          this.startWallRun(false);
        } else this.headOn(speed, into);
      } else if (this.supported && this.mode === 'running' && into > 0.5 && speed >= T.wallRunMinSpeed && incidence >= T.wallRunAngle) {
        this.headOn(speed, into);
      } else if (this.supported) {
        // Running into a wall at an angle: turn along it and keep going.
        projectOnPlane(this.t0, this.heading, n);
        if (normalize(this.t0, this.t0) > 0.2) copy(this.heading, this.t0);
      }
    } else if (this.mode === 'wallrun') {
      this.wallLost++;
      if (this.wallLost >= WALL_LOST_STEPS) this.endWallRun(false);
    }
    if (this.mode === 'wallrun') {
      this.wallRunTime += dt;
      if (this.supported) this.endWallRun(false);
      else if (this.wallRunTime >= T.wallRunTime && !this.climbs()) this.endWallRun(true);
      else if (this.stickMode && this.stickAmount > 0.3 && this.stickAlong() && dot(this.stickHere, this.wallNormal) > 0.7) this.endWallRun(true);
    }

    // Slingshot: let go on passing through the gap (DESIGN §3.6).
    if (this.mode === 'slingshot' && this.slingArmed) {
      sub(this.t0, this.p, this.slingGap);
      if (dot(this.t0, this.slingGapDir) >= 0) this.endSlingshot(true);
    }

    // Lines that reach their anchor's side of a wall after a stumble or a slingshot reset.
    this.runTime = this.supported && this.mode === 'running' ? this.runTime + dt : 0;
  }

  /** On the ground, or only just off it: a kerb, a bump, a hop. */
  private onRoad(): boolean {
    return this.supported || (this.offRoad < ROAD_HOP && this.altitude < 2.5);
  }

  /** Whether the thumb is at the wall the car has met. */
  private meansWall(): boolean {
    return this.stickAmount > 0 && this.stickAlong() && -dot(this.stickHere, this.wallNormal) > WALL_MEANT;
  }

  /**
   * The car on the road meets a wall that its driver does not mean to go up. It goes on along it, the way the thumb
   * points as much as the way it came, and keeps most of its speed: a corner taken too wide is a corner taken.
   */
  private glance(into: number): void {
    const n = this.wallNormal;
    const h = this.heading;
    if (into < GLANCE_FROM) {
      // Leaning on it: the nose along it, if it was in it.
      if (dot(h, n) < 0 && this.glanceLeft <= 0) {
        projectOnPlane(this.t0, h, n);
        if (normalize(this.t0, this.t0) > 0.2) copy(h, this.t0);
      }
      return;
    }
    const came = this.t0;
    projectOnPlane(came, this.preV, this.up);
    const speed = normalize(came, came, h);
    const way = this.glanceWay;
    projectOnPlane(way, came, n);
    if (this.stickAmount > 0 && this.stickAlong()) {
      projectOnPlane(this.t1, this.stickHere, n);
      addScaled(way, way, this.t1, 0.9 * this.stickAmount);
    }
    projectOnPlane(way, way, this.up);
    if (normalize(way, way) < 0.05) {
      // Square on, and no thumb to say which way: it has come to a wall, and stops there.
      return;
    }
    const square = clamp(into / Math.max(1, speed), 0, 1);
    const keeps = speed * (1 - (1 - GLANCE_KEEP) * square * square);
    const climb = dot(this.v, this.up);
    set(this.v, way.x * keeps + this.up.x * climb, way.y * keeps + this.up.y * climb, way.z * keeps + this.up.z * climb);
    this.glanceLeft = Math.PI / GLANCE_TURN;
  }

  /** On its wheels again: the whole turns of this flight pay out as a boost, as a jump does in any good kart. */
  private landTurns(): void {
    const turns = this.tricks.airTurns;
    this.tricks.airTurns = 0;
    if (!this.stickMode) return;
    const level = Math.min(3, turns) as DriftLevel;
    const duration = this.tuning.trickBoost[(level - 1) as 0 | 1 | 2];
    this.boost = Math.max(this.boost, duration);
    this.emit({ type: 'boost', level, duration });
  }

  /** Down in the middle of a trick: the car bounces on, dizzy, and the flow is mostly gone. */
  private wipeOut(impact: number): void {
    const vu = dot(this.v, this.up);
    const hop = clamp(impact * 0.4, 3, 7);
    set(this.v, (this.v.x - this.up.x * vu) * 0.5 + this.up.x * hop, (this.v.y - this.up.y * vu) * 0.5 + this.up.y * hop, (this.v.z - this.up.z * vu) * 0.5 + this.up.z * hop);
    this.supported = false;
    this.boost = 0;
    this.perfectStreak = 0;
    this.flow /= 3;
    this.updateFlowLevel();
    this.stumbleLeft = this.tuning.bailTime;
    this.setMode('stumbling');
  }

  /**
   * The stick's car meets a wall: its wheels are on it, and what speed it had into the wall goes where the
   * thumb points on it: up it as on a ramp, or along it as round a banked corner, so there is no way to hit a
   * wall that ends a run. (As a ramp would: turned, not added to what it already does that way, or touching
   * walls would be a way to fly.) A line it hung from lets go.
   */
  private takeWall(into: number): void {
    const d = this.t0;
    if (this.mode === 'slingshot') this.endSlingshot(false);
    for (const rope of this.ropes()) {
      if (!rope.active || rope.elastic) continue;
      if (rope.attached) {
        this.letGo(rope);
        this.tellLetGo();
      } else this.dropLine(rope);
    }
    this.wayOnWall();
    projectOnPlane(d, this.preV, this.wallNormal);
    const way = this.t1;
    if (dot(this.wallWay, this.wallWay) < 0.5) copy(way, this.up);
    else {
      // The harder it comes at the wall, the higher up the bank it goes before it has come round.
      addScaled(way, this.wallWay, this.up, (BANK_RISE * into) / (into + len(d) + 1));
      normalize(way, way);
    }
    const has = dot(d, way);
    addScaled(this.v, d, way, rampUp(has, into, WALL_UP / Math.max(0.2, dot(way, this.up))) - has);
    this.supported = false;
    this.startWallRun(false);
    // Right under a ledge, perhaps.
    this.feelAhead(this.wallNormal, 0);
  }

  private startWallRun(climb: boolean): void {
    this.wallClimb = climb;
    this.wallRunTime = 0;
    this.wallSide = 0;
    this.wallLost = 0;
    this.wallGap = 0;
    this.wallRise = 0;
    this.lifting = false;
    this.ledgeLeft = 0;
    this.setMode('wallrun');
  }

  private endWallRun(timedOut: boolean): void {
    const n = this.wallNormal;
    if (timedOut) addScaled(this.v, this.v, n, WALL_PEEL);
    else if (!this.supported && dot(this.v, this.up) > 0 && !this.left.attached && !this.right.attached) {
      // Ran off the top of the wall: over the edge and onto the roof.
      addScaled(this.v, this.v, n, -MANTLE_PUSH);
      addScaled(this.v, this.v, this.up, 2);
    }
    this.wallClimb = false;
    this.setMode(this.supported ? 'running' : 'airborne');
  }

  /** A head-on wall hit: a bounce and a stumble, or on Relaxed a run straight up (DESIGN §3.7). */
  private headOn(speed: number, into: number): void {
    const T = this.tuning;
    const n = this.wallNormal;
    if (T.headOnWall === 'runUp') {
      const climb = Math.max(T.runSpeed, 0.7 * speed);
      set(this.v, this.up.x * climb, this.up.y * climb, this.up.z * climb);
      this.startWallRun(true);
      return;
    }
    // Keep a little of the speed along the wall and bounce off it.
    projectOnPlane(this.t0, this.preV, n);
    set(this.v, this.t0.x * 0.4 + n.x * into * T.bounceRestitution, this.t0.y * 0.4 + n.y * into * T.bounceRestitution, this.t0.z * 0.4 + n.z * into * T.bounceRestitution);
    for (const rope of this.ropes()) {
      if (rope.elastic) continue;
      this.dropLine(rope);
    }
    if (this.mode === 'slingshot') this.endSlingshot(false);
    this.stumbleLeft = T.stumbleTime;
    this.setMode('stumbling');
    this.emit({ type: 'stumble' });
  }

  /** Wall-jump (DESIGN §3.7): kick off the wall; the press also fires a line. */
  private wallJump(hand: Hand): void {
    const T = this.tuning;
    const n = this.wallNormal;
    projectOnPlane(this.t0, this.v, n);
    const vu = dot(this.t0, this.up);
    if (vu < 0) addScaled(this.t0, this.t0, this.up, -vu);
    set(this.v, this.t0.x + n.x * T.wallJumpOut + this.up.x * T.wallJumpUp, this.t0.y + n.y * T.wallJumpOut + this.up.y * T.wallJumpUp, this.t0.z + n.z * T.wallJumpOut + this.up.z * T.wallJumpUp);
    this.wallClimb = false;
    this.setMode('airborne');
    this.emit({ type: 'wallJump', hand });
  }

  private isAwayFromWall(hand: Hand): boolean {
    projectOnPlane(this.t0, this.v, this.up);
    normalize(this.t0, this.t0, this.heading);
    cross(this.t1, this.up, this.t0); // left
    const leftAway = dot(this.wallNormal, this.t1) > 0;
    return hand === 'left' ? leftAway : !leftAway;
  }

  // --- End of step: heading, mode, flow, near misses, footsteps, swing angles ---------------

  private finishStep(dt: number): void {
    this.updateUp();
    this.groundSpeed = len(this.v);
    if (this.framed || this.supportId >= 0) this.leaveFrame();
    this.updateHeading(dt);
    this.resolveMode(dt);
    this.flowStep(dt);
    this.stepCount++;
    if (this.stepCount % NEAR_MISS_EVERY === 0) this.nearMiss();
    this.footsteps(dt);
    // Swing-angle history for judging releases: in a double swing both lines carry the angle about
    // the line between their anchors (the swing the player sees), otherwise each line its own.
    const tNext = this.time + dt;
    const both = this.left.attached && this.right.attached && !this.left.elastic && !this.right.elastic && this.left.taut && this.right.taut;
    const doubleTheta = both ? this.swingAngle() : 0;
    for (const rope of this.ropes()) {
      if (!rope.attached) continue;
      rope.recordTheta(tNext, both ? doubleTheta : this.swingAngleOf(rope));
      if (rope === this.left || !both) this.tellSwing(rope, tNext);
    }
    this.noteContact();
    this.time = tNext;
    this.modeTime += dt;
  }

  /** The two moments of a swing worth telling: through the bottom of the arc, and round to the best place to let go. */
  private tellSwing(rope: Rope, now: number): void {
    const T = this.tuning;
    if (rope.elastic || !rope.taut || this.supported) return;
    const theta = rope.theta / DEG;
    const age = now - rope.attachedAt;
    const lead = (LOW_LEAD * this.groundSpeed) / Math.max(4, rope.length) / DEG;
    if (!rope.wasLow && theta >= -lead && theta < 60) {
      rope.wasLow = true;
      // (One that was caught on its way up has no bottom.)
      if (age > 0.15) this.emit({ type: 'swingLow', hand: rope.hand, speed: this.groundSpeed, altitude: this.altitude });
    }
    if (rope.wasSweet || age < T.minSwingTime) return;
    const stick = this.stickMode;
    // (On the way out, that is, and not on the way in under its hold.)
    if (stick && rope.closes) return;
    const from = stick ? this.sweetFrom(rope) : T.perfectMin;
    const to = stick ? T.holdEnd + 3 : T.perfectMax;
    if (theta < from || theta > to) return;
    rope.wasSweet = true;
    rope.sweetFrom = from;
    this.emit({ type: 'swingSweet', hand: rope.hand });
  }

  private updateHeading(dt: number): void {
    const up = this.up;
    if (!(this.supported && (this.mode === 'running' || this.mode === 'waterRun')) && this.mode !== 'perched') {
      // In the air the hero faces where they are going. Just off a bus, that would whip the car round
      // to face the bus's way in every hop on the spot: it holds, then comes round.
      projectOnPlane(this.t0, this.v, up);
      // (A wall is a road folded up: going up it is going at it.)
      if (this.hauling.on) addScaled(this.t0, this.t0, this.hauling.out, -Math.max(0, dot(this.v, up)));
      else if (this.mode === 'wallrun' && this.stickMode) addScaled(this.t0, this.t0, this.wallNormal, -Math.max(0, dot(this.v, up)));
      if (normalize(this.t0, this.t0) > 2) {
        if (this.offRide < 0) copy(this.heading, this.t0);
        else if (this.offRide > RIDE_HOLD) {
          const off = this.angleTo(this.heading, this.t0);
          const step = RIDE_TURN * dt;
          if (Math.abs(off) <= step) this.offRide = -1;
          rotateAround(this.heading, this.heading, up, clamp(off, -step, step));
        }
      }
    }
    if (this.offRide >= 0) this.offRide = this.supported || this.left.attached || this.right.attached ? -1 : this.offRide + dt;
    this.normalizeHeading();
  }

  /** Keep the heading a unit tangent; fall back to any tangent if it degenerates. */
  private normalizeHeading(): void {
    projectOnPlane(this.heading, this.heading, this.up);
    if (normalize(this.heading, this.heading) < 1e-6) copy(this.heading, this.fallbackTangent());
  }

  private resolveMode(dt: number): void {
    const T = this.tuning;
    let next: PlayerMode;
    if (this.mode === 'perched') next = 'perched';
    else if (this.stumbleLeft > 0) next = 'stumbling';
    else if (this.left.elastic || this.right.elastic) next = 'slingshot';
    else if (this.mode === 'wallrun') next = 'wallrun';
    else if (this.left.attached || this.right.attached) next = 'swinging';
    else if (this.perchZip || this.hauling.on || this.zipLeft > 0) next = 'zipping';
    else if (this.supported) next = this.rollLeft > 0 ? 'rolling' : this.supportWater ? 'waterRun' : 'running';
    else {
      // Diving (DESIGN §3.7): no line, nose down and fast.
      const speed = len(this.v);
      const down = speed > 1e-6 ? -dot(this.v, this.up) / speed : 0;
      const diving = this.mode === 'diving' ? speed > DIVE_EXIT_SPEED && down > Math.sin(DIVE_EXIT_ANGLE * DEG) : speed > T.diveMinSpeed && down > Math.sin(T.diveAngle * DEG);
      next = diving ? 'diving' : 'airborne';
    }
    // A line that is still flying keeps the pre-attach mode (e.g. running into a lift-off).
    if (next !== this.mode) this.setMode(next);
    this.diveTime = this.mode === 'diving' ? this.diveTime + dt : 0;
  }

  /** Change mode, with the events that mark the change (DESIGN §15.5 "what it outputs"). */
  private setMode(next: PlayerMode, events = true): void {
    const prev = this.mode;
    if (prev === next) return;
    this.mode = next;
    this.modeTime = 0;
    // However it leaves that wall, it is not between two pulls any more.
    if (prev === 'wallrun') this.pulledUp = false;
    if (!events) return;
    if (prev === 'diving') this.emit({ type: 'diveEnd' });
    if (prev === 'wallrun') this.emit({ type: 'wallrunEnd' });
    if (prev === 'waterRun') this.emit({ type: 'waterExit' });
    if (next === 'diving') this.emit({ type: 'diveStart' });
    if (next === 'wallrun') this.emit({ type: 'wallrunStart', surface: this.wallSurface, side: this.sideOf(this.wallNormal) });
    if (next === 'waterRun') this.emit({ type: 'waterEnter' });
    if (next === 'perched') this.emit({ type: 'perched' });
  }

  // --- Flow (DESIGN §3.8) -------------------------------------------------------------------

  addFlow(amount: number): void {
    this.flow = Math.min(100, this.flow + amount);
    this.updateFlowLevel();
  }

  private flowStep(dt: number): void {
    const T = this.tuning;
    const onGround = this.supported && this.mode !== 'perched';
    const pace = this.stickMode && !onGround ? T.flowStickDecay : 1;
    const decay = ((onGround ? T.flowDecayGround : T.flowDecayAir) + T.flowDecayPerPoint * this.flow) * pace;
    this.flow = Math.max(0, this.flow - decay * dt);
    if (onGround && this.groundSpeed < 1) this.stillTime += dt;
    else this.stillTime = 0;
    if (T.flowStillReset > 0 && this.stillTime > T.flowStillReset) this.flow = 0;
    this.updateFlowLevel();
  }

  private updateFlowLevel(): void {
    const prev = this.flowLevel;
    const hold = this.stickMode ? this.tuning.flowStickHold : FLOW_LEVEL_HYSTERESIS;
    let level = prev as number;
    while (level < 3 && this.flow >= FLOW_LEVELS[level]) level++;
    while (level > 0 && this.flow < FLOW_LEVELS[level - 1] - hold) level--;
    if (level !== prev) {
      this.flowLevel = level as FlowLevel;
      this.emit({ type: 'flowLevel', level: this.flowLevel, previous: prev });
    }
  }

  /** Within `nearMissDistance` of a wall above `nearMissSpeed`, without touching it (DESIGN §3.8). */
  private nearMiss(): void {
    const T = this.tuning;
    // (Along the wall an arm hauls it up is where it is meant to be.)
    if (this.nearMissCooldown > 0 || this.wallContact || this.supported || this.hauling.on || this.overEdge > 0) return;
    const speed = len(this.v);
    if (speed < T.nearMissSpeed) return;
    const n = this.world.collideSphere(this.p, T.nearMissDistance, this.nearContacts);
    let best = -1;
    for (let i = 0; i < n; i++) {
      const c = this.nearContacts[i];
      const upDot = dot(c.normal, this.up);
      if (upDot > FLOOR_UP || upDot < CEILING_UP || this.isThrough(c.objectId)) continue;
      if (best < 0 || c.depth > this.nearContacts[best].depth) best = i;
    }
    if (best < 0) return;
    const distance = T.nearMissDistance - this.nearContacts[best].depth;
    if (distance <= T.bodyRadius + 0.02) return;
    this.nearMissCooldown = NEAR_MISS_COOLDOWN;
    this.addFlow(T.flowNearMiss);
    this.emit({ type: 'nearMiss', distance, speed, side: this.sideOf(this.nearContacts[best].normal) });
  }

  /** One event per stride from a gait phase driven by speed (DESIGN §13.1 footsteps). */
  private footsteps(dt: number): void {
    const gaitMode = this.mode === 'running' || this.mode === 'waterRun' || this.mode === 'wallrun';
    if (!gaitMode) {
      this.gaitPhase = 0;
      return;
    }
    const speed = this.groundSpeed;
    if (speed < 0.5) return;
    const before = Math.floor(this.gaitPhase);
    this.gaitPhase += (speed * dt) / (GAIT_BASE + GAIT_PER_MS * speed);
    if (Math.floor(this.gaitPhase) !== before) {
      this.footIndex ^= 1;
      const surface: SurfaceKind = this.mode === 'wallrun' ? this.wallSurface : this.supportWater ? 'water' : this.supportSurface;
      this.emit({ type: 'footstep', foot: this.footIndex === 0 ? 'left' : 'right', surface, speed, climb: this.climbing });
    }
  }

  /**
   * The gait as the snapshot reports it: a cycle in [0, 1) over two footsteps, 0 when the left foot
   * goes down and 0.5 the right; 0 outside running, water-running and wall-running.
   */
  gaitCycle(): number {
    if (this.gaitPhase === 0) return 0;
    const step = this.gaitPhase - Math.floor(this.gaitPhase);
    return (this.footIndex === 0 ? 0 : 0.5) + step / 2;
  }

  // --- Geometry helpers ---------------------------------------------------------------------

  /** Which side of the hero a surface lies on, from its normal (pointing from it toward the hero). */
  private sideOf(n: Vec3): Hand {
    // n · (up × heading): positive when the normal points to the hero's left, so the surface is on the right.
    const u = this.up, h = this.heading;
    const s = n.x * (u.y * h.z - u.z * h.y) + n.y * (u.z * h.x - u.x * h.z) + n.z * (u.x * h.y - u.y * h.x);
    return s > 0 ? 'right' : 'left';
  }

  /**
   * The point the hero swings about: the anchor of a single line, or for two lines the closest
   * point on the line through both anchors (a playground swing seat). Null when not swinging.
   */
  swingPivot(out: Vec3): Vec3 | null {
    const l = this.left.attached && !this.left.elastic && this.left.taut;
    const r = this.right.attached && !this.right.elastic && this.right.taut;
    if (l && r) {
      const A = this.left.pivot;
      const B = this.right.pivot;
      sub(this.t0, B, A);
      const ab = normalize(this.t0, this.t0);
      if (ab < 1e-6) return copy(out, A);
      sub(out, this.p, A);
      const s = clamp(dot(out, this.t0), 0, ab);
      return addScaled(out, A, this.t0, s);
    }
    if (l) return copy(out, this.left.pivot);
    if (r) return copy(out, this.right.pivot);
    return null;
  }

  /**
   * Signed swing angle of a line (DESIGN §3.4): the angle of the line from straight down, in the
   * plane the hero is swinging in (the plane of the line and the velocity), positive once past the
   * bottom and rising. Lines are anchored to the side as well as ahead, so the swing is a spherical
   * pendulum: its plane turns as the path curves, and the line's angle from the vertical is the one
   * measure that stays meaningful (its minimum is the bottom of the arc).
   */
  swingAngleOf(rope: Rope): number {
    sub(this.t0, this.p, rope.pivot);
    return this.angleFromDown(this.t0);
  }

  /** The snapshot's swing angle: the pivot of the current swing, 0 when not swinging. */
  swingAngle(): number {
    const pivot = this.swingPivot(this.t1);
    if (!pivot) return 0;
    sub(this.t0, this.p, pivot);
    return this.angleFromDown(this.t0);
  }

  private angleFromDown(r: Vec3): number {
    const d = len(r);
    if (d < 1e-6) return 0;
    const a = Math.acos(clamp(-dot(r, this.up) / d, -1, 1));
    return dot(this.v, this.up) >= 0 ? a : -a;
  }

  handPosition(hand: Hand, out: Vec3): Vec3 {
    cross(out, this.up, this.heading); // left
    const s = hand === 'left' ? HAND_SIDE : -HAND_SIDE;
    out.x = this.p.x + out.x * s + this.up.x * HAND_UP;
    out.y = this.p.y + out.y * s + this.up.y * HAND_UP;
    out.z = this.p.z + out.z * s + this.up.z * HAND_UP;
    return out;
  }

  private distanceTo(q: Vec3): number {
    const dx = this.p.x - q.x, dy = this.p.y - q.y, dz = this.p.z - q.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  private limitSpeed(max: number): void {
    const s = len(this.v);
    if (s > max) {
      const k = max / s;
      this.v.x *= k;
      this.v.y *= k;
      this.v.z *= k;
    }
  }

  private updateUp(): void {
    normalize(this.up, this.p, this.up);
  }

  /** Any tangent, for degenerate headings. */
  private fallbackTangent(): Vec3 {
    set(this.t1, 0, 1, 0);
    if (Math.abs(dot(this.t1, this.up)) > 0.9) set(this.t1, 1, 0, 0);
    projectOnPlane(this.t1, this.t1, this.up);
    normalize(this.t1, this.t1);
    return this.t1;
  }

  private hand(hand: Hand): HandControl {
    return hand === 'left' ? this.handLeft : this.handRight;
  }

  private ropes(): readonly [Rope, Rope] {
    return this.ropePair;
  }
  private readonly ropePair: readonly [Rope, Rope] = [this.left, this.right];
}

/** What a climb (m/s) becomes when this much speed meets a wall: it turns that way, as on a ramp, and is not added to a climb there was. */
function rampUp(climb: number, into: number, most = WALL_UP): number {
  const ramp = Math.min(most, 0.85 * into);
  return climb > 0 ? Math.hypot(climb, ramp) : climb + ramp;
}

const HANDS: readonly Hand[] = ['left', 'right'];

