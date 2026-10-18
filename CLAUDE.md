# Pocket Swing: working notes

A web-swinging game on a tiny planet, in TypeScript and Three.js (Vite), landscape iPhone first.
Read `docs/DESIGN.md` (what the game is) and `docs/PLAN.md` (who builds what, in what order) before
changing anything substantial.

## Commands

```bash
npm install
npm run dev                         # dev server; ?scene=<name> opens a sandbox scene
npm test                            # vitest, Node environment
npm run typecheck                   # tsc --noEmit (TypeScript 7)
npm run build                       # typecheck + production build
node tools/shoot.mjs <scene> [...]  # headless browser harness: screenshots, timing, console errors
```

`tools/shoot.mjs` documents its options and its script API in its header. It starts its own Vite
server and uses the preinstalled Chromium at `/opt/pw-browsers/chromium` with software WebGL;
never download browsers. Screenshots land in `shots/` (ignored by git): look at them with the
Read tool.

## Units and frames

- **Planet-local metres**: origin at the planet's centre, +Y through the north pole. The
  simulation, the world queries and everything the game builds use this frame.
- **Chart metres**: the flat city layout, origin at the city's centre, x east, z south, y metres up;
  a stereographic map, so it covers the city's side of the planet and nothing wraps.
  `src/world/chart.ts` is the only mapping between the two: use it, don't re-derive it.
- The city ground is a sphere of `GROUND_RADIUS` = 700 m. Gravity points to the centre.
- Tiny Planet's renderer works in planet radii. The game's group is scaled into it (DESIGN §15.3).

## Layout

| Path | What | Owner |
| --- | --- | --- |
| `src/contracts/` | shared types between workstreams | orchestrator |
| `src/world/chart.ts`, `src/world/site.ts`, `src/world/streets.ts`, `src/world/placeholder.ts` | city map, city outline, street query, stand-in world | orchestrator |
| `src/input/` | touch zones, mouse, keys → `InputFrame` | orchestrator, then G |
| `src/sandbox/` | `?scene=` router, `SandboxContext`, `scenes/<name>.ts` | each workstream its own scene |
| `src/render/` | lit material factory, renderer, quality | A |
| `src/world/planet/`, `src/vendor/tinyplanet/` | the planet | A |
| `src/world/layout/`, `src/world/roads/`, `src/vendor/roads/` | streets, blocks, lots | B |
| `src/world/buildings/`, `src/vendor/storey/` | buildings | C |
| `src/sim/`, `tools/bots/` | movement, aim assist, camera rig | D |
| `src/character/`, `src/fx/` | the hero, lines, effects | E |
| `src/audio/` | sound and music | F |
| `src/ui/`, `public/`, `index.html` | menus, HUD, platform | G |
| `src/modes/`, `src/world/content/` | game modes, sparks, courses | H |
| `src/app/` | the app shell that wires it all together | orchestrator |

Tests live in `tests/` (one subdirectory per workstream is fine). Sandbox scenes are found by file
name, so adding one never touches a shared file.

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
