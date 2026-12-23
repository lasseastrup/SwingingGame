/**
 * "Give a hand": while a scene asks for a button, a tap on it has to reach the game and not the skip
 * layer, holding it must not skip the scene, and the way out still works through its own button.
 *
 *   node tools/shoot.mjs ui --size 844x390 --touch --no-shot --query "show=hud" --script tests/ui/harness/hand.mjs
 */
export async function run(h) {
  const hit = (x, y) => h.page.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest('[data-ui]') !== null, [x, y]);
  const cinema = () => h.page.evaluate(() => document.querySelector('.cn').classList.contains('is-on'));
  const show = (state, o) => h.page.evaluate(([s, v]) => window.__sandbox.show(s, v), [state, o]);
  const centre = (sel) => h.page.evaluate((q) => { const r = document.querySelector(q).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, sel);
  const check = (what, ok) => { h.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) throw new Error(what); };
  await show('cinema', { on: 1 });
  await h.wait(300);
  check('a scene that can be skipped listens everywhere', await hit(400, 200));
  await show('prompt', { prompt: 'give' });
  await h.wait(400);
  const [x, y] = await centre('.hb--hand');
  check('a tap on HAND is the game’s', !(await hit(x, y)));
  check('and so is the rest of the picture', !(await hit(400, 200)));
  const cdp = await h.page.context().newCDPSession(h.page);
  const touch = (type, px, py) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: px, y: py }] });
  await touch('touchStart', x, y);
  await h.wait(1200);
  await touch('touchEnd');
  check('holding HAND does not skip the scene', await cinema());
  await h.page.keyboard.down('KeyE');
  await h.wait(1000);
  await h.page.keyboard.up('KeyE');
  check('nor does holding a key', await cinema());
  const [sx, sy] = await centre('.cn__ring');
  await touch('touchStart', sx, sy);
  await h.wait(1200);
  await touch('touchEnd');
  check('holding the skip button does', !(await cinema()));
}
