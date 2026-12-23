/**
 * Does the picture ever go black (or white) for a frame? The game runs by itself, as it does for a player, and
 * every frame it puts on the screen is looked at (`tools/device/shown.js`):
 *
 *   PART=menu FOR=40 node tools/shoot.mjs game --init tools/device/shown.js --size 480x270 --dpr 1 --no-shot \
 *     --query quality=low --script tools/scripts/flash.mjs --out shots/flash
 *
 * PART: `menu` (from the first picture on), `garage` (in and out of it), `play` (free roam, with a hand that
 * comes and goes), `mission` (MISSION, after DONE, by the story's robot), `sizes` (a window that is dragged
 * about, and other tiers), `auto` (with `--query quality=auto`: Auto told of frames that take LONG ms, 31 if not
 * given, so that it goes down its whole ladder; it does not judge by frames as slow as the harness's). FOR is
 * how long, in seconds of the machine's own time.
 *
 * Prints how many frames were seen, each one that is darker or lighter than those round it (small pictures of it
 * and its neighbours go into STRIPS, a folder that is there already: `shots` if not given), and whatever touched
 * the canvas when nobody should.
 */
import { writeFileSync } from 'node:fs';

export async function run(h) {
  const n = (k, d) => Number(process.env[k] ?? d);
  const part = process.env.PART ?? 'menu', seconds = n('FOR', 40);
  const note = (text) => h.page.evaluate((t) => void (window.__shown.note = t), text);
  const until = Date.now() + seconds * 1000;
  const left = () => until - Date.now();
  await note('loading');
  await h.page.waitForFunction(() => window.__sandbox.playable === true, null, { timeout: 240000 });
  await note('menu');
  const live = async () => {
    // (What a player has: the game's own loop, with whatever time a frame takes.)
    await h.sandbox('settings', { tutorialDone: true, timeOfDay: process.env.TOD || 'golden' });
    await h.page.evaluate(() => { const s = window.__sandbox.app.story; if (s) s.host.progress.opened = true; });
  };
  if (part === 'menu') await h.wait(Math.max(5000, left()));
  else if (part === 'garage') {
    await live();
    while (left() > 0) {
      await note('to the garage');
      await h.page.evaluate(() => window.__sandbox.app.ui.show('garage'));
      await h.wait(4500);
      await note('from the garage');
      await h.page.evaluate(() => window.__sandbox.app.ui.show('title'));
      await h.wait(3500);
    }
  } else if (part === 'auto') {
    await note('Auto');
    await h.page.evaluate((long) => {
      const { quality } = window.__sandbox.app, own = quality.frame;
      quality.frame = () => {
        for (let i = 0; i < 12; i++) {
          const step = own.call(quality, long);
          if (step) return step;
        }
        return null;
      };
    }, n('LONG', 31) / 1000);
    await h.wait(Math.max(0, left()));
  } else if (part === 'sizes') {
    await live();
    const { width, height } = h.page.viewportSize();
    for (let i = 0; left() > 0; i++) {
      await note('the window dragged');
      for (let k = 0; k < 6; k++) {
        await h.page.setViewportSize({ width: width - 13 * k * (i % 2 ? 1 : -1), height: height + 7 * k });
        await h.wait(230);
      }
      await h.page.setViewportSize({ width, height });
      await note('a new tier');
      await h.sandbox('settings', { quality: ['medium', 'low', 'high', 'low'][i % 4] });
      await h.wait(1500);
    }
  } else {
    await live();
    await note(part);
    if (part === 'mission') {
      await h.sandbox('mission', process.env.MISSION || 'arms', (process.env.DONE || '').split(',').filter(Boolean));
      await h.sandbox('robot', true, { skip: n('SKIP', 0) === 1, pace: n('PACE', 1.5) });
    } else await h.sandbox('play');
    for (let i = 0; left() > 0; i++) {
      if (part === 'play') {
        const hand = i % 2 ? 'left' : 'right';
        await h.sandbox('press', hand);
        await h.wait(900);
        await h.sandbox('release', hand);
        await h.wait(350);
      } else await h.wait(1000);
    }
  }
  const seen = await h.page.evaluate(() => {
    const { frames, faults } = window.__shown, odd = window.__shown.odd();
    // The odd ones as small pictures, each with the frame before and the one after.
    const strips = odd.slice(0, 12).map((o) => {
      const c = document.createElement('canvas');
      const row = Array.from({ length: o.frames + 2 }, (_, k) => frames[o.frame - 1 + k]);
      c.width = 200 * row.length;
      c.height = 112;
      const g = c.getContext('2d');
      row.forEach((f, k) => {
        const px = new ImageData(48, 27);
        f.light.forEach((v, j) => px.data.set([v, v, v, 255], j * 4));
        const one = new OffscreenCanvas(48, 27);
        one.getContext('2d').putImageData(px, 0, 0);
        g.drawImage(one, 200 * k + 2, 0, 196, 112);
      });
      return c.toDataURL('image/png');
    });
    const by = {};
    for (const f of frames) by[f.note] = (by[f.note] ?? 0) + 1;
    return { frames: frames.length, by, sizes: [...new Set(frames.map((f) => f.size))], odd, strips, faults, ...(({ state, tier }) => ({ state, tier }))(window.__sandbox.stats()) };
  });
  h.log(`${part}: ${seen.frames} frames looked at (${Object.entries(seen.by).map(([k, v]) => `${k} ${v}`).join(', ')}); in the end ${seen.state}, ${seen.tier}; the canvas had ${seen.sizes.length} sizes`);
  for (const o of seen.odd) h.log(`   ${o.what} for ${o.frames} frame(s) in ${Math.round(o.share * 100)}% of the picture, ${(o.at / 1000).toFixed(1)} s, ${o.note}, ${o.size}: light ${o.light.join(' > ')}`);
  for (const f of seen.faults) h.log(`   ${f.what}, ${f.times} times (first at ${(f.first / 1000).toFixed(1)} s, ${f.during || 'before the game'}): ${f.at}`);
  if (!seen.odd.length && !seen.faults.length) h.log('   nothing odd');
  seen.strips.forEach((url, i) => writeFileSync(`${process.env.STRIPS ?? 'shots'}/flash-${part}-${i}.png`, Buffer.from(url.split(',')[1], 'base64')));
}
