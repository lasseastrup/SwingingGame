/**
 * The movement simulation's public API (workstream D). See `README.md` in this folder for how the
 * app feeds input, steps the simulation, reads snapshots and events, and drives the camera.
 */
export { Simulation, SIM_HZ, SIM_DT, AIM_EVERY } from './simulation';
export type { SimulationOptions, SimExtras } from './simulation';
export type { BodyTouch } from './player';
export { RoadSteer, ROAD } from './road';
export { CameraRig, CAMERA, newCameraPose } from './camera';
export type { CameraPose } from './camera';
export { TUNING_PROFILES, tuningFor, dragCoefficient } from './tuning';
export type { Tuning, HeadOnWall } from './tuning';
export { AimAssist, AIM_RAYS } from './aim';
export type { AimState } from './aim';
export {
  MasherBot,
  SkilledBot,
  CourseTracker,
  runBot,
  standInCityBounds,
  courseFromChart,
  chartSpawn,
  CITY_LOOP,
  CITY_LOOP_START,
} from './bots';
export type { Bot, BotMetrics, Course, RunOptions, MasherOptions, SkilledOptions } from './bots';
