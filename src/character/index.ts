/**
 * Workstream E: the hero, their lines and the effects (DESIGN §10, §14). This is the public entry
 * point; the app shell should import from here.
 *
 * ## Creating the views
 *
 * ```ts
 * import { createCharacterView, createEffectsView } from './character';
 *
 * const hero = createCharacterView();                // CharacterView: the hero and their lines
 * const fx = createEffectsView({ hero });            // EffectsView: markers, speed lines, trail…
 * gameGroup.add(hero.root, fx.root);                 // planet-local metres (DESIGN §15.3)
 * fx.applySettings(settings);                        // again whenever settings change
 * ```
 *
 * Both roots go in the **game group**, whose units are planet-local metres: the views copy
 * simulation positions straight into their objects. The group may be scaled (into the planet
 * renderer's radii) and moved; everything still works, because camera-facing geometry is expanded
 * in each mesh's own frame.
 *
 * ## Every frame
 *
 * ```ts
 * for (const e of eventsSinceLastFrame) { hero.onEvent(e); fx.onEvent(e); }
 * hero.update(prev, next, alpha, dt);                // first: the effects read the hero's pose
 * fx.update(prev, next, alpha, dt, camera);          // after the camera rig has placed the camera
 * renderer.render(scene, camera);
 * ```
 *
 * - `prev` and `next` are the two most recent 120 Hz simulation snapshots and `alpha` in [0, 1)
 *   how far the frame lies between them; `dt` is the render frame's duration (s).
 * - The views read only `PlayerSnapshot` and `GameEvent` (contracts/game.ts). Events they use:
 *   lineFired, lineAttached, lineReleased (flips, the perfect-release ring), lineFizzled (a puff
 *   at the hand), landed (crouch, roll, dust), footstep (gait phase-lock, spray, dust),
 *   wallrunStart, stumble, waterEnter, slingshotLaunched. Others are ignored.
 * - `hero.setNightGlow(0 … 1)` lights the suit's trim (goggle lenses, chest chevron, buckle) at
 *   night (DESIGN §9.7); the app drives it from the daylight at the hero.
 * - A position jump the velocity cannot explain (a respawn) snaps the pose, the scarf and the
 *   effects instead of springing across the world.
 *
 * ## What the app must know
 *
 * - **Standing height.** `PlayerSnapshot.position` is the centre of mass. On a surface, the views
 *   assume it is `DEFAULT_STAND_HEIGHT` (1.0 m) above the contact plane, along `contactNormal`; a
 *   simulation that keeps its collision sphere's centre at 0.45 m passes
 *   `createCharacterView({ standHeight: 0.45 })` (the effects read it from the hero).
 * - **Materials.** The hero's suit and trim come from `createLitMaterial` and are `SkinnedMesh`es
 *   with rigid (single-bone) skinning, so the lit material must keep three's skinning shader
 *   chunks. Lines, markers and effects are unlit `ShaderMaterial`s; they output linear colour
 *   through `colorspace_fragment` and are not tone mapped.
 * - **Cost.** At most 7 draw calls in all (suit, trim, lines; markers, speed lines, trail and
 *   ring, particles), each skipped when empty, plus one per shadow pass (only the suit casts);
 *   about 12k triangles; character + effects updates take about 0.1–0.2 ms of CPU per frame in
 *   Chromium and in Node (tests/character/perf.test.ts, and the `perf` hook of
 *   `?scene=character`). The hero meshes are never frustum culled (they are always in view).
 *
 * ## Sandboxes and tests
 *
 * `?scene=character&state=<scenario>` plays the synthetic snapshots of `synthetic.ts` (every
 * movement state, and a `tour` through all of them) with follow cameras; `?scene=fx` shows each
 * effect. tests/character covers springs, IK, pose continuity across mode switches, contacts,
 * NaN fuzzing and the CPU budget.
 */
export { createCharacterView, HeroView, isTeleport, type CharacterOptions } from './view';
export { DEFAULT_STAND_HEIGHT, PoseSolver, type PoseOptions } from './pose';
export { HERO_COLORS } from './model';
export { FrameState } from './frame';
export { SyntheticSim, SCENARIO_NAMES, SIM_DT, type ScenarioName } from './synthetic';
export { createEffectsView, FxView, type EffectsOptions } from '../fx/view';
