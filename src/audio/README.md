# Audio

Everything the game sounds like (DESIGN §13), synthesised in code with the Web Audio API: effects,
wind and ambience, and an adaptive synth-funk soundtrack. No audio files.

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
| `update(dt: number, s: AudioListenerState)` | Wind, ambience, music layers, the fall filter, note scheduling. Allocates nothing of its own; about 4 µs on a desktop core. |
| `suspend()` / `resume()` | App hidden / shown. `resume()` re-arms gesture unlocking in case iOS refuses outside a gesture. |
| `ready: Promise<void>` | Every sound synthesised (sounds already rendered play before that; missing ones are skipped). |
| `state` | `'locked'` (waiting for a gesture), `'running'`, `'suspended'` (by `suspend()`), `'unavailable'` (no Web Audio: every call is a no-op). |
| `info(): AudioInfo` | A snapshot for debug displays: chord, bar, layers, voices, bank timings. Allocates. |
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
| `speed` | Wind level and brightness; "active" (drums in) above 20 m/s. |
| `altitude` | City hum and traffic fade out above the streets; high wind comes in from 35 m to 140 m; birds only below 50 m. |
| `flowLevel` | Layers: 2 adds the full drums and the arpeggio, 3 the lead. |
| `swinging` | Drums and stabs come in, and stay for 3.5 s after the last line. |
| `falling` | After 0.8 s of falling with no line, a low-pass closes over the music (to 320 Hz by about 3 s); it reopens in a fraction of a second when the fall ends. |
| `diving` | A louder, brighter wind. |
| `wallProximity` | Wind gusts and a whistle near walls. |
| `daylight` | Birds by day, crickets at night, the city quieter at night. |
| `flow` | Not used (the level is enough). |

### Events

| Event | Sound |
| --- | --- |
| `lineFired` | "thwip", panned to the hand |
| `lineAttached` | thunk and rubbery twang (woody on trees and props) |
| `lineReleased` | soft snap, scaled by quality; `perfect` adds a bell chime on the music's current chord, one step of its scale higher per `streak` |
| `lineFizzled` | dry puff, panned to the hand |
| `zip` | rising zing |
| `perched` | light landing |
| `slingshotFired` / `slingshotLaunched` | stretching twang / thoom, twang and a whoosh across, a wind gust, a short music duck |
| `landed` | thud scaled by `impact` (light or heavy), a roll, or a splash on water |
| `footstep` | per surface (ground, roof gravel, terrain, water, wall, wood), scaled by speed |
| `wallrunStart` / `wallrunEnd` / `wallJump` / `stumble` / `diveStart` | scuffs, kicks, whooshes, a thud and scrape, an air rush |
| `nearMiss` | a Doppler pass-by and a wind gust |
| `waterEnter` / `waterExit` | big splash / small splash and drips |
| `flowLevel` (rising) | a crash into the next bar |
| `collect` | a quick bell arpeggio up the current chord (longer for the last spark) |
| `ringPassed` | a whoosh and the current chord; the last ring plays the tonic and the music resolves to it on the next beat |
| `challengeStart` | "go": a rising whoosh into a tonic stab |
| `challengeEnd` | a fanfare by medal (gold, silver, bronze, none) over a music duck; a best time adds a sparkle |
| `ui` | soft clicks and swishes (tap, open, close, back, toggle), never muffled by pause |
| `diveEnd` | nothing of its own: the wind and the music's filter follow the state |

### Scenes

| Scene | Music | World |
| --- | --- | --- |
| `menu` | pads and a soft arpeggio | no wind or ambience |
| `play` | adaptive: pads and bass; drums when swinging; full drums and arpeggio at flow 2; lead at flow 3 | wind and ambience |
| `challenge` | the driving variant (four on the floor, pumping pads), adaptive on top | wind and ambience |
| `pause` | the paused scene's music, −10 dB through a 700 Hz low-pass | world −9 dB, 900 Hz low-pass; UI clear |
| `results` | a calm groove | ambience at half |

## How it works

- **Bank** (`synth/bank.ts`): every effect (`synth/sfx.ts`), drum, bass note, pluck, e-piano note
  and bell (`synth/instruments.ts`) and the ambience beds (`synth/beds.ts`) are recipes rendered at
  start-up in OfflineAudioContexts, a few variations each, normalised to −1 dBFS, in priority
  order: UI, lines, the menu's arpeggio, feet, drums, bass, keys, bells, the rest of the movement
  set, ambience, then the challenge sounds. Wind, crickets, birds and the reverb impulse responses
  are computed directly in JavaScript.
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
  variation each time, with a little pitch jitter.

## Measuring it

We cannot listen in the container, so the sandbox measures:

```bash
npm test                                                        # theory, composer, scheduler, events, mix, voices, analysis
node tools/shoot.mjs audio --script tools/audio/check.mjs --no-shot
```

`?scene=audio` is the bench: a start button, scene buttons, listener sliders, every effect, and an
autoplay of a scripted swing session. `tools/audio/check.mjs` renders every effect, sample and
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
- **CPU**: filters update at k-rate; about 25 voices at most; two convolvers.
