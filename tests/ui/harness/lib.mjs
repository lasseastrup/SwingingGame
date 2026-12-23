/**
 * Helpers for the UI harness scripts (run through tools/shoot.mjs with --touch). Everything a
 * script does to the page goes through touch, as on a phone; the sandbox's state() hook reports
 * what the UI did and how many hand presses reached the game.
 */

export function check(cond, message) {
  if (!cond) throw new Error(`check failed: ${message}`);
}

export const state = (h) => h.sandbox('state');

/** The centre of the first visible element matching `selector` (CSS px). */
export async function centre(h, selector) {
  const box = await h.page.evaluate((sel) => {
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && el.closest('.ps-screen:not(.is-open)') === null) {
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
      }
    }
    return null;
  }, selector);
  if (!box) throw new Error(`no visible element for ${selector}`);
  return box;
}

/**
 * Bring an element inside its scroll area into view the way a thumb would: swipe the list.
 * Returns the number of swipes it took.
 */
export async function reveal(h, selector) {
  for (let i = 0; i < 6; i++) {
    const m = await h.page.evaluate((sel) => {
      const el = [...document.querySelectorAll(sel)].find((e) => e.closest('.ps-screen:not(.is-open)') === null);
      const scroller = el?.closest('.ps-scroll');
      if (!el || !scroller) return null;
      const r = el.getBoundingClientRect();
      const v = scroller.getBoundingClientRect();
      // Fully inside the list's box (past its faded edges) is in view; otherwise aim for a margin.
      const fade = 18;
      if (r.top >= v.top + 8 && r.bottom <= v.bottom - fade) return { delta: 0 };
      const margin = 30;
      let delta = r.top < v.top + 8 ? r.top - v.top - margin : r.bottom - v.bottom + margin;
      // A list already at its end cannot scroll further.
      const max = scroller.scrollHeight - scroller.clientHeight;
      if ((delta < 0 && scroller.scrollTop <= 0) || (delta > 0 && scroller.scrollTop >= max - 1)) delta = 0;
      return { delta, x: v.left + v.width / 2, y: v.top + v.height / 2, room: v.height * 0.35 };
    }, selector);
    if (!m || Math.abs(m.delta) < 1) return i;
    // Swipe opposite to the content's movement: up to see what is below. Never shorter than 60 px,
    // or the browser could take the swipe for a tap on whatever is under the finger.
    const want = Math.sign(m.delta) * Math.max(60, Math.abs(m.delta));
    const dist = Math.max(-m.room, Math.min(m.room, want));
    const id = 61;
    await h.touch.down(id, m.x, m.y + dist / 2);
    for (let k = 1; k <= 8; k++) {
      await h.wait(16);
      await h.touch.move(id, m.x, m.y + dist / 2 - (dist * k) / 8);
    }
    await h.wait(60);
    await h.touch.up(id);
    await h.wait(350);
  }
  throw new Error(`could not swipe ${selector} into view`);
}

/** Tap an element with a finger (swiping it into view first if it is in a list), then let the UI settle. */
export async function tap(h, selector, settle = 350) {
  await reveal(h, selector);
  const c = await centre(h, selector);
  await h.touch.tap(c.x, c.y, 70);
  await h.wait(settle);
  return c;
}

/** Settings are in four drawers: pull out the one a control is in, then tap the control. */
export async function set(h, selector, settle) {
  await drawer(h, selector);
  return tap(h, selector, settle);
}

/** Pull out the settings drawer an element is in, if it is not out already. */
export async function drawer(h, selector) {
  const id = await h.page.evaluate((sel) => document.querySelector(`[data-screen="settings"] ${sel}`)?.closest('[data-panel]')?.dataset.panel ?? null, selector);
  if (!id) throw new Error(`${selector} is in none of the drawers`);
  const out = await h.page.evaluate((tab) => document.querySelector(`[data-tab="${tab}"]`).getAttribute('aria-selected') === 'true', id);
  if (!out) await tap(h, `[data-tab="${id}"]`);
}

/** Tap a point (CSS px). */
export async function tapAt(h, x, y, settle = 250) {
  await h.touch.tap(x, y, 70);
  await h.wait(settle);
}

/** Drag a finger across a settings slider from one fraction of its width to another. */
export async function drag(h, selector, from, to, steps = 6) {
  await drawer(h, selector);
  const box = await h.page.evaluate((sel) => {
    const r = document.querySelector(sel).getBoundingClientRect();
    return { x: r.left, y: r.top + r.height / 2, w: r.width };
  }, selector);
  const id = 41;
  await h.touch.down(id, box.x + box.w * from, box.y);
  for (let i = 1; i <= steps; i++) {
    await h.wait(40);
    await h.touch.move(id, box.x + box.w * (from + ((to - from) * i) / steps), box.y);
  }
  await h.wait(40);
  await h.touch.up(id);
  await h.wait(300);
}

/** Poll state() until `pred(state)` holds. */
export async function waitFor(h, pred, label, timeout = 8000) {
  const t0 = Date.now();
  let s;
  while (Date.now() - t0 < timeout) {
    s = await state(h);
    if (pred(s)) return s;
    await h.wait(80);
  }
  const { screen, tutorial, calls, presses, gameEvents, mode } = s ?? {};
  throw new Error(`timed out waiting for ${label}; last state: ${JSON.stringify({ screen, tutorial, mode, presses, calls, gameEvents })}`);
}

/** Reload the page and wait for the sandbox again (same origin, so storage survives). */
export async function reload(h, query) {
  if (query) {
    const url = new URL(h.page.url());
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    await h.page.goto(url.href, { waitUntil: 'load' });
  } else {
    await h.page.reload({ waitUntil: 'load' });
  }
  await h.page.waitForFunction(() => window.__sandbox?.ready === true, null, { timeout: 60000 });
  await h.wait(300);
}
