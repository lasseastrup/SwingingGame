/**
 * The game's content on a planet (DESIGN §11): sparks for Free Swing and the courses the challenges
 * are flown on. Everything is plain data in **planet-local metres** (`contracts/world.ts`), made
 * once per world seed by `generateContent` and read by the modes, their views and the bots.
 */
import type { Vec3 } from '../../contracts/world';

/** Where the hero stands (centre of mass) and which way they face (unit, tangent to the planet). */
export interface Placement {
  position: Vec3;
  heading: Vec3;
}

export type SparkKind = 'street' | 'roof' | 'landmark' | 'park' | 'countryside';

/** A glowing pickup for Free Swing. */
export interface Spark {
  /** Stable for a seed: the index in the generated list (countryside sparks come last). */
  id: number;
  position: Vec3;
  kind: SparkKind;
}

/** A hoop to fly through. It counts only when crossed along `normal`, within `radius` of `center`. */
export interface Ring {
  index: number;
  center: Vec3;
  /** Unit vector: the way through the ring. */
  normal: Vec3;
  radius: number;
  /** Distance along the course's path to the ring (m). */
  along: number;
  /** The course turns a corner between the previous ring (or the start) and this one. */
  turnBefore: boolean;
}

/**
 * A checkpoint of the City Circuit: a line out from the city's centre at `angle` (chart radians,
 * from +x toward +z), from `minRadius` to `maxRadius` chart metres out. It counts when the hero
 * crosses it the way the circuit runs (toward increasing angle) within that stretch, so a short cut
 * across downtown misses it.
 */
export interface Gate {
  index: number;
  angle: number;
  minRadius: number;
  maxRadius: number;
  /** A point on the gate where the course path crosses it, on the ground, for the objective arrow. */
  marker: Vec3;
}

interface CourseBase {
  /** The challenge id this course belongs to. */
  id: string;
  start: Placement;
  /**
   * The line the course is meant to be flown along, as points on the ground no more than 5 m apart:
   * for bots, for the camera's fly-through and for the length.
   */
  path: Vec3[];
  /** Length of `path` (m). */
  length: number;
}

export interface RingCourse extends CourseBase {
  kind: 'rings';
  rings: Ring[];
}

export interface LapCourse extends CourseBase {
  kind: 'lap';
  /** Every gate in order: the start line, the hidden checkpoints, then the start line again (the finish). */
  gates: Gate[];
  /** The start and finish line across the avenue: its two ends, on the ground. */
  line: { a: Vec3; b: Vec3 };
}

export interface SummitCourse extends CourseBase {
  kind: 'summit';
  /** The top of the Needle's spire: reaching within `goalRadius` of it finishes the climb. */
  goal: Vec3;
  goalRadius: number;
}

export type FlowGoal = { kind: 'flowLevel'; level: 3 } | { kind: 'perfectStreak'; count: number };

export interface FlowCourse extends CourseBase {
  kind: 'flow';
  goal: FlowGoal;
}

export type Course = RingCourse | LapCourse | SummitCourse | FlowCourse;

/** Everything `generateContent` makes for one planet. */
export interface CityContent {
  seed: number;
  sparks: Spark[];
  /** Courses by challenge id. */
  courses: Record<string, Course>;
  /** Where Free Swing starts: on a roof downtown, looking along an avenue. */
  freeSpawn: Placement;
  /**
   * For the first-run tutorial (DESIGN §12.5, `ui/tutorialScript.ts`): `start` is on an avenue with
   * anchors on both sides, for the swinging steps; `turnSpot` is ground with no anchor in reach, where
   * holding a side turns the hero instead of firing a line (its last step), or null if none was found.
   */
  tutorial: { start: Placement; turnSpot: Placement | null };
}
