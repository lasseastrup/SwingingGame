/**
 * Settings and progress survive a reload; reset and replay work; blocked storage breaks nothing:
 *
 *   node tools/shoot.mjs ui --touch --no-shot --query "screen=menu" --script tests/ui/harness/persistence.mjs
 */
import { check, drag, drawer, reload, set, state, tap, waitFor } from './lib.mjs';

const CHANGES = {
  anchorMarkers: false,
  reduceMotion: true,
  assist: 'relaxed',
  quality: 'low',
  timeOfDay: 'morning',
};

async function openSettings(h) {
  await tap(h, '[data-screen="menu"] [data-action="settings"]');
  check((await state(h)).screen === 'settings', 'settings open');
}

/** The controls on screen agree with these settings. */
async function checkControls(h, expected) {
  const shown = await h.page.evaluate(() => {
    const out = {};
    for (const el of document.querySelectorAll('[data-screen="settings"] [role="switch"]')) out[el.dataset.key] = el.getAttribute('aria-checked') === 'true';
    for (const el of document.querySelectorAll('[data-screen="settings"] [role="radio"][aria-checked="true"]')) out[el.dataset.key] = el.dataset.value;
    for (const el of document.querySelectorAll('[data-screen="settings"] [role="slider"]')) out[el.dataset.key] = Number(el.getAttribute('aria-valuenow')) / 100;
    return out;
  });
  for (const [k, v] of Object.entries(expected)) {
    const want = typeof v === 'number' ? Math.round(v * 100) / 100 : v;
    check(shown[k] === want, `the ${k} control shows ${JSON.stringify(want)} (shows ${JSON.stringify(shown[k])})`);
  }
}

export async function run(h) {
  // Change settings with touch.
  await openSettings(h);
  await set(h, '[data-key="anchorMarkers"]');
  await set(h, '[data-key="reduceMotion"]');
  await set(h, '[data-key="assist"][data-value="relaxed"]');
  await set(h, '[data-key="quality"][data-value="low"]');
  await set(h, '[data-key="timeOfDay"][data-value="morning"]');
  await drag(h, '[data-key="musicVolume"]', 0.5, 0.2);
  await drag(h, '[data-key="sfxVolume"]', 0.5, 1.0);
  let s = await state(h);
  for (const [k, v] of Object.entries(CHANGES)) check(s.settings[k] === v, `${k} set to ${v} (${s.settings[k]})`);
  check(s.settings.sfxVolume === 1, `effects dragged to full (${s.settings.sfxVolume})`);
  const expected = { ...s.settings };
  const reduced = await h.page.evaluate(() => document.querySelector('.ps-ui').classList.contains('is-reduced'));
  check(reduced, 'reduce motion applies straight away');

  // Reload: everything is still set, in the state and on the controls.
  await reload(h);
  s = await state(h);
  check(JSON.stringify(s.settings) === JSON.stringify(expected), `settings survived the reload\n${JSON.stringify(s.settings)}\n${JSON.stringify(expected)}`);
  await openSettings(h);
  const { tutorialDone: _hidden, ...withControls } = expected;
  await checkControls(h, withControls);
  await h.shot('persist-settings-after-reload');
  await tap(h, '[data-screen="settings"] [data-action="back"]');

  // Tutorial: skipping saves tutorialDone; Replay tutorial clears it; both survive reloads.
  await reload(h, { screen: 'tutorial' });
  await tap(h, '[data-action="skip-tutorial"]');
  s = await waitFor(h, (x) => !x.tutorial.active, 'the tutorial to end');
  check(s.settings.tutorialDone === true && s.tutorialDone === true, 'skipping marks the tutorial done (skipped)');
  await reload(h, { screen: 'menu' });
  check((await state(h)).settings.tutorialDone === true, 'tutorialDone survived the reload');
  await openSettings(h);
  await set(h, '[data-action="replay-tutorial"]');
  s = await state(h);
  check(s.settings.tutorialDone === false && s.calls.includes('replayTutorial'), 'Replay tutorial clears tutorialDone');
  await reload(h);
  check((await state(h)).settings.tutorialDone === false, 'the replay survived the reload');

  // Reset progress: cancel keeps it, confirm clears it, and that survives a reload.
  s = await state(h);
  check(Object.keys(s.progress.medals).length > 0, 'the demo progress has medals to reset');
  await openSettings(h);
  await set(h, '[data-action="reset-progress"]');
  check(await h.page.isVisible('.dg.is-open'), 'a confirmation appears');
  await h.shot('persist-reset-confirm');
  await tap(h, '[data-action="dialog-cancel"]');
  check(Object.keys((await state(h)).progress.medals).length > 0, 'cancel keeps progress');
  await tap(h, '[data-action="reset-progress"]');
  await tap(h, '[data-action="dialog-ok"]');
  s = await state(h);
  check(Object.keys(s.progress.medals).length === 0 && Object.keys(s.progress.bestTimes).length === 0, 'confirm clears progress');
  check(s.calls.includes('resetProgress'), 'onResetProgress called');
  check(s.settings.assist === 'relaxed', 'settings are kept on reset');
  await reload(h);
  s = await state(h);
  check(Object.keys(s.progress.medals).length === 0, 'the reset survived the reload');
  await tap(h, '[data-screen="menu"] [data-action="challenges"]');
  const counts = await h.page.textContent('.cs__sum');
  check(counts.replace(/\s/g, '') === '000', `no medals shown after reset (${counts})`);
  await h.shot('persist-challenges-after-reset');

  // Storage blocked (as in some private modes): the game still runs, from defaults, without errors.
  await h.page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    });
  });
  await reload(h, { screen: 'menu' });
  s = await state(h);
  check(s.settings.assist === 'standard', 'blocked storage falls back to default settings');
  await openSettings(h);
  await set(h, '[data-key="cameraShake"]');
  check((await state(h)).settings.cameraShake === false, 'settings still change in memory');
  const note = await h.page.textContent('[data-role="storage-note"]');
  check(/remembers nothing/.test(note), `the settings say nothing is kept (${note})`);
  await h.shot('persist-storage-blocked');
  h.log('persistence ok');
}
