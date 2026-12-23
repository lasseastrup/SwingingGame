# Buildings

Every lot of the city layout becomes a building from Storey (BuildingInterior's generator, vendored in
`src/vendor/storey/`), placed whole on the curved ground: one massing at every distance, whose shader draws walls,
windows, the rooms behind them and the shops, and the colliders and anchor features the swing uses (DESIGN §9.4, §9.5,
§15.3, §15.4, §15.7). What stands on the walls and roofs is `../dressing/` (README there), what is written on them
`../signs/`.

## For the app shell

```ts
import { generateCityBuildings } from './world/buildings';

const city = await generateCityBuildings(layout, {
  tier,                                        // atlas sizes, and how much of the facade shader runs
  squares: roads.then((r) => r.furniture.squares), // what stands in the squares, for the dressing
  place: (dressing, lights) => { … },          // reveal it when compiled; hang its lights over the streets
});
gameGroup.add(city.group);                     // planet-local metres, like everything in the game group

const world = new StaticWorldQuery({
  colliders: [city.colliders, ...otherColliders],
  anchors: [...city.anchors, ...otherAnchors],
  ground, groundSphereRadius: GROUND_RADIUS,
});

// Every frame, after the camera has moved, before rendering:
city.lod.update(camera, eye);

city.setQuality(tier);                         // uniforms and counts only: nothing compiles
await city.dressed;                            // city.dressing, city.signs are there now
```

`generateCityBuildings(layout, opts?) → Promise<CityBuildings>` resolves as soon as one can play: massings, colliders
(with whatever is solid on the roofs) and anchors, built in the **buildings worker** (`worker.ts`; `workers: n` shares
whole cells among n). The same worker then makes the dressing, the pictures of rooms behind the windows and the signs,
and is let go.

| Field | What |
| --- | --- |
| `group` | `THREE.Group` in planet-local metres: the massing cells (and the dressing, unless `place` puts it elsewhere). |
| `cells` | One merged massing mesh per 128 m chart cell, positions relative to each mesh's own origin (precision). |
| `colliders` | `BufferGeometry` in `StaticWorldQuery`'s format: planet-local metres, `objectId` and `surface` per vertex, counter-clockwise from outside. Every building's closed massing envelope and foundation skirt, the landmarks' simplified shapes, and what is solid on the roofs (as `'prop'`). |
| `anchors` | `AnchorFeature[]`, planet-local: roof and parapet corners (`roofCorner`), setback terrace corners and fire-escape tops (`ledge`), the Needle's spire tip (`spire`), crane jib tips, tower tops and counter-jib ends (`crane`), water-tower rims (`other`). |
| `records` | `BuildingRecord[]`: per building its lot, district, landmark, placement matrix, street front, local bounds, bounding sphere, storeys, roof height. `objectId` and anchor `objectId` index this array. |
| `lod` | `BuildingLod`: call `update(camera, cameraPositionMetres?)` every frame. |
| `dressing`, `signs`, `dressed` | See `../dressing/README.md` and `../signs/README.md`; null until `dressed` resolves. |
| `stats` | Counts and generation time (worker time `ms`, wall time `wallMs`). |
| `dispose()` | Frees meshes, textures and the worker. |

`generateCityBuildingsSync(layout, opts?)` builds the city alone on the calling thread (tests, tools).

## The facade (`facade.ts`, `material.ts`, `windows.ts`, `rooms.ts`)

One program for every wall, window, shopfront and roof, on the massing's few triangles, at two metres and at two
kilometres. So nothing about a building is ever swapped: there are no finer meshes to stream, and nothing pops.

- **Windows are holes.** In the wall's own frame the shader casts the eye's ray into the reveal, onto the glass, and
  through it into a room: a box a window (or two) wide whose back wall is a picture from the rooms atlas, with somebody
  or something standing before it, curtains and blinds, daylight falling off inside, the sun's patch on the floor. The
  sun's shadow of the opening's edge falls on frame and curtain.
- **Glass** mirrors the planet's own sky with its clouds, and a street of houses across the way that slides as the car
  moves, by Fresnel, each pane a hair out of true; the sun glints where it reaches the wall.
- **Walls** are bricks, stone, plaster, corrugated iron, boards, tiles, with grime under sills and dark at their foot.
  Line patterns are integrated over the pixel (`fcLines`), and what is small fades to its own average before it is
  smaller than a pixel: nothing shimmers, and nothing is discarded.
- **The rim of a flat roof** (its parapet from inside, and the coping) is geometry, not pattern, and just as thin from
  afar: one of a pixel's samples hits it or doesn't, and from orbit the edges of all the roofs blinked. The massing
  notes how thin each one is (`markRims`, in the first number of `aFac`), and the shader lets it melt into the roof
  before it is thinner than a pixel. The top of the wall outside joins the storey below in the same way.
- **Shops** have a window, a name for what is in it (`DISPLAYS`: hats, fish, clocks, tyres…) and their lights on.
- **At night** a share of the windows lights up, more and more as the sun sinks: `windows.ts` says which, how bright
  and how warm, with one integer hash in TypeScript and in GLSL (`windowHash`), per building, facade run, storey and
  bay (`aWin`). `windowUniforms.uWindowNight` forces it (−1 follows the sun).
- **Tiers** differ by a uniform (`uFacadeDetail`): no rooms on Low, rooms on Medium, things and people in them from High.

A building's look beyond Storey's style is a `FacadeLook` (wall, roofing, window bars, rooms, colours), picked per
building in `districts.ts` and packed into parameter rows (`lookTexels`). The rooms are drawn on a canvas at load
(`rooms.ts`), so nothing is downloaded.

`facade.ts` hands the lit material an albedo and a normal and lets the planet's lighting do the rest; it only listens
in on whether the sun reaches the point, for the glints and the sun in the rooms.

## What is drawn (`lod.ts`)

A cell's massing is drawn when it is above the horizon and in the frustum. A cell's dressing within `nearRange` of the
eye, its small things within `smallRange`; its shader folds every piece into the wall behind it before that. The
skyline's pieces (`addFar`) at any distance. Cells cast shadows for every building.

## Lots to buildings (`lot.ts`, `districts.ts`)

`buildingForLot(lot, opts?) → StoreyBuilding | null` (null for a crane lot): the lot outline in the building's
own metres (`chartToTangent` about the lot's area centroid: x east, z south, y up), inset 1.45 m so walls
(0.3 m outside the footprint line), door canopies and fire escapes (1.1 m out from the wall face), awnings
and eaves stay inside the lot, coordinates kept to the centimetre. `planLot(lot)` also returns the landmark and the look.

| District | What |
| --- | --- |
| Downtown | cream stone and tinted glass with brass trims: towers on plazas up to 30–46 m wide, wedding-cake setbacks, lobbies 4.8–6 m |
| Midtown | brick, some of it painted, stone and glass: office blocks and tenements, L and T plans, fire escapes |
| Old Town | pastel plaster and brick under terracotta roofs, shops with awnings, U and L plans |
| Harbour | corrugated iron in colour, shed and low gable roofs, tall storeys; cranes and water towers |
| Residential | candy-coloured plaster, boards and brick with white trims, balconies, hip roofs on low ones |

Each district recolours Storey's five presets from its own palette (`DISTRICT_PALETTES`). No large surface is
orange-yellow: that is the hero's. Landmarks: the **Needle** (40 storeys to a roof at about 146 m, three setbacks, a
steel spire to 180 m), **cranes** (a lattice tower crane 34–42 m with jib and counter-jib; no building), **water
towers** (a wooden tank on legs on the roof of a three- to five-storey block). Everything is deterministic from
`lot.seed`.

## Placement (`massing.ts`)

A building is generated flat and placed whole with `placementMatrix(cx, cz, sink)` at its lot's centroid,
standing along the local up. `sink` lowers it so its front door meets the curved street (the ground falls
`sagitta(d)` below the tangent plane at the door's distance `d`). A foundation skirt continues the base
storey's outer wall line down to `sagitta(half-diagonal) + 0.3 m` below the origin, below the ground under
every corner, drawn with the massing in the plinth's colour.

## Measured (the game's city, 321 buildings, on the shared 4-core build machine)

| | |
| --- | --- |
| Massings, colliders with what stands on the roofs, anchors | 0.28 s in Node, one thread |
| Massing | about 70 triangles a building; colliders 34 k triangles |
| In the game, High, 1280 × 640, no hero | streets 60–100 draw calls and 290–450 k triangles in all, skyline 117 and 516 k |
| Programs | one for the facades, one for the dressing and signs, one for the lighthouse's beam |

## Sandboxes

- `?scene=buildings&district=downtown|midtown|oldtown|harbour|residential|landmarks&view=corner|street|top|close|far|needle|crane|tower&night=0..1`
- `?scene=city-standin&view=orbit|100|street|needle&lots=1300&workers=n` with a `fly(seconds, speed, height)` hook.
- In the game itself: `tools/scripts/views.mjs`, a free camera at named places, times and things.

## Files

`lot.ts` lots to buildings · `districts.ts` recipes, looks and palettes · `landmarks.ts` spire, water tower, crane ·
`massing.ts` placement, skirts, cells, colliders, anchors · `facade.ts` the shader and its parameter rows ·
`material.ts` the material round it · `windows.ts` which windows are lit · `rooms.ts` the pictures behind them ·
`lod.ts` what is drawn · `worker.ts` · `city.ts` the entry point · `mesh.ts`, `polygon.ts` helpers · `sandbox.ts`
helpers for the scenes · `index.ts` the public exports.
