/**
 * Every menu without a finger: with the keyboard, then with a gamepad (a pretend one).
 *
 *   node tools/shoot.mjs ui --no-shot --query "show=menu&backdrop=none" --script tests/ui/harness/keys.mjs
 *
 * Each page has to be reachable from the menu by pressing the way it lies, must take the focus, must keep it
 * where it can be seen whatever is pressed, and must give it back to the button it was opened with.
 */
import { check, state } from './lib.mjs';

const ARROWS = { left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown' };
const PAD = { a: 0, b: 1, lb: 4, rb: 5, up: 12, down: 13, left: 14, right: 15 };

/** What has the focus, where, and whether anybody could see it. */
const focus = (h) =>
  h.page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return null;
    const r = el.getBoundingClientRect();
    const layer = el.closest('.dg') ?? el.closest('.ps-screen');
    return {
      action: el.dataset.action ?? null,
      what: (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40),
      screen: layer?.dataset.screen ?? null,
      open: layer?.classList.contains('is-open') ?? false,
      x: r.left + r.width / 2,
      y: r.top + r.height / 2,
      seen: r.width > 0 && r.left + r.width / 2 > 0 && r.left + r.width / 2 < innerWidth && r.top + r.height / 2 > 0 && r.top + r.height / 2 < innerHeight,
    };
  });

const place = (h, selector) =>
  h.page.evaluate((sel) => {
    const r = document.querySelector(sel).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, selector);

/** Go to a button of the menu the way anybody would: towards it. */
async function seek(h, press, action) {
  const to = await place(h, `[data-screen="menu"] [data-action="${action}"]`);
  let was = null;
  let stuck = false;
  for (let i = 0; i < 16; i++) {
    const at = await focus(h);
    if (at?.action === action) return i;
    if (!at || at.screen !== 'menu') {
      await press('down');
      continue;
    }
    const dx = to.x - at.x;
    const dy = to.y - at.y;
    // The longer way first, and the other one where that leads nowhere.
    stuck = was !== null && was.action === at.action && !stuck;
    const across = Math.abs(dx) > Math.abs(dy) !== stuck;
    was = at;
    await press(across ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');
  }
  throw new Error(`could not get to ${action}: the focus is on ${JSON.stringify(await focus(h))}`);
}

async function visit(h, { press, enter, back }, action, moves, screen = action) {
  await seek(h, press, action);
  await enter();
  await h.wait(900);
  check((await state(h)).screen === screen, `${action} opens (${(await state(h)).screen})`);
  const log = [];
  for (const way of [null, ...moves]) {
    if (way) await press(way);
    await h.wait(way ? 260 : 0);
    const at = await focus(h);
    check(at && at.screen === screen, `${action}: the focus is on the page after ${way ?? 'opening'} (${JSON.stringify(at)})`);
    check(at.seen, `${action}: what has the focus can be seen after ${way ?? 'opening'} (${JSON.stringify(at)})`);
    check(way || at.action !== 'back' || action === 'credits', `${action}: the focus begins on the page, not on the way out`);
    log.push(at.what);
  }
  for (let i = 0; i < 3 && (await state(h)).screen !== 'menu'; i++) {
    await back();
    await h.wait(500);
  }
  check((await state(h)).screen === 'menu', `${action}: the way back leads to the menu`);
  const at = await focus(h);
  check(at?.action === action, `${action}: the focus is back on its button (${JSON.stringify(at)})`);
  h.log(`${action}: ${log.join(' · ')}`);
}

const ROUND = ['right', 'right', 'down', 'down', 'left', 'up', 'right', 'down'];
const PAGES = ['garage', 'map', 'album', 'challenges', 'settings', 'newplanet', 'credits'];

export async function run(h) {
  const keys = {
    press: async (way) => {
      await h.page.keyboard.press(ARROWS[way]);
      await h.wait(140);
    },
    enter: () => h.page.keyboard.press('Enter'),
    back: () => h.page.keyboard.press('Escape'),
  };
  for (const page of PAGES) await visit(h, keys, page, ROUND);

  // The same with a pad, held for longer than a slow frame.
  await h.page.evaluate(() => {
    const pad = { connected: true, index: 0, id: 'pretend', mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })) };
    window.__pad = pad;
    navigator.getGamepads = () => [pad];
    window.dispatchEvent(Object.assign(new Event('gamepadconnected'), { gamepad: pad }));
  });
  await h.wait(300);
  const hold = async (i) => {
    await h.page.evaluate((b) => Object.assign(window.__pad.buttons[b], { pressed: true, value: 1 }), i);
    await h.wait(130);
    await h.page.evaluate((b) => Object.assign(window.__pad.buttons[b], { pressed: false, value: 0 }), i);
    await h.wait(130);
  };
  const pad = { press: (way) => hold(PAD[way]), enter: () => hold(PAD.a), back: () => hold(PAD.b) };
  for (const page of ['garage', 'album', 'settings']) await visit(h, pad, page, ROUND.slice(0, 5));

  // The shoulders pull out the next drawer, and put the focus nowhere silly.
  await seek(h, pad.press, 'settings');
  await pad.enter();
  await h.wait(700);
  const drawer = () => h.page.evaluate(() => document.querySelector('[data-tab][aria-selected="true"]').dataset.tab);
  const first = await drawer();
  await hold(PAD.rb);
  check((await drawer()) !== first, 'the right shoulder pulls out the next drawer');
  await hold(PAD.lb);
  check((await drawer()) === first, 'the left one the drawer before');
  await pad.back();
  await h.wait(500);

  // Play, pause, and resume, with nothing but the pad.
  await seek(h, pad.press, 'play');
  await pad.enter();
  await h.wait(700);
  check((await state(h)).screen === 'play', 'A plays');
  check((await focus(h)) === null || !(await focus(h)).open, 'nothing has the focus while playing');
  h.log('keys ok');
}
