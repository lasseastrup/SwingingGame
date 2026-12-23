/**
 * Bots for the challenge courses (tools/modes, tests/modes): the planner and its goals, a thumb that
 * only does what the game says, and a runner that plays a course with any bot and times it with the
 * real challenge mode.
 */
export { PlannerBot, type Move, type MoveKind, type PlannerOptions } from './planner';
export { ThumbBot, type ThumbOptions } from './thumb';
export { FlowGoal, LapGoal, RingGoal, SummitGoal, goalFor, type PlanGoal, type Reward } from './goals';
export { CoursePath, newProjection, type PathProjection } from './path';
export { Scratch, copySimulation } from './clone';
export { runCourse, type CourseRun, type CourseRunOptions } from './run';
export { buildHeadlessCity, type HeadlessCity } from './world';
