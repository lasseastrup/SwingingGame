#!/usr/bin/env node
/**
 * The film camera: takes of the real game, frame by frame, as slowly as they need to be drawn. The
 * page's clock is taken away from it (`tools/film/clock.js`), so a frame of high quality in software
 * WebGL may take ten seconds and the film still runs at 60 a second. What the game asks of the sound
 * is written down with the film's time (`src/app/soundLog.ts`) for `tools/audio/bounce.mjs`.
 *
 *   node tools/film.mjs <take.mjs> [options]
 *
 *   --size 1920x1080   the picture (CSS pixels; the interface is laid out for `--css` and scaled)
 *   --css 1120x630     the interface's idea of the screen: smaller makes its letters larger
 *   --fps 30           frames a second
 *   --quality high     the game's quality tier (4K takes `ultra`: any other draws fewer pixels than that)
 *   --out film/<take>  where the shots go: <shot>.mkv and <shot>.json (the sound's notes)
 *   --only a,b         just these shots (the take is played through all the same)
 *   --stills n         no film: every n-th frame as <shot>-<frame>.jpg, for looking at the staging
 *   --query "a=b"      more URL parameters
 *
 * A take exports `async function run(film)`. It gets:
 *   film.page, film.sandbox(fn, ...args)  as in tools/shoot.mjs
 *   film.eval(fn, arg)                    `page.evaluate`
 *   film.roll()                           the clock stops; from here on nothing happens by itself
 *   film.skip(seconds)                    let time pass without drawing
 *   film.shot(name, seconds, each?)       film; `each(frame, seconds)` runs in Node before every frame
 *                                         and may say `false`: something covers the world, do not draw it
 *   film.log(...)
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const args = {};
const positional = [];
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (!a.startsWith('--')) positional.push(a);
  else if (process.argv[i + 1] === undefined || process.argv[i + 1].startsWith('--')) args[a.slice(2)] = true;
  else args[a.slice(2)] = process.argv[++i];
}
if (!positional[0]) {
  console.error('usage: node tools/film.mjs <take.mjs> [--size 1920x1080] [--fps 30] [--quality high] [--out dir] [--only a,b] [--stills n]');
  process.exit(2);
}
const take = resolve(positional[0]);
const [width, height] = String(args.size ?? '1920x1080').split('x').map(Number);
const [cssWidth, cssHeight] = String(args.css ?? `${Math.round((630 * width) / height)}x630`).split('x').map(Number);
const fps = Number(args.fps ?? 30);
const out = resolve(args.out ?? join('film', basename(take).replace(/\.m?js$/, '')));
const only = args.only ? String(args.only).split(',') : null;
const stills = args.stills ? Number(args.stills) : 0;
mkdirSync(out, { recursive: true });

const { createServer } = await import('vite');
const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? '/opt/pw-browsers/chromium',
  headless: true,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--force-color-profile=srgb'],
});

let failed = false;
const started = Date.now();
const say = (...a) => console.log(`[${((Date.now() - started) / 1000).toFixed(0)}s]`, ...a);
try {
  const context = await browser.newContext({ viewport: { width: cssWidth, height: cssHeight }, deviceScaleFactor: width / cssWidth });
  await context.addInitScript(readFileSync(join(here, 'film/clock.js'), 'utf8'));
  const page = await context.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error' && !/ERR_|Failed to load resource/.test(m.text())) {
      failed = true;
      say('console:', m.text());
    }
  });
  page.on('pageerror', (e) => {
    failed = true;
    say('page:', e.message);
  });
  const query = new URLSearchParams(String(args.query ?? ''));
  query.set('scene', 'game');
  query.set('record', '1');
  if (!query.has('quality')) query.set('quality', String(args.quality ?? 'high'));
  await page.goto(`${server.resolvedUrls.local[0].replace(/\/$/, '')}/?${query}`, { waitUntil: 'load', timeout: 180_000 });
  await page.waitForFunction(() => window.__sandbox?.ready === true && window.__sandbox.playable === true, null, { timeout: 180_000 });
  say('the city stands');
  const cdp = await context.newCDPSession(page);

  const sandbox = (fn, ...a) => page.evaluate(([f, a2]) => window.__sandbox[f](...a2), [fn, a]);
  const step = (draw) =>
    page.evaluate(
      async ([ms, d]) => {
        window.__sandbox.drawing(d);
        await window.__film.step(ms);
      },
      [1000 / fps, draw],
    );
  const film = {
    page,
    fps,
    sandbox,
    eval: (fn, arg) => page.evaluate(fn, arg),
    log: say,
    roll: async () => {
      await page.evaluate(() => window.__film.start());
      await step(true);
    },
    skip: async (seconds) => {
      // Many frames in one go: what costs time is asking, not playing.
      let left = Math.round(seconds * fps);
      while (left > 0) {
        const n = Math.min(left, 60);
        await page.evaluate(
          async ([ms, count]) => {
            window.__sandbox.drawing(false);
            for (let i = 0; i < count; i++) await window.__film.step(ms);
          },
          [1000 / fps, n],
        );
        left -= n;
      }
      // Seen once, so that the next frame knows where the camera has been: the blur of its movement depends on it.
      await step(true);
    },
    shot: async (name, seconds, each) => {
      const frames = Math.round(seconds * fps);
      const wanted = !only || only.includes(name);
      await page.evaluate(() => window.__sound?.begin());
      const t0 = Date.now();
      const encoder = wanted && !stills ? encode(join(out, `${name}.mkv`)) : null;
      for (let f = 0; f < frames; f++) {
        const draw = (await each?.(f, f / fps)) !== false;
        const look = wanted && (!stills || f % stills === 0 || f === frames - 1);
        await step(look && draw);
        if (!look) continue;
        // Without a clip Chrome hands the picture over in CSS pixels, scaled down: 1120 of the 1920 that were drawn.
        const clip = { x: 0, y: 0, width: cssWidth, height: cssHeight, scale: width / cssWidth };
        const { data } = await cdp.send('Page.captureScreenshot', stills ? { format: 'jpeg', quality: 86, clip } : { format: 'png', optimizeForSpeed: true, clip });
        const picture = Buffer.from(data, 'base64');
        if (encoder) await encoder.write(picture);
        else writeFileSync(join(out, `${name}-${String(f).padStart(4, '0')}.jpg`), picture);
      }
      await encoder?.end();
      if (wanted) {
        const calls = await page.evaluate(() => window.__sound?.calls ?? []);
        writeFileSync(join(out, `${name}.json`), JSON.stringify({ rate: 48_000, seconds, fps, calls }));
        say(name, `${seconds.toFixed(2)} s, ${frames} frames, ${((Date.now() - t0) / 1000).toFixed(0)} s to make`);
      }
    },
  };
  const { run } = await import(pathToFileURL(take).href);
  await run(film);
} catch (e) {
  failed = true;
  say(e instanceof Error ? e.stack : String(e));
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);

/** Pictures in, a nearly lossless film out: the cut is made from these. */
function encode(path) {
  const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '8', '-pix_fmt', 'yuv444p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-vf', 'scale=out_color_matrix=bt709:out_range=tv', path], { stdio: ['pipe', 'inherit', 'inherit'] });
  const closed = new Promise((done, fail) => ff.on('close', (code) => (code === 0 ? done() : fail(new Error(`ffmpeg: ${code}`)))));
  return {
    write: (b) => (ff.stdin.write(b) ? Promise.resolve() : new Promise((r) => ff.stdin.once('drain', r))),
    end: () => {
      ff.stdin.end();
      return closed;
    },
  };
}
