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
| `aim.ts` | `AimAssist`: the anchor each hand fires at (DESIGN §5) |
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

### Camera

`rig.update(dt, prev, cur, alpha, events)` once per render frame returns a `CameraPose` (position,
target, up with the bank roll, vertical fov). `rig.startDiveIn(fromPose, seconds)` flies from the
menu's orbit pose to the chase pose along a great circle (the radius drops late, so the path curves
over the planet). The numbers are in `CAMERA` (camera.ts): 6.5–9 m back, 1.5–2.5 m up, fov 62–80°,
critically damped springs for yaw, pitch and speed, 6° bank, kicks on perfect releases and
slingshots, wall avoidance that climbs over the hero or slides in (never inside a wall, never a
pop; trees and furniture are passed through), trauma shake. It frames the hero, not the anchors
(DESIGN §8). `node tools/camera/jank.mjs` measures its smoothness behind the bots on the real city;
`node tools/camera/shots.mjs` takes frame sequences of five moves in the real game.

### Sandbox, bots and benchmark

- `?scene=movement` (src/sandbox/scenes/movement.ts): the stand-in world, a capsule hero, lines,
  cyan/magenta anchor markers, a HUD and the rig. `&debug` opens a lil-gui panel on the live tuning;
  `&bot=masher|skilled`, `&assist=…`, `&start=x,z,h,headingDeg,speed`. Harness hooks: `press`,
  `release`, `advance(seconds)` (deterministic), `assist`, `snapshot`, `bot`, `spawn`, `spawnRoof`.
- `node tools/bots/run.mjs [--seconds 180] [--assist all] [--seeds 1,2,3]`: bot metrics against the
  targets. `node tools/bots/bench.mjs`: CPU cost per step, per 60 fps frame and per aim update.

## The step (DESIGN §15.5 order)

input due this step → timers and buffered presses → lines in flight (attach: length, carry, zip)
→ hold to turn, the carry, the release boost → forces (gravity, quadratic drag, soft catch,
slingshot elastic, pump, steering, running, wall-run) → integrate → line constraints (slack
take-up and pay-out, reel, position projection, radial velocity, energy guard) →
collision (sweep ray, sphere push-out, low-ledge vault, legs on ground/roofs) → contacts become
modes (landing/roll, wall-run, head-on bounce or run-up, water, roof-edge leap, slingshot release)
→ heading and mode → flow, near misses, footsteps → swing-angle history → aim (30 Hz per hand,
interleaved) → snapshot.

Swing angle θ is the line's angle from straight down, positive while rising: lines hang to the side
as well as ahead, so the swing is a spherical pendulum and this is the measure whose minimum is the
bottom of the arc. A double swing reports the angle about the bar between its two pivots.

## Assists and rules beyond DESIGN's list

All are named values in `tuning.ts`, so they can be tuned or switched off:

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
- **Straight swings** (`pivotShift` = 1). Anchors sit on the facades, 15–17 m to the side of a hero
  in a 30 m avenue: as a pendulum that turns the path 35–50° by the sweet spot and the hero meets the
  facade right after letting go. The swing's pivot is the anchor moved sideways over the hero's line
  of travel; the line is still drawn to the anchor.
- **Hold to turn** (`turnDelay`, `turnRamp`, `turnRadius`, `turnAccel`). A lone line held past
  `turnDelay` curves the swing toward its side, keeping the speed; the pivot is placed over the new
  direction of travel as it turns. The turn takes the tightest circle whose next quarter is clear
  (rays along the arc, a few times a second) and waits, straight, while none is. `node
  tools/bots/corners.mjs` measures it on the real city: going straight down avenues, and turning
  into side streets from several press points.
- **Double swings run straight.** The second line of a double swing balances the two pivots (same
  distance ahead, same height), and the aim pairs it with the first anchor, so "hold both" is a
  straight swing through the gap (DESIGN §3.6) even when the anchors are lopsided.
- **One boost per double swing.** Letting go of one line while the other has been on for the
  minimum swing time is the middle of a swing: no boost, no flow.
- **Flow decay grows with the meter** (`flowDecayPerPoint`): random swinging settles near level 1;
  level 3 takes a steady supply of perfect releases, slingshots and near misses.
- **Aim scoring** adds two penalties to DESIGN §5's terms: surfaces facing the hero's travel (the
  next corner building's cross-street face catches the swing head-on) and the wall the hero is
  already up against. Rays leave from the shoulders; anchors closer than 6 m are not offered.
- **Zips pull to, not by.** A zip sets the speed toward the anchor to at least 14 m/s (half within
  0.8 s of the last zip) and adds the lift; it does not stack on a reel-in.
- A press cancels a guided perch zip or a running slingshot; presses during a stumble fire when it
  ends if the finger is still down; a freshly spawned hero stands still until the first press.

### Starting values changed from DESIGN §3.9 (to report to the design)

| | DESIGN | now | why |
| --- | --- | --- | --- |
| ideal-line elevation when fast | 50° | 40° (slow/low still 65°) | a swing released at 40° then ends at the height it started; at 50° every cycle climbed and paid for it in speed |

Every other number in DESIGN's table is as given, on all three profiles.

## Contract requests

None open. The M2 requests (`PlayerSnapshot.altitude`, `gaitPhase`, `perfectStreak`, `supported`;
a `leap` event) were applied in M3. The world queries' per-call garbage (M5 review) is the
performance work's to remove.
