/**
 * The signs' atlas (src/world/signs/) as a picture, drawn by the page as the game draws it:
 *
 *   SIZE=2048 node tools/shoot.mjs placeholder --no-shot --script tools/scripts/signs.mjs --out shots/signs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export async function run(h) {
  const size = Number(process.env.SIZE || 2048);
  const out = process.env.OUT || 'shots/signs';
  const r = await h.page.evaluate(async (n) => {
    const { paintAtlas } = await import('/src/world/signs/paint.ts');
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = n;
    const c = canvas.getContext('2d', { willReadFrequently: true });
    let worst = 0, total = 0, steps = 0;
    for (const work = paintAtlas(c, n); ; steps++) {
      const t = performance.now();
      const done = work.next().done;
      const ms = performance.now() - t;
      worst = Math.max(worst, ms);
      total += ms;
      if (done) break;
    }
    return { url: canvas.toDataURL('image/png'), worst, total, steps };
  }, size);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, `atlas-${size}.png`), Buffer.from(r.url.split(',')[1], 'base64'));
  h.log(`atlas ${size}: ${r.steps} steps, ${r.total.toFixed(0)} ms, longest ${r.worst.toFixed(1)} ms`);
}
