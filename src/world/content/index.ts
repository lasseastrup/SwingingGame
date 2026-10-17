/**
 * Game content (workstream H, DESIGN §11): sparks, ring runs, the Lap, the Summit, the flow trials'
 * starts and the spawn and tutorial spots, generated per planet. See src/modes/README.md.
 */
export { generateContent, type ContentSource, type ContentResult } from './generate';
export { RING_RUNS, LAP_ID, SUMMIT_ID, FLOW_LEVEL_ID, FLOW_PERFECT_ID, LAP_SECTIONS, SUMMIT_RADIUS, hoopClear, lineClear, basis, type RingRunSpec } from './courses';
export { placeSparks, roofAt, SPARK_RADIUS, SPARK_TARGETS, type SparkSource } from './sparks';
export { findFreeSpawn, findTutorialSpots } from './spots';
export type { CityContent, Course, FlowCourse, FlowGoal, Gate, LapCourse, Placement, Ring, RingCourse, Spark, SparkKind, SummitCourse } from './types';
