/**
 * What a picture costs to draw, for `tools/shoot.mjs game`: the same views, stepped by hand, each timed until the
 * last pixel of it is there. The harness's graphics card is a program, so what is measured is how much work the
 * shaders are; a second either way means nothing for a phone, a tenth more than the day before means a lot:
 *
 *   node tools/shoot.mjs game --size 640x360 --dpr 1 --no-shot --query quality=high --script tools/scripts/cost.mjs
 *
 * Run it on both sides of a change (a `git worktree` of the commit before it), one after the other and twice, with
 * nothing else going on: two runs of the same thing differ by up to a twentieth. VIEWS picks some of the views
 * below, FRAMES says how many of each (14).
 *
 * This card has habits of its own. A texture read at a level that differs between the four pixels of a quad is
 * read four times over; real ones don't do that, but blending two levels costs all of them twice.
 */
export async function run(h) {
  await h.page.waitForFunction(() => window.__sandbox?.playable === true, null, { timeout: 240000 });
  await h.sandbox('settings', { tutorialDone: true, timeOfDay: 'golden' });
  await h.page.evaluate(() => {
    const { app } = window.__sandbox;
    if (app.story) app.story.host.progress.opened = true;
    app.garageReady = true;
    app.renderer.setAnimationLoop(null);
  });
  const all = ['menu', 'street', 'roofs', 'dusk', 'above', 'shore', 'rain'];
  const wanted = (process.env.VIEWS || all.join()).split(',');
  const frames = Number(process.env.FRAMES ?? 14);
  let sum = 0;
  const tell = async (view) => {
    const t = (await h.page.evaluate(timed, { view, frames })).sort((a, b) => a - b);
    const mean = t.reduce((a, b) => a + b, 0) / t.length;
    sum += mean;
    h.log(`${view.padEnd(7)} mean ${mean.toFixed(1)} ms, median ${t[t.length >> 1].toFixed(1)}, least ${t[0].toFixed(1)}`);
  };
  // (Once for the shaders to be compiled, and not counted.)
  await h.page.evaluate(timed, { view: 'menu', frames: 4 });
  if (wanted.includes('menu')) await tell('menu');
  if (wanted.some((v) => v !== 'menu')) {
    await h.sandbox('play');
    await h.sandbox('ff', 3.2, 30, false);
    for (const v of all) if (v !== 'menu' && wanted.includes(v)) await tell(v);
  }
  h.log(`all together ${sum.toFixed(1)} ms`);
}

/** In the page: how long each of `frames` pictures took, looking all the way round. */
async function timed({ view, frames }) {
  const { app } = window.__sandbox;
  const gl = app.renderer.getContext();
  const w = app.world;
  const CLEAR = { hour: null, rain: 0, wet: 0, snow: 0, fog: 0 };
  // Chart metres, metres up, degrees up; and the weather.
  const at = {
    menu: { look: CLEAR },
    street: { x: 40, z: 60, y: 2.4, pitch: 4, look: CLEAR },
    roofs: { x: 90, z: 30, y: 118, pitch: -18, look: CLEAR },
    dusk: { x: 90, z: 30, y: 118, pitch: -18, look: { ...CLEAR, hour: 20.4 } },
    above: { x: 60, z: 60, y: 420, pitch: -35, look: CLEAR },
    shore: { x: -420, z: 60, y: 6, pitch: -6, look: CLEAR },
    rain: { x: 40, z: 60, y: 2.4, pitch: 4, look: { ...CLEAR, hour: 21.5, rain: 1, wet: 1 } },
  }[view];
  Object.assign(w.look, at.look, { snap: true });
  const pixel = new Uint8Array(4);
  const drained = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  const own = app.lens;
  let turn = 0;
  if (view !== 'menu') {
    const chart = await import('/src/world/chart.ts');
    const f = chart.frameAt(at.x, at.z, chart.newFrame());
    const p = chart.chartToLocal(at.x, at.y, at.z, { x: 0, y: 0, z: 0 });
    const up = (at.pitch * Math.PI) / 180;
    app.lens = (pose) => {
      const ahead = (k) => (Math.sin(turn) * f.east[k] - Math.cos(turn) * f.south[k]) * Math.cos(up) + f.up[k] * Math.sin(up);
      Object.assign(pose.position, p);
      Object.assign(pose.target, { x: p.x + 20 * ahead('x'), y: p.y + 20 * ahead('y'), z: p.z + 20 * ahead('z') });
      Object.assign(pose.up, { x: f.up.x, y: f.up.y, z: f.up.z });
    };
  }
  const times = [];
  // (The first few find their buffers and settle the light.)
  for (let i = -4; i < frames; i++) {
    turn = (Math.max(i, 0) * 2 * Math.PI) / frames + 0.1;
    if (view === 'menu') app.time = 100 + 9.7 * i;
    drained();
    const t = performance.now();
    app.step(1 / 60, t);
    drained();
    if (i >= 0) times.push(performance.now() - t);
    w.look.snap = false;
  }
  app.lens = own;
  return times;
}
