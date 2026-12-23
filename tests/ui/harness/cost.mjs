/**
 * What the interface costs a frame, by Chrome's own counters: script, style and layout, state by state,
 * over a flat colour (no WebGL). The fake game that feeds the HUD is part of the script's time.
 *
 *   node tools/shoot.mjs ui --touch --dpr 1 --no-shot --query "show=hud&backdrop=none&insets=notch" \
 *     --script tests/ui/harness/cost.mjs
 *
 * A frame of play may restyle what it moves. It lays out nothing but a number that has changed (points, metres),
 * and that not every frame.
 */
import { check } from './lib.mjs';

/** [name, states to open, seconds to settle, seconds to measure, layouts allowed per frame]. */
const STATES = [
  ['HUD, quiet', [['clear', {}], ['play', { goal: '0' }]], 1.5, 4, 0.35],
  ['HUD, everything', [['play', { goal: 'pizza', links: 12, fives: 6, prompt: 'throw', pins: 'on' }]], 1.5, 4, 0.35],
  ['HUD, pins at the edges', [['play', { goal: 'time', links: 26, pins: 'off' }]], 1.5, 4, 0.35],
  ['somebody talking', [['clear', {}], ['say', { who: 'nana' }]], 1.2, 4, 0.35],
  ['title card', [['hush', {}], ['title', { word: 'PIZZA?' }]], 0.1, 4, 0.35],
  ['a sticker', [['clear', {}], ['sticker', {}]], 0, 3, 0.35],
  ['menu', [['menu', {}]], 2, 4, 0.1],
  ['garage', [['garage', {}]], 2, 3, 0.1],
  ['album', [['album', { share: 0.6, fresh: 0 }]], 2, 3, 0.1],
  ['map', [['map', {}]], 3.5, 3, 0.1],
  ['photo', [['photo', {}]], 2, 3, 0.2],
];

export async function run(h) {
  const cdp = await h.page.context().newCDPSession(h.page);
  await cdp.send('Performance.enable');
  const read = async () => {
    const { metrics } = await cdp.send('Performance.getMetrics');
    const m = Object.fromEntries(metrics.map((x) => [x.name, x.value]));
    m.frames = await h.page.evaluate(() => window.__frames);
    return m;
  };
  await h.page.evaluate(() => {
    window.__frames = 0;
    window.__worst = 0;
    let last = 0;
    const step = (t) => {
      window.__frames++;
      if (last) window.__worst = Math.max(window.__worst, t - last);
      last = t;
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
  const thrash = [];
  for (const [name, states, settle, seconds, most] of STATES) {
    for (const [s, o] of states) await h.page.evaluate(([a, b]) => window.__sandbox.show(a, b), [s, o]);
    await h.wait(settle * 1000);
    await h.page.evaluate(() => (window.__worst = 0));
    const a = await read();
    await h.wait(seconds * 1000);
    const b = await read();
    const worst = await h.page.evaluate(() => window.__worst);
    const n = Math.max(1, b.frames - a.frames);
    const per = (k, by = 1000) => (((b[k] - a[k]) * by) / n).toFixed(2);
    const layouts = (b.LayoutCount - a.LayoutCount) / n;
    h.log(`${name}: ${(n / seconds).toFixed(0)} frames/s (longest ${worst.toFixed(0)} ms); per frame: script ${per('ScriptDuration')} ms, style ${per('RecalcStyleDuration')} ms, layout ${per('LayoutDuration')} ms (${layouts.toFixed(2)} of them); nodes ${b.Nodes}`);
    if (layouts > most) thrash.push(`${name} (${layouts.toFixed(2)})`);
  }
  check(thrash.length === 0, `laid out more than what has changed: ${thrash.join(', ')}`);
}
