# `src/ui`: menus, HUD and platform (workstream G)

Plain TypeScript, DOM and CSS over the canvas (DESIGN §12). No framework, no fonts, no images: the
title is monoline SVG lettering, the icons are inline SVG, the CSS is injected by `createUI`. The UI
receives data and emits callbacks; it never imports the simulation, the renderer or the audio.

## Wiring it into the app shell

```ts
import { InputController } from '../input';
import { createUI, hudInfoFromStatus, newHudInfo, registerServiceWorker, standardTutorial } from '../ui';

const ui = createUI(document.getElementById('app')!, {
  onFirstGesture: () => audio.unlock(),            // inside the first user-activation event
  onPlay: () => startFreeSwing(),                   // UI is already showing the HUD
  onChallenge: (id) => startChallenge(id),          // from the list, Retry or Next
  onNewPlanet: (seed) => { ui.loader.show('Growing a new planet'); generate(seed); },
  onSettingsChange: (s, key) => applySettings(s),   // already saved; continuous on sliders
  onPause: () => game.pause(),                      // HUD pause button, or the rotate card mid-play
  onResume: () => game.resume(),
  onRestart: () => restartChallenge(),
  onQuit: () => backToOrbit(),
  onRotate: (blocked) => (blocked ? game.pause() : undefined),
  onTutorialDone: (skipped) => {},
  onEvent: (e) => audio.onEvent(e),                 // { type: 'ui', action } for clicks and swishes
}, { challenges, seed, defaultSeed: 1, version: '0.1.0' });

const input = new InputController(container, { ignore: ui.isUiTarget });
const hudInfo = newHudInfo();                       // keep one and mutate it: no per-frame allocation

// every frame
for (const e of events) ui.onEvent(e);              // HUD flashes and tutorial conditions
hudInfoFromStatus(mode.status, hudInfo);            // sparks, clock, rings, progress, Free Swing's tallies
// (and hudInfo.target: the objective projected to CSS px, see below)
ui.update(dt, snapshot, hudInfo);                   // HUD and tutorial
if (frame.pause && ui.screen === 'play') ui.pause.open();

if (import.meta.env.PROD) registerServiceWorker((apply) => ui.offerUpdate(apply));
```

Mount the UI inside the element the `InputController` listens on (or anywhere): presses on buttons,
menus, the loader and the rotate card carry `data-ui` and are ignored by the hands; everything else
(the canvas, the HUD read-outs, the hand indicators under the thumbs) is the play area.

The menu leaves the right part of the screen clear for the planet: frame it in the space right of
`.ps-menu__col` (the sandbox measures that element to do so).

## `createUI(container, callbacks?, options?): UI`

**Options** (`UIOptions`): `storage` (a `KeyValueStore`; default localStorage when it works, else
memory), `challenges`, `seed`, `defaultSeed`, `insets` (simulated safe areas; default from
`?insets=`), `rotateCard` (`'touch'` default, `'always'`, `'never'`), `unlockAll` (default
`?unlock=all`), `version`.

**The `UI` object**

| Member | What it does |
| --- | --- |
| `show(screen)` | `menu`, `challenges`, `settings`, `newplanet`, `credits` (menu pages open over the menu; Back returns), `play` (HUD only), `pause`, `results` (over the HUD), `none` |
| `screen`, `back()` | the top screen; go back one page (also Escape) |
| `update(dt, snapshot, info?)`, `onEvent(e)` | per frame and per game event: HUD and tutorial together |
| `hud.update(snapshot, info?)`, `hud.onEvent(e)`, `hud.press(hand)`, `hud.visible` | the HUD on its own; `press` flashes a hand straight from raw input |
| `hud.setControls(scheme)`, `hud.setStick(view, held)` | two hand indicators (`'hands'`) or the stick and the action button (`'stick'`, DESIGN §2.4); per frame in the stick scheme, the input's `StickView` and whether the button is held |
| `menu.setContinue(on)`, `menu.setSeed(seed)` | Play ↔ Continue; the planet chip |
| `pause.open({ restart?, subtitle?, stats? })` | Restart defaults to on when the HUD last showed a challenge; Free Swing's tallies default to the HUD's last ones |
| `results.finish(id, time)` | records the run in progress (saved), works out medal, best and Next, shows the results; returns the `ResultsData` (null for an unknown id) |
| `results.open(data)` | shows results computed elsewhere |
| `challenges.set(list)`, `challenges.list()` | the challenge list, in unlock order |
| `tutorial.start(steps)`, `.update(dt)`, `.onEvent(e)`, `.skip()`, `.stop()`, `.active`, `.step`, `.phase` | prompts; done or skipped saves `settings.tutorialDone` and calls `onTutorialDone` |
| `loader.show(label?, tip?)`, `.progress(fraction, label?)`, `.hide()`, `.visible` | world generation screen with rotating tips |
| `rotate.blocked`, `rotate.check()` | the rotate-your-phone card (touch devices in portrait) |
| `settings.get()`, `settings.set(key, value)` | the saved settings; `set` saves, redraws and calls `onSettingsChange` |
| `progress.get()`, `progress.save()` | the saved progress; mutate it, then save (e.g. a spark collected) |
| `prefs` | the `Preferences` behind both |
| `offerUpdate(apply)` | "A new version is ready — Update" toast |
| `toast(message, ms?)`, `rearmGesture()`, `isUiTarget(target)`, `dispose()` | |

**Callbacks** (`UICallbacks`): see the wiring above; each is documented in `types.ts`. Navigation the
UI can do by itself (opening pages, Back, showing the HUD after Play) it has already done when the
callback runs.

## HUD data

`HudInfo` (`newHudInfo()`): `mode` (`'free'` shows sparks, `'challenge'` the clock and rings,
`'none'` nothing), `sparks`, `sparksTotal`, `time`, `rings`, `ringsTotal` (0 hides the ring count),
`progress`, `progressTotal`, `progressLabel` (`ModeStatus.progress`: a chip beside the clock, its icon
picked from the label, which shows where there is room; total 0 hides it), `stats` (`{ show, style,
topSpeed, longestChain, laps }`: Free Swing's tallies, for the style count beside the sparks and the
pause screen), `target` (`{ show, x, y, behind, distance }`: the next ring projected to CSS pixels by
the app, mirrored when behind the camera; the arrow appears when it is off screen or behind),
`slingshotCooldown` (the cooldown's full length, default 3 s). `hudInfoFromStatus(status, info)` fills
everything but `target` and `slingshotCooldown` from a `ModeStatus`. From the `PlayerSnapshot` the HUD
reads `speed`, `flow`, `flowLevel`, the ropes, the targets and `slingshotCooldown`; from events,
`lineFired`, `lineFizzled`, `lineReleased` (perfect: gold burst and screen-edge flash),
`slingshotFired`, `flowLevel`, `collect`, `ringPassed` and `ringMissed` ("Missed" fades in under the
ring count, the arrow's badge swells once; no flash).

In the stick scheme the hand indicators give way to the stick (its base where the thumb landed,
the knob at the thumb) and the action button, which lights when either hand has an anchor and
fills while a line is attached.

The objective arrow (`arrow.ts`, pure and tested) sits where a ray from the middle of the screen toward
the objective meets a track inside the safe area: below the top row, cut back round the meter and the
hand indicators. Behind the camera only the objective's bearing counts: straight behind is the bottom
edge pointing down, and the arrow moves round toward the nearer side as the objective comes abeam. On
the bottom edge it keeps to one side of the middle, where the camera frames the hero.

A frame writes only transforms, opacity (via classes on state changes) and text, and only values
that changed; it creates no elements and reads no layout. Flashes use the Web Animations API.

## Challenges and results

`ChallengeDescriptor { id, name, description, kind: 'rings' | 'lap' | 'summit' | 'flow', medalTimes:
{ gold, silver, bronze } }` (seconds, lower is better), for workstream H to fill. A challenge
unlocks when the one before it has been finished. Pure helpers in `progress.ts`: `medalFor`,
`recordChallengeResult`, `isChallengeUnlocked`, `nextChallenge`, `medalCounts`, `collectSpark`.

## Tutorial

`TutorialMachine` (DOM-free) runs `TutorialStep`s: `{ id, side: 'left' | 'right' | 'both' |
'center', icon, text, hint?, check?(dt), hold?, onEvent?(e), praise?, celebrate?, minTime?,
timeout? }`. A step is done when `check` has returned true for `hold` seconds or `onEvent`
returned true, after at least `minTime`; `timeout` moves on quietly. The view puts the prompt by
the thumb it is about and pulses that hand's indicator. `standardTutorial({ snapshot, held })` is
the DESIGN §12.5 script against the contracts only; workstream H may replace it.

## Persistence

`localStorage` keys `pocketswing.settings` (`{ version: 1, settings }`; `controls` picks the
scheme Free Swing uses, Stick by default) and
`pocketswing.progress` (`Progress`, `version: 1`). Reads go field by field with defaults for
anything missing or invalid; unparsable data is kept aside under `<key>.corrupt`; every read and
write is caught, so blocked or full storage leaves the game running from memory (the settings page
says so). A slider drag is saved a moment after it stops and when the finger lifts; anything
pending is flushed on `pagehide` and when the app is hidden.

## Safe areas and motion

All layout uses `--sa-l/t/r/b`: `env(safe-area-inset-*)` on a device, or `?insets=l,t,r,b` (CSS
px), `?insets=notch` (47,0,47,21) or `?insets=island` (59,0,59,21) for screenshots. Reduce motion
(the setting or the system's) keeps fades and drops movement.

## PWA

`registerServiceWorker(offer, url?)` registers `sw.js`, offers waiting versions through `offer`,
activates on agreement and reloads, and checks for updates when the app returns to the foreground.
Icons are drawn in `art.ts` and rendered by `node tools/icons/render.mjs` into `public/icons/`.

## Sandbox and harness

`?scene=ui&screen=menu|challenges|settings|newplanet|credits|hud|pause|results|tutorial|rotate|loader`
with `insets=`, `notch=left|right|none`, `mode=challenge`, `t=<s>` (freeze), `medal=`,
`progress=none`, `unlock=all`, `backdrop=none` (no 3D world, for quick interaction runs). Hooks
`info(patch)` (merge into the HUD data; a `target` pins the arrow) and `event(e)` (a game event, e.g.
`ringMissed`). Scripts, all touch-only (`node tools/shoot.mjs ui --touch --no-shot --query <q> --script <file>`):

| Script | Query | Checks |
| --- | --- | --- |
| `tests/ui/harness/screens.mjs` | (add `--size`) | every screen, with and without a notch |
| `tests/ui/harness/menus.mjs` | `screen=menu` | every menu, settings by tap, swipe and drag; UI taps never press a hand |
| `tests/ui/harness/persistence.mjs` | `screen=menu` | settings survive a reload; tutorial and reset; blocked storage |
| `tests/ui/harness/rotate.mjs` | `screen=hud` | portrait card pauses; turning back leaves pause up |
| `tests/ui/harness/play.mjs` | `screen=results&medal=gold&backdrop=none` | Retry, Next, Menu; the whole tutorial |

`src/ui/dev/fake.ts` holds the sandbox's stand-in challenges, progress and game; the app never
imports it.
