# Signs

Everything written on the city: shop signs, the small ones that hang out over the pavement, upright neon, posters,
murals, billboards on roofs, video screens and news strips downtown, names in letters on eight roofs, and the plaques
in the squares. One painted atlas, no mesh of its own: signs are built into the dressing's meshes (`../dressing/`), so
they cost no draw call and no shader program.

## What the game calls

`CitySigns` is on `GameWorld.signs` (and `CityBuildings.signs`): null until the city is dressed, a second or two after
one can play.

```ts
world.signs?.photo(canvas, 'CAR DOES THING');  // a photograph and its headline; null takes it down
world.signs?.fame(career.level / 8);           // 0…1
world.signs?.billboards;                       // Panel[]: where they are, for flying through
world.signs?.hide(id);                         // the paper is gone, its frame stays
world.signs?.show(id);                         // and pasted up again
world.signs?.screens; world.signs?.murals;     // Panel[] too
```

| | |
| --- | --- |
| `photo(image, headline)` | The picture goes on every other slide of the video screens and on about a third of the billboards; the headline under it, and round the news strips first of all. The canvas is copied at once, so it may be reused. Any shape: it is cropped to 2 : 1. Costs one picture of 1024 × 640 and its upload; the picture is kept as numbers, because a graphics card that goes away may take canvases with it and nobody could be asked for the photograph again. |
| `fame(level01)` | Adverts, posters and murals change over to the car one by one (each has its own moment between 0.08 and 0.94), the news has something to talk about from 0.1 and more from 0.35, and from 0.87 (`Legend`) there is a statue on the plinth in the square by the old town. A uniform: call it as often as you like. |
| `plinth` | Where the statue stands or is to stand: `{position, up, front}`, the middle of the plinth's top, planet-local. The plinth is solid and can be stood on (2.85 m up); the statue on it is not solid. |
| `Panel` | `{id, position, normal, up, right, width, height, advert, fame}`, planet-local metres and unit vectors; the position is the middle of the face. Billboards are 12 × 5.9 m (`BOARD_W`, `BOARD_H`). `ADVERTS[panel.advert].back` is their paper's colour; from `panel.fame` on it is `FAME_ADVERTS[panel.advert].back`. |

Nothing collides with a billboard's face (its legs do): the car can go through it, which is what `hide` is for
(`src/meta/finds.ts`). Screens and murals are on walls.

## The jokes (`jokes.ts`)

134 shops, 24 hanging signs, 20 neons, 12 posters, 14 billboards, 6 murals, 8 roofs, 6 plaques, and what the posters,
billboards and murals turn into. Deadpan, short, kind; capitals only, in the alphabet of `font.ts` (a stroke font: the
same strokes are painted on the atlas and stand as letters on roofs). `tests/buildings/signs.test.ts` keeps them
unique, short and writable.

A shop says what it can have in its window (`sells`, the names in `buildings/facade.ts` `DISPLAYS`), so there are hats
under BOB'S PRETTY GOOD HATS. The packs (`deck.ts`) deal every sign before they repeat one, looking down the pack for
the next that goes with the window.

To change one, change it. To add one, append it to its list: `layoutAtlas` throws if anything runs off the atlas and the
tests say if two cells overlap (the shops' rows are full now, their last two places hold the squares' plaques, so
another eight shops move everything down a row).

## How it is drawn

- `atlas.ts` says where everything is, in units of 1/2048 of a square atlas, in plain arithmetic: workers and Node know
  the texture coordinates before anything is painted. An advert's famous twin lies a fixed step under it, so fame is one
  number added to a coordinate in the shader.
- `paint.ts` paints it, a cell at a time (a generator), in the buildings worker where there is `OffscreenCanvas`,
  otherwise here in slices. 1024² on Low, 2048² on Medium and High, 4096² on Ultra; about 80 ms for 2048². For a graphics
  card that has lost it, once more in one go (`render/canvases.ts`).
- `board.ts` paints the picture the screens and billboards share: the photograph (or the city's own slide), the
  headline, and three rows of news.
- `place.ts` puts signs on a building's street fronts, `walls.ts` chooses walls for screens and murals, `stand.ts`
  builds billboards and letters on roofs.
- The dressing's shader (`../dressing/material.ts`) draws them: `neon` squares its colour so the dark board stays dark
  while the tubes bloom, `screen` shows its lamps close by and wipes from slide to slide, `board` has three lamps along
  its foot at night.

`node tools/shoot.mjs placeholder --no-shot --script tools/scripts/signs.mjs --out shots/signs` paints the whole atlas
to a picture.
