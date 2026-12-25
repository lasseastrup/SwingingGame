# How CAR WITH ARMS? was built, and how it is checked

This began as the plan of the first game, *Pocket Swing*. It is now the record: how that game was built (§1 to
§8), how it became this one (§9), how each part is checked (§10), and what nobody has checked (§11). What the
game is stands in [`DESIGN.md`](DESIGN.md), why it is like that in [`VISION.md`](VISION.md).

The code refers to these sections, milestones (M1 to M6) and workstreams (A to H) by name: "PLAN §3", "PLAN
M5", "workstream D". So the numbers stay, and what is new goes to the end.

**In a hurry?** To change something: §9.3. To know what a green test run does not tell you: §11.

## 1. How the work is organised

The game was made by one **orchestrator** and a set of **workstreams** running side by side, twice over: once
for the first game (§4), once for this one (§9).

- **The orchestrator** owns the design, the contracts (§3), the app that puts everything together, and the
  merges.
- **A workstream** has a git worktree and a branch to itself, and a fixed set of directories. It changes
  nothing outside them. What it needs elsewhere it says in its report. It does not push.
- **Each ends the same way:** typecheck clean, tests green, a sandbox scene that shows the work on its own,
  pictures that somebody has looked at, and a short report of what was done, measured and left.
- **A second pair of eyes** went over what is expensive to get wrong and hard to see: the movement simulation
  (its findings are `tests/review/`).

| When | What came of it |
| --- | --- |
| 17 October 2026 | the design, the foundation, workstreams A to G, the first playable game, the courses |
| 18 October | feel and performance. After the owner had played it: one city on the coast instead of a belt round the planet, a stick and a button instead of two hands only, and a car with arms instead of a person on lines |
| 20 October | what the owner found: on an iPhone the car stood below the edge of the screen, so the picture now fits every screen and rotation; and the stick turned a flight too much |
| 22 and 23 December | this game: story, cast, crowds, traffic, garage, sound, a new renderer (§9) |

## 2. Milestones of the first game

| | Milestone | Done when |
| --- | --- | --- |
| **M0** | Design and plan | both written |
| **M1** | Foundation | contracts, chart, sandbox, harness, input and a stand-in world are there; `?scene=placeholder` can be photographed |
| **M2** | Workstreams A to G in parallel | each one's own list is met (§4) |
| **M3** | The first playable game | the app shell runs the real planet and city, the hero, sound and interface: menu, dive, swing, pause, menu. The bots run on the real city |
| **M4** | Modes and content | every course can be played from start to finish, and results are kept |
| **M5** | Feel and performance | the bot targets (DESIGN §6), the budgets (DESIGN §16), tiers and dynamic resolution; no hitch over about 100 ms while the city loads behind the menu |
| **M6** | Polish and release | icons, an address to play at, `?stats=1` and a checklist for a real phone |

Two things of M5 and M6 are still open: the skilled bot's target and every number that only a phone can give
(§11).

## 3. Contracts, sandbox, harness

These were written before the parts that use them, so that nobody had to wait for anybody.

**The contracts** (`src/contracts/`) are types, their defaults and a few constants, no behaviour. They change
only through the orchestrator: whoever needs another field asks for it, and most new ones came in as optional,
so that every part still compiled without them.

| File | What it settles |
| --- | --- |
| `world.ts` | what the simulation may ask of the world: rays, spheres, ground, anchors, streets, moving bodies |
| `city.ts` | districts, lots, streets, landmarks: from the street plan to whoever builds on it |
| `game.ts` | input, the simulation's snapshot, everything that can happen (`GameEvent`), settings, progress |
| `systems.ts` | what the app drives every frame: the hero, effects, sound, HUD |
| `modes.ts` | courses, and what a running mode reports |
| `life.ts` | moving solids, traffic, people, loose things, the sky |
| `story.ts` | who is in it, lines, actors, gestures, what a script asks of the interface |
| `cosmetics.ts`, `meta.ts` | what the car can wear; what the garage, album, map and photo mode show |
| `look.ts` | what may be asked of the picture: hour, weather, colours, focus |

**Other seams:** `src/world/chart.ts` (the flat city and the round planet), `src/render/litMaterial.ts` (one
factory for everything that is lit), `src/app/runtime.ts` (what the app knows of the world and the
simulation), `src/story/host.ts` (what the story may touch).

**The sandbox** (`src/sandbox/`): `?scene=<name>` opens one part alone. A scene is one file in `scenes/`,
found by its name, so adding one touches nothing that is shared.

**The harness** (`tools/shoot.mjs`): a headless browser with software WebGL at the size of a phone, with
touches, keys, scripts and screenshots. It fails when the page logs an error.

**Stand-ins:** a planet with boxes for houses (`src/world/placeholder.ts`), on which the bots' tests still
run; a stand-in city, made-up snapshots of a hero, cardboard actors (`tests/story/theatre.ts`), a voice that
is silent for as long as a line would take.

## 4. The workstreams of the first game

| | Owned | Made | Had to show |
| --- | --- | --- | --- |
| **A** Planet and rendering | `src/vendor/tinyplanet/`, `src/world/planet/`, `src/render/` | the planet for the game, light and shadows for every material, tiers | views from orbit to the street without artefacts, by day and night |
| **B** Layout and roads | `src/vendor/roads/`, `src/world/layout/`, `src/world/roads/` | the street plan, roads bent onto the sphere, lots, lamps and trees | the same plan for the same seed; every lot at least 1 m clear of the streets |
| **C** Buildings | `src/vendor/storey/`, `src/world/buildings/` | the building generator lifted out of its page, one building for each lot, colliders, anchors | the original's golden files unchanged |
| **D** Movement, aim, camera | `src/sim/`, `tools/bots/` | everything in DESIGN §2 to §8 that is simulation, and the bots | the bots' numbers; "no state is ever stuck" after ten minutes of random input; at most 1.5 ms a frame |
| **E** Character and effects | `src/character/`, `src/fx/` | the hero, posed by springs instead of clips, and its effects | nothing pops; at most 1 ms of CPU a frame, character and effects together |
| **F** Audio | `src/audio/` | synthesised effects, wind, adaptive music, and a bench for all of it (`?scene=audio`) | every sound rendered offline: not silent, not clipped, nothing allocated per frame |
| **G** Interface, input, platform | `src/ui/`, `public/`, `index.html`, `src/input/` | menus, HUD, tutorial, saving, safe areas, the rotate card, offline | every screen by touch alone, at three phone sizes |
| **H** Modes and content (after M3) | `src/modes/`, `src/world/content/` | sparks, courses, medals | a bot finishes every course; medals come from its times |

## 5. Order, and why nobody had to wait

M1 came first, A to G at the same time, then the integration (M3), then H.

- **B, C and E need the lit material from A:** they used a stand-in with the same signature.
- **C needs lots from B:** it started with lots on a plain grid.
- **E needs movement from D:** "E starts with synthetic snapshots" (`src/character/synthetic.ts`, still used
  by its tests and scenes).
- **F and G** need only the contracts.

The second time went the same way (§9), with more stand-ins and the same reason: a part that can be seen and
tested alone can be built alone.

## 6. What every merge has to pass

1. `npm run typecheck` and the tests of what was touched; before publishing all of `npm test` and
   `npm run build`.
2. Pictures from the harness of what was touched, **looked at**, at 844 × 390 and 1280 × 640, by golden hour
   and at night.
3. No console errors in those runs.
4. After larger changes a session of the real game from the menu and back (`tools/scripts/flow.mjs`,
   `play.mjs`), the bots on the real city (`realbots.mjs`), and the budgets (`perf.mjs`, `load.mjs`; DESIGN
   §16).
5. After a change to shaders, or to when things are drawn: a graphics driver that takes its time
   (`tools/device/slowDriver.js`) and one that goes away (`lost.mjs`); to anything that is painted on a canvas: one
   whose process dies (`KILL=pictures` with the same script, with and without the harness's `--card`).
6. On a machine with Windows, whatever was changed: its browser takes every shader (`tools/shaders/ask.mjs`) and walks
   through the game without losing the picture (`KILL=never`). The workflow does it with every push, and nothing is
   published without.

## 7. Branches, commits, publishing

- `main` is what is published. Work is gathered on an integration branch and goes to `main` when it has been
  checked as a whole. Workstreams are merged with merge commits, so each keeps its history.
- `.github/workflows/pages.yml` tests and builds every pull request and every push to `main`, and publishes
  `main` with GitHub Pages. That needs Settings → Pages → Source set to **GitHub Actions**, once.
- **Visibility.** Spline-road-mesh is private, so the owner made this repository private too; the vendored
  road code is pushed with everything else. The site was meant to serve only the built game, and until 23
  December it was set up to serve more than that: the build had source maps, which contain the full text of the
  sources, the vendored road generator's among them, and the workflow publishes `dist/` as it is. Now a build
  has them only when it is asked for them (`SOURCEMAPS=1`, for `tools/scripts/load.mjs`).

## 8. What was planned in case something went wrong

| If | The plan was | What became of it |
| --- | --- | --- |
| lifting out the building generator takes too long | massings alone, with windows painted by a shader | it went well, and the massings with a better shader are now all there is (DESIGN §9.5) |
| road meshes are too heavy for a phone | "the road generator's coarser draft build" for far roads | done: `src/world/roads/far.ts` |
| the planet is too slow at street level | cheaper passes on Low | done: the tiers (DESIGN §27.4) |
| the world takes too long to make on a phone | keep the finished default planet; build others behind the menu | not done: every start builds the world again, in workers. Nobody has timed it on a phone |
| swinging is no fun | no modes until it is | it took several rounds of tuning and a review, and then, when somebody had played it, another swing altogether (DESIGN §3.2) |

## 9. How this game was built

### 9.1 In which order

1. **The vision, the seams and the words.** `docs/VISION.md`, the new contracts and the whole script
   (`src/story/script.ts`) came before the code. So voices, mouths and speech bubbles could be made while the
   missions were still being written.
2. **The spine,** by the orchestrator: tricks and SLAP in the simulation, the play layer, flows and the stage,
   career and catalogue, then all missions, the commercial and the credits. They were played by the robot,
   with cardboard people, before there was anybody to meet.
3. **Seven workstreams beside it,** from the first hour. They merged the integration branch into their own
   again and again, and were merged back in rounds.
4. **Looking, and fixing what was seen:** most of the later commits. The trailer
   ([`tools/trailer/`](../tools/trailer/README.md)) is filmed in the real game from very near, which is a
   strict way of looking.

### 9.2 Who owns what

| Part | Directories | Read first | On its own |
| --- | --- | --- | --- |
| **Spine** (orchestrator) | `src/contracts/`, `app/`, `sim/`, `play/`, `story/`, `meta/`, `input/`, `modes/`; `docs/` | [sim](../src/sim/README.md), [modes](../src/modes/README.md), DESIGN §19 to §24 | `?scene=game`, `movement`, `modes` |
| **CITY** | `src/world/buildings/`, `signs/`, `dressing/`, `roads/`, `layout/`, `src/vendor/storey/` | [buildings](../src/world/buildings/README.md), [signs](../src/world/signs/README.md), [dressing](../src/world/dressing/README.md), [layout](../src/world/layout/README.md) | `buildings`, `squares`, `roads`, `city-standin` |
| **LIFE** | `src/life/traffic/`, `props/`, `sky/` | the headers of their `index.ts` | `life` |
| **CAST** | `src/life/crowd/`, `cast/` | the same | `cast`, `moon` |
| **CAR** | `src/character/`, `src/fx/`, `src/studio/` | `src/character/index.ts` | `car`, `fx`, `studio` |
| **UI** | `src/ui/`, `index.html`, `public/` without the recordings | [ui](../src/ui/README.md) | `ui` |
| **AUDIO** | `src/audio/`, `tools/audio/`, `tools/voice/`, `public/voice/`, `public/sfx/` | [audio](../src/audio/README.md) | `audio` |
| **RENDER** | `src/render/`, `src/world/planet/`, `src/vendor/tinyplanet/` | [render](../src/render/README.md) | `planet`, `moon` |

What kept them from stepping on each other:

- **One directory, one owner,** and contracts that only the orchestrator changes.
- **Everything may be missing.** The app runs without a voice, a crowd or a studio, so parts could be merged
  in any order.
- **Sandbox scenes and test folders are found by name:** there is no list that everybody has to edit.
- **The budgets came first** (VISION §8), new shader programs even by workstream, so nobody finds out at the
  end that the phone is full.
- **One definition of done** (VISION §10): seen by day and night in two sizes, working in the real game,
  tested, measured, and funny or beautiful.
- **The machine is shared too.** Software rendering takes every core, so `shoot.mjs` lets at most two browsers
  run at once.

### 9.3 When you change something

1. Read the README of the part, the section of DESIGN it names, and DESIGN §17: what breaks if this changes.
2. If the seam changes, change the contract first, with an optional field.
3. `npm run typecheck` and `npx vitest run tests/<part>`.
4. Look at it: its sandbox scene, then the real game, at 844 × 390 and 1280 × 640, by golden hour and at
   night.
5. If it is drawn, count it (`tools/scripts/perf.mjs`). If it is heard, measure it (`tools/audio/levels.mjs`).
   If it is said, record it (`tools/voice/record.mjs`).
6. If it moves the streets, the planet or the car, set the medals again and run the story.

## 10. How each part is checked

`npm test` runs all of the first column's tests in Node, without a screen. The tools need a browser, except
those marked °.

| Part | What the tests hold | What the tools show |
| --- | --- | --- |
| **Movement** `tests/sim`, `review`, `physics` | the same input gives the same run, at any frame rate; every change of energy has a cause; lines never stretch past their limit; ten minutes of random input without getting stuck, through a wall or off the numbers; the camera never behind one; releases, zips, drifts, tricks, buses to stand on; one press and the car is up on that roof, or at what is marked, and never against the thumb | `tools/bots/feel.mjs`°, `thumb.mjs`°, `drive.mjs`°, `run.mjs`°, `corners.mjs`°, `bench.mjs`°, `diagnose.mjs`°, `tools/scripts/realbots.mjs`°, `tools/camera/jank.mjs`° |
| **Hands, story, career** `tests/play`, `story`, `meta` | every mission played to its end by the robot, skipped, left in the middle, with nothing left on the street, and taken up again at every beat; a round of pizzas by a thumb that only points at the marks, with nothing lost on the way; a free city in which nothing begins by itself; every street moment met, and passed by; the commercial, the credits; every line one breath long and read as it is written; prices, unlocks, stickers, lost gloves | `tools/bots/marks.mjs`°, `tools/scripts/story.mjs`, `moments.mjs`, `moon.mjs`, `sets.mjs`, `meta.mjs` |
| **Courses** `tests/modes` | rings hang clear of the houses, no gate can be skipped, no lap cheated; the planner bot finishes three of the courses, one of them with the stick, and a recorded run replays exactly; every day has a course that the bot has driven | `tools/modes/play.mjs`°, `medals.mjs`°, `daily.mjs`°, `shots.mjs` |
| **Planet, streets, buildings** `tests/planet`, `roads`, `buildings`, `world`, `chart`, `streets` | plan and city are the same for a seed; no dead ends, no lot on a road or on another lot; the building generator against its golden files; colliders closed; what stands in the squares is solid where it looks it; signs that fit and never repeat | `tools/scripts/views.mjs`, `tour.mjs`, `signs.mjs`, `tools/city/plan.mjs` |
| **City life** `tests/life` | ten minutes of traffic without a crash or a jam; what is driven through is out of the way at once, and home again soon; people on pavements and crossings, hands where a glove passes; things fly, land and are put back; the blimp clear of every roof; crowds that make no garbage | `?scene=life`, `cast` |
| **The car** `tests/character`, `studio` | no jump in any pose or gesture, no broken number, palms exactly where they were told to be, everything in the shop at the same few draw calls, no garbage, its cost | `?scene=car`, `tools/scripts/hero.mjs`, `studio.mjs` |
| **Picture** `tests/render`, `app` | tiers share their programs and never change what the simulation sees; no program is long, or asks for what Direct3D does not have, all are made before their first draw, and again after the graphics card has been away; Auto finds the size that fits and leaves it alone; the canvas is never given a size after it was drawn; no shader hands on what is not a colour; weather and hour glide; even frames at 60, 120 and 30 Hz | `tools/scripts/look.mjs`, `quality.mjs`, `lost.mjs`, `perf.mjs`, `flash.mjs`, `invalid.mjs` |
| **Interface** `tests/ui` | titles and texts fit, saves survive rubbish, old versions and a full or forbidden store, controls never overlap, everything one can earn or buy has a picture, a new version is offered to old pages only | `tests/ui/harness/`: menus by touch, keys and pad, rotation, contrast, room for everything, cost of a frame |
| **Sound** `tests/audio` | keys, chords, timing, which sound gives way to which; a band that waits for nobody; every line recorded as it is now written | `tools/audio/levels.mjs`, `check.mjs`, `tools/voice/check.mjs`° |
| **The whole** `tests/app` | the real city, planet and simulation together, with a masher swinging through them; photographs with and without a database; a camera that points nowhere | `tools/scripts/flow.mjs`, `play.mjs`, `load.mjs` |

## 11. What has not been checked, and what is weak

Everything above was checked in a container without a graphics card, a loudspeaker or a hand. This is the
honest rest. [`DEVICE-TEST.md`](DEVICE-TEST.md) is the shortest way to shorten it.

### 11.1 Never seen on the real thing

- **This game has not run on a real phone,** as far as the repository knows. The first one did, in October,
  and at once showed what no test had: a car below the edge of the screen.
- **Safari.** The harness is Chromium that says it is an iPhone. WebKit's own ideas about workers, sound,
  storage, service workers and shaders are untested.
- **A graphics card,** a phone's or a desktop's. Draws, triangles and passes are counted exactly; what they
  cost in milliseconds is unknown on every tier, Ultra included. Fill rate is the likeliest thing to be wrong.
  The first report from somebody who has one was of single black frames and of clouds that flicker: software
  rendering had shown neither. Both were found by making it stricter (`tools/device/strictGl.js`) and by looking
  at every frame instead of at pictures (`tools/device/shown.js`); there will be more of that kind.
- **The second report came from a PC:** Chrome, a white flash in the menu after some five seconds, then no planet
  and a Play button that did nothing. The last part is what a browser does to a page that has lost the graphics
  card twice (DESIGN §15.8), and killing the graphics process twice in here gives exactly that picture. For what killed
  it there, the car's shader was taken: Microsoft's compiler, asked under Wine, needed 49 s for it. That was worth
  mending, and it was not the cause. The same list said of another program that the compiler had turned it down, and was
  only read for its times. The next day's report had the same end, with the game's own small print to it. Then a machine
  with a real Windows was asked, one of GitHub's, and the picture went before our eyes: the smoke (DESIGN §15.7). It was
  every PC with Windows, whatever the graphics card. Since then such a machine looks at every version before it is
  published. It has no graphics card either: Direct3D and the compiler are the real ones, the drawing is done by the
  processor.
- **Loading.** Menu in 3 s and playable in 8 s on an iPhone 12 are targets, not measurements.
  `src/world/buildings/city.ts` notes that the number of workers is worth measuring on a phone.
- **Memory.** 300 MB on the GPU and about 60 MB of sound are budgets and sums. Whether iOS lets it all stand
  beside the page itself is unknown; if not, the graphics card goes away and comes back (tested only by force,
  in the browser of the harness).
- **Heat, battery, twenty minutes at a time.** And vibration, a gamepad on a phone, a call in the middle, the
  silent switch.

### 11.2 Measured, but by nobody's senses

- **Sound.** Nobody has listened. Levels, pitch, timing and spectra are measured; whether the voices are funny
  and the music wears well is not a number.
- **Feel.** The first person who played it found the swinging forced, the way it answered the thumb hard to
  guess and its flight unreal, while every bot was content: they had measured speed and corners. Since then the
  stick's swing is a pendulum (DESIGN §3.2), and `tools/bots/feel.mjs` measures what that player meant: how hard
  the car is pushed by something nobody sees, how suddenly, how far the travel is from where the thumb points,
  how late a thumb may be; `thumb.mjs` counts the starts, corners, houses, marked roofs and rings that come off. The same player
  then found the car on the road sliding about and out of hand, and kept running into the crowns of trees: `drive.mjs`
  measures the first with a thumb that is late and askew (DESIGN §3.10), and crowns are leaves now (§9.6). Then it
  was the traffic that kept stopping the car, seven times a minute: now it flies (§3.11). Then roofs: every bot could
  get on to one, because a bot plans; that player struggled. A thumb that plans nothing missed up to one marked roof in
  eight, and needed up to 40 s for others. Now HAND does it (§3.12), and `marks.mjs` sends such thumbs to everything the
  missions mark. Those numbers are good now. Whether it is fun is for that player to say.
- **Difficulty and fun.** The robot proves that a mission can be finished. What takes skill it is granted. How
  long a person needs, where they get lost, and whether they laugh, nobody has seen.
- **Other people.** English is the only language, and nobody has tried the menus with a screen reader.

### 11.3 Known to be weak

| What | Where |
| --- | --- |
| **The story is looked at on two planets out of a million.** The tests play every mission on 5150. On 23 December all ten were also played to the end on eight others (1, 3, 8, 77, 512, 2026, 4242 and 99999: `SEEDS=… npx vitest run tests/story/missions.test.ts`), by the robot, in a theatre without pictures. With pictures, only 5150 was looked at whole; on 77 it was the pizza, the hat and the disguise | `tests/story/missions.test.ts` |
| **The city's place is the same on every planet.** It was chosen for 5150. Elsewhere the coast decides how much city there is | `src/world/chart.ts`, `site.ts` |
| **Medals are kept by course, not by planet.** The best time of any planet stands for all of them, and all medal times were measured on 5150 | `src/ui/progress.ts` |
| **Skill pays less than it should.** The skilled bot was to be 1.8 times as fast as the masher and is 1.0 to 1.3 times | `tests/sim/bots.test.ts`, marked as failing |
| **The Summit with two hands** takes twice as long as with the stick, whose car climbs walls. Its medals are the stick's, so with two hands the bronze is a feat | `src/modes/challenges.ts` |
| **The first visit is heavy.** Playing needs 1.9 MB of code (compressed) and brings 4 MB of sounds after it; the copy for playing offline adds little to that, waits until the city stands and fetches nothing twice. Measured on 23 December: 9.4 MB in 53 files, 10.5 MB with the copy. Nobody has tried it on a slow line | `src/app/index.ts`, `scripts/sw-template.js` |
| **Code without a game:** the first hero, a person with a scarf, is still there for its sandbox scenes | `src/character/view.ts` and what it uses |

### 11.4 Added by hand

This list is the orchestrator's: what they know to be unverified or weak and the code does not say. Newest
first, with a date.

<!-- ORCHESTRATOR: add your entries here. Nothing else in this document has to change for it. -->

- **23 December: no phone and no graphics card has run it.** Every picture and every number in these
  documents comes from software WebGL in a headless browser. The budgets count triangles, draws, memory
  and script time; that they add up to 60 frames a second on an iPhone is a calculation. So is sound on
  an iPhone (the silent switch, the first touch, a call coming in). An hour with a phone comes first.
- **23 December: nobody has listened to it.** Levels, spectra and lengths were measured, and a speech
  recogniser heard all 309 recorded lines (`tools/voice/listen.py`): the words are right, 274 of them to the
  letter and the rest but for spelling, names and accents, after six had been made again. Whether they are
  *funny*, and whether a high five is satisfying, is for an ear: that one first, then the arms coming out,
  the title's sting, the Moon's voice, the giant five, the fireworks, the brass and the kazoo in the
  trailer, and the lines `ticket.those`, `disguiseRadio.goOn` and `moon.bumper`.
- **23 December: a full square is over its budget.** The largest crowd is 271,000 triangles where 150,000
  were planned, and takes 0.85 to 1.7 ms of script a frame where 0.8 were. It is the last crowd of the
  finale and of a street party, not of an ordinary street.
- **23 December: the countryside's nearest trees are drawn with all their leaves in the shadow squares** at
  the city's edge: 141,000 to 187,000 triangles that nobody would miss.
- **23 December: some bystanders are only heard.** In `arms`, `hat`, and the street's dance and queue, a line
  may come from somebody who is not in the picture.
- **23 December: the northern lights** are painted and tested, and no weather ever asks for them.
- **23 December: motion blur knows how the camera moves**, not how things move. A passing car is sharp.
