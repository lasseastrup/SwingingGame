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
  - **Belt flatten mask** (DESIGN §9.2). New `planet/flatten.ts`: `FlattenMask` (half-latitude,
    feather, height) and the smoothstep weight. `ShapeParams.flatten` (optional, plain data so it
    can be posted to the worker). `generator.ts` applies it right after the terraces, before the
    climate pass, so normals, coast moisture, AO and the land fraction all follow the flattened
    terrain; rockiness fades out with it. Without a mask the generator is unchanged.
  - **Height query.** New `planet/heightField.ts`: `createHeightField(shape)` returns
    `heightAt(x, y, z)`, the generator's height stack for one direction (same noise instances in
    the same order, craters, terraces, the mask). It equals the mesh's `data.x` at the vertices up
    to float32 rounding (tests/planet/terrain.test.ts); keep it in step with `generateTerrain`.
  - **Props** (`planet/props.ts`). `placeProps(mesh, params, max, options)` takes `PropOptions`:
    `scale` overrides `propScale(size)` (human-sized trees at the game's scale) and
    `exclusionLatitude` keeps every prop out of the band `|latitude| < it`: the candidate pool is
    filtered (a copy, the cached pool is shared), village sites whose fields would reach the band
    are rejected, and so are house candidates in it. Without options the placement is unchanged.
    `TriangleLocator`, `locatorFor`, `sampleAt` and `Sample` are exported for surface queries by
    direction (the game's ground function).
  - **Worker** (`planet/protocol.ts`, `planet/worker.ts`). A `GenRequest` may carry `props`
    (params, budget, options): the worker places them on the mesh it just generated and returns
    them with their time (`propsMs`), as transferables. `GeneratorClient` is unchanged.

## `src/vendor/roads`

- **Upstream:** Spline-road-mesh `src/` at `49f60e7`.
- **Patches:** *(none yet)*
- **Visibility:** the upstream repository is private. See PLAN §7 before pushing this directory.

## `src/vendor/storey`

- **Upstream:** BuildingInterior `prototype/index.html` at `b4210b9`. Only the generation part of
  the page is used, lifted into modules.
- **Patches:** *(none yet)*
- **Licence note:** BuildingInterior's Unity packages are marked Triband-internal. The prototype
  has no notice of its own.
