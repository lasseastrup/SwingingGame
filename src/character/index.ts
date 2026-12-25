/**
 * The hero (CAR WITH ARMS?), its acting, its wardrobe and its effects (VISION §3–8, DESIGN §10, §14).
 * This is the public entry point; the app shell should import from here.
 *
 * A chunky little car with a face (its headlights are its eyes, its grille its mouth) and rubber-hose
 * arms in white gloves that come out of its side windows. It drives like a kart; when a line fires, the
 * arm on that side shoots out after the line's tip and grabs the anchor, and the car swings from it: the
 * simulation's line is the arm.
 *
 * ## Creating the views
 *
 * ```ts
 * import { createCarView, createEffectsView } from './character';
 *
 * const car = createCarView();                       // CharacterView: the car, its arms, what it wears
 * const fx = createEffectsView({ hero: car });       // EffectsView: all that flies, marks, ribbons…
 * gameGroup.add(car.root, fx.root);                  // planet-local metres (DESIGN §15.3)
 * fx.applySettings(settings);                        // again whenever settings change
 * car.applyLoadout(loadout); fx.applyLoadout(loadout);   // again whenever it changes clothes
 * ```
 *
 * Both roots go in the **game group**, whose units are planet-local metres: the views copy simulation
 * positions straight into their objects. The group may be scaled (into the planet renderer's radii)
 * and moved (to the Moon, whose middle is then the origin); everything still works, because
 * camera-facing and minimum-size geometry is worked out in each mesh's own frame.
 *
 * ## Every frame
 *
 * ```ts
 * for (const e of eventsSinceLastFrame) { car.onEvent(e); fx.onEvent(e); }
 * car.act(acting);                                   // before update; the object may be reused
 * car.update(prev, next, alpha, dt);                 // first: the effects read the car's pose
 * fx.update(prev, next, alpha, dt, camera);          // after the camera rig has placed the camera
 * renderer.render(scene, camera);
 * ```
 *
 * `prev` and `next` are the two most recent 120 Hz snapshots and `alpha` in [0, 1) how far the frame
 * lies between them; `dt` is the frame's duration (s). A position jump the velocity cannot explain (a
 * respawn) snaps the pose, the arms and the effects instead of springing across the world.
 *
 * ## Acting (`HeroActing`, contracts/story.ts)
 *
 * What the car does is layered: the simulation's pose (driving, swinging, tricks, being towed, riding on
 * a bus), then what it does by itself (looks, moods from what happens, fidgets when left alone), then
 * what it is told. Every number has an owner:
 *
 * - `gesture` plays over `gestureTime` (s), all of it in `gestureLength` when that is given, for ever
 *   when it is 0. The hands anticipate, overshoot and settle; body, wheels, eyes and mouth join in. A
 *   hand that is holding a line or doing a `HandActing` keeps to that. With an arm gone the other one
 *   does what it can; with both gone `shrug`, `inspect` and `offer` are done by the sockets, the body
 *   and the eyes alone (gestures.ts, `BARE`), and the rest by the body.
 * - `left`/`right` (`HandActing`): at `weight` 1 the palm is **exactly** on `target` in this frame, with
 *   no smoothing; below that it is blended from the hand's own pose. `palm` is the way the palm faces,
 *   or zero for the way it is going. The arm is rubber: it reaches as far as it is asked.
 * - `carry` puts a thing in a hand (that hand then only does this) or on the roof; `leanX/Z` lean a tower.
 *   What it has let go of can be drawn anywhere with `createCarried(item, count)`: an object in metres,
 *   its origin at its middle or its grip, +Y up, in the car's own materials.
 * - `arms` 0…1 pulls both arms in behind shut windows; `leftGone`/`rightGone` leave an empty sleeve. An arm
 *   that comes back bursts out in about a third of a second, too far, and settles; and it rocks the car,
 *   which has eyes for nothing else until it has tried the fingers (or is told what to do with them).
 * - `disguise` puts the cardboard box over it. `mood` is the face; `looking` + `lookAt` aim the eyes.
 *
 * ## The wardrobe (`Loadout`, contracts/cosmetics.ts)
 *
 * Paints, eyes' art and sleeves are uniforms the car's materials share; gloves, hats, wheels, glasses and
 * loads are geometries (hero/wardrobe.ts builds each once, on first use, and keeps it). Changing clothes
 * never makes a material, a program or a draw call. Hats have bones of their own and swing (worn.ts).
 *
 * `closeup(true)` swaps in meshes fine enough for a lens a metre away: the studio does it, and takes it
 * back. In play the same meshes come out by themselves where a pixel covers less than 6 mm of the car
 * (a cutscene, a photograph, a very large screen), on the two upper quality tiers only; they are made
 * ahead of that, three milliseconds a frame. `face.asleep` and `face.beams` are the studio's too: lids shut, and headlamps in haze.
 *
 * ## What the app must know
 *
 * - **Where the car sits.** `PlayerSnapshot.position` is the centre of mass. On a surface the views put
 *   the tyres on the contact plane `DEFAULT_CAR_STAND_HEIGHT` (1.0 m) below it, along `contactNormal`;
 *   on a wall-run, `DEFAULT_BODY_RADIUS` (0.45 m, the collision sphere) from the wall. Pass
 *   `createCarView({ standHeight, bodyRadius })` if the simulation's differ.
 * - **Light.** Everything of the car is one shader: `createLitMaterial`, whose light is only measured
 *   by three and then painted by the hero's own code (hero/shader.ts): base coat, flakes, chrome,
 *   clear coat, an analytic city to reflect. It comes as three materials, for the body, the face and
 *   the rest, each with its own kinds of surface only: as one program it was more than the browser of a
 *   PC could swallow (hero/mesh.ts, `PART`; docs/DESIGN.md §15.7). Effects take the same light at their
 *   own places. Both find the weather there too: `car.setRain` and the spray behind the wheels need no
 *   call from the app. `car.setNightGlow(0 … 1)` lights the headlamps (DESIGN §9.7).
 * - **Cost.** In the picture the car is five draw calls (the body in its three parts, wheels, hands), seven
 *   with the most elaborate hat or glasses on, and one or two more for a load or the box; in every shadow map
 *   it is one a mesh. 36k triangles as it comes, 41k with the cow on; 136k near the lens on the upper
 *   tiers, where the shadow maps still get the 36k. The effects are at most six (particles twice, marks on
 *   the ground, ribbons, markers, speed lines) and none for what is not there. Six programs: the hero's
 *   three, its shadow's, the particles', the marks'; plus three small old ones. Together a few tenths of a millisecond, and nothing is allocated.
 *
 * ## Sandboxes and tests
 *
 * `?scene=car` (`view=model`, `view=sheet`: contact sheets of gestures, moods, tricks, loads and clothes;
 * `state=<scenario>`: driven by the synthetic snapshots of `synthetic.ts`), `?scene=fx` (each effect,
 * `show=burst&kinds=…` for sheets of them), `?scene=studio` (the commercial's set and the garage), and
 * `tools/scripts/hero.mjs` for portraits in the real city. tests/character covers continuity across
 * mode switches and gestures, NaN fuzzing, palms on their targets, loadouts, every burst and event,
 * allocation and the CPU budget.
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
