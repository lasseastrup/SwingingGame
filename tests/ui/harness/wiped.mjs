/**
 * What the interface paints on canvases of its own is there again after the browser's graphics process has died and
 * taken all of it along (src/render/canvases.ts):
 *
 *   SHOW=map node tools/shoot.mjs ui --dpr 1 --no-shot --query "show=none" --script tests/ui/harness/wiped.mjs --out shots/wiped
 *
 * SHOW is `map`, `photo` (its frame and the samples in the tray), `cuttings` (a page of old front pages), `cutting`
 * (one of them held up) or `paper`: a front page fresh from the press, whose photograph went as well and has only its
 * photographer to show. One to a run, since a page whose graphics process dies too often is given none any more; with and
 * without the harness's `--card`.
 */
import { readFileSync } from 'node:fs';
import { check } from './lib.mjs';

/** [the workbench's state, its options, ms until it lies still, how much of the picture may be another one]. */
const SHOWS = {
  map: ['map', {}, 9000, 0.02],
  photo: ['photo', { frame: 'postcard', tool: 'frame' }, 11000, 0.01],
  cuttings: ['album', { share: 0.5, fresh: 0, page: 'cuttings' }, 6000, 0.01],
  cutting: ['album', { share: 0.5, fresh: 0, page: 'cuttings', cutting: 0 }, 6000, 0.01],
  paper: ['result', {}, 5000, 0.35],
};

export async function run(h) {
  const show = process.env.SHOW ?? 'map';
  const [state, options, ms, may] = SHOWS[show];
  // (The planet behind it all is a stand-in, and nobody has taught that one to come back.)
  await h.page.addStyleTag({ content: 'body > canvas, #app > canvas { visibility: hidden !important; }' });
  await h.page.evaluate(([s, o]) => {
    window.__back = 0;
    document.addEventListener('contextrestored', () => window.__back++, true);
    return window.__sandbox.show(s, o);
  }, [state, options]);
  await h.wait(ms);
  const before = await look(h, `${show}-before`);
  await h.killGraphics();
  await h.wait(5000);
  const back = await h.page.evaluate(() => window.__back);
  const after = await look(h, `${show}-after`);
  const { differ, dead } = await h.page.evaluate(compare, [before, after]);
  h.log(`${show}: ${back} canvases were wiped and are there again; ${(100 * differ).toFixed(2)} % of the picture is another one`);
  check(back > 0, 'something was wiped at all');
  check(differ <= may, `${(100 * differ).toFixed(1)} % of the picture is another one`);
  check(dead.length === 0, `nothing is painted on ${dead.join(', ')}`);
}

const look = async (h, name) => readFileSync(await h.shot(name)).toString('base64');

/** In the page: how much of two screenshots differs, and which canvases that can be seen have nothing on them. */
async function compare(pictures) {
  const [a, b] = await Promise.all(
    pictures.map(async (png) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob());
      const c = Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height }).getContext('2d', { willReadFrequently: true });
      c.drawImage(bitmap, 0, 0);
      return c.getImageData(0, 0, bitmap.width, bitmap.height).data;
    }),
  );
  let n = 0;
  for (let i = 0; i < a.length; i += 4) if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 8) n++;
  const dead = [];
  for (const c of document.querySelectorAll('.ps-ui canvas')) {
    if (!c.width || !c.checkVisibility({ visibilityProperty: true })) continue;
    const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    if (!data.some((v, i) => i % 4 === 3 && v > 0) || data.every((v, i) => v === data[i % 4])) dead.push(c.className || c.parentElement.className);
  }
  return { differ: n / (a.length / 4), dead };
}
