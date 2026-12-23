# CAR WITH ARMS? — game design

A cartoon car with arms on a tiny planet. You drive it like a kart round a city that wraps all the
way round a pocket-sized world, drifting through its corners, and at the press of a button an arm
shoots out of a window, super long, grabs a building and you swing. Landscape, iPhone first.

The game began as *Pocket Swing*, a web-swinging hero, and most of this document was written for
it: where it says the hero, read the car; where it says a line, read an arm (the physics is the
same). The car, its driving and its controls are §2.4, §3.10 and §10.

This document is the design. [`PLAN.md`](PLAN.md) is how it gets built: the milestones, the
sub-agent workstreams and the order they run in.

---

## 1. Pillars

1. **Flow.** Momentum is the game. Chaining swing into swing without touching the ground should
   feel good within ten seconds and still feel good after ten hours.
2. **Easy to swing, hard to master.** Two inputs and a forgiving aim assist get anyone moving.
   Release timing, line choice, dives, zips and slingshots separate a good run from a great one,
   and the difference is measurable: a skilled run is at least 1.8× as fast as a button-masher's
   (§6, and the bot test in PLAN.md).
3. **A whole world in your pocket.** The planet is small enough to swing round in about two and a
   half minutes. The horizon curves away, streets disappear over it, and from high up you see the
   whole globe.
4. **Built for a phone held sideways.** Two big touch zones, no virtual stick (Free Swing is
   trying one: §2.4), no camera control, each hand's indicator showing whether it has an anchor
   before you commit, 60 fps where the device can do it.

---

## 2. Controls

### 2.1 Two touch zones

The screen is split down the middle. A touch that **starts** in the left half belongs to the left
hand until it ends, wherever the finger slides; the same for the right. One touch per hand: a
second finger on a side that is already held is ignored.

| Input | What happens |
| --- | --- |
| **Press** a side | That hand fires a line at the anchor currently marked on that side (§5). It reaches the anchor in about 0.1 s. |
| **Hold** | The line holds and you swing from it. |
| **Release** | Let go. You keep all your momentum; release at the right moment for a boost (§3.4). |
| **Tap** (press and release within 0.18 s) | **Zip**: a sharp pull toward the anchor instead of a swing (§3.5). |
| **Hold both** | Two lines, one each side: a stable, straight swing through the gap between them. |
| **Press both together** (within 0.12 s) | **Slingshot**: both lines go elastic and fling you through the gap (§3.6). |

That is the whole control scheme. It has to steer, so steering falls out of it:

- **A swing carries you forward; holding it turns you.** A line swings you along your path,
  whichever side its anchor is on, and along the street you are in, so alternating left and right
  follows the street. Hold one side past about two thirds of a second and you take the next street
  on that side: the swing hangs from over the corner, you swing down into it, round it at the
  bottom of the arc and up into the new street. Let go when you face down it. Away from the streets
  you curve that way instead, wherever there is room. (From the owner's first playtest: lines that
  pulled toward their side made going straight a zig-zag and corners a gamble.)
- **On the ground or in the air with no anchor in reach**, holding a side turns you toward it
  (120°/s while running, a gentle lean in the air) and a tap on the ground side-steps 45°. You can
  always point yourself somewhere, even in a park with nothing to swing from.
- **When an anchor exists, a press always fires.** There is no state where a press does nothing
  without telling you: a press with no anchor shows a short fizzle at the hand and the indicator on
  that side stays dim (§12.3).

### 2.2 Input buffering

Phones drop and delay touches, and swinging is about timing, so the input layer is forgiving:

- A press with no valid anchor is **buffered for 150 ms**: if an anchor appears in that time while
  the finger is still down, the line fires then.
- The release timing used for the boost (§3.4) is the time the finger left the glass, not the frame
  the event was handled on. Pointer events carry a timestamp, and the simulation steps at a fixed
  120 Hz, so the release is applied in the sub-step it happened in.

### 2.3 Desktop and test controls

For development and for the automated harnesses: **← / A** is the left hand, **→ / D** the right,
the mouse acts as one finger (click the left or right half), **P / Esc** pauses. Touch, mouse and
keyboard all feed one `InputState`, so the simulation cannot tell them apart, and neither can the
bots that drive it.

### 2.4 The stick and the action button

An experiment the owner asked for: a virtual joystick and one button say what the player wants
and where they want to go, and they move the hero on the ground as well. It is the default (Settings
→ Controls: Stick or Two hands; `?controls=` overrides it), in the city and in the challenges: a bot
has driven every course both ways, and the medals go by the slower of the two.

| Input | What happens |
| --- | --- |
| **Stick** (a thumb anywhere in the left half: it appears under the thumb, and follows it past its edge) | Where to go, as the camera sees it: up is where the camera looks, right its right. On the ground the car drives there like a kart, as fast as the stick is pushed, drifting round hard turns (§3.10), and rolls to a stop when it is let go. In the air it steers a little: at most 45°/s, and less the faster the car flies. |
| **Action button** (the right half) | An arm shoots out of a window and grabs the marked building. On the ground: a tap hops, a hold hops and swings. In the air: a hold swings, a tap zips. On a wall it jumps off; from a perch it leaps. |

- **The arm goes where the stick says.** Pushed to one side, that side's arm goes; pushed ahead
  or left centred, the arms take turns, as a swing down a street does.
- **Swinging, the stick steers.** Along the way (within 12°) or centred, the swing follows the
  street (§3.3). Pushed further, the swing turns toward the stick, harder the further off it is;
  pushed well to one side (40° or more), it takes the next street that way round its corner when
  one is within reach, as a held turn does (§3.3), and turns straight toward the stick when none
  is. The release window and the boost are the hands'.
- On a keyboard: **WASD** or the **arrows** are the stick, **Space** (or Enter, or J) the button.

---

## 3. Movement

### 3.1 The model

The hero is a point mass with a collision sphere of radius 0.45 m (a capsule for walls and
ledges), simulated at a fixed **120 Hz** with render interpolation.

- **Gravity points at the centre of the planet**, constant magnitude `g` (about 20 m/s², stronger
  than Earth's so swings are snappy; §3.9). "Up" is always away from the centre.
- **Air drag** is quadratic, `a = −k|v|v`, with `k` set so free-fall terminal speed is about
  55 m/s. Diving (§3.7) lowers it.
- Everything else is a constraint or an assist, below.

### 3.2 The rope

A line is an anchor point `A` on solid geometry and a length `L`.

- **Inextensible.** While `|p − A| > L` the hero is pulled back onto the sphere of radius `L` and
  the outward part of the velocity is removed, as a position-based constraint.
- **No slack, no snap.** Moving toward the anchor, the line takes up its own slack, so it never
  hangs loose and then snaps taut. A line the hero is moving away from fast (a fall or a dive
  caught) pays out while that speed is turned along the arc, so a catch keeps your speed instead of
  stopping you short. Only at the line's clearance limit (§3.3) does a short, stiff spring catch
  the rest.
- **The carry.** When a line lands, the speed along it is turned into speed along the arc over a
  few tenths of a second, keeping the total, so the swing starts at once and smoothly. (Done in one
  step it jolted by up to 9 m/s: the owner's "yanks".)
- **Reel-in on attach.** The length is chosen when the line lands (§3.3). If that is shorter than
  the current distance, the line reels in, building up to 20 m/s over a third of a second: a pull
  when you web from far away or from the ground, not a yank.
- **A line holds through corners.** Swinging round a building can carry the line through its
  corner. It neither breaks nor wraps: the anchor was valid when the line fired, and dropping it
  would punish the very turn that caused it. (Measured on the real city: 1–4% of attached time.)

### 3.3 Swing assists (the "easy" half)

These run on every swing and are what make a beginner's swings look like a superhero's:

- **Straight swings.** A line swings you about its anchor moved sideways over your line of
  travel: the swing runs along the street, not toward the facade the anchor is on. The pivot is
  raised so the swing keeps the radius of the line drawn (moved sideways alone, an anchor beside
  you became a pivot overhead, a short line that whipped you up and over). The line is still
  drawn to the anchor.
- **Street steering.** While you swing within 45° of the street you are in, the swing turns to run
  along it (up to 40°/s) and a little toward its middle: alternating follows the street, round the
  Ring's bends, and a turn let go a little early or late lines up with the new street. This is the
  Spider-Man games' swing steering assist, which ships at full strength.
- **Hold to turn.** Held past `turnDelay` (0.6 s on Standard), a lone line takes the next street on
  its side within 48 m: the turn steers for a point down the corner (along your line to the
  crossing, then down the new street's middle), so it comes out in the middle of the new street,
  facing down it. Until the corner is close the swing is hung from over it (as far ahead as the line
  and the ground allow), so you swing down into the corner, turn at the bottom of the arc at full
  speed and swing on up into the new street, ready for a release on the upswing. Off the streets
  (parks, plazas, the countryside) the turn takes the tightest circle whose next quarter is clear of
  walls, with room past it, and settles to the bottom of the arc once it is a real turn: you orbit
  like a tetherball instead of climbing to a stall. A double swing does not turn.

- **Ground clearance.** The length is capped so the bottom of the arc stays above the ground:
  `L ≤ height of A above the ground − clearance` (2.5 m by default). Swings never scrape the
  street unless you dive into it.
- **Pump.** Below the anchor and moving forward, the swing gets a push along the direction of
  travel (about 6 m/s² at the bottom, fading to zero at horizontal). It replaces the energy drag
  takes and makes every swing come out a little faster, up to a soft speed cap (45 m/s).
- **Lift-off.** Pressing while standing fires the line, jumps, and reels in so the swing starts in
  the air.
- **Forgiving walls.** Clipping a wall at a shallow angle turns into a wall-run, not a stop (§3.7).

### 3.4 Release (the "hard" half)

Letting go keeps all your momentum. Letting go at the right moment adds to it.

- The **swing angle** θ is the angle of the line from straight down, measured in the swing plane,
  positive once you are past the bottom and rising.
- Releasing while rising with θ in the **sweet spot** (25°–55° on Standard) adds a boost along
  your velocity of up to 6 m/s, peaking at 40°, pushed in over 0.15 s rather than in one step.
- Inside the inner part of the window it is a **perfect release**: a flash, a chime pitched to the
  music, and a big step on the flow meter (§3.8). Perfect releases in a row raise the chime up the
  scale.
- Releasing **early** (before the bottom) keeps you low and turns tighter; releasing **late**
  (past the top) trades speed for height. Both are useful, neither is punished beyond missing the
  boost.
- A swing has to last 0.35 s to earn a boost, so mashing does not pay.

### 3.5 Zip (tap)

A tap sends the line out and yanks: 14 m/s toward the anchor plus 4 m/s up, then the line
detaches. It gains height in a narrow street, darts you to a ledge, or corrects a bad line.

- Zips within 0.8 s of each other are half strength, so zip-spam climbs walls slowly but does not
  replace swinging.
- A zip to an anchor within 12 m of a **roof edge** lands you **perched** on it. From a perch, a
  press is a leap: a strong jump forward plus a swing.

### 3.6 Double swing and slingshot

- **Hold both** (pressed more than 0.12 s apart): two lines, a straight and stable swing through
  the gap between the anchors, like a playground swing seat. Good for flying down an avenue.
- **Press both together** (within 0.12 s): **slingshot**. Both lines attach elastic, with a rest
  length well short of the current distance. They fling you toward the gap between the anchors and
  let go on their own as you pass through it. The further back you were when you fired, the harder
  the launch. Three-second cooldown, shown on both hand indicators.

### 3.7 Ground, roofs, walls, water

- **Running.** On a street or a roof you run automatically along your heading (9 m/s, 12 m/s
  after two seconds). Low clutter is vaulted, not collided with.
- **Roof edges.** Running off a roof is a leap that keeps your speed.
- **Walls.** Hitting a wall at less than about 60° from its surface is a **wall-run** along it
  (reduced gravity for up to 1.5 s). A press on the side away from the wall is a **wall-jump**:
  a kick off the wall plus a line. A head-on hit is a bounce and a short stumble (on Relaxed it is a
  run straight up the wall instead).
- **Landing.** Absorbed with a crouch; above about 18 m/s downward it is a roll that keeps most of
  your speed. There is no fall damage and no death.
- **Diving.** Falling with no line, nose down and faster than 15 m/s, the hero tucks into a dive:
  less drag, so you gain speed. A line attached during a dive converts it: the swing starts with a
  bonus. Dive from a rooftop, catch the swing at the bottom, come out faster than you went in.
- **Water.** Too fast to sink: the hero runs across it with spray, slowing to a jog. Reaching the
  shore is the only way out, and there is always a shore.

### 3.8 Flow

Flow is the combo meter (0–100) and the main reward for skilled movement.

| Gains | |
| --- | --- |
| A swing that ends without touching the ground | +8 |
| Perfect release | +15 |
| Near miss (within 1.5 m of a wall above 25 m/s) | +10 |
| Slingshot | +12 |
| Zip | +5 |

It decays slowly in the air and quickly on the ground; standing still for more than a second
empties it (Relaxed: it only decays). Thresholds at 30, 60 and 90 are **flow levels 1–3**. Each
level raises the speed cap and the release boost by 10%, adds a layer to the music (§13), and
strengthens the speed effects (§14). Flow multiplies style points in Free Swing.

### 3.9 Tuning

Every number in this section lives in one tuning table per assist profile (§7), editable live in
the debug panel (`?debug`). Starting values:

| Parameter | Relaxed | Standard | Pro |
| --- | --- | --- | --- |
| Gravity (m/s²) | 18 | 20 | 22 |
| Terminal speed, free fall (m/s) | 50 | 55 | 60 |
| Pump at the bottom of a swing (m/s²) | 9 | 6 | 4 |
| Swing speed soft cap (m/s) | 38 | 45 | 55 |
| Release boost, max (m/s) | 5 | 6 | 9 |
| Release window, θ (perfect zone) | 15°–65° (30°–50°) | 25°–55° (34°–46°) | 32°–48° (38°–42°) |
| Ground clearance (m) | 4 | 2.5 | 1 |
| Aim cone half-angle | 50° | 38° | 30° |
| Air steering (m/s²) | 5 | 3 | 2 |
| Hold to turn: delay, then ramp (s) | 0.6, 0.3 | 0.6, 0.3 | 0.6, 0.3 |
| Street steering: rate, snap angle | 60°/s, 45° | 40°/s, 45° | 25°/s, 30° |
| Head-on wall hit | run up | bounce | bounce |

The values are a starting point. They are tuned with the bot playtests (PLAN.md) and then by hand
on a phone.

### 3.10 Driving (the car)

With the stick (§2.4) the car drives like a kart. Every number is in the tuning table (`drive*`,
`drift*`, `boost*`).

- **Throttle and steering.** The stick's push is the throttle: flat out is 21 m/s, reached in about
  a second; let go and the car rolls to a stop. The car turns its nose toward the stick at up to
  115°/s (less at a crawl: it needs to be moving to turn), easing onto it rather than overshooting.
  The tyres grip: the sideways slip dies away fast, so the car goes where its nose points a moment
  later. A stick straight behind turns it about.
- **Drifting.** Pushed 55° or more off the nose at 11 m/s or faster, the car drifts: the nose turns
  a quarter faster, the tyres grip far less, and the car slides round the turn nose first, about
  25–30° sideways, at full speed. It keeps its side to the end, through a hop too.
- **Mini-turbo.** A drift charges as it goes: sparks turn blue after 0.55 s, orange after 1.2 s,
  purple after 2 s. When the nose comes round to the stick the drift ends and fires a boost of
  0.5, 0.9 or 1.4 s that drives the car up to 29 m/s. A drift that is let go, turned the other way
  or stopped by a line ends too; slowed to a crawl it ends with no boost.
- **Hop.** A tap of the button on the ground hops (8 m/s up); held, the hop becomes a grab and a
  swing (§2.4). Driving off a roof is a leap that keeps the speed (§3.7).
- With two hands (the challenges) the car runs as the hero did (§3.7): automatically, turning with
  a held side.

---

## 4. Turning, in practice

Turning is holding a side; the streets decide where it takes you:

- **Corners.** Coming up to a junction, press the inside hand about a second before it (25–40 m
  at swinging speed) and hold: the swing hangs from over the corner, carries you down into it and
  round, and you come out in the middle of the side street facing down it. Let go on the upswing for
  the boost. Pressed right at the corner, the turn comes too late and you overshoot (a skill to
  learn).
- **Holding on** past a corner takes the next street on that side, and so on; away from the
  streets you keep turning, tetherball fashion, round a tree or a plaza or back the way you came.
- **Straight on.** Alternating left and right follows the street, round its bends. A hold that
  ends before the corner, or a turn let go halfway, is lined up with whichever street it is nearer.
- **No anchors** (park, plaza, shoreline): hold a side to turn, keep running, aim for the next
  building. When the nearest anchors are only beside you, the aim still offers them rather than
  nothing (§5).

Measured with `node tools/bots/corners.mjs` on the real city, with holds of 0.6, 0.8 and 1 s:
alternating keeps to an avenue in 93% of runs (80% before this pass), straying 3.0 m on average
(10.8 m) at 23.2 m/s along it (15.6 m/s); pressing the inside hand 30–40 m before a junction turns
cleanly into the side street 73–85% of the time (53–60%), 59% over all press points (41%).

---

## 5. Aim assist: choosing anchors

A press never asks the player to aim. Each hand always has a **current anchor**, recomputed about
30 times a second and drawn in the world as a small marker (a left-hand and a right-hand icon in
the hand's colour). What you see is what you get: press, and the line goes exactly there.

**Frame.** Up `u` is away from the planet's centre. Forward `f` is the horizontal part of the
velocity (or the hero's heading when slower than 3 m/s). Left is `u × f`.

**The ideal line** for a side leaves the hero `α` to that side of forward (40°, wider when slow),
`β` above the horizon (50°–65°, steeper when low or slow), and is `D*` long, where `D*` grows with
speed from 18 m to 45 m.

**Candidates** come from two sources:

1. **Rays.** A fan of about 25 rays in a cone round the ideal line (the aim cone, §3.9) is cast
   against the city's collision geometry, out to 70 m.
2. **Features.** Every building exposes precomputed anchor features — roof corners, ledge corners,
   the tops of spires, water towers and cranes — and any that fall inside the cone are candidates
   too. Corners are what make corner whips possible.

**Scoring** (higher is better), each term normalised:

- how close the direction is to the ideal line;
- how close the distance is to `D*`;
- height of the anchor above the hero (needed: at least 2 m above, and a line from above all
  buildings finds nothing — dive first);
- whether the resulting swing clears the ground (§3.3) and its first quarter arc is free of walls
  (one cheap sphere-cast);
- a bonus for a corner when the hero's heading points past it on that side;
- **hysteresis**: the current anchor gets a bonus, so markers do not flicker between two similar
  points.

Anchors on the wrong side of the hero (`dot(direction, side) < 0.1`) are never chosen: the left
hand never fires to the right. Nor are anchors more than 2 m behind the hero (low down the ideal line
rises steeply, and its cone reached corners well behind: a line to one swung the hero back), or
closer than the hero travels in 0.45 s (6 m at least): a 7 m line at 29 m/s whips the hero up and
over in half a second and stalls them at the top.

Trees in parks and in the countryside, rock outcrops and the rigging of landmarks are anchors too;
the ground and other open surfaces are not.

---

## 6. Skill ceiling

What an expert does that a beginner does not, roughly in the order players discover it:

1. Alternates sides in rhythm instead of holding one line too long.
2. Releases in the sweet spot every time, chaining perfect releases and holding flow level 3.
3. Dives from height and catches the swing low for the dive bonus.
4. Corner-whips through junctions without slowing.
5. Chooses when to let the anchor choice settle (watching the markers) and when to fire early.
6. Uses zips to fix a bad line instead of falling to the street.
7. Fires slingshots from deep behind the anchors and aims them down long avenues.
8. Releases late on purpose for height to reach rooftops and the next good anchors.
9. Wall-runs and wall-jumps through tight streets.
10. Plans a line round the whole city: the fastest circuit is a route, not a reaction.

**It must be measurable.** The automated bots (PLAN.md §Verification) play the same course: a
*masher* holds random sides for random times, a *skilled* bot releases in the sweet spot and picks
sides toward a waypoint. Targets: the masher averages at least 15 m/s and spends less than 30% of
its time on the ground (accessible); the skilled bot is at least 1.8× faster (deep).

---

## 7. Accessibility and assist levels

Beginners get, by default (all of these are on in Standard):

- anchors chosen for them and shown before they commit;
- swings that never hit the ground;
- a pump that keeps swings fast without technique;
- no death, no fall damage, no failure state in Free Swing;
- forgiving walls and a soft-landing roll;
- input buffering on presses (§2.2);
- a first-run tutorial that teaches one verb at a time (§12.5).

**Swing Assist** setting:

| | Relaxed | Standard | Pro |
| --- | --- | --- | --- |
| For | first-time and younger players | most players | players chasing times |
| Aim | widest cone, strongest corner bias | as §5 | narrow cone, less hysteresis |
| Pump | strong | medium | weak |
| Release window | wide, boost always partly granted | medium | narrow, bigger boost |
| Flow | only decays | resets on ground | resets on ground |

Leaderboard times record the assist level they were set on.

Also: anchor markers on/off, camera shake on/off, a **reduce motion** switch (no FOV kick, fewer
speed lines, gentler camera roll), separate music and effects volumes, and colour-safe hand colours
(the two hands differ in shape as well as colour).

---

## 8. Camera

There is no camera input, so the camera has to be right on its own.

- **It follows the hero, not the anchors.** The rig turns rigidly about the hero, so the hero holds
  its place on screen (centre, lower third) and the horizon stays steady. It does not lean toward
  the lines' anchors or the markers: the first playtest found that made it wander. Markers high on
  a facade may sit above the frame; the hand indicators always say whether a hand has an anchor.
- **Chase.** Behind the hero along the direction of travel (the horizontal velocity, with the
  heading counting for 4 m/s so a slow or vertical moment does not swing it round), 6.5 m back
  (9 m at top speed), 1.5–2.5 m above. Up is the planet's up at the camera.
- **Springs.** Three critically damped springs, exact for any frame time: yaw (4 rad/s), pitch
  (1.6 rad/s, 3 when diving) and speed (2 rad/s, driving distance, height, look-ahead and FOV),
  so landings and boosts ease rather than zoom.
- **Look-ahead.** 0.3 s of travel along the chase direction, at most 10 m, so you see where you are
  going. Not along the full velocity: the view would nod with every arc.
- **Pitch.** Follows the vertical speed gently, 0.8° per m/s between −8° and +35°, slower than a
  swing.
- **Bank.** Rolls up to 6° into a turn.
- **FOV.** 62° at rest, widening to 80° at top speed; a 4° kick on perfect releases, 7° on
  slingshots.
- **Never inside a wall.** Rays from the hero test where the camera is going (now, after 0.4 s of
  a fall, after 0.12 s of a turn). With no room behind, the camera climbs over the hero (25° or
  50°); otherwise it slides in along the line of sight, quickly but continuously, and eases back
  out more slowly so it does not pump. A sphere push-out keeps walls off the near plane. Trees and
  street furniture are passed through rather than dodged.
- **Shake** on hard landings, crashes and slingshots (off with the camera-shake setting).
- **Set pieces.** The menu orbits the planet; Play dives the camera from orbit down to the hero;
  challenge starts and results frame the course.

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
