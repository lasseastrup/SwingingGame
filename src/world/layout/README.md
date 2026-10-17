# City layout and roads (workstream B)

Everything here is deterministic per seed, plain data up to the views, and free of the DOM: it runs
in Node (the tests build the whole belt) and in a Worker. Coordinates are **chart metres**
(`src/world/chart.ts`: x east, wrapping every `CIRCUMFERENCE` ≈ 4398 m; z south; y up) until the
road chunks, which are bent into **planet-local metres** with `chartToLocal`.

## Using it

```ts
import { generateCityLayout, generateCityPlan } from '../world/layout';
import { buildCityRoads, RoadsView, FurnitureView, treeAnchors, treeColliders } from '../world/roads';

const layout = generateCityLayout(seed);   // CityLayout (contracts/city.ts): districts, lots, parks, streets

const city = generateCityPlan(seed);       // the same layout plus everything it was made from
const roads = buildCityRoads(city);        // bent road chunks + furniture placements: typed arrays and plain data
const view = new RoadsView(roads.chunks);  // one paving mesh and one paint mesh per chunk
gameGroup.add(view.group);
view.update(cameraPositionInPlanetMetres); // each frame: hides paint beyond view.paintDistance (250 m)

const furniture = new FurnitureView(roads.furniture); // instanced lamps and trees per chunk
gameGroup.add(furniture.group);
furniture.updateLighting(towardSun);       // lamp heads glow where the sun is down; or (null, true) for all on

const anchors = treeAnchors(roads.furniture.trees);    // AnchorFeature per tree (kind 'tree')
const collider = treeColliders(roads.furniture.trees); // StaticWorldQuery collider, surface 'tree'
```

## Public API

`src/world/layout/index.ts`

- `generateCityLayout(seed: number): CityLayout` — the contract the buildings workstream and gameplay
  build on.
- `generateCityPlan(seed: number): CityPlan` — `{ seed, plan, network, flat, blocks, parks, paving,
  layout, timings }`: the street plan, the road network, the flat road pieces, the blocks, the
  paving index and the layout, for the road meshes and anything else that needs them.
- `LOT_CLEARANCE = 1.05` — every lot keeps at least this far from any paving (the contract asks 1 m).
- `storeysFor(district, z): [number, number]` — the storey range a lot gets.

`src/world/roads/index.ts`

- `buildCityRoads(city: CityPlan, options?: ChunkBuildOptions): CityRoads` — `{ chunks, furniture,
  parks, medians, stats }`. Options: `grid` (`DEFAULT_CHUNK_GRID`: 32 chunks round the planet × 2
  bands split at z = 0), `maxEdge` (paving, 2.5 m), `paintMaxEdge` (5 m), `seed`.
- `RoadChunkData` — `{ index, ix, iz, x0, width, surface, paint }`; each mesh is `MeshArrays`
  `{ positions: Float32Array, normals: Int8Array (normalised), colors: Uint8Array (normalised),
  index: Uint16Array | Uint32Array, bounds: [x, y, z, r] }`, all transferable.
- `new RoadsView(chunks, materials = createRoadMaterials())` — `group`, `paintDistance`,
  `update(cameraPosition)`, `dispose()`. `chunkGeometry(arrays)` makes one `BufferGeometry`.
- `new FurnitureView(data, grid?)` — `group`, `updateLighting(towardSun | null, force?, intensity?)`,
  `dispose()`.
- `treeAnchors(trees): AnchorFeature[]`, `treeColliders(trees): BufferGeometry` — object ids are
  `TREE_ID_BASE + i` (1 000 000 up, clear of the lots' ids).

## The pipeline

1. **Street plan** (`plan.ts`). Six districts of equal length from x = 27 m: downtown, park, midtown,
   residential, harbour, oldtown. Five avenues all the way round at z = 0, ±150, ±300. Streets run
   north–south from the outer avenues, spaced per district (82 m in the old town to 128 m at the
   harbour), so both ends are tees. Two streets stop at the park (2 × 3 blocks between the inner
   avenues) in tees. One boulevard with a planted median weaves through midtown and residential, a
   staircase of straight runs from a tee on the northern outer avenue to one on the southern, crossing
   streets and avenues away from the grid's own junctions.
2. **Road network** (`network.ts`). The plan becomes splines for the vendored road generator
   (`src/vendor/roads`, see `docs/VENDOR.md`), with a profile per road class. The network is laid out
   380 m past both ends of one period (the **seam halo**); every piece (junction or edge) is kept once,
   by whether its centre lies in [0, CIRCUMFERENCE). Pieces near the seam are therefore built from the
   same neighbours as their copies a period away, and the two sides of x = 0 meet exactly.
3. **Flat roads** (`../roads/flat.ts`). The generator builds every junction and edge flat. Pieces that
   repeat (a junction of the same shape, an edge of the same length and roads) are built once and moved
   (`junctionKey`, edge keys): on seed 1, 24 junctions are built and 192 copied, 96 edges built and 292
   copied.
4. **Blocks and lots** (`blocks.ts`, `lots.ts`, `clearance.ts`). Blocks are the land between the
   footways' back edges, set back 1.25 m. Rectangular blocks are cut into a courtyard ring or two rows
   of lots; the boulevard's slanted blocks are split recursively, with sharp corners chamfered. Near
   junctions each lot is then measured against the paving actually built (a grid index of the
   concrete triangles, seam-aware) and its nearest corner cut until it is 1.05 m clear. Landmarks: the
   needle downtown, two to four cranes on the harbour's fringe, one to three water towers inland.
5. **Road chunks** (`../roads/chunks.ts`, `refine.ts`, `mesher.ts`). Each kept piece goes to the chunk
   its centre is in. Flat geometry is subdivided so no boundary edge is longer than 2.5 m: quad strips
   become grids (interior diagonals up to 2.5·√2), junction aprons and lawns are re-meshed by Delaunay.
   Every vertex is bent with `chartToLocal`, normals are recomputed on the bent surface, and the
   paving (asphalt, concrete, grass; tinted per district) and paint become two meshes per chunk.
   Where two pieces meet with different vertices (a T-junction), bending can part them by at most the
   sag of a 2.5 m chord, 1.1 mm.
6. **Extras and furniture** (`../roads/extras.ts`, `furniture.ts`). Park lawns and paths, the median
   planter, lamps every 26–30 m along both sides of avenues and the boulevard and alternating sides of
   streets (arms over the road), trees on the median every 10 m and on a jittered grid in the park's
   lawns.

## Numbers (seed 1)

- 41 streets, 216 junctions and 388 stretches of road kept; 49 street lines (5 avenues, 43 street
  spans, the boulevard).
- 1580 lots (old town 676, residential 318, midtown 222, park district 138, harbour 130, downtown
  96), among them the needle, 4 cranes and 1 water tower.
- 2110 lamps; 460 trees (38 on the median).
- 64 chunks: 512 740 paving + 78 160 paint triangles (591k), at most 26 762 in one chunk; all
  16-bit indices.
- Whole belt (`generateCityPlan` + `buildCityRoads`) in a fresh single-threaded Node process, seeds
  1–3: 1.6–1.7 s of CPU and 1.7–1.9 s wall on a shared 4-core machine at load 10 (layout ≈ 1.0 s,
  roads ≈ 0.6–0.7 s). `tests/roads/meshes.test.ts` logs it on every run.

## Tests

`tests/roads/`: `layout.test.ts` (determinism, districts, lot contract, clearance, no overlaps,
landmarks, streets), `network.test.ts` (no dead ends, tees, boulevard angles, cache equivalence),
`seam.test.ts` (each piece near the seam against its copy a period away; coverage across x = 0 cell
by cell against the continuous network), `meshes.test.ts`, `furniture.test.ts`, and `vendor/` (the
road generator's own tests).

## Tuning

`params.ts` holds every number of the layout: districts, avenue positions, street spacing, road
classes, lot styles per district, setbacks. `ChunkBuildOptions` trades triangles for fidelity: a
`maxEdge` of 3 m gives about 450k paving triangles, 3.5 m about 400k.
