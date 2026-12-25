/**
 * Every movement number, per assist profile (DESIGN §3.9, §7). The simulation reads only this
 * table, so the debug panel (`?debug`) can edit a live copy and the bots can compare profiles.
 *
 * Units: metres, seconds, m/s, m/s², degrees for angles (converted where they are used).
 * The starting values are DESIGN's; where it gives none, the comment says what the number does so
 * it can be tuned against the bots (DESIGN §6) and on a phone.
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

  // --- The line (§3.3) ------------------------------------------------------------------------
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
   * How fast the reel gets up to speed (m/s²): a reel that starts at full speed is a yank (the
   * owner's playtest), one that builds up over a few tenths of a second is a pull.
   */
  reelAccel: number;
  /** How fast the stretch left over after a soft catch is taken back up (m/s). */
  stretchTakeUp: number;
  /** Shortest line (m). */
  minLength: number;

  // --- Swing assists (§3.3) -------------------------------------------------------------------
  /** Lowest point of an arc stays this far above the ground (m). */
  clearance: number;
  /** Push along the travel direction at the bottom of a swing (m/s²), fading to 0 at horizontal. */
  pump: number;
  /** Swing speed soft cap (m/s): the pump fades out over `capBand` below it. */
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
   * Time constant of the carry (s): the approach turns onto the arc over a few of these rather than
   * in one step, which jolted the velocity by up to 9 m/s and read as a yank.
   */
  carryTime: number;
  /** The carry builds up over this long (s) instead of starting at full strength. */
  carryOnset: number;
  /**
   * Swing pivot shift: a line lands swinging about a point moved this share of the way from its
   * anchor toward the hero's line of travel (horizontally; the line is still drawn to the anchor).
   * At 1 a plain swing runs straight down the street whichever side its anchor is on, so
   * alternating hands goes straight (DESIGN §2.1, §4). An anchor beside the path otherwise pulls the
   * swing toward its facade and the hero meets it soon after letting go.
   */
  pivotShift: number;
  /**
   * The straightened swing keeps its radius: moving the pivot sideways over the line of travel
   * brings it closer to the hero, and an anchor beside the hero became a pivot right overhead, a
   * line a third as long as the one drawn that whipped a fast hero up and over. The pivot is raised
   * to give back this share (0..1) of the radius the shift took.
   */
  pivotLift: number;
  /**
   * Hold to turn (DESIGN §2.1, §4): a lone line held this long (s) starts curving the swing toward
   * its side, reaching full turn over `turnRamp` (s), on a circle `turnRadius` wide (m), wider when
   * fast so the sideways pull stays under `turnAccel` (m/s²). A plain swing is released before
   * `turnDelay` and runs straight.
   */
  turnDelay: number;
  turnRamp: number;
  turnRadius: number;
  turnAccel: number;
  /**
   * A turning swing settles to the bottom of its arc (the share of the pivot's lead or lag removed
   * once the turn is under way): round a corner the hero orbits like a tetherball, keeping height
   * and speed, instead of swinging on up and stalling while the turn waits for the swing.
   */
  turnSettle: number;
  /**
   * Street-guided turns (DESIGN §2.1, §4): a held turn in the city takes the next street on its side
   * within reach, round the corner onto its middle, instead of the tightest clear circle (which
   * found openings that were not streets, and came out of corners pointing anywhere). Off the
   * streets, and with this 0, a held turn takes the circle.
   */
  turnGuide: number;
  /**
   * Street steering (DESIGN §3.3): while swinging along a street (within `streetSnap`° of its
   * direction, and not holding a turn), the swing turns toward the street's direction at up to
   * `streetSteer` °/s, and toward its middle by `streetCentre` (0..1) of the angle that would aim at
   * the centreline 40 m ahead. Alternating hands then follows the street, round the Ring's bends
   * too, and a turn let go a little early or late lines up with the new street by itself (the
   * Spider-Man games' swing steering assist). 0 turns it off.
   */
  streetSteer: number;
  streetSnap: number;
  streetCentre: number;

  // --- The stick's swing (§3.2) ----------------------------------------------------------------
  /** The hardest a line pulls (m/s²): past it the arm gives; and the hardest once the road is coming. */
  pullMax: number;
  pullHard: number;
  /** Winding in speeds the car up to this and no further (m/s). */
  reelCap: number;
  /** Taking hold draws the car in along the line, this hard when fast and when slow (m/s²), for this long (s). */
  tug: number;
  tugSlow: number;
  tugTime: number;
  /** An arm has all its strength for that again this long after it last did it (s). */
  tugRest: number;
  /** How hard the car works itself up on the line, slow and fast (m/s²), and up to what speed (m/s). */
  pumpSlow: number;
  pumpFast: number;
  swingCap: number;
  /** The air is as thick as makes a free fall end at this speed (m/s); with two hands it is `terminalSpeed`. */
  flySpeed: number;
  /** The share of the anchor's sideways offset taken out of the pull while the player goes straight. */
  swingOver: number;
  /** Leaning: the most of it (m/s²), how much per angle off the way wanted (1/s), and how quickly it comes (s). */
  lean: number;
  leanGain: number;
  leanEase: number;
  /** A stick this near a street's direction means the street, more and more the nearer (°). */
  stickSnap: number;
  /** In the air: how hard the car can push itself about (m/s²), and up to what speed that way (m/s). */
  airPush: number;
  airSpeed: number;
  /** A swing should sweep down to about this far above the road (m): the anchor is chosen for it. */
  swingLow: number;
  /**
   * Low over the road an arm lifts the car as it swings: the arc of its line ends at least so much higher than it was
   * caught, up to this height; from that one on a swing may come down as deep as it likes (m).
   */
  liftBy: number;
  liftTo: number;
  liftOff: number;
  /** The lift takes no more than this share off a line, and leaves at least so many seconds' travel of it (s). */
  liftShare: number;
  liftSwing: number;
  /** How much the stick's aim cares for a deep sweep, next to getting along the way wanted. */
  aimSweep: number;
  /** And how much it counts that a swing goes through the next ring of a course, if there is one. */
  aimThrough: number;
  /**
   * The button held: the arm lets go by itself at this swing angle (°), or slower than this with nothing
   * more to gain (m/s), and the other one reaches out once the car falls this fast (m/s).
   */
  holdEnd: number;
  /**
   * The last stretch of the arc before that (°), and no less than this much time of it (s): letting go oneself in it
   * is what pays best. It is told, and a thumb needs a moment to follow, however fast the car comes round.
   */
  holdSweet: number;
  sweetTime: number;
  holdSlow: number;
  holdFall: number;
  /** The same high above the road, where there is a good fall to be had first (m/s). */
  holdDrop: number;
  /** Come down on the road with the button held, it stays there this long before it hops up and reaches out again (s). */
  holdRest: number;
  /** On a wall: the share of its weight the car feels, how hard it drives up or along it, and to what speed; how fast into one the road takes it up. */
  wallGravity: number;
  wallAccel: number;
  wallSpeed: number;
  wallTake: number;
  /** How hard its wheels can turn it there toward where the thumb points (m/s²): what speed it has goes up the wall with it. */
  wallTurn: number;
  /** A press on a wall with no edge in reach is one pull of the arms: this much quicker up (m/s) for a moment. */
  wallHeave: number;
  /**
   * The haul (haul.ts): the arm is this long for it (m), and longer to a marked place: whoever stands right under a
   * crane has somebody up there over them, and nothing to swing up from. A roof less than so far above the car is none,
   * and a wall it takes hold of short of the top is so high at least (m).
   */
  haulReach: number;
  goalReach: number;
  haulRise: number;
  haulTall: number;
  /**
   * The house the thumb is at is no further off than this from the road, in the air, and with the thumb let go in
   * front of it (m). A car faster than this passes houses (m/s): it means the one it is flying at, or none.
   */
  haulRoad: number;
  haulAir: number;
  haulNear: number;
  haulPast: number;
  /** The slowest it sets off, how hard it pulls, up to what speed, and how it slows before the edge (m/s, m/s², m/s, m/s²). */
  haulFrom: number;
  haulAccel: number;
  haulSpeed: number;
  haulBrake: number;
  /** Over the edge it goes up this fast (m/s): a hop, and down on its wheels. */
  haulOver: number;
  /** With HAND held one pull follows the other after this long on the wall (s). */
  haulNext: number;
  /** HAND held, a car on a roof slower than this has arrived (m/s): it stays until it drives off. */
  holdRoof: number;
  /** And how fast it drives there at first, with the thumb still pushing as it did for the way up (m/s). */
  roofPace: number;
  /** Letting go of a line that does not throw the car up yet: the arm pulls it up this much (m/s). */
  hop: number;

  // --- Release (§3.4) -------------------------------------------------------------------------
  /** Largest release boost (m/s) along the velocity, at the window's centre. */
  releaseBoost: number;
  /**
   * The boost is a push spread over this long (s), not a step in speed: added all at once it was a
   * jolt of 5 m/s in one step (the owner's playtest: "the speed changes suddenly").
   */
  boostTime: number;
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
  /** The stick's zip (§3.5): one pull of the arm, this long (s). */
  zipTime: number;
  /** What it adds to the speed the way the thumb points, and up to what speed (m/s). */
  zipAdd: number;
  zipTop: number;
  /** The climb it leaves the car with (m/s): a fall is taken out. */
  zipLift: number;
  /** The most it changes the car's velocity by (m/s). */
  zipMost: number;
  /** How far beside the line it can go (°). */
  zipAim: number;
  /** Two hands: a zip to an anchor this close below a roof edge lands perched on it (m). */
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

  // --- The stick and the action button (§2.4) ---------------------------------------------------
  /** A tap of the action button on the ground jumps this fast (m/s up). */
  stickJump: number;
  /** The climb the button held from the road gives as the arm goes out (m/s). */
  stickLeap: number;
  /**
   * The stick this far off the travel (deg) gives the next line to that side's hand; nearer it,
   * the hands take turns, as a swing down a street does.
   */
  stickSide: number;
  /**
   * The stick this far off the travel (deg) asks for a turn: the arm on the wrong side lets go, and the other reaches
   * out at once. On a line it takes more of a slow car, and of a thumb that only means the street (`StickSwing.turns`).
   */
  stickTurn: number;
  /** So much better a hold for that turn (the aim's measure) and it changes its grip. */
  stickGrip: number;

  // --- Driving: the car on the ground with the stick (§3.10) -----------------------------------
  /** Top speed with the stick pushed all the way (m/s), how fast it is reached and lost (m/s²). */
  driveSpeed: number;
  driveAccel: number;
  driveBrake: number;
  /** The fastest the car turns toward the stick (deg/s): standing, and from this speed (m/s) up. */
  driveTurnSlow: number;
  driveTurn: number;
  driveTurnSpeed: number;
  /** It brakes by itself for a corner: down to this share of its speed for a square one, this hard (m/s²). */
  driveCorner: number;
  driveCornerBrake: number;
  /** Sideways slip dies away at this rate (1/s): the tyres' grip; on water it is `driveWaterGrip`. */
  driveGrip: number;
  driveWaterGrip: number;
  /**
   * A drift: SLAP pressed with the stick this far off the car's nose (deg) at `driftMinSpeed` (m/s) or faster
   * starts one. The car turns `driftTurn` times as fast and grips only `driftGrip` (1/s), so it slides
   * round the turn nose first. It ends with SLAP, or once the nose is within `driftExit` (deg) of the stick.
   */
  driftAngle: number;
  driftMinSpeed: number;
  driftTurn: number;
  driftGrip: number;
  driftExit: number;
  /** Drifting this long (s) charges the mini-turbo to blue, orange, purple. */
  driftLevels: readonly [number, number, number];
  /** The mini-turbo each charge gives at the drift's end (s of boost). */
  miniTurbo: readonly [number, number, number];
  /** A boost drives the car up to this speed (m/s), this hard (m/s²). */
  boostSpeed: number;
  boostAccel: number;

  // --- Tricks and moving things (VISION §5, §6) -------------------------------------------------
  /** Turns per second while the button is held, and how many times faster the last turn finishes once let go. */
  trickSpeed: number;
  trickFinish: number;
  /** Landing with the car turned at most this far off its wheels (deg) is a landing; past it, a wipe-out. */
  trickTolerance: number;
  /** Landing one, two, three or more whole turns gives this much boost (s). */
  trickBoost: readonly [number, number, number];
  /** Flow for a whole turn. */
  flowTrick: number;
  /** How long a wipe-out takes (s). */
  bailTime: number;
  /** Bumping into something that moves throws the hero back at this share of the speed into it. */
  bumpRestitution: number;
  /** Pulled along by a vehicle: the length the arm settles at, shortest and longest (m). */
  towMin: number;
  towMax: number;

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
  /**
   * Anchors closer than the hero travels in this long (s) are not offered: a short line at speed
   * whips the hero round in a fraction of a second (a 7 m line at 29 m/s pulls 12 g) and stalls
   * them at the top. Never closer than 6 m whatever the speed.
   */
  aimMinTime: number;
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
  /**
   * With the stick a swing takes half as long again as with two hands, and is paid once: in the air the meter
   * drains at this share of that, and a level lasts until so far below it (points), which is about one swing.
   */
  flowStickDecay: number;
  flowStickHold: number;
  /** Standing still this long empties the meter (s); 0 = never (Relaxed). */
  flowStillReset: number;
  /** Each flow level raises the soft cap and the release boost by this fraction. */
  flowLevelBonus: number;
  nearMissDistance: number;
  nearMissSpeed: number;
}

/** Standard: DESIGN's middle column. */
const STANDARD: Tuning = {
  gravity: 20,
  terminalSpeed: 55,
  bodyRadius: 0.45,
  standHeight: 1.0,

  lineSpeed: 400,
  softCatchTime: 0.15,
  maxStretch: 0.08,
  catchStiffness: 150,
  catchDamping: 18,
  catchMinSpeed: 2,
  reelSpeed: 20,
  reelAccel: 60,
  stretchTakeUp: 6,
  minLength: 5,

  clearance: 2.5,
  pump: 6,
  swingSoftCap: 45,
  capBand: 12,
  liftOffJump: 6,
  liftOffReel: 0.8,
  attachCarry: 1,
  carryWhenRising: 0.3,
  carryRiseSpeed: 8,
  carryTime: 0.15,
  carryOnset: 0.06,
  pivotShift: 1,
  pivotLift: 1,
  turnDelay: 0.6,
  turnRamp: 0.3,
  turnRadius: 10,
  turnAccel: 70,
  turnSettle: 1,
  turnGuide: 1,
  streetSteer: 40,
  streetSnap: 45,
  streetCentre: 0.5,

  pullMax: 62,
  pullHard: 120,
  reelCap: 28,
  tug: 20,
  tugSlow: 26,
  tugTime: 0.5,
  tugRest: 1,
  pumpSlow: 7,
  pumpFast: 2.5,
  swingCap: 38,
  flySpeed: 70,
  swingOver: 0.7,
  lean: 13,
  leanGain: 2.5,
  leanEase: 0.12,
  stickSnap: 28,
  airPush: 7,
  airSpeed: 10,
  swingLow: 7,
  liftBy: 8,
  liftTo: 11,
  liftOff: 20,
  liftShare: 0.35,
  liftSwing: 0.5,
  aimSweep: 0.9,
  aimThrough: 1.2,
  holdEnd: 40,
  holdSweet: 13,
  sweetTime: 0.32,
  holdSlow: 8,
  holdFall: 3,
  holdDrop: 13,
  holdRest: 0.25,
  wallGravity: 0.5,
  wallAccel: 20,
  wallSpeed: 13,
  wallTake: 11,
  wallTurn: 32,
  wallHeave: 5,
  haulReach: 48,
  goalReach: 60,
  haulRise: 3,
  haulTall: 14,
  haulRoad: 22,
  haulAir: 28,
  haulNear: 14,
  haulPast: 10,
  haulFrom: 5,
  haulAccel: 75,
  haulSpeed: 27,
  haulBrake: 45,
  haulOver: 5.5,
  haulNext: 0.12,
  holdRoof: 14,
  roofPace: 9,
  hop: 4,

  releaseBoost: 6,
  boostTime: 0.15,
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
  zipTime: 0.3,
  zipAdd: 8,
  zipTop: 30,
  zipLift: 7,
  zipMost: 20,
  zipAim: 55,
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

  stickJump: 8,
  stickLeap: 9,
  stickSide: 15,
  stickTurn: 36,
  stickGrip: 0.9,

  driveSpeed: 21,
  driveAccel: 22,
  driveBrake: 20,
  driveTurnSlow: 260,
  driveTurn: 150,
  driveTurnSpeed: 16,
  driveCorner: 0.62,
  driveCornerBrake: 34,
  driveGrip: 30,
  driveWaterGrip: 3,
  driftAngle: 30,
  driftMinSpeed: 11,
  driftTurn: 1.25,
  driftGrip: 1.5,
  driftExit: 15,
  driftLevels: [0.55, 1.2, 2],
  miniTurbo: [0.5, 0.9, 1.4],
  boostSpeed: 29,
  boostAccel: 40,

  trickSpeed: 1.55,
  trickFinish: 1.6,
  trickTolerance: 75,
  trickBoost: [0.4, 0.8, 1.3],
  flowTrick: 9,
  bailTime: 1.1,
  bumpRestitution: 0.45,
  towMin: 4.5,
  towMax: 9,

  aimCone: 38,
  aimRange: 70,
  aimSideFast: 40,
  aimSideSlow: 62,
  aimElevationFast: 40,
  aimElevationSlow: 65,
  aimDistMin: 18,
  aimDistMax: 45,
  aimDistSpeed: 45,
  aimMinTime: 0.45,
  aimMinHeight: 2,
  aimHysteresis: 0.12,
  aimCornerBonus: 0.15,
  aimWrongSide: 0.1,

  flowSwing: 8,
  flowPerfect: 15,
  flowNearMiss: 10,
  flowSling: 12,
  flowZip: 5,
  flowDecayAir: 3,
  flowDecayGround: 12,
  flowDecayPerPoint: 0.1,
  flowStickDecay: 0.65,
  flowStickHold: 12,
  flowStillReset: 1,
  flowLevelBonus: 0.1,
  nearMissDistance: 1.5,
  nearMissSpeed: 25,
};

/** Relaxed: first-time and younger players (DESIGN §7). */
const RELAXED: Tuning = {
  ...STANDARD,
  turnDelay: 0.6,
  turnRamp: 0.3,
  streetSteer: 60,
  carryWhenRising: 0.6,
  flowDecayPerPoint: 0.06,
  gravity: 18,
  terminalSpeed: 50,
  pump: 9,
  swingSoftCap: 38,
  releaseBoost: 5,
  windowMin: 15,
  windowMax: 65,
  perfectMin: 30,
  perfectMax: 50,
  boostFloor: 0.35,
  pumpFast: 9,
  flySpeed: 50,
  holdSweet: 18,
  sweetTime: 0.42,
  clearance: 4,
  aimCone: 50,
  airSteer: 5,
  headOnWall: 'runUp',
  aimHysteresis: 0.15,
  aimCornerBonus: 0.3,
  trickTolerance: 115,
  flowDecayGround: 5,
  flowStillReset: 0,
};

/** Pro: players chasing times (DESIGN §7). */
const PRO: Tuning = {
  ...STANDARD,
  carryWhenRising: 0,
  gravity: 22,
  terminalSpeed: 60,
  pump: 4,
  swingSoftCap: 55,
  releaseBoost: 9,
  windowMin: 32,
  windowMax: 48,
  perfectMin: 38,
  perfectMax: 42,
  pumpFast: 3,
  swingCap: 52,
  flySpeed: 80,
  holdSweet: 8,
  sweetTime: 0.18,
  zipMost: 25,
  clearance: 1,
  aimCone: 30,
  airSteer: 2,
  aimHysteresis: 0.06,
  aimCornerBonus: 0.1,
  trickTolerance: 50,
  streetSteer: 25,
  streetSnap: 30,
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

/** Quadratic drag coefficient k (1/m) for `a = −k|v|v`, from the speed a free fall ends at: the stick's, or two hands'. */
export function dragCoefficient(t: Tuning, stick = false): number {
  const most = stick ? t.flySpeed : t.terminalSpeed;
  return t.gravity / (most * most);
}
