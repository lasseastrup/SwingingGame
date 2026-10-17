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

- **Upstream:** Spline-road-mesh `src/` at `49f60e7`.
- **Patches:** *(none yet)*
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
  - an export list at the end (the page exported nothing).
- **Licence note:** BuildingInterior's Unity packages are marked Triband-internal. The prototype has no notice
  of its own. Three.js (MIT, including its port of earcut, ISC) and polygon-clipping (MIT) are npm
  dependencies.
