# The picture

Light, sky, air, weather, the Moon in the sky and everything between the scene and the canvas (VISION §7, §8).
`PlanetWorld` (`src/world/planet/`) owns the frame: it follows the look, moves the sun, has the shadow maps drawn and
runs the chain. `src/app/world.ts` feeds it the camera and the hero.

| File | What |
| --- | --- |
| `shaders/light.ts` | `LIGHT_GLSL`: the light every surface is lit by, the shadow lookups, the weather on surfaces. |
| `shaders/sane.ts` | `sane()`: the last thing done to every colour that goes into the scene. |
| `litMaterial.ts` | The material factory for everything that is not the planet itself. |
| `air.ts` | What the air does to light, worked out once into two small tables (in a worker) and read everywhere. |
| `look.ts`, `sunClock.ts`, `grade.ts` | What the look asks for, on its way there; what time it is; how that is exposed and coloured. Plain numbers, tested in Node. |
| `shadows.ts` | The planet-wide map, drawn a slice a frame as the sun moves and dissolved into the last one, and the two squares round the hero. |
| `shade.ts` | What the city puts into those two squares: only the lamp posts, trees and blocks of dressing that stand in them. |
| `cityGlow.ts` | A map of the city from above: lamplight on the ground, and how high the roofs stand. |
| `sky/` | The dome (stars, sun, cirrus, rainbow, aurora), the clouds, the Moon and where it stands. |
| `precipitation.ts` | Rain and snow in the air: one instanced draw. |
| `post/` | The passes: `PostChain.ts` says what runs when, and its header why in that order. |
| `quality.ts`, `gpuTimer.ts` | The tiers, and how Auto moves between them. |
| `programs.ts` | The line that shader programs stand in on their way through the graphics driver: whatever is going to be drawn is compiled there first. |
| `canvases.ts` | `PaintedTexture`: a texture whose picture is painted on a 2D canvas, and painted once more for a graphics card that has lost it. |

## The look

`WorldRuntime.look` (`contracts/look.ts`) may be written by anyone at any time; the picture glides there, or takes it at
once with `snap`: set it where the hour, the weather or the Moon jump. A cut of the camera alone needs nothing: a view that
is not where its own movement was taking it (`post/shutter.ts`) starts afresh without streaks, with the eye used to its
light and the lens (`exposure` … `focusRange`) as the look has it, while the rain and the hour go on gliding.

| Field | What it does | Good values |
| --- | --- | --- |
| `hour` | Solar time at the city; the sun goes there the short way round. Written every frame it is a clock wound by hand. | 7.4 morning, 13 noon, 17 golden, 18.4 sunset, 23 night |
| `rain` | Streaks, splashes, rings, a closing sky. At 0.15–0.4 with a low sun: a shower, and a rainbow opposite the sun. | 0.25 shower, 0.7 rain, 1 downpour |
| `wet` | Dark, mirroring streets, puddles from 0.3, walls that drip. Outlasts the rain (soaks in 2 s, dries in 7). | 0.6 after a shower, 1 |
| `snow` | Flakes, and snow that settles on what faces up. | 0.4 falling, 1 lying deep |
| `fog` | 0.3 haze, 0.6 the skyline goes, 1 the far side of the street is a guess. | up to 0.8 in play |
| `wind` | Drives the clouds, leans the rain, raises the sea (whitecaps from 0.7). | 0.2, 0.8 a storm |
| `moonSize` | 1 as astronomy has it … 12 a quarter of the sky. `moonToward` places it, `moonStays` keeps it there from space. | per chapter |
| `moonFace` | From 0.05 two seas might be eyes; 0.3 a suspicion; 1 a face. `moonEyes` opens them (it blinks fast), `moonArms` waves. From 0.2 on the clouds, the cirrus and the haze make way for it, all of them at 0.9 (or as soon as it has arms). | 0…1 |
| `exposure`, `contrast`, `saturation` | On top of the hour's grade. | 0.8…1.3 |
| `warmth` | −1 cold … 1 warm. | ±0.3 |
| `vignette`, `grain` | The lens darkens to its corners; grain sits in the middle tones. | 0.2…0.5, 0…0.4 |
| `fringe` | A pulse: write 1, it is gone in half a second. | 0.4 boost, 1 crash |
| `motionBlur` | How long the shutter is open: 1 is 1/60 s at any frame rate, 180° of a film's 30 frames a second (all of a frame at 60; 2 is 360° at 30). High and Ultra. The car stays sharp wherever it is in the picture, and what is about it in the middle streaks less than the rim. | 0.5 in play, 1 for films |
| `bloom` | On top of the hour's. | 0.7…1.6 |
| `blur`, `focus`, `focusRange` | Depth of field; nothing is drawn for it at 0. | 0.4…1; metres |
| `filter` | The photo filters, in the last pass's second build. | |

Not in the look: `PlanetWorld.aurora` (0…1, by night), `heroSize` (metres: how big a ball the focus is to the soft shadow
round it; 0 when it is not the hero: then the hero's own little light by night, `uHeroLamp`, is out too), and what the app
tells it by itself: `setWake(position, velocity)` when the focus skims the sea, and `shaded` when it stands in the shade by
day, for which the eye opens.

## Light, and how bright things are

Light is linear and relative to the sun's own on a white wall (about 2). A surface has a **key** light (the sun, or the
Moon once the night is deep; it casts the shadows) and a **fill** (sky by the normal, the ground's bounce, the lamps).
The share of a pixel's light that is fill goes into alpha: contact shadows darken only that.

What glows, before exposure: ordinary lit windows **1–2**, neon and screens **3–6**, headlights **4–8**. The bloom picks up
what is brighter than a sunlit wall, so a white façade does not glow and a sign does. A thing that should light the street
round it as well gets a light in the city's map: `planet.cityGlow.addLights([{ x, z, height, color }])`. The streets and what
stands on them show 0.4 of that light (`uCityOn.z`): the pool under a lamp is about as bright as open shade is by day, and it is
dark between two of them. The air, the clouds and the wet have all of it.

A material of one's own is `createLitMaterial()` with an `onBeforeCompile`: the light is put in after the caller's hook,
and `planetLighting()` says whether there is any. A `ShaderMaterial` takes `planetLighting().uniforms` and `.defines`,
includes `LIGHT_GLSL` after `NOISE_GLSL`, and does as the planet's trees do (`vendor/tinyplanet/render/materials/props.ts`):

```glsl
Light light = lightAt(p, n, sunShadowMap(p, n));          // p: world space
float shine = weatherOn(albedo, p, n, groundUp(p), light.open);
vec3 fill = albedo * light.fill;
vec3 col = albedo * directOn(light, n) + fill;
gl_FragColor = sane(vec4(col, dot(fill, vec3(0.333)) / max(dot(col, vec3(0.333)), 1e-4)));
```

`skyRadiance(dir, up, horizon)` is the sky for a reflection, `sunLightAt(p, n)` the sun for a highlight, `cityGlow(…)` the
lamps, and `groundUp(p)` straight up, on the planet or on the Moon while the story is there (`uPlanetCenter` is not).

## Tiers

The same programs everywhere: a tier is uniforms, counts and sizes, so changing it compiles nothing.

| | Low | Medium | High | Ultra |
| --- | --- | --- | --- | --- |
| Pixel ratio, multisamples | 0.6–1, none | 0.75–1.5, 2 | 1–2, 4 | 1–2, 4 |
| Pixels at most, however large the screen (`maxPixels`) | 2.1 million | 3.7 | 5.2 | 8.3 |
| Shadow maps: planet, hero (two squares) | 1024, 512 | 2048, 1024 | 2048, 2048 | 4096, 4096 |
| Clouds (size, twice that from space; steps) | ¼, 20 | 0.3, 28 | 0.4, 38 | ½, 56 |
| Contact shadows, beams | – | 2×2, 5 | 2×3, 9 | 3×5, 16 |
| Reflections in the wet | sky, lamps, walls | 11 steps | 15 | 20 |
| Bloom, motion blur (taps at most) | –, – | yes, – | yes, 8 | yes, 20 |
| Street furniture drawn, against `app/world.ts` | 0.8 | 1 | 1 | 1.7 |

Passes of a dry street: clouds, scene, composite and film on Low; on the others two more at half size for the contact
shadows and the beams, and nine to eleven ever smaller ones for the bloom. Rain adds one at half size, depth of field
another while something is blurred. Before them come the shadow maps: the hero's every frame, a slice of the planet's
while the sun moves. Phones pay for every change of target in memory traffic, so the scene is drawn in one go, the
screen's light is kept in bytes, and no target needs more than half floats (iOS has no others).

## Things that bite

- Under the clouds they are drawn before the scene, above them after it (`PostChain.render`): check a change from both.
- A ray through the clouds looks into the noise up to a hundred times, so each look reads one level of its mipmaps
  (`uHeaps`), the same for the four pixels of a quad. Two blended ones (`uNoise`) made the whole frame dearer by a fifth
  in the harness, and by a third in the rain. `tools/scripts/cost.mjs` tells; a screenshot does not.
- A target's depth texture gets its new size when the target is next bound. The clouds read it before that, so
  `sizeTargets()` sets it by hand; without it every resize blackens the street.
- A shadow sampler that nothing is bound to fails the draw: `shadows.ts` always binds a map that has been drawn.
- `smoothstep(a, b, x)` with a > b is undefined in GLSL: some phones give 0. Write `1.0 - smoothstep(b, a, x)`; a test
  reads the shaders for it.
- **A function that is called in ten places is ten functions** to the compiler of a PC with Windows, and so is all that
  it calls. A few lines of noise in a paint that is asked for in four places made a shader that took it 49 s, and in
  here nothing was to be seen of that. `tests/app/graphicsCard.test.ts` weighs every program of the game, says which
  functions a heavy one is made of, and draws the line at 5,000 instructions; how to keep a shader short is in DESIGN
  §15.7, the numbers are in [`tools/shaders/README.md`](../../tools/shaders/README.md).
- **No `textureLod` on a shadow map.** That compiler has no instruction for it in a vertex shader, turns the whole program
  down, and the browser lets go of the picture when something is drawn with it. A vertex shader asks with `texture`: it
  has no other level than the first anyway. (In a pixel shader, behind a branch, too: our shadow maps have one level.) The
  same test reads for it, and whatever else that compiler may not have, it is asked before a version is published
  (`tools/shaders/ask.mjs`). A program it turns down is left out by the game (`programs.ts`), or it would be the end of
  the picture on every PC with Windows. That has happened: DESIGN §15.7.
- **Whatever is drawn has to be compiled first** (`PlanetWorld.precompile`, `Studio.precompile`): a program depends on
  the material, on the kind of object (instanced or not, with texture coordinates or not) and on the target. The same
  test draws the city, the sets and a wet night on film, and names what was only compiled then.
- **The graphics card can go away at any moment** (DESIGN §15.8). What was only ever drawn on it, and what remembers that
  it has been uploaded or compiled, has to be told: `onContextLost`.
- **And it may take every 2D canvas with it.** When Chrome's graphics process dies, canvases and `ImageBitmap`s are empty
  afterwards, those with `willReadFrequently` too, depending on the machine; and a WebGL canvas that has been copied once
  (`drawImage`, `toBlob`) gives black from then on, while the screen shows the right picture. So a texture that is
  painted is a `PaintedTexture`, which knows how to paint itself again (a test finds any `CanvasTexture`), and a
  photograph is read back with `drawn()`. Taking the context away with `WEBGL_lose_context` shows none of this:
  `KILL=pictures` with `tools/scripts/lost.mjs` does.

What made the picture go black for a frame, on graphics cards and not in the harness:

- **The canvas changes its size right before a frame is drawn, and at no other time** (`app/viewSize.ts`): giving it a
  size wipes it, and wiped after the frame it goes on the screen that way.
- **One pixel of the scene that is not a number is a black square over everything**: the glow halves the picture down to
  a dozen pixels high and doubles it up again. So whatever draws into the scene ends in `sane()`, which a test asks of
  every shader, and the usual ways to such a pixel are closed where they start. At a triangle's edge a pixel's middle
  can lie beside it, and what is interpolated runs past its corners there: a cosine over 1, a colour below 0, and on a
  triangle thinner than the pixel a street lamp's light of 46 where no corner has more than 1. No `pow` of what can be
  negative, no `sqrt` either; a clamp round whatever is interpolated and then squared; a floor under every `fwidth` that
  something is divided by; no direction made of something without a length. A triangle seen from the very side is where
  that happens: it has no size for the card, and nothing on it changes from one pixel to the next. At the planet's rim
  one came round every hundred frames or so, the ground's bumps asked it which way it leans (`perturbNormal`), and the
  planet in the menu went black.
- **Nobody asks how something changes to the pixel next door where that pixel may not be.** `fwidth`, `dFdx` and
  `texture()` of anything with mipmaps do. In a loop, in a branch that only some pixels take, after a `return`, a
  `continue` or a `discard`, what comes back is whatever the card held there: a speck that is another one in every
  frame, or no number at all. Ask before the branch and use it inside, or say which level is meant with `textureLod`
  (but not of a shadow map, see above).
  That was the flicker of the clouds (a ray looking its noise up), of the clouds mirrored in windows (along the edge of
  every pane) and of the sea at the waterline.
- **A corner that is no place** can lay its triangle across the whole screen. Whoever is not there is a row of noughts,
  and the shader has to make a point of them, not a division by them.
- **A spring that flies apart when frames are long.** People of the crowd pop up on one; under twelve frames a second it
  threw them further past their size with every frame, so that in every second one giants filled the picture or their
  shadow the street, and in the ones between nobody was there. Stiff springs are moved in steps of their own (DESIGN §17).
- **`invalidateFramebuffer`** was used on the multisamples, to spare tile-based GPUs some traffic. Safari 18 flashed
  with it on another project's page until it was mended in November 2024 (WebKit bug 280799); three.js itself uses it in
  one browser only. It is not worth that.

## Looking at it

`tools/scripts/look.mjs` shoots fixed views at any hour, weather and tier (its header has the options), `quality.mjs`
switches tiers, sizes and orientation in play and checks the picture after every change, `perf.mjs` counts draws and
milliseconds, `moon.mjs` walks the Moon.

The renderer the harness draws with forgives more than graphics cards do, and no screenshot catches a single frame.
`tools/device/strictGl.js` makes it a card that takes the language at its word and keeps what it is given, and
`tools/scripts/invalid.mjs` then looks for pixels that are no colour (`&raw=1` in `--query` takes `sane()` away, so that
one sees what it holds back; `&lookups=1` counts textures that are asked behind a branch among them; `&slivers=1` puts
triangles without a size everywhere; `&vertices=1` looks for corners that are nowhere). `tools/device/shown.js` keeps
every frame the canvas is left with, and `tools/scripts/flash.mjs` plays with it and tells of those that are darker or
lighter than the ones round them. After a change to a shader or to when things are drawn, both.

It also compiles a shader in no time. On a PC with Windows that takes seconds, and whoever draws with a program before
it is finished stands there until it is, and the whole browser with them. `tools/device/slowDriver.js` is a graphics
driver that finishes nothing before its time, and names everybody who did not wait for it. After a new material, a new
kind of object, or a change to `precompile` or `programs.ts`: with `story.mjs`, `meta.mjs` or whatever else gets it drawn.
With `&refuse=particles` it turns programs down the way Windows does, and takes the picture away from whoever draws with
one.

`tools/scripts/lost.mjs` takes the graphics card away, in the film, the menu, the street, the garage, on the Moon, and
while things are still being made, and compares the picture before with the one after; `KILL=1` and `KILL=2` do it by
killing the browser's own graphics process, once and twice. After a change to anything that is painted on a canvas:
`KILL=pictures`, with and without the harness's `--card`.
