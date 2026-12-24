# City layout and roads (workstream B)

Everything here is deterministic per seed, plain data up to the views, and free of the DOM: it runs
in Node (the tests build the whole city) and in a Worker. Coordinates are **chart metres**
(`src/world/chart.ts`: a stereographic map centred on the city, x east, z south, y up; nothing wraps)
until the road chunks, which are bent into **planet-local metres** with `chartToLocal`. The city
fills an outline read off the planet's terrain (`src/world/site.ts`, DESIGN §9.2): about 520 m from
the centre where the land allows, never nearer than 330 m, closer on the shore.

## Using it

```ts
import { generateCityLayout, generateCityPlan } from '../world/layout';
import { buildCityRoads, RoadsView, FurnitureView, furnitureColliders, treeAnchors } from '../world/roads';
import { cityOutlineFor } from '../world/planet/config';

const outline = cityOutlineFor(seed);               // the outline on this seed's planet
const layout = generateCityLayout(seed, outline);   // CityLayout (contracts/city.ts): districts, lots, parks, streets, outline

const city = generateCityPlan(seed, outline);       // the same layout plus everything it was made from
const roads = buildCityRoads(city);        // bent road chunks + furniture placements: typed arrays and plain data
const view = new RoadsView(roads.chunks);  // one paving mesh and one paint mesh per chunk
gameGroup.add(view.group);
view.update(cameraPositionInPlanetMetres); // each frame: hides paint beyond view.paintDistance (250 m)

const furniture = new FurnitureView(roads.furniture); // instanced lamps and trees per chunk
gameGroup.add(furniture.group);
furniture.updateLighting(towardSun);       // lamp heads glow where the sun is down; or (null, true) for all on

const anchors = treeAnchors(roads.furniture.trees);    // AnchorFeature per tree (kind 'tree')
const collider = furnitureColliders(roads.furniture);  // StaticWorldQuery collider: trees ('tree'), and what is solid in the squares ('prop')
```

The outline defaults to the default planet's (`defaultCityOutline()`), which is what tests, tools and
sandbox scenes use with any layout seed; the game passes its planet's own.

## Public API

`src/world/layout/index.ts`

- `generateCityLayout(seed, outline?): CityLayout` — the contract the buildings workstream and
  gameplay build on.
- `generateCityPlan(seed, outline?): CityPlan` — `{ seed, plan, network, flat, blocks, parks, paving,
  layout, timings }`: the street plan, the road network, the flat road pieces, the blocks, the
  paving index and the layout, for the road meshes and anything else that needs them.
- `districtAt(layout, x, z): DistrictId | null` — the district a chart point is in.
- `LOT_CLEARANCE = 1.05` — every lot keeps at least this far from any paving (the contract asks 1 m).
- `storeysFor(district, radius): [number, number]` — the storey range a lot gets, by its district and
  its distance from the centre.

`src/world/roads/index.ts`

- `buildCityRoads(city: CityPlan, options?: ChunkBuildOptions): CityRoads` — `{ chunks, furniture,
  parks, medians, stats }`. Options: `grid` (`DEFAULT_CHUNK_GRID`: square chunks 140 m a side over
  the chart 700 m round the centre), `maxEdge` (paving, 2.5 m), `paintMaxEdge` (5 m), `seed`.
- `RoadChunkData` — `{ index, ix, iz, x0, z0, size, surface, paint }`; each mesh is `MeshArrays`
  `{ positions: Float32Array, normals: Int8Array (normalised), colors: Uint8Array (normalised),
  index: Uint16Array | Uint32Array, bounds: [x, y, z, r] }`, all transferable.
- `new RoadsView(chunks, materials = createRoadMaterials())` — `group`, `paintDistance`,
  `update(cameraPosition)`, `dispose()`. `chunkGeometry(arrays)` makes one `BufferGeometry`.
- `new FurnitureView(data, grid?)` — `group`, `updateLighting(towardSun | null, force?, intensity?)`,
  `dispose()`.
- `treeAnchors(trees): AnchorFeature[]`, `trunkColliders(trees): BufferGeometry` (what a car runs into),
  `crownColliders(trees): BufferGeometry` (what only the eye does) and `cityCrowns(trees)` (where the leaves are, for
  `../crowns.ts`) — object ids are `TREE_ID_BASE + i` (1 000 000 up, clear of the lots' ids).
- `CityGrove` — the trees near the lens, drawn open and rocking (`../closeTrees.ts`, DESIGN §9.6).
- `furnitureColliders(furniture): BufferGeometry` — the trunks and what is solid of the squares' set pieces
  (`furniture.squares`, planned in `../dressing/yards.ts`), ids from `OBJECT_IDS.FURNITURE`.
- `cityYards(city): Yard[]` — the ground between the houses, one convex polygon per piece of the plan.

## The pipeline

1. **Street plan** (`plan.ts`). Downtown is the middle, inside **the Ring**: an octagonal boulevard
   about 200 m from the centre (`RING_RADIUS`, its corners jittered by up to `RING_JITTER`). Eight
   **radial avenues** leave the Ring's corners for the **Edge Road**, an avenue along the outline
   (inset 15 m from it inland and 46 m on the shore, a corner every 45 m). Between two radials lies a
   neighbourhood **cell**; past `BAND_RADIUS` (330 m) a deep enough cell is split into an inner and an
   outer district. Each cell, and downtown, is cut into blocks by recursive subdivision along its own
   grid: a cell's grid is turned up to `GRID_TURN_DEG` from square to it, its streets spaced by
   district (`STREET_SPACING`: 76 m in the old town to 118 m at the harbour), and every cut is a
   street from road to road. A cut keeps `CORNER_KEEP` from its cell's corners, meets roads at
   `MIN_CROSSING_DEG` or more, and snaps onto an existing tee within 32 m across a shared road, so
   the streets of two cells cross rather than stagger; blocks stop being cut below 1.45 spacings.
   Downtown's grid is centred on the centre at 110 m, clear of the Ring's corners. **Districts**:
   downtown inside the Ring; midtown the inner band; the old town the two neighbouring cells most on
   the shore; the park the inner part of the most inland cell at least two away from the old town;
   past the band, the harbour where the cell meets the shore and residential inland. The quays,
   between the Edge Road and the water, are the harbour's.
2. **Road network** (`network.ts`). Every road of the plan, from junction to junction, becomes an
   open spline for the vendored road generator (`src/vendor/roads`, see `docs/VENDOR.md`), its
   corners rounded (`CORNER_BEND`), with a profile per road class: the Ring a boulevard with a planted
   median, the radials and the Edge Road avenues, the grid streets streets (lanes in the old town).
3. **Flat roads** (`../roads/flat.ts`). The generator builds every junction and edge flat. Pieces that
   repeat (a junction of the same shape, an edge of the same length and roads) are built once and moved
   (`junctionKey`, edge keys).
4. **Blocks and lots** (`blocks.ts`, `lots.ts`, `clearance.ts`). Blocks are the plan's pieces inset by
   the roads' half widths and a 1.25 m setback; a rectangle-like block is lotted in its own frame (a
   courtyard ring or rows of lots), any other split recursively, sharp corners chamfered. Lots
   narrower than 7 m are left out (`MIN_LOT_WIDTH`: a building stands 1.45 m in from its lot). Near
   junctions and the Edge Road's bends each lot is then measured against the paving actually built (a
   grid index of the concrete triangles) and its nearest corner cut until it is 1.05 m clear.
   Landmarks: the Needle on the downtown lot nearest the centre that is big and square enough for a
   tower on a plaza (1500 m², no longer than 1.4 times its width), two to four cranes on the quays,
   one to three water towers on harbour and residential roofs inland.
5. **Road chunks** (`../roads/chunks.ts`, `refine.ts`, `mesher.ts`). Each piece goes to the chunk its
   centre is in. Flat geometry is subdivided so no boundary edge is longer than 2.5 m: quad strips
   become grids (interior diagonals up to 2.5·√2), junction aprons and lawns are re-meshed by Delaunay.
   Every vertex is bent with `chartToLocal`, normals are recomputed on the bent surface, and the
   paving (asphalt, concrete, grass; tinted per district) and paint become two meshes per chunk.
   Where two pieces meet with different vertices (a T-junction), bending can part them by at most the
   sag of a 2.5 m chord, 1.1 mm. Every vertex also says what ground it is, where on it, and how much
   lamplight and sky reach it (below).
6. **Extras and furniture** (`../roads/extras.ts`, `furniture.ts`). The park's lawns and paths, the
   Ring's median planter, lamps every 26–30 m along both sides of the avenues and the Ring and
   alternating sides of streets (arms over the road), trees on the median every 10 m, on a jittered
   grid in the park's lawns, and in the yards wherever a crown has room between the walls. Every other
   of those has lamps in its crown (`TreePlacement.lit`): points of light the crown's own shader finds
   (`../roads/tree.ts`), on by night, for no triangles at all.
7. **Yards** (`../roads/yards.ts`). Everything inside a piece's footways is ground of its own: inlaid
   stone downtown, bricks in midtown, cobbles in the old town, cast slabs in the harbour and on the
   quays, lawns among the houses, a compass round the Needle and another on the statue's square. What
   stands on it is planned here too (`../dressing/yards.ts`), before the trees and lamps, which keep
   clear of it.

## The same city in every browser

Engines agree on +, −, ×, ÷ and `Math.sqrt` to the last bit, and on nothing else: `Math.sin`, `atan2` or `hypot` may end
in another bit on a phone than here. That alone is harmless, a ten-billionth of a millimetre. But the plan is full of
exact ties (rectangles have equal sides, corners are square, streets are 120.000 m long, the middle of a street is the
border of two districts), and a `>` between two equal numbers turns that bit into another lot, another seed, another
house. Before this was put right, Chrome had 319 lots where Node had 321, and 274 houses were not the ones the tests, the
bots and the medals knew.

So nothing is decided by a hair (`polygon.ts`): `SAME` is a thousandth of a millimetre, `sideOf` has a third answer for
"on the line", and `steps` turns a length or an angle into a whole number to sort by. In practice:

- of several that are equally long, wide or near, the **first** wins: `if (l > longest + SAME)`;
- sort by `steps(…)`, with something exact to tell equals apart;
- counting how often one length goes into another: `Math.ceil(l / step - SAME)`, `Math.floor(l / step + SAME)`;
- a test against a border (`contains`, a grid's cell) moves the point by a hair first, to the same side everywhere.

It holds for everything made from the plan: `../buildings`, `../dressing`, `../roads`, `../content` and
`src/story/places.ts`. `tests/roads/engines.test.ts` makes the city with a mathematics whose last bit is thrown by dice
and wants the same one back.

## The ground's shader (`../roads/ground.ts`)

One program for every road, footway, yard and lawn. A vertex carries its kind (`GROUND`), its place on
that ground in metres (`aAt`: along the street and across it, or in the yard's own frame) and its light;
the fragment shader lays the pattern: wheel tracks, seams, patches, manholes and drains; flags, setts,
bricks in basket weave, cobbles in arcs; stripes on the lawns. Joints are area-filtered (`gLines`), and
what is irregular comes from one tiling noise texture made at load, so nothing shimmers. To add a kind of
ground: a number in `GROUND`, a branch in `SHADE`, and somebody who asks for it (`FOOTWAY`, `CARRIAGEWAY`, or
`PALETTE` in `../roads/yards.ts`).

Lamplight comes from the city's light map (`src/render/cityGlow.ts`), which `src/app/world.ts` gives the
street lamps, and the lights of shops, neon, screens and strings of bulbs once the city is dressed. The
paving's vertices add a brighter middle under each lamp and light spilt at the foot of shop windows
(`../roads/light.ts`), and shade beside walls by day.

## Numbers (seed 5150, the game's)

- 96 roads (the Ring's 8 sides, 8 radials, the Edge Road's 8 stretches, 72 grid streets); 122
  junctions (84 tees, 38 crossings) and 202 stretches of road; the Ring 1.23 km round, the Edge Road
  3.06 km.
- 321 lots (residential 125, midtown 98, old town 54, downtown 30, harbour 14), among them the
  Needle, 3 cranes and 1 water tower. Seed 1: 342.
- 561 street lamps and 34 in the squares; 476 trees.
- 44 chunks: 270k paving (the yards among it) + 25k paint triangles, at most 19 255 in one chunk.
- The layout in 0.4–0.7 s and the roads in 0.3–0.45 s in Node, single-threaded, on a shared 4-core
  machine. `tests/roads/meshes.test.ts` logs it on every run.

## Tests

`tests/roads/`: `layout.test.ts` (determinism, districts, lot contract, clearance, no overlaps,
landmarks, streets), `engines.test.ts` (the same city whatever engine makes it), `network.test.ts` (no dead ends, tees,
angles, cache equivalence),
`meshes.test.ts`, `furniture.test.ts`, `yards.test.ts`, and `vendor/` (the road generator's own tests);
`tests/buildings/squares.test.ts` for what stands in the yards.
`tests/buildings/buildings.test.ts` builds every lot of the real city on two seeds.
`tools/city/plan.mjs` draws the plan, the blocks and the lots of a seed as an image.

## Tuning

`params.ts` holds every number of the layout: the Ring, the radials, the Edge Road's insets, street
spacing per district, the cutting rules, road classes, lot styles per district, setbacks, heights by
distance from the centre. `ChunkBuildOptions` trades triangles for fidelity: a larger `maxEdge` gives
fewer paving triangles.
