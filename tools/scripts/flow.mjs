// The app flow end to end (PLAN §6): menu → Play → dive → play → pause → resume → quit.
// Run: node tools/shoot.mjs game --touch --no-shot --script tools/scripts/flow.mjs
//
// The menu is up (`ready`) before the city is built; Play then waits for it. Software rendering is
// slow, most of all on the frame where the city's shaders compile, so screenshots wait for frames
// longer than the harness's own 30 s, and states are waited for rather than expected at once.
import { join, resolve } from 'node:path';

export async function run(h) {
  const out = process.argv.indexOf('--out');
  const dir = resolve(out > 0 ? process.argv[out + 1] : 'shots/game');
  const shot = async (name) => {
    const path = join(dir, `${name}.png`);
    await h.page.screenshot({ path, timeout: 240000 });
    h.log(`shot ${path}`);
  };
  const state = () => h.sandbox('state');
  const expect = async (want) => {
    const got = await state();
    if (got !== want) throw new Error(`expected state ${want}, got ${got}`);
    h.log(`state: ${got}`);
  };
  await expect('menu');
  await h.page.waitForFunction(() => window.__sandbox.playable === true, null, { timeout: 240000 });
  await shot('01-menu');
  await h.sandbox('play');
  await expect('dive');
  const t0 = await h.sandbox('clock');
  await h.page.waitForFunction((t) => window.__sandbox.clock() >= t, t0 + 0.9, { timeout: 240000, polling: 40 });
  await shot('02-dive');
  // The dive is about thirty frames of game time, each a few seconds in software GL.
  await h.page.waitForFunction(() => window.__sandbox.state() === 'play', null, { timeout: 300000 });
  await expect('play');
  await shot('03-play');
  // Both hands, by touch: a press on each half of the screen.
  const { width, height } = h.page.viewportSize();
  await h.touch.down(1, width * 0.25, height * 0.6);
  await h.touch.down(2, width * 0.75, height * 0.6);
  await h.wait(200);
  await h.touch.up(1);
  await h.touch.up(2);
  await h.sandbox('pause');
  await expect('pause');
  await shot('04-pause');
  await h.sandbox('resume');
  await expect('play');
  await h.sandbox('quit');
  await expect('menu');
  h.log(`timing p95 ${(await h.sandbox('timing')).p95.toFixed(2)} ms`);
}
