/**
 * Can everything be read? Goes through the pages and measures every piece of text against what is really
 * behind it: the elements under its middle, from the front to the back, with their opacity, the shapes of
 * drawings and the ends of gradients, the worst of them. An outline round the letters counts as their ground.
 *
 *   node tools/shoot.mjs ui --no-shot --query "show=menu&backdrop=downtown&insets=notch" \
 *     --script tests/ui/harness/contrast.mjs
 *
 * It fails below 4.5 : 1. Text over a picture (a photograph, the canvas) cannot be judged this way and is
 * only counted; what is disabled may be fainter.
 */
import { check } from './lib.mjs';

/** [what it is called here (null: only a step on the way), the workbench's state, its options, ms to settle, then what to press]. */
const PAGES = [
  ['menu', 'menu', {}, 1500],
  ['settings', 'settings', {}, 900, '[data-tab]'],
  ['courses', 'challenges', { away: 0 }, 900],
  ['courses, today done', 'challenges', { away: 0, done: 1, run: 12, stamped: 0 }, 1500],
  ['new planet', 'newplanet', {}, 900],
  ['credits', 'credits', {}, 1200],
  ['pause', 'pause', { restart: 1 }, 1200],
  ['pause, in a mission', 'pause', { mission: 1 }, 1200],
  ['results', 'results', { medal: 'gold' }, 2600],
  ['results without', 'results', { medal: 'none' }, 2600],
  ['results of the day', 'results', { medal: 'silver', daily: 1 }, 2600],
  ['garage', 'garage', { bolts: 700 }, 1500, '.gr__tab'],
  ['album', 'album', { share: 0.5, fresh: 0 }, 1600, '.al__turn--next', 5],
  ['album, one', 'album', { share: 0.5, fresh: 0, turns: 1, open: 'backflip' }, 2600],
  ['album, in the paper', 'album', { share: 0.5, fresh: 0, page: 'cuttings' }, 1500],
  ['album, a front page', 'album', { share: 0.5, fresh: 0, page: 'cuttings', cutting: 0 }, 2600],
  ['album, by hand', 'album', { share: 0.5, fresh: 0, page: 'photos' }, 1500],
  ['album, a picture', 'album', { share: 0.5, fresh: 0, page: 'photos', photo: 0 }, 2600],
  ['album, no pictures', 'album', { share: 0.5, fresh: 0, page: 'photos', photos: 0 }, 1500],
  ['album, numbers', 'album', { share: 0.5, fresh: 0, page: 'stats' }, 1500],
  ['map', 'map', { sel: 'The Crane' }, 4200],
  ['front page', 'result', { unlocked: 2 }, 4600],
  [null, 'result', { on: 0 }, 900],
  ['photo', 'photo', { slow: 0 }, 1500, '.ph__tool'],
  ['play', 'play', { goal: 'pizza', links: 12, fives: 6, prompt: 'throw', pins: 'on' }, 1200],
  ['play, keys', 'play', { goal: 'race', links: 3, prompt: 'grab', input: 'keys' }, 1200],
  ['said', 'say', { who: 'bo' }, 900],
  ['announced', 'say', { who: 'gary' }, 900],
  ['on the radio', 'say', { who: 'nana' }, 1200],
  ['off camera', 'say', { who: 'director' }, 900],
  ['fine print', 'fine', {}, 700],
  ['title', 'title', { word: 'PIZZA?', kicker: 'Mission 2' }, 2700],
  ['toast', 'toast', {}, 900],
  ['tutorial', 'tutorial', {}, 1200],
  ['loader', 'loading', {}, 1500],
  ['no picture', 'standby', {}, 900],
  ['no picture to be had', 'standby', { why: 'off' }, 900],
  ['no picture, on a phone', 'standby', { key: '' }, 900],
  ['the picture again', 'standby', { ready: 1 }, 900],
  [null, 'standby', { on: 0 }, 100],
  [null, 'loaded', {}, 600],
  ['settings, held', 'held', {}, 900],
  ['rotate', 'rotate', {}, 900],
];

const measure = (h) =>
  h.page.evaluate(() => {
    /** `rgb(…)`, `rgba(…)` or `color(srgb …)` as [r, g, b (0–255), alpha]. */
    const colour = (c) => {
      const n = (c.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
      if (n.length < 3) return [0, 0, 0, 0];
      const k = c.startsWith('color(') ? 255 : 1;
      return [n[0] * k, n[1] * k, n[2] * k, n[3] ?? 1];
    };
    const light = ([r, g, b]) => {
      const f = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const ratio = (a, b) => {
      const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
      return (x + 0.05) / (y + 0.05);
    };
    const over = (top, under) => top.slice(0, 3).map((v, i) => v * top[3] + under[i] * (1 - top[3]));
    const fade = (el) => {
      let o = 1;
      for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
      return o;
    };
    /** What an element puts there: colours, one of them if it is a gradient, or a picture. */
    const paint = (el) => {
      const s = getComputedStyle(el);
      if (el instanceof SVGGeometryElement || el instanceof SVGTextContentElement) return s.fill === 'none' ? [] : [colour(s.fill)];
      if (el instanceof HTMLCanvasElement || el instanceof HTMLImageElement) return 'picture';
      if (s.backgroundImage.includes('url(')) return 'picture';
      const flat = colour(s.backgroundColor);
      if (s.backgroundImage === 'none') return flat[3] > 0 ? [flat] : [];
      return (s.backgroundImage.match(/(?:rgba?|color)\([^)]*\)/g) ?? []).map(colour).map((c) => (flat[3] > 0 ? [...over(c, flat), 1] : c));
    };
    const all = document.createElement('style');
    all.textContent = '*, *::before, *::after { pointer-events: auto !important; }';
    document.head.append(all);
    const root = document.querySelector('.ps-ui');
    const seen = [];
    let pictures = 0;
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const text = node.data.trim();
      const el = node.parentElement;
      if (!text || !el || el.closest('style, script, [aria-hidden="true"] svg')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const r = range.getBoundingClientRect();
      const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
      if (r.width < 2 || r.height < 2 || x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      const s = getComputedStyle(el);
      const shown = fade(el);
      if (s.visibility === 'hidden' || shown < 0.35) continue;
      const stack = document.elementsFromPoint(x, y);
      const at = stack.findIndex((e) => e === el || el.contains(e));
      // Something else lies over it, or it has been scrolled away.
      if (at < 0 || stack.slice(0, at).some((e) => !e.contains(el) && !el.contains(e) && paint(e) !== 'picture' && paint(e).some((c) => c[3] * fade(e) > 0.9))) continue;
      const drawn = el instanceof SVGTextContentElement;
      const ink = colour(drawn ? s.fill : s.color);
      const off = el.closest(':disabled, [aria-disabled="true"], .is-locked') !== null;
      const line = { text: text.slice(0, 34), size: +parseFloat(s.fontSize).toFixed(1), off };
      if (parseFloat(s.webkitTextStrokeWidth) > 1.5 && s.paintOrder.startsWith('stroke')) {
        seen.push({ ...line, ratio: +ratio(ink, colour(s.webkitTextStrokeColor)).toFixed(2), on: 'its outline' });
        continue;
      }
      // From the back to the front: every ground it may turn out to stand on.
      let grounds = [];
      let picture = false;
      for (const e of stack.slice(at).reverse()) {
        // Words in a drawing are what is measured, not what is behind them.
        if (drawn && e instanceof SVGTextContentElement) continue;
        const p = paint(e);
        if (p === 'picture') {
          // Whatever shines through from here on may be light or dark.
          grounds = [[0, 0, 0], [255, 255, 255]];
          picture = true;
          continue;
        }
        if (p.length === 0) continue;
        const o = fade(e);
        const next = [];
        for (const c of p) for (const g of grounds.length ? grounds : [[0, 0, 0], [255, 255, 255]]) next.push(over([c[0], c[1], c[2], c[3] * o], g));
        grounds = next.filter((g, i) => next.findIndex((q) => q.every((v, k) => Math.abs(v - g[k]) < 2)) === i).slice(0, 24);
        if (p.every((c) => c[3] * o > 0.97)) picture = false;
      }
      if (grounds.length === 0 || picture) {
        const worst = grounds.length ? Math.min(...grounds.map((g) => ratio(over([...ink.slice(0, 3), ink[3] * shown], g), g))) : 0;
        if (worst < 4.5) {
          pictures++;
          continue;
        }
      }
      const worst = grounds.map((g) => [ratio(over([...ink.slice(0, 3), ink[3] * shown], g), g), g]).sort((a, b) => a[0] - b[0])[0];
      seen.push({ ...line, ratio: +worst[0].toFixed(2), on: `rgb(${worst[1].map(Math.round)})`, ink: `rgb(${ink.slice(0, 3).map(Math.round)})${shown < 0.99 ? ` at ${shown.toFixed(2)}` : ''}` });
    }
    all.remove();
    return { seen, pictures };
  });

export async function run(h) {
  const only = process.env.PAGES?.split(',');
  const poor = [];
  let count = 0;
  const look = async (name) => {
    const { seen, pictures } = await measure(h);
    count += seen.length;
    const bad = seen.filter((s) => s.ratio < 4.5 && !s.off);
    const least = seen.filter((s) => !s.off).reduce((a, s) => Math.min(a, s.ratio), 21);
    h.log(`${name}: ${seen.length} texts, least ${least}${pictures ? `, ${pictures} over a picture` : ''}${bad.map((b) => `\n    ${b.ratio} "${b.text}" ${b.size}px ${b.ink ?? ''} on ${b.on}`).join('')}`);
    poor.push(...bad);
  };
  for (const [name, state, options, ms, press, times = 0] of PAGES) {
    if (only && name && !only.includes(name)) continue;
    await h.page.evaluate(([s, o]) => window.__sandbox.show(s, o), [state, options]);
    await h.wait(ms);
    if (name === null) continue;
    await look(name);
    if (!press) continue;
    const n = times || (await h.page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length > 0).length, press));
    for (let i = 0; i < n; i++) {
      await h.page.evaluate(([sel, k]) => [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length > 0)[k]?.click(), [press, times ? 0 : i]);
      await h.wait(1100);
      await look(`${name} ${i + 1}`);
    }
  }
  h.log(`${count} texts looked at`);
  check(poor.length === 0, `${poor.length} texts are below 4.5 : 1`);
}
