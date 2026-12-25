# CAR WITH ARMS?

*Introducing… a car. Four wheels. One engine. Zero surprises.*

That was the commercial. Halfway through it the car grew arms, which was not in the script, and nobody was
more surprised than the car.

Normal Motors has sold exactly one of these. It was ordered by Nana, in beige, and she was expecting it at
nine. You are that car, and you are late. Between you and Nana lies the city of Handover, on a planet so small
that you can see it bend, and nobody there has ever seen a car hold up a hand.

So you drive like a kart, and where the road is too slow you send an arm out of the window, take hold of a
building, and swing. You give a great many high fives. You bring pizza to people on cranes. The handbook
covers all of this on page nine. It says "Do not." That is the whole page.

**Play:** <https://lasseastrup.github.io/SwingingGame/>, which serves what was last published from `main`. The
game is made for a phone held sideways, and is just as happy with a keyboard or a gamepad. It needs a browser
with WebGL 2. There is no account and nothing to buy, and what you have done stays on your own device.

On an iPhone, open it in Safari, then Share → **Add to Home Screen**, and start it from there: it fills the
screen, and once it has loaded it does without a network. (Without one, lines that nobody has said to you yet
come as subtitles only.)

*\*Professional car on a closed planet. Do not attempt.*

## How to play

| | On a phone | Keyboard | Gamepad |
| --- | --- | --- | --- |
| **Drive** | left half: a stick appears under your thumb | WASD or the arrows | left stick or d-pad |
| **HAND** | right half: the large button | Space (or Enter, J) | A, or a trigger |
| **SLAP** | right half: the button beside it | Shift (or K, E) | X or B, or a shoulder button |
| **Look round** | | C looks behind; drag with the right mouse button for anywhere else | right stick; press it to look behind |
| **Pause** | top left | P or Esc | Start |

- **HAND** takes hold. Hold it and you swing, and as long as you do the arms take turns. The stick says where
  to: push it down a side street and the arm on that side takes you round the corner; pull it back, and one gets
  hold of something behind you and swings you round. When the button lights up, let go, and you leave faster
  than you came. A tap in the air is one quick pull; on the road it is a hop. Walls are roads that got up, for
  anyone who drives into one.
- **Up a house:** push the stick at it and press HAND, and the arms take you up on to its roof, however tall it is.
  Arrows on the button say so beforehand. It goes to whatever a mission has marked, too: point at that and hold HAND.
- **SLAP** is for people. Somebody holds a hand up: slap it. It also slaps what can be slapped, throws what
  you are carrying, sounds the horn when there is nothing better to do, and in the air does a trick, which you
  choose with the stick. Held down it puts both arms out, for everybody on the way.
- **On the road** up is straight on, wherever you look; to a side is a turn, and down a side street the car takes
  the corner by itself; back is about turn. It brakes when it has to, and slides only when you tell it to.
- **Drifting.** Press SLAP in a turn and hold on. The sparks turn blue, orange, purple; let go, and the longer
  you held, the longer the boost.
- **Trees** are solid in the middle. The rest is leaves, and they fly.
- **Somebody with a ? over their head** has something for you to do. High-five them.

Nobody gets hurt, nothing is lost by failing, and a crash costs you a moment of dizziness. The first mission
shows you the rest.

There is a second way to hold the car: **two hands** (Settings → Driving). Each half of the screen, or ← and →
(A and D), is the arm on that side. Hold one, let go, hold the other, and you go straight; hold one longer to
turn; tap to zip; press both at once for a slingshot; Space slaps, and raised hands on the way are met by
themselves. Free driving and the courses use whichever you chose, the missions always the stick.

## What there is

- **A story:** a commercial, ten missions and the credits, with everybody's lines spoken and subtitled. The
  missions are called things like *CAR WITH PIZZA?*, *CAR WITH TICKET?* and *CAR WITH COW?*, because nobody is
  quite sure about you.
- **A city that answers:** traffic that flies when you drive through it, lands on its wheels and is offended;
  people, dogs, pigeons, a blimp that only turns left, 134 shops with something to say for themselves, and a cat
  called Mister Business. The better you are known, the more of it is about you. Twelve small scenes happen in
  the street to whoever comes by.
- **Nine courses** with medals, and one more every day, the same for everybody.
- **A garage** with 95 things to wear, sound like or leave behind you. None of them makes you faster.
- **Things to find:** 24 lost gloves (all left ones), sparks, billboards made of paper, 120 stickers, and a
  paper map, which shows you the gloves you have already found.
- **Photographs,** with filters, frames and a car that knows how to pose.
- **Music** written for it: one tune, which puts more on the faster you go.
- **Other planets:** every number makes one, with a city of its own.

## Options in the address

Add them after a `?`, with `&` between them. They hold for that visit and are not saved; the app on the Home
Screen starts without them.

| Option | What it does |
| --- | --- |
| `seed=<number>` | another planet (the usual one is 5150) |
| `quality=auto`, `low`, `medium`, `high`, `ultra` | how much is drawn |
| `tod=morning`, `day`, `golden`, `night`, `cycle` | the time of day in the city; `cycle` lets it pass |
| `controls=stick`, `hands` | which of the two ways to steer |
| `stats=1` | a read-out of frame rate, load times and screen sizes |
| `unlock=all` | opens every course |
| `insets=notch`, `island`, `none`, or `l,t,r,b` in pixels | pretends that the screen has a notch |
| `scene=<name>` | one part of the game on its own, for development: `src/sandbox/scenes/` has the names |
| `record=1` | writes down every sound with its time, for a film made with `tools/film.mjs` |

## Working on it

Node 22 (22.12 or newer) or 24.

```bash
npm install
npm run dev        # the game on http://localhost:5173, and for a phone in the same network
npm test           # everything that can be checked without a screen; it plays every mission, so allow some minutes
npm run typecheck
npm run build      # typecheck, then a production build in dist/
npm run preview    # serves dist/: only a production build has the service worker (offline, updates)
```

The game can be looked at, played and filmed by a machine without a screen or a graphics card. The tools start
their own server and use an installed Chromium (`CHROME=<path>` says which):

```bash
# One mission, played by a robot in Node, with no picture at all
npx vitest run tests/story/missions.test.ts -t "COW"

# The real game in a headless browser, with a picture in shots/
node tools/shoot.mjs game --touch

# The same robot plays a mission in the real game; a picture every three seconds of play
MISSION=pizza DONE=arms EVERY=3 FOR=120 node tools/shoot.mjs game --size 1280x640 --dpr 1 --no-shot \
  --query quality=medium --script tools/scripts/story.mjs --out shots/pizza

# Film, frame by frame, however long a frame takes: into film/, by way of ffmpeg
SHOTS=dive node tools/film.mjs tools/trailer/take.mjs --size 640x360 --quality medium
```

Every tool explains itself in its header. Where things are:

| | |
| --- | --- |
| `src/contracts/` | the vocabulary the parts share: read this first |
| `src/app/` | the loop and the states of the game (`GameApp.ts`), loading, quality |
| `src/sim/` ([README](src/sim/README.md)), `src/input/`, `src/play/` | how the car moves, who tells it to, what its hands do |
| `src/story/`, `src/meta/`, `src/modes/` ([README](src/modes/README.md)) | the story and its words; fame, garage, stickers; courses |
| `src/life/`, `src/character/`, `src/fx/`, `src/studio/` | everybody in the city; the car; its effects; the commercial's set and the garage |
| `src/world/` (READMEs: [streets](src/world/layout/README.md), [buildings](src/world/buildings/README.md), [dressing](src/world/dressing/README.md), [signs](src/world/signs/README.md)), `src/render/` ([README](src/render/README.md)) | planet and city; light, weather, picture |
| `src/audio/` ([README](src/audio/README.md)), `src/ui/` ([README](src/ui/README.md)) | sound and music; everything one can press or read |
| `tests/`, `tools/` | one folder for each part; robots, cameras, workshops for sound and voices, the [trailer](tools/trailer/README.md) |

## Documents

Two of them give the ending away.

| | What it is for |
| --- | --- |
| [`docs/VISION.md`](docs/VISION.md) | why the game is as it is: tone, promises, story, what each part should feel like (*ending*) |
| [`docs/DESIGN.md`](docs/DESIGN.md) | the game as built, to look things up in. The code refers to its sections by number (*ending*) |
| [`docs/PLAN.md`](docs/PLAN.md) | how it was built, how each part is checked, and what nobody has checked yet |
| [`docs/DEVICE-TEST.md`](docs/DEVICE-TEST.md) | twenty minutes with a real phone |
| [`docs/VENDOR.md`](docs/VENDOR.md) | what was changed in the three generators, and licences |
| [`CLAUDE.md`](CLAUDE.md) | working notes: commands, units, conventions |

## Publishing

`.github/workflows/pages.yml` tests and builds every pull request and every push to `main`. A push to `main`
is then published with GitHub Pages, as long as Settings → Pages → Source is set to **GitHub Actions**. The
repository is private, and the site serves everything in `dist/`. So a build has no source maps, which contain
the source code, unless it is asked for them (`SOURCEMAPS=1 npm run build`): do not publish one that has.

Phones that have the game keep it. A new version is fetched in the background and waits until the player says
yes.

## Built on

Three generators, copied into `src/vendor/` and changed as little as possible:

- [Tiny Planet](https://github.com/lasseastrup/Tinyplanet): the planet, its terrain, sea and forests.
- [BuildingInterior](https://github.com/lasseastrup/BuildingInterior) (Storey): the buildings.
- [Spline-road-mesh](https://github.com/lasseastrup/Spline-road-mesh): the streets.

And three libraries, all under the MIT licence: [three.js](https://threejs.org/) draws,
[three-mesh-bvh](https://www.npmjs.com/package/three-mesh-bvh) answers what is in the way, and
[polygon-clipping](https://www.npmjs.com/package/polygon-clipping) cuts the roofs to fit. Licences of
everything that was copied are in [`docs/VENDOR.md`](docs/VENDOR.md).

The rest is made here, by code in this repository: the car and everybody in the city, the shop signs, the
typeface (`tools/fonts`), the sounds and the band (`tools/audio`). The cast is spoken by the stock voices of a
text-to-speech service (`tools/voice`); nobody real is imitated. No cows were moved without being asked.
