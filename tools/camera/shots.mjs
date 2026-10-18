// Frame sequences of the chase camera in the real game (M5): a swing chain down an avenue, a
// tetherball turn between the facades, a run off a roof edge into a dive and a catch, a run along
// the boulevard past its median trees, and a wall-run. Each is set up through the harness hooks and
// played frame by frame at exactly 60 fps of game time (the app's loop is stopped and stepped by
// hand, input goes straight into the simulation), so a run is the same frame for frame whichever
// camera is in the build: shots taken before and after a change compare picture for picture.
//
//   node tools/shoot.mjs game --no-shot --dpr 1 --query quality=medium \
//        --script tools/camera/shots.mjs --out shots/camera
//
// Writes <out>/<scenario>-NN.png and, with ImageMagick's `montage` installed, a contact sheet
// <out>/<scenario>.png per scenario; logs each shot's mode, speed and camera distance.
import { execFileSync } from 'node:child_process';
import { join, resolve } from 'node:path';

/**
 * Chart (x, height, z) and heading (deg: 0 east, 90 south); `speed` sets off flying, `run` running
 * from rest. Inputs are [seconds, hand, 'press' | 'release'] of game time from the start; shots
 * start at `from` (s) and come every `every` frames.
 */
const SCENARIOS = [
  {
    name: 'avenue-swing',
    at: [300, 30, 0],
    headingDeg: 0,
    speed: 25,
    inputs: [
      [0.3, 'right', 'press'],
      [1.1, 'right', 'release'],
      [1.25, 'left', 'press'],
      [2.05, 'left', 'release'],
      [2.2, 'right', 'press'],
      [3.0, 'right', 'release'],
      [3.15, 'left', 'press'],
      [3.95, 'left', 'release'],
    ],
    shots: { from: 1.2, every: 6, count: 12 },
  },
  {
    name: 'tetherball',
    at: [440, 20, 5],
    headingDeg: 0,
    speed: 25,
    inputs: [
      [0.2, 'right', 'press'],
      [2.6, 'right', 'release'],
    ],
    shots: { from: 0.9, every: 9, count: 12 },
  },
  {
    name: 'roof-dive',
    at: [300, 90.5, -20],
    headingDeg: 90,
    run: true,
    inputs: [
      [2.6, 'right', 'press'],
      [3.8, 'right', 'release'],
    ],
    shots: { from: 0.6, every: 15, count: 12 },
  },
  { name: 'street-run', at: [2041.5, 1, -83.5], headingDeg: 7.5, run: true, inputs: [], shots: { from: 1.0, every: 12, count: 10 } },
  { name: 'wall-run', at: [285, 30, -8], headingDeg: -25, speed: 24, inputs: [], shots: { from: 0.3, every: 8, count: 10 } },
];

export async function run(h) {
  const out = process.argv.indexOf('--out');
  const dir = resolve(out > 0 ? process.argv[out + 1] : 'shots/camera');
  const only = process.env.SCENARIO ? process.env.SCENARIO.split(',') : null;

  await h.page.waitForFunction(() => window.__sandbox.playable === true, null, { timeout: 240000 });
  // No tutorial: its last step cuts to a spot of its own.
  await h.sandbox('settings', { tutorialDone: true });
  await h.sandbox('play');
  await h.page.waitForFunction(() => window.__sandbox.state() === 'play', null, { timeout: 240000, polling: 50 });

  // Stop the app's loop and drive it by hand.
  await h.page.evaluate(async () => {
    const chart = await import('/src/world/chart.ts');
    const app = window.__sandbox.app;
    app.renderer.setAnimationLoop(null);
    const v = () => ({ x: 0, y: 0, z: 0 });
    window.__cam = {
      start(sc) {
        const [x, height, z] = sc.at;
        const f = chart.frameAt(x, z, chart.newFrame());
        const a = (sc.headingDeg * Math.PI) / 180;
        const heading = v();
        for (const k of ['x', 'y', 'z']) heading[k] = f.east[k] * Math.cos(a) + f.south[k] * Math.sin(a);
        app.sim.teleport(chart.chartToLocal(x, height, z, v()), heading);
        const sim = app.sim.sim;
        if (sc.run || sc.speed) sim.player.standing = false;
        if (sc.speed) {
          for (const k of ['x', 'y', 'z']) {
            sim.player.v[k] = heading[k] * sc.speed;
            sim.snapshot.velocity[k] = heading[k] * sc.speed;
            sim.previous.velocity[k] = heading[k] * sc.speed;
          }
          sim.snapshot.speed = sc.speed;
        }
        app.sim.rig.reset(sim.snapshot);
        this.t0 = sim.time;
        this.inputs = sc.inputs.map(([t, hand, kind]) => ({ t, hand, kind, done: false }));
      },
      /**
       * Play `n` frames of 1/60 s; inputs due by a frame's start go in at that instant. Only the
       * last frame is drawn (a software renderer takes seconds a frame); everything else runs.
       */
      frames(n) {
        const sim = app.sim.sim;
        const world = app.world;
        const render = world.render;
        for (let i = 0; i < n; i++) {
          const t = sim.time - this.t0;
          for (const e of this.inputs) {
            if (!e.done && e.t <= t + 1e-6) {
              sim.pushInput({ hand: e.hand, kind: e.kind, time: sim.inputClockNow() });
              e.done = true;
            }
          }
          world.render = i === n - 1 ? render : () => {};
          try {
            app.step(1 / 60, performance.now());
          } finally {
            world.render = render;
          }
        }
        const s = sim.snapshot;
        const p = app.sim.rig.pose.position;
        const d = Math.hypot(p.x - s.position.x, p.y - s.position.y, p.z - s.position.z);
        return { t: sim.time - this.t0, mode: s.mode, speed: s.speed, altitude: s.altitude, camera: d };
      },
    };
  });

  for (const sc of SCENARIOS) {
    if (only && !only.includes(sc.name)) continue;
    await h.page.evaluate((s) => window.__cam.start(s), sc);
    const first = Math.round(sc.shots.from * 60);
    await h.page.evaluate((n) => window.__cam.frames(n), first);
    const files = [];
    for (let i = 0; i < sc.shots.count; i++) {
      if (i > 0) await h.page.evaluate((n) => window.__cam.frames(n), sc.shots.every);
      const s = await h.page.evaluate(() => window.__cam.frames(0));
      const file = join(dir, `${sc.name}-${String(i + 1).padStart(2, '0')}.png`);
      await h.page.screenshot({ path: file, timeout: 240000 });
      files.push(file);
      h.log(`${sc.name} ${String(i + 1).padStart(2, '0')}: t=${s.t.toFixed(2)} s ${s.mode} ${s.speed.toFixed(1)} m/s alt ${s.altitude.toFixed(1)} m camera ${s.camera.toFixed(1)} m`);
    }
    try {
      const sheet = join(dir, `${sc.name}.png`);
      execFileSync('montage', [...files, '-tile', '3x', '-geometry', '+4+4', '-background', '#222', sheet]);
      h.log(`sheet ${sheet}`);
    } catch {
      h.log('no contact sheet (ImageMagick montage not found)');
    }
  }
}
