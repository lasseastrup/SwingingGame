# `src/sim`: movement, aim assist and camera (workstream D)

The movement simulation of DESIGN §2–§8 and §15.5. Engine-free: no DOM, no Three.js rendering
classes. It runs the same in the browser, in the Node tests (`tests/sim/`) and in the bots
(`tools/bots/`). Everything is in planet-local metres (`contracts/world.ts`); "up" is away from the
planet's centre wherever the hero is.

```ts
import { CameraRig, Simulation } from './sim';
```

| File | What |
| --- | --- |
| `simulation.ts` | `Simulation`: the fixed 120 Hz step, input timing, aim scheduling, snapshots, events |
| `player.ts` | `Player`: the hero's state machine and physics step (lines, assists, collision, flow) |
| `rope.ts` | `Rope`: one hand's line (flight, length, soft catch, reel-in, slingshot elastic) |
| `swing.ts` | `StickSwing`: the stick's swing, a pendulum with an arm that gives (DESIGN §3.2) |
| `reach.ts` | `StickAim`: what the stick's next line takes hold of, by swinging the best few in its head (DESIGN §5.2) |
| `corners.ts` | `SideStreet`: the near corner of the next street to one side, for a turn |
| `haul.ts` | `HaulFinder` and `HaulPath`: the way up a house, or to what is marked, and the car along it (DESIGN §3.12) |
| `road.ts` | `RoadSteer`: what the thumb means while the car is on the road, and pulled back anywhere (DESIGN §3.10) |
| `aim.ts` | `AimAssist`: the anchor each of two hands fires at (DESIGN §5.1) |
| `camera.ts` | `CameraRig`: the chase camera (DESIGN §8), engine-free |
| `tuning.ts` | `Tuning`: every number, per assist profile, as data (DESIGN §3.9) |
| `bots.ts` | masher and skilled bots, courses, `runBot` metrics (DESIGN §6) |
| `vec.ts` | allocation-free `{x, y, z}` helpers |

## Driving it from the app

```ts
const sim = new Simulation(world.query, { assist: settings.assist, spawn: { position, heading } });
const rig = new CameraRig(world.query);
rig.applySettings(settings);
rig.reset(sim.snapshot);                 // after any spawn or teleport

function frame(dt: number): void {       // once per render frame
  const input = inputController.poll();  // InputFrame: held state + time-stamped presses/releases
  if (input.pause) { pause(); return; }
  sim.update(input, performance.now());  // runs 0..n fixed steps up to now
  for (const e of sim.events) {          // what happened in those steps (reused list)
    character.onEvent(e); effects.onEvent(e); audio.onEvent(e);
  }
  character.update(sim.previous, sim.snapshot, sim.alpha, dt);
  const pose = rig.update(dt, sim.previous, sim.snapshot, sim.alpha, sim.events);
  camera.position.copy(pose.position); camera.up.copy(pose.up);
  camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
  camera.fov = pose.fov; camera.updateProjectionMatrix();
}
```

- **Input timing (DESIGN §2.2).** `update(input, nowMs)` takes the input clock (`performance.now()`,
  the same clock as the events' `time`). Each press and release is applied at the start of the step
  whose interval contains its timestamp, and the player sees the exact time (taps, the slingshot's
  "together", buffering and the release angle use it). A release that arrives after its step has
  run is judged on the swing angle recorded at that moment (16 steps of history). The first
  `update` syncs the clocks; after a long pause call `sim.syncClock(performance.now())` (or let the
  0.25 s catch-up clamp drop the gap).
- **Interpolation.** `sim.previous` and `sim.snapshot` are the states one step apart; render between
  them with `sim.alpha` ∈ [0, 1). Both are reused objects: copy with `copyPlayerSnapshot` to keep one.
- **Events.** `sim.events` is cleared by `update` and appended by each step; `step()` (bots, tests)
  appends without clearing (`clearEvents()`). Event objects are fresh per event (a few a second), so
  holding on to one is safe.
- **Settings.** `sim.applySettings(s)` switches the assist profile; `rig.applySettings(s)` reads camera
  shake and reduce motion. `sim.setAssist(level)` overwrites `sim.tuning` in place (anything bound to
  it, like the debug panel, stays bound); `sim.setTuning(t)` swaps the object.
- **Spawning.** `sim.spawn(position, heading)` puts the hero (centre of mass) there at rest. A hero
  spawned on the ground stands still until the first press, then runs automatically.
- **Extras.** `sim.extras` carries what the snapshot contract lacks (altitude, gait phase, perfect
  streak, dive time, feet on a surface); see the contract requests below.
- **Determinism.** No clocks, no `Math.random`. A run is a function of world, spawn, tuning and the
  input events' simulation times, whatever the frame timing (`tests/sim/determinism.test.ts`), so a
  ghost is its input recording.

### The stick and the action button (DESIGN §2.4)

`sim.setControls('stick')` switches from the two hands to the stick scheme. Each frame the shell
gives the stick as a planet-local direction (`sim.setStick(dir, amount)`: the shell turns the
screen's stick by the camera; only its part along the ground counts) and queues the action
button's presses and releases (`input.actions`, or `sim.pushAction`), timed like a hand's. The
player turns these into the hands' machinery: a press picks a hand (`nextHand`: the stick's side, or
the other one from last time) and presses it; on the ground it jumps first (`stickJump`) and fires a
line only if the button is still held a tap later. From there the two schemes share the state
machine, the collisions and the tricks, and part ways in what a line does:

- **On a line** `StickSwing` has the car: `steer` (before the forces: which side the pull comes from,
  the lean, the walls beside it, winding in), `forces` (drawing in, leaning, working itself up) and
  `hold` (after the step: the line's pull, which turns the speed and never eats it). `hold` stops at
  `pullMax`, so what is caught too late draws the line out. None of the "assists and rules" below act
  on it: no carry, no moved pivot, no street steering, no hold to turn.
- **The aim** is `StickAim`, with the same `StickSwing` in its head on a `ghost` of the car. Whatever
  is changed in `swing.ts` the aim knows of at once.
- **A start** (`start` in `reach.ts`: slower than `SWINGING` along the ground, and room ahead) is judged by how far it
  gets the car along the way wanted; there is no arc to speak of yet.
- **A turn** begins when the stick is more than `stickTurn` off the travel (`StickSwing.turns`; later for a slow car on a
  line, and for a thumb that means the street the car is in, which it is only flying across askew). `handOverHand` lets
  go of a line on the other side then, and `reachOn` reaches out at once, whether the thumb went over while an arm still
  held or in mid-flight (`turnsInFlight`). An arm on the right side changes its grip when the next hold would be better
  by `stickGrip`: while the thumb is over, `updateAim` has the aim swing the line that holds as well
  (`StickAim.worthOf`), and leaves the difference to what it would reach for in `player.better`.
- **Back** is further off than `BACK` (`swing.ts`): a turn as well, for which `StickAim.behind` looks behind the car. Either
  arm will do, all of the pull counts, and a line that holds gives way to a better one by `stickGrip`, too; without one the
  car swings back on the line it has.
- **A ring to go through** is `sim.setThrough(ring | null)`: the shell gives it the next ring of a course
  (`ChallengeMode.through`) every frame. `swing.ts` takes the line through it for the middle of the street, `reach.ts`
  counts swings that thread it (`aimThrough`), and `flight` in `player.ts` says whether the arm should wait.
- **What counts as worth it** differs. `refresh` finds the marker's anchor, and only one with `WORTH` is offered;
  a press without a marker (`handNow`) asks again with `WORTH_PRESSED`, and gets whatever there is.
- **Held**, `handOverHand` changes arms: `holdEnd` is where one lets go by itself (`armEnd`: sooner in a slow
  swing), `holdSweet` the stretch before it in which the player does better, or `sweetTime` seconds of it if that is
  more (`sweetFrom`, and the rope remembers what the light said), `holdFall` and `holdDrop` how fast the car falls
  before the next arm goes out; at once if it is low and will still be low in a moment (`LOW_FLIGHT`, `LOW_SOON`: a car
  climbing steeply is flying, however low it is). An arm that let go by itself is only told a blink later (`LATE`), in
  case the thumb was about to. `reachOn` begins again after everything that is not a swing: a press that
  found nothing, a wall, a landing (`holdRest` after it, and every landing has its own).
- **In the air** `stickSteer` nudges (`airPush`, `airSpeed`). **A tap** is `pull`/`pullStep` (`zip*`).
- **A wall** is `takeWall`, `rideWall` and `wallSteer` (`wall*`): a ramp that turns the speed the way the thumb
  points on it (`wayOnWall`) and adds none. The wheels are held to it at the distance `rideWall` measures,
  `feelAhead` lifts them over what stands out (`LEDGES`, up to 2.2 m) before they get there, `rollRound`
  takes them round a bend with all their speed, and `rampUp` up a wall that stands across the way.
  **Climbing** is `climbs`: HAND held and the thumb at the wall, where no arm finds a hold further up (below).
  Then there is no end to it, a press is a `heave`, and `mindCorners` keeps the car on the wall. The snapshot
  says so (`climbing`), and the camera, the arms and the sound of the steps go by that.
- **Up a house** (DESIGN §3.12) is the *haul*. `lookUp` asks `HaulFinder` as often as the arms look for their hold, one
  step after them, and leaves the answer in `player.offer`; the snapshot has it as `haul`, and as the target of the next
  hand, so the marker needs to know nothing. `looksUp` says what the thumb means: a marked place (`goalMeant`), a house
  (`atHouse`), or something else after all (`inTurn`, `streetGoesOn`, `ringBelow`). `haul` starts it, `haulStep` moves the
  car along `HaulPath` instead of the forces, the line and the collisions; at its end the car has the speed of the hop
  (`overEdge`), or is on the wall (`pulledUp`), or hangs from what floats there (`hangOn`). `finder.stage` says how far
  a search got when it found nothing.
- **Marked places** are `sim.setGoals(points, count, offers)`, once a frame; the arm goes to one from up to `goalReach` off.
  What is only an `offer` (whoever has something to ask, in the free city) has to be pointed at. `findPlace` finds out what
  a mark is on: a roof (`overEdge`, over the edge in front, else one of `TURNS` round, one more at every look, so that no
  look costs much), a roof or a street further down (`down`, to one of the spots in `BY`), something that hangs in the air
  (`onto`), somebody who floats (`upTo`). Goals also stop a held HAND from throwing lines where none helps (`comesDown`,
  `landsAtGoal`), and from throwing the next one on the roof the car was going to (`arrived`, `atGoal`; `passing` is a car
  that is only on its way over).
- **What a line hangs on may move.** One that is marked, or was pulled up to (`rope.hung`), keeps hold for as long as HAND
  does. Anything else that flies past is let go of like a hold on a house, however long HAND is held.
- On the ground the car drives (`drive`, DESIGN §3.10).

Its numbers stand together in `tuning.ts` ("The stick's swing"; `haul*` for the way up). `tests/sim/haul.test.ts` and
`aloft.test.ts` hold it to getting on to roofs and to what hangs in the air. `tests/sim/swing.test.ts` holds it to
being a pendulum, to getting about with one held button, and to no wall and no tapping being a way to
make speed out of nothing; `tests/sim/stick.test.ts` plays the buttons on the stand-in grid.

### On the road

`player.ts` drives (`drive`, `driftStep`, `driveTimers`): it is given a direction and a push, turns the nose there, and
the tyres take the car along. `road.ts` works out that direction from the thumb, the camera, the nose and the streets,
and is no part of the simulation: the app's adapter (`src/app/sim.ts`) asks it once a frame, before `setStick`. In the
air it only says where the thumb points (`meant`), which is where the camera has it, unless the thumb is pulled back:
that goes on meaning what it did when it got there, until it moves on, or is at something that is marked and the car
is not on the way there any more (`setMarks`, `ring`). Bots, scripts and ghosts give `setStick` a direction of their own.
Its numbers are `ROAD`, the car's are `drive*` and `drift*` in `tuning.ts`.

What the car meets on its wheels: a wall the thumb is at is driven up (`takeWall`), along any other it goes on
(`glance`); round a trunk it swerves (`passTrunk`); through whatever has a mass it drives on (`crash`, DESIGN §3.11), and
what has none stops it (`bump`). `tests/sim/drive.test.ts` and `moving.test.ts` hold the car to all that,
`tests/sim/road.test.ts` the thumb.

### Camera

`rig.update(dt, prev, cur, alpha, events)` once per render frame returns a `CameraPose` (position,
target, up with the bank roll, vertical fov). `rig.startDiveIn(fromPose, seconds)` flies from the
menu's orbit pose to the chase pose along a great circle (the radius drops late, so the path curves
over the planet). The numbers are in `CAMERA` (camera.ts): 6.5–9 m back, 1.5–2.5 m up, fov 62–80°,
critically damped springs for yaw, pitch and speed, led by the hero's own acceleration, 7° of bank and
8° toward the line it hangs from, a view that falls back and sinks with an arc, kicks on perfect
releases and slingshots, wall avoidance that climbs over the hero or slides in (never inside a wall, never a
pop; trees and furniture are passed through), trauma shake. It frames the hero, not the anchors
(DESIGN §8). `node tools/camera/jank.mjs` measures its smoothness behind the bots on the real city;
`node tools/camera/shots.mjs` takes frame sequences of five moves in the real game.

### Sandbox, bots and benchmark

- `?scene=movement` (src/sandbox/scenes/movement.ts): the stand-in world, a capsule hero, lines,
  cyan/magenta anchor markers, a HUD and the rig. `&debug` opens a lil-gui panel on the live tuning;
  `&bot=masher|skilled`, `&assist=…`, `&start=x,z,h,headingDeg,speed`. Harness hooks: `press`,
  `release`, `advance(seconds)` (deterministic), `assist`, `snapshot`, `bot`, `spawn`, `spawnRoof`.
- `node tools/bots/run.mjs [--seconds 180] [--assist all] [--seeds 1,2,3]`: bot metrics against the
  targets. `node tools/bots/bench.mjs`: CPU cost per step, per 60 fps frame and per aim update, with both
  schemes. The stick's aim is the dear part, as it swings five lines in its head; so the ghost looks for
  the walls beside it less often than the car does (`streetEvery`).
- `node tools/bots/feel.mjs [--play street,corner,…] [--thumb plain,cue,hold]`: the stick on the real
  city with thumbs like a person's. It prints how hard the line pulls and what else shoves the car, how
  low the arcs sweep, how long the arms hold, how many corners are taken; `--draw` draws the runs from
  above and from the side, `--record` keeps them for `tools/scripts/replay.mjs`, which films them in
  the game, `--tune key=value` tries a number.
- `node tools/bots/thumb.mjs [starts,corners,turns,houses,roofs,rings]`: the same thumb a hundred times over at what goes
  wrong for a player and not for a bot. How many starts get going, how many corners are taken, houses
  climbed, marked roofs reached and rings flown through, and how soon it has turned round; it takes `--tune` as well.
- `node tools/bots/marks.mjs [--missions …] [--hand hold,tap,light,drive]`: every mission by that thumb, which goes to
  whatever is marked, with the story's robot to do what is to be done there. How soon does the car get to each mark?
  `--see "Table two"` says what it does on the way to one.
- `node tools/bots/drive.mjs [open,streets,things,traffic]`: a late and slightly askew thumb on the road, through the app's
  own adapter and camera: how much room a turn takes and what the car does after it, how many corners of the real
  streets are taken without touching a house, how near it comes to what it drives to, and what the traffic costs it
  (`--kinds` by kind of vehicle, `--why` what came between the camera and the car). `--road key=value` and
  `--tune key=value` try a number, `--late` and `--askew` a clumsier thumb.

## The step (DESIGN §15.5 order)

input due this step → timers and buffered presses → lines in flight (attach: length, carry, zip)
→ on its way up a house, one step along that path and nothing else; else
→ with the stick, the swing's steering; with two hands, hold to turn, street steering and the carry →
a tap's pull, the release boost → forces (gravity, quadratic drag, soft catch, slingshot elastic, the
swing's or the pump, steering, running, wall-run) → integrate → line constraints (slack
take-up and pay-out, reel, position projection, radial velocity, energy guard) →
collision (sweep ray, sphere push-out, up a low ledge or on to an edge if it goes there and there is room
(`vault`), legs on ground/roofs) → contacts become
modes (landing/roll, wall-run, head-on bounce or run-up, water, roof-edge leap, slingshot release)
→ heading and mode → flow, near misses, footsteps → swing-angle history → aim (30 Hz per hand, and the way
up a house, interleaved) → snapshot.

Swing angle θ is the line's angle from straight down, positive while rising: lines hang to the side
as well as ahead, so the swing is a spherical pendulum and this is the measure whose minimum is the
bottom of the arc. A double swing reports the angle about the bar between its two pivots.

## Assists and rules beyond DESIGN's list

These are the two hands' (DESIGN §3.3), except for the flow and the last two. All are named values in `tuning.ts`, so they can be tuned or switched off:

- **Swing carry** (`attachCarry`, `carryWhenRising`, `carryTime`, `carryOnset`). A line fired at an
  anchor ahead lands with the hero moving toward it: honest rope physics leaves it slack until well
  past the bottom of the arc. The speed along the line is turned into speed along the arc (total
  speed kept) over a few tenths of a second, building up over `carryOnset`; less of it when the hero
  is still climbing. The same happens when a reel-in finishes, and in a catch (below). In one step,
  as it was, it jolted by up to 9 m/s (the owner's "yanks").
- **No slack, no snap.** Lines take up their own slack as the hero moves toward the pivot, and pay
  out while the carry turns a fast fall away from it along the arc (only above `PAY_OUT_SPEED`, and
  never past the clearance limit, where the soft catch's spring takes over). A catch keeps the
  speed; the spring is left for the rare catch at the limit.
- **Gentle reel and boost** (`reelAccel`, `boostTime`). The reel builds up to its speed, and the
  release boost is pushed in over 0.15 s: neither changes the speed in one step.
- **Straight swings** (`pivotShift` = 1, `pivotLift` = 1). Anchors sit on the facades, 15–17 m to
  the side of a hero in a 30 m avenue: as a pendulum that turns the path 35–50° by the sweet spot
  and the hero meets the facade right after letting go. The swing's pivot is the anchor moved
  sideways over the hero's line of travel, then raised so the swing keeps the radius of the line
  drawn (`Rope.lift`): moved sideways alone, an anchor beside the hero became a pivot nearly
  overhead, a line a third as long that whipped a fast hero up and over (on the real city it took
  alternating swings from 18 to 24 m/s, and cut the yanks by a quarter). The line is still drawn to
  the anchor.
- **Street steering** (`streetSteer`, `streetSnap`, `streetCentre`). While a line is on and the
  hero runs within `streetSnap` of the street they are in or near (`WorldQuery.streetAt`, built from
  the layout's street lines: src/world/streets.ts), the velocity turns toward the street's
  direction at up to `streetSteer` °/s, and toward its middle (aiming at the centreline 40 m on).
  The pivots turn with it about the hero, so the line's length and the swing's phase are kept. Off
  while a held turn has its corner or is turning. Alternating hands then follows the street round
  its bends, and a turn let go early or late lines up with the nearer street. A world without
  streets (the open test world) has no steering.
- **Hold to turn** (`turnDelay`, `turnRamp`, `turnGuide`; `turnRadius`, `turnAccel`, `turnSettle`
  for the circle). A lone line held past `turnDelay` (0.6 s: shorter, and players who swing with
  one-second holds were turned at every side street) takes the next street on its side: probes
  every 4 m along the hero's line, up to 48 m ahead, find where a street off to that side crosses it
  and check that it goes on that way. The turn then steers for a point a look-ahead down the corner
  (pure pursuit along the hero's line to the crossing and on down the new street's middle), pulling
  up to 1.6 × `turnAccel`, and starts as the crossing comes within the look-ahead. Until then the
  swing hangs from over the crossing (`hangOverCorner`: the pivot turns about the hero toward it,
  keeping the line's length, as far ahead as 55° and the ground allow), so the hero swings down
  into the corner, turns at the bottom of the arc at speed, and swings up into the new street; the
  pivot stays put from there, so the release on the upswing still pays. In a street with no corner
  in reach the turn waits, and the street steers. Off the streets the turn takes the tightest
  circle (`turnRadius`, wider when fast so the pull stays under `turnAccel`) whose next quarter is
  clear, with 15 m clear past it (a quarter circle fits between an avenue's middle and its facade,
  and ends facing it), re-placing the pivot over the new direction as it turns, and settles the
  swing to the bottom of its arc between 12° and 40° turned (`turnSettle`, never unsettling while
  held): a tetherball that keeps its speed instead of climbing to a stall.
- `node tools/bots/corners.mjs` measures the steering on the real city: alternating down every
  radial in three rhythms (0.6, 0.8 and 1 s holds), and turning into side streets at 24 junctions
  from four press points, judged 50 m down the new street; `--trace` and `--only` follow one run.
- **Double swings run straight.** The second line of a double swing balances the two pivots (same
  distance ahead, same height), and the aim pairs it with the first anchor, so "hold both" is a
  straight swing through the gap (DESIGN §3.6) even when the anchors are lopsided.
- **One boost per double swing.** Letting go of one line while the other has been on for the
  minimum swing time is the middle of a swing: no boost, no flow.
- **Flow decay grows with the meter** (`flowDecayPerPoint`): random swinging settles near level 1;
  level 3 takes a steady supply of perfect releases, slingshots and near misses.
- **Aim scoring** adds two penalties to DESIGN §5's terms: surfaces facing the hero's travel (the
  next corner building's cross-street face catches the swing head-on) and the wall the hero is
  already up against. Rays leave from the shoulders. Anchors closer than the hero travels in
  `aimMinTime` (6 m at least) and anchors more than 2 m behind the hero are not offered.
- **Zips pull to, not by.** A zip sets the speed toward the anchor to at least 14 m/s (half within
  0.8 s of the last zip) and adds the lift; it does not stack on a reel-in.
- A press cancels a guided perch zip or a running slingshot; presses during a stumble fire when it
  ends if the finger is still down; a freshly spawned hero stands still until the first press.

### Starting values changed from DESIGN §3.9 (to report to the design)

| | DESIGN | now | why |
| --- | --- | --- | --- |
| ideal-line elevation when fast | 50° | 40° (slow/low still 65°) | a swing released at 40° then ends at the height it started; at 50° every cycle climbed and paid for it in speed |

Every other number in DESIGN's table is as given, on all three profiles (the table now carries the
hold-to-turn delay of 0.6 s and the street steering).

## Contract requests

None open. The M2 requests (`PlayerSnapshot.altitude`, `gaitPhase`, `perfectStreak`, `supported`;
a `leap` event) were applied in M3. The world queries' per-call garbage (M5 review) is the
performance work's to remove.
