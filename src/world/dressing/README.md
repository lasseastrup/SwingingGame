# Dressing

What stands on the city's walls and roofs, round its houses and in its squares: awnings, balconies, window boxes,
drainpipes, fire-escape ladders, laundry, doors and steps; rooftop gardens, tanks, pools, tents, pigeon lofts and one
giant bagel; front gardens, hedges, sheds and dustbins of nobody's; fountains, markets, a lighthouse and the statue.
Signs are built into the same meshes (`../signs/README.md`).

It is one kind of vertex (28 bytes), one material (`material.ts`, on the shared lit material) and one atlas (the
signs'), so all of it together costs a draw call per 128 m cell close by and nine for the skyline (and one for the
lighthouse's beam).

## Who makes what, and when

| | Runs in | |
| --- | --- | --- |
| `roofs.ts` `planRoofs` | buildings worker, with the massings | What stands on each roof; whatever is solid goes into the buildings' colliders at once (`roofSolids`), before anybody can play. |
| `yards.ts` `planYards` | city worker, with the roads | What stands in the squares, courts, lawns and quays; trees and lamps are planted round it, its solids travel with the furniture (`squareSolids`, `furnitureColliders`). |
| `assemble.ts` `dressCity` | buildings worker, after the city | The looks of all of it, from the same two plans. A generator: without a worker it runs here in slices. |
| `index.ts` `CityDressing` | main thread | The meshes, their material, the signs' API, the statue. |

Plans and looks run **the same code**: a thing's builder (`things.ts`, `squares.ts`) gets a `Kit` with two dressers and
`solid(…)`. For the colliders it runs with the dressers muted, for the looks with `solid` doing nothing, on the same
random numbers. So a thing cannot be solid where it is not drawn.

Everything is deterministic from the lots' seeds and the planet's.

## Near and far

`Kit.near` is drawn within the buildings' `nearRange`, what is marked `small()` within `smallRange` (220 and 110 m on
High, 130 and 60 on Low, 300 and 150 on Ultra: `REACH` in `../buildings/city.ts`), and `Kit.far` always. Nothing pops: over the last third of its range every near piece
folds into the wall behind it or the floor under it (`fold('wall' | 'floor')`; each vertex knows its way home). So put
into `far` what a skyline or a square needs (tanks, billboards, a lighthouse), into `near` the rest.

## Building a thing

`Dresser` (`builder.ts`) works in a frame that faces the street: x to the right as one looks at it, y up, z out towards
the viewer, metres. Paint first, then shapes:

```ts
export function tub(k: Kit): void {
  const { near: d } = k;
  d.paint(0xb0604a).drum(0, 0, 0, 0.5, 0.3, 0.42, 10, false);      // a pot
  d.leaves(LEAVES[1], 0.12, 0.6, 2).ball(0, 0.5, 0, 0.5, 0.5, 0.5); // six tenths in flower, swaying
  k.solid(-0.4, 0.4, 0, 0.9, -0.4, 0.4);
}
```

- `paint(colour, glow, kind)`, `picture(rect, tint)` (part of the atlas: `PATTERN` in `facades.ts` has bricks, planks,
  pickets, containers…), `leaves(green, sway, bloom, petal)`. `KIND` says what the shader does with it: `bulb` lights up
  at dusk, `cloth` and `leaf` move, `fan` turns, `water` mirrors the sky.
- `box, rod, drum, ball, disc, rim, quad, sheet, panel, bead, bulb, skin`. Faces are anticlockwise from outside
  (`tests/buildings/dressing.test.ts` checks every triangle in the city).
- The ground falls away: 7 cm over 10 m. Anything wide and flat must be laid in pieces (`carpet`, `patch`, `stripe`,
  `fall` in `squares.ts`).

A new roof thing: a builder in `things.ts`, a line in `KINDS` (`roofs.ts`) and a place in `planRoofs`. A new set piece
for the squares: a builder in `squares.ts` `SQUARES` and a line in `PIECES` (`yards.ts`) saying how big it is, where it
may stand, how many there are and how far apart. `?scene=squares` shows them all in rows, `&solids` what can be run
into, `&night=1`, `&fame=1` the statue.

## Rules that keep the city swingable

- Nothing solid stands within 3 m of a roof's edge or corner (2.3 m on small roofs), a car's width stays free between
  things, and the solid ones cover at most a quarter of a roof.
- Set pieces keep 2.6 m from walls and from each other, and behind the first 4.4 m of a house's garden.
- They are `'prop'` surfaces with ids from `OBJECT_IDS.FURNITURE`: hands hold them, the camera goes through them, and
  they are no roofs to be put down on.
- What a building wears (awnings, balconies, signs) is not solid.

## The statue

The biggest square of the old town has a compass in its paving (`../roads/yards.ts` `paveSquare`) and a plinth in the
middle of it: STATUE TO FOLLOW, a cone and a pigeon. From `signs.fame(0.87)` the car stands on it in bronze, with six
arms. The plinth is solid and one can stand on it; the statue on it is not. `CityDressing.statue` has the two meshes, and
`signs.plinth` says where it is.

## The Needle

The tallest roof in town is dressed by hand (`needle.ts`), to be found from anywhere: lamps along its ledges and up its
spire, strings of them down to the roof's corners, a red light on the tip. All of that is far dressing. For whoever has
climbed up there are four remarks round the spire's plinth (`NEEDLE_WORDS` in `../signs/jokes.ts`) and two
viewers. None of it is solid, so the roof stays as good for landing on as it was.

## Light

Whoever builds a lamp says so: `d.light(x, y, z, colour, power)` hangs a light over the street, `power` 1 a little over
a street lamp's. Shop windows, neon in the colour of its tubes, video screens, doors and strings of bulbs do (some 3,700
of them). `assemble.ts` hands them on as `CityDressing.glows`, and the app gives them to the city's light map
(`render/cityGlow.ts`), so by night the ground, the walls, cars and people near a pink sign are pink. They cost nothing
per frame. What hangs higher than 14 m lights no street and is left out.

The lighthouse's lamp has two beams (`beam.ts`), one additive draw that turns with the planet's clock and is folded into
the lamp by day.

## Files

`builder.ts` the shapes · `blocks.ts` a cell's triangles in order of the ground they stand on · `material.ts` the shader · `walls.ts` a building's walls, bays and shops as the facade shader
draws them · `facades.ts` what hangs on them · `needle.ts` the Needle · `site.ts`, `ground.ts` how much room there is before a wall, whose shop
window one is standing in front of, how far it is to the pavement · `gardens.ts` what lies between house and pavement, and the pots on the towers' terraces ·
`roofs.ts`, `things.ts` rooftops · `yards.ts`, `squares.ts` squares · `beam.ts` the lighthouse's light ·
`assemble.ts` all of it together · `index.ts`.

## Measured (the game's city, 319 lots)

| | |
| --- | --- |
| Built in the worker | about 1.2 s, after one can play |
| Drawn close by | 1.1 M triangles in the whole city, of which 0.6 M small; 150–250 k of them in view on a street |
| Drawn always | 60 k triangles in 9 meshes |
| Memory | 55 MB of vertices and indices |
