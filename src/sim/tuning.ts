/**
 * Every movement number, per assist profile (DESIGN §3.9, §7). The simulation reads only this
 * table, so the debug panel (`?debug`) can edit a live copy and the bots can compare profiles.
 *
 * Units: metres, seconds, m/s, m/s², degrees for angles (converted where they are used).
 * The values started as DESIGN's and were tuned against the bots on the real city in M5
 * (src/sim/README.md lists what changed and why); where DESIGN gives none, the comment says what
 * the number does so it can be tuned against the bots (DESIGN §6) and on a phone.
 */
import type { AssistLevel } from '../contracts/game';

export type HeadOnWall = 'bounce' | 'runUp';

export interface Tuning {
  // --- Body and world (§3.1) ---------------------------------------------------------------
  /** Gravity toward the planet's centre (m/s²). */
  gravity: number;
  /** Free-fall terminal speed (m/s); sets the quadratic drag k = g / v². */
  terminalSpeed: number;
  /** Collision sphere radius round the centre of mass (m). */
  bodyRadius: number;
  /** Centre of mass above the feet when standing (m); the legs are a ray this long. */
  standHeight: number;

  // --- The line (§3.2) ------------------------------------------------------------------------
  /** How fast a fired line travels (m/s): about 0.1 s to a typical anchor. */
  lineSpeed: number;
  /** Duration of the soft catch after a line goes taut (s). */
  softCatchTime: number;
  /** How far a line may stretch during the soft catch, as a fraction of its length. */
  maxStretch: number;
  /** Stiffness of the soft catch (1/s²): ω ≈ √k. */
  catchStiffness: number;
  /** Damping of the soft catch (1/s); 2√k is critical. */
  catchDamping: number;
  /** Below this outward speed (m/s) a line goes taut without the soft catch. */
  catchMinSpeed: number;
  /** Reel-in speed when the chosen length is shorter than the distance on attach (m/s). */
  reelSpeed: number;
  /**
   * A reel-in brings the hero up to this speed and no further (m/s): past it, the reel turns the
   * hero toward the anchor without adding speed. Speed above it is earned (DESIGN §6).
   */
  reelCap: number;
  /** How fast the stretch left over after a soft catch is taken back up (m/s). */
  stretchTakeUp: number;
  /** Shortest line (m). */
  minLength: number;

  // --- Swing assists (§3.3) -------------------------------------------------------------------
  /** Lowest point of an arc stays this far above the ground (m). */
  clearance: number;
  /** Push along the travel direction at the bottom of a swing (m/s²), fading to 0 at horizontal. */
  pump: number;
  /**
   * Swing speed soft cap (m/s): the pump fades out over `capBand` below it. It is the cruise speed
   * pumping alone keeps; each flow level raises it by `flowCapBonus`.
   */
  swingSoftCap: number;
  /** Width of the soft cap's fade (m/s). */
  capBand: number;
  /** Jump on a press while standing (m/s up) before the line reels in (lift-off). */
  liftOffJump: number;
  /** On lift-off the line reels to at most this fraction of the distance, so the swing starts in the air. */
  liftOffReel: number;
  /**
   * Swing carry: when a line attaches while the hero is moving toward its anchor, or when a reel-in
   * ends, this share of the speed along the line is turned into speed along the arc (the total speed
   * is kept). Without it a line fired ahead starts slack and catches late, past the bottom.
   */
  attachCarry: number;
  /**
   * Share of the carry kept when the line catches the hero still rising toward the anchor (a press
   * at the wrong moment); the full carry is for a line that catches a fall (DESIGN §6: firing on
   * the way down is a skill). Blends linearly over `carryRiseSpeed` (m/s) of climb.
   */
  carryWhenRising: number;
  carryRiseSpeed: number;
  /**
   * Swing pivot shift: a line swings about a point moved this share of the way from its anchor
   * toward the hero's line of travel (horizontally, fixed when the line lands; the line is still
   * drawn to the anchor). An anchor on a facade beside a 30 m avenue otherwise turns the path 35–50°
   * by the sweet spot and the hero meets the facade right after letting go. Held long, a line still
   * swings the hero round (tetherball, corner whip), on a tighter circle.
   */
  pivotShift: number;

  // --- Release (§3.4) -------------------------------------------------------------------------
  /** Largest release boost (m/s) along the velocity, at the window's centre. */
  releaseBoost: number;
  /** Release window: θ from straight down, rising (degrees). */
  windowMin: number;
  windowMax: number;
  /** Perfect zone inside the window (degrees). */
  perfectMin: number;
  perfectMax: number;
  /** A swing must last this long to earn a boost (s). */
  minSwingTime: number;
  /** Relaxed: share of the boost granted on any rising release outside the window (0 = none). */
  boostFloor: number;

  // --- Zip and perch (§3.5) -------------------------------------------------------------------
  /** Press and release within this time is a tap: a zip (s). */
  tapTime: number;
  /** Zip pull toward the anchor (m/s). */
  zipSpeed: number;
  /** Zip lift (m/s up). */
  zipUp: number;
  /** Zips closer together than this are weaker (s). */
  zipRepeatWindow: number;
  /** Strength of a repeated zip. */
  zipRepeatFactor: number;
  /** A zip to an anchor this close below a roof edge lands perched on it (m). */
  perchRange: number;
  /** Speed of the guided zip up to a perch (m/s). */
  perchZipSpeed: number;
  /** Leap from a perch: forward and up (m/s). */
  leapForward: number;
  leapUp: number;

  // --- Double swing and slingshot (§3.6) ------------------------------------------------------
  /** Two presses closer than this are "together": a slingshot (s). */
  slingWindow: number;
  slingCooldown: number;
  /** Elastic rest length as a fraction of the distance on attach. */
  slingRestFraction: number;
  /** Elastic stiffness per line (1/s²). */
  slingStiffness: number;
  /** Damping of the elastic lines (1/s). */
  slingDamping: number;
  /** A slingshot lets go by itself after this long (s). */
  slingMaxTime: number;
  /** Speed cap during the fling (m/s). */
  slingMaxSpeed: number;

  // --- Ground, roofs, walls, water (§3.7) -----------------------------------------------------
  runSpeed: number;
  sprintSpeed: number;
  /** Running this long reaches the sprint speed (s). */
  sprintAfter: number;
  /** Speeding up to the run speed (m/s²). */
  runAccel: number;
  /** Slowing down to the run speed after a fast landing (m/s²). */
  runDecel: number;
  /** Turn rate when holding a side with no line on the ground (deg/s). */
  turnRate: number;
  /** A tap with no line on the ground side-steps by this much (deg). */
  sideStep: number;
  /** Running off a roof edge hops up by this much (m/s). */
  edgeLeapUp: number;
  /** Ledges up to this high above the feet are stepped or vaulted onto (m). */
  stepUpHeight: number;
  /** Walls hit at less than this from their surface are run along (deg). */
  wallRunAngle: number;
  /** Longest wall-run (s). */
  wallRunTime: number;
  /** Gravity during a wall-run, as a fraction. */
  wallRunGravity: number;
  /** Slowest hit that becomes a wall-run or a bounce (m/s). */
  wallRunMinSpeed: number;
  /** Wall-jump kick: out of the wall and up (m/s). */
  wallJumpOut: number;
  wallJumpUp: number;
  headOnWall: HeadOnWall;
  /** Bounce off a head-on wall (restitution of the normal speed). */
  bounceRestitution: number;
  stumbleTime: number;
  /** Downward speed above which a landing is a roll (m/s). */
  rollImpact: number;
  /** Share of the horizontal speed a roll keeps. */
  rollKeep: number;
  rollTime: number;
  /** Diving: faster than this (m/s) … */
  diveMinSpeed: number;
  /** … and heading at least this far below the horizon (deg). */
  diveAngle: number;
  /** Drag while diving, as a fraction of the normal drag. */
  diveDragFactor: number;
  /** Bonus speed when a line catches a dive (m/s), reached after `diveBonusTime` of diving. */
  diveBonus: number;
  diveBonusTime: number;
  /** Running on water slows to this jog (m/s). */
  waterJogSpeed: number;
  waterDecel: number;

  // --- Air (§2.1) -----------------------------------------------------------------------------
  /** Sideways lean when holding a side with no line in the air (m/s²). */
  airSteer: number;

  // --- Aim assist (§5) ------------------------------------------------------------------------
  /** Half-angle of the aim cone round the ideal line (deg). */
  aimCone: number;
  aimRange: number;
  /** Ideal line: angle to the side of forward (deg), when fast and when slow. */
  aimSideFast: number;
  aimSideSlow: number;
  /** Ideal line: elevation above the horizon (deg), when fast and high / slow or low. */
  aimElevationFast: number;
  aimElevationSlow: number;
  /** Ideal distance D*, from standing still to `aimDistSpeed` (m). */
  aimDistMin: number;
  aimDistMax: number;
  aimDistSpeed: number;
  /** Anchors must be at least this far above the hero (m). */
  aimMinHeight: number;
  /** Score bonus for the current anchor (hysteresis). */
  aimHysteresis: number;
  /** Score bonus for a corner the heading points past. */
  aimCornerBonus: number;
  /** dot(direction, side) below this is the wrong side: never chosen. */
  aimWrongSide: number;

  // --- Flow (§3.8) ----------------------------------------------------------------------------
  flowSwing: number;
  flowPerfect: number;
  flowNearMiss: number;
  flowSling: number;
  flowZip: number;
  /** Decay per second in the air and on the ground. */
  flowDecayAir: number;
  flowDecayGround: number;
  /**
   * Extra decay per second per point of flow: holding a high level takes a steady supply of good
   * swings (perfect releases, near misses, slingshots), not just swinging about.
   */
  flowDecayPerPoint: number;
  /** Standing still this long empties the meter (s); 0 = never (Relaxed). */
  flowStillReset: number;
  /** Each flow level raises the release boost by this fraction. */
  flowLevelBonus: number;
  /** Each flow level raises the swing's soft cap (the pump's cruise speed) by this fraction. */
  flowCapBonus: number;
  nearMissDistance: number;
  nearMissSpeed: number;
}

/** Standard: DESIGN's middle column. */
const STANDARD: Tuning = {
  gravity: 20,
  terminalSpeed: 65,
  bodyRadius: 0.45,
  standHeight: 1.0,

  lineSpeed: 400,
  softCatchTime: 0.15,
  maxStretch: 0.08,
  catchStiffness: 150,
  catchDamping: 18,
  catchMinSpeed: 2,
  reelSpeed: 25,
  reelCap: 16,
  stretchTakeUp: 6,
  minLength: 5,

  clearance: 2.5,
  pump: 7,
  swingSoftCap: 18,
  capBand: 6,
  liftOffJump: 6,
  liftOffReel: 0.8,
  attachCarry: 1,
  carryWhenRising: 0.3,
  carryRiseSpeed: 8,
  pivotShift: 0.65,

  releaseBoost: 8,
  windowMin: 25,
  windowMax: 55,
  perfectMin: 34,
  perfectMax: 46,
  minSwingTime: 0.35,
  boostFloor: 0,

  tapTime: 0.18,
  zipSpeed: 14,
  zipUp: 4,
  zipRepeatWindow: 0.8,
  zipRepeatFactor: 0.5,
  perchRange: 12,
  perchZipSpeed: 22,
  leapForward: 11,
  leapUp: 8,

  slingWindow: 0.12,
  slingCooldown: 3,
  slingRestFraction: 0.2,
  slingStiffness: 2.2,
  slingDamping: 0.15,
  slingMaxTime: 2.0,
  slingMaxSpeed: 58,

  runSpeed: 9,
  sprintSpeed: 12,
  sprintAfter: 2,
  runAccel: 22,
  runDecel: 7,
  turnRate: 120,
  sideStep: 45,
  edgeLeapUp: 4,
  stepUpHeight: 1.1,
  wallRunAngle: 60,
  wallRunTime: 1.5,
  wallRunGravity: 0.3,
  wallRunMinSpeed: 6,
  wallJumpOut: 9,
  wallJumpUp: 7,
  headOnWall: 'bounce',
  bounceRestitution: 0.3,
  stumbleTime: 0.5,
  rollImpact: 18,
  rollKeep: 0.85,
  rollTime: 0.55,
  diveMinSpeed: 15,
  diveAngle: 35,
  diveDragFactor: 0.45,
  diveBonus: 5,
  diveBonusTime: 0.6,
  waterJogSpeed: 6,
  waterDecel: 6,

  airSteer: 3,

  aimCone: 38,
  aimRange: 70,
  aimSideFast: 40,
  aimSideSlow: 62,
  aimElevationFast: 40,
  aimElevationSlow: 65,
  aimDistMin: 18,
  aimDistMax: 45,
  aimDistSpeed: 45,
  aimMinHeight: 2,
  aimHysteresis: 0.12,
  aimCornerBonus: 0.15,
  aimWrongSide: 0.1,

  flowSwing: 4,
  flowPerfect: 25,
  flowNearMiss: 10,
  flowSling: 12,
  flowZip: 5,
  flowDecayAir: 3,
  flowDecayGround: 12,
  flowDecayPerPoint: 0.05,
  flowStillReset: 1,
  flowLevelBonus: 0.25,
  flowCapBonus: 0.5,
  nearMissDistance: 1.5,
  nearMissSpeed: 25,
};

/** Relaxed: first-time and younger players (DESIGN §7). */
const RELAXED: Tuning = {
  ...STANDARD,
  pivotShift: 0.75,
  carryWhenRising: 0.6,
  flowDecayPerPoint: 0.03,
  gravity: 18,
  terminalSpeed: 60,
  pump: 9,
  swingSoftCap: 26,
  reelCap: 20,
  releaseBoost: 7,
  windowMin: 15,
  windowMax: 65,
  perfectMin: 30,
  perfectMax: 50,
  boostFloor: 0.35,
  clearance: 4,
  aimCone: 50,
  airSteer: 5,
  headOnWall: 'runUp',
  aimHysteresis: 0.15,
  aimCornerBonus: 0.3,
  flowDecayGround: 5,
  flowStillReset: 0,
  flowSwing: 8,
  flowCapBonus: 0.35,
};

/** Pro: players chasing times (DESIGN §7). */
const PRO: Tuning = {
  ...STANDARD,
  pivotShift: 0.5,
  carryWhenRising: 0,
  gravity: 22,
  terminalSpeed: 65,
  pump: 3,
  swingSoftCap: 24,
  reelCap: 20,
  releaseBoost: 10,
  windowMin: 32,
  windowMax: 48,
  perfectMin: 38,
  perfectMax: 42,
  clearance: 1,
  aimCone: 30,
  airSteer: 2,
  aimHysteresis: 0.06,
  aimCornerBonus: 0.1,
};

export const TUNING_PROFILES: Readonly<Record<AssistLevel, Readonly<Tuning>>> = Object.freeze({
  relaxed: Object.freeze(RELAXED),
  standard: Object.freeze(STANDARD),
  pro: Object.freeze(PRO),
});

/** A mutable copy of a profile, for the simulation to read and the debug panel to edit. */
export function tuningFor(level: AssistLevel): Tuning {
  return { ...TUNING_PROFILES[level] };
}

/** Quadratic drag coefficient k (1/m) for `a = −k|v|v`, from the terminal speed. */
export function dragCoefficient(t: Tuning): number {
  return t.gravity / (t.terminalSpeed * t.terminalSpeed);
}
