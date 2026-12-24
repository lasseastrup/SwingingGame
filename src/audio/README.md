# Audio

Everything the game sounds like (DESIGN §13, VISION §§3–5): a cartoon car with rubber-hose arms, a
street full of people and things to slap, a cast who talk, an adaptive synth-funk soundtrack and a band
that plays the story. It comes from four places:

| | Where it is made | What the game gets |
| --- | --- | --- |
| **Synthesised at start-up** (the car, the arms, wind and city, the funk's instruments) | `synth/`, in the player's browser | nothing to download, 21 MB of buffers |
| **The workshop's sounds** (hands, props, vehicles, crowds, the story's big moments, horns) | `tools/audio/foley/`, on a developer's machine | `public/sfx/*.mp3` (packs of takes, 32 kHz) and `sfxManifest.json` |
| **The band** (strings, brass, a kazoo's relatives, a choir made of the cast) | the same workshop, packs called `band-…` | takes, and pieces written out as text in `score/pieces/` |
| **The cast** | `tools/voice/`, text-to-speech and processing | `public/voice/<line>.mp3` and `voiceManifest.json` |

Nobody waits for any of it: a sound that has not arrived is not played, a line that is missing lasts as
long as it would have, and until the band is there the funk plays for it.

## Using it

```ts
import { createAudioSystem } from './audio';

// 1. At boot, as early as you like: synthesis starts at once, offline, with no AudioContext.
const audio = createAudioSystem();
audio.applySettings(settings);
audio.applyLoadout(loadout); // the horn and the engine
audio.setScene('menu');

// 2. Inside the first user gesture. On iOS a touch's activation is its *end*: call this from
//    pointerup, touchend or click (or keydown), never from a touch's pointerdown/touchstart.
//    By default the system also listens for those gestures itself (autoUnlock), so a missed call
//    only delays audio to the next tap.
button.addEventListener('pointerup', () => void audio.unlock());

// 3. Every frame, after the simulation: the frame's events, then the listener state, and where the
//    camera is and which way its right is (in the simulation's frame), so that things are heard there.
for (const e of events) audio.onEvent(e);
audio.update(dt, listener, { position: camera.position, right: cameraRight });

// 4. On app state changes.
audio.setScene('play'); // any `AudioScene`; the scene already on is a no-op
audio.applySettings(settings); // music, effects and voice volume (ramps smoothly)
document.addEventListener('visibilitychange', () => (document.hidden ? audio.suspend() : audio.resume()));

// 5. Speech: the story decides who talks and when; nothing queues by itself.
audio.voice.preload(['pizza.you', 'pizza.hot']);
const line = audio.voice.play('pizza.you', { channel: 'world' });
audio.voice.place(line, pan, metres); // every frame while it lasts
await line.done;
```

`createAudioSystem(options?)` returns a `GameAudio`, which is the contract's `AudioSystem` plus:

| Member | |
| --- | --- |
| `unlock(): Promise<void>` | Creates the AudioContext (first call), plays a one-sample silent buffer inside the gesture (what iOS needs) and resumes. Resolves when running or after 1.5 s; never rejects. |
| `applySettings(s)` | `musicVolume`, `sfxVolume`, `voiceVolume` (0–1, curve 40·log10 v dB: half is −12 dB). |
| `setScene(scene)` | See [Scenes](#scenes). |
| `onEvent(e)` | Plays the event's sound(s); see the tables below. Allocates only the nodes of what it plays. |
| `update(dt, s, ears?)` | The car, wind, ambience, music layers, ducking, note scheduling. Allocates nothing of its own. Without `ears` everything is in the middle; `null` says that there is no city to be in just now (the menu, a set), and then nobody of the city is heard. |
| `horn()` | The hero's horn, whichever they have. |
| `suspend()` / `resume()` | App hidden / shown. `resume()` re-arms gesture unlocking in case iOS refuses outside a gesture. |
| `ready` | Every sound synthesised (sounds already rendered play before that). |
| `state` | `'locked'` (waiting for a gesture), `'running'`, `'suspended'`, `'unavailable'` (no Web Audio: every call is a no-op, and the cast speaks silently, so that the story goes on). |
| `info()` | A snapshot for debug displays: what plays, layers, voices, the engine, packs, memory held. Allocates. |
| `context`, `graph`, `music`, `soundtrack`, `voice`, `sprites`, `rack`, `bank` | The parts, for tools. |
| `dispose()` / `release()` | Closes the context; `release` leaves what it was lent (a bank, packs, a band) alone. |

Options are documented at `AudioSystemOptions` (`system.ts`): a seed, and what tools and tests need to
put their own context, clock, bank, packs, band or cast in.

Nothing throws into the game loop: every entry point catches, logs at most five `console.warn`s, and
carries on.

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
| `flowLevel` | Layers of the funk: 2 adds the full drums, the arpeggio and a crowd that sings, 3 the lead. |
| `swinging` | Drums, stabs and guitars come in, and stay for 3.5 s after the last line. |
| `falling` | After 0.8 s of falling with no line, a low-pass closes over the music (to 320 Hz by about 3 s); it reopens in a fraction of a second when the fall ends. |
| `diving` | A louder, brighter wind. |
| `wallProximity` | Wind gusts and a whistle near walls. |
| `daylight` | Birds by day, crickets at night, the city quieter at night. |
| `flow` | Not used (the level is enough). |
| `surroundings` | Not used yet. |
| `crowd`, `traffic` (0–1, optional) | The pavement's murmur, and more rumble from the street. |
| `lift` (0–1, optional) | The Moon's pull: the world goes hollow, and the wind sings. |

### Events

A line is an arm now (DESIGN §3.10), and the car has no feet: the line and footstep effects keep
their ids (`thwip`, `stepGround`, …; `tools/audio/check.mjs` balances by them) with the car's sounds.

| Event | Sound |
| --- | --- |
| `lineFired` | the arm shooting out, "byoing": a rubbery note leaping up with a flutter, a push of air, a pop; panned to its window |
| `lineAttached` | the glove slapping the wall, its squeak as it grips, the arm going taut (a twang); a woody knock on trees and props |
| `swingLow` | the bottom of a swing: a rush of air, more with the speed and close to the road, and the arm leaning on a low rubber note with a creak |
| `swingSweet` | "now": one quiet note of the music's chord as HAND lights up (DESIGN §3.4), the question a perfect release's chime answers |
| `lineReleased` | the arm snapping back (a quick rubbery zip down and a pop), scaled by quality; `perfect` adds a bell chime on the music's current chord, one step of its scale higher per `streak` |
| `lineFizzled` | a floppy miss: a rubbery note drooping with a wobble, a flump |
| `zip` | the arm hauling the car in: a rubber band stretching up, creaking, then a "pwip" |
| `perched` | a small bounce on the springs and a squeak |
| `slingshotFired` / `slingshotLaunched` | stretching twang / thoom, twang and a whoosh across, a wind gust, a short music duck |
| `leap` | the hop: the suspension squats with a thunk and springs, "boi-oing" |
| `landed` | by `impact`: a bump, a short spring wobble and a squeak; harder, a deep thud, the chassis clanking and "boyoyoing"; a tumble (three bonks and a skid) for a roll; a splash on water |
| `footstep` | the tyres' texture per surface, soft swells that blend at four to six a second: asphalt's road roll (every other one catches a seam), gravel's crunch on roofs, dirt and grass, spray on water, rubber scrubbing a wall, a deck's planks; brighter with speed. While the car climbs a wall by its arms (`climb`), a glove pats on with every one of them, on that hand's side |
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
| `ringMissed` | the interface's own soft "never mind", once: it is gone, and the next one lights up |
| `challengeStart` | "go": a rising whoosh into a tonic stab |
| `challengeEnd` | a fanfare by medal (gold, silver, bronze, none) over a music duck; a best time adds a sparkle |
| `ui` | soft clicks and swishes (tap, open, close, back, toggle), never muffled by pause |
| `diveEnd` | nothing of its own: the wind and the music's filter follow the state |
| `respawned` | nothing (see `SILENT_EVENTS`) |

The game's newer events (what they weigh in the mix is in `foley.ts`, which take is played and when in
`eventmap.ts`). Whatever has a `position` is heard from there, when `update` is told where the ears are:
from its side, as loud as ever within 13 m, 8 dB down at 30, 17 at 80. What the story needs heard is never
more than 10 dB down, and what happens to the player rather than in a place not at all.

| Event | Sound |
| --- | --- |
| `highFive` | the most important sound in the game: a meaty clap and a ring in tune, a step of D major higher with every link of the chain; `quality` ≥ .8 is the slightly too good one, with an octave on top. Every fifth in a row somebody shouts, every tenth the street cheers |
| `slap` | by what was hit: air, a person, a wall, a sign, a car, a clamp |
| `propHit` | thirty-odd kinds of thing, each with a character: the melon, the gnome, the hydrant. Speed makes it louder |
| `vehicleHit` | bump, landing or grab, by weight; slapped, or hit hard, it answers with its horn, a chord of the music's key. Driven through (`crash`): sheet metal and glass, and a hubcap that runs away; something heavier for the heavy ones |
| `vehicleDown` | one that was driven through comes down on its springs, over there |
| `trickStart` `trickTurn` `trickEnd` `trickBail` | a whirr that winds up with every turn; a thump and a coin; or a boing and a hubcap |
| `leaves` | a crown being driven through (DESIGN §9.6): a burst of leaves and a snap of twigs going in, a rustle on the way and coming out, more with the speed; a knock on wood and everything coming down when it was the trunk; a rustle when a hand takes hold |
| `pickup` `throw` `caught` | as good as they sound; ice cream and pizza land differently |
| `chain` `chainBanked` `chainLost` | links up the scale; the till; the air going out |
| `fame` `sticker` `unlock` `missionStart` `missionEnd` `objective` | fanfares in three sizes, peel and stamp, clapperboard, won, lost, noted. A count that goes up more often than every four seconds goes without its bell |
| `cue` | a moment of the story: one sound each (`MOMENT`), or a sound and a word to the soundtrack: see below |

| Cue | What else happens |
| --- | --- |
| `armPop` | during the advert the band falls apart: it sags, spills, is silent, and after 4.9 s limps on. While sneaking it fumbles and pulls itself together after 3.8 s |
| `recordScratch` | the needle is off the record; if a conversation follows, it is held in silence |
| `titleSlam` (strength), `questionFall`, `questionBounce`, `titleOut` | the title's sting lands with the card's words; the answer comes when the question mark hits the ground |
| `giantFive` | strength ≥ .95 or none is the Moon's: the biggest sound in the game, 1.15 s of nothing at all, then what it did to the air. Less is a very big hand. In the finale the band stops until the crowd cheers |
| `moonWake` `setCrash` `success` `fail` | the music makes room |
| `firework` | one for every burst of them, sent by the story's stage with the burst (`Stage.burst`): a crackle, a gold rain or a plain bang, heard as near as it is drawn |
| `crowdCheer` `crowdGasp` `crowdLaugh` `crowdAww` `crowdClap` | the whole street, unless `strength` is given and under .6, or a hand has been slapped that moment: then it is the two or three people standing there |

With no arms the car makes no sound of hands: the story does not say `slap` then, and neither does this.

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

The street and the car are louder or softer in each (`SCENES`, `system.ts`); the music is the business
of a director (`score/soundtrack.ts`, whose table `PLAN` this is). `cut` is at once; `beat` and `bar` are
the next one of whatever is playing, a fifth of a second to 2.3 s away. Until then it can be taken back:
ask for what is still on, and it goes on as if nothing had been said. (One scene of the story often
follows another with the street's music between them for a frame or two.)

| Scene | Music | Comes in | Ends |
| --- | --- | --- | --- |
| `menu` | funk: pads, a soft arpeggio, somebody whistling far away | at once, faded .8 s | |
| `play` `challenge` `results` | the adaptive funk (below) | on the bar; `results` on the beat | |
| `pause` | whatever was on, −10 dB through a 700 Hz low-pass | at once | with `voice.pause(false)`, or any other scene. A look into the `garage` in between changes nothing |
| `garage` | a lazy radio | beat | loops |
| `advert` | a car commercial that cannot be faulted, 50 s | cut; picked up where it was if it was left less than a minute ago | `armPop` derails it |
| `title` | a sting, by which card it is and whose line is spoken | cut to black, then with the words | goes back to the scene before 1.1 s after `titleOut` unless another scene follows |
| `dialogue` | very little | beat | loops |
| `errand` | cheerful hurry | bar | loops |
| `chase` `boss` `sneak` | what they say | beat | loops |
| `float` | the tune without weight | bar | loops |
| `moon` | the tune, very slowly, by few | beat, over 1.6 s | loops |
| `sad` | the tune on a toy piano | after .7 s of nothing | loops |
| `finale` | everybody | after .3 s of nothing | loops |
| `credits` | the whole song, sung | cut | loops from its fifth bar |

A piece that comes back goes on with the section after the one it was left in, for two and a half
minutes; then it starts again. If the band's instruments for a scene have not arrived, the old scene
goes on for a moment and then the funk stands in; `soundtrack.expect(scene)` has them ready.

### Voices

`voice.ts` (`SpeechPlayer`) and `voicebus.ts`. Four channels: `announcer` (close), `radio` (a small
speaker with a hiss, and a click when it opens), `world` (dry; `place` gives it a side and a distance)
and `off` (a room next door). Up to four people at once; a street's bark does not push the music down,
everything else does: 6 dB, and more where words are. Lines are fetched when wanted, 36 s of them kept
decoded. `level()` is the mouth: 30 values a second out of the manifest. `follow(clock)` ties them to
the story's clock, `pause(on)` holds them.

## How it works

- **Bank** (`synth/bank.ts`): every synthesised effect (`synth/sfx.ts`), drum, bass note, pluck, e-piano
  note and bell (`synth/instruments.ts`) and the ambience beds (`synth/beds.ts`) are recipes rendered at
  start-up in OfflineAudioContexts, a few variations each, normalised to −1 dBFS, in the order in which
  they are missed: UI, lines, the menu's arpeggio, the car's one-shots, feet, drums, bass, keys, bells,
  the rest of the movement set, ambience, then the challenge sounds. At 32 kHz, except for the drums
  (48) and what has no treble (24). Wind, crickets, birds, the reverbs and the car's six loops
  (`synth/motor.ts`) are computed directly in JavaScript, the loops in three parts while the audio
  threads render, so that they add no stall.
- **Packs** (`sprites.ts`, `foley.ts`, `foleyplayer.ts`): the workshop's sounds arrive as MP3s with a
  click at the head, by which their takes are found to the sample whatever the decoder did; they are kept
  as 16 bits and turned into buffers when first played.
- **`crisp.ts`**: browsers play a 32 kHz recording by drawing straight lines from sample to sample, which
  dulls it (2 dB at 8 kHz, 6 at 14). Three taps, put on once, make up for that in the voices and the bank;
  the packs come with it already in them (`build.mjs`).
- **Mix** (`graph.ts`, levels in `mix.ts` and `foley.ts`): music, world, ambience, voice and UI buses; a
  hall for the music, a street canyon for the effects; pause muffling, the fall low-pass, the hush after
  a giant five, ducking under speech and stings; a glue compressor and a limiter. Every level was set by
  measurement (below). Levels in `foley.ts` are loudness as heard, so that rendering a sound again never
  changes the balance.
- **The funk** (`theory.ts`, `composer.ts`, `patterns.ts`, `music.ts`, `scheduler.ts`): D major at
  110 BPM with a light swing, composed as it goes, in eight-bar sections: groove, lift, *hook*, groove,
  heroic, *break*, lift, *hook* (a challenge: drive, lift, hook, drive, heroic, hook). The hook is the tune
  of the whole score, `score/theme.ts` (*car, with, arms*), always answered by two hands; the break takes
  the floor away and builds it up again; both are written out. The rest comes from a progression bank, a
  lead that plays call, response, call, cadence, and patterns. Strong beats land on chord tones; no note is
  held on an avoid note. Notes are scheduled 0.3 s ahead on the audio clock; a longer stall skips the late
  steps rather than playing them in a heap.
- **Guests** (`guests.ts`): players of the band who sit in with the funk: slapped bass, clavinet, wah, a
  second snare, bongos, tambourine, brass, vibes, a whistle, hands and voices. `ROLL_CALL` names their
  takes, which are kept out for good.
- **Layers** (`intensity.ts`): from the scene and the listener state; layers come in on the next beat (the
  lead on the next bar) and leave only after a few seconds unwanted. Pads, keys and arpeggio step back
  for every kick drum from flow 2 on.
- **The band** (`score/`): a piece (`pieces/*.ts`) is text: `D5:2 B4 F#5:6 .:6 | …`, sixteenths and bar
  lines (`notation.ts`). `types.ts` compiles it and knows its time map, `sampler.ts` which take of an
  instrument plays which note and how loud, `rack.ts` brings the takes out and puts them away (LRU,
  11 MB), `strike.ts` strikes one note, `band.ts` plays a piece in time and lets sections change on
  request, `soundtrack.ts` is the director.
- **Effects** (`sfxplayer.ts`, `foleyplayer.ts`, `voices.ts`): fixed channels, made once; per-sound and
  global caps with priority-aware stealing and a 6 ms fade on a stolen voice; a different take each
  time; a minimum gap for sounds that would nag.
- **The car** (`car.ts`, `CAR_MIX`): on the effects bus, dry; the catalogue's other engines are one loop each.

## Making things

```bash
# The cast. Records what is new or whose reading changed, and nothing else; needs the network.
node tools/voice/record.mjs [--only advert,pizza.you] [--retake pizza.you] [--dry]
node tools/voice/check.mjs                        # every file against its text: length, level, clipping
python tools/voice/listen.py [--only pizza]       # what a speech recogniser hears, against the script (its header says how to get one)

# The workshop. Deterministic; only what changed is rendered again.
node tools/audio/foley/build.mjs [--only melon,gnome] [--sheet out.png] [--pack hands]
node tools/audio/foley/build.mjs --fresh --pack band-song   # after re-recording a title.* line: they sing it

# The score, without a browser: levels, balance, clashes, sound, spectrogram.
node tools/audio/score/render.mjs credits [--wav out.wav] [--sheet out.png] [--solo brass]
```

A line that should be read differently: change its reading in `src/story/script.ts` (or an exception in
`tools/voice/takes.json`), run `record.mjs`; `--retake` rolls the dice again for the same reading. Raw
takes are kept in `tools/voice/cache/`, which git does not see. Never run two at once.

### Films

```bash
# What the game sounded like, from the log `tools/film.mjs` writes beside each shot; parts that add up.
node tools/audio/bounce.mjs film/x/shot.json shot.wav [--stems] [--no-master] [--lead 4] [--from 2 --to 9]
node tools/audio/bounce.mjs --scene chase --seconds 20 chase.wav     # without a log; also --cue, --say
node tools/audio/bounce.mjs --check                                  # is it in time?

# Music to a cut: a cue is a description of parts (tools/audio/score/cues: trailer.ts, and its last note, button.ts).
node tools/audio/score/render.mjs --cue <cue.ts> --wav out.wav [--stems] [--only drums,hits]
node tools/audio/score/render.mjs --cue <cue.ts> --grid [grid.json]  # just its bar lines, to cut to

# All of it together: shots, music, narrator; ducked, limited, at the web's loudness.
node tools/audio/mixdown.mjs sheet.json out.wav [--loud -14] [--stems]
```

`bounce.ts` puts the real audio system on an offline context and tells it everything again, at the time
it was told; a slap is where it was to the millisecond. Music for a film may use `studio.mjs`: players
who are synthesised note by note, too heavy for a phone.

## Measuring it

We cannot listen in the container, so everything is measured:

```bash
npx vitest run tests/audio                         # theory, composer, events, mix, score, voices, sync
node tools/audio/levels.mjs [scenes|voices|sounds] # how loud everything is in the game
node tools/shoot.mjs audio --script tools/audio/check.mjs --no-shot
```

Where the levels should be, at the output (LUFS): a conversation −26, sad −23, Moon −21, menu, garage and
sneaking −20, float −19, results −18.5, advert −18, errand −17.5, play, chase and boss −16.5, challenge
−16, finale and credits −15.5; somebody speaking −13 to −16; a perfect high five 8 dB over the music for a
tenth of a second.

`?scene=audio` is the bench: a start button, scene buttons, listener sliders (the car's throttle,
drift, drift level, boost and "on wheels" among them; a boost runs down as in the game), every
effect, an autoplay of a scripted swing session and a "drive" autoplay (about 24 s: pulling away,
a purple drift and its boost, a hop, an arm swing, a hard landing, an orange drift, a crash).
`tools/audio/check.mjs` renders every synthesised effect, sample and soundtrack intensity offline
through the production code, checks levels, clipping, lengths, the balance between events and the share of
the music's pitch in the key, samples the heap while `update()` runs, and writes WAV files to
`shots/audio/`.

## Platform notes

- **iOS unlock**: only an activation-triggering event can start audio: for touch that is
  `touchend`/`pointerup`/`click`. The system plays a silent buffer and resumes inside it.
- **Interruptions** (a call, Siri, another app's audio) leave the context suspended or
  "interrupted"; the next gesture resumes it (auto-unlock re-arms itself).
- **Silent switch**: Web Audio follows the ring/silent switch on iOS (an "ambient" session), which
  suits a game played next to the player's own music.
- **Sample rates**: buffers play in a context at any rate; the reverb impulse responses are made at the
  context's own rate (a ConvolverNode requires it).
- **CPU**: filters update at k-rate; three convolvers. The car's loops are always running (silent ones
  too: they cost little, and starting sources per frame would allocate); its update is about 3 µs and
  schedules automation only when a value moved enough to hear.
- **Memory**, with every cache full: the bank 21 MB, the workshop's packs 19 (as 16 bits) and 2 of
  buffers made from them, the band 11, speech 5, reverbs 2: about 60 MB. `info().held` says what it is.
- **What it costs** the audio thread, live: about what the prototype's sound did, a third of it the reverbs.
  A render ahead of time costs more, because every note of it is there from the beginning.
- **The service worker** precaches the game and the packs, not the cast: each line goes into a cache of
  its own when it is first heard (`scripts/sw-template.js`).
