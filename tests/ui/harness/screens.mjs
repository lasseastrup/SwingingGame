/**
 * Screenshots of every UI screen at the harness's viewport, without and with a simulated notch:
 *
 *   node tools/shoot.mjs ui --touch --no-shot --size 844x390 --script tests/ui/harness/screens.mjs
 *
 * Shots are named <screen>[-notch]-<width>x<height>.png in shots/ui/. The HUD shots freeze the fake
 * game at a moment with a line attached, a cooldown running and the ring arrow showing.
 */
const SCREENS = [
  ['menu', ''],
  ['challenges', ''],
  ['settings', ''],
  ['newplanet', ''],
  ['credits', ''],
  ['hud', 't=7.4'],
  ['hud-challenge', 'screen=hud&mode=challenge&t=4.6'],
  ['pause', ''],
  ['results', 'medal=gold'],
  ['results-none', 'screen=results&medal=none'],
  ['tutorial', ''],
  ['loader', ''],
];

export async function run(h) {
  const base = new URL(h.page.url());
  const { width, height } = h.page.viewportSize();
  const only = process.env.SCREENS ? process.env.SCREENS.split(',') : null;
  for (const insets of ['', 'notch']) {
    for (const [name, extra] of SCREENS) {
      if (only && !only.includes(name)) continue;
      const url = new URL(base);
      url.search = '';
      url.searchParams.set('scene', 'ui');
      url.searchParams.set('screen', name);
      for (const [k, v] of new URLSearchParams(extra)) url.searchParams.set(k, v);
      if (insets) url.searchParams.set('insets', insets);
      await h.page.goto(url.href, { waitUntil: 'load' });
      await h.page.waitForFunction(() => window.__sandbox?.ready === true, null, { timeout: 60000 });
      await h.wait(500);
      await h.shot(`${name}${insets ? '-' + insets : ''}-${width}x${height}`);
    }
  }
}
