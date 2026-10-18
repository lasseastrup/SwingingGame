# Buildings (workstream C)

Every lot of the city layout becomes a building from Storey (BuildingInterior's generator, vendored in
`src/vendor/storey/`), placed whole on the curved ground, drawn at three levels of detail, and handed to the
simulation as colliders and anchor features (DESIGN §9.4, §9.5, §15.3, §15.4, §15.7).

## For the app shell

```ts
import { generateCityBuildings } from './world/buildings';

const city = await generateCityBuildings(layout, {
  lod: { detailPx: quality === 'high' ? 24 : Infinity },   // full detail for the nearest buildings on High
});
gameGroup.add(city.group);            // planet-local metres, like everything in the game group

const world = new StaticWorldQuery({
  colliders: [city.colliders, ...otherColliders],
  anchors: [...city.anchors, ...otherAnchors],
  ground, groundSphereRadius: GROUND_RADIUS,
});

// Every frame, after the camera has moved, before rendering:
city.lod.update(camera, renderer.getDrawingBufferSize(v).y);
```

`generateCityBuildings(layout, opts?) → Promise<CityBuildings>` builds every lot's massing, collider and anchors in
the **buildings worker** (`worker.ts`; `workers: n` shares whole cells among n workers, each then building its
own buildings' shells) and returns:

| Field | What |
| --- | --- |
| `group` | `THREE.Group` in planet-local metres: the massing cells and, as they stream in, the shells. Add it to the game group (which the app scales by 1/M into the planet renderer's units). |
| `cells` | One merged massing mesh per 128 m chart cell, positions relative to each mesh's own origin (precision). |
| `colliders` | `BufferGeometry` in `StaticWorldQuery`'s format: planet-local metres, `objectId` and `surface` per vertex, counter-clockwise from outside. Every building's closed massing envelope and foundation skirt, the landmarks' simplified shapes. |
| `anchors` | `AnchorFeature[]`, planet-local: roof and parapet corners (`roofCorner`), setback terrace corners and fire-escape tops (`ledge`), the Needle's spire tip (`spire`), crane jib tips, tower tops and counter-jib ends (`crane`), water-tower rims (`other`). |
| `records` | `BuildingRecord[]`: per building its lot, district, landmark, placement matrix, local bounds, bounding sphere, storeys, roof height. `objectId` and anchor `objectId` index this array. |
| `lod` | `BuildingLod`: call `update(camera, drawingBufferHeight, cameraPositionMetres?)` every frame. |
| `stats` | Counts and generation time (worker time `ms`, wall time `wallMs`). |
| `dispose()` | Frees meshes, textures and the worker. |

`generateCityBuildingsSync(layout, opts?)` does the same on the calling thread (tests, tools; shells are then
built on the main thread a storey at a time, within `inlineBudgetMs` per frame).

### LOD (`lod.ts`)

- **Massing** (Storey's LOD2: 20–200 triangles, windows drawn by Storey's facade shader) is always resident,
  merged per cell, one draw per cell. Cells are culled by the **horizon** (a cell's bounding sphere wholly
  behind the 700 m ground) and the frustum.
- **Shells** (LOD1) come from the worker on demand, visible buildings first and then nearest, at most
  `inFlight` requests outstanding, at most `uploadsPerFrame` new meshes a frame, the least recently shown
  dropped beyond `maxShells`. By default shells are **flat-walled** (the Unity port's lean LOD1: windows are
  panes 3 cm proud of the wall, walls cut for doors only), a fifth of the triangles of Storey's own LOD1;
  `flatShells: false` gives the cut version.
- **Full detail** (LOD0) only with `detailPx` set (High), `maxDetail` resident.
- The LOD is chosen by **device pixels**: `drawingBufferHeight / (2·tan(fov/2)) / d ≥ shellPx` (default 8)
  shows the shell, `≥ detailPx` full detail, with `hysteresis` (12 %), where `d` is the distance from the
  camera to the building's box. On a phone in landscape at a pixel ratio of 2 (780 px high) and a 62° field
  of view, shells show within about 80 m.
- While a building shows a finer LOD, its massing is hidden in the cell's vertex stage (a per-building state
  texture), so cells never rebuild and no shader discards.
- Distances are planet-local metres. Without `cameraPositionMetres`, the camera's position is taken in the
  frame of `city.group` wherever the app has put it.

### Materials (`material.ts`)

Both come from `createLitMaterial`, so they take the planet's lighting when workstream A fills it in. The
massing material patches Storey's `facadeColor` into the material's shader with `onBeforeCompile`, chained
after any the factory sets, through three.js's standard chunks (`common`, `begin_vertex`, `project_vertex`,
`color_fragment`, `emissivemap_fragment`). Shells use vertex colours. Cells cast shadows for every building (the
massing is the shadow proxy); shells cast none. Everything is single-sided: shells and massings are closed from
outside.

### Lit windows (`windows.ts`)

At dusk and night a share of the windows lights up (DESIGN §9.7, §14), on every LOD and the same windows on
each: about a quarter at full night, none by day, more and more as the sun sinks (the terminator sweeps across
the city), with a per-storey occupancy so some floors are busier, warm, pale or (rarely) cool tints, and a few
bright ones over the bloom threshold while they are small on screen (a far light's glint, not a haze round a
window close by). They are tuned for the game's night exposure boost (`nightExposure`, 2.2), which the sandbox
does not apply, so they look dim there. Night is read per fragment from the planet's sun the way the lit material
exposes it (`vLitWorldPos`, `uPlanetCenter`, `uSunDir`, when `planetLighting()` is installed); without the planet
it is day unless `windowUniforms.uWindowNight` (−1 follows the sun, 0–1 forces) says otherwise
(`?scene=buildings&night=1`).

A window is named by its building, footprint edge, facade run, storey in the run and bay, and hashed with one
integer hash in JS and GLSL. Massing cells carry each facade run's 16-bit seed per vertex (`aWin`, `Uint16`;
Storey's `buildLOD2` writes it through `host.windowSeed`) and the facade shader finds the bay and storey under the
fragment; shells and full detail carry each pane's finished light value (`aWin`, `Float32`: 1 + value, 0 for no
window) through `host.windowTag`. `tests/buildings/windows.test.ts` checks every pane of a sample of buildings
against an emulation of the massing's shader at the pane's centre. Emission only: no textures, no extra draw
calls, no `discard`; a far massing keeps its windows down to about a pixel a bay, then glows with their dimmed
average.

## Lots to buildings (`lot.ts`, `districts.ts`)

`buildingForLot(lot, opts?) → StoreyBuilding | null` (null for a crane lot): the lot outline in the building's
own metres (`chartToTangent` about the lot's area centroid: x east, z south, y up), inset 1.45 m so walls
(0.3 m outside the footprint line), door canopies and fire escapes (1.1 m out from the wall face), awnings
and eaves stay inside the lot, coordinates kept to the centimetre. `planLot(lot)` also returns the landmark.

| District | What |
| --- | --- |
| Downtown | glass (curtain or ribbon), concrete and brick towers on plazas up to 30–46 m wide, wedding-cake setbacks (up to three steps of 2–4 m), lobbies 4.8–6 m |
| Midtown | concrete, brick, glass and stucco office blocks, L and T plans, some setbacks |
| Old Town | brick and stucco, hip and gable roofs (rise capped on wide blocks), storefronts, awnings, fire escapes, U and L plans |
| Harbour | warehouses with shed and low gable roofs, tall storeys, solid ground floors; cranes and water towers |
| Residential | brick, stucco and concrete blocks with punched windows, L/U/T plans, hip roofs on low ones, penthouse setbacks |

Each district recolours Storey's five presets from its own palette (`DISTRICT_PALETTES`). Landmarks: the
**Needle** (40 storeys to a roof at about 146 m, three setbacks, a steel spire to 180 m), **cranes** (a
lattice tower crane 34–42 m with jib and counter-jib; no building), **water towers** (a wooden tank on legs on
the roof of a three- to five-storey block). Everything is deterministic from `lot.seed`.

## Placement (`massing.ts`)

A building is generated flat and placed whole with `placementMatrix(cx, cz, sink)` at its lot's centroid,
standing along the local up. `sink` lowers it so its front door meets the curved street (the ground falls
`sagitta(d)` below the tangent plane at the door's distance `d`). A foundation skirt continues the base
storey's outer wall line down to `sagitta(half-diagonal) + 0.3 m` below the origin, below the ground under
every corner, drawn with the massing in the plinth's colour at every LOD.

## Measured (stand-in layout, Chromium, production build)

On the shared 4-core build machine (Xeon 2.1 GHz, load average 15–24 from the other workstreams, so every
time below is inflated by contention; nothing here has run on a phone):

| | |
| --- | --- |
| 1,300 buildings (`?scene=city-standin&lots=1300`): massings, colliders, anchors | 1.0–1.15 s in one worker, 1.3 s wall with start-up and transfer; 1.9 s CPU cold in Node |
| 592 buildings (the stand-in as it is) | 0.8–1.5 s in one worker |
| Massing | 69 triangles a building on average (p50 46, p95 96; a lattice crane 1,852); 177k vertices, 8.4 MB for 1,300 |
| Colliders, anchors | 77k triangles, 3.8 MB; 7,063 anchors |
| Shells (flat), per building | downtown 2.8k triangles (max 4.0k), midtown 2.0k, residential 1.5k, Old Town 1.0k, harbour 0.4k; 1–22 ms in the worker (downtown towers most) |
| Shells (cut, Storey's LOD1) / full detail | downtown 15k / 41k, midtown 9k / 23k, residential 6k / 15k, Old Town 3k / 9k |
| Street level, downtown | 17 shells + 17 cells: 63k triangles, about 35 draws (467k with Storey's cut shells) |
| Streaming at 30 m/s, 1,300 buildings | frames that make and upload a shell: 1.0 ms median, 2.3 ms p95 at street level (1.2 / 4.9 ms at 40 m); other frames 0.1 ms. 3 of 600 frames over 4 ms, as many as a fixed 0.3 ms probe timed in the same frames (the machine's own stalls) |

## Sandboxes

- `?scene=buildings&district=downtown|midtown|oldtown|harbour|residential|landmarks&lod=0|1|2&view=corner|street|top|close|far|needle|crane|tower&night=0..1`
- `?scene=city-standin&view=orbit|100|street|needle&lots=1300&workers=n` with a `fly(seconds, speed, height)` hook
  that measures streaming.

## Files

`lot.ts` lots to buildings · `districts.ts` recipes and palettes · `landmarks.ts` spire, water tower, crane ·
`massing.ts` placement, skirts, cells, colliders, anchors · `material.ts` · `windows.ts` lit windows ·
`shell.ts` LOD1/LOD0 packing ·
`lod.ts` LOD manager · `worker.ts` · `city.ts` the entry point · `mesh.ts`, `polygon.ts` helpers ·
`sandbox.ts` helpers for the scenes (`standInWithLandmarks`, `densify`) · `index.ts` the public exports.
