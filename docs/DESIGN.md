# CAR WITH ARMS?: the design as built

A cartoon car with arms, late for its delivery, on a planet so small that you can see it bend. You drive it like a kart,
send an arm out of the window at a building and swing, and high-five a city that has never seen anything like it.
Landscape, a phone first; a keyboard or a gamepad on a desktop.

A reference to the game that is in the repository: look up the section you need. Three things to know first:

- **The code refers to these sections by number** ("DESIGN §3.4"). The numbers are fixed: add new sections at the end or
  below an existing one, and never renumber.
- **Numbers are quoted from the code** and name the file that holds them. If the two disagree, the code is right and
  this document needs a correction.
- **Why things are the way they are** is in [`VISION.md`](VISION.md): tone, promises to the player, what each part
  should feel like. [`PLAN.md`](PLAN.md) records how the game was built, how each part is checked and what has not been
  checked. [`VENDOR.md`](VENDOR.md) lists every change to the three generators.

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

**Words used throughout.** The *hero* is the car. The game began as *Pocket Swing*, about a person who swung on lines,
and the simulation still calls an arm that holds a building a *line* or a *rope*. *HAND* and *SLAP* are the two buttons.
A *flow* is a script of the story (§19), not to be confused with the *flow meter* (§3.8). *The chart* is the flat map of
the city (§15.3).

## 1. What the game is

1. **One idea.** The car has arms. Everything you do is something one does with arms: swing, wave, slap, carry, throw,
   catch, hug.
2. **A story worth telling.** It opens as a commercial that goes wrong, runs through ten missions, and ends. The
   question mark in the title is part of it (§19 to §22).
3. **A city that answers.** People put their hands up, cars honk, loose things fly, billboards show what you just did.
   The better the car is known, the more it gets (§24, §25).
4. **Easy to swing, hard to master.** The thumb says where to, the game finds something to hold on to (§5), and holding
   one button is enough to get about. Release timing, dives, tricks and the choice of line are what there is to get
   better at (§6). What the car does on a line is what a car on a line would do: nothing steers it that cannot be seen
   (§3.2).
5. **Kind.** No damage, no death, nothing lost by failing. A crash is a bounce and dizzy headlights; a failed attempt
   starts again.
6. **A whole world in your pocket.** The planet is 4.4 km round. Streets disappear over the horizon, and from high up
   you see all of it.
7. **Smooth on a phone.** Every tier runs the same programs with other numbers (§27.4); nothing in a frame of play
   allocates or builds (§16).

## 2. Controls

There are two schemes, chosen in the settings (`controls`): **the stick** (default, §2.4) and **two hands** (§2.1). The
setting holds between missions and on the courses. During a mission the car always has the stick (`Story.run` asks for
it), because missions are written for two free hands. Everything ends up in one `InputFrame` (`contracts/game.ts`), so
the simulation cannot tell a thumb from a key or a bot.

### 2.1 Two touch zones

The first scheme the game had. The screen is split down the middle: a touch that **starts** in the left half belongs to
the left hand until it ends, wherever the finger slides; the same for the right.

| Input | What happens |
| --- | --- |
| **Press** a side | That hand fires a line at the anchor marked on that side (§5). The tip travels at 400 m/s, about 0.1 s to a typical anchor. |
| **Hold**, then **release** | You swing from it, and let go with all your momentum, at the right moment with more (§3.4). Held past 0.6 s, a side takes the next street that way (§4). |
| **Tap** (within 0.18 s) | **Zip**: a sharp pull towards the anchor (§3.5). |
| **Hold both** | Two lines, one each side: a straight swing through the gap. |
| **Press both together** (within 0.12 s) | **Slingshot** (§3.6). |

- **When there is an anchor, a press always fires.** A press that finds none shows a fizzle at the hand, and that side's
  marker is absent beforehand. Holding then turns towards that side (120°/s on the ground, a lean in the air), and a tap
  on the ground side-steps 45°.
- On the ground the car runs by itself: 9 m/s, 12 m/s after two seconds.
- There is no SLAP button on a phone in this scheme: raised palms within reach are taken by themselves (§23.1).

### 2.2 Input buffering and time stamps

- A press with no anchor waits **150 ms** for one while the finger stays down (`PRESS_BUFFER`, `src/sim/player.ts`).
- Every press and release carries the time at which the finger touched or left the glass (`event.timeStamp`) and is
  applied in the 1/120 s step it belongs to. A release that arrives late is judged on the swing angle recorded at that
  moment.
- When the window loses the focus or the page is hidden, everything is let go; hiding the page also pauses the game.

### 2.3 Keyboard, mouse and gamepad

| | The stick | Two hands |
| --- | --- | --- |
| Steer / hands | WASD or arrow keys | ← or A: left hand; → or D: right hand |
| HAND | Space, Enter or J | (the hands are the lines) |
| SLAP | Shift, K or E | Space, Shift, K or E |
| Pause | P or Esc | P or Esc |
| Mouse | counts as one more finger | counts as one more finger |
| Gamepad | left stick or d-pad; A or a trigger is HAND; X, B or a shoulder is SLAP; Start pauses | the triggers are the hands; A slaps; Start pauses |

The interface shows the glyphs of whatever was used last (`InputDeviceKind`), and every menu can be used with keys or a
pad alone.

**Looking round** (`InputController.look`) is for those with a finger to spare, in both schemes: the pad's right stick,
the mouse with its right button held, or C for what is straight behind (the right stick pressed). The camera eases there
and comes back by itself (`CameraRig.setLook`); where the car goes has nothing to do with it. A phone has no thumb left
for it.

### 2.4 The stick and the two buttons

| Input | On the ground | In the air |
| --- | --- | --- |
| **Stick** (left half; its base appears under the thumb and stays there, 52 px of travel; beyond that only the direction counts) | drives where it points, as the camera sees it (§3.10) | says where to: which arm goes, what it takes hold of, how the car leans on the line. With no line it is a nudge |
| **HAND** (right half) | tap: hop. Hold: leap, throw an arm at the marked anchor and swing. With the stick at a house, or at a marked place: up there, tap or hold (§3.12) | the same with the stick at a house or a marked place. Else hold: swing, hand over hand, for as long as it is held. Tap: one pull of the arm (§3.5). On a wall with the stick elsewhere: jump off into the next swing (§3.7) |
| **SLAP** (right half, further in) | tap: slap or high-five the best thing near, or honk. Hold: both arms out. Pressed in a turn: a slide (§3.10) | tap or hold: a trick chosen by the stick (§23.3) |

- A touch in the right half means the button whose centre is nearer, so a thumb that misses the drawing still hits. Two
  fingers hold both.
- **The stick says where to.** Pushed 15° or more to one side of the travel, that side's arm goes next; pushed ahead or
  left centred, the arms take turns. What the arm takes hold of is the game's business (§5.2), and the marker shows it
  beforehand, for the arm that is next only.
- **Holding on is enough** (`handOverHand` in `src/sim/player.ts`). With the stick pushed and HAND held, the arms take
  turns by themselves: one lets go at the end of its arc, 40° past the bottom, and the other reaches out when the car
  falls again; high above the road it waits for a good fall first, up to 13 m/s, because that is where the speed is, and
  low over it, with no flight to come, it does not wait at all. The stick pushed over to the other side, or pulled back,
  changes arms at once (§4). With the stick let go the car hangs on the one line and swings to and fro.
- **It goes on whatever happens** (`reachOn`). Nothing in reach yet, a wall, a landing: the held button keeps looking, and
  from the road the car hops off again after a quarter of a second. Nobody has to let go of HAND to begin again. Only up
  on a roof, and by a marked place, it has arrived, and stays (§3.12).
- **A press takes what there is.** The marker shows only what is worth it (§5.2). Somebody who presses without one wants a
  line now, so the arm takes the best there is, good or not. It misses only where there is nothing at all.
- **Letting go oneself is better** (§3.4): a player who does is about a fifth faster than one who only holds on.
- **In free air there is nothing to push against.** The stick nudges the car at 7 m/s² until it drifts that way at
  10 m/s, and never takes any of its speed. Where the car flies is decided when it lets go.

## 3. Movement

The simulation is `src/sim/`, described part by part in [its README](../src/sim/README.md). Every number below is a
named value in `src/sim/tuning.ts`.

### 3.1 The model

The hero is a point mass with a collision sphere of 0.45 m, its centre 1 m above whatever it stands on, stepped at a
fixed **120 Hz**; the picture interpolates between two steps.

- **Gravity points at the planet's centre** and is constant: 20 m/s² on Standard. The story scales it (`setGravity`: 0.6
  in CAR WITH COW?, down to 0.33 on the way to the Moon, 0.42 on it).
- **Air drag** is quadratic, set so that free fall ends at 70 m/s with the stick and at 55 m/s with two hands. A dive has
  45 % of it.
- The car is a point mass with a pose: what tumbles in a trick is the picture. The point flies on.

### 3.2 The stick's swing

`src/sim/swing.ts`: one line, one car, and nothing done to the car that the player cannot see being done.

- **A line only pulls.** Flying towards its anchor the car flies on, and the line comes in with it. It takes the weight
  when the flight has bent round to the arc by itself, so there is no jolt. From there it is a pendulum: height becomes
  speed and speed becomes height, and the line eats none of either.
- **The arm gives.** It pulls at 62 m/s² and no harder, three times the car's weight. A fall caught late, or a corner
  taken too fast, draws the line out instead of wrenching the car round. Only with the road coming up does it hold as
  hard as it must, up to 120 m/s².
- **The anchor turns the car.** The pull comes from the side the anchor is on. Going straight, three tenths of it count,
  so a street is swung from side to side, hand over hand. With the stick over that way all of it does, and the car goes
  round the corner it holds on to. With the stick the other way, none.
- **Leaning** does the small corrections: at most 13 m/s², square to the travel, so it neither speeds the car up nor
  slows it. A stick within 28° of a street's direction means the street, and the car leans towards its middle.
- **Taking hold** draws the car in along the line for half a second, 20 to 26 m/s² at the most. That strength takes a
  second to come back, so snatching at one line after another is slower than swinging.
- **Working itself up**, as anyone does on a swing: 7 m/s² at the bottom while it is slow, 2.5 when it is fast, nothing
  from 38 m/s (a tenth more for each level of flow).
- **Winding in** happens only when the arc would otherwise end in the road, and only as fast as it must. The bottom of
  the arc stays 2.5 m above it.
- **The lift** (`arcFloor`). Low over the road that is not enough: whoever starts there swung on from arc to arc just over
  the traffic and never got up among the houses. So an arm that takes hold of a car low down winds in a little more: the
  bottom of the arc comes to lie up to 8 m higher than the car was, as high as 11 m. From 20 m up it may swoop right down
  to the traffic again, which is where the speed is. It takes no more than a third off a line, less off a fast car's, and
  nothing in a turn or on the way to a ring of a course.
- **A wall beside the swing** is looked for 30 times a second. The pull lets up in time, and the car leans away.

### 3.3 Two hands: the line, and what helps it

The scheme of §2.1 swings by the game's first model, which steers more: with two hands there is no stick to say where to.

- **Inextensible.** Beyond its length the hero is put back on the sphere and the outward part of the velocity is
  removed.
- **No slack, no snap.** Moving towards the anchor, the line takes up its own slack. A fast fall away from it pays line
  out while the speed is turned along the arc; only at the clearance limit does a short spring (0.15 s, 8 % of stretch)
  catch the rest.
- **The carry.** The speed along a line that lands becomes speed along the arc within a few tenths of a second, the
  total kept.
- **Reel-in.** A line longer than it should be reels in at up to 20 m/s, built up at 60 m/s². The shortest line is 5 m.
- **Round corners.** It neither breaks nor wraps when the swing carries it through a building's corner. (The stick's does
  not either.)
- **Straight swings.** The swing hangs from a pivot over your line of travel, not from the facade the anchor is on, and
  keeps the radius of the line drawn. The line is still drawn to the anchor.
- **Street steering.** Swinging within 45° of the street you are in, the swing turns to run along it (up to 40°/s) and a
  little towards its middle.
- **Hold to turn.** A lone line held past 0.6 s takes the next street on its side within 48 m: the swing hangs from over
  the crossing, goes down into the corner, round it, and up into the new street. Away from streets it takes the tightest
  circle that is clear of walls (10 m, wider when fast).
- **Ground clearance.** The length is capped so that the bottom of the arc stays 2.5 m above the ground.
- **Pump.** Below the anchor and moving, the swing gets a push along its travel: 6 m/s² at the bottom, fading out over
  the last 12 m/s below the soft cap of 45 m/s.
- **Lift-off.** A line fired from the ground jumps (6 m/s) and reels in, so the swing starts in the air.

### 3.4 Release

The **swing angle** θ is the angle of the line from straight down, positive once past the bottom and rising. A good
release adds up to 6 m/s along the travel, pushed in over 0.15 s. A **perfect** one is a chime, one step higher for each in
a row, a large step on the flow meter, and a flourish of the car's own, another one each time. A swing has to last 0.35 s
to earn anything, so mashing does not pay.

- **With the stick** the best moment is as late as one dares: the last stretch before the arm would let go by itself, at
  40° (30° in a slow swing, whose end is only waiting). It is told: the HAND button lights up, and a note sounds. The
  light is on for the last 13°, or for as many as the car goes through in 0.32 s if that is more, but never before the
  bottom of the arc, nor while the arm still winds in: that is how long an eye and a thumb need. When it was 13° and nothing else, it was on for 0.19 s, and
  only the quick ever had a perfect one. Now whoever answers it 0.05 to 0.4 s late gets about two in three
  (`tests/sim/swing.test.ts`).
- Before the light a release earns up to 60 % of the boost, more the later it comes, and each has its own use: low down is
  speed, on the way up is height. (Low down the arm gives the car a pull up of 4 m/s as it goes, or it would be on the
  road before the next line.) Letting the arm go by itself earns nothing, but a thumb up to 0.15 s behind it was in time.
- **With two hands** the window is 25° to 55°, and its perfect part 34° to 46°. Early is low and turns tighter; late trades
  speed for height. Neither is punished beyond the missing boost.

### 3.5 Zip and perch

**With the stick** a tap is one long pull of the arm, over 0.3 s. It goes where the stick points, as far as the line goes
that way too (55° to either side of it), makes the car up to 8 m/s faster (to 30 m/s at the most) and turns a fall into a
climb. It never takes speed that goes the right way, and gives no lift to a car that already climbs. The arm has all its
strength for it again after a second: five taps a second are no way to fly.

**With two hands** a tap pulls towards the anchor at 14 m/s, plus 4 m/s up, and lets go. A second zip within 0.8 s has half
the strength. A zip to an anchor within 12 m of a roof's edge ends **perched** on it; from a perch, a press is a leap
(11 m/s forward, 8 m/s up) with a swing in it.

### 3.6 Double swing and slingshot

Pressed more than 0.12 s apart, two held lines make a straight and steady swing through the gap between the anchors.
Pressed **together**, both go elastic and fling the car through the gap at up to 58 m/s, then let go; the cooldown is
3 s. Only the two-hands scheme can do this: the stick has one HAND button.

### 3.7 Ground, roofs, walls, water

- **Ledges** up to 1.1 m high are driven over (`vault`). Driving off a roof is a leap that keeps the speed.
- **The edge of a roof,** or of anything else that is flat on top, is met with half of the car over it and its middle still
  outside. If it goes there, or the thumb is at it, it is on it: of cars that fall straight down there 94 % (it was 15 %), of
  those that come in slowly all (61 %). If not it comes down beside it. And a ledge is one only if it reaches up to where the car
  meets it and has room on it, or it is part of the wall. The car used to be lifted on to it all the same, found nothing
  under its wheels, and was lifted again: at the rim of a roof, at a bench or at the foot of any wall it could hang in the air
  for a second or for a minute, and neither drive nor fall.
- **Walls, with the stick,** are roads, and banked curves. However the car meets one, its wheels are on it, and the speed
  it had into the wall goes where the stick points on it: up it as on a ramp, or along it as round a banked corner, a
  little way up the bank at first (`takeWall`). Turned, not added to what it already did that way, or touching walls would
  be a way to fly. It drives where the stick points, up or along, and its wheels turn what speed it has that way. On the
  wheels alone that lasts 1.5 s at half its weight, and then the car comes off the wall. Nothing on a wall ends a run.
  From the road it takes 11 m/s into the wall to go up it.
- **HAND with the stick at the wall** goes up it (§3.12): in one pull if the edge of the roof is in reach, else in several.
  Where there is none to be had, under a ledge or before a wall that is no house, the car climbs for as long as HAND is
  held (`climbs` in `src/sim/player.ts`), at 13 m/s, and a press is one short pull (5 m/s). It keeps away from the ends of a
  wall (`mindCorners`): house walls stand parallel, up on a small planet does not, and it would be round the corner before
  it was on the roof.
- **With the stick along the wall, away from it or let go,** a press jumps off (9 m/s out, 7 m/s up) into the next swing,
  and so does a held HAND.
- **Walls are not smooth,** and the wheels know. They feel ahead (`feelAhead`) and roll over whatever stands out as far as
  2.2 m, balconies and cornices, and back down to the wall behind it. They follow a bend in the wall without losing any
  speed, and a square corner in the way is a wall to drive up (`rollRound`, `rampUp`).
- **Between two houses** there may be a crack: walls stand upright, and on a small planet that is a little apart, so it is
  wide at the roofs and narrow at the street. A car that drops into one goes down as far as it fits and no further
  (`keepOutOfCrack`); there it can drive along, or climb out.
- **Walls, with two hands.** Met at less than 60° a wall is a **wall-run** for up to 1.5 s at 30 % of gravity, with the same
  jump. Head-on it is a bounce and a stumble of 0.5 s; on Relaxed the car drives up it instead.
- **Landing.** Above 18 m/s downwards it is a roll that keeps 85 % of the speed.
- **Diving.** No line, faster than 15 m/s and more than 35° down: less drag. A line caught after at least 0.6 s of dive
  starts with a bonus of 5 m/s.
- **Water** carries the car: it skims with spray and slows to 6 m/s. There is always a shore.

### 3.8 Flow

A meter from 0 to 100 for skilled movement. At 30, 60 and 90 it reaches levels 1 to 3; each level raises the soft cap
and the release boost by 10 % and adds a layer to the music (§13.2).

- **Fills by:** a perfect release 15, a slingshot 12, a near miss 10 (1.5 m from a wall above 25 m/s), a trick landed 9,
  any swing that ends in the air 8, a zip 5.
- **Drains** at 3 a second in the air and 12 on the ground, faster the fuller it is; standing still for a second empties
  it (never on Relaxed). The stick's swing takes its time, a second longer than two hands need for theirs, so there it
  drains two thirds as fast in the air, and a level lasts until the meter is 12 below it (with two hands 3): flawless
  swinging gets to level 3 with ten swings, or with six and a trick after each, and keeps it for as long as it goes on.
- It is not the *chain* (§23.6), which pays fans.

### 3.9 Tuning

`TUNING_PROFILES` in `src/sim/tuning.ts` holds one table per assist level. Where they differ:

| | Relaxed | Standard | Pro |
| --- | --- | --- | --- |
| Gravity (m/s²) | 18 | 20 | 22 |
| Release boost, most (m/s) | 5 | 6 | 9 |
| Ground clearance (m) | 4 | 2.5 | 1 |
| Trick landing, off the wheels by | 115° | 75° | 50° |
| *The stick:* free fall ends at (m/s) | 50 | 70 | 80 |
| Works itself up when fast (m/s²), to (m/s) | 9, 38 | 2.5, 38 | 3, 52 |
| Perfect release: the last | 18°, or 0.42 s | 13°, or 0.32 s | 8°, or 0.18 s |
| *Two hands:* free fall ends at (m/s) | 50 | 55 | 60 |
| Pump (m/s²), soft cap (m/s) | 9, 38 | 6, 45 | 4, 55 |
| Release window (perfect) | 15°–65° (30°–50°) | 25°–55° (34°–46°) | 32°–48° (38°–42°) |
| Boost for any rising release | 35 % | none | none |
| Aim cone, half-angle | 50° | 38° | 30° |
| Street steering | 60°/s within 45° | 40°/s within 45° | 25°/s within 30° |
| Head-on wall | drives up it | bounces | bounces |

`?scene=movement&debug` opens a panel on the live table. After changing a number, run the bots
(`node tools/bots/feel.mjs` and `node tools/bots/thumb.mjs` for the stick; `node tools/bots/run.mjs`,
`node tools/scripts/realbots.mjs` for two hands) and set the medals again (§11.2).

### 3.10 Driving

With the stick the car goes where its nose points and slides only when it is asked to, and a thumb that is late, askew
or looking the other way costs nothing (`drive*`, `drift*`, `boost*` in the tuning table; `ROAD` in `src/sim/road.ts`).

- **Throttle.** The stick's push is the throttle: 21 m/s flat out, 19 of them after 0.9 s. Let go and it stands a second
  and ten metres later.
- **Steering.** The nose turns towards the stick at up to 150°/s at speed and 260°/s when slow. The tyres grip: what the
  car slides sideways is gone in a tenth of a second.
- **It brakes for a corner by itself**, the sharper the harder: to two thirds of its speed for a square one, to a crawl
  to turn about. A square corner takes 6 m from the thumb to the new street, an about turn is 6 m wide.
- **Drifting** is something one does, never something that happens: SLAP pressed in a turn (the stick 30° or more off the
  nose, above 11 m/s) and held. An arm that was out already, for high fives, starts none, and one press is good for one.
  The hand on the inside goes down on the road, the tyres hold far less, the nose turns a quarter faster, and the car
  goes round sideways and hardly brakes: at 15 m/s round a square corner, where on its wheels alone it slows to 12. With
  the thumb all the way over it goes on round and round for as long as both are held.
- **Mini-turbo.** A drift charges: blue after 0.55 s, orange after 1.2 s, purple after 2 s. When SLAP is let go, or the
  car has gone straight again for 0.3 s, it fires 0.5, 0.9 or 1.4 s of boost to 29 m/s. A drift that ends in a line, on a
  wall, in the air or at a crawl gives nothing.
- **Tricks** pay in the same coin: 1, 2 or 3 whole turns landed on the wheels are 0.4, 0.8 or 1.3 s of boost (§23.3).

**On the road the thumb is a steering wheel** (`RoadSteer`). The camera comes round after the car, so to a thumb that only
points, straight on is somewhere else at every moment of a corner: the car swings back, and swings again.

- **Straight up is straight on**, wherever the camera looks. The nose comes round to the street it is in, so the car
  follows its bends and comes back off the footway.
- **To a side is a turn to that side**, to where the thumb points, and never the other way because the camera is late. The
  first few degrees are hardly one: no thumb knows exactly where up is.
- **Down a side street is into that street.** With the thumb 38° or more over and a street about there, the car takes the
  street, comes out along the middle of it, and stays in it for the 0.7 s a thumb needs to notice. Keys know nothing
  between straight on and half over, so W and A together mean the side street as well.
- **Pulled back is one about turn**, and then on that way for as long as it is held; not round and round. Every time the
  thumb comes down afresh it means something of its own: let go and pulled back again, it is another about turn. In the
  air it is the same, and from the one to the other (`RoadSteer.meant`): a thumb that stays back goes on meaning what it
  meant when it got there, wherever the camera has come round to since. It used to go by the picture up there, so that back
  was the other way again as soon as the car had come round: eight seconds of it, and the car was where it had been.
  A thumb that follows something is another matter, for that may well be behind the car once more by then. So it means
  something new as soon as it moves on by 16° (it may tremble and wander, slowly); and whatever is marked (§3.12), or the
  next ring, is what it means whenever it is at it, however long it has been back.

Up on a roof and out on the water all of that holds but the streets: none of them is followed there, and a turn goes to
where the thumb points.

**What stands beside the road** stops nobody. A house is a road up only for a thumb that is at it (within 50° of straight
into it); whoever took a corner too wide is turned along the wall and keeps most of the speed. Round the trunk of a tree
the car swerves by itself, on the side it is on. And whatever has wheels is driven through (§3.11).

`node tools/bots/drive.mjs` drives the real city's streets with a thumb that is a quarter of a second late and up to 12°
askew. For the two ways people use a stick (pointing where they want to go; steering until it goes there), before this
and since:

| | Before | Now |
| --- | --- | --- |
| Corners taken without touching a house | 80 %, 94 % | 99 %, 96 % |
| Times a house is touched, a minute | 4.3, 0.7 | 0.1, 0.2 |
| A slower, clumsier thumb (0.4 s, 15°): clean corners | 34 %, 67 % | 90 %, 88 % |
| With W, A and D: clean corners | 83 % | 95 % |
| Corners slid round on purpose (`--slap`) | | 97 %, 95 % |
| Slides nobody asked for, a minute (with the keys) | 3 to 5 (30) | 0 |

### 3.11 Through the traffic

A street full of cars is a street full of things to drive through. Whatever has wheels, from a scooter to a bus, goes
flying like a bin does, and the car drives on in its line, at its speed.

- **A body says what it weighs** (`DynamicBody.mass`, in family cars: a scooter 0.4, a taxi 1, a bus 5). `Infinity`, which
  is what a body has unless somebody says otherwise, stays put and stops the car as ever: the blimp, a crate on a stage,
  the stair to the Moon.
- **The simulation only decides that it is a crash** (`crash` in `player.ts`) and lets the car through. It costs 4 % of
  the speed into a family car and 10 % into a bus, so that it is felt, and the throttle has that back within a car's
  length or two. It is told as a touch, `'crash'`, with how the car came at the other one. The car's nose, 0.85 m ahead of
  the ball that is the car, does the touching: nothing is in the car before it flies.
- **It is no crash** when the car comes down on a roof (landing there is worth points, §23.4), stands on it, hangs from it
  or is towed by it, or when it only leans on something. From a standstill the thumb decides: pushed at a parked car, it
  shoves it aside. A roof less than a step over the wheels is landed on, and its rim is as good as its middle: coming
  down out of a swing, the car goes over, on or through, and is never thrown back.
- **Nor does it push the car if it is the one that comes**, from behind, from the side or from above, driving or tumbling
  because another one hit it. It comes off the car like a ball off a wall (`comeOff`), and the car does not feel it: the
  touch is called `'glance'`, and nobody gets points for it. (A thrown car that hits the next one, which then slides into
  the player's side, was the last thing on wheels that could spoil a drive: every two or three minutes in full streets.)
- **The traffic decides how it flies** (`fling` in `vehicle.ts`), because the way out of the car's way is what matters, not
  who weighs what. Met squarely, it goes on ahead, a little faster than the car, and off to its side, turning over once on
  the way: head over heels if it was met at an end, sideways if it was met across. Met at a corner, it is shouldered aside
  on its wheels. The heavy ones fly lower. They land on their wheels, look dazed, and drive back to their place, unless
  the car is in it.
- **It keeps out of the picture.** What flies must not hide the car from the camera: a bus that comes between the two is
  carried off to the side as if by the wind (`outOfThePicture`). And as they are seen from below all day now, vehicles have
  something there: axles, a shaft, a sump, an exhaust (`underneath` in `models/parts.ts`).
- **People jump out of the way** of what comes flying (`hurtling`). The learner, the queue behind the cow and
  the other vehicles a mission has hired hop over the car instead and go on with what they were doing, for somebody may be
  sitting on the roof. So does the cow.
- **It is worth something**: 6 points for a scooter, 16 for a bus, each kind by a name of its own (TAXI FOR TAKE-OFF,
  DIDN’T MISS THE BUS), all of them one kind of thing to the chain. Time stops for the first of a queue only.

`node tools/bots/drive.mjs traffic` drives through the streets of 24 courses on an ordinary day, by the two ways people
use a stick (§3.10):

| | Before | Now |
| --- | --- | --- |
| How fast it gets along (m/s) | 14.6, 14.5 | 20.2, 18.9 |
| What it has of its speed a third of a second after it met a vehicle | 63 %, 60 % | 100 %, 98 % |
| The worst tenth of those have less than | 24 %, 21 % | 100 %, 86 % |
| Stopped, times a minute | 6.9, 7.4 | 0.1, 0.6, and never by a vehicle |
| Hidden from the camera by something with wheels | 0.6 %, 1.4 % of the time | 0.6 %, 1.1 % |
| The camera jumps because something is behind the car, times a minute | 0.8, 0.4 | 0.1, 0 |

### 3.12 Up a house, and to what is marked

Half of what the story asks for is on a roof, and getting there was the hardest thing in the city: swing up beside the
house, let go at the right moment, turn in the air, and mostly come down again on the other side. Now it is something
HAND does. **With the thumb at a house HAND means its roof**: one long arm takes hold of the edge up there, pulls the car
up in one go, swings it over and puts it down on its wheels. In the code that is the *haul* (`src/sim/haul.ts`).

- **It is told beforehand.** The marker sits on the edge of that roof, and chevrons on the HAND button point up. Then a tap
  is enough; and a press a quarter of a second after the chance has gone by still counts, for that is what it was for.
- **Nothing of it is left to luck.** It is offered only when the whole way has been looked at: a curve from where the car
  is, a little out from the wall, over the edge and in, to a spot with room for a car. That is the way it then flies,
  whatever it weighs. The arm pulls with 75 m/s² up to 27 m/s and slows before the edge, or the car would be thrown over
  the house. With the thumb pulled away from the wall it lets go halfway. It sets off the way the car goes; but however fast
  that is coming down, its wheels stay above the street.
- **How far.** A house no more than 22 m off from the road, or 28 m in flight, and more or less square on (48°). The arm is
  48 m long for this. A house taller than that takes several pulls: the hand takes hold of the wall as high up as it
  gets, and from there the other one goes on by itself. One press means the whole of the house, however tall it is.
- **What does not mean a house.** Above 10 m/s only the one the car flies straight at does, with the thumb where it goes:
  with the thumb over it is taking a corner, and the house is only in between. Nor does one where the street goes on round
  a bend, or one behind the next ring of a course.
- **Up there it has arrived.** With HAND held it stays on the roof instead of throwing the next line, and with the thumb
  still pushing as it did for the way up it drives there gently (9 m/s for 2.5 s, or until the thumb lets go). Driven off
  the edge it swings on. Who only came by in full swing with a house in the way gets over it, takes a breath, and is off.

**What a mission has marked** (§19.3) the thumb means whenever it is about at it, within 60°, or let go, or the car right
over the place; and HAND goes there from up to 60 m off (`findPlace`), whatever else stands round about:

- **On a roof**: up over the edge on this side of it; or from above, down on to it, from up to 40 m off along the ground. If
  there is a house in between, or only the corner of one, it goes over that, or round: over another edge of the same roof, up
  to 80° to either side. It puts the car down in front of the place, beside it, or a bit further in, wherever there is a roof
  under all of the car, and never on whoever stands there. It goes there in the middle of a turn too, and lets a flight alone
  that comes down there by itself. On the right roof the car drives there; but from every eleventh spot on such a roof
  something stands in between, a tank or a chimney, and then HAND goes over that (`drivesTo`).
- **On something that hangs in the air**, a step of the stair to the Moon or the table on the crane's hook: on to it over
  whichever side is free. As most of that is hardly wider than the car, it only creeps there until the thumb has let go once.
- **On somebody who floats**: to them and on past, near enough for a hand.
- **On what floats and is nothing to stand on**, a cow or a balloon: it is left hanging from it by five metres of line for as
  long as HAND is held, and goes where that goes. Once it stands on the ground the arm lets go by itself. What flies past and
  is not marked is a hold like those on the houses: let go of when the swing is over, or the car would go round and round a
  balloon for good.
- **Down in the street** a car on the road drives. From the air or from a roof, 6 m or more above it, HAND takes the car
  down there, on its wheels, with a hop over the edge of its own roof if there is one in the way. Lower than that a held HAND
  throws no line, and the car comes down by itself. It used to be kept up there, going round and round over what it wanted to
  get to. Nor does the thumb mean a house that is only behind it.
- **In the free city** a mark is an offer, and nobody has to go there: it has to be pointed at (35°). HAND goes to one that is
  up on something, and lets be what is in the street, until the car has been about it, within 70 m, for 7 s: who stays that
  long has not just come by. Swung off too far and back again it goes on counting; further off the time runs down half as fast.
- **HAND still held from before a scene** counts again half a second after it, if the thumb is pushing: whoever never let go
  means to go on.

On something that moves, the whole way goes along with it. A SLAP in the hop over the edge is no trick but a slap or a
throw: somebody may be waiting right there.

`node tools/bots/thumb.mjs roofs` sends an ordinary thumb to marked roofs 14 to 60 m up, from streets 50 to 100 m off;
`houses` runs at houses with nothing marked; `node tools/bots/marks.mjs` plays every mission and goes to everything that is
marked in it. Before this and since:

| An ordinary thumb, HAND held, tapped, let go at the light, or only pressed in front of the house | Before | Now |
| --- | --- | --- |
| A hundred marked roofs: up there within 40 s | 88 to 98 % | 99 to 100 % |
| Half of them, and nine in ten, after | 9.3 to 11.8 s, 22 to 40 s | 5.7 to 6.8 s, 9 to 14 s |
| A hundred houses with nothing marked, HAND held: on the roof | 89 %, half of them after 7 s | 95 %, after 2.8 s |
| All that the ten missions mark up high, on two planets: there within 60 s | 85 to 97 % | 100 %, but for one who only drives the race to the Needle |
| Half of it, and nine in ten, after | 3 to 5 s, 23 to 60 s | 1.6 to 2.3 s, 11 to 17 s |
| All that they mark down low | 88 to 100 % | 100 % |

## 4. Turning, in practice

- **Corners with the stick.** Push it down the side street some 30 to 45 m before the junction, HAND held or pressed
  again. The arm on that side takes hold of the building on the near corner, and the car swings round it into the side
  street. From 36° off the way the car goes that is a turn and no lean: a line on the other side lets go at once, and an
  arm that is free reaches out at once, without waiting for the car to fall (§5.2). Whoever knows no more than that takes
  nine corners out of ten.
- **Back the way it came.** Pull the stick right back. The arm reaches out behind the car (§5.2), stops it in half a second,
  and swings it round and back. Whoever overshoots what they were after is on the way there again after a second and
  10 to 17 m further on.
- **What is no turn** (`StickSwing.turns`). A car that flies askew in its street is as far off the way the thumb points as
  one at a corner. But a thumb that points along that street wants to go down the middle of it, and up to 48° a lean gets
  it there; the arm keeps its hold. The same goes for a slow car, which a lean takes round quickly: below 16 m/s the 36°
  grow, up to 75°.
- **Corners with two hands.** Hold the inside arm 25 to 40 m before the junction. The swing goes down into the corner and
  comes out in the middle of the side street, ready for a release on the upswing. Pressed at the corner it comes too
  late. Holding on takes the next street, and the next; away from streets the car circles a tree or a plaza.
- **Straight on.** With the stick up the street, or alternating arms, the car follows the street round its bends.
- **On wheels** the stick down a side street is enough: the car brakes and takes it (§3.10). SLAP pressed as well goes round
  faster and pays in boost.

`node tools/bots/feel.mjs` measures the stick on the real city with thumbs that are no better than a person's: how fast it
goes, how hard the line pulls and anything else shoves, how low the arcs sweep, how many of 24 corners are taken.
`--record` keeps the runs, and `tools/scripts/replay.mjs` films them in the game itself. `node tools/bots/thumb.mjs` asks
how often something comes off for such a thumb: a hundred starts from the road, every corner of the courses, a hundred
houses to climb, every ring. `node tools/bots/corners.mjs` measures two hands: how well alternating keeps to each radial
avenue, and how often a held arm comes out cleanly in the side street, from four press points at 24 junctions.

## 5. Aim assist: choosing anchors

Nobody aims. Each hand always has a current anchor, recomputed 30 times a second and drawn in the world as a marker.
What you see is what you get. With the thumb at a house or at a marked place there is nothing to choose: the arm goes up
there (§3.12), and the marker says so. Never offered, in either scheme: the ground, the sea and open terrain, and anchors nearer
than 0.45 s of travel (at least 6 m). Trees in the parks and in the countryside are anchors: an arm takes hold of a
crown, though a car goes through it (§9.6).

### 5.1 With two hands

**Frame.** Up is away from the planet's centre. Forward is the horizontal velocity, or the heading below 3 m/s. **The
ideal line** leaves the car to the hand's side of forward (40° when fast, 62° when slow), above the horizon (40° fast,
65° slow or low), and is 18 to 45 m long, longer with speed.

**Candidates** (`src/sim/aim.ts`) are a fan of 25 rays round the ideal line, out to 70 m, and the anchor features near
the hero: corners of roofs and ledges, tips of spires, cranes, tanks, trees and moving things.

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

**Never offered:** anchors on the wrong side of the hero or more than 2 m behind it.

### 5.2 With the stick

With one button the player says where to, not what to hold on to, so the game has to find what gets the car there
(`src/sim/reach.ts`). For the arm that is next it does what an old hand would: it looks at a few places and thinks each
swing through.

1. **Looking.** 16 rays to that arm's side and up, out to 70 m; in a turn, 12 more further round and 8 at the near corner
   of the next street that way (`src/sim/corners.ts`), or, with the stick pulled back, 15 behind the car; and the features
   near the car.
2. **A first guess** puts them in order. Going straight on: a line that would sweep down to about 7 m above the road,
   catches early, and does not pull much to the side. In a turn: near the corner's edge and not far above the car.
3. **Swinging them in the head.** The best five in sight that are at least 4 m apart are swung with the very model of
   §3.2, two seconds at a thirtieth of a second a step, with the stick where it is and the gravity there is. What counts
   is how much the car ends up going the way the stick points, how far it got, how low it swept over the street, whether
   it came up again on the other side, and what it ran into on the way.
4. The best is offered, with a little in favour of the one offered before; and none at all if none is worth it, for then
   it is better to fly on and take what comes next.

**A start** is judged differently, too. A car that stands has no arc yet, only the pull of its arm, so its first line is
the better the more of it goes ahead, and ahead is where the thumb points, not where the hop took the car. Judged like any
other swing, it took hold of what was beside and above it in one place out of five, and hung there. Now it is at 18 m/s
0.7 s after the press. The same goes for a car that was on its wheels a moment ago (0.35 s), however fast it drove: it
has speed, and no arc either. From flat out on the road it gets 92 m down the street in the first four seconds, where
driving on would have been 84. In front of a house (within 20 to 40 m) nothing of this applies: there the way is up
(§3.12).

**A turn** has three rules of its own, since what is late or far away does not get the car round. The arm reaches out at
once. It takes hold of what is right there, as one does of a lamp post, where a line down a street is never shorter than
the way of half a second. And an arm that hangs on the right side already, but on the wrong thing (on the next block, with
the side street in between), changes its grip as soon as there is something clearly better for the turn (`stickGrip`).

**Back**, which is 115° or more off the way the car goes, is a turn like that, only that what gets the car there stands
behind it. Nothing behind the car used to be offered at all: with the stick pulled back the arm still took the next hold
ahead, and the car flew on for as long as it took to swing out. Now it looks there, on both sides, for either arm will do;
the faster the car the further back, for on a short line it comes round into the front it holds on to. `thumb.mjs turns`
is the measure: a car in full swing, and what its thumb wants is suddenly behind it. It is on its way there (8 m/s) after
1.0 to 1.1 s, nine times in ten within 2.4. That was 1.8 to 2.7 s, and 3.5 to 4.9.

**The next ring of a course** is known to the arm as well (`Simulation.setThrough`), because a player who follows a line of
rings points about that way and not exactly at them. A swing that goes through it counts for more (`aimThrough`), and so
does one that lets the car fly through it afterwards; in flight the arm leaves the car alone if it is about to go through,
and reaches out sooner if it would pass below. The line through the ring is the middle of the street (§3.2). It is no
magnet: a player who points elsewhere goes elsewhere.

## 6. Skill, and the bots that measure it

What there is to get better at: letting go in time, low for speed or late for height, falling far and catching the swing
low, corners without slowing, a tap that saves a bad line, tricks between two swings, a line round the whole city.

Bots play the simulation without a screen. They are how movement is tuned, and the tests hold them to it:

| Bot | Where | What it is for |
| --- | --- | --- |
| *Masher* | `src/sim/bots.ts` | Random sides for random times. It must average at least 15 m/s and spend less than 30 % of its time on the ground, on every assist level. |
| *Skilled* | `src/sim/bots.ts` | Releases in the window, picks sides towards a waypoint. It must follow the course and be no slower than the masher (5 % of slack). |
| *Thumbs* | `tools/bots/feel.mjs`, `thumb.mjs`, `drive.mjs` | One thumb on the stick, one on HAND, no better than a person's: a blind rhythm, letting go when told, or never. They are how the stick's swing was tuned (§4), and how the car drives (§3.10). |
| *Planner* | `src/modes/bot/` | Thinks ahead by simulating its moves. It drives every course with both control schemes, sets the medal times and picks the daily courses (§11). |
| *Thumb* | `src/modes/bot/thumb.ts` | Does what the game says, a little late: it plays the flow trials for their medals (§11.2). |
| *Robot* | `src/story/robot.ts` | Plays the story when nobody else does (§19.9). |

The first two play with two hands. **One target is not met.** The skilled bot was meant to be 1.8 times as fast as the
masher. On the stand-in world it is 1.0 to 1.3 times as fast. `tests/sim/bots.test.ts` keeps the target as a test that is
expected to fail, so that the day it is met is noticed.

## 7. Assist levels and accessibility

**Swing assist** (Settings → Driving) is Relaxed, Standard or Pro; §3.9 has the numbers. It also sets how exact a high
five must be: perfect within 0.15, 0.10 or 0.065 s (§23.1).

| Setting | Default | What it does |
| --- | --- | --- |
| Swing assist | Standard | the tuning table, and timing |
| Show what a hand would grab | on | the anchor markers |
| Subtitles | on | every spoken line, with its speaker |
| Camera shake | on | knocks and landings |
| Reduce motion | off | the camera stays level, hardly follows an arc, keeps half its shake and does not kick; fewer speed lines and particles; the interface fades instead of moving (there the system's own setting counts too) |
| Music, effects, voices | 80 %, 90 %, 100 % | three volumes |

Nothing is lost by failing, scenes can be skipped, and the two hands' markers differ in shape as well as in colour
(§12.2). Every text in the menus is checked for a contrast of at least 4.5 : 1 (`tests/ui/harness/contrast.mjs`).

## 8. Camera

There is no camera control, so the rig (`src/sim/camera.ts`) has to be right on its own. It frames the hero, never the
anchors, and it swings along: a good part of what an arc feels like is what the view does. It looks down into the fall,
sweeps low over the street with the car, and looks up at the sky on the way out.

| | |
| --- | --- |
| Place | behind the travel, 6.5 m (9 m at 45 m/s) and 1.5 to 2.5 m up |
| Field of view | 62° up to 8 m/s, 80° from 36 m/s, so an arc runs through most of it; 4° of kick on a perfect release, 7° on a slingshot |
| Look-ahead | 0.3 s of travel, at most 10 m, and where the hero's acceleration will have taken it 0.28 s from now: the view leads into a turn or a fall |
| Follows | critically damped springs: yaw 4 rad/s, pitch 2.8 (3.4 in a dive), speed 2, and 5 for falling back |
| Falls back | up to 1.1 m as the hero gathers speed, and closes in again as it slows |
| Looks down | 0.85° for each m/s of fall, at most 35°; up 13° at the most |
| Low over the road | comes down with the hero by up to 0.9 m, and lets it move in the picture as it does in the street |
| Banks | up to 7° into a turn, and up to 8° towards the line the car hangs from |
| Shakes | at most 0.35 m and 2.5°; trembles a little from 25 m/s |
| Up a wall | turns to face it, looks 38° up it and stands 40 % further back; hauled up a house the same, and level again over the last 16 to 5 m below the edge |

- **A wall is a road folded up.** Going up it counts as going at it, so the view turns to face the wall, and the stick
  pushed up goes on meaning up the wall. While an arm pulls the car up (§3.12) it turns there 2.5 times harder, and the view
  is on the roof before the car is.
- **Never inside a wall.** Rays look where the camera is, where a fall will take it in 0.4 s and where a turn will in
  0.12 s. With no room behind, it climbs over the hero (25° or 50°, at most 70° down); otherwise it slides in along the
  line of sight and comes back out more slowly. Trees, lamps and other furniture it passes through.
- **Narrow screens.** Views narrower than 3 : 2 widen the field of view to keep what a 3 : 2 screen shows across
  (`fitFov` in `src/app/world.ts`).
- **The dive** from the menu (`divePose` in `src/app/GameApp.ts`) flies from orbit to the chase pose along a great
  circle in 2.8 s; most of the turn happens high up, the drop comes after.
- **The story's camera** (`src/story/camera.ts`) takes over during scenes: a shot is a function of time (`around`,
  `beside`, `dolly`) and is moved out of houses before it is shown (§19.7).
- `node tools/camera/jank.mjs` measures how smooth the rig is behind the bots on the real city.

## 9. World

Three generators make the world: the planet is **Tiny Planet**'s, the streets are **Spline-road-mesh**'s, the buildings'
shapes are **BuildingInterior**'s (Storey). The game adds the plan that ties them together: where the city lies, where
its streets run, which building stands on which lot, what it looks like close up, and who lives there (§25).

### 9.1 The planet

- **Shape.** Tiny Planet's *Pocket* preset with the seed 5150 (`src/world/planet/config.ts`), or any number from the
  *New planet* screen: one or two continents, big soft hills, a sea, forests by climate, villages.
- **Size.** The city's ground is a sphere of 700 m. Round the planet it is 4.4 km, about 2.5 minutes at 30 m/s. The
  horizon lies 50 m away from a street, 205 m from 30 m up and 375 m from 100 m up; the ground falls away 7 m over
  100 m.
- **Human scale.** Pocket is a diorama. The game sets trees at about 10 m, keeps villages and props out of the city, and
  lifts the clouds to 232 m over it. From orbit they hug the planet and the towers stand out of them.
- **It holds still.** No spin and no tilt: planet-local space is world space, and the sun goes round (§9.7).
- **The same on every device.** Terrain mesh (144,000 vertices) and prop budget (5,000) do not depend on the quality
  tier, because the simulation stands on them.
- Clouds, Moon, sky, sea and night lights are the game's own (§27).

### 9.2 One city on the coast

**Handover** is one round city on the coast of the main continent, about a kilometre across. The rest is nature.

- **Where.** Its centre is at 21° N, 72° W on every planet. `tools/city/site.mjs` chose that spot for the default
  planet; on others the terrain decides what the city looks like there.
- **Outline** (`src/world/site.ts`). About 520 m from the centre in 128 directions, less where the sea or steep land is
  nearer, never under 330 m. Inlets under 60 m are filled in.
- **Ground.** Flattened to one level, 4.6 m above the sea, with a ramp back into the terrain: 80 m long inland, 15 m at
  the shore.
- **The map.** The city is laid out flat (*the chart*, §15.3) and bent onto the sphere: the scale is 1.03 at the centre,
  1 at about 250 m and 0.9 at the edge, and angles are true everywhere.

### 9.3 Street plan

`src/world/layout/` makes the plan from the seed ([README](../src/world/layout/README.md)).

- **The Ring**, a boulevard with a planted median, circles downtown 200 m from the centre. **Eight radials** run from
  its corners to the edge. **The Edge Road** closes the city, along the hills inland and along the quays on the sea
  side. There are no dead ends.
- **Neighbourhood grids** fill the cells in between, 76 to 118 m apart by district and turned up to 12°, so the street
  direction changes from one neighbourhood to the next. No two roads meet at less than 38°.
- **Widths with footways:** boulevard 26.4 m, avenue 21.4 m, street 13.1 m, old-town lane 11.3 m. Traffic drives at most
  13.9 m/s on the first two, 11.1 on streets, 8.3 in lanes.
- **Street canyons** are 16 to 30 m from facade to facade: wide enough to see down, narrow enough to swing across.
- **The same in every browser.** Engines round a sine or a length differently in the last bit, and a city is full of
  exact ties for such a bit to decide. Nothing may be decided by a hair ([how](../src/world/layout/README.md)): the city
  that tests, bots and medals know is the one on the phone.
- The default city has 96 roads, 122 junctions, 321 lots, 561 street lamps and 476 trees.

### 9.4 Districts

| District | Where | Buildings | Height | Swinging |
| --- | --- | --- | --- | --- |
| **Downtown** | inside the Ring | glass and concrete towers round the Needle | 60–150 m | fast, high, long drops |
| **Midtown** | round the Ring, inland | offices, mixed facades | 25–80 m | the all-rounder |
| **Old town** | the two neighbourhoods most on the shore | three- to seven-storey houses, pitched roofs, narrow lanes | 9–25 m | low anchors: zips and roof runs |
| **Park** | part of an inland neighbourhood | lawns and trees, ringed by tall buildings | – | trees, open sky |
| **Harbour** | along the shore | warehouses, cranes, a water tower | 8–20 m, cranes about 40 m | few anchors: plan your line |
| **Residential** | beyond about 330 m inland | five- to fourteen-storey blocks | 15–45 m | steady rhythm |

Heights fall towards the edge, so the skyline is one peak. **Landmarks:** the Needle (roof at about 146 m, the tip of
its spire at 180 m), three harbour cranes, a water tower, and one plinth in a square that waits for a statue (§24.1).

### 9.5 Buildings

Every lot is a building from Storey: an outline, storeys, setbacks, a style per district, a flat, hip, gable or shed
roof ([README](../src/world/buildings/README.md)).

- **One mesh at every distance.** A building is its *massing*, about 70 triangles, merged into one mesh per 128 m cell.
  One shader draws everything on it: windows as holes in the wall, the glass, the room behind it with somebody in it,
  shops with their goods, lit windows by night. Nothing is swapped, so nothing pops.
- **The massing is also the collider**, closed and grounded, and whatever is solid on a roof is added to it.
- **Anchor features** are read off the building's data: corners of roofs and ledges, tops of fire escapes, the spire's
  tip, crane jibs, the water tower's rim.
- **Dressing** ([README](../src/world/dressing/README.md)): awnings, balconies, laundry, tanks, roof gardens, one giant
  bagel. Near pieces fold into the wall over the last third of their range; what makes the skyline is always there. What
  is solid and what is drawn come from the same code, so a thing cannot be solid where it is not seen.
- **Signs** ([README](../src/world/signs/README.md)): 134 shops, posters, murals, billboards, screens, all in one
  painted atlas. They show the player's own photographs and turn to the car as its fame grows (§24.1).

Dressing and signs are made after one can already play, and appear a second or two later.

### 9.6 Countryside and street furniture

- **Beyond the city:** about 5,000 trees, rocks and houses, 2,000 of them the forest round the city, which is thickest
  at its edge, so one can swing out of the streets into the trees. Trees are anchors.
- **In the city:** street lamps along every road, trees along the boulevard and in the park, benches, hydrants, stalls
  and everything else that flies when it is hit (§25.3).
- **A tree is solid in its trunk only.** A car drives, falls and swings through the crown, and the leaves answer: a burst
  going in, a trail through it, a last one coming out, a few when a hand takes hold up there, and most of them when the
  trunk is hit. They are the tree's own: green or blossom in the city, needles, petals or fronds outside. The tree leans
  and rocks back, and a rustle goes with it. `src/world/crowns.ts` knows where every crown is, `src/play/foliage.ts` what
  happens in it, `src/world/closeTrees.ts` how the tree takes it.
- **No tree stands in front of the lens.** The ten nearest that could, or that are rocking, are drawn by a shader of their
  own, which opens their leaves along the line from the lens to the car. All the others keep the cheap one.
- **What sees a tree** (whether a spark can hang here, whether that ring can be flown through) still sees all of it: there
  are two views of the world, one with the crowns and one without (`LeafyWorld`).

### 9.7 Day and night are places

The planet does not turn. The sun goes round it, so the hour depends on **where** you are: drive far enough and it is
evening.

- **The setting** (Morning 7.45, Day 13.2, Golden 17.02, Night 23.3) is the solar time at the city's centre. *All of it*
  (`cycle`) starts at 15.6 and lets a day pass in 12 minutes.
- **A mission has its own hour** and returns to the player's afterwards.
- By night windows, shops, neon and lamps light up, the headlamps throw light on the road, and the Moon casts the
  shadows. About 3,700 lamps are one small map of the city that every surface looks up (§27.2).

### 9.8 Finding your way

- The city is crossed in half a minute. The Needle stands at the centre and is seen from everywhere; the sea is on one
  side, the hills on the other.
- What the story or a course wants has a **pin**: over the thing when it is in view, else an arrow at the edge of the
  screen, clear of the controls and the cards.
- **The map** (§24.6) shows streets, courses, the next mission, landmarks and what has been found, and puts the car down
  at any of them.

### 9.9 Scale at a glance

| Ground radius | City | Buildings | Street canyons | Tallest | The car |
| --- | --- | --- | --- | --- | --- |
| 700 m | about 1 km across | 321 | 16–30 m | the Needle, 180 m | 2.62 × 1.48 × 1.40 m |

Speeds: 21 m/s driving, 29 boosting, 20 to 45 swinging, 55 falling.

## 10. The hero: a car with arms

There are no animation clips. The pose is computed every frame from the simulation's state, so whatever the physics
does, the car follows. `src/character/index.ts` is the guide to this part: what the app must call, what it costs, how
the wardrobe works.

**The car.** A small round car, two colours, headlights for eyes, a grille for a mouth, with black rubber-hose arms in
white gloves out of its side windows. Three fingers and a thumb, a cyan cuff left and a magenta one right. It is
modelled in code as clay (`clay.ts`), has about a hundred bones and one shader in three parts (body, face, everything
else: §15.7), and is five draw calls and about 35,000 triangles. It never speaks: everybody talks to it, and it answers with its hands.

**How it moves** (`carPose.ts`, `arms.ts`, `face.ts`):

| State | The car |
| --- | --- |
| Driving | tyres on the road; rolls out of turns, squats and dives with the throttle; the fists jog along |
| Drifting | the nose turned in against the travel, rolled further, the inside hand down on the road, the other flung out |
| Swinging | hangs from its arm by the window, nose along the travel; on two arms the roof turns to the anchors |
| Falling, diving | the nose follows the travel; arms up like on a roller coaster |
| Landing | squashes and bounces by the impact; a hard one is a barrel roll |
| Trick | turns about its own middle by exactly the angle the simulation says |
| Wall-run, water, perch | on the wall, skimming, sat on the edge |
| Crash | crumples and bounces; the eyes go dizzy |
| Left alone | drums on its roof, checks its nails, waves at whoever holds the phone, falls asleep |

**Who moves a hand**, strongest first: the play layer and the story (`HeroActing`: at full weight the palm is exactly on
its target in that frame), the simulation's line, the actor's own wishes (`actor.ts`). An arm is rubber: it reaches as
far as it is asked, sags when slack, is straight when taut, and snaps back into its window. An arm that has been taken
away leaves a spring in its socket.

**What it is told** (`contracts/story.ts`): a gesture (`gestures.ts`), a mood, somewhere to look, something to carry, a
disguise, arms in or gone. Every pose goes through springs, so gestures start with a wind-up and end with an overshoot.
**The wardrobe** (§24.3): paints and eyes are numbers in the one shader; gloves, hats, wheels and glasses are meshes
built on first use. Changing clothes compiles nothing.

**The first hero** was a person in a suit and a scarf, and its code is still in `src/character/` (`createCharacterView`:
`view`, `model`, `rig`, `pose`, `layers`, `ik`, `gait`, `scarf`, `lines`). The game no longer creates it; the sandbox
scenes `character` and `modes` do, and `fx` with `biped=1`. It works like this: pose layers, blended by state and speed;
a procedural gait and two-bone IK for the legs; joints follow their targets through critically damped springs, with a
hand reaching in about a tenth of a second and a crouch that deepens with the landing; the scarf is a chain in the wind.

## 11. Free Swing, courses, planets

A mode decides what is being attempted and draws its own hoops and sparks
([`src/modes/README.md`](../src/modes/README.md)). The story runs inside Free Swing.

### 11.1 Free Swing and sparks

The city with no timer. The run keeps tallies: style points, top speed, longest chain, circuits round the Ring. Up to
about 150 **sparks** (140 on the default planet) hang along good swing lines, on roofs, on landmarks, in the park and in
the countryside; each is found once per planet.

### 11.2 Nine courses

Each opens when the one before it has been finished once, however slowly. The clock starts with the first move.

**A touch of the hoop counts as through it:** the car is no point. With its middle up to 1.5 m outside (`RING_TOUCH`) a
wheel or a hand still goes through, and nobody who has seen that wants to be told that they missed.

**A missed ring is gone:** it costs three seconds, and the next one lights up. Going past it is missing it, at any height
and up to 45 m to the side, and flying through a later ring counts the ones before it as missed. Nobody has to turn round,
which was the least enjoyable thing one could do in a city like this.

| Course | Kind | Gold / silver / bronze |
| --- | --- | --- |
| Avenue Run | rings along a radial, 319 m | 15 / 19 / 26 s |
| Find the Flow | reach flow level 3 | 15 / 18 / 25 s |
| Corner Whip | rings round corners, 432 m | 21 / 26 / 35 s |
| Old Town Hop | rings through the lanes, 325 m | 16 / 20 / 27 s |
| Perfect Ten | ten perfect releases in a row | 30 / 38 / 52 s |
| The Ring | rings round downtown, 621 m | 30 / 38 / 52 s |
| Downtown Slalom | rings, 495 m | 25 / 32 / 44 s |
| The Summit | from the street to the Needle's tip | 21 / 26 / 36 s |
| City Circuit | one lap of the Ring, 1,285 m | 49 / 62 / 86 s |

**Medal times** are measured: the planner bot (§6) drives every course on planet 5150 on Standard with each control
scheme three times, the best run counts, and gold, silver and bronze are 1.15, 1.45 and 2 times the slower scheme's
(`src/modes/medals.json`). Two courses are measured otherwise. The flow trials count how well one lets go, which the
planner tries in its head first; with the stick they are played by a thumb that answers the light as late as anybody. And
the Summit goes by the stick's time alone, because two hands cannot climb a wall; whoever does nothing but climb, from the
street to the tip, needs 27 s and has a bronze. After a change to the streets or to movement run
`node tools/modes/medals.mjs`.

### 11.3 The course of the day

The same for everybody, a different one every day by the calendar of the device, only on planet 5150. The courses come
from 60 numbers in `src/modes/daily.json` that the bot has driven beforehand (505 to 818 m, eight rings or more, 17 to
34 s, one ring missed at most); `node tools/modes/daily.mjs` finds new ones. Finishing pays once a day, more for each day
in a row up to seven (§24.2). Its time is forgotten the day after.

### 11.4 Planets

The default planet, 5150, is the same for everybody. *New planet* takes a number or rolls a die; story progress,
clothes, fame and medals go with the player, sparks, gloves and billboards belong to the planet.

## 12. Interface

Plain TypeScript, DOM, CSS and SVG over the canvas: no framework, no images, one typeface drawn for the game
([`src/ui/README.md`](../src/ui/README.md)). It is told what to show through `StoryUI`, `MetaUI` and the HUD's `update`,
and answers through callbacks; it imports nothing of the simulation or the renderer. One unit (`rem`) is 10 px on a
phone of 844 × 390 and grows half as fast as the screen.

### 12.1 Main menu

The title on the left, the planet turning on the right, both live. The big button says *Play*, and from the commercial on
*Continue* with the name of a mission: the one that was left in the middle, or else the next; round it are Garage, Map,
Album, Courses (with a calendar leaf while today's course is undriven) and Settings, and in the corner the planet's
number and the Credits.

**Continue goes on exactly there**: in the middle of a mission at the beginning of the beat one had got to, also after
the game was closed (§19.1), otherwise in the free city. **It dives the camera from orbit to the car** (2.8 s), which by
then stands where it goes on, on its wheels, with the street round it alive for the last part of the way. There is no
dive to the commercial, to the Moon, or into the sky two missions begin in: those come out of the dark, or out of the
white. Pressed before the city is ready, it waits under the loader and then dives, even in a new game (PLAN §11.3). The
first press also unlocks the sound.

### 12.2 HUD

Quiet until something happens; the middle of the screen belongs to the car.

| Where | What |
| --- | --- |
| Top left | pause, and the card with what is wanted at the moment |
| Top right | the speedometer (km/h, the flow meter as bulbs round its rim), the fame level and how far to the next, the bolts; below it the chain (§23.6) |
| Left edge | high fives in a row |
| Lower corners | the stick, HAND and SLAP; with two hands an indicator for each hand |
| On the way | pins and edge arrows (§9.8) |
| Middle, now and then | a prompt for what to press, a word shouted when something went well |

The colours of the hands are the same everywhere: cyan left, magenta right. In the world, anchor markers show where a
hand would go (a ring left, a diamond right); with the stick only the arm that is next has one, faint until it is time to
let go of the last. When it is, the HAND button lights up under the thumb (§3.4). When HAND would take the car up a house
or to a marked place (§3.12), chevrons on the button point up. What is marked up on a roof stands in the picture just where
the points of the chain do, so those fade while a pin is on them. A frame of play creates no elements and reads no layout.

### 12.3 Feedback

Every press is answered in the frame it arrives in: the button moves, the arm fires or fizzles, a sound plays. Phones
that allow it vibrate, gamepads rumble. Good things are said three ways at once: seen, heard, written.

### 12.4 Settings, storage, quality

| Drawer | Settings |
| --- | --- |
| Sound | music, effects, voices, subtitles |
| Driving | controls (stick or two hands), swing assist, show what a hand would grab |
| Picture | time of day, quality (Auto, Low, Medium, High, Ultra; §27.4) |
| Comfort | camera shake, reduce motion, show the first steps again, forget everything |

Everything is stored on the device and nowhere else: `localStorage` keys `pocketswing.settings`, `.progress` (version
3), `.album` and `.day`; photographs in IndexedDB. The keys keep the game's old name so that nobody loses a save.
Loading checks every field; what cannot be read is kept under `<key>.corrupt`, and without storage the game runs from
memory.

### 12.5 Learning to play

With the stick the first mission teaches: driving, HAND, SLAP and letting go, each when it is first needed. On the way out
the car swings and is told to let go when HAND lights up; on the way back it learns that the arms take turns while HAND
is held, and that it goes where the stick points. That is all there is to swinging. Hints name the key, button or touch
control in use.

With **two hands** a short tutorial runs in Free Swing the first time: hold right → let go → hold left → alternate →
release on the upswing → tap to zip → hold one side longer to turn. It can be skipped, and *Show me the ropes again*
(Settings → Comfort) has it shown at the next Play from the menu. With the stick the same button brings the first
mission back, from the top.

### 12.6 Pause and results

- **Pause** (also when the page is hidden): Resume, Map, Photo, Settings, Beep, Menu, and a sixth tile that is Restart in
  a course, *Not now* in a mission and the Album elsewhere. A mission waits exactly where it is: its script takes no step
  (§19.2).
- **Not now** is the way out of a mission: the car stays where it is, everything the mission has put on the street goes,
  and whoever has asked stands there again with a question mark. **Menu** is no way out of it: Continue goes on with it.
- **After a course:** the medal, the time and where it lies between the medals, the best time, again or next.
- **After a mission:** the front page of *The Handover* with a photograph from the mission, what it paid and what it
  unlocked.

## 13. Sound

Nothing in the game waits for sound. [`src/audio/README.md`](../src/audio/README.md) has every event, cue, scene and
level; this section says how it fits together.

| Source | Made | In the game as |
| --- | --- | --- |
| Synthesiser: the car, arms, wind, city, the funk | in the player's browser at start-up | nothing to download, about 21 MB of buffers |
| Workshop: hands, props, vehicles, crowds, horns, big moments | by `tools/audio/foley/` | packs of takes, `public/sfx/*.mp3` (about 4 MB) |
| Band: strings, brass, a kazoo's relatives, a choir | by the same workshop | packs `band-…`, and pieces written as text in `src/audio/score/pieces/` |
| Cast | by `tools/voice/` (§13.4) | `public/voice/<line>.mp3` (6.4 MB, each loaded when needed) |

### 13.1 Effects

- **The car** is an engine whose revs follow speed and throttle, tyres that scrub and squeal in a drift, and a roar
  while it boosts. Its *footsteps* are the tyres on asphalt, gravel, grass, planks and water; up a wall every one of them
  is a glove patting on as well.
- **The arms** shoot out with a "byoing", slap onto the wall and snap back, each panned to the hand's side. **At the
  bottom of an arc** the arm creaks with the weight and the air rushes past, both louder the faster the car goes, and the
  rush more so near the road. **The moment to let go** is a soft note of the music's current chord, and **a perfect
  release** the bell that answers it, one step of the scale higher for each in a row.
- **The high five** is the most important sound in the game: a clap and a ring in tune, higher with every one in a row.
- **Everything that can be hit** has its own character, louder with speed. Horns answer in the music's key.
- **The place:** wind by speed and height, city hum near the streets, birds by day and crickets by night, the pavement's
  murmur, heard from where the camera is.

### 13.2 Soundtrack

One hook runs through the whole game: *car, with, arms*, answered by two hands. D major, 110 beats a minute. While one
drives and swings, the music is **adaptive** (`src/audio/intensity.ts`):

| Situation | Layers |
| --- | --- |
| Menu | pads and a soft arpeggio |
| Driving about, slow | pads, bass |
| Swinging, faster than 17 m/s, or boosting | + drums and chord stabs, guitars |
| Flow level 2 | + full drums and arpeggio, a crowd that sings |
| Flow level 3 | + lead melody |
| A course | the driving variant, drums on |
| Results | a calm groove |
| A long fall | everything through a closing low-pass |
| Pause | whatever was on, 10 dB down and muffled |

Layers come in on the bar and stay a few seconds after they are no longer wanted. **Scenes** have pieces of their own,
chosen by `AudioScene`: the commercial, title cards, dialogue, errand, chase, sneaking, boss, floating, the Moon, sad,
finale, credits, the garage's radio.

### 13.3 Mix and platform

- Three volumes (music, effects, voices) into one limited output. Music gives way 6 dB when somebody speaks and makes
  room for big moments.
- Levels are set at the output, in LUFS: conversation −26, play and chases −16.5, finale and credits −15.5, voices −13
  to −16. `tools/audio/levels.mjs` measures them. The mix was set by measuring, not by ear (PLAN §11).
- iOS unlocks sound only in a gesture (`touchend`, `pointerup`, `click`). It follows the silent switch, is suspended
  while the page is hidden, and comes back with the next touch after a call.
- With every cache full the sound holds about 60 MB.

### 13.4 Voices

Every line is in `src/story/script.ts`: its id is its file name. Four channels say how a voice is treated: `announcer`,
`radio`, `world` (from where the speaker stands) and `off`.

- `tools/voice/record.mjs` has the lines spoken by a text-to-speech service and puts them through the cast's processing
  chains. `tools/voice/recorded.json` ties each recording to the words it was made from, and
  `tests/audio/recordings.test.ts` fails when a line was rewritten and not recorded again.
- A line whose file is missing, late or blocked is silent for as long as it would take to say it (0.7 s and 0.058 s per
  character), with its subtitle. So a mission never depends on sound.
- One speaker at a time. Barks from the pavement go round the queue.

## 14. Effects

`src/fx/view.ts` answers events by itself and offers `burst(kind, at, direction, scale)` to everybody else. All that
flies is one buffer of 1,024 particles whose paths the graphics processor works out, so what is thrown costs the
processor once, at birth.

| What | When |
| --- | --- |
| **Bursts**, 22 kinds: dust, confetti, stars, feathers, pizza, melon, moondust … | hits, landings, tricks, the story |
| **Leaves** in the tree's own colour, tumbling down after the car | through a crown, and out of it after a knock at the trunk (§9.6) |
| **The high five**: a comic's star, strokes, a ring in the air | larger and more golden the squarer the hands met, more of everything for each in a row |
| **The crash**: a comic's star at the car's nose, glass, bolts, sparks | through a vehicle (§3.11); a ring of dust where that comes down again |
| **Dust, dirt, spray, tyre smoke** | driving, landing, wall-runs, water, rain |
| **Drift sparks** | white-gold, then blue, orange, purple as the drift charges, with a burst at each colour |
| **Boost flames** | from the exhaust while the mini-turbo lasts |
| **On the road:** rubber, headlamp light, the shade under the car | drifts and hard braking; by night; always |
| **Ribbons and trails** | from flow level 2, off the hands on lines, and the trail chosen in the garage |
| **Speed lines** | from 24 m/s or so, denser with the flow level, so they come with the bottom of a swing and go with its top; a jolt with a good high five |
| **The wake** | dust and litter off a dry street the car sweeps low over, more the lower and the faster |
| **A star at the shoulder** | when it is time to let go |
| **Anchor markers** | always, unless switched off (§5) |
| **Sparks and rings** of the modes (`src/modes/view.ts`) | glowing orbs that bob; glowing hoops with an arrow to the next one |

Reduce motion halves the particles and thins the speed lines. The effects are at most six draw calls. Lit windows and
lamps at night belong to §9.7.

## 15. Technical design

### 15.1 Stack

TypeScript (strict, ES modules), Three.js 0.186 and WebGL 2, built with Vite, shipped as static files. Two more
libraries: `three-mesh-bvh` for ray casts, `polygon-clipping` for the building generator's roofs. The game runs in the
browser because all three generators did, and because a browser game can be run, photographed and played by bots in the
container it is written in.

### 15.2 The three generators

Each is **vendored**: copied under `src/vendor/`, pinned to the commit it came from, changed only by patches marked
`// SWING:`. [`VENDOR.md`](VENDOR.md) lists every patch with its reason.

| Copy | From | The game uses | The game replaced or changed |
| --- | --- | --- | --- |
| `vendor/tinyplanet` | Tinyplanet @ `ca47de3` | terrain and its worker, props, terrain and sea renderer | flat ground under the city, height queries, props of human size kept out of it, its own light; post chain, sky, clouds and Moon are now in `src/render/` |
| `vendor/roads` | Spline-road-mesh @ `49f60e7` | splines to junctions to paving, kerbs and markings | shorter pieces so that roads bend onto the sphere, level footways, a coarser far build |
| `vendor/storey` | BuildingInterior @ `b4210b9` | data model, facades, roofs, the massing | lifted out of its page into modules, held to the original by golden tests |

### 15.3 Coordinates and units

| Frame | Is | Used by |
| --- | --- | --- |
| **Planet-local metres** | the origin at the planet's centre, +Y through the north pole | simulation, world queries, everything the game builds |
| **Chart metres** | the flat city: the origin at its centre, x east, z south, y up; a stereographic map | layout, map, places; `src/world/chart.ts` is the only mapping between the two |
| **Planet radii** | the game's group scaled by 1/M, M about 689 m | the vendored planet renderer |

**Roads** are cut to pieces of 2.5 m while flat and bent vertex by vertex. **Buildings** are made in their own frame and
placed whole, standing on the local up, with a skirt that reaches below the curved ground.

### 15.4 Loading

1. **Boot.** `index.html` paints a waiting picture before any script. The renderer and the loader follow.
2. **Generate in workers**, all from one seed:
   1. the planet's worker: terrain (flattened under the city) and countryside props;
   2. the city's worker: the layout first, then roads and street furniture, last the roads for views from high up.
3. **Buildings**, in a worker of their own as soon as the layout arrives: massings, colliders and anchors; when these
   are out, the dressing, the rooms' pictures and the signs.
4. **Colliders** are merged and their BVH is built in a worker; then the spawn and the sparks and courses are found.

The menu shows as soon as the planet can be drawn; *Play* works when step 4 is done. The studio's stage and a mission's
furniture are built between frames, a few milliseconds at a time. `LoadTimings` (`src/app/world.ts`) has the time of
every stage.

**Targets:** menu in under 3 s, playable in under 8 s on an iPhone 12. Nobody has measured them on a phone yet (PLAN
§11).

### 15.5 Simulation

- **No rendering imports, no DOM** in `src/sim`: the same code runs in the browser, in Node tests and in bots.
- **Fixed steps of 1/120 s**, at most 0.25 s caught up in one frame. Deterministic for a seed and an input stream: a
  replay is a recording of the input.
- **Order of a step:** input due in this step → timers and buffered presses → lines in flight → hold to turn, street
  steering, release boost → forces → integrate → line constraints → collision → contacts become modes → heading → flow
  and near misses → aim → snapshot.
- **It sees the world only through `WorldQuery`** (`contracts/world.ts`): ray, sphere, ground at a point, anchor
  features near a point, the street near a point, how fast a thing moves.
- **What it outputs:** a `PlayerSnapshot` every step, and a list of `GameEvent`s for everybody else.
- **What others may ask of it** (`SimRuntime`, `src/app/runtime.ts`): `setGravity`, `setArms`, `setTricks`,
  `setSpeedLimit`, `push`, `tow`, `addFlow`, `teleport`, and of its camera `look`, `zoom` and `punch`. Nothing else
  changes how the hero moves.

### 15.6 Collision and queries

| Layer | File | Adds |
| --- | --- | --- |
| Static world | `src/world/physics/staticWorld.ts` | one BVH over buildings, landmarks, the trunks of trees, what is solid on roofs and in squares, the terrain beyond the city; the city's ground and the sea as spheres |
| Crowns | `src/world/crowns.ts`, `physics/leafyWorld.ts` | where the leaves are (a grid of eggs); the world as it looks, for whoever has to see or to place something |
| Streets | `src/world/streets.ts` | centre lines and widths in a grid |
| Bodies | `src/world/bodies.ts` | up to 512 moving boxes (§25.1), kept by whoever moves them |
| Another ground | `src/world/roundWorld.ts` | a ball with a relief to drive on: the Moon. Everybody keeps asking the same object |

`OBJECT_IDS` in `contracts/world.ts` says who owns which range of ids. Budgets: anchor search at most 0.5 ms per hand
and update, player collision at most 0.3 ms a step (`node tools/bots/bench.mjs`).

A sphere sliding along a wall must not be shoved where one of the wall's triangles ends and the next begins. A contact
with an edge therefore only counts if no face has a better claim to it, however the wall was cut into triangles.

### 15.7 Rendering

- **One light for everything.** City, planet, car, people and Moon take their light from one chunk of shader code
  (`src/render/shaders/light.ts`) through the material factory (`litMaterial.ts`): sun or Moon through the shadow maps,
  sky, lamps, weather. §27 describes it, [`src/render/README.md`](../src/render/README.md) explains it.
- **Culling.** The horizon hides everything beyond about 650 m from 30 m up. Each cell and chunk is horizon- and
  frustum-culled; road paint is hidden beyond 250 m; countryside props beyond a distance use a mesh with a fifth to a
  tenth of the triangles.
- **From high up**, the buildings' cells are drawn merged by sector and the roads from a coarser build.
- **Repeated things are instanced**, one draw per system. A tier changes uniforms and counts, never a program.
- **No mesh building on the main thread**: workers, or a few milliseconds a frame.
- **Shaders are compiled before their first draw**, in the background where the browser can: a few at a time, in one line
  for everybody (`src/render/programs.ts`). Nobody draws with one, or asks anything of it, before it is finished: whoever
  does waits for the graphics driver, and on a PC the whole browser waits along.
- **Shaders are kept short.** A browser on Windows has every one of them compiled by Microsoft's compiler, which knows no
  functions: each call is written out in full, with everything that it calls in turn. The car's one program had 16,200
  instructions that way and took 49 s, the garage's 41 s, and no phone and no test had ever noticed. Now none has more
  than 5,000 (`tests/app/graphicsCard.test.ts` holds every program of the game to that), the longest takes 5 s, and all of
  them together 46 s where it was 115, on one core in the container. What keeps a shader short: ask for a costly thing in
  one place, and tell that place what for; go over things that are alike in a loop, which counts once; put into a table
  what is always the same; give parts that have little in common a program each.
  [`tools/shaders/README.md`](../tools/shaders/README.md) has the numbers and how they were taken.
- **Nothing is asked for that Direct3D does not have.** That same compiler may turn a shader down, and then nobody is
  told: the browser calls the program linked, puts the reason into its log, and lets go of the picture at the first draw
  with it. It was the smoke. Its vertex shader looked into a shadow map with `textureLod`, for which there is no
  instruction (X4532); the plain `texture` does the same there, and is fine. So every PC with Windows lost the picture in
  the moment the city was ready, had it painted again, lost it over the first puff once more, and was kept from the
  graphics card after that (§15.8). Three things stand against another one:
  - `tests/app/graphicsCard.test.ts` reads every program of the game for a look of that kind.
  - Before anything is published a machine with Windows is asked: its browser compiles every program
    (`tools/shaders/ask.mjs`), and the game is walked through in it (`KILL=never` with `tools/scripts/lost.mjs`).
  - Should one get through all the same, the game reads that log too, and leaves out whatever would be drawn with such a
    program (`turnedDown` in `src/render/programs.ts`). Then there is no smoke, and Settings says why.
- **For phones:** closed meshes with back faces culled, compact vertex formats, no `discard` in opaque shaders (but for
  the ten trees nearest the lens, §9.6), a pixel ratio well below the screen's.

### 15.8 Phones, offline, lost context

- **Installed from the browser** (Add to Home Screen): full screen, its own icon, starts without the network. There is
  no native build.
- **Offline.** A service worker (`scripts/sw-template.js`, production builds only) keeps every file of the build except
  the voices; a line is kept when it is first heard. It starts when the city stands, and takes what the page has already
  fetched from the browser's cache. After a release the page itself is new with the first visit, because pages come over
  the network first; then there is nothing to offer, and the new copy takes over without a word unless another tab still
  has the old version open. Whoever has it open is asked, and it waits for their yes: a home-screen app may stay open for
  days (`src/ui/pwa.ts`).
- **Landscape.** A web app cannot lock the orientation on iOS: held upright, the game pauses behind a card that says to
  turn the phone.
- **Safe areas** come from `env(safe-area-inset-*)`; `?insets=` pretends to have them. The HUD keeps clear of the notch,
  the picture goes under it.
- **The picture follows the box it is in**, as observed after layout and checked every half second, because iOS can
  report a rotation before the new layout exists.
- **Hidden page:** pause, and the sound is suspended.
- **The graphics card can go away** (a "lost WebGL context"), with all that was on it: a phone takes it from a page when
  memory is short, a PC when its graphics driver has fallen over something, or the browser over one of our own shaders
  (§15.7). Mostly there is another one a second later. But Chrome takes a page that has lost it twice within two minutes
  for the cause and gives that page none any more, neither on the old canvas nor on a new one. Pressing F5 ends that at
  once; a page that reloads itself has to wait until two minutes have passed. And after the third time no page gets one,
  until the whole browser has been closed and opened again. (Measured, by killing the browser's graphics process.) So:
  - The game pauses and saves, the loader comes down (*Painting it all again*), and nothing is drawn until everything has
    been compiled anew, two programs at a time. Drawing at once asks the driver for all of it in one frame, which is how a
    second loss used to follow the first.
  - What was painted is painted again (`src/render/canvases.ts`): shop signs, liveries, the cards people hold up, the set
    of the commercial. When Chrome's graphics process dies it takes the content of every 2D canvas and every
    `ImageBitmap` of the page with it, so nothing relies on one that was painted a while ago: a picture is let go of as
    soon as the card has it, and whoever painted it does so once more when the card asks again, behind the loader, in a
    few tenths of a second altogether. The photograph on the billboards is kept as numbers in the page's own memory, and
    a mission that had taken one for its front page takes another.
  - From then on less is asked of the card: a tier lower (§27.4), programs in twos, and no garage made ready before
    somebody goes there. A device where it keeps happening starts a tier lower.
  - If there is none to be had, a card says so (**CAR WITH PICTURE?**): what helps at once, and how long it will be
    otherwise. As soon as a new page would have a picture, this one reloads itself, at most once in ten minutes. A game
    that is started while the browser still says no shows the same card.
  - The device remembers the last losses for two weeks (`src/app/losses.ts`): when, what the game was doing, which shaders
    were being made and which had been turned down, on which card. Settings → Picture shows the last one in small print,
    for somebody to read out. When a cause has been found and mended, `LOSSES_VERSION` goes up by one, and what was
    written down before counts for nothing: nobody goes on with less for a fault that is gone.

### 15.9 Testing

| What | Where | Checks |
| --- | --- | --- |
| Unit and property tests | `tests/`, one folder per part, in Node | chart round trips; energy never rises with the assists off; a line never exceeds its length and stretch; the same input gives the same run; no input leaves the car stuck; no lot on a road; the building generator's golden files |
| The story without a screen | `tests/story/` | on planet 5150: every mission played to its end by the robot, skipped through, left in the middle, with nothing left behind, and **taken up again at every beat** (`continue.test.ts`: the car stands on something, in nothing and in plain sight, and the rest plays to its end; `SEEDS=1,77` for more planets); a free city that leaves the car alone; every street moment met, passed by and interrupted (and a place for it found on two more planets); every line short enough for one breath, and read as it is written |
| City life | `tests/life/` | ten minutes of traffic without a crash or a jam; people on the pavement, hands where a glove passes; no garbage made |
| Sound | `tests/audio/` | levels, keys, timing; every line recorded as it is written |
| Bots | `tools/bots/`, `tools/scripts/realbots.mjs`, `tools/modes/play.mjs` | speed, time on the ground, corners, every course |
| What is asked of a graphics card | `tests/app/graphicsCard.test.ts` | city, life, car, effects and sets on a card that exists on paper: no shader program is long, none asks for what Direct3D does not have, all are made before the first picture that needs them, nobody wants anything of one that is not finished, and all are made again after a loss; the picture fits into the card's memory on any monitor |
| The real game in a browser | `tools/shoot.mjs` with `tools/scripts/*.mjs` | headless Chromium with software WebGL: screenshots, console errors, a mission at a time (`story.mjs`), the flow through the menus (`flow.mjs`), a graphics card that goes away at every stage, and one whose process dies and takes the painted pictures along (`lost.mjs`) |
| The same on Windows | `.github/workflows/pages.yml`: `tools/shaders/ask.mjs`, `lost.mjs` with `KILL=never` | through Direct3D and Microsoft's shader compiler: no program is turned down, and the graphics card is there from the commercial to the Moon |
| The interface with real touches | `tests/ui/harness/` | multi-touch, rotation, keyboard, contrast, cost of a frame |

A test that is expected to fail (`it.fails`) records a target that is not met. What none of this can tell is in PLAN
§11.

### 15.10 One frame, and how to drive the game from outside

`src/app/GameApp.ts` is one loop and one state machine: loading → menu → dive → play ⇄ pause, and results after a
course. A frame of play runs in this order; every event on the way goes through one queue to everybody:

> input, or the story's while it holds the reins → clock (slow motion, hit-stops) → city life → simulation, then the
> camera rig → mode → play layer → story → hero, posed between the last two steps → camera, the chase's or the story's →
> effects → world (shadows, culling) → sound → HUD → draw

`FramePacer` gives each frame a whole number of the display's refresh intervals, so motion is even at 30, 60, 120 and
144 Hz; one frame never plays more than 0.1 s.

For tools the game hangs its hooks on `window.__sandbox` (see `installHooks`). The ones used most:

| Hook | Does |
| --- | --- |
| `ready`, `playable`, `state()` | how far loading is, which state the app is in |
| `play()`, `pause()`, `resume()`, `quit()` | the buttons |
| `stick(x, y)`, `action(down)`, `slap(down)` | the controls |
| `mission(id, done)`, `moment(id, done)`, `challenge(id)` | start something, with the missions in `done` counted as done |
| `robot(on, options)` | the story plays itself (§19.9) |
| `ff(seconds, fps, draw)` | runs the game ahead without waiting for the clock |
| `teleport(position, heading)`, `teleportNear(x, z)` | puts the car somewhere |
| `snapshot()`, `events()`, `stats()`, `timing()`, `measure(frames)` | what is going on, what it costs |
| `loseContext()`, `restoreContext()` | takes the graphics card away, and gives it back; the second resolves when everything is painted again (§15.8) |

`tools/film.mjs` films the game frame by frame with a stopped clock, so that it is smooth however slow the machine is;
`tools/trailer/` holds the shots of the trailer. Both use the same hooks.

## 16. Performance budgets

| | Phone (Low to High) | Desktop (Ultra) |
| --- | --- | --- |
| Draw calls, main pass | 200 | 450 |
| Triangles, main pass | 900,000 | 3 million |
| Triangles, the two squares of shadow round the car | 650,000 | 1 million |
| Main thread per frame | 9 ms on an iPhone 14, of which at most 1.5 ms of simulation | 6 ms |
| GPU memory | 300 MB | 900 MB, 1 GB on a 4K monitor |
| Allocation in hot paths | none | none |
| Work on the main thread at once | 8 ms | 8 ms |
| Download before play | 4 MB; voices are loaded as they are needed | |

The first game was planned for at most 150 draws and 800,000 triangles on an iPhone 12. Several comments quote that
number, and parts of the city still keep to it.

**How they are measured.** Tests hold single parts to their costs (the aim, the hero's pose, the garbage a crowd makes).
The whole game is measured by hand, before and after a change:

| Command | Tells |
| --- | --- |
| `node tools/shoot.mjs game --touch --no-shot --script tools/scripts/perf.mjs` | draws and triangles by pass and by kind, main-thread time, in eight views on each tier |
| the same with `--init tools/device/phoneGl.js` | what lies in GPU memory on each tier, what is sent to it per frame, and everything that asks more of WebGL 2 than its smallest device must give |
| the same with `tools/scripts/load.mjs`, on a production build | every stage of loading, long tasks on the main thread |
| `--init tools/device/slowDriver.js`, with any script, `&driver=400` in `--query` | whoever draws with a shader program before the graphics driver is finished with it, or asks it anything (§15.7) |
| the same with `&refuse=particles` and `KILL=refused` for `tools/scripts/lost.mjs` | whether the game does without a shader that the driver turns down, as a browser on Windows does it (§15.7) |
| `--init tools/device/shown.js --script tools/scripts/flash.mjs` | every frame that is darker or lighter than those round it |
| `--init tools/device/strictGl.js --script tools/scripts/invalid.mjs` | pixels that are no colour, answers the shading language leaves open, and corners that are nowhere, on a graphics card that forgives nothing |
| `--script tools/scripts/cost.mjs`, before a change and after | how much work the shaders are, in seven views |
| `node tools/bots/bench.mjs` | the cost of a simulation step |
| `?stats=1` in the game | frame rate, main-thread time, draws, tier, pixel ratio, load times, on any device |

Counts are exact everywhere. Times in the container come from software rendering and do not say what a phone takes.

## 17. Risks when changing something

| If you change … | … then | Guarded by |
| --- | --- | --- |
| the seed 5150's planet, streets or buildings | medal times, the 60 daily courses and every mission's places move | `tools/modes/medals.mjs`, `daily.mjs`; `tests/story/missions.test.ts` |
| a movement number | courses, chases and the race with Car With Legs change | the bots (§6), the same tools |
| the building generator | lifting the building generator out of its page must not change what it makes | golden tests against BuildingInterior's own files (`tests/buildings/golden.test.ts`) |
| a spoken line | its recording no longer says it | `tests/audio/recordings.test.ts`; `tools/voice/record.mjs` |
| the id of a line, mission, sticker, item or course | saves and recordings no longer find it | nothing: do not rename ids |
| the shape of `Progress` or `Settings` | old saves must still open | `tests/meta/`, `tests/ui/`; `src/ui/progress.ts` |
| a shader's defines per tier | switching tiers starts to compile, a hitch of seconds | the tier tests ("compiles nothing new") |
| what a shader draws into the scene | one pixel that is not a number is a black square over the whole screen for a frame, on graphics cards only | `tests/render/sane.test.ts`; `invalid.mjs` (`src/render/README.md`) |
| the size of the canvas, anywhere but in `ViewSize` | a black frame each time | `tests/app/viewSize.test.ts`; `flash.mjs` |
| a spring, or anything that is moved a step per frame | at a tenth of a second, the longest frame there is (`GameApp`'s `MAX_DT`), a stiff one flies apart: with stiffness k, damping c and a step of h seconds, k h² + 2 c h has to stay well under 4 | `tests/life/crowd.test.ts`; `FPS=10 npx vitest run tests/story/missions.test.ts` |
| something that builds geometry in play | a dropped frame on a phone | `perf.mjs`, long tasks in `load.mjs` |
| what a mission puts on the street | it is still there afterwards | the mission tests leave each one in the middle |

Fill rate on phones is the largest unknown: a sky, an atmosphere and a city on every pixel. The tiers and Auto (§27.4)
are the answer; on a phone nobody has measured them yet.

## 18. Not in the game

Multiplayer, leaderboards, combat, damage, anything that costs money, analytics, accounts, walk-in houses, a native app.

Ideas that were set aside: ghosts of your best run (the simulation is deterministic within one browser engine, but
`Math.sin` and its relatives may round differently in another, so runs could not be compared between browsers), other
kinds of planet from the generator, bridges across the harbour.

## 19. The story and how a script runs

Everything under `src/story/`. A mission is written once, in the words a script would use, for whatever city it finds
itself in, and plays in the game as in a Node test.

### 19.1 The campaign

`story.ts` runs it: the commercial once, mission 1, and then in turns

1. **roaming:** somebody stands in the city with a **?** over their head. The next mission starts when you **high-five
   them**. Until then the city is yours, street moments go on (§22), and Nana may ring about the last mission, once.
2. **a mission**, at its own hour of the day, ending with the front page of *The Handover* and a photograph that was
   taken during it. Mission 9 runs straight into 10.

**Nothing begins that nobody has asked for.** Only mission 1 after the commercial and mission 10 after 9 follow by
themselves. For whoever has walked out of those there is Pip, with a question mark like everybody else: in the free city
no clock runs that would take the car anywhere. (There was one once. Whoever came back to the first mission by way of the
menu had six seconds of a free city, and was then thrown into the sky, under the title they had already seen.)

**A mission that is left in the middle is not over.** At the beginning of each of its beats (§19.3) `Progress.story`
gets a **bookmark**: which mission, which beat. Whoever leaves for the menu, for a course or for good finds it there:
Continue sets the stage for that beat, puts the car where it would be by then, and goes on. It is gone when the mission
is done, when *Not now* is pressed (§12.6), and when the map takes the car somewhere else. A mission picked from the map
always begins at the top.

After the last mission, every time it is played, come the credits. Finished missions can be played again from the map (a
tenth of the fans, a quarter of the bolts). With every mission done the Moon hangs nearer and larger over the high
street; it opens its eyes after the eighth. `Progress.story` keeps what is done and which calls have been made.

### 19.2 Flows

A script is a **flow** (`flow.ts`): a generator that yields once per frame of play. `yield* k.wait(1)` looks at the
clock, `yield* k.until(…)` at the world. There are no promises, so a flow stands still when the game is paused, can be
dropped at any point (its `finally` blocks run), and does the same in every run.

### 19.3 The stage

A flow is handed a **stage** `k` (`stage.ts`): everything a mission may ask for. Whatever a stage puts out (people,
vehicles, markers, a sky, a rule) belongs to it and is cleared away when it ends, however it ends.

| | Words |
| --- | --- |
| Structure | `beat` (a part of a mission that can be come back to), `part` (a stage within the stage), `fork` (beside the script), `attempt` and `fail` (try again), `own` (undo this at the end) |
| Time | `wait`, `until`, `event`, `each`, `slow` |
| Speech | `say`, `talk`, `chat` (while the play goes on), `call` (the phone), `cast` (this body speaks for that voice) |
| For the player | `objective`, `prompt`, `hint`, `teach`, `marker`, `reach`, `title`, `shout`, `fade` |
| People and things | `actor`, `adopt`, `walk`, `crowd`, `hire` (a vehicle), `piece` (furniture), `body` (a moving solid), `traffic`, `sweep`, `clearRoad` |
| Hands | `five` (somebody holds a hand up), `thing` (something to slap), `catcher` (somebody to throw to), `armless`, `armed`, `wish` |
| Picture and sound | `look`, `turn`, `photograph`, `burst`, `cue`, `music`, `visit` (another world) |
| Scenes | `scene`, `converse`, `answer`, `closeUp`, `overCar`, `overThem`, `portrait`, `moonView`, `drive` |

**Markers** are more than signposts: what they mark is where HAND goes (§3.12; `Story.goals`, no more than eight). One that
only says where something is, a rival to be raced or a van to be followed, is made with `aside: true`, and the arms leave
it alone.

**Beats.** A mission is a row of `k.beat(name, script, before)`. Taken up at its third beat, it passes over the first two
and calls the third one's `before`, which arranges what those would have left behind: where the car stands, what it
carries, who is there already and who hangs on to whom. Coming from the second beat, all that has happened by itself, and
nobody calls it. What every beat needs (the people, the street, the sky) is put out before the first of them.

### 19.4 The host

`host.ts` lists everything of the game the story may touch, as one interface. The app fills it in `GameApp.ts`; the
tests fill it with "cardboard people and an interface that only takes notes" (`tests/story/theatre.ts`). A script never
reaches past it.

### 19.5 Places

Scripts name no coordinates of a particular city. `places.ts` is the location scout: it reads the layout, checks by
asking the world, and answers with a **spot** (a point for the feet, an up, a way to face).

| Ask for | With |
| --- | --- |
| a piece of road | `stretch(near, length, {district, minWidth, maxWidth, turn, avoid, clear})`, then `on`, `lane`, `kerb`, `reversed` |
| a roof | `roof(near, {min, max, within, atLeast, district, view, …})`, `room` round it, its `edge` |
| somewhere open | `square`, `meadow`, `water`, `landmark` |
| the state of a spot | `sees`, `clearView`, `lookout`, `blocked`, `floor` |

### 19.6 Words

`script.ts` holds every spoken line as `[name, speaker, text]`; its id, `<scene>.<name>`, is the name of the recording
and what scripts, tests and tools call it. `speech.ts` gives the floor to one speaker at a time and drives subtitles,
mouths and the place a voice comes from. `quips.ts` lets the Announcer comment on what the player does, and passers-by
shout. One rule of the plot is written into the words: in the commercial the Director shouts for *a hand*, and somebody
hears it.

### 19.7 Scenes and skipping

- `k.scene(…)` takes the reins (`hero.ts`: the car drives through a scene by the same physics, on input the story makes
  up), puts up the cinema bars and hands the camera to a **shot** (`camera.ts`), a function of time. `converse` finds
  its own angles.
- At every cut whatever stands between the lens and its subject steps out of the picture (`lens.ts`).
- **Skipping** plays the rest of the scene at once in the dark, in steps of 1/30 s, so the world is as the scene would
  have left it. A scene that has not ended after 4,000 steps is an error.

### 19.8 Furniture, vehicles, another world

`pieces.ts` and `sets/` make 23 kinds of stage furniture (podium, clamps, Nana's house, a table on a crane's hook, letters
as big as a car), instanced, with room for 192 at once; a mission names what it needs (`furniture`) and it is built between
frames beforehand. `ride.ts` is a hired vehicle: it hops over whoever drives into it (§3.11). `visit` swaps the ground for a
ball with a relief: the Moon (`sets/moon.ts`).

### 19.9 The robot

`robot.ts` plays the story when nobody does: goes to whatever is marked, meets every hand, slaps every thing, throws to
every catcher and turns every page; what takes real skill is granted (`k.wish`). It says whether a mission **can be
finished**, not whether it is fun. `tests/story/missions.test.ts` uses it on every mission, and so does the real game
for pictures:

```bash
MISSION=pizza DONE=arms EVERY=3 FOR=120 node tools/shoot.mjs game --size 1280x640 --dpr 1 --no-shot \
  --query quality=medium --script tools/scripts/story.mjs --out shots/pizza
```

### 19.10 Adding a mission

1. A file in `missions/` that exports a `Mission` (`mission.ts`): giver, place, hour, reward, front page, scenes,
   furniture, the names of its beats, `play`. Its header comment says in three lines what it is and what it teaches.
   A beat is a scene or a task, and never longer than one would care to play again. Add it to `missions/index.ts`.
2. Its lines in `script.ts`; until they are recorded they are silent and take their time.
3. New furniture in `sets/`, a new kind of thing to the contracts first.
4. `npx vitest run tests/story`: played, skipped, left in the middle, taken up again at every beat.
5. Look at it with the command above, at 844 × 390 and 1280 × 640, then play it.

## 20. The missions

| # | Title | Giver, hour | What happens | What it teaches | The joke | Fans, bolts |
| --- | --- | --- | --- | --- | --- | --- |
| 0 | **A CAR.** (`advert.ts`) | – | The commercial. Somebody asks for a hand; two arrive; the set collapses; you fall towards the planet | one press | the fine print: "Hill not included." | – |
| 1 | **CAR WITH ARMS?** `arms` | – (Pip), 16.9 | Pip holds a hand up, then a whole street does; a cat has to come down from a roof | driving, SLAP, HAND, letting go | a city that has waited for this | 500, 100 |
| 2 | **CAR WITH PIZZA?** `pizza` | Olive, 14.4 | Five pizzas before they are cold: a balcony, a balloon, a table on a crane's hook, the roof of a bus, Norm's table | carrying, throwing; the city has an upstairs | people on cranes get hungry too | 1,500, 150 |
| 3 | **CAR WITH HAT?** `hat` | Mayor, 9.4 | A chase after a hat along the ring road, then the Mayor's speech, in five gestures | a chase, gestures | the best speech the town has ever been given | 3,000, 200 |
| 4 | **CAR WITH LEGS?** `legs` | Legs, 15.6 | A race over the roofs to the Needle against the professional | swinging with speed | the rival has a full stop where the car has a question | 6,000, 250 |
| 5 | **CAR WITH TICKET?** `ticket` | Norm, 17.7 | Shake a clamp off, send eight back, then the Clamp-o-Matic, three rounds | slapping things out of the air | "That was the whole budget" | 10,000, 300 |
| 6 | **CAR WITH COW?** `cow` | Bo, 16.9 | Gravity is down to 0.6 and six cows float; an arm's worth of car brings one down | holding on to what moves | "They do that." "They do not." | 25,000, 350 |
| 7 | **CAR WITH DISGUISE?** `disguise` | Norm, 10.8 | 200 m past six temptations in a cardboard box; then a pram full of melons runs away | holding both buttons, and not touching | a car drawn on a box on a car | 50,000, 400 |
| 8 | **CAR WITH FRIENDS?** `friends` | Perigee, dusk | People drift off the ground; catch ten and Norm in one chain, lighter with each | flying gently with a load | MAN WITH WHEELS? | 100,000, 450 |
| 9 | **CAR WITH MOON?** `moon` | Perigee, 22.6 | Up the Needle and through the sky, an arm 1,500 m long, a drive on the Moon, and the arms go back to whom they belong | climbing; a tiny world | the Moon never fell, it wanted to see | 250,000, 500 |
| 10 | **CAR WITH NANA?** `nana`, then **CAR WITH ARMS.** | – (Pip), 16.6 | The fall home without arms; the city catches the car; a drive at a normal speed; Nana has knitted sleeves | nothing: it is the ending | the question mark falls off | 500,000, 1,000 |

- **The first and the last** follow on the commercial and on the Moon by themselves; Pip asks only whoever has walked out
  of them (§19.1). In the first, hers is then the high five it is about, and nobody falls out of the sky a second time.
- **What can go wrong:** the race (4) can be lost and the test (7) failed, and both start again from near by. Friends (8)
  and height (9) can be lost and are got back. Pizzas (2) cannot (§23.4).
- **What is up high hangs where a car gets to.** Table three (2) is a slab on the crane's hook, 7 m square and about 30 m
  over the street, and not the tip of the mast, where there is no room for anybody else (`Places.jib`). The stair to the
  Moon (9) winds round the Needle, but down among the houses each step hangs where there is room round it and a clear way
  from the one below (`loose` in `missions/moon.ts`). `tests/story/marks.test.ts` goes up both on several planets.
- **The credits** (`credits.ts`) are a road with twelve names in letters as big as the car, which can be driven over.
  The fine print uses the player's own numbers. After them the Moon waves, and after the Moon comes the morning, with
  sunglasses.
- The Moon moves with the chapters: 1 to 9 times its size, 15° to 72° up, back to 2.6 times and 20° when the story is
  over.

## 21. The cast

| Id | Who | In a line |
| --- | --- | --- |
| – | **The Car** | You. Never speaks. |
| `gary` | **The Announcer** | Has read four thousand commercials and must finish this one |
| `nana` | **Nana** | Ordered the car. Rings to ask where it is. Is knitting something long |
| `pip` | **Pip** | Nine. The first to put a hand up |
| `mayor` | **Mayor Biggs** | A very small mayor under a very tall hat |
| `norm` | **Inspector Norm** | Department of Normal Vehicles. Glides |
| `perigee` | **Professor Perigee** | Has been trying to tell somebody about the Moon |
| `legs` | **Car With Legs** | The established act. No question mark |
| `olive` | **Chef Olive** | *Slice of Life*. A late pizza is a tragedy |
| `bo` | **Farmer Bo** | Has cows and a relaxed attitude to where they are |
| `director` | **The Director** | Of the commercial. Only ever heard |
| `moon` | **The Moon** | Very old, and shy |
| `cat` | **Mister Business** | Always on top of something |
| `crowd1` … `crowd6` | **The people of Handover** | Six voices for the pavement |

Actors live in `src/life/cast/`: a `Player` (where it is, what it was told) with a `Part` (what it is made of), all
drawn by one `Troupe` (full detail within 34 m, a shadow within 70 m, further through a longer lens). Which gestures and
moods there are is in `contracts/story.ts`; `?scene=cast` shows everybody.

## 22. Street moments

Small scenes for whoever comes by (`moments.ts`): written like missions, one at a time, about 110 m ahead of the car,
half a minute long. Nobody is sent to them. The first comes 16 s after roaming begins, the next 34 s after one that was
seen or 12 s after one that was missed; the one seen least is next, and none of the last five. Whoever shoots past at
swinging speed has not missed it: the scene waits, and its marker comes back. A scene is over when the car is 240 m away,
unless it rides along with it.

| Moment | From | What it wants |
| --- | --- | --- |
| `queue` | start | a high five for everybody in a bus queue |
| `learner` | start | a friendly push for a learner driver who has been at the junction since Thursday |
| `balloon` | start | Pip's balloon back; its name is Kevin |
| `photo` | start | a picture of two tourists, taken by the car; it goes up on every screen in the city |
| `cleaner` | start | a way down for a window cleaner |
| `dance` | start | six steps after a street dancer |
| `olive`, `mayor`, `legs`, `norm`, `cow`, `perigee` | after their missions (`perigee` after `cow`) | a pizza caught, applause, a race to the corner, a secret high five, a cow off a crossing, a wave at the Moon |

A moment that goes well pays 90 fans times the audience (§24.1) and 30 bolts the first time, 35 and 10 after that.

## 23. What the hands do

`src/play/` lies between the simulation, which knows a car with two lines, and the city. It runs after the simulation's
steps, decides what each hand does, passes knocks on, and scores what happened. The names and numbers are in `hands.ts`,
`moves.ts`, `chain.ts`, `carry.ts`, `throws.ts`.

### 23.1 The high five

A palm within 5.6 m is met by SLAP. A press counts up to 0.55 s early or 0.16 s late. **Perfect** is within 0.15, 0.10
or 0.065 s (Relaxed, Standard, Pro) of the moment the hands are level. Holding SLAP puts both arms out and takes every
palm on the way, good but never perfect. High fives in a row count up while no more than 7 s pass between them. With two
hands palms are taken by themselves.

### 23.2 What SLAP means

In this order: something carried is **thrown** to whoever in reach wants it; else the best thing near is **slapped**
(something of the story's, a palm, a loose thing within 3.7 m, a vehicle within 3.9 m, a wall within 3.2 m); else, on
the road, it is the **horn**; in free air with nothing in reach it is a **trick**. Held near a vehicle's bumper, a hand
holds on and is **towed**; pressed in a turn the car **slides** round it (§3.10), and does not hoot. In the hop over the edge
of a roof (§3.12) it is a slap or a throw, and never a trick.

### 23.3 Tricks

The stick chooses: ahead a front flip, back a back flip, aside a roll or a spin, centred jazz hands. A tap is one whole
turn, holding goes on. Landing within 75° of the wheels (Standard) pays boost (§3.10) and points; otherwise the car
wipes out for 1.1 s.

### 23.4 Carrying and throwing

What is carried costs the hand that holds it: that arm throws no lines. A load on the roof leaves both hands free. A throw
always arrives: what the player does is get near enough and look good.

**Driving never costs a load.** A tower leans with every turn, further and further, until everybody is sure that it falls;
then the arm gets under it, and it comes back up (`CARRY.brink`, 0.62 rad). That is worth points (BALANCED DIET, 14), and
the car looks worried in the meantime. It used to drop its topmost piece there, and whoever drove as one does in this city
kept running out of pizzas; but whoever has to creep about for five of them is not swinging through a city. What there is
to the round is where the tables are. The mess that belongs to it comes from somewhere else: the restaurant's own van
stands in the road, full of pizzas.

### 23.5 Time

`GameClock` stops the world for a blink on a high five or a crash, and slows it when a script asks. It counts real
seconds, so nothing gets stuck.

### 23.6 The chain

Everything stylish adds a link. The fuse is 3.4 s on the ground and burns slower in the air (0.4) and on a line (0.3).

> fans = points × multiplier × 0.25 × audience

The multiplier is the number of **different** things in the chain and one more for every ten links, at most 30. The same
move again is worth less each time. When the fuse runs out, the chain is banked. A wipe-out takes the multiplier and
leaves the points.

| Points | |
| --- | --- |
| Lines | swing 5 to 13, perfect release 20 and more in a row, slingshot 30, zip 6 |
| Tricks | 16 to 24 a turn, jazz hands 6 for each half second |
| Hands | high five 14, perfect 28, more in a row; a slap 10; holding on 14; up a house 10; a tower caught at the brink 14; a delivery 25 to 45 |
| Wheels | drift 10, 20, 35 by its charge; through a vehicle 6 to 16 by its size; landing on one 25; riding on one or behind one 12 a second |
| Places | near miss 12, wall drive 15, water 15, through a crown 6 to 8, hang time up to 60, a glove or a billboard 60 |

## 24. Fame, bolts, garage, stickers, map

`src/meta/` listens to the game and keeps `Progress` true; it draws nothing.

### 24.1 Fame

| Level | Fans | Audience | | Level | Fans | Audience |
| --- | --- | --- | --- | --- | --- | --- |
| Normal Car | 0 | 1 | | Famous | 50,000 | 50 |
| Unusual Car | 500 | 2 | | Household Name | 120,000 | 100 |
| Local Oddity | 2,500 | 5 | | Legend | 300,000 | 220 |
| Talk of the Street | 8,000 | 11 | | Bigger Than the Moon | 1,000,000 | 400 |
| Talk of the Town | 20,000 | 24 | | | | |

The audience multiplies what a chain is worth, so a level takes about as long at the top as at the bottom. The city
shows fame: more hands along the street, adverts and murals that turn to the car, the blimp's news, from Legend a statue
with six arms.

### 24.2 Bolts

Sparks 10, a lost glove 50, a billboard 25, a perfect high five 1, a new fame level 100, medals 25, 50 and 100, missions
100 to 1,000, and the course of the day 30 times the days in a row (up to 7). A few hide in parking meters and garden
gnomes. Bolts buy looks and sounds, nothing that helps.

### 24.3 The garage

95 things in eight slots (`catalogue.ts`): 18 paints, 13 gloves, 20 hats, 10 eyes, 9 wheels, 9 trails, 10 horns, 6
engines. 8 are there from the start, 58 cost bolts, 17 come from missions, 7 from fame, 3 from lost gloves, 2 from
medals. Looking is trying on. The ids are in every save: never rename one.

### 24.4 Stickers

120 on ten pages (`stickers.ts`), 14 of them rare, 7 behind a riddle. Every one reads the tallies that are kept anyway
(`Progress.stats`), so an old save gets its stickers when it is opened.

### 24.5 Things to find

On every planet 24 lost gloves, all left ones, wave from roofs, meadows and pavements and are found by a high five. The
billboards are paper: drive through one and it is pasted up again later (`finds.ts`).

### 24.6 Map and album

The **map** is a paper one: the next mission, missions to play again, courses, landmarks, the gloves that were found. A
pin says what is there, and *Go* takes the car there. The **album** holds the stickers, the front pages, the player's
photographs and a page of numbers nobody asked for.

## 25. City life

`src/life/` puts everything alive into the city: traffic, people, loose things, the sky, the cast, updated in this order
before the simulation steps. Everything lives round the car and is used again. Building it is spread over frames, and
each system is drawn in one or a few draw calls.

- **25.1 Moving solids.** A `DynamicBody` (`contracts/life.ts`) is a box with a velocity: a bus, a boat, the blimp, a
  cow. Its owner writes it once a frame; the simulation moves it on within the frame. The car can stand on it, hang from
  it, be towed by it and run into it, and the owner hears about it (`onTouch`: bump, crash, land, slap, grab). One with a
  mass gives way (§3.11).
- **25.2 Traffic.** 15 kinds of vehicle on the real street plan, driven twenty times a second. They stop for the car,
  honk, drive round it, wake up when touched, and fly when driven through (§3.11). A few roads are being dug up. There are
  boats in the harbour.
- **25.3 Loose things.** 32 kinds, from bins and hydrants to melons and gnomes, laid out by district. They sleep where
  they belong; a blow wakes them; they are put back when nobody looks. A hydrant's jet lifts the car.
- **25.4 People** live within 112 m of the car. A **director** plans raised hands along the kerbs ahead, a run on one
  side, then a gap, then a run on the other, spaced in seconds of the car's own speed. They jump out of the way of a car
  that comes too near. Groups for scenes come from the same crowd.
- **25.5 The sky.** A blimp that always turns left and comments on the news, four hot-air balloons, pigeons and gulls.

| | Low | Medium | High | Ultra |
| --- | --- | --- | --- | --- |
| Vehicles moving, parked | 18, 40 | 26, 60 | 60, 140 | 70, 160 |
| People, dogs | 64, 3 | 84, 4 | 160, 7 | 320, 12 |
| Loose things drawn, lying about | 170, 48 | 230, 60 | 460, 120 | 520, 140 |

## 26. Photographs

- **The story's.** `k.photograph()` takes the next frame as the player sees it. It goes onto the front page, the city's
  screens and a third of its billboards.
- **The player's.** Photo mode, from the pause screen: the world stands still and the camera does not. Hour, exposure,
  focus, eight filters, six frames, a pose for the car (`src/app/photo.ts`, `src/ui/photo/`). The picture is 1920 ×
  1080.
- **Kept** in the browser's database (`src/app/pictures.ts`), 960 px wide: every front page and the player's 24 latest.
  Nothing is uploaded.

## 27. The look

[`src/render/README.md`](../src/render/README.md) explains this part to whoever changes it. Two rules: everybody asks
for the picture through one `LookState` (`contracts/look.ts`), and one piece of shader code lights everything.

### 27.1 Hour, weather, look

`LookState` has the hour, rain, snow, wet, fog, wind, the Moon, exposure and colours, blur and focus, a filter.
Missions, the photo mode and tools write into it, and the renderer glides there. With `snap` it cuts. A mission's
weather is over when its stage ends.

### 27.2 Light

One key light with shadows, the sun or late at night the Moon, and a fill from the sky. Added to it: the city's light
map (every lamp, shop and screen, one lookup), lit windows, neon, headlamps, wet ground that mirrors. A night is dark
with pools of light in it: the map's light has an upper limit, and the streets show 40 % of it.

### 27.3 Passes

Shadow maps (two squares round the car every frame, for which the city's small things are chosen one by one:
`src/render/shade.ts`; the planet's map a slice a frame while the light moves) → clouds,
when the camera is below them → scene → clouds, when it is among or above them → contact shadows and beams, half size →
reflections in the wet, half size → composite (haze, fog, exposure) → bokeh → bloom → film (motion blur, focus, film
curve, grade, grain, lens).

### 27.4 Quality tiers

| | Low | Medium | High | Ultra |
| --- | --- | --- | --- | --- |
| Pixel ratio, samples | 0.6–1, none | 0.75–1.5, 2 | 1–2, 4 | 1–2, 4 |
| Pixels at most, as many as a monitor of | 2.1 million, Full HD | 3.7, 2560 × 1440 | 5.2, 3440 × 1440 | 8.3, 4K |
| What it draws into takes, on a phone; at most | 20, 66 MB | 75, 235 MB | 160, 470 MB | 310, 900 MB |
| Shadow maps: planet, car | 1024, 512 | 2048, 1024 | 2048, 2048 | 4096, 4096 |
| Clouds: size (twice that from space), steps | 0.25, 20 | 0.3, 28 | 0.4, 38 | 0.5, 56 |
| Contact shadows, beams | – | 2×2, 5 | 2×3, 9 | 3×5, 16 |
| Reflections in the wet | sky only | 11 steps | 15 | 20 |
| Bloom; motion blur | –; – | yes; – | yes; 8 taps | yes; 20 |
| Rooms behind windows | – | rooms | and people in them | and people in them |
| Dressing on the walls, small things within | 130, 60 m | 180, 90 m | 220, 110 m | 300, 150 m |

**What a tier costs.** Low needs four passes on a dry street: clouds, scene, composite, film. The others add two at half
size for contact shadows and beams and nine to eleven ever smaller ones for the bloom; rain adds one, focus another.
What costs a phone most is pixels, so the pixel ratio is the first thing to go.

**A large monitor is not drawn pixel for pixel.** 4K is eight times a phone's picture, and with four samples and all the
passes each pixel takes up to 90 bytes: High took 690 MB there, and 1.1 GB on a 5K one, which not every PC has to give.
So each tier has a most, and beyond that the screen is taken for a smaller one (`pixelRatiosFor`), for Auto as well.

**Auto** starts on Medium on phones and tablets and on High elsewhere, looks for the pixel ratio that fits the frame
time, and then leaves it alone: it remembers what was too much, stops short of it on the way back up, and tries it again
after 15 s, and after twice as long each time it still is. When a step down makes nothing faster the smallest picture is
tried, and if that does not help either it is not the pixels (a display held at 30 Hz): everything back, and still for a
while. When the smallest is too slow it drops a tier. A desktop with time to spare climbs to Ultra. Switching compiles
nothing, and the canvas gets its new size right before a frame is drawn, because giving it one wipes it.

A graphics card that has let go of the picture (§15.8) gets a tier less than it had, whatever the setting, and Auto does
not climb any more. Settings says so beside the quality; whoever then chooses one gets what they chose.

## 28. The studio

`src/studio/` draws sets of its own instead of the world, with the same car on them: the **commercial** (a black void
with moving light, then the studio round it, which falls over) and the **garage** (a warm workshop with a turntable).
`enter`, `shot`, `cue`, `set`, `leave`; `warm` makes a set ready in the background. It has its own light: six softboxes
mirrored exactly in the paint and a floor that mirrors, without shadow maps. The car directs itself in the garage and
has opinions about what it is given.
