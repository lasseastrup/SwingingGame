# CAR WITH ARMS?: working notes

A cartoon car with arms on a tiny planet: ten missions, a commercial and credits, challenges, a garage,
in TypeScript and Three.js (Vite), landscape iPhone first. (It began as *Pocket Swing*.) Read
`docs/VISION.md` (why it is as it is), `docs/DESIGN.md` (what the game is, by numbered section) and
`docs/PLAN.md` (how it was built, how each part is checked) before changing anything substantial, and
the README of the part you are about to change.

## Commands

```bash
npm install
npm run dev                         # dev server; ?scene=<name> opens a sandbox scene
npm test                            # vitest, Node environment (about four minutes; it plays every mission)
npm run typecheck                   # tsc --noEmit (TypeScript 7)
npm run build                       # typecheck + production build
node tools/shoot.mjs <scene> [...]  # headless browser harness: screenshots, timing, console errors
node tools/film.mjs <take.mjs> [...]  # films the real game frame by frame, however slow the machine
```

`tools/shoot.mjs` and `tools/film.mjs` document their options and script APIs in their headers. They
start their own Vite server and use the preinstalled Chromium at `/opt/pw-browsers/chromium` with
software WebGL; never download browsers. Screenshots land in `shots/`, films in `film/` (both ignored
by git): look at them with the Read tool. `tools/scripts/` holds the scripts for the whole game
(`shoot.mjs game --script …`): `story.mjs` plays a mission by robot, `moments.mjs` the street moments,
`perf.mjs` and `load.mjs` measure.

To look at one mission without a screen: `npx vitest run tests/story/missions.test.ts -t "COW"`.

## Units and frames

- **Planet-local metres**: origin at the planet's centre, +Y through the north pole. The
  simulation, the world queries and everything the game builds use this frame.
- **Chart metres**: the flat city layout, origin at the city's centre, x east, z south, y metres up;
  a stereographic map, so it covers the city's side of the planet and nothing wraps.
  `src/world/chart.ts` is the only mapping between the two: use it, don't re-derive it.
- The city ground is a sphere of `GROUND_RADIUS` = 700 m. Gravity points to the centre.
- Tiny Planet's renderer works in planet radii. The game's group is scaled into it (DESIGN §15.3).

## Layout

| Path | What |
| --- | --- |
| `src/contracts/` | shared types between the parts: read these first |
| `src/app/` | the app shell that wires it all together (`GameApp.ts`), quality tiers, photographs, the city's worker |
| `src/sim/`, `tools/bots/` | movement, aim assist, camera rig (README) |
| `src/play/` | what hands are for besides swinging: slaps, tricks, carrying, throwing, chains, the game's clock |
| `src/story/` | the director, the stage a script runs on, the words (`script.ts`), missions, street moments, the commercial, the credits |
| `src/meta/` | fame, money, stickers, the garage's catalogue, what is to be found |
| `src/modes/`, `src/world/content/` | free roam, challenges, the daily course, sparks, courses, medals (README) |
| `src/character/`, `src/fx/` | the car, its arms, face, gestures and clothes; lines and effects |
| `src/studio/` | the commercial's set and the garage: a small renderer of its own |
| `src/life/` | traffic, crowds, the cast, everything that can be knocked over, what flies |
| `src/render/` | lit material, post chain, sky, weather, the look (README) |
| `src/world/planet/`, `src/vendor/tinyplanet/` | the planet |
| `src/world/layout/`, `src/world/roads/`, `src/vendor/roads/` | streets, blocks, lots |
| `src/world/buildings/`, `src/world/dressing/`, `src/world/signs/`, `src/vendor/storey/` | buildings, squares, shop signs, billboards |
| `src/world/chart.ts`, `site.ts`, `streets.ts`, `bodies.ts` | city map, city outline, street query, everything solid that moves |
| `src/audio/`, `tools/audio/`, `tools/voice/`, `public/voice/`, `public/sfx/` | sound, music, recorded lines and how they are made (README) |
| `src/ui/`, `public/`, `index.html` | menus, HUD, titles, talk, platform (README) |
| `src/input/` | touch zones, mouse, keys → `InputFrame` |
| `src/sandbox/` | `?scene=` router, `SandboxContext`, `scenes/<name>.ts` |
| `tools/trailer/` | the trailer: its shots, its edit, its cutting room (README) |

Tests live in `tests/`, in one directory per part. Sandbox scenes are found by file name, so adding one
never touches a shared file.

A change to a spoken line in `src/story/script.ts` needs its recording made again
(`tools/voice/record.mjs`): `tests/audio/recordings.test.ts` fails until the two agree.

## Conventions

- TypeScript strict, ES modules, no default exports except sandbox scenes.
- Code under `src/sim/` imports nothing from `three`'s rendering classes and nothing from the DOM:
  it must run in Node tests and bots. Plain `{x, y, z}` vectors (`contracts/world.ts`) or `three`'s
  math classes only.
- Hot paths allocate nothing per frame: reuse objects, write into `out` parameters.
- Comments explain *why*, in full sentences; keep them as dense as the surrounding code.
- Vendored code (`src/vendor/*`) keeps its upstream layout and style. Every change to it is marked
  `// SWING:` with a one-line reason and listed in `docs/VENDOR.md`.
- Deterministic generation: everything random comes from a seed (`src/core/rng.ts` for the game's
  own code).
- Don't add a dependency without a reason in the commit message. Three.js is pinned to one version
  for everything.

## Commits

Small, focused commits with messages that say what changed and why. End each message with the
attribution lines the session gives you.
