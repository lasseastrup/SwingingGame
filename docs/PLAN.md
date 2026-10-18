# Pocket Swing — implementation plan

How the game in [`DESIGN.md`](DESIGN.md) gets built: who builds what, in what order, and how each
piece is checked before it is relied on.

---

## 1. How the work is organised

The game is built by **one orchestrator and a set of sub-agents**.

- **The orchestrator** (the main Claude session) owns:
  - the design and this plan;
  - the **contracts**: the shared types and the few shared functions every workstream builds
    against (§3);
  - the integration branch `main`.

  It writes the foundation (milestone M1), briefs the sub-agents, reviews and merges their work,
  assembles the game (M3), and runs the verification at every milestone.
- **A sub-agent per workstream** (§4). Each one:
  - works in its own git worktree, on its own branch (`ws/<name>`);
  - owns a fixed set of directories and edits nothing outside them;
  - when it needs a contract changed, says so in its report rather than editing the contract;
  - does not push. The orchestrator merges.
- **Review agents** take an independent second look where a bug would be expensive and hard to see:
  the movement simulation, and the seam and bending of the city.

Each workstream ends with:

- typecheck clean and tests green;
- a **sandbox scene** that shows its work on its own (`?scene=<name>`);
- screenshots from the browser harness;
- a short report: what was done, what was measured, what is left, and any contract change requests.

The orchestrator reads the diff, reruns the tests and looks at the screenshots before merging.

---

## 2. Milestones

| | Milestone | Who | Done when |
| --- | --- | --- | --- |
| **M0** | Design and plan | orchestrator | `DESIGN.md` and this plan are on `main` |
| **M1** | Foundation | orchestrator | the contracts, chart, sandbox framework, screenshot harness, input layer and placeholder world are on `main`; `npm test` and `npm run build` pass; `?scene=placeholder` renders and the harness can screenshot it |
| **M2** | Workstreams A–G in parallel | sub-agents | each workstream's own "done when" (§4) |
| **M3** | Integration: first playable | orchestrator | the real planet and city, the hero, audio and UI in one app: boot → menu → dive → free swing → pause → menu; the bots run on the real city |
| **M4** | Game modes and content | sub-agent H | Free Swing sparks, five ring runs, the Lap and the Summit, playable start to finish; results and medals saved; the tutorial works |
| **M5** | Feel and performance | orchestrator + review agents | the bot targets (DESIGN §6) are met; the harness's CPU timings are within budget (DESIGN §16); quality tiers and dynamic resolution work |
| **M6** | Polish and release | orchestrator | effects and mix polished, icons, README with a play link, deployed to GitHub Pages; a device-test checklist for a real iPhone |

**After the owner's playtest (M6).** The movement was retuned in the orchestrator's own session
(straight swings, hold to turn, no yanks), and the city belt becomes **one city on the coast**
(DESIGN §9.2–§9.4). The city rework is done by the orchestrator on `ws/city`, in this order:

1. the chart becomes a stereographic map centred on the city; the site and its outline are chosen
   from the natural terrain (`src/world/site.ts`, `tools/city/site.mjs`);
2. the planet flattens the terrain under the outline, keeps its props and its terrain colliders
   outside it, and the analytic ground follows the outline;
3. the street plan: the Ring, the radials, the second ring, the Shore and Edge Roads and the
   neighbourhood grids; blocks, lots and landmarks;
4. road chunks, furniture and building sectors without the seam; heights by distance from the
   centre;
5. the content on the new streets (ring runs, the City Circuit, the Summit, sparks, spots), the
   bots and the spawn; the menu art;
6. tests, the harness's play-through, then a merge to `main`.

The native iOS wrapper (Capacitor, landscape lock, haptics) is optional and comes after M6. It
needs a Mac with Xcode to build.

---

## 3. Contracts (M1, orchestrator)

These are written first so the workstreams can start in parallel without waiting on each other.

| File | Contents |
| --- | --- |
| `src/world/chart.ts` | The city map (DESIGN §9.2): chart metres ↔ planet-local metres, scale, local frame. Pure maths, with unit tests. (At M1 it was the belt's map, with a seam; the city rework after M6's playtest made it a stereographic map centred on one city.) |
| `src/contracts/world.ts` | `WorldQuery` (raycast, sphere collision, ground and water at a point, anchor features near a point, the street near a point), `RayHit`, `SphereContact`, `GroundSample`, `AnchorFeature`, `StreetSample`, `SurfaceKind`. |
| `src/contracts/city.ts` | `DistrictId`, `Lot` (an outline in chart metres, its district, a storey range, a seed, a street-facing edge), `CityLayout` (lots, parks, street centrelines for gameplay). |
| `src/contracts/game.ts` | `InputFrame`, `PlayerSnapshot`, `RopeSnapshot`, `AnchorTarget`, `GameEvent`, `Settings` and its defaults, `AssistLevel`, `QualityLevel`, `Medal`. |
| `src/contracts/systems.ts` | The interfaces the app shell drives: the character view, the audio system, the HUD, the world renderer. |
| `src/render/litMaterial.ts` | A stand-in material factory with simple sun and ambient light. Workstream A replaces its insides with the planet's lighting without changing its signature. |
| `src/input/` | Touch zones, mouse and keyboard → `InputFrame` (DESIGN §2). |
| `src/sandbox/` | The scene router (`?scene=`), a shared sandbox context (renderer, loop, inspection camera, ready flag), and the `window.__sandbox` hooks the harness drives. |
| `src/world/placeholder.ts` | A stand-in world: the 700 m sphere with box buildings on a plain street grid round the city's centre, implementing `WorldQuery` over a BVH. Movement, character and UI work start against it; the bots' tests still run on it. |
| `tools/shoot.mjs` | The browser harness: headless Chromium with software WebGL at iPhone landscape sizes, touch input, screenshots and console-error checks. |

Contracts change only through the orchestrator. A workstream that needs a change asks for it in
its report; the orchestrator changes the contract on `main` and the workstream merges it in.

---

## 4. Workstreams (M2)

Each workstream is one sub-agent. "Owns" is the set of directories it may edit. Every workstream
also owns its sandbox (`src/sandbox/<name>.ts`) and its tests (`tests/<name>/`).

### A. Planet and rendering

- **Owns:** `src/vendor/tinyplanet/`, `src/world/planet/`, `src/render/`.
- **Builds:**
  - Vendored Tiny Planet with the patches in DESIGN §15.2.
  - The planet for the game:
    - Pocket with the belt flattened and the props, clouds and atmosphere rescaled (DESIGN §9.1);
    - a terrain sampler for the simulation outside the belt;
    - the game group in metres (DESIGN §15.3).
  - The **lit material factory**, with the planet's sun, sky light and shadows (replacing the
    stand-in).
  - Sun control and time of day (DESIGN §9.7).
  - Camera near/far for orbit and street level.
  - The static shadow map plus a cascade round the hero.
  - The game quality preset, the quality tiers, and dynamic resolution.
- **Done when:**
  - the sandbox shows the planet from orbit, from 300 m, from 50 m and at street level, by day, at
    sunset and at night;
  - there are no sky or depth artefacts at street level;
  - the generator's prop and terrain behaviour outside the belt is unchanged;
  - the CPU cost of a frame at street level is measured.

### B. City layout and roads

- **Owns:** `src/vendor/roads/`, `src/world/layout/`, `src/world/roads/`.
- **Builds:**
  - Vendored road generator (DESIGN §15.2).
  - The **layout**:
    - districts (DESIGN §9.4);
    - avenues, streets and the boulevard as splines in chart metres, generated with a margin past
      the seam and kept once (DESIGN §15.3);
    - road classes as road profiles.
  - **Road meshes** per chunk: subdivided to 2.5 m or less, bent onto the sphere, normals
    recomputed, materials from the factory, paint hidden at distance.
  - **Blocks and lots**: blocks from the kerb lines, then split into lots per district, with acute
    corners cut. The output is `CityLayout`.
  - **Street furniture**: lamps (lit at night) and boulevard trees.
- **Done when:**
  - the whole belt builds in Node in under 2 s on a desktop core;
  - a seam audit finds no cracks or overlaps;
  - every lot is a valid outline at least 1 m clear of the sidewalks;
  - the layout is deterministic per seed;
  - screenshots from orbit, from 100 m and at street level, including across the seam.

### C. Buildings

- **Owns:** `src/vendor/storey/`, `src/world/buildings/`.
- **Builds:**
  - The Storey generator lifted out of BuildingInterior's prototype into modules, **with golden
    tests against BuildingInterior's fixtures first**, before any change to it.
  - `buildingForLot`: lot outline → building, with district styles, setbacks for towers, pitched
    roofs in the Old Town, the Needle, harbour cranes and water towers.
  - **Placement:** rigid, at the lot's centre along the local up, with a foundation skirt (DESIGN
    §15.3).
  - **Levels of detail:**
    - massings merged per cell with the facade shader;
    - shells generated on demand in a worker;
    - full detail up close on High;
    - selection by device pixels, plus horizon culling.
  - **Collision geometry** for the BVH, and **anchor features** (DESIGN §9.5).
- **Done when:**
  - golden tests pass;
  - about 1,300 buildings generate their massings and colliders within the load budget (DESIGN
    §15.4), measured;
  - shells stream in without main-thread spikes over 4 ms;
  - screenshots at every LOD and of every district, against stand-in lots until B's lots are
    merged.

### D. Movement, aim assist and camera

- **Owns:** `src/sim/`, `tools/bots/`.
- **Builds:**
  - Everything in DESIGN §2–§8 that is simulation:
    - the player state machine;
    - lines (catch, slack, reel-in);
    - assists (clearance, pump, lift-off);
    - release and perfect release;
    - zip and perch;
    - double swing and slingshot;
    - running, walls, landing and rolls, diving, water;
    - flow;
    - tuning profiles;
    - aim assist;
    - the camera rig.
  - A sandbox with a stand-in capsule hero, lines, anchor markers and a live tuning panel
    (`?debug`).
  - The masher and skilled bots, with metrics.
- **Done when:**
  - unit tests cover the invariants in DESIGN §15.9;
  - the bots meet DESIGN §6 on the placeholder world;
  - no state is ever stuck (a long fuzz run with random input);
  - the simulation costs at most 1.5 ms per frame;
  - an independent review agent has read the physics.

### E. Character and effects

- **Owns:** `src/character/`, `src/fx/`.
- **Builds:**
  - The procedural hero (DESIGN §10): model, skeleton, pose layers, two-bone IK, gait with foot IK,
    springs, flips, the scarf.
  - The line ribbon with slack wobble and the attach splat.
  - Anchor markers.
  - Effects (DESIGN §14): speed lines, trail, release ring, dust, spray.
  - Everything is driven only by `PlayerSnapshot` and `GameEvent`.
- **Done when:**
  - the sandbox plays back every movement state (recorded from D's simulation, or synthetic until
    then) and screenshots show each pose;
  - nothing pops between states;
  - the character and effects cost at most 1 ms per frame and at most 8 draw calls.

### F. Audio

- **Owns:** `src/audio/`.
- **Builds:**
  - The audio engine: unlock on first touch, music and effects buses, compressor, volumes,
    suspend and resume.
  - Every effect in DESIGN §13.1, synthesised and rendered to buffers at start-up with variations.
  - Wind and ambience driven by speed and altitude.
  - The adaptive soundtrack (DESIGN §13.2): layers by state and flow, chimes in key.
- **Done when:**
  - the sandbox plays every effect and the soundtrack with sliders for speed and flow;
  - an offline render of each effect is non-silent, unclipped and within its length;
  - start-up synthesis takes at most 1.5 s on a desktop core;
  - nothing allocates per frame.

### G. UI, input and platform

- **Owns:** `src/ui/`, `public/`, `index.html`; extends `src/input/`.
- **Builds:**
  - The main menu, challenges list, settings, New Planet, credits, pause and results (DESIGN §12).
  - The HUD: hand indicators, speed, flow, mode info, the off-screen ring arrow.
  - The tutorial prompt framework.
  - The rotate-your-phone card.
  - Safe areas.
  - Settings and progress saved on the device.
  - App icons, and the manifest and service-worker update prompt.
- **Done when:**
  - screenshots at 844×390, 932×430 and 667×375, with and without a notch inset;
  - every screen works with touch only;
  - HUD buttons never trigger a hand;
  - the portrait card pauses the game;
  - settings survive a reload.

### H. Game modes and content (M4, after integration)

- **Owns:** `src/modes/`, `src/world/content/`.
- **Builds:**
  - Sparks along good swing lines and on landmarks.
  - Ring-run courses laid along the street network.
  - The Lap and the Summit.
  - Timers, medals and results.
  - The tutorial script.
  - Style points.
- **Done when:** every mode is playable start to finish by a scripted run in the harness and its
  medal times are set from the skilled bot's times.

### Ownership at a glance

```
src/
  contracts/   orchestrator         sim/          D        audio/     F
  world/       chart: orchestrator  character/    E        ui/        G
    planet/    A                    fx/           E        input/     orchestrator, then G
    layout/    B                    modes/        H        render/    A
    roads/     B                    app/          orchestrator (M3)
    buildings/ C                    sandbox/      each workstream its own file
    content/   H                    vendor/       tinyplanet A, roads B, storey C
```

---

## 5. Order and dependencies

```
M0 ─ M1 ─┬─ A planet & rendering ───┐
         ├─ B layout & roads ───────┤
         ├─ C buildings ────────────┤
         ├─ D movement & camera ────┼─ M3 integration ─┬─ H modes ──┬─ M5 feel & perf ─ M6 release
         ├─ E character & effects ──┤                  └─ tuning ───┘
         ├─ F audio ────────────────┤
         └─ G UI & platform ────────┘
```

The only dependencies inside M2, and how they are kept from blocking:

- **C needs lots from B.** C starts with stand-in lots from a simple grid generator built on the
  `Lot` contract, and switches to B's layout in M3.
- **B, C and E need the lit material from A.** They use the stand-in factory, which has the same
  signature, until A's is merged.
- **E needs movement from D.** It starts with synthetic snapshots and switches to recordings of D's
  simulation as soon as D has a first version.
- **F and G depend only on contracts.**

All seven M2 workstreams start together.

---

## 6. Verification

Every merge into `main` must pass:

1. `npm run typecheck`, `npm test` and `npm run build`;
2. the harness screenshots of every sandbox the merge touches, looked at by the orchestrator;
3. zero console errors in those runs.

At every milestone, from M3 on:

- a scripted playthrough in the harness: boot → menu → play → pause → menu, with touch input on
  both hands;
- the bot metrics on the real city;
- the CPU timings against DESIGN §16;
- a short checklist for the owner to try on an iPhone: frame rate, touch feel, audio, landscape
  and notch, offline launch.

What the container cannot check is said plainly: real iPhone GPU performance, WebKit-specific
behaviour (the harness runs Chromium), and how the game sounds.

---

## 7. Branches, commits and publishing

- `main` is the integration branch and is pushed after every verified merge.
- Workstream branches (`ws/a-planet`, `ws/b-roads`, …) live in local worktrees and are merged with
  merge commits, so each workstream's history stays readable.
- GitHub Pages needs a one-time switch by the repository owner: Settings → Pages → Source:
  **GitHub Actions**. After that, every push to `main` deploys.
- **Source visibility (decided):** Spline-road-mesh is private, so the owner made SwingingGame
  private too. Vendored road code is pushed with everything else. The Pages site serves only the
  built game.

---

## 8. If something goes wrong

| If | Then |
| --- | --- |
| Lifting out the building generator takes too long | Ship the city on massings only (they already carry the window shader) and add shells after M3. |
| Road meshes are too heavy on a phone | Use the road generator's coarser draft build for distant chunks, and drop paint on Low. |
| The planet renderer is too slow at street level | Use the game preset, render the atmosphere at half resolution, and skip post-processing on Low. |
| World generation is too slow on a phone | Cache the default planet's generated world, and generate other seeds in the background behind the menu. |
| Swinging is not fun yet at M3 | Hold M4: no modes on top of movement that is not yet fun. Run a review agent on the simulation, then more tuning rounds against the bots and on the phone. |
