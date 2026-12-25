/**
 * Room for everybody: while somebody speaks, a hint stands, a sticker hangs or high fives are being counted,
 * no pin lies under any of it and none of it lies on a button; and when it is over everything is back where it was,
 * even when a scene is broken off in the middle. The points of a chain make way for a pin, for as long as it is there.
 *
 *   node tools/shoot.mjs ui --size 844x390 --touch --no-shot --query "show=hud&insets=notch" --script tests/ui/harness/room.mjs
 */
export async function run(h) {
  const show = (state, o = {}) => h.page.evaluate(([s, v]) => window.__sandbox.show(s, v), [state, o]);
  /** What is on the screen now: name → boxes, each a little smaller than it is, since outlines may touch. */
  const look = () =>
    h.page.evaluate(() => {
      const boxes = (sel, inset = 3) =>
        [...document.querySelectorAll(sel)]
          .filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true, checkOpacity: true, checkVisibilityCSS: true }))
          .map((e) => e.getBoundingClientRect())
          .filter((r) => r.width > 8 && r.height > 8)
          .map((r) => [r.left + inset, r.top + inset, r.right - inset, r.bottom - inset].map(Math.round));
      return {
        pin: boxes('.hw.is-on:not(.is-under) .hw__face'),
        // Where they stand: over its own place a pin bobs up and down.
        place: [...document.querySelectorAll('.hw.is-on')].map((e) => new DOMMatrix(getComputedStyle(e).transform)).map((m) => [Math.round(m.e), Math.round(m.f)]),
        hint: boxes('.hq.is-on .hq__bubble'),
        strip: boxes('.dl.is-on .dl__box'),
        card: boxes('.ms__card'),
        sticker: boxes('.ms__pic', 8),
        count: boxes('.hf.is-on .hf__hand', 12),
        button: boxes('.hb__base', 6),
        plate: boxes('.hud__cluster'),
        talk: document.querySelector('.hud').classList.contains('is-talk'),
      };
    });
  const over = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
  const apart = (what, s, pairs) => {
    for (const [a, b] of pairs) {
      for (const x of s[a]) for (const y of s[b]) if (over(x, y)) throw new Error(`${what}: ${a} ${x} lies over ${b} ${y}`);
    }
  };
  const PAIRS = [['pin', 'hint'], ['pin', 'strip'], ['pin', 'card'], ['pin', 'sticker'], ['pin', 'count'], ['pin', 'button'], ['pin', 'plate'], ['hint', 'strip'], ['card', 'button'], ['card', 'plate'], ['sticker', 'button']];
  const there = (what, s, name) => {
    if (s[name].length === 0) throw new Error(`${what}: there is no ${name}`);
  };
  const same = (what, a, b) => {
    // One of the workbench's pins wanders: the others stand still.
    const lost = a.place.filter((p) => !b.place.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 3));
    if (lost.length > 1) throw new Error(`${what}: pins that stood at ${lost.join(' and ')} are not back; there are some at ${b.place.join(' and ')}`);
    if (a.hint.length && Math.abs(a.hint[0][1] - b.hint[0][1]) > 2) throw new Error(`${what}: the hint is at ${b.hint[0]} and was at ${a.hint[0]}`);
    if (b.talk) throw new Error(`${what}: somebody is still thought to be speaking`);
  };

  for (const input of ['touch', 'keys']) {
    for (const pins of ['off', 'crowd']) {
      const name = `${input}, ${pins}`;
      await show('play', { goal: 'pizza', input, pins, prompt: 'both' });
      await h.wait(1500);
      const quiet = await look();
      there(name, quiet, 'pin');
      there(name, quiet, 'hint');
      apart(`${name}, quiet`, quiet, PAIRS);

      await show('say', { who: 'nana', channel: 'radio' });
      await h.wait(1200);
      const talk = await look();
      there(`${name}, talk`, talk, 'strip');
      apart(`${name}, talk`, talk, PAIRS);
      await show('hush');
      await h.wait(1300);
      same(`${name}, after the call`, quiet, await look());

      // News waits for as long as the game is asking for something: now it is not.
      await show('prompt', { prompt: '0' });
      await h.wait(900);
      const calm = await look();
      // The widest card there is, and for as long as it hangs there.
      await show('sticker', { id: 'driveBy' });
      await h.wait(900);
      for (let i = 0; i < 4; i++) {
        const s = await look();
        there(`${name}, sticker`, s, 'card');
        apart(`${name}, sticker`, s, PAIRS);
        await h.wait(300);
      }
      await h.wait(2300);
      same(`${name}, after the sticker`, calm, await look());

      await show('fives', { n: 7 });
      await h.wait(1000);
      const five = await look();
      there(`${name}, high fives`, five, 'count');
      apart(`${name}, high fives`, five, PAIRS);
      await show('fives', { n: 0 });
      await h.wait(1200);
      same(`${name}, after the high fives`, calm, await look());
      h.log(`ok   ${name}`);
    }
  }

  // What is on a roof stands where the points of a chain do: they fade, and come back when it has gone.
  await show('prompt', { prompt: '0' });
  for (const [pins, there] of [['on', false], ['up', true], ['off', false], ['up', true], ['on', false]]) {
    await show('play', { goal: 'pizza', input: 'touch', pins, links: 14 });
    await h.wait(700);
    const o = await h.page.evaluate(() => Number(getComputedStyle(document.querySelector('.hc')).opacity));
    if (there ? o > 0.3 : o < 0.99) throw new Error(`the points of a chain are at ${o}, pins ${pins}`);
  }
  await show('play', { goal: 'pizza', pins: 'on', links: 0 });
  h.log('ok   a pin on the points of a chain');

  // A scene that is broken off in the middle of everything leaves nothing behind.
  for (const [state, o] of [['cinema', { on: 1 }], ['fine', {}], ['prompt', { prompt: 'give' }], ['say', { who: 'gary', channel: 'off' }], ['title', { word: 'PIZZA?' }], ['result', { photo: 'none' }]]) {
    await show(state, o);
    await h.wait(350);
  }
  await show('clear');
  await h.wait(900);
  const left = await h.page.evaluate(() => [...document.querySelectorAll('.ps-ui, .hud')].flatMap((e) => [...e.classList]).filter((c) => /^(is-(title|cinema|paper|asked|fine|talk|banner)|has-prompt)$/.test(c)));
  if (left.length > 0) throw new Error(`after a scene was broken off the interface is still marked ${left.join(', ')}`);
  h.log('ok   a scene broken off');
}
