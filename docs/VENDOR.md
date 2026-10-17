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
    them with their time (`propsMs`), as transferables, together with the terrain's direction
    lookup grid (`TriangleLocator.grid`, adopted on the main thread with `adoptLocator()`), so the
    game's ground function does not build it a second time. `GeneratorClient` is unchanged.
  - **Sun control** (`render/PlanetView.ts`). `setSunDirection(dir)` holds the sun in a world
    direction instead of `sunAzimuth`/`sunElevation` (the game's planet does not spin; time of day
    is where you are). `moonSpeed` (0 holds the moons still) and `pointMoonAt(i, dir)` place the
    moon in the night sky, out of the planet's shadow, tilting its orbit through that direction.
    The moon's shading no longer gates its light on the direction from the planet's centre
    (`materials/terrain.ts`, MOON): that darkened a sunlit moon over the planet's night side.
  - **Static sun shadows and a near cascade** (`render/SunShadow.ts`, `render/PlanetView.ts`,
    `render/shaders/common.ts`). `setShadowOptions()` picks the planet-wide map's size, makes it
    static (drawn only when the sun, terrain, props or `invalidateShadows()` change it; upstream
    redraws it every frame because the planet turns), and adds a near cascade: `SunShadow.
    renderFocused()` draws a texel-snapped column round `setShadowFocus()` every frame, from objects
    on the new `CASCADE_LAYER` (terrain, puffs, the game's meshes; props via
    `setPropsInCascade()`). `sunShadowMap()` uses the cascade where it covers the receiver and fades
    to the planet map over its outer tenth; depth biases are per map (`uShadowBias`), and
    `SHADOW_TAPS` 4 gives a 2×2 filter instead of 4×4. Without a cascade the planet map is bound to
    its sampler (three's empty shadow texture is never uploaded and the draw fails).
    `casterRadius` widens the planet map for the city's towers.
  - **Ground-level rendering.** Terrain material gets a polygon offset, so ground-level geometry
    5 cm above the flattened terrain never z-fights with it. `SpaceBackground.follow(camera,
    brightness)` keeps the stars and the sun billboard round the camera and inside its far plane
    (they sat at 900 and 800 world units) and fades stars and nebula under a daylit sky.
    `PostFX`: inside the atmosphere the haze no longer depends on the camera's pitch; the ray march
    is jittered per pixel (thick atmosphere, few steps: rings otherwise); `setLook()` takes the haze
    (Mie) share of the intensity, so the sky can be brightened from the ground without blowing out
    the glow round the sun. `PlanetView.atmoScaleRayleigh`/`atmoScaleMie` (scale heights as
    fractions of the atmosphere, upstream 0.26/0.11), `skyLightScale` and `skyLightTint` (how far
    the sky light leans towards the sky colour, upstream 0.55). The terrain's
    `uFineDetail` (`PlanetView.fineDetail`) adds metre-scale ground detail at street level.
  - **Light at the ends of the day** (`render/shaders/common.ts` and the terrain, prop, ocean and
    cloud materials). `uNightLight`/`nightLight()`: a cool fill on the night side, added to each
    material's ambient. `uSunsetTint`/`sunsetTint()`: sunlight warms near the horizon
    (sunTransmittance, and the haze's glow in the atmosphere pass); white leaves both as upstream.
  - `PlanetView.update()` no longer forces a matrix update of the whole subtree, so a static scene
    graph under the planet (the game's city, matrixAutoUpdate off) is not recomputed every frame.
  - **Fewer triangles** (`render/PlanetView.ts`). The ocean gets its own index with only the
    triangles that reach down to the sea (it redrew the whole terrain mesh and discarded most of it;
    on the game's planet that is mostly land and city). `setPropsVisible()` hides the props for a
    draw (the game skips them while the countryside is below the horizon), and
    `setTerrainInCascade()` keeps the terrain out of the near cascade when its hills are too far
    to shadow it.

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
