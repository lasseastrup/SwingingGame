# Vendored code

The three generators the game is built on are copied into `src/vendor/` rather than installed, so
they can be patched for the game and built with it (DESIGN §15.2). This file records where each
copy came from and every change made to it, so a newer upstream version can be copied in and
patched again.

Rules:

- Keep the upstream file layout and code style.
- Mark every change in the code with `// SWING:` and a one-line reason.
- List every change here, with the reason.
- Record the upstream commit a copy was taken from.

## `src/vendor/tinyplanet`

- **Upstream:** Tinyplanet `src/core`, `src/planet` and `src/render` at
  `ca47de3544ff9d4acb929c3e19e719310b8c8749` ("Let the camera tumble freely over the poles"),
  copied with `git archive` into the same layout. `src/app`, `src/ui` and `src/export` are not used.
- **Licence:** Tiny Planet is the owner's own repository and has no licence file. The GLSL simplex
  noise in `render/shaders/noise.ts` is from webgl-noise (MIT); its notice is kept in that file.
- **Patches** (each marked `// SWING:` in the code):
  - **City flatten mask** (DESIGN §9.2). New `planet/flatten.ts`: `FlattenMask` (the city's centre
    and chart axes, the stereographic unit, the outline's radius and ramp length per direction, the
    height), `outlineDistance` (chart metres beyond the outline) and the smoothstep weight.
    `ShapeParams.flatten` (optional, plain data so it can be posted to the worker). `generator.ts`
    applies it right after the terraces, before the climate pass, so normals, coast moisture, AO and
    the land fraction all follow the flattened terrain; rockiness fades out with it. Without a mask
    the generator is unchanged.
  - **Height query.** New `planet/heightField.ts`: `createHeightField(shape)` returns
    `heightAt(x, y, z)`, the generator's height stack for one direction (same noise instances in
    the same order, craters, terraces, the mask). It equals the mesh's `data.x` at the vertices up
    to float32 rounding (tests/planet/terrain.test.ts); keep it in step with `generateTerrain`.
  - **Props** (`planet/props.ts`). `placeProps(mesh, params, max, options)` takes `PropOptions`:
    `scale` overrides `propScale(size)` (human-sized trees at the game's scale) and `exclusion`
    (the city's mask and a margin) keeps every prop out of the city: the candidate pool is filtered
    (a copy, the cached pool is shared), village sites whose fields would reach the city are
    rejected, and so are house candidates in it. `edgeForest` (`width`, `density`) grows a forest
    round the city: within `width` chart metres beyond the margin a tree grows wherever one could
    with at least `density` chance (fading to the climate's own chance over the outer half), and
    those candidates are planted first, so the budget runs out elsewhere. Without options the
    placement is unchanged.
    `TriangleLocator`, `locatorFor`, `sampleAt` and `Sample` are exported for surface queries by
    direction (the game's ground function).
  - **Worker** (`planet/protocol.ts`, `planet/worker.ts`). A `GenRequest` may carry `props`
    (params, budget, options): the worker places them on the mesh it just generated and returns
    them with their time (`propsMs`), as transferables, together with the terrain's direction
    lookup grid (`TriangleLocator.grid`, adopted on the main thread with `adoptLocator()`), so the
    game's ground function does not build it a second time. `GeneratorClient` is unchanged.
  - **The game's own light** (`render/shaders/common.ts`, `render/PlanetView.ts`, `render/materials/`).
    Upstream lights a planet seen from space; the game lights a street, a planet and the Moon with one
    set of rules, which live in `src/render/shaders/light.ts` (the sun or the Moon through the shadow
    maps, the sky by the normal, the lamps' glow, the weather). `common.ts` includes that chunk and
    keeps only the planet's climate uniforms and the normal helpers; `SharedUniforms` is its uniforms
    plus the climate. The terrain and prop materials take their light from `lightAt()`, get wet and
    snowed on by `weatherOn()`, and write the share of the light that is fill into alpha, for the
    ambient occlusion (see `src/render/litMaterial.ts`). They no longer tone map: everything is drawn
    into the game's own linear target.
  - **No pixel that is not a number** (`render/materials/`). One of them is a black square over the whole
    screen once the glow has blown it up, so every colour goes through the game's `sane()` last. Mended
    where they came from: powers of what can be a hair below nothing, and questions to the pixel next door
    where that one may have gone another way, so that the answer can be anything. The village fields' outlines
    asked for `fwidth` in a loop, behind a `continue`, on dry land only (`villageGround` is handed `dirX` and
    `dirY` now); the caustics asked under water only; the sea looked its waves up after `discard`ing what is
    land (at the waterline it does so last now). The baked shade (`vAO`) is held to what a corner can have:
    under multisampling a pixel on a triangle's edge is asked for a value beyond it, and read 46 where there
    is no more than 1. And the bumps lean on nothing where a triangle is seen from the very side and has no
    size for the card (`perturbNormal` in `common.ts`): it made a direction of a vector of noughts, at the
    planet's rim, once in a while as it turned.
  - **The shore** (`terrain.ts`): how rough the ground is glides from the beach into the water (`rough`). It
    fell to a third at the waterline, and whoever asks how steep the bumps are got a cliff there: a dashed
    black line along every shore, crawling as the planet turned.
  - **Gone, with everything that only served them:** `render/PostFX.ts` (the post chain is
    `src/render/post/`), `render/SpaceBackground.ts`, `render/materials/aurora.ts`, `clouds.ts` and
    `rings.ts` (the sky is `src/render/sky/`), the moon variant of the terrain material, the puff variant
    of the prop material, and in `PlanetView` the sun, the moons, the rings, the clouds, the storms, the
    aurora and the shadow maps' bookkeeping. The generator's side of them (`planet/rings.ts`,
    `placePuffs()`, the parameters, `cloudPuffGeometry()`) is upstream's and unchanged: nothing calls it,
    and the build drops it.
  - **The sea** (`render/materials/ocean.ts`) is rewritten: slopes from a tiling noise volume (`uFlow`)
    instead of a dozen simplex calls a pixel, the real sky in its reflections, glitter that widens with
    distance, foam that breaks up on the shore, a wake (`uWake`, `WAKE_POINTS`), rain, and
    `uDepthMetres` (metres in a unit of terrain height). Lava, sea ice, the flat-shaded and the glowing
    seas of other planets are gone. `PlanetView.oceanUniforms` hands its uniforms to the game.
  - **Shadow maps** (`render/SunShadow.ts`). A map is aimed and drawn by its owner
    (`src/render/shadows.ts`, which decides what is redrawn when): `aim()` looks at a ball,
    `aimFocused()` down a texel-snapped column round the hero, `clear()` empties the map and `draw()`
    adds the casters of one layer. `tiles` puts several squares side by side in one texture (the two round
    the hero), `CASCADE_LAYER` holds the hero's surroundings, `SHARP_LAYER` and `WIDE_LAYER` what goes into
    one of the two squares alone, `depthRange` turns a world bias into a depth bias, the depth is 16 bits
    (steps of two centimetres; half the memory and bandwidth), and `casterMaterial` is exposed so that the
    game compiles its programs ahead.
  - **Ground-level rendering.** The terrain material gets a polygon offset, so ground-level geometry
    5 cm above the flattened terrain never z-fights with it. `uFineDetail` (`PlanetView.fineDetail`)
    adds metre-scale ground detail at street level.
  - `PlanetView.update()` no longer forces a matrix update of the whole subtree, so a static scene
    graph under the planet (the game's city, matrixAutoUpdate off) is not recomputed every frame.
    `setQuality()` leaves a material whose defines do not change as it is, so nothing recompiles.
  - **No garbage in the ground lookup** (`planet/props.ts`). `TriangleLocator.locate` picks the
    direction's components without building an array per call (the game's ground lookup runs it
    every simulation step outside the city); the same arithmetic on the same numbers.
  - **Fewer triangles** (`render/PlanetView.ts`). The ocean gets its own index with only the
    triangles that reach down to the sea (it redrew the whole terrain mesh and discarded most of it;
    on the game's planet that is mostly land and city). `setPropsVisible()` hides the props for a
    draw (the game skips them while the countryside is below the horizon), and
    `setTerrainInCascade()` and `setPropsInCascade()` keep the terrain and the props out of the
    hero's shadow maps when they are too far away to matter.
  - **Props by distance** (`render/propGeometry.ts`, `render/PlanetView.ts`). `propGeometryFar(kind,
    variant)`: a far level of detail from the same builder (each conifer tier a five-sided cone, a
    crown one low blob, a three-sided trunk; same parts, ambient occlusion and sway), null for
    rocks, houses and the tower. `PlanetView.propMeshByKey`, `propDiscByKey` and `propMaterial`
    give the game's culling (world/planet/propLod.ts) the prop meshes. The caps of
    `Builder.frustum` face out: upstream's face in, which from space nobody sees, but from the
    street the sky showed between the segments of a palm.

## `src/vendor/roads`

- **Upstream:** Spline-road-mesh `src/` at `49f60e7` (49f60e731693cf0d48f982f2b2f9a83d584c055b,
  2026-10-16, "Draw a dragged road's junctions as a T or a cross, not a ring").
- **Copied:** `core/` (`xz`, `uid`, `events`, `dirty`), `model/`, `graph/`, `mesh/`, `lanenet/`,
  `walknet/`, `conflict/`, `traffic/`, `pedestrians/`, `props/TrafficControl.ts`,
  `render/textures.ts`, and `demo/scene.ts` (only because the upstream tests below build their
  fixtures from it; nothing in the game imports it). Same layout as upstream, under
  `src/vendor/roads/`.
- **Not copied:** `editor/`, `main.ts`, `core/seek.ts`, `demo/city.ts` and `gym-city.json`,
  `render/environment.ts`, `render/materials.ts`, `render/DebugViews.ts`,
  `props/CrossingSignals.ts`, `props/Obstacles.ts`: the app, its DOM-bound renderer and props the
  game does not use.
- **Upstream tests:** `tests/roads/vendor/` holds `packaging`, `geometry`, `mesh`, `seams`,
  `loops`, `grade` and `determinism` with their helpers (`helpers.ts`, `audit.ts`, `source.ts`),
  copied unchanged except for import paths (`../src/` → `../../../src/vendor/roads/`) and
  `source.ts`'s `SRC`, which points at the vendored copy (marked `// SWING:`). All pass on
  three 0.186 with no patch to the vendored code: `RoadSpline`'s reliance on `CurvePath`'s
  arc-length behaviour holds.
- **Patches** (each marked `// SWING:` in the code):
  - `mesh/sweep.ts`: `MAX_STATION_RUN` 50 → 5 m. The game cuts the paving into a 2.5 m grid
    before bending it onto the 700 m sphere (a 50 m chord would sag 45 cm below it); quads one or
    two cells long grid cleanly, and the fan the sweep lays over a road's end station stays one
    short step long. Paint follows the same stations.
  - `model/Profile.ts`: `WALK_SLOPE` 0.015 → 0 (level footways). The kerb top and the footway
    then lie in one plane and the sweep paves them as one strip, which removes one thin strip per
    side of every road from what has to be subdivided (about 55k triangles over the city).
  - `mesh/sweep.ts`: `MAX_STATION_RUN` is a `let`, with `setMaxStationRun(m)` (returns the old
    value): the game's far build of its roads (world/roads/far.ts) runs longer stations.
  - `graph/corners.ts`: new `KERB_SEGMENTS` = 6, used by `cornerSegments` as the ceiling for kerb
    arcs instead of `CORNER_SEGMENTS` (12). Low-poly kerb corners, about 1.3 m a segment at the
    city's 5 m radius; it halves every junction's corner triangles. Lane turn paths still use
    `CORNER_SEGMENTS`, so the traffic layer's geometry is unchanged.
- **Test patches:** `tests/roads/vendor/determinism.test.ts` re-pins the golden *crowd*
  checksum (417601004 → 1278009754) because level footways move every walker's height; the
  traffic checksum is unchanged. `source.ts` points `SRC` at the vendored copy. Every copied test
  file raises its timeout to 60 s (`vi.setConfig`): the long simulations take 1–4 s unloaded and
  timed out at the default 5 s beside the other workstreams' suites on a shared machine.
- **Visibility:** the upstream repository is private. See PLAN §7 before pushing this directory.

## `src/vendor/storey`

- **Upstream:** BuildingInterior `prototype/index.html` at `b4210b9` (the page and its fixtures were last
  changed together in `197a74c`). Only the generation part of the page is used.
- **How it is made:** `src/vendor/storey/extract.mjs` copies the page's generation sections verbatim, found by
  content markers, into `storey.js`, and the massing's facade shader (`MASS_FRAG_DECL`) into `shader.js`, then
  applies the patches below. Both outputs are generated: change a patch in the script, never the output.
  `storey.d.ts` and `shader.d.ts` are hand-written types for them.
- **Taking a newer upstream:** run `node src/vendor/storey/extract.mjs <BuildingInterior>/prototype/index.html`;
  a section marker or patch that no longer matches stops it by name. Then copy BuildingInterior's
  `unity/Fixtures/{demo,variants,derived,census0,census1,census2,city}.json` into `tests/buildings/fixtures/`
  (gzipped) and run `tests/buildings/golden.test.ts`.
- **What is kept:** constants and styles, the data model's queries (storey heights, setback tiers and
  outlines, party walls, styles per storey, cores), the geometry builder, facades, details, slabs, terraces,
  overhangs, flat and pitched roofs with their straight skeleton, the three LODs (`lod0Steps`, `lod1Steps`,
  `buildLOD2`), the outline checks and edits used to make setbacks (`outlineIssue`, `pushEdge`, `insetPoly`),
  bounds, and the stress-test city (`cityBuildings`, for its golden test).
- **What is left out:** the page's state, undo and storage, the editor and its tools, the UI, play mode, the
  occlusion (cutaway, sinking, isolate), the materials and the LOD system. The game has its own
  (`src/world/buildings/`).
- **Golden tests:** `tests/buildings/golden.test.ts` runs BuildingInterior's own fixtures through the lifted
  code in Node: the derived values of the demo street and the 78 variant buildings, a face census of every
  building at every LOD (port of `prototype/tools/export-fixtures.mjs`; same tolerances as BuildingInterior's
  `GeneratorTests`, and the exact triangle and vertex counts), and the 3,000-building stress-test city.
- **Patches** (each marked `// SWING:` in the output):
  - the page's globals are read through an exported `host` object: `state.palette` (palette ids),
    `nearRecs`/`bById`/`recOf` (neighbours for party walls and landings; the game's buildings are detached
    and pass none), `state.seq` and `state.buildings` (the stress-test city);
  - polygon-clipping is imported as a module; the page loaded it as a UMD global
    (`globalThis.polygonClipping`, five places);
  - polygon-clipping is wrapped (module header, `clipStats` counts what happened):
    - 0.15.7 throws on some exact contacts ("Unable to complete output ring", "Unable to find segment"),
      mostly where a gable's ridge end lies on the roof outline its face is clipped to (8 of 728 roof clips
      on the stand-in city). The page then kept the face unclipped and left the gable end open. A failed
      operation is retried with the other polygons nudged by 0.1–10 µm.
    - The common cases are answered directly, as polygon-clipping would answer them: two convex rings
      (Sutherland–Hodgman), one ring strictly inside another (a setback over the storey below), a ring inside
      a convex one. Closed rings, outer counter-clockwise, holes clockwise, collinear points dropped. Two
      thirds of the generator's polygon operations on the stand-in city take this path; the golden tests
      pass unchanged, triangle counts included. Upstream has the same throwing bug;
  - `escapesAt(b, k)`: the fire escapes `detailsAt(b, k)` returns, in its order and form, without resolving
    the style's rule details (AC units and vents lay out every edge's openings and hash each one). LOD2 uses it
    for its escape platforms (one place in `buildLOD2`);
  - LOD0 uses the lean geometry builder (`new GB(tag, true)`): no per-vertex cutaway data;
  - `host.flatShell` (off by default, so the golden tests see Storey's own LOD1): the Unity port's lean LOD1
    (`Runtime/Generate/Lod1.cs`): a storey's wall is cut for its doors only, and each plain window is a pane
    3 cm proud of the flat wall instead of a hole with reveals (two places in `lod1Steps`);
  - LOD2's parameter rows go into a `ParamTable` object its owner uploads, instead of the page's global
    `paramArr`/`paramTex` (`slotWrite`, `freeSlots`);
  - `resetCaches()` empties the page's memo caches (`CC`, `partyMemo`, `terraceRoofMemo`, which the page
    never cleared);
  - `detailPlace` (the editor's detail tool) is left out;
  - an export list at the end (the page exported nothing);
  - **night lights** (the game's lit windows, `src/world/buildings/windows.ts`), so every LOD names a window the
    same way:
    - `host.windowSeed(b, idx, i, k0)` and `host.windowTag(b, idx, k, i, j)` (default: 0, no lights);
    - `buildLOD2` writes each vertex's window seed (`win`, a `Uint16Array`): its facade run's (edge `i`, first
      storey `r.k0`), 0 on parapets, caps, roofs and terraces (five places);
    - the geometry builder keeps a window light tag per vertex (`GB.wl`, written from `GB.WL`), `facadeOps`
      gives each window op its bay (`j`), and `lod1Steps` and `buildFacade` (LOD0, shell buildings) set the tag
      round each window pane (two places);
  - the massing's facade shader (`shader.js`, patched by `shaderPatches` in the same script) records the window
    under the fragment for the night lights: `facadeWin` (its coverage across and up, and the windows' share of
    the run's width and of a storey's height) and `facadeCell` (its bay, its storey in the run, and the pixels a
    bay and a storey cover); a floor band zeroes it, since the shells' band covers the pane there too. The
    shader's colour is unchanged.
- **Licence note:** BuildingInterior's Unity packages are marked Triband-internal. The prototype has no notice
  of its own. Three.js (MIT, including its port of earcut, ISC) and polygon-clipping (MIT) are npm
  dependencies.
