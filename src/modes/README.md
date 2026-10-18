# Game modes and content (workstream H)

Free Swing with its sparks, and the challenges: five ring runs, the City Circuit, the Summit and two
flow trials, with their timers, medals and results (DESIGN §11). Content is generated per planet in
`src/world/content/`; the modes in this directory run on it and implement the contract's
`ModeRuntime` (`contracts/modes.ts`); `ModesView` draws what the running mode needs; `bot/` holds the
planner bot that proves every course can be finished and sets the medal times.

Everything is plain data in planet-local metres until the view. Modes and content are DOM-free and
run in Node (tests, tools).

## Wiring it into the app

```ts
import { generateContent } from '../world/content';
import { ModesView, challengesFor, createChallenge, createFreeSwing } from '../modes';

// Once the city's colliders and anchors are in the world query (about 0.1–0.2 s on a desktop core):
const content = generateContent({ seed, layout, query: world.query, countryside: planet.anchors });
ui.challenges.set(challengesFor(content));      // the list, in unlock order, with medal times
const view = new ModesView(content);
gameGroup.add(view.root);                       // planet-local metres

// Free Swing (Play):
let mode = createFreeSwing(content, ui.progress.get());   // knows the sparks collected on this seed
// A challenge (onChallenge(id), Retry, Next):
mode = createChallenge(id, content, ui.progress.get())!;  // null for an unknown id
view.setMode(mode);
const start = mode.start();                     // { position, heading }: spawn the hero there
sim.reset(start.position, start.heading);

// Every frame, after sim.advance (keep one `out` array and clear it each frame):
out.length = 0;
mode.update(dt, sim.current, sim.events, out);
for (const e of sim.events) dispatch(e);        // audio, character, effects, UI…
for (const e of out) { dispatch(e); view.onEvent(e); }
view.update(dt);
// HUD: hudInfo.mode = mode.status.mode; sparks → sparks/sparksTotal; timer → time;
// rings → rings/ringsTotal; objective (planet-local) → project it into hudInfo.target.
```

- **Events** the modes emit into `out`: `collect` (Free Swing, every spark: `id`, running `count`,
  `total`), `challengeStart` (the clock started), `ringPassed` (`index`, `total`), `challengeEnd`
  (`time`, `medal`, `best`).
- **Saving.** Modes never write `Progress`. On `collect`: `collectSpark(ui.progress.get(), seed, e.id);
  ui.progress.save()`. On `challengeEnd`: `ui.results.finish(e.id, e.time)` records best time, medal
  and unlocks and opens the results screen (same medal rule as `medalFor` here). `status.result` holds
  the same numbers.
- **Restart** (pause → Restart, results → Retry): `mode.start()` resets the challenge and returns the
  start; respawn the hero there. The view follows on its own.
- **The clock** starts on the hero's first move from the start (a press of either side, or any
  movement), not on a countdown: a fresh spawn stands still until the first press, so the player
  starts when ready and the time measures only the run. Times are simulation seconds from the
  snapshots; the finish is placed between two updates along the hero's path.
- **Pause** needs nothing: no simulation steps, no time passes.

## Public API

`src/world/content/index.ts`

- `generateContent({ seed, layout, query, countryside? }): ContentResult` — `CityContent`
  (`seed`, `sparks: Spark[]`, `courses: Record<id, Course>`, `freeSpawn: Placement`,
  `tutorial: { start, turnSpot }`) plus `warnings` and `timings`.
- Types: `Spark { id, position, kind }`, `Ring { index, center, normal, radius, along, turnBefore }`,
  `Gate { index, angle, minRadius, maxRadius, marker }`, `RingCourse | LapCourse | SummitCourse | FlowCourse` (each
  with `id`, `start`, `path`, `length`), `Placement { position, heading }`.
- `RING_RUNS` (the five ring-run specs), `SPARK_RADIUS` (3 m), `roofAt(query, x, z)`,
  `hoopClear`, `lineClear`.

`src/modes/index.ts`

- `createFreeSwing(content, progress?, options?): FreeSwingMode` and
  `createChallenge(id, content, progress?): ChallengeMode | null`.
- `FreeSwingMode` — `status`, `stats` (`style`, `topSpeed`, `chain`, `longestChain`, `laps`),
  `isCollected(id)`, `collectedIds()`, `collectedCount`, `start()`, `update(...)`.
- `ChallengeMode` — `status`, `phase` (`ready | running | finished`), `next` (rings passed / gates
  crossed), `time`, `misses`, `course`, `descriptor`, `start()`, `reset(best?)`, `update(...)`.
- `challengesFor(content)`: the challenges this planet has courses for (all nine on the default
  planet), in unlock order.
- `CHALLENGES: ChallengeDescriptor[]` (unlock order, `unlockedBy`), `challengeById(id)`,
  `medalFor(time, times)`, `medalTimesFrom(seconds)`, `MEDAL_BASIS`.
- `ModesView` — `root`, `setMode(mode | null)`, `onEvent(e)`, `update(dt)`, `dispose()`.
- `crossRing`, `crossGate`, `reachSphere`, `segmentDistanceSq`: the crossing tests.

`src/modes/bot/index.ts` (tools and tests only; the app never imports it)

- `PlannerBot({ goal })` implements D's `Bot`; `goalFor(course)`; `runCourse(query, descriptor,
  course, bot, { seconds })` → `CourseRun` with the time and a replayable input recording;
  `buildHeadlessCity(seed)`; `copySimulation(dst, src)`.

## Content

**Sparks** (about 140 with the countryside; 122 without it on the game's city): 66 over avenues and
streets at swing height, 42 just above roofs all round the city, 5 on the landmarks (above the
Needle's spire tip and on its roof, over the cranes and water towers), 9 over the park, and up to 20
over countryside trees from the planet's tree anchors, round the city. Each keeps a 2 m sphere clear of the world. Ids are indices
in that order, countryside last, so they are stable for a seed (given the same generators).

**Courses** (the game's city, seed 5150; medal times in seconds, from `medals.json`, see below):

| Challenge (id) | Course | Length | Rings | Gold / silver / bronze |
| --- | --- | --- | --- | --- |
| Avenue Run (`rings-avenue`) | the longest radial avenue, from the Ring to the Edge Road, straight | 319 m | 6, r 7.5 m, 12–17 m up | 15 / 18 / 23 |
| Find the Flow (`flow-level3`) | reach flow level 3, from the longest radial, facing in | — | — | 14 / 17 / 22 |
| Corner Whip (`rings-corners`) | an S through the residential blocks: four corner whips | 432 m | 6, r 7 m, 12–16 m up | 23 / 29 / 37 |
| Old Town Hop (`rings-oldtown`) | the old town's lanes, round two corners | 325 m | 6, r 6.5 m, 9–11 m up | 14 / 18 / 22 |
| Perfect Ten (`flow-perfect10`) | ten perfect releases in a row, from the longest radial | — | — | 14 / 17 / 21 |
| The Ring (`rings-ring`) | half way round the Ring, from the middle of a side, four bends | 621 m | 7, r 7 m, 16–19 m up | 30 / 37 / 47 |
| Downtown Slalom (`rings-slalom`) | a downtown staircase past the Needle, weaving side to side | 495 m | 8, r 6.5 m, 14–29 m up | 28 / 34 / 44 |
| The Summit (`summit`) | the street in front of the Needle to its spire tip (180 m), within 6 m | 196 m | goal | 43 / 53 / 68 |
| City Circuit (`circuit`) | once round downtown on the Ring, from the middle of a side; a hidden gate in the middle of every side | 1285 m | gates | 39 / 49 / 62 |

Routes are walks on the street graph (`world/content/route.ts`: the layout's street lines split at
every junction): along a radial, round the Ring, or through a district with a pattern of turns, the
longest that fits (the district walks may use the avenues and the next district's streets, as long
as at least half of the route is the district's own). Rings sit on the straight legs only (30–45 m
after a corner, 15–20 m before one), so every turn happens between two rings; a route too short for
six rings at its spacing gets them closer, down to 42 m. Each ring's hoop and the line from the ring
before (unless a corner lies between) are checked clear of buildings, and a blocked ring is nudged
up, down or toward the middle of the street, or dropped with a warning (none are, on the game's city
and seeds 1–7). Courses on the Ring start on its carriageway, off the trees of its median. A gate of
the City Circuit counts where the hero crosses its angle round the centre between 120 and 340 m out,
the way the circuit runs: cutting across downtown or round the outside does not.

**Spots.** `freeSpawn`: a roof within 260 m of the Needle, facing it, where both hands have an anchor
(the dive from orbit ends there, DESIGN §12.1). `tutorial.start`: the longest radial avenue, 70 m out
from the Ring, where every swinging step of the tutorial works. `tutorial.turnSpot`: a downtown or
midtown roof with no anchor in reach from any heading.

## The tutorial

The UI's step script (`ui/tutorialScript.ts`) runs as it is; `tests/modes/tutorial.test.ts` plays it
on the real city with a scripted player. From `tutorial.start`, the six swinging steps are done in
about 13 s; the last step, *on the ground, hold a side to turn*, cannot be done anywhere with an
anchor in reach (a press there always fires, DESIGN §2.1) and times out after its 15 s. Moving the
hero to `tutorial.turnSpot` for that step (with a short fade) makes it work at once: the whole
tutorial then takes about 15 s. Suggested change for G: start the tutorial at `tutorial.start`, and
before the turn step respawn the hero on `tutorial.turnSpot` (or reword the step to the side-step
tap, which works anywhere on the ground).

## Medal times

`node tools/modes/medals.mjs --write` plays every challenge on the game's city (seed 5150, Standard
assist) with the planner bot and writes its times to `medals.json`; `challenges.ts` turns each into
medal times: **gold = ⌈t⌉, silver = ⌈1.25 t⌉, bronze = ⌈1.6 t⌉**. D's skilled bot (following the
course's path, without double swings, which made it wander on the real city) and the masher are run
for three times as long (two minutes at least) for reference, and what they managed is kept in the
file. Measured (planner time; skilled bot; masher):

| Challenge | Planner | Skilled bot | Masher |
| --- | --- | --- | --- |
| rings-avenue | 14.05 s | 0 of 6 rings in 120 s | 0 of 6 |
| flow-level3 | 13.31 s | not reached in 120 s | not reached |
| rings-corners | 22.95 s | 4 of 6 | 0 of 6 |
| rings-oldtown | 13.70 s | 1 of 6 | 0 of 6 |
| flow-perfect10 | 13.07 s | not reached in 120 s | not reached |
| rings-ring | 29.24 s | 0 of 7 | 0 of 7 |
| rings-slalom | 27.03 s | 0 of 8 | 0 of 8 |
| summit | 42.03 s | not reached in 126 s | not reached |
| circuit | 38.55 s | finished in 74.05 s | 1 of 9 gates in 120 s |

On seed 2 the planner finishes all nine too (14.1, 7.2, 21.5, 17.0, 12.8, 33.6, 19.9, 127.4 and
40.4 s), so a new planet's courses can be finished; its times are not comparable (DESIGN §11: the
default planet is the one times compare on). Its Summit is a long climb for the planner, about three
times the game's city's.

Why the planner sets the times and not D's skilled bot: on the real city the skilled bot cannot
follow a course closely enough to thread rings, and it reaches neither flow level 3 nor a ten-streak.
The flow trials' times are short, so their medal bands are narrow (8 / 10 / 13 s to reach level 3);
worth a look in playtests.

**The planner** (`bot/planner.ts`) plays like a skilled player with a few seconds of foresight:
whenever its hands are free it tries every move (swing for 0.45–1.8 s, swing and let go in the sweet
spot, zip, hold a side with no anchor, slingshot, wait) and every follow-up after each, on exact
copies of the simulation (it is deterministic), runs them 3.2 s on and scores the result with the
course's goal; it makes the best first move and thinks again when it is done. It presses only at
the anchors the aim assist shows, zips at most about twice a second and makes no decision faster than
every 0.12 s; it does not overlap lines or use double swings. About 1.5–3× faster than real time on
a desktop core (the City Circuit's 39 s in about 27 s, with the test suite running alongside).

Re-run the tool whenever the movement's tuning or the city changes: the times move with them.

## Tests and tools

- `tests/modes/crossing.test.ts` — ring passing (through, grazing outside, backwards), gates (the
  way the circuit runs, and not too near the centre, beyond its stretch or on the far side), spheres.
- `tests/modes/challenge.test.ts` — clock on first move, rings in order, timer and finish, medals
  and best, the City Circuit needing its gates (back and forth, wrong way, across downtown), the
  Summit, flow trials, restart, respawn.
- `tests/modes/free.test.ts` — spark collection along the path, persistence of ids, objective,
  stats.
- `tests/modes/content.test.ts` — on the game's city: determinism, sparks clear and stably numbered,
  rings clear of buildings, starts off the Ring's median, the City Circuit's gates, the Summit at the
  tip, spots; seed 2.
- `tests/modes/bot.test.ts` — a copied simulation steps exactly like the original; the planner
  finishes two courses; a recorded run replays exactly (a ghost, queuing each input at the step it
  was made in).
- `tests/modes/tutorial.test.ts` — the UI's tutorial script played on the real city.
- `tests/modes/view.test.ts` — the view's draw calls per mode, popping sparks, the arrow's aim.
- `node tools/modes/play.mjs --course all [--log]` — every course with the planner.
- `node tools/modes/medals.mjs [--write]` — the medal table.
- `?scene=modes&course=<id>|sparks&view=overview|start|ring<N>|spark<N>|goal|street|spawn[&play=1]` with
  hooks `view`, `flyAt`, `fly`, `play`, `playAt`, `stats`;
  `node tools/shoot.mjs modes --query "course=<id>" --script tools/modes/shots.mjs --no-shot`.
