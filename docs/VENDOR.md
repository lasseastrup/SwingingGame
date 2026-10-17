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
- **Patches:** *(none yet)*
- **Visibility:** the upstream repository is private. See PLAN §7 before pushing this directory.

## `src/vendor/storey`

- **Upstream:** BuildingInterior `prototype/index.html` at `b4210b9`. Only the generation part of
  the page is used, lifted into modules.
- **Patches:** *(none yet)*
- **Licence note:** BuildingInterior's Unity packages are marked Triband-internal. The prototype
  has no notice of its own.
