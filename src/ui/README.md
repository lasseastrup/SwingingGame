# `src/ui`: everything drawn over the game

Title cards, dialogue, the HUD, the menus, the garage, the album, the map, the newspaper, photo mode:
plain TypeScript, DOM, CSS and SVG over the canvas (VISION §7, §8). No framework, no images, one small
typeface that was drawn here. It is told things (`ui.story`, `ui.meta`, `ui.hud`) and calls back; it
imports no simulation, renderer or audio.

| Where | What |
| --- | --- |
| `index.ts`, `types.ts` | the shell: `createUI`, the stack of screens, focus, settings, callbacks |
| `lettering/` | the logo's alphabet (`glyphs.ts`), any word in it (`word.ts`), the typeface "Handover" (`font.ts`; made by `tools/fonts`) |
| `art/` | the drawing kit (`ink.ts`) and all that is drawn with it: gloves, props, the cast, stickers, garage items, the app icon; `canvas.ts` draws the same things on a canvas |
| `motion.ts` | character animation: a pose as a function of time, baked into Web Animations keyframes |
| `title/` | title cards; `timing.ts` says when each word lands |
| `story/` | dialogue, calls, cinema bars, fades, the newspaper |
| `hud/` | the HUD and the touch controls; `layout.ts` is where the buttons are |
| `screens/`, `overlays.ts`, `nav.ts` | front end, loader, dialogs, toasts, the glove that points |
| `standBy.ts` | the card for when there is no picture and none to be had (DESIGN §15.8) |
| `meta/`, `photo/` | garage, album, map, photo mode, and the moments (a sticker, a new name) |
| `copy/` | every joke that is not in the script |
| `styles/` | one sheet per area, joined and injected by `createUI` |
| `dev/` | the workbench's fakes; nothing in the game imports it |

## Wiring

```ts
const ui = createUI(container, callbacks, { challenges, seed, defaultSeed: 5150, version });
const input = new InputController(container, { ignore: ui.isUiTarget });

// after every resize: where HAND and SLAP are drawn
const { hand, slap } = ui.hud.buttons;
input.setButtons(hand.x, hand.y, slap.x, slap.y);

// every frame
ui.hud.setStick(input.stickView, frame.action.down);
ui.hud.setSlap(frame.slap.down);
ui.meta.hud(view);                             // fame, bolts, the chain (contracts/meta.ts)
for (const e of events) ui.onEvent(e);
ui.update(dt, snapshot, hudInfo);
```

Whatever can be pressed carries `data-ui`: `isUiTarget` keeps it from the hands. All callbacks
(`UICallbacks`, with the contract's `MetaCallbacks`) are optional. What the interface can do by itself
(open a page, go back, show the HUD after Play) it has done when the callback runs. The menu leaves the
right of the screen to the planet, right of `.ps-menu__col`; the garage leaves the middle right to the car.

`ui.story` is `StoryUI`, `ui.meta` is `MetaUI`; beyond the contracts:

| Member | What it does |
| --- | --- |
| `story.titleCard(card)` | also returns `TitleTiming`: when each thing on this card happens |
| `story.speaking` | somebody has a line up |
| `meta.photo(state, info?)` | `info` is what the frames print (`PhotoInfo`: title, line, date) |
| `menu.setContinue(on, next?)`, `setSeed`, `setFinished(on)` | the big button, "CAR WITH HAT?" on it, which the app says whenever the menu comes up; the question mark is gone for good |
| `HudInfo.mission` | a mission is on: the pause screen offers *Not now* (`onNotNow`) where the album is otherwise |
| `hud.setControls`, `setStick`, `setSlap`, `buttons`, `press` | the controls |
| `hud.setInput('touch' \| 'keys' \| 'pad')` | which glyphs hints show. The interface finds out by itself (`device.ts`) until this is called |
| `show`, `back`, `screen` | screens by name; `garage`, `album`, `map`, `photo` ask the app (`onGarageOpen` …), which answers through `ui.meta` |
| `standBy.show(options)`, `hide` | that card: what helps, how long it will be, and a button (`onReload`) once a new page would have a picture. May be told every second |
| `settings.note(most, small)` | beside the quality: that it is held at no more than `most` for now, and what happened, in small print |
| `pause.open`, `results.finish`, `results.open`, `challenges`, `tutorial`, `loader`, `rotate`, `settings`, `progress`, `offerUpdate`, `toast`, `rearmGesture` | as documented in `index.ts` |

The interface makes its own sounds by name, in step with what is seen:
`onEvent({ type: 'cue', cue, strength })` (`titleSlam`, `questionFall`, `paperShuffle`, `stamp`, `camera` …)
and `{ type: 'ui', action }` for taps.

## Title cards

`TITLE` (`title/timing.ts`), in seconds after `titleCard()`: the lead's words land at 0.30, 0.46, …, **the
word at 1.20**, its question mark at 1.31, the kicker at 1.85, the fine print at 2.15; the hand comes to
take the card away 0.72 before its end. `dropQuestion` adds loose, slip, gone, thud and full stop. With `beat`
a band plays the words in: the first at 0.30, then one every `beat` seconds, the word on the third.

## Drawing something new

A drawing is a list of parts on a 100 × 100 grid (`part`, `fine`, `marks` over `area` and `tube`): flat
colour inside one ink outline. `draw(parts, { ink, rim })` gives SVG markup, `rim` the white die-cut border
of a sticker; `paintAt(ctx, parts, …)` puts the same parts on a canvas. Colours come from `TOY`
(`art/props.ts`). `STICKER_GLYPHS` lists what a sticker's `art` may be. Words in the logo's letters:
`wordArt(text, …)`.

`drawPhotoFrame(ctx, w, h, frame, info)` (`photo/frames.ts`) draws a frame over a picture that is already on
the canvas; the finder and the app call the same function.

A canvas that stays on the page (the map's folds, photo mode's samples, the picture in an old front page) can be wiped
under it, with the browser's graphics process (DESIGN §15.8). Each is told by itself, with `contextrestored`, and takes
no paint before that: whoever keeps one listens to it and paints it again.

## The course of the day

A descriptor with `daily` hangs on the wall as a calendar (`screens/dayPoster.ts`): today's date, the days in a
row from `progress.stats` (`daily.ts`, over the game's own `dayOf`), a stamp once it has been driven. The sheets
of the days since the last look are torn off while the player watches, the stamp comes down once, and until
today's is done the menu's Courses carry a leaf with the date.

## Size, safe areas, motion

- `rem` is the interface's unit: 10 CSS px on an 844 × 390 phone, growing half as fast as the screen
  (`unit()` in `hud/layout.ts`). Style sheets use nothing else.
- `--sa-l/t/r/b` are the safe areas: the device's, or `?insets=l,t,r,b | notch | island`.
- Only transforms and opacity move. A frame of play creates no elements, reads no layout and writes only
  what changed. No blur over the game.
- `is-reduced` on the root (the setting, or the system's) keeps fades and drops movement; `is-keys` means the
  focus is shown, by a glove (`nav.ts`). `data-default` has the focus when a screen opens, `[data-page]` are
  what the shoulder buttons press.

## What is kept

`localStorage`: `pocketswing.settings`, `pocketswing.progress` (`Progress`), `pocketswing.album` (the stickers that
have been watched going in), `pocketswing.day` (the last day looked at on the calendar, and seen stamped), and
`pocketswing.losses` (the times the graphics card let go of the picture, `src/app/losses.ts`). Every read is checked
field by field, unreadable data is kept aside under `<key>.corrupt`, and without storage the game runs from memory and
says so in the settings.

## The first paint, icons, updates

`index.html` paints a light going past a car in the dark before anything has loaded; the loader
(`overlays.ts`) takes the light over and removes it. The icons are `art/icon.ts`, rendered into
`public/icons/` by `node tools/icons/render.mjs`. `registerServiceWorker` (`pwa.ts`) offers new versions through
`offerUpdate`, but not to a page that is the new version already, as the first one after a release is.

## The workbench

`?scene=ui&show=<state>` opens any state by name, over a photograph of the game (`backdrop=downtown | oldtown |
night | warm | none | world`), with `insets=`, `controls=hands`, `progress=none`, `unlock=all`. The states and their
options are in `dev/workbench.ts`: `title`, `drop`, `play`, `chain`, `say`, `call`, `cinema`, `result`, `garage`, `album`,
`map`, `photo`, `sticker`, `fame`, `challenges` (`done`, `run`, `away`), `press`, `standby` (`why`, `left`, `ready`,
`key`), `held` …

```bash
# several states as one contact sheet
STATES='[["title",{"word":"PIZZA?"},2600],["chain",{"links":9}]]' NAME=x node tools/shoot.mjs ui --touch --dpr 2 \
  --no-shot --query "show=menu&insets=notch" --script tests/ui/harness/states.mjs --out shots/states
# an animation as a strip of film
FILMS='[{"name":"pizza","show":["title",{"word":"PIZZA?"}],"at":"0.3,1.1,1.2,1.3"}]' node tools/shoot.mjs ui --touch \
  --no-shot --query "show=hud" --script tests/ui/harness/film.mjs --out shots/film
```

Checks through real touches (`node tools/shoot.mjs ui --touch --no-shot --query <query> --script <file>`), all in
`tests/ui/harness/`:

| Script | Query | Checks |
| --- | --- | --- |
| `menus.mjs` | `screen=menu&controls=hands&backdrop=none` | every menu by tap, swipe and drag; no button ever presses a hand |
| `persistence.mjs` | `screen=menu&backdrop=none` | settings and progress survive a reload; reset; blocked storage |
| `play.mjs` | `screen=results&medal=gold&backdrop=none&controls=hands` | Retry, Next, Menu; the whole two-hands tutorial |
| `rotate.mjs` | `screen=hud&backdrop=none` | the portrait card pauses; turning back leaves pause up |
| `keys.mjs` | `show=menu&backdrop=none` (without `--touch`) | every page of the menu with arrow keys, then with a pad: the focus is always on it, in sight, and comes home |
| `cost.mjs` | `show=hud&backdrop=none&insets=notch` | script, style and layout per frame, state by state; nothing is laid out but changed numbers |
| `contrast.mjs` | `show=menu&backdrop=downtown&insets=notch` | every text on every page against what is behind it, at least 4.5 : 1 |
| `hand.mjs` | `show=hud` | "Give a hand": a prompt's button beats the skip layer |
| `room.mjs` | `show=hud&insets=notch` | talk, a hint, a sticker and the count of high fives: no pin under any of them, and everything back in its place afterwards; the points of a chain fade under a pin |
| `screens.mjs` | (add `--size`) | every plain screen, with and without a notch |
| `wiped.mjs` | `show=none` (without `--touch`; `SHOW=map`, `photo`, `cuttings`, `cutting`, `paper`) | what is painted on canvases is there again after the browser's graphics process has died |
