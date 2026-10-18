# Audio

Everything the game sounds like (DESIGN §13), synthesised in code with the Web Audio API: a cartoon
car with rubber-hose arms (its kart engine, tyres, sparks and boosts, springs that boing, arms that
stretch and snap), wind and ambience, and an adaptive synth-funk soundtrack. No audio files.

## Using it

```ts
import { createAudioSystem } from './audio';

// 1. At boot, as early as you like: synthesis starts at once, offline, with no AudioContext.
const audio = createAudioSystem();
audio.applySettings(settings);
audio.setScene('menu');

// 2. Inside the first user gesture. On iOS a touch's activation is its *end*: call this from
//    pointerup, touchend or click (or keydown), never from a touch's pointerdown/touchstart.
//    By default the system also listens for those gestures itself (autoUnlock), so a missed call
//    only delays audio to the next tap.
button.addEventListener('pointerup', () => void audio.unlock());

// 3. Every frame, after the simulation: the frame's events, then the listener state.
for (const e of events) audio.onEvent(e);
audio.update(dt, listener);

// 4. On app state changes.
audio.setScene('play'); // 'menu' | 'play' | 'challenge' | 'pause' | 'results'
audio.applySettings(settings); // whenever music or effects volume changes (ramps smoothly)
document.addEventListener('visibilitychange', () => (document.hidden ? audio.suspend() : audio.resume()));
```

`createAudioSystem(options?)` returns a `GameAudio`, which is the contract's `AudioSystem` plus:

| Member | |
| --- | --- |
| `unlock(): Promise<void>` | Creates the AudioContext (first call), plays a one-sample silent buffer inside the gesture (what iOS needs) and resumes. Resolves when running or after 1.5 s; never rejects. |
| `applySettings(s: Settings)` | Uses `musicVolume` and `sfxVolume` (0–1, curve 40·log10 v dB: half is −12 dB). |
| `setScene(scene: AudioScene)` | Music style and layers, ambience on or off, pause muffling. Changes land on the next bar. |
| `onEvent(e: GameEvent)` | Plays the event's sound(s); see the table below. Allocates only the buffer source. |
| `update(dt: number, s: AudioListenerState)` | The car's engine, tyres and sparks, wind, ambience, music layers, the fall filter, note scheduling. Allocates nothing of its own; about 7 µs on a desktop core. |
| `suspend()` / `resume()` | App hidden / shown. `resume()` re-arms gesture unlocking in case iOS refuses outside a gesture. |
| `ready: Promise<void>` | Every sound synthesised (sounds already rendered play before that; missing ones are skipped). |
| `state` | `'locked'` (waiting for a gesture), `'running'`, `'suspended'` (by `suspend()`), `'unavailable'` (no Web Audio: every call is a no-op). |
| `info(): AudioInfo` | A snapshot for debug displays: chord, bar, layers, voices, the engine's revs and pitch, bank timings. Allocates. |
| `context`, `graph`, `music`, `bank` | The AudioContext, mix graph, music player and sound bank, for tools. |
| `dispose()` | Closes the context and removes the gesture listeners. |

Options (all optional): `seed` (music and variations; fixed by default so everyone hears the same
soundtrack), `sampleRate` (bank rendering rate, default 48000), `autoUnlock` (default true), and
for tools and tests `contextClass`, `offlineClass`, `bank`, `offlineContext` with `timeSource`.

Nothing throws into the game loop: every entry point catches, logs at most five `console.warn`s,
and carries on.

### The listener state

| Field | Used for |
| --- | --- |
| `speed` | The engine's revs on the ground; the tyres' pitch; wind level and brightness; "active" (drums in) above 17 m/s. |
| `grounded` | The engine works against the road (revs tied to the speed, load, full level) or revs freely in the air (lighter, 3 dB down); the tyres sing only on the ground. |
| `throttle` | Revs (most at a standstill), load and brightness. Held into the air, fading to a calm idle over a few seconds of swinging. |
| `drift` | The tyres: a scrub from the first moment of a slide, the squeal swelling to a full slide; panned to the outside of the turn. |
| `driftLevel` | The sparks' crackle: off, then blue, orange, purple, each louder, denser and brighter. |
| `boost` | The roar layer, and the engine spun 15% past its redline; fades over the boost's last 0.3 s. Also "active". |
| `altitude` | City hum and traffic fade out above the streets; high wind comes in from 35 m to 140 m; birds only below 50 m. |
| `flowLevel` | Layers: 2 adds the full drums and the arpeggio, 3 the lead. |
| `swinging` | Drums and stabs come in, and stay for 3.5 s after the last line. |
| `falling` | After 0.8 s of falling with no line, a low-pass closes over the music (to 320 Hz by about 3 s); it reopens in a fraction of a second when the fall ends. |
| `diving` | A louder, brighter wind. |
| `wallProximity` | Wind gusts and a whistle near walls. |
| `daylight` | Birds by day, crickets at night, the city quieter at night. |
| `flow` | Not used (the level is enough). |
| `surroundings` | Not used yet. |

### Events

A line is an arm now (DESIGN §3.10), and the car has no feet: the line and footstep effects keep
their ids (`thwip`, `stepGround`, …; `tools/audio/check.mjs` balances by them) with the car's sounds.

| Event | Sound |
| --- | --- |
| `lineFired` | the arm shooting out, "byoing": a rubbery note leaping up with a flutter, a push of air, a pop; panned to its window |
| `lineAttached` | the glove slapping the wall, its squeak as it grips, the arm going taut (a twang); a woody knock on trees and props |
| `lineReleased` | the arm snapping back (a quick rubbery zip down and a pop), scaled by quality; `perfect` adds a bell chime on the music's current chord, one step of its scale higher per `streak` |
| `lineFizzled` | a floppy miss: a rubbery note drooping with a wobble, a flump |
| `zip` | the arm hauling the car in: a rubber band stretching up, creaking, then a "pwip" |
| `perched` | a small bounce on the springs and a squeak |
| `slingshotFired` / `slingshotLaunched` | stretching twang / thoom, twang and a whoosh across, a wind gust, a short music duck |
| `leap` | the hop: the suspension squats with a thunk and springs, "boi-oing" |
| `landed` | by `impact`: a bump, a short spring wobble and a squeak; harder, a deep thud, the chassis clanking and "boyoyoing"; a tumble (three bonks and a skid) for a roll; a splash on water |
| `footstep` | the tyres' texture per surface, soft swells that blend at four to six a second: asphalt's road roll (every other one catches a seam), gravel's crunch on roofs, dirt and grass, spray on water, rubber scrubbing a wall, a deck's planks; brighter with speed |
| `wallrunStart` / `wallrunEnd` / `wallJump` | the tyres catching on the wall (a thump and a chirp) / letting go / a spring's boing and a chirp off it |
| `stumble` | a cartoon crash: a hollow "BONK", bits of the car tinkling, a grind |
| `diveStart` | an air rush |
| `driftStart` | a tyre chirp, panned to the outside of the turn (where the tail swings) |
| `driftLevel` | the sparks changing colour: a "fwip" into a bright ping, A then B then D (with E, F♯, A over them: in the key) |
| `driftEnd` | the tyres biting again: a soft thup and a fizz of the last sparks (quieter with no charge) |
| `boost` | the mini-turbo: a backfire pop, a flame's whoosh and a roar, bigger and deeper per level, and a wind gust |
| `nearMiss` | a Doppler pass-by, a wind gust and a tiny horn, "meep" (one every 10 s at most: `minGap` in the mix table) |
| `waterEnter` / `waterExit` | big splash / small splash and drips |
| `flowLevel` (rising) | a crash into the next bar |
| `collect` | a quick bell arpeggio up the current chord (longer for the last spark) |
| `ringPassed` | a whoosh and the current chord; the last ring plays the tonic and the music resolves to it on the next beat |
| `challengeStart` | "go": a rising whoosh into a tonic stab |
| `challengeEnd` | a fanfare by medal (gold, silver, bronze, none) over a music duck; a best time adds a sparkle |
| `ui` | soft clicks and swishes (tap, open, close, back, toggle), never muffled by pause |
| `diveEnd` | nothing of its own: the wind and the music's filter follow the state |
| `respawned`, `ringMissed` | nothing (see `SILENT_EVENTS`) |

### The car's continuous layers

`car.ts`: a pure `CarModel` turns the listener into levels, rates and cutoffs each frame; `CarLayers`
moves six looping sources through `SmoothParam`s.

| Layer | Made of | Follows |
| --- | --- | --- |
| Engine | two loops of firings (`synth/motor.ts`): a lumpy putt-putt (40 firings/s at rate 1, warm formants) and a nasal buzz (110/s), played at the same firing frequency and cross-faded between 52 and 95 Hz, through a low-pass | firing frequency 32 Hz × (170/32)^revs: idle 35 Hz, standing on the throttle 49, 7 m/s 74, 14 m/s 105, flat out at 21 m/s 146, a boost 218. Revs on the ground 0.05 + 0.78·(v/21)^0.9 + throttle (most at a standstill); in the air 0.15 + 0.6·held throttle. The low-pass opens from 800 Hz with revs, load and boost. The level rises with load; −3 dB in the air; held flat out it sinks 3 dB over about 6 s and comes back with any change |
| Roar | fluttering flame noise over a rumble and a hiss | the boost |
| Scrub, squeal | rubber on asphalt (two bands of uneven noise); a 1080 Hz screech with a wobble and stick-slip chatter | the drift's size, on the ground, above walking pace; pitch with slide and speed; panned to the outside |
| Sparks | about 120 pings a second and a few pops over a sizzle | `driftLevel`: 60/80/100% level, rate 1/1.12/1.25, low-pass 3.8/6/10 kHz |

Measured alone through the mix (`carStats`): idle about −30 LUFS, flat out −24 (8 dB under the
soundtrack), boosting −20, a full slide's tyres about −26, purple sparks about −32. The model
follows the same path at any frame rate.

### Scenes

| Scene | Music | World |
| --- | --- | --- |
| `menu` | pads and a soft arpeggio | no car, wind or ambience |
| `play` | adaptive: pads and bass; drums when swinging, driving near top speed or boosting; full drums and arpeggio at flow 2; lead at flow 3 | the car, wind and ambience |
| `challenge` | the driving variant (four on the floor, pumping pads), adaptive on top | the car, wind and ambience |
| `pause` | the paused scene's music, −10 dB through a 700 Hz low-pass | the car silent (fades in about 0.2 s); world −9 dB, 900 Hz low-pass; UI clear |
| `results` | a calm groove | no car; ambience at half |

## How it works

- **Bank** (`synth/bank.ts`): every effect (`synth/sfx.ts`), drum, bass note, pluck, e-piano note
  and bell (`synth/instruments.ts`) and the ambience beds (`synth/beds.ts`) are recipes rendered at
  start-up in OfflineAudioContexts, a few variations each, normalised to −1 dBFS, in priority
  order: UI, lines, the menu's arpeggio, the car's one-shots, feet, drums, bass, keys, bells, the
  rest of the movement set, ambience, then the challenge sounds. Wind, crickets, birds and the
  reverb impulse responses are computed directly in JavaScript, and so are the car's six loops
  (`synth/motor.ts`, at 24 kHz, in three parts while the arpeggio, the car and the feet render, so
  they add no stall): seamless by construction (firings written round the loop, whole cycles of
  every modulation, noise filtered as if the loop repeated forever).
- **Mix** (`graph.ts`, levels in `mix.ts`): music, world, ambience and UI buses; a hall reverb for
  the music and a street-canyon reverb for the effects; pause muffling; the fall low-pass; a glue
  compressor and a limiter. Every level is in `mix.ts` and was set by measurement (below).
- **Music** (`theory.ts`, `composer.ts`, `patterns.ts`, `music.ts`, `scheduler.ts`): D major at
  110 BPM with a light swing. Styles loop eight-bar sections (groove on ii, the "royal road" lift
  IV–V–iii–vi, heroic IV–V–I cadences, the challenge's vi–IV–I–V drive) from a progression bank.
  The lead plays eight-bar periods of two-bar motifs: call, response, the call again, a cadence to
  the root. Strong beats land on chord tones and no note is held on an avoid note. Notes are
  scheduled 0.3 s ahead on the audio clock, so a frame hitch does not disturb the time; a longer
  stall skips the late steps rather than playing them in a heap. Sampled stems play through
  velocity lanes; pads and lead are real-time voices.
- **Layers** (`intensity.ts`): from the scene and the listener state; layers come in on the next
  beat (the lead on the next bar) and leave only after a few seconds unwanted.
- **Effects** (`sfxplayer.ts`, `voices.ts`): 28 world and 6 UI voice channels, made once; per-sound
  and global voice caps with priority-aware stealing and a 6 ms fade on a stolen voice; a different
  variation each time, with a little pitch jitter; a minimum gap for sounds that would nag (the
  horn).
- **The car** (`car.ts`, levels in `mix.ts`'s `CAR_MIX`): on the effects bus, dry, so the effects
  volume and pause apply to it; its level is 1 in play and challenges, 0 elsewhere.

## Measuring it

We cannot listen in the container, so the sandbox measures:

```bash
npm test                                                        # theory, composer, scheduler, events, mix, voices, analysis, the car
node tools/shoot.mjs audio --script tools/audio/check.mjs --no-shot
```

`?scene=audio` is the bench: a start button, scene buttons, listener sliders (the car's throttle,
drift, drift level, boost and "on wheels" among them; a boost runs down as in the game), every
effect, an autoplay of a scripted swing session and a "drive" autoplay (about 24 s: pulling away,
a purple drift and its boost, a hop, an arm swing, a hard landing, an orange drift, a crash).
Its `carStats` hook renders the car's layers alone in a dozen states and reports their loudness,
the engine's pitch measured from the render against the model's (within 1% when settled), each
layer solo, and the silence in pause (car alone: −240 dBFS a moment after; through the real
system, the same session with and without the car differs by nothing in pause); `driveStats`
renders the drive through the whole mix. `tools/audio/check.mjs` renders every effect, sample and
soundtrack intensity offline through the production code, checks levels, clipping, lengths, the
balance between events and the share of the music's pitch in the key, samples the heap while
`update()` runs, and writes WAV files to `shots/audio/` (`sfx/<effect>.wav` with every variation,
`music/<intensity>.wav`, `demo.wav`: about 38 s of play through the whole mix).

## Platform notes

- **iOS unlock**: only an activation-triggering event can start audio: for touch that is
  `touchend`/`pointerup`/`click`. The system plays a silent buffer and resumes inside it.
- **Interruptions** (a call, Siri, another app's audio) leave the context suspended or
  "interrupted"; the next gesture resumes it (auto-unlock re-arms itself).
- **Silent switch**: Web Audio follows the ring/silent switch on iOS (an "ambient" session), which
  suits a game played next to the player's own music.
- **Sample rates**: the bank renders at 48 kHz and plays in a context at any rate; the reverb
  impulse responses are made at the context's own rate (a ConvolverNode requires it).
- **CPU**: filters update at k-rate; about 25 voices at most; two convolvers. The car adds six
  looping buffer sources, two filters, a panner and seven gains, always running (silent ones too:
  they cost little, and starting sources per frame would allocate); its update is about 3 µs and
  schedules automation only when a value moved enough to hear.
- **Memory**: about 31.6 MB of buffers, the car's loops 0.8 MB of it (24 kHz mono, 8.2 s in all).
