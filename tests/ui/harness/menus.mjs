/**
 * Every menu with touch only, and the HUD's buttons never pressing a hand:
 *
 *   node tools/shoot.mjs ui --touch --no-shot --query "screen=menu&controls=hands&backdrop=none" --script tests/ui/harness/menus.mjs
 *
 * Main menu → Challenges (a locked card stays put) → Settings (switch, segments, slider) → New
 * Planet (roll, generate) → Credits → Play → HUD pause → pause Settings and back → Resume → Not now, in
 * a mission → presses on the play area and on a hand indicator reach the hands → pause → Quit.
 */
import { check, drag, set, state, tap, tapAt, waitFor } from './lib.mjs';

export async function run(h) {
  let s = await state(h);
  check(s.screen === 'menu', 'starts on the menu');
  check(s.gestures === 0, 'no gesture yet');

  // Challenges: open, a locked card does nothing, back.
  await tap(h, '[data-screen="menu"] [data-action="challenges"]');
  s = await state(h);
  check(s.screen === 'challenges', `challenges open (${s.screen})`);
  check(s.gestures === 1, 'the first tap is reported as the first gesture');
  await h.shot('flow-challenges');
  await tap(h, '[data-screen="challenges"] [data-action="locked"]');
  check((await state(h)).screen === 'challenges', 'a locked challenge does not start');
  await tap(h, '[data-screen="challenges"] [data-action="back"]');
  check((await state(h)).screen === 'menu', 'back to the menu');

  // Settings: a switch, two segmented choices and a slider drag.
  await tap(h, '[data-screen="menu"] [data-action="settings"]');
  check((await state(h)).screen === 'settings', 'settings open');
  await set(h, '[data-key="cameraShake"]');
  await set(h, '[data-key="assist"][data-value="pro"]');
  await set(h, '[data-key="timeOfDay"][data-value="night"]');
  await drag(h, '[data-key="musicVolume"]', 0.5, 0.25);
  s = await state(h);
  check(s.settings.cameraShake === false, 'camera shake switched off');
  check(s.settings.assist === 'pro', 'assist set to pro');
  check(s.settings.timeOfDay === 'night', 'time of day set to night');
  check(s.settings.musicVolume > 0.1 && s.settings.musicVolume < 0.4, `music dragged down (${s.settings.musicVolume})`);
  check(s.settingsChanges.includes('musicVolume') && s.settingsChanges.includes('assist'), 'onSettingsChange reported the changes');
  await h.shot('flow-settings');
  await tap(h, '[data-screen="settings"] [data-action="back"]');
  check((await state(h)).screen === 'menu', 'settings back to the menu');

  // New Planet: roll, then generate the rolled seed.
  await tap(h, '[data-screen="menu"] [data-action="newplanet"]');
  check((await state(h)).screen === 'newplanet', 'new planet open');
  await tap(h, '[data-action="roll"]');
  const seed = Number(await h.page.inputValue('.ps-input'));
  check(Number.isInteger(seed) && seed >= 0, `a rolled seed is in the field (${seed})`);
  await h.shot('flow-newplanet');
  await tap(h, '[data-action="generate"]');
  s = await state(h);
  check(s.screen === 'menu', 'generating returns to the menu');
  check(s.seeds.at(-1) === seed, `onNewPlanet got the rolled seed (${s.seeds.at(-1)} vs ${seed})`);
  const label = await h.page.textContent('.mn__link b');
  check(label === String(seed), `the menu shows the new planet (${label})`);

  // Credits.
  await tap(h, '[data-screen="menu"] [data-action="credits"]');
  check((await state(h)).screen === 'credits', 'credits open');
  await tap(h, '[data-screen="credits"] [data-action="back"]');

  // Play, then every HUD and pause button: none of them may press a hand.
  await tap(h, '[data-screen="menu"] [data-action="play"]', 600);
  s = await state(h);
  check(s.screen === 'play' && s.hudVisible, 'playing with the HUD up');
  check(s.calls.includes('play'), 'onPlay called');
  await tap(h, '.hud__pause');
  s = await state(h);
  check(s.screen === 'pause' && s.paused, 'the HUD pause button pauses');
  await tap(h, '[data-screen="pause"] [data-action="settings"]');
  check((await state(h)).screen === 'settings', 'settings from pause');
  await tap(h, '[data-screen="settings"] [data-action="back"]');
  check((await state(h)).screen === 'pause', 'settings back to pause');
  await tap(h, '[data-action="resume"]', 500);
  s = await state(h);
  check(s.screen === 'play' && !s.paused, 'resumed');
  check(s.presses.left === 0 && s.presses.right === 0, `no UI tap reached a hand (${JSON.stringify(s.presses)})`);

  // In the middle of a mission there is a way out of it, where the album is otherwise.
  const seen = (action) => h.page.isVisible(`[data-screen="pause"] [data-action="${action}"]`);
  await h.sandbox('info', { mission: true });
  await tap(h, '.hud__pause');
  check((await seen('notnow')) && !(await seen('album')) && !(await seen('restart')), 'a mission can be left for later');
  await tap(h, '[data-action="notnow"]', 500);
  s = await state(h);
  check(s.screen === 'play' && !s.paused && s.calls.includes('notNow'), 'Not now goes on in the city');
  await h.sandbox('info', { mission: false });
  await tap(h, '.hud__pause');
  check((await seen('album')) && !(await seen('notnow')), 'and without one there is nothing to leave');
  await tap(h, '[data-action="resume"]', 500);

  // The play area and the hand indicators (which sit under the thumbs) do press the hands.
  const vw = h.page.viewportSize().width;
  const vh = h.page.viewportSize().height;
  await tapAt(h, vw * 0.3, vh * 0.55);
  await tapAt(h, vw * 0.7, vh * 0.55);
  const right = await tap(h, '.hb--right');
  await tap(h, '.hb--left');
  s = await state(h);
  check(s.presses.left === 2 && s.presses.right === 2, `play-area taps reach the hands (${JSON.stringify(s.presses)})`);
  check(right.x > vw / 2, 'the right indicator is on the right');

  // Pause again and quit.
  await tap(h, '.hud__pause');
  await tap(h, '[data-action="quit"]');
  s = await waitFor(h, (x) => x.screen === 'menu', 'quit to the menu');
  check(s.calls.includes('quit'), 'onQuit called');
  check(s.presses.left === 2 && s.presses.right === 2, 'pause and quit pressed no hand');
  check(s.gestures === 1, 'onFirstGesture fired once');
  check(s.uiEvents > 10, `UI sound events were emitted (${s.uiEvents})`);
  h.log(`menus ok: ${s.calls.join(', ')}`);
}
