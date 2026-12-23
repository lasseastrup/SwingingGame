# CAR WITH ARMS?: the design as built

A cartoon car with arms, late for its delivery, on a planet so small that you can see it bend. You
drive it like a kart, send an arm out of the window at a building and swing, and high-five a city that
has never seen anything like it. Landscape, a phone first; a keyboard or a gamepad on a desktop.

This document describes the game that is in the repository. It is a reference: look up the section you
need. Three things to know before you use it:

- **The code refers to these sections by number** ("DESIGN §3.4"). The numbers are fixed: add new
  sections at the end or below an existing one, and never renumber.
- **Numbers are quoted from the code** and name the file that holds them. If the two disagree, the code
  is right and this document needs a correction.
- **Why things are the way they are** is in [`VISION.md`](VISION.md): tone, promises to the player, what
  each part should feel like. [`PLAN.md`](PLAN.md) records how the game was built, how each part is
  checked and what has not been checked. [`VENDOR.md`](VENDOR.md) lists every change to the three
  generators.

| Movement | World and picture | Game | Technique |
| --- | --- | --- | --- |
| §2 Controls | §8 Camera | §1 What the game is | §15 Technical design |
| §3 Movement and tuning | §9 World | §11 Modes and courses | §16 Budgets |
| §4 Turning | §10 The hero | §12 Interface | §17 Risks |
| §5 Aim assist | §14 Effects | §19 The story and how a script runs | §18 Not in the game |
| §6 Skill and bots | §25 City life | §20 The missions, §21 the cast | |
| §7 Assist levels | §27 Light, weather, tiers | §22 Street moments | |
| §23 What the hands do | §28 The studio | §24 Fame, bolts, garage, stickers, map | |
| | §13 Sound | §26 Photographs | |

**Words used throughout.** The *hero* is the car. The game began as *Pocket Swing*, about a person who
swung on lines, and the simulation still calls an arm that holds a building a *line* or a *rope*. *HAND*
and *SLAP* are the two buttons. A *flow* is a script of the story (§19), not to be confused with the *flow
meter* (§3.8). *The chart* is the flat map of the city (§15.3).

---

## 1. What the game is

1. **One idea.** The car has arms. Everything you do is something one does with arms: swing, wave, slap,
   carry, throw, catch, hug.
2. **A story worth telling.** It opens as a commercial that goes wrong, runs through ten missions, and
   ends. The question mark in the title is part of it (§19 to §22).
3. **A city that answers.** People put their hands up, cars honk, loose things fly, billboards show what
   you just did. The better the car is known, the more it gets (§24, §25).
4. **Easy to swing, hard to master.** The aim assist picks the anchor and the assists keep a swing off the
   ground (§3.3, §5). Release timing, dives, tricks and the choice of line are what there is to get
   better at (§6).
5. **Kind.** There is no damage, no death and no way to lose something by failing. A crash is a bounce and
   dizzy headlights; a failed attempt starts again where it began.
6. **A whole world in your pocket.** The planet is 4.4 km round. Streets disappear over the horizon, and
   from high up you see all of it.
7. **Smooth on a phone.** Every tier runs the same programs with other numbers (§27.4), and nothing in a
   frame of play allocates or builds (§16).

---

## 2. Controls

There are two schemes, chosen in the settings (`controls`): **the stick** (default, §2.4) and **two
hands** (§2.1). The setting holds between missions and on the courses. During a mission the car always
has the stick (`Story.run` asks for it), because missions are written for two free hands. Everything ends
up in one `InputFrame` (`contracts/game.ts`), so the simulation cannot tell a thumb from a key or a bot.

### 2.1 Two touch zones

The first scheme the game had. The screen is split down the middle. A touch that **starts** in the left
half belongs to the left hand until it ends, wherever the finger slides; the same for the right. A second
finger on a side that is already held is ignored.

| Input | What happens |
| --- | --- |
| **Press** a side | That hand fires a line at the anchor marked on that side (§5). The tip travels at 400 m/s, about 0.1 s to a typical anchor. |
| **Hold** | The line holds and you swing from it. |
| **Release** | Let go. You keep all your momentum, and at the right moment you gain some (§3.4). |
| **Tap** (within 0.18 s) | **Zip**: a sharp pull towards the anchor (§3.5). |
| **Hold both** | Two lines, one each side: a straight swing through the gap. |
| **Press both together** (within 0.12 s) | **Slingshot** (§3.6). |

- **A swing carries you along the street; holding it turns you.** Alternating left and right goes
  straight. One side held past 0.6 s takes the next street on that side (§3.3, §4).
- **With no anchor in reach**, holding a side turns you towards it (120°/s on the ground, a lean in the
  air), and a tap on the ground side-steps 45°.
- **When there is an anchor, a press always fires.** A press that finds none shows a fizzle at the hand,
  and the marker on that side is absent beforehand.
- On the ground the car runs by itself: 9 m/s, 12 m/s after two seconds.
- There is no SLAP button on a phone in this scheme, so raised palms within reach are taken automatically
  (§23.1).

### 2.2 Input buffering and time stamps

- A press with no anchor waits **150 ms** for one while the finger stays down (`PRESS_BUFFER`,
  `src/sim/player.ts`).
- Every press and release carries the time at which the finger touched or left the glass
  (`event.timeStamp`). The simulation applies it in the 1/120 s step it belongs to. A release that arrives
  after its step has run is judged on the swing angle recorded at that moment (16 steps of history).
- When the window loses the focus or the page is hidden, everything is let go; hiding the page also pauses
  the game.

### 2.3 Keyboard, mouse and gamepad

| | The stick | Two hands |
| --- | --- | --- |
| Steer / hands | WASD or arrow keys | ← or A: left hand; → or D: right hand |
| HAND | Space, Enter or J | (the hands are the lines) |
| SLAP | Shift, K or E | Space, Shift, K or E |
| Pause | P or Esc | P or Esc |
| Mouse | counts as one more finger | counts as one more finger |
| Gamepad | left stick or d-pad; A or a trigger is HAND; X, B or a shoulder is SLAP; Start pauses | the triggers are the hands; A slaps; Start pauses |

The interface shows the glyphs of whatever was used last (`InputDeviceKind`), and every menu can be used
with keys or a pad alone.

### 2.4 The stick and the two buttons

| Input | On the ground | In the air |
| --- | --- | --- |
| **Stick** (left half; its base appears under the thumb, 52 px of travel, and follows the thumb beyond) | drives where it points, as the camera sees it (§3.10) | on a line: turns the swing; otherwise bends the flight a little |
| **HAND** (right half) | tap: hop. Hold: hop, throw an arm at the marked anchor and swing | hold: grab and swing. Tap: zip. On a wall: jump off. From a perch: leap |
| **SLAP** (right half, further in) | tap: slap or high-five the best thing near, or honk. Hold: both arms out | tap or hold: a trick chosen by the stick (§23.3) |

- A touch in the right half means the button whose centre is nearer, so a thumb that misses the drawing
  still hits. Two fingers hold both.
- **The arm goes where the stick says.** Pushed to one side, that side's arm goes; pushed ahead or left
  centred, the arms take turns.
- **The stick steers a swing.** Within 12° of the way, or centred, the swing follows the street (§3.3).
  Further off, it turns towards the stick; past 40° it takes the next street that way when there is one.
- In free air the travel turns by at most 45°/s, and less the faster the car flies (15 m/s² at most).

---

## 3. Movement

The simulation is `src/sim/`, described part by part in [its README](../src/sim/README.md). Every number
below is a named value in `src/sim/tuning.ts`.

### 3.1 The model

The hero is a point mass with a collision sphere of 0.45 m, its centre 1 m above whatever it stands on,
stepped at a fixed **120 Hz**; the picture interpolates between two steps.

- **Gravity points at the planet's centre** and is constant: 20 m/s² on Standard. The story scales it
  (`setGravity`: 0.6 in CAR WITH COW?, down to 0.33 on the way to the Moon, 0.42 on it).
- **Air drag** is quadratic, set so that free fall ends at 55 m/s. A dive has 45 % of it.
- The car is a point mass with a pose: what tumbles in a trick is the picture. The point flies on.

### 3.2 The line

A line is an anchor point on something solid, or on something that moves, and a length.

- **Inextensible.** Beyond its length the hero is put back on the sphere and the outward part of the
  velocity is removed.
- **No slack, no snap.** Moving towards the anchor, the line takes up its own slack. A fast fall away from
  it pays line out while the speed is turned along the arc. Only at the clearance limit does a short
  spring (0.15 s, 8 % of stretch) catch the rest.
- **The carry.** The speed along a line that lands is turned into speed along the arc over a few tenths of
  a second, the total kept.
- **Reel-in.** If the chosen length is shorter than the distance, the line reels in at up to 20 m/s, built
  up at 60 m/s². The shortest line is 5 m.
- **Round corners.** A line neither breaks nor wraps when the swing carries it through a building's corner.
- **On moving things.** An anchor on a bus, a boat, the blimp or a balloon moves with it (§25.1).

### 3.3 Swing assists

- **Straight swings.** The swing hangs from a pivot over your line of travel, not from the facade the
  anchor is on, and keeps the radius of the line drawn. The line is still drawn to the anchor.
- **Street steering.** Swinging within 45° of the street you are in, the swing turns to run along it (up to
  40°/s) and a little towards its middle.
- **Hold to turn.** A lone line held past 0.6 s takes the next street on its side within 48 m: the swing
  hangs from over the crossing, goes down into the corner, round it, and up into the new street. Away from
  streets it takes the tightest circle that is clear of walls (10 m, wider when fast).
- **Ground clearance.** The length is capped so that the bottom of the arc stays 2.5 m above the ground.
- **Pump.** Below the anchor and moving, the swing gets a push along its travel: 6 m/s² at the bottom,
  fading out over the last 12 m/s below the soft cap of 45 m/s.
- **Lift-off.** A line fired from the ground jumps (6 m/s with the hands, 8 m/s with the stick) and reels
  in, so the swing starts in the air.

### 3.4 Release

- The **swing angle** θ is the angle of the line from straight down, positive once past the bottom and
  rising.
- Letting go while rising with θ inside the **window** (25° to 55°) adds up to 6 m/s along the travel,
  pushed in over 0.15 s. The **perfect** part is 34° to 46°: a chime, one step higher for each perfect in a
  row, and a large step on the flow meter.
- Early is low and turns tighter; late trades speed for height. Neither is punished beyond the missing
  boost.
- A swing has to last 0.35 s to earn anything, so mashing does not pay.

### 3.5 Zip and perch

A tap pulls towards the anchor at 14 m/s, plus 4 m/s up, and lets go. A second zip within 0.8 s has half
the strength. A zip to an anchor within 12 m of a roof's edge ends **perched** on it; from a perch, a press
is a leap (11 m/s forward, 8 m/s up) with a swing in it.

### 3.6 Double swing and slingshot

- **Hold both**, pressed more than 0.12 s apart: a straight and steady swing through the gap between the
  two anchors.
- **Press both** within 0.12 s: both lines go elastic and fling the car through the gap, at up to 58 m/s,
  then let go. The cooldown is 3 s. Only the two-hands scheme can do this: the stick has one HAND button.

### 3.7 Ground, roofs, walls, water

- **Ledges** up to 1.1 m high are driven over. Driving off a roof is a leap that keeps the speed.
- **Walls.** A wall met at less than 60° is a **wall-run** for up to 1.5 s at 30 % of gravity; a press
  jumps off it (9 m/s out, 7 m/s up). Head-on it is a bounce and a stumble of 0.5 s; on Relaxed the car
  drives up it instead.
- **Landing.** Above 18 m/s downwards it is a roll that keeps 85 % of the speed.
- **Diving.** No line, faster than 15 m/s and more than 35° down: less drag. A line caught after at least
  0.6 s of dive starts with a bonus of 5 m/s.
- **Water** carries the car: it skims with spray and slows to 6 m/s. There is always a shore.

### 3.8 Flow

A meter from 0 to 100 for skilled movement. At 30, 60 and 90 it reaches levels 1 to 3; each level raises
the soft cap and the release boost by 10 % and adds a layer to the music (§13.2).

| Gain | |
| --- | --- |
| Swing that ends in the air | 8 |
| Perfect release | 15 |
| Slingshot | 12 |
| Near miss (1.5 m from a wall above 25 m/s) | 10 |
| Trick landed | 9 |
| Zip | 5 |

It drains at 3 a second in the air and 12 on the ground, faster the fuller it is, and standing still for a
second empties it (never on Relaxed). It is not the *chain* (§23.6), which pays fans.

### 3.9 Tuning

`TUNING_PROFILES` in `src/sim/tuning.ts` holds one table per assist level. Where they differ:

| | Relaxed | Standard | Pro |
| --- | --- | --- | --- |
| Gravity (m/s²) | 18 | 20 | 22 |
| Terminal speed (m/s) | 50 | 55 | 60 |
| Pump (m/s²) | 9 | 6 | 4 |
| Swing soft cap (m/s) | 38 | 45 | 55 |
| Release boost, most (m/s) | 5 | 6 | 9 |
| Release window (perfect) | 15°–65° (30°–50°) | 25°–55° (34°–46°) | 32°–48° (38°–42°) |
| Boost for any rising release | 35 % | none | none |
| Ground clearance (m) | 4 | 2.5 | 1 |
| Aim cone, half-angle | 50° | 38° | 30° |
| Air steering (m/s²) | 5 | 3 | 2 |
| Street steering | 60°/s within 45° | 40°/s within 45° | 25°/s within 30° |
| Trick landing, off the wheels by | 115° | 75° | 50° |
| Head-on wall | drives up it | bounces | bounces |
| Flow on the ground | drains at 5 a second | 12 | 12 |

`?scene=movement&debug` opens a panel on the live table. After changing a number, run the bots
(`node tools/bots/run.mjs`, `node tools/scripts/realbots.mjs`) and set the medals again (§11.2).

### 3.10 Driving

With the stick the car drives like a kart (`drive*`, `drift*`, `boost*` in the tuning table).

- **Throttle.** The stick's push is the throttle: 21 m/s flat out, reached in a little over a second. Let
  go and it rolls to a stop.
- **Steering.** The nose turns towards the stick at up to 115°/s, and the tyres grip, so the car goes where
  its nose points a moment later.
- **Drifting.** Pushed 55° or more off the nose above 11 m/s, the car slides: the nose turns a quarter
  faster and the tyres hold far less.
- **Mini-turbo.** A drift charges: blue after 0.55 s, orange after 1.2 s, purple after 2 s. When the nose
  has come round to the stick, or the stick is let go, it fires 0.5, 0.9 or 1.4 s of boost to 29 m/s. A
  drift that ends in a line, on a wall, in the air or at a crawl gives nothing.
- **Tricks** pay in the same coin: 1, 2 or 3 whole turns landed on the wheels are 0.4, 0.8 or 1.3 s of
  boost (§23.3).

---

## 4. Turning, in practice

- **Corners.** Hold the inside arm 25 to 40 m before the junction. The swing goes down into the corner and
  comes out in the middle of the side street, ready for a release on the upswing. Pressed at the corner it
  comes too late. With the stick, push it past 40° to the side instead of holding longer.
- **Holding on** takes the next street, and the next. Away from streets the car circles a tree or a plaza.
- **Straight on.** Alternating arms follow the street round its bends. A turn let go halfway lines up with
  whichever street is nearer.
- **On wheels** a hard push and a drift take a corner faster than braking does.

`node tools/bots/corners.mjs` measures this on the real city: how well alternating keeps to each radial
avenue, and how often a held arm comes out cleanly in the side street, from four press points at 24
junctions.

---

## 5. Aim assist: choosing anchors

Nobody aims. Each hand always has a current anchor, recomputed 30 times a second and drawn in the world as
a marker. What you see is what you get.

**Frame.** Up is away from the planet's centre. Forward is the horizontal velocity, or the heading below
3 m/s. **The ideal line** leaves the car to the hand's side of forward (40° when fast, 62° when slow),
above the horizon (40° fast, 65° slow or low), and is 18 to 45 m long, longer with speed.

**Candidates** (`src/sim/aim.ts`) are a fan of 25 rays round the ideal line, out to 70 m, and the anchor
features near the hero: corners of roofs and ledges, tips of spires, cranes, tanks, trees and moving
things.

| Term | Weight |
| --- | --- |
| How close the direction is to the ideal line | 1 |
| How close the distance is to the ideal one | 0.6 |
| Height above the hero (at least 2 m) | 0.4 |
| Whether the swing would clear the ground | 0.4 |
| Bonus: a corner the heading points past on that side | 0.15 |
| Bonus: the current anchor, so markers do not flicker | 0.12 |
| Bonus: something that moves | 0.35 |
| Penalty: a wall that faces the travel | up to 0.8 |
| Penalty: the wall the hero is already up against | up to 0.6 |

The best four are then checked with a line of sight and a ray along the first part of the arc.

**Never offered:** anchors on the wrong side of the hero, more than 2 m behind it, nearer than 0.45 s of
travel (at least 6 m), the ground, the sea and open terrain. Trees in the parks and in the countryside are
anchors.

---

## 6. Skill, and the bots that measure it

In the order players tend to find them: alternating arms in rhythm; releasing in the window every time;
diving and catching the swing low; taking corners without slowing; a zip to save a bad line; tricks between
two swings; drifts that end in a swing; a line round the whole city.

Bots play the simulation without a screen. They are how movement is tuned, and the tests hold them to it:

| Bot | Where | What it is for |
| --- | --- | --- |
| *Masher* | `src/sim/bots.ts` | Random sides for random times. It must average at least 15 m/s and spend less than 30 % of its time on the ground, on every assist level. |
| *Skilled* | `src/sim/bots.ts` | Releases in the window, picks sides towards a waypoint. It must follow the course and be no slower than the masher (5 % of slack). |
| *Planner* | `src/modes/bot/` | Thinks ahead by simulating its moves. It drives every course with both control schemes, sets the medal times and picks the daily courses (§11). |
| *Robot* | `src/story/robot.ts` | Plays the story when nobody else does (§19.9). |

**One target is not met.** The skilled bot was meant to be 1.8 times as fast as the masher. On the
stand-in world it is 1.0 to 1.3 times as fast. `tests/sim/bots.test.ts` keeps the target as a test that is
expected to fail, so that the day it is met is noticed.

---

## 7. Assist levels and accessibility

**Swing assist** (Settings → Driving) is Relaxed, Standard or Pro; §3.9 has the numbers. It also sets how
exact a high five must be: perfect within 0.15, 0.10 or 0.065 s (§23.1).

| Setting | Default | What it does |
| --- | --- | --- |
| Swing assist | Standard | the tuning table, and timing |
| Show what a hand would grab | on | the anchor markers |
| Subtitles | on | every spoken line, with its speaker |
| Camera shake | on | knocks and landings |
| Reduce motion | off | the camera keeps 40 % of its roll and half its shake and does not kick; fewer speed lines and particles; the interface fades instead of moving (there the system's own setting counts too) |
| Music, effects, voices | 80 %, 90 %, 100 % | three volumes |

- The two hands differ in shape as well as in colour (cyan left, magenta right).
- Nothing is lost by failing, and scenes can be skipped.
- Every text in the menus is checked for a contrast of at least 4.5 : 1
  (`tests/ui/harness/contrast.mjs`).

---

## 8. Camera

There is no camera control, so the rig (`src/sim/camera.ts`) has to be right on its own. It frames the
hero, never the anchors.

| | |
| --- | --- |
| Place | behind the travel, 6.5 m (9 m at 45 m/s) and 1.5 to 2.5 m up |
| Field of view | 62° at rest, 80° at 45 m/s; 4° of kick on a perfect release, 7° on a slingshot |
| Look-ahead | 0.3 s of travel, at most 10 m |
| Follows | critically damped springs: yaw 4 rad/s, pitch 1.6 (3 in a dive), speed 2 |
| Looks down | 0.8° for each m/s of fall, at most 35° (8° up) |
| Banks | up to 6° into a turn |
| Shakes | at most 0.35 m and 2.5° |

- **Never inside a wall.** Rays look where the camera is, where a fall will take it in 0.4 s and where a
  turn will in 0.12 s. With no room behind, it climbs over the hero (25° or 50°, at most 70° down);
  otherwise it slides in along the line of sight and comes back out more slowly. Trees, lamps and other
  furniture it passes through.
- **Narrow screens.** Views narrower than 3 : 2 widen the field of view to keep what a 3 : 2 screen shows
  across (`fitFov` in `src/app/world.ts`).
- **The dive** (`startDiveIn`) flies from orbit to the chase pose along a great circle in 2.8 s; the height
  drops late, so the path curves over the planet.
- **The story's camera** (`src/story/camera.ts`) takes over during scenes: a shot is a function of time
  (`around`, `beside`, `dolly`) and is moved out of houses before it is shown (§19.7).
- `node tools/camera/jank.mjs` measures how smooth the rig is behind the bots on the real city.

---

## 9. World

The world is made by the three generators the game is built on: the planet by **Tiny Planet**,
the street network by **Spline-road-mesh**, the buildings by **BuildingInterior** (Storey). The game
adds the layout that ties them together: where the city goes, where the streets run and which
building stands on which lot.

### 9.1 The planet

- Generated from Tiny Planet's **Pocket** preset: one or two continents, big soft hills, oceans,
  forests and puffy clouds. New planets reuse the preset with a new seed.
- **The city's ground sits 700 m from the centre.** That is the scale where the curvature is always
  in view and the whole planet is a few minutes round:

  | | |
  | --- | --- |
  | Circumference | 4.4 km: about 2.5 minutes round at 30 m/s |
  | Horizon, standing / 30 m up / 100 m up | 50 m / 205 m / 375 m |
  | Ground drop | 7 m per 100 m |
  | Tallest building against the radius | about a quarter |
  | Orbital speed | 83 m/s, well beyond anything a swing reaches |

- Pocket is a diorama: at human scale its trees would be 39 m tall and its clouds would sit among
  the towers. The game overrides these from the outside, with no new art:
  - props scaled to human size (trees about 10 m);
  - clouds lifted above the tallest towers (250–300 m);
  - the atmosphere thickened so you cannot swing out of the sky;
  - villages kept to the countryside;
  - the generator's procedural city-light speckles off, because the real city has lights.
- The planet stops spinning: the game places the sun itself (§9.7).

### 9.2 One city on the coast

The city is **one round city on the coast of the planet's main continent**, about a kilometre
across. The rest of the planet is nature: forests, hills, lakes and the sea.

- **Where.** On the default planet its centre is at 21° N, 72° W: low land, with the sea along its
  north-western side. `tools/city/site.mjs` chose it by scoring sites on the natural terrain: a dry
  core, one stretch of sea along the edge, as little hill to cut away as possible.
- **Its outline** is a blob about 520 m in radius, a little different in every direction. Where the
  sea is nearer, the city stops at the shore and its outer road runs along the quays: about two
  fifths of its edge. Inland it stops at the foot of the hills. It never comes closer to the centre
  than 330 m: lakes and inlets inside it are filled in.
- **The ground.** Inside the outline the terrain is flattened to one level, 4.6 m above the sea.
  Beyond it a ramp blends back into the natural terrain: about 80 m long inland, as a slope up into
  the hills or down into a valley, and about 15 m at the shore, as a bank down into the water.
- **From orbit** the planet reads as a green and blue world with one city on its shore.
- **The map.** The city is laid out flat (the *chart*: origin at the city's centre, x east, z south,
  y up) and mapped onto the sphere by a stereographic projection centred on the city. It is
  conformal, so junctions and footprints keep their shapes; lengths are 1.03× at the centre and
  fall to 0.88× at the farthest edge. Roads are bent onto the sphere vertex by vertex; buildings are placed
  whole (§15.3).

### 9.3 Street plan

Like a real city that grew outward from its old centre, a few long roads tie it together, and the
neighbourhoods between them each have their own grid.

- **The Ring**, a boulevard with a planted median, circles downtown about 180 m from the centre.
- **Radial avenues** run from the Ring's eight corners out to the edge, none quite regular.
- **The Shore Road and the Edge Road** close the city: along the quays on the sea side, along the
  city's limit inland. Every street ends on another road in a tee: no dead ends.
- **Neighbourhood grids.** Each cell between those roads is cut into blocks by streets on a grid of
  its own, 76–120 m apart depending on the district and turned to suit the cell: the biggest piece
  first, across its longer side, then the pieces that leaves, until every piece is about a block.
  So the street direction changes from one neighbourhood to the next; where a grid meets the Ring
  or a radial at an angle, its triangular blocks hold flatiron buildings; and where streets from two
  neighbourhoods meet a radial at nearly the same place, they join into one crossing. No street
  meets another road at less than 38°.
- Road classes: **avenue** (two lanes each way, wide sidewalks), **street** (one lane each way), the
  **Ring** (two each way, a planted median) and the old town's narrow **lane**.
- The road generator makes the junctions, kerbs, sidewalks, crossings and lane markings. Street
  canyons are 16–30 m from facade to facade: wide enough to see down, narrow enough to swing across.

### 9.4 Districts

The districts follow the rings and the shore:

| District | Where | Buildings | Height | Swinging |
| --- | --- | --- | --- | --- |
| **Downtown** | inside the Ring | glass and concrete towers with setbacks, round the Needle (about 180 m to the tip of its spire) | 60–150 m | fast, high, long drops |
| **Midtown** | round the Ring, inland | office blocks, mixed facades | 25–80 m | the all-rounder |
| **Old Town** | the two neighbourhoods most on the shore | three- to seven-storey houses, pitched roofs, awnings and fire escapes, narrow lanes | 9–25 m | low anchors: zips, rooftop runs, fire escapes |
| **The Park** | the inner part of an inland neighbourhood | lawns, paths and trees, ringed by tall buildings | — | tree anchors, open space, a breather |
| **Harbour** | along the shore | warehouses with shed roofs, cranes and water towers on the quays | 8–20 m, cranes 40 m | sparse anchors: plan your line |
| **Residential** | beyond about 330 m inland | five- to fourteen-storey blocks, lower toward the edge | 15–45 m | steady rhythm |

Heights fall off from the centre outward, so the skyline is a peak: downtown's towers can be seen
from anywhere in the city, and its edge is low where it meets the forest.

### 9.5 Buildings

Every lot becomes a building from the Storey generator: an outline, storeys, setbacks, a facade
style (Storey's five presets, recoloured per district), windows and storefronts, a flat, hip, gable
or shed roof, and facade details (air-conditioning units, vents, fire escapes, awnings). The game
uses exterior shells only; interiors are out of scope.

- **Three levels of detail**, as Storey already makes them:
  - *massing* far away: 20–170 triangles with windows drawn by a shader, merged into one mesh per
    city cell;
  - *shell* near: real window openings and details;
  - *full detail* for the nearest few buildings on High quality.
- **The massing doubles as the building's collision and anchor geometry.** It is the closed outer
  envelope: walls, parapets, roof.
- **Anchor features** are read off each building's data: roof and parapet corners, setback corners,
  the tops of spires and of fire-escape stacks.

### 9.6 Countryside and props

- **Beyond the city**, Tiny Planet's own props: forests chosen by climate (conifers to palms),
  rocks, villages of cottages round a chapel, puffy clouds. Trees are anchors, and the forest is
  thickest round the city, so you can swing out of the streets into the trees.
- **In the city**: street lamps along every road (lit on the night side), trees along the
  boulevard and in the park, harbour cranes and water towers as landmark anchors.
- Ambient traffic and pedestrians from the road generator's own simulations are a later addition
  (§18).

### 9.7 Day and night are places

The planet does not turn and the sun stays put, so time of day is a matter of **where** you are.
The city is at the time of day you choose; swing far enough out into the countryside and you reach
sunset, then night on the far side of the planet.

- At night, windows and street lamps light up, the hero's suit trim glows, and a cool moonlight fill
  keeps the streets readable.
- The **time of day** setting moves the sun so that the city's centre is at the chosen time. Golden
  hour is the default: the terminator is then near, and the shadows of the towers are long.

### 9.8 Finding your way

- The city is round and small enough to cross in half a minute, so you cannot get lost for long.
- Downtown's towers and the Needle stand at the centre and can be seen from everywhere; the sea
  lies on one side, the hills on the others; the Ring and the radials always lead back in.
- Landmarks visible from far off: the Needle, the harbour cranes, the park's open sky.
- Each district has its own palette, and the light changes with the time of day.
- In challenges, the next ring and an arrow toward it.

### 9.9 Scale at a glance

| | |
| --- | --- |
| Ground radius | 700 m |
| City | about 1 km across, about 0.65 km², a tenth of the planet |
| Buildings | about 350 |
| Street canyons | 16–30 m facade to facade |
| Tallest | the Needle, about 180 m |
| Hero | 1.8 m tall, runs 9–12 m/s, swings 20–45 m/s |

---

## 10. Character: the car with arms

There are no animation clips. The car's pose is computed every frame from the simulation's state,
so whatever the physics does, the car follows. (The first hero was a stylised person in a suit and
scarf; its code is still in `src/character/` but nothing uses it.)

**Model.** A chunky cartoon car like a Mini, about 2.6 m long, 1.5 m wide and 1.4 m to the roof,
built in code from rounded boxes: an orange two-tone body, teal windows, a cream roof slab that
overhangs a little, orange mirrors, maroon bumpers, sills and arch lips, black tyres with teal-grey
hubs. The front is a face: the headlights are big cream eyes, the maroon grille an open mouth with
cream teeth, and a bump on top of it the nose. Black rubber-hose arms in white gloves come out of
the side windows; each cuff carries its hand's colour (cyan left, magenta right), as the anchor
markers and the HUD do.

**Pose**, by state:

| State | The car |
| --- | --- |
| Driving | tyres on the road; the wheels spin with the distance and the front ones steer; the body rolls out of turns, squats and dives with the throttle and bobs on its suspension |
| Drifting | the nose turned into the turn against the travel, rolled further; sparks from the rear wheels (§14) |
| Hop, landing | the suspension extends, then squashes and bounces by the impact; a hard landing is a barrel roll |
| Swinging | hangs from its arm, rolled about 78% of the way so that window faces the anchor, nose along the travel; on two arms the roof turns to the anchors |
| Zip | nose to the anchor, stretched along the travel |
| Falling, diving | the nose follows the travel; nose down in a dive |
| Wall-run | drives along the wall, its tyres on it |
| Perched | sat on the roof edge |
| Head-on crash | crumples and bounces, the eyes go dizzy |
| On water | skims across it with spray |

**The arms.** At rest they lean on the doors and flap in the wind with speed, and wave in the air.
When a line fires, its arm stretches after the line's tip, super long, thinning as it goes (never
thinner than a few pixels, so it reads at 100 m), and the glove closes into a fist on the anchor.
Slack it sags and wobbles; taut it is straight. Let go, it snaps back into the window in under half
a second, overshooting and wobbling. A press that finds nothing is a quick punch out and back. A
perfect release throws a corkscrew, or a front flip when it sends the car up steeply.

**Face and springs.** The pupils look along the travel or at the offered anchor, the eyes blink,
and the mouth opens wider with speed, boosts and falls; at night the eyes are lit headlights. The
body follows its targets through springs, stiff on the ground and loose in the air, so it
overshoots and settles instead of snapping.

---

## 11. Game modes and progression

**Free Swing** (the default). The city and the planet round it, no timer. Scattered through the city are about
150 **sparks**: glowing pickups placed along good swing lines, on rooftops, at the tops of
landmarks and out in the countryside. Collecting them is the light, ongoing goal. The run tracks
style points (flow-multiplied), top speed, longest chain and circuits of the city.

**The course of the day**: a ring run nobody drew, made from a number and a different one every day,
the same for everybody (on the default planet). Which numbers are any good was found out beforehand by
a bot that drove them (`tools/modes/daily.mjs`). Finishing it pays bolts and fans once a day, more
every day in a row up to a week; its time and medal are forgotten at midnight.

**Challenges** (unlocked one after another, each with bronze, silver and gold times):

- **Ring runs**: fly through a chain of rings laid along a route through the city. Five to start,
  from a gentle avenue run to a downtown slalom.
- **The City Circuit**: once round downtown along the Ring, start line to start line, through a
  hidden gate on every side (cutting across downtown does not count).
- **The Summit**: from the street to the top of the tallest tower.
- **Flow trials**: reach flow level 3 / chain ten perfect releases.

**Progression** is light and cosmetic: medals unlock suit colours and scarf patterns. Every planet
is generated from a seed: the default planet is the same for everyone (so times compare), and
**New Planet** in the menu rolls another.

*Later:* ghost replays of your best run (the simulation is deterministic, so a ghost is just the
recorded input), more presets from the planet generator (Isle, Snowglobe).

---

## 12. UI

All UI is HTML/CSS over the canvas: crisp at any pixel ratio, cheap, and easy to lay out round
the notch.

### 12.1 Main menu

The title over the planet turning slowly in space, rendered live. Buttons:

- **Play**: Free Swing (or Continue).
- **Challenges**: the list with medals and best times.
- **Settings** (§12.4).
- **New Planet**: generate a new world (the seed is shown and can be typed in).
- **Credits**.

The first press anywhere also unlocks audio (iOS requires a gesture). Pressing Play dives the camera
from orbit to the hero on a rooftop.

### 12.2 HUD

Minimal, inside the safe area:

- Top left: pause.
- Top centre: mode info (spark count, or timer and ring count).
- Top right: speed (km/h) and the flow meter with its level.
- Bottom left and bottom right: the **hand indicators**. Each shows whether its hand has an anchor
  (bright) or not (dim), whether its line is attached, and the slingshot cooldown. They sit where
  the thumbs rest, and their glow is the first thing a new player learns to read.
- In the world: anchor markers (§5), the next ring and an off-screen arrow toward it.

### 12.3 Feedback

Every press is answered within one frame: the hand indicator flashes, the line fires or fizzles,
a sound plays. A perfect release flashes the screen edge and the hand indicator. There are haptics
where the platform allows it (native build only; mobile Safari has no vibration).

### 12.4 Settings

Music volume, effects volume, Swing Assist (Relaxed / Standard / Pro), graphics quality (Auto / Low /
Medium / High), anchor markers, camera shake, reduce motion, time of day (Morning / Day / Golden
hour / Night), reset progress. Stored on the device.

### 12.5 Tutorial

The first time Play is pressed, short prompts teach one thing at a time and advance when the player
does it: hold right → let go → hold left → alternate → release on the upswing (the first perfect
release is celebrated) → tap to zip → hold one side longer to turn. Skippable; replayable
from Settings.

### 12.6 Pause and results

Pause: resume, restart (challenges), settings, quit to menu. It also pauses when the app goes to
the background. Challenge results: time, medal, best, retry, next.

---

## 13. Audio

Everything is **synthesised in code** with the Web Audio API: no audio files to license, a tiny
download, and sound that can follow the game continuously (wind that tracks speed, chimes in the
music's key).

### 13.1 Effects

| Event | Sound |
| --- | --- |
| Line fired | "thwip": a short filtered noise burst with a falling pitch, panned to the hand's side |
| Line attached | a tight thunk with a rubbery twang |
| Line released | a soft snap |
| Fizzle (no anchor) | a dry puff |
| Zip | a rising zing |
| Slingshot | a deep twang and a whoosh |
| Perfect release | a bell chime on the current chord, one step higher per perfect in a row |
| Wind | continuous filtered noise, louder and brighter with speed; gusts on near misses (with a Doppler whoosh) |
| Footsteps / wall-run | soft procedural taps in time with the gait, by surface |
| Landing / roll | a thud scaled by impact, cloth rustle |
| Water run | splashes in time with the steps |
| Spark collected | a short arpeggio in key |
| Ring passed | a whoosh and a chord; the last ring resolves the chord |
| Medal | a short fanfare |
| UI | soft clicks and swishes |
| Ambience | city hum and distant traffic near streets, birds in parks and the countryside, high wind above the rooftops |

Effects are rendered once at start-up into buffers (with a few random variations each) using an
offline audio context, then played as one-shots: cheap at runtime, consistent on every device.

### 13.2 Soundtrack

A generative, adaptive soundtrack: upbeat synth-funk with a heroic lift, around 110 BPM, built from
a chord-progression bank in one key so every layer and every chime fits. Layers fade in and out
with the game:

| Situation | Layers |
| --- | --- |
| Menu | pads and a soft arpeggio |
| Running about, slow | pads, bass |
| Swinging | + drums |
| Flow level 2 | + full drums and arpeggio |
| Flow level 3 | + lead melody |
| Long fall | everything through a closing low-pass |
| Pause | ducked and muffled |
| Challenge | a driving variant; the last ring triggers a resolution |

Stems are synthesised (subtractive synth voices, drum synthesis, a generated reverb impulse) and
scheduled ahead of time against the audio clock so they stay in time on a busy frame.

### 13.3 Mixing and the platform

A master bus with a compressor, separate music and effects buses (the two volume settings), and a
duck on the music for big moments. Audio unlocks on the first touch, suspends when the app is
hidden and resumes when it returns.

---

## 14. Look and effects

The planet generator sets the look: stylised low-poly forms, vertex colours, real atmospheric
scattering, puffy clouds, ACES tone mapping and bloom. The city matches it: flat-shaded buildings
in district palettes, lit windows at dusk and night, painted streets.

Effects, all scaled by the reduce-motion setting:

- **Speed lines** at the screen edges above about 30 m/s, denser with flow level.
- **Trail** behind the hero at flow level 2+.
- **Release ring**: a brief ring of light on a perfect release.
- **Wind streaks** and drifting particles that show airflow.
- **Dust** on landings and wall-runs, **spray** on water, **dirt** thrown up off grass.
- **Drift sparks** from the rear wheels, white-gold, then blue, orange and purple as the drift
  charges (§3.10), with a burst at each new colour, and **tyre smoke** while it slides.
- **Boost flames** from the exhaust while a mini-turbo lasts, with a burst and a ring as it fires.
- **Sparks** glow and bob; **rings** are glowing hoops with an arrow to the next one.

Time of day is a setting (Morning, Day, Golden hour, Night); golden hour is the default because the
city looks best in it. At night the windows and street lamps come on.

---

## 15. Technical design

### 15.1 Stack: TypeScript, Three.js and the web

The game is TypeScript and Three.js, built with Vite, shipped as a home-screen web app (PWA) on
GitHub Pages, with an optional native iOS wrapper later. Why not Unity:

- **All three generators already run in the browser.** Tiny Planet exists only in TypeScript.
  BuildingInterior and Spline-road-mesh each have a browser version as well as their Unity ports.
- **It ships the way the three generators already do**: each is a GitHub Pages site you can add to
  an iPhone's home screen.
- **It can be built and checked where it is being built.** A browser game can be run, screenshotted
  and playtested by bots inside a headless container. A Unity project cannot be run there at all.

To keep a Unity port realistic, the simulation has no rendering imports (§15.5): a port would
re-implement the world queries and the rendering, not the movement.

### 15.2 Reusing the three generators

Each generator is **vendored**: copied under `src/vendor/`, keeping its own file layout, pinned to
the upstream commit it came from, and changed only by small patches. The patches are marked in the
code and listed with their reasons in `docs/VENDOR.md`, so a newer upstream version can be copied
in and patched again.

| Vendored | From | What is used | Patches |
| --- | --- | --- | --- |
| `vendor/tinyplanet` | Tinyplanet `src/` (core, planet, render) @ `ca47de3` | terrain generator and worker, props, the planet renderer (terrain, ocean, clouds, atmosphere, post-processing, shadows, sky) | flatten mask under the city's outline and a height query; prop exclusion zone and prop scale; ground-level rendering (sky objects that follow the camera, stars that fade in daylight, clouds above the towers, a cheaper game quality preset, a shadow cascade round the hero); sun control |
| `vendor/roads` | Spline-road-mesh `src/` (core, model, graph, mesh; later lanenet, walknet, traffic) @ `49f60e7` | splines → junctions → road, kerb, sidewalk, crossing and marking meshes, per material | shorter maximum station spacing, so geometry bends smoothly; the editor and its renderer are not copied |
| `vendor/storey` | BuildingInterior `prototype/index.html` @ `b4210b9` | the generation part of the prototype: data model, facades, roofs and their straight skeleton, details, the three LODs | lifted out of the page into modules, with the page's globals passed in; locked by golden tests against BuildingInterior's own fixtures |

All three run on one Three.js version (0.186).

### 15.3 Coordinates and units

- **Rendering.** Tiny Planet's renderer measures everything in planet radii, so the planet stays
  at radius 1. The game world (city, hero, lines, effects) is built in metres in one group scaled
  by 1/M under the planet, where M (about 690) is metres per planet radius.
- **Simulation.** Planet-local metres, with the origin at the planet's centre and +Y through the
  north pole, in double precision.
- **City layout.** Laid out in flat chart metres (x east, y up, z south) and mapped onto the sphere
  through the stereographic city map (§9.2), the one function every system shares.
  - **Roads** are subdivided to 2.5 m or less while flat, then bent vertex by vertex. A 50 m chord
    would otherwise sag 45 cm below the curved ground.
  - **Buildings** are generated in their own local frame and placed whole at their lot's centre,
    standing along the local up. Each gets a foundation skirt deep enough to meet the curved ground
    at its corners. Rigid buildings keep their render mesh, their collision mesh and their anchors
    exactly as the generator made them.
- **No seam.** The chart is one flat map of the city's side of the planet: nothing wraps, and the
  layout never needs a second copy of anything.

### 15.4 Runtime pipeline

1. **Boot.** Pick a device tier, create the renderer, show the loader.
2. **Generate**, in workers, from one world seed:
   1. planet terrain (flattened under the city);
   2. city layout and road meshes;
   3. building massings, collision geometry and anchor features;
   4. countryside props;
   5. the collision BVH.
3. **Menu.** It appears as soon as the planet exists (about a second). The city fills in behind it.
4. **Play.** The camera dives to the hero. Near-building shells stream in around the hero in a
   worker, nearest first, within a per-frame upload budget.

Targets: menu interactive in under 3 s, playable in under 8 s on an iPhone 12.

### 15.5 Simulation

- **No rendering imports** in `src/sim`. It runs the same in the browser, in Node tests and in the
  bots.
- **Fixed 120 Hz steps**, interpolated for rendering. Deterministic for a given seed and input
  stream, so a ghost is just a recording of the input.
- **Order per step:** input → player state → ropes → assists → collision → flow and scoring →
  camera rig.
- **It sees the world only through `WorldQuery`:** raycast, sphere collision, ground at a point,
  water at a point, anchor features near a point, and the street near a point (its direction, how
  far off its middle, its width), for street steering and turns.
- **What it outputs:** a snapshot every step, for the character, camera and HUD, and a list of
  events (line fired, attached, released with its quality, landed, collected and so on) for audio,
  effects and UI.
- Tuning profiles are data (§3.9).

### 15.6 Collision and queries

- **Static colliders:** a three-mesh-bvh BVH over building massings and their skirts, landmark
  colliders, and the terrain outside the city.
- **Analytic surfaces:** the city ground (a sphere) and the sea (the ocean shell).
- **Anchor features** live in a spatial hash; the **street lines** (the layout's centrelines and
  widths) in a grid of segments (src/world/streets.ts).
- **Budgets:**
  - anchor search: at most 0.5 ms per hand per update;
  - player collision: at most 0.3 ms per step.

### 15.7 Rendering

- **Tiny Planet's renderer** draws the planet, ocean, clouds and sky: `PlanetView`, plus `PostFX`
  for the atmosphere, bloom and tone mapping.
- **City materials** come from one factory that gives them the planet's lighting: sunlight filtered
  through the atmosphere, sky light, and the shadow maps. City and planet are lit as one world.
- **Levels of detail** are chosen by size on screen in device pixels (§9.5): massings merged per
  128 m cell, shells per building, full detail only up close on High. Road paint is hidden beyond
  about 250 m.
- **Culling.**
  - The horizon does most of it: from 30 m up, everything more than about 650 m away is behind the
    planet.
  - Each cell and chunk is horizon- and frustum-culled.
- **Shadows.**
  - The city and the planet are static and the sun is fixed, so the planet-wide shadow map is drawn
    once.
  - A small cascade round the hero is redrawn each frame, for the hero and the buildings next to
    them.
- **Quality tiers:** Low, Medium and High, plus Auto with dynamic resolution. The lessons measured
  on iPhones in the BuildingInterior work are applied from the start:
  - no `discard` in opaque shaders;
  - closed shells with back faces culled;
  - diffuse-only lighting on Low;
  - compact vertex formats with 16-bit indices;
  - no mesh building on the main thread.

### 15.8 iOS

- **Distribution.** Home-screen web app from GitHub Pages: full screen, works offline after the
  first visit.
- **Landscape.** Safari and home-screen web apps cannot lock orientation, so portrait shows a
  "turn your phone" card and pauses. The manifest asks for landscape where that is honoured. A
  native wrapper (Capacitor) locks landscape properly and adds haptics. It is planned as a later
  milestone and needs a Mac to build.
- **Lifecycle.**
  - Audio unlocks on the first touch.
  - Everything pauses and audio suspends when the app goes to the background.
  - A lost WebGL context is rebuilt.
- **Safe areas.** The HUD stays clear of the notch or Dynamic Island, which sits at the side in
  landscape.
- **Any screen.** The canvas fills the game's box by CSS, and the picture follows that box's size
  as observed after layout (and checked twice a second), never the window's resize event alone:
  iOS can report a rotation before the rotated layout is in, which left the picture portrait-shaped
  with the car below the screen. Views narrower than 3:2 (a 4:3 tablet, a window stood on end)
  widen the field of view to keep what a 3:2 screen shows across. `?stats=1` shows the sizes the
  browser reports, for a screen that still looks wrong.
- **Memory.** iOS drops the WebGL context under memory pressure, so GPU memory stays at or below
  250 MB.

### 15.9 Testing and verification

- **Unit tests** (Node):
  - chart round trips and scale;
  - simulation invariants: a line never exceeds its length plus stretch, energy never rises with
    the assists off, runs are deterministic;
  - aim assist on synthetic scenes;
  - layout invariants: no lot overlaps a road, every lot is a valid outline;
  - building golden tests;
  - the road generator's own regression tests.
- **Bot playtests.** A masher and a skilled bot on fixed courses, with the targets in §6.
- **Browser harness.** Playwright drives headless Chromium with software WebGL at iPhone landscape
  sizes, with touch input. It screenshots every sandbox scene and the game flow, fails on any
  console error, and records CPU timings.
- **On a real iPhone.** GPU performance, audio and how the touch controls feel can only be judged on
  the device, so each milestone ends with a build to try there.

---

## 16. Performance budgets

For an iPhone 12-class device at 60 fps, degrading to 30–60 fps on an iPhone XR or 11:

| | Budget |
| --- | --- |
| Main thread per frame | ≤ 8 ms, including ≤ 1.5 ms of simulation |
| Draw calls | ≤ 150 |
| Triangles on screen | ≤ 800k, of which buildings ≤ 500k |
| GPU memory | ≤ 250 MB |
| Loading to playable | ≤ 8 s |
| Download | ≤ 3 MB gzipped: there are no audio or texture files |

---

## 17. Risks

| Risk | Mitigation |
| --- | --- |
| Fill rate on phones: an atmosphere ray-march and a city on every pixel | game quality preset, dynamic resolution, cheaper sky at street level, per-tier shader variants |
| World generation too slow on a phone | workers; the planet first, then massings, then shells streamed in; measure early |
| Lifting the building generator out of its page changes what it makes | golden tests against BuildingInterior's fixtures before any refactor |
| Cracks between road pieces, or paint z-fighting after bending | subdivision before bending, tests that every piece meets its neighbours, paint hidden at distance |
| Swinging that is easy but shallow, or deep but hard | bot metrics (§6), a live tuning panel, playtests on a phone |
| iOS web limits: no orientation lock, audio unlock, memory | rotate card, unlock on first touch, memory budget; the native wrapper as a fallback |
| Source visibility | Resolved: SwingingGame is private like Spline-road-mesh, so its vendored source can live here. BuildingInterior's Unity packages are marked Triband-internal; this is a Triband project. |

---

## 18. Out of scope for the first version, and later

**Out of scope:** combat, enemies and characters to talk to; multiplayer; a story; walk-in
interiors (the building generator can make them, but this game is about the outside); traffic you
can collide with.

**Later, roughly in order:**

1. Ghost replays of your best challenge runs. The simulation is deterministic within one browser
   engine, but `Math.sin`, `Math.cos` and `Math.exp` may round differently in Safari's
   JavaScriptCore and in Chrome's V8. Ghosts shared between browsers (and a leaderboard that replays
   runs to check them) need the simulation's maths made engine-independent first.
2. Ambient traffic and pedestrians from the road generator's simulations.
3. The native iOS wrapper with haptics.
4. A daily planet.
5. More presets from the planet generator (Isle, Snowglobe).
6. Bridges across the harbour.
