/**
 * Workstream E: the car (CAR WITH ARMS?), its arms and the effects (DESIGN §10, §14). This is the
 * public entry point; the app shell should import from here.
 *
 * The hero is a chunky cartoon car with a face (its headlights are its eyes, its grille its mouth)
 * and rubber-hose arms in white gloves coming out of its side windows. It drives like a kart; when a
 * line fires, the arm on that side shoots out after the line's tip and grabs the anchor with its
 * fist, and the car swings from it: the simulation's line is the arm.
 *
 * ## Creating the views
 *
 * ```ts
 * import { createCarView, createEffectsView } from './character';
 *
 * const car = createCarView();                       // CharacterView: the car and its arms
 * const fx = createEffectsView({ hero: car });       // EffectsView: markers, sparks, flames, trail…
 * gameGroup.add(car.root, fx.root);                  // planet-local metres (DESIGN §15.3)
 * fx.applySettings(settings);                        // again whenever settings change
 * ```
 *
 * Both roots go in the **game group**, whose units are planet-local metres: the views copy
 * simulation positions straight into their objects. The group may be scaled (into the planet
 * renderer's radii) and moved; everything still works, because camera-facing and minimum-size
 * geometry is worked out in each mesh's own frame.
 *
 * ## Every frame
 *
 * ```ts
 * for (const e of eventsSinceLastFrame) { car.onEvent(e); fx.onEvent(e); }
 * car.update(prev, next, alpha, dt);                 // first: the effects read the car's pose
 * fx.update(prev, next, alpha, dt, camera);          // after the camera rig has placed the camera
 * renderer.render(scene, camera);
 * ```
 *
 * - `prev` and `next` are the two most recent 120 Hz simulation snapshots and `alpha` in [0, 1)
 *   how far the frame lies between them; `dt` is the render frame's duration (s).
 * - The views read only `PlayerSnapshot` and `GameEvent` (contracts/game.ts). The car uses the
 *   driving state (throttle, steer, drift, driftLevel, boost), the lines (an arm per hand) and the
 *   aim targets (where the eyes look); events: lineFired, lineAttached, lineFizzled (a punch at
 *   nothing), landed (squash and bounce), stumble (crumple, dizzy), driftStart (a hop), boost,
 *   leap, wallrunStart, slingshotLaunched, respawned. The effects add driftLevel, the line events,
 *   waterEnter and footstep (the biped's only).
 * - `car.setNightGlow(0 … 1)` lights the eyes as headlights at night (DESIGN §9.7); the app drives
 *   it from the daylight at the hero.
 * - A position jump the velocity cannot explain (a respawn) snaps the pose, the arms and the
 *   effects instead of springing across the world.
 *
 * ## What the app must know
 *
 * - **Where the car sits.** `PlayerSnapshot.position` is the centre of mass. On a surface the views
 *   put the tyres on the contact plane `DEFAULT_CAR_STAND_HEIGHT` (1.0 m) below it, along
 *   `contactNormal`; on a wall-run, `DEFAULT_BODY_RADIUS` (0.45 m, the collision sphere) from the
 *   wall. Pass `createCarView({ standHeight, bodyRadius })` if the simulation's differ (the effects
 *   read them from the car).
 * - **Materials.** The car's shell, wheels, eyes, face and arms come from `createLitMaterial`
 *   (vertex or instance colours); the arms' material adds a vertex-shader chunk that keeps them a
 *   few pixels thick however far they stretch. Markers and effects are unlit `ShaderMaterial`s
 *   that output linear colour through `colorspace_fragment` and are not tone mapped.
 * - **Cost.** Five draw calls for the car (shell, wheels, lights, face, arms) plus four for the
 *   effects, each effect skipped when empty; the shell and the wheels cast shadows (two more per
 *   shadow pass). About 20k triangles (the shell 10k). Car + effects updates take well under
 *   0.1 ms of CPU per frame in Node (tests/character/car.test.ts; the `perf` hook of `?scene=car`
 *   in the browser), and make no three.js math objects. The meshes are never frustum culled
 *   (they are always in view).
 *
 * ## Sandboxes and tests
 *
 * `?scene=car&view=model` is a closeup for comparing with shots/car-reference.png; `?scene=car&
 * state=<scenario>` drives the car with the synthetic snapshots of `synthetic.ts` (every movement
 * state, `drifting`, and a `tour` through them) with follow cameras; `?scene=fx` shows each effect
 * (`show=drift` the drift's sparks, smoke and boost flames).
 * tests/character covers the car's pose continuity across mode switches, NaN fuzzing, the arms
 * reaching from the windows to the lines' tips, allocation and the CPU budget.
 *
 * The biped hero the game started with (`createCharacterView`, `?scene=character`) still works and
 * implements the same `HeroPoints`; the app no longer creates it.
 */
export { createCarView, CarView, type CarOptions } from './carView';
export { CarPose, DEFAULT_BODY_RADIUS, DEFAULT_CAR_STAND_HEIGHT, type CarPoseOptions } from './carPose';
export { CAR, CAR_COLORS } from './carModel';
export { ARM_COLORS, CarArms } from './arms';
export { createCarried } from './carried';
export { newHeroActing } from './acting';
export { createCharacterView, HeroView, type CharacterOptions } from './view';
export { DEFAULT_STAND_HEIGHT, PoseSolver, type PoseOptions } from './pose';
export { HERO_COLORS } from './model';
export { FrameState, isTeleport } from './frame';
export { SyntheticSim, SCENARIO_NAMES, SIM_DT, type ScenarioName } from './synthetic';
export { createEffectsView, FxView, type EffectsOptions } from '../fx/view';
export type { HeroPoints } from '../fx/points';
