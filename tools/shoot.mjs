#!/usr/bin/env node
/**
 * The browser harness (PLAN §3, §6): opens a sandbox scene in headless Chromium with software
 * WebGL, at a phone's landscape size, waits until the scene says it is ready, runs an optional
 * script against it, takes screenshots and reports what it measured and every console error.
 *
 *   node tools/shoot.mjs <scene> [options]
 *
 *   --query "view=orbit&seed=2"  extra URL parameters for the scene
 *   --size 844x390               CSS viewport (default: iPhone 14 in landscape)
 *   --dpr 2                      device pixel ratio (default 2)
 *   --touch                      emulate a touch phone (isMobile, hasTouch, an iOS user agent)
 *   --wait 600                   ms to let the scene run after it is ready, before the first shot
 *   --out shots/<scene>          where screenshots go (default shots/<scene>)
 *   --name <base>                base name for the default screenshot (default: the scene name)
 *   --script <file.mjs>          a module exporting `async function run(h)`; see below
 *   --init <file.js>[,<file.js>]  plain scripts that are in the page before anything of its own runs.
 *                                `tools/device/phoneGl.js`: a phone's WebGL, which reports what a phone
 *                                would refuse (its findings are the report's `phone`, and errors);
 *                                `strictGl.js`: a graphics card that forgives nothing; `slowDriver.js`: one
 *                                whose driver takes its time over a program, and tells who did not wait
 *                                for it; `shown.js`: every frame the player gets to see
 *   --card                       a browser that has the graphics card draw everything, 2D canvases too, as it
 *                                does on a real computer (Mesa's software driver stands in for the card;
 *                                slower, and not needed for anything but what becomes of those canvases)
 *   --url http://host:port/      use a running dev server instead of starting one
 *   --timeout 120000             ms to wait for the scene to be ready
 *   --no-shot                    skip the default screenshot (when the script takes its own)
 *
 * A script's `run(h)` gets:
 *   h.page                 the Playwright page
 *   h.shot(name)           screenshot to <out>/<name>.png
 *   h.sandbox(fn, ...args) call window.__sandbox[fn](...args) in the page and return the result
 *   h.touch.down(id, x, y) / h.touch.move(id, x, y) / h.touch.up(id) / h.touch.tap(x, y, ms)
 *                          multi-touch through Chrome's touch emulation (needs --touch)
 *   h.key.down(code) / h.key.up(code) / h.key.press(code, ms)
 *   h.killGraphics()       the browser's graphics process dies, as it does on a computer whose graphics driver has
 *                          crashed. There is a new one a second later; the third time Chrome does without
 *   h.wait(ms)
 *   h.log(...)             add a line to the report
 *
 * Software WebGL takes every core it can get, so several harnesses at once (people and agents working
 * side by side in worktrees) take turns: at most SHOOT_SLOTS browsers (default 2) run on the machine,
 * the rest wait their turn. SHOOT_SLOTS=0 turns the queue off.
 *
 * Prints a JSON report and exits 1 if the page logged an error, threw, or never became ready.
 * Chromium comes from /opt/pw-browsers (override with CHROME=path); nothing is downloaded.
 */
import { closeSync, mkdirSync, openSync, readFileSync, unlinkSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const args = parseArgs(process.argv.slice(2));
if (!args._[0]) {
  console.error('usage: node tools/shoot.mjs <scene> [--query q] [--size WxH] [--dpr n] [--touch] [--script f.mjs] ...');
  process.exit(2);
}
const scene = args._[0];
const [width, height] = String(args.size ?? '844x390').split('x').map(Number);
const dpr = Number(args.dpr ?? 2);
const out = resolve(args.out ?? join('shots', scene));
const waitMs = Number(args.wait ?? 600);
const timeout = Number(args.timeout ?? 120000);
const touchMode = Boolean(args.touch);
mkdirSync(out, { recursive: true });

const report = { scene, url: '', viewport: `${width}x${height}@${dpr}`, ready: false, info: {}, timing: null, shots: [], log: [], errors: [] };

const releaseSlot = await takeSlot(Number(process.env.SHOOT_SLOTS ?? 2));

let server = null;
let baseUrl = args.url;
if (!baseUrl) {
  const { createServer } = await import('vite');
  // No hot reload: whoever edits the source meanwhile would otherwise take the page away in mid-script.
  server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null } });
  await server.listen();
  baseUrl = server.resolvedUrls.local[0];
}

const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? '/opt/pw-browsers/chromium',
  headless: true,
  args: [
    '--use-gl=angle',
    ...(args.card ? ['--use-angle=gl-egl', '--enable-gpu-rasterization'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']),
    '--ignore-gpu-blocklist',
    '--no-sandbox',
    '--autoplay-policy=no-user-gesture-required',
  ],
});

let exitCode = 0;
try {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: dpr,
    isMobile: touchMode,
    hasTouch: touchMode,
    userAgent: touchMode
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
      : undefined,
  });
  const page = await context.newPage();
  page.on('console', (m) => {
    if (m.type() === 'error') report.errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => report.errors.push(`pageerror: ${e.message}`));

  for (const file of args.init ? String(args.init).split(',') : []) await page.addInitScript({ path: resolve(file) });
  const query = new URLSearchParams(String(args.query ?? ''));
  query.set('scene', scene);
  report.url = `${baseUrl.replace(/\/$/, '')}/?${query}`;
  await page.goto(report.url, { waitUntil: 'load', timeout });
  await page.waitForFunction(() => window.__sandbox?.ready === true, null, { timeout });
  report.ready = true;
  await page.waitForTimeout(waitMs);

  const cdp = touchMode ? await context.newCDPSession(page) : null;
  const active = new Map();
  // One finger per event, the one that changed (as Puppeteer's touch handles do): sent with every
  // finger on the glass, a touchEnd lifted them all, and a finger left out of a touchMove was not
  // lifted at all.
  const touchSend = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [{ x: p.x, y: p.y, id: p.id }] });
  const h = {
    page,
    wait: (ms) => page.waitForTimeout(ms),
    log: (...a) => report.log.push(a.map(String).join(' ')),
    shot: async (name) => {
      const path = join(out, `${name}.png`);
      await page.screenshot({ path });
      report.shots.push(path);
      return path;
    },
    sandbox: (fn, ...a) => page.evaluate(([f, a2]) => window.__sandbox[f](...a2), [fn, a]),
    killGraphics: async () => {
      const cdp = await browser.newBrowserCDPSession();
      const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
      for (const p of processInfo) if (p.type === 'GPU') process.kill(p.id, 'SIGKILL');
      await cdp.detach();
    },
    touch: {
      down: async (id, x, y) => {
        const p = { id, x, y };
        active.set(id, p);
        await touchSend('touchStart', p);
      },
      move: async (id, x, y) => {
        const p = { id, x, y };
        active.set(id, p);
        await touchSend('touchMove', p);
      },
      up: async (id) => {
        const p = active.get(id);
        if (!p) return;
        active.delete(id);
        await touchSend('touchEnd', p);
      },
      tap: async (x, y, ms = 60) => {
        const id = 900 + active.size;
        await h.touch.down(id, x, y);
        await page.waitForTimeout(ms);
        await h.touch.up(id);
      },
    },
    key: {
      down: (code) => page.keyboard.down(code),
      up: (code) => page.keyboard.up(code),
      press: async (code, ms = 80) => {
        await page.keyboard.down(code);
        await page.waitForTimeout(ms);
        await page.keyboard.up(code);
      },
    },
  };

  if (!args['no-shot']) await h.shot(args.name ?? scene);
  if (args.script) {
    const mod = await import(pathToFileURL(resolve(args.script)).href);
    await mod.run(h);
  }
  report.info = await page.evaluate(() => window.__sandbox?.info ?? {});
  report.timing = await page.evaluate(() => (typeof window.__sandbox?.timing === 'function' ? window.__sandbox.timing() : null));
  const phone = await page.evaluate(() => window.__phoneGl?.report() ?? null);
  if (phone) {
    report.phone = phone;
    for (const t of phone.troubles) report.errors.push(`a phone: ${t}`);
  }
} catch (e) {
  report.errors.push(`harness: ${e instanceof Error ? e.message : String(e)}`);
} finally {
  await browser.close();
  await server?.close();
  releaseSlot();
}

if (!report.ready || report.errors.length) exitCode = 1;
console.log(JSON.stringify(report, null, 2));
process.exit(exitCode);

function parseArgs(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) o[key] = true;
      else {
        o[key] = next;
        i++;
      }
    } else o._.push(a);
  }
  return o;
}

/**
 * Wait for one of `slots` places among the harnesses running on this machine: a lock file per place,
 * holding its owner's process id, so a place left behind by a run that was killed is taken over.
 */
async function takeSlot(slots) {
  if (!(slots > 0)) return () => {};
  const path = (i) => join(tmpdir(), `shoot-slot-${i}.lock`);
  for (;;) {
    for (let i = 0; i < slots; i++) {
      if (!claim(path(i))) continue;
      const release = () => {
        try {
          unlinkSync(path(i));
        } catch {
          // Already gone.
        }
      };
      process.once('exit', release);
      for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => process.exit(1));
      return release;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
}

function claim(file) {
  try {
    const f = openSync(file, 'wx');
    writeSync(f, String(process.pid));
    closeSync(f);
    return true;
  } catch {
    try {
      const pid = Number(readFileSync(file, 'utf8'));
      if (pid > 0) process.kill(pid, 0);
    } catch (e) {
      // The owner is gone (ESRCH) or the file is: clear it and try again on the next round.
      if (e.code === 'ESRCH') {
        try {
          unlinkSync(file);
        } catch {
          // Somebody else cleared it.
        }
      }
    }
    return false;
  }
}
