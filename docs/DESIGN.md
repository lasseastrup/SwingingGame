# Pocket Swing — game design

*Working title.* A web-swinging game on a tiny planet. You swing through a city that wraps all the
way round a pocket-sized world, steering with two thumbs: the left side of the screen fires a line
from the left hand, the right side from the right hand. Landscape, iPhone first.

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
3. **A whole world in your pocket.** The planet is small enough to swing round in about ninety
   seconds. The horizon curves away, streets disappear over it, and from high up you see the whole
   globe.
4. **Built for a phone held sideways.** Two big touch zones, no virtual stick, no camera control,
   every anchor visible before you commit to it, 60 fps where the device can do it.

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

- **A line pulls you toward its side.** Swinging from a left anchor curves your path left. Hold it
  longer and you swing round the anchor (a tetherball turn); let go when you face where you want to
  go. Alternate left and right to go straight; hold one side to turn.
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

- **Inextensible with a soft catch.** While `|p − A| > L` the hero is pulled back onto the sphere
  of radius `L` and the outward part of the velocity is removed, as a position-based constraint.
  The first 0.15 s after a line goes taut it is a stiff spring instead (up to 8% stretch), so a
  catch at speed has a little give rather than a jolt.
- **Slack is allowed.** Moving toward the anchor slackens the line; it is drawn with sag and a
  damped wobble.
- **Reel-in on attach.** The length is chosen when the line lands (§3.3). If that is shorter than
  the current distance, the line reels in at 25 m/s: the yank you feel when you web from far away
  or from the ground.

### 3.3 Swing assists (the "easy" half)

These run on every swing and are what make a beginner's swings look like a superhero's:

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
  your velocity of up to 6 m/s, peaking at 40°.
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
| Pump at the bottom of a swing (m/s²) | 9 | 6 | 3 |
| Swing speed soft cap (m/s) | 38 | 45 | 55 |
| Release boost, max (m/s) | 5 | 6 | 9 |
| Release window, θ (perfect zone) | 15°–65° (30°–50°) | 25°–55° (34°–46°) | 32°–48° (38°–42°) |
| Ground clearance (m) | 4 | 2.5 | 1 |
| Aim cone half-angle | 50° | 38° | 30° |
| Air steering (m/s²) | 5 | 3 | 2 |
| Head-on wall hit | run up | bounce | bounce |

The values are a starting point. They are tuned with the bot playtests (PLAN.md) and then by hand
on a phone.

---

## 4. Turning, in practice

Because turning is done with lines, the city's shape is the steering wheel:

- **Corner whip.** At a junction, a line on a building corner on the inside of the turn swings you
  round it. The aim assist prefers corners when your heading points past them (§5).
- **Tetherball.** Hold one line and you orbit its anchor. Let go facing the new street.
- **S-line.** Alternating left and right down an avenue with a slight bias steers you down its
  middle; holding a side 20% longer each time drifts you that way.
- **No anchors** (park, plaza, shoreline): hold a side to turn, keep running, aim for the next
  building.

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
hand never fires to the right.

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
10. Plans a line round the whole planet: the fastest lap is a route, not a reaction.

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

- **Chase.** Behind the hero along a smoothed velocity direction, 6.5 m back (9 m at top speed),
  1.5–2.5 m above. Up is the planet's up at the camera.
- **Look-ahead.** Aims ahead of the hero in proportion to speed, so you see where you are going,
  not where you are.
- **Bank.** Rolls up to 8° into a turn.
- **FOV.** 62° at rest, widening to 80° at top speed; a short kick on perfect releases and
  slingshots.
- **Never inside a wall.** A sphere-cast from the hero to the wanted position pulls the camera in
  when something is in the way; recovery is slower than pull-in so it does not pump.
- **Swing framing.** While swinging, the camera biases toward the side of the active line so the
  anchor and the line stay in frame.
- **Shake** on hard landings, crashes and slingshots (off with the camera-shake setting).
- **Set pieces.** The menu orbits the planet; Play dives the camera from orbit down to the hero;
  challenge starts and results frame the course.

---

## 9. World

*(Filled in after the generator research: see §9 in the next revision.)*

---

## 10. Character: procedural animation

There are no animation clips. The hero's pose is computed every frame from the simulation's state,
so whatever the physics does, the body follows.

**Model.** A stylised hero, about 1.8 m, built in code from rounded primitives: capsule limbs,
a sculpted torso, a head with goggles, hands and feet, plus a scarf. Parts are rigid and parented to
a skeleton of plain transforms (pelvis, two spine joints, neck, head, shoulders, elbows, wrists,
hips, knees, ankles); joint spheres hide the seams. The look is a vinyl toy, which suits the planet.
The suit is an original design (coral and teal, with a long scarf), readable against any district.

**Pose layers**, blended by state and speed:

| State | Body | Arms | Legs |
| --- | --- | --- | --- |
| Swinging | long axis along the line, lagging it slightly | line hand grips the line (two-bone IK to a point on it); free arm out for balance | tucked on the upswing, extended at the top, trailing at the bottom: driven by swing angle θ |
| Double swing / slingshot | centred between the two lines | both hands on lines | together, knees bent, then straight on launch |
| Zip | stretched toward the anchor | line arm forward, other back | trailing |
| Falling slow | upright, arms out | flailing (phase noise) | bicycling |
| Diving | belly down along velocity | arms swept back | straight together |
| Running | leaning with acceleration | counter-swing to legs | procedural gait: stride length and cadence from speed, foot IK onto the ground |
| Wall-run | feet on the wall, body perpendicular to it | arms pumping | gait on the wall plane |
| Landing / roll | crouch absorbs impact by depth; roll is a full tuck rotation | | |
| Perched | crouched on the edge, one hand down | | |

**Anticipation.** The hand that will fire reaches toward its marked anchor a little before the press
completes; the line leaves from that hand. Releasing at speed throws in a **flip** (forward when
released rising steeply, a corkscrew when released out of a hard turn), timed to land upright before
the next line.

**Secondary motion.** Joints follow their targets through critically damped springs (8–15 Hz), so
the body overshoots and settles instead of snapping. The head looks along the travel direction,
then at the next anchor. The scarf is a verlet chain of about ten links blown by the airflow: it is
the clearest speed indicator on screen.

**The line** is a thin glowing ribbon from the hand to the anchor that shoots out in about 0.1 s,
sags and wobbles when slack, and pulls straight when taut, with a small splat where it lands.

---

## 11. Game modes and progression

**Free Swing** (the default). The whole planet, no timer. Scattered through the city are about
150 **sparks**: glowing pickups placed along good swing lines, on rooftops, at the tops of
landmarks and out in the countryside. Collecting them is the light, ongoing goal. The run tracks
style points (flow-multiplied), top speed, longest chain and laps of the planet.

**Challenges** (unlocked one after another, each with bronze, silver and gold times):

- **Ring runs**: fly through a chain of rings laid along a route through the city. Five to start,
  from a gentle avenue run to a downtown slalom.
- **The Lap**: once round the planet along the city, start line to start line.
- **The Summit**: from the street to the top of the tallest tower.
- **Flow trials**: reach flow level 3 / chain ten perfect releases.

**Progression** is light and cosmetic: medals unlock suit colours and scarf patterns. Every planet
is generated from a seed: the default planet is the same for everyone (so times compare), and
**New Planet** in the menu rolls another.

*Later:* ghost replays of your best run (the simulation is deterministic, so a ghost is just the
recorded input), a daily planet, more presets from the planet generator (Isle, Snowglobe).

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
release is celebrated) → tap to zip → hold a side on the ground to turn. Skippable; replayable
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
- **Dust** on landings and wall-runs, **spray** on water.
- **Sparks** glow and bob; **rings** are glowing hoops with an arrow to the next one.

Time of day is a setting (Morning, Day, Golden hour, Night); golden hour is the default because the
city looks best in it. At night the windows and street lamps come on.

---

## 15. Technical design

*(Filled in after the generator research: stack, reuse of the three generators, runtime pipeline,
simulation, collision, rendering, iOS, testing.)*

---

## 16. Out of scope for the first version

Combat, enemies and missions with characters; multiplayer; a story; walking interiors (the building
generator can make them, but the game is about the outside); traffic you can collide with.
