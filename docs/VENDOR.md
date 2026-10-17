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

- **Upstream:** Tinyplanet `src/` (core, planet, render) at `ca47de3`.
- **Patches:** *(none yet)*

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

- **Upstream:** BuildingInterior `prototype/index.html` at `b4210b9`. Only the generation part of
  the page is used, lifted into modules.
- **Patches:** *(none yet)*
- **Licence note:** BuildingInterior's Unity packages are marked Triband-internal. The prototype
  has no notice of its own.
