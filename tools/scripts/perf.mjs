// Performance of the real game in representative views, per quality tier (DESIGN §16, PLAN M5).
//
//   node tools/shoot.mjs game --touch --no-shot --script tools/scripts/perf.mjs [-- options]
//
// Options (read from the command line after the harness's own):
//   --tiers low,medium,high,ultra  tiers to measure, switched live through Settings (default all four)
//   --views menu,dive,...       views to measure (default all: menu dive street roof swing night edge rain)
//   --frames 24                 frames measured per view and tier
//   --gap 30                    ms between measured frames
//   --label base                results go to shots/perf/<label>.json (default "perf")
//   --shots                     a screenshot of every view and tier into shots/perf/<label>/
//
// The views (the hero teleported; frames stepped by hand at 60 Hz of game time, so every run sees the
// same sequence whatever the machine's speed):
//   menu    the menu's orbit, the planet turning beside the menu column
//   dive    the dive from orbit to the start roof, stepped through from 20 % to 100 %
//   street  on the longest radial avenue, looking in along it toward the Needle (the flow trials' start)
//   roof    the start roof downtown (where the dive lands)
//   swing   a swing off the start roof among the towers (one hand held for the whole measurement)
//   night   the start roof at night (the time of day set to night, and back after)
//   edge    the city's edge: on the Edge Road where it lies furthest out, looking at the countryside
//   rain    the street again, by night and in the rain: every pass a frame can have in play
//
// **How draws and triangles are counted.** The app keeps `renderer.info.autoReset` off, so a frame's
// totals cover every pass. On top of that this script wraps `renderer.renderBufferDirect` (every
// draw goes through it) and sorts each draw by the camera and render target it was made with:
//   main     the main camera into the scene target: what is on screen (the budget's triangles);
//            also split by what was drawn (buildings, roads, terrain, props, ...);
//   cascade  the near shadow cascade round the hero (every frame in play);
//   map      the planet-wide shadow map (only when the sun or the static world changed);
//   post     the full-screen passes: clouds, screen light, composite, bloom, film (a triangle each);
//   upload   the buildings' pre-uploads of streamed shells (empty draws into a 1×1 target).
// "calls" in the summary is every draw of the frame (all passes), the number the CPU and driver pay
// for; "tris" is the main pass only, the triangles on screen.
//
// With `--init tools/device/phoneGl.js` the harness keeps the GPU's books as well: every row then says how
// much was sent to it per frame, and every tier what lies in its memory (the times mean nothing then).
//
// Frame CPU is `GameApp.step`'s own time (input, simulation, views, world, audio, HUD and render
// submission), as the app's `measure` hook takes it. Before each measured frame the GPU is drained
// (`gl.finish()`, not timed): a software renderer takes seconds over a heavy frame, and its
// back-pressure would otherwise be counted as the main thread's work. Long tasks come from a
// PerformanceObserver.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const VIEWS = ['menu', 'dive', 'street', 'roof', 'swing', 'night', 'edge', 'rain'];
const TIERS = ['low', 'medium', 'high', 'ultra'];

function opt(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const v = process.argv[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
}

export async function run(h) {
  const tiers = String(opt('tiers', TIERS.join(','))).split(',');
  const views = String(opt('views', VIEWS.join(','))).split(',');
  const frames = Number(opt('frames', 24));
  const gap = Number(opt('gap', 30));
  const label = String(opt('label', 'perf'));
  const shots = Boolean(opt('shots', false));
  const dir = resolve('shots/perf');
  mkdirSync(join(dir, label), { recursive: true });

  await h.page.waitForFunction(() => window.__sandbox.playable === true, null, { timeout: 240000 });
  await h.page.evaluate(install);
  const load = await h.page.evaluate(() => {
    const s = window.__sandbox.stats();
    return { menuAt: Math.round(window.__sandbox.info.menuAt), playableAt: Math.round(window.__sandbox.info.playableAt), world: s.world?.load, gpuMB: s.world?.gpuMB };
  });
  h.log(`load: menu ${load.menuAt} ms, playable ${load.playableAt} ms`);

  const results = { label, date: new Date().toISOString(), viewport: h.page.viewportSize(), load, rows: [] };
  for (const tier of tiers) {
    const t = await h.page.evaluate((q) => window.__perf.setTier(q), tier);
    h.log(`tier ${tier}: switched in ${t.ms} ms (the Settings call ${t.settingsMs} ms) over ${t.frames} frames, longest frame ${t.worstFrame} ms (pixel ratio ${t.pixelRatio}, parallel compile ${t.parallelCompile}, programs ${t.programsBefore} -> ${t.programs})`);
    results.switches = [...(results.switches ?? []), { tier, ...t }];
    for (const view of views) {
      const row = await h.page.evaluate(([v, n, g]) => window.__perf.view(v, n, g), [view, frames, gap]);
      row.tier = tier;
      results.rows.push(row);
      h.log(line(row));
      if (row.sent) h.log(`       sent per frame: buffers ${row.sent.bufferKB} KB (most ${row.sent.most.bufferKB}), textures ${row.sent.textureKB} KB (most ${row.sent.most.textureKB}), read back ${row.sent.reads}×`);
      // Saved as it goes: a run cut short keeps what it measured.
      writeFileSync(join(dir, `${label}.json`), JSON.stringify(results, null, 1));
      if (shots) {
        const path = join(dir, label, `${view}-${tier}.png`);
        await h.page.evaluate((v) => window.__perf.hold(v), view);
        await h.page.screenshot({ path, timeout: 240000 });
        await h.page.evaluate(() => window.__perf.release());
        h.log(`shot ${path}`);
      }
    }
    const books = await h.page.evaluate(() => window.__phoneGl?.report() ?? null);
    if (books) h.log(`       on the GPU in ${tier}: ${JSON.stringify(books.megabytes)} MB; largest: ${books.largest.slice(0, 10).join(', ')}`);
  }
  results.memory = await h.page.evaluate(() => window.__perf.memory());
  h.log(`memory after: ${JSON.stringify(results.memory)}`);
  const file = join(dir, `${label}.json`);
  writeFileSync(file, JSON.stringify(results, null, 1));
  h.log(`results: ${file}`);
  h.log('');
  for (const l of table(results.rows)) h.log(l);
}

function line(r) {
  const c = r.cats;
  const top = Object.entries(c)
    .sort((a, b) => b[1].tris - a[1].tris)
    .slice(0, 6)
    .map(([k, v]) => `${k} ${(v.tris / 1000).toFixed(0)}k/${v.calls}`)
    .join(', ');
  return `${r.view.padEnd(6)} ${r.tier.padEnd(6)} calls ${r.calls.mean.toFixed(0)} (p95 ${r.calls.p95}) main ${r.main.calls.mean.toFixed(0)} | tris ${(r.tris.mean / 1000).toFixed(0)}k (max ${(r.tris.max / 1000).toFixed(0)}k) cascade ${(r.cascade.tris.mean / 1000).toFixed(0)}k | cpu ${r.cpu.mean.toFixed(2)} p95 ${r.cpu.p95.toFixed(2)} max ${r.cpu.max.toFixed(2)} ms (render ${r.render.mean.toFixed(2)}) | ${top} | long ${r.longTasks.map((x) => Math.round(x)).join(',') || '-'}`;
}

function table(rows) {
  const out = ['| view | tier | draws mean / p95 | main-pass tris mean / max | buildings | cascade tris | CPU mean / p95 / max (ms) |', '| --- | --- | --- | --- | --- | --- | --- |'];
  for (const r of rows) {
    const b = r.cats.buildings?.tris ?? 0;
    out.push(`| ${r.view} | ${r.tier} | ${r.calls.mean.toFixed(0)} / ${r.calls.p95} | ${(r.tris.mean / 1000).toFixed(0)}k / ${(r.tris.max / 1000).toFixed(0)}k | ${(b / 1000).toFixed(0)}k | ${(r.cascade.tris.mean / 1000).toFixed(0)}k | ${r.cpu.mean.toFixed(2)} / ${r.cpu.p95.toFixed(2)} / ${r.cpu.max.toFixed(2)} |`);
  }
  return out;
}

/** Installed in the page once: the draw counter and the views. */
function install() {
  const sb = window.__sandbox;
  const app = sb.app;
  const r = app.renderer;
  const info = r.info.render;
  const DIVE_SECONDS = 2.8;

  // --- Counting draws -----------------------------------------------------------------------
  const acc = { passes: {}, cats: {}, cascadeCats: {} };
  const bump = (o, k, calls, tris) => {
    const e = o[k] ?? (o[k] = { calls: 0, tris: 0 });
    e.calls += calls;
    e.tris += tris;
  };
  const catCache = new WeakMap();
  const category = (object) => {
    let c = catCache.get(object);
    if (c) return c;
    const w = app.world;
    const view = w.planet.view;
    c = 'other';
    const name = object.name || '';
    if (object === view.terrain) c = 'terrain';
    else if (object === view.ocean) c = 'ocean';
    else if (name.startsWith('Props_') || name.startsWith('PropsFar_') || name.startsWith('PropsClose_')) c = 'props';
    else if (name.startsWith('PropShadows_')) c = 'propDiscs';
    else if (name === 'SkyDome') c = 'sky';
    else if (name === 'Precipitation') c = 'weather';
    else if (name.startsWith('PropsCast_')) c = 'props';
    else {
      for (let o = object; o; o = o.parent) {
        if (o === w.buildings?.group) { c = 'buildings'; break; }
        if (o === w.roads?.group || name.startsWith('far-roads')) { c = name.startsWith('paint') ? 'paint' : 'roads'; break; }
        if (name.startsWith('far-cells')) { c = 'buildings'; break; }
        if (o === w.furniture?.group) { c = 'furniture'; break; }
        if (o === w.dynamicGroup) { c = 'dynamic'; break; }
      }
    }
    catCache.set(object, c);
    return c;
  };
  const orig = r.renderBufferDirect;
  let counting = false;
  r.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
    if (!counting) return orig.call(this, camera, scene, geometry, material, object, group);
    const c0 = info.calls;
    const t0 = info.triangles;
    orig.call(this, camera, scene, geometry, material, object, group);
    const dc = info.calls - c0;
    const dt = info.triangles - t0;
    let pass = 'post';
    const target = r.getRenderTarget();
    if (camera === app.camera) pass = target === app.world.planet.chain?.scene ? 'main' : 'upload';
    else if (camera.isOrthographicCamera && (camera.layers.mask === 1 << 4 || camera.layers.mask === 1 << 2)) pass = 'map';
    else if (camera.isOrthographicCamera && camera.layers.isEnabled(3)) pass = 'cascade';
    bump(acc.passes, pass, dc, dt);
    if (pass === 'main') bump(acc.cats, category(object), dc, dt);
    else if (pass === 'cascade') bump(acc.cascadeCats, category(object), dc, dt);
  };

  // --- Long tasks ---------------------------------------------------------------------------
  const longTasks = [];
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) longTasks.push({ start: e.startTime, ms: e.duration });
    }).observe({ type: 'longtask' });
  } catch {
    /* not in this browser */
  }

  // --- Driving frames by hand ---------------------------------------------------------------
  const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
  const gl = r.getContext();
  let held = false;
  const stopLoop = () => r.setAnimationLoop(null);
  const startLoop = () => {
    app.last = performance.now();
    r.setAnimationLoop((t) => app.frame(t));
  };
  /** One frame of 1/60 s of game time; `before` runs first (to pin the dive's clock). */
  const step = (before) => {
    before?.();
    app.step(1 / 60, performance.now());
  };
  /** Step until the city is dressed (or `max` frames). */
  const settle = async (max, before) => {
    let dressed = false;
    app.world.buildings?.dressed.then(() => (dressed = true));
    for (let i = 0; i < max; i++) {
      step(before);
      await sleep(i < 10 ? 30 : 15);
      if (i >= 8 && dressed) return i + 1;
    }
    return max;
  };
  const stat = (xs) => {
    const s = [...xs].sort((a, b) => a - b);
    const n = s.length;
    return { mean: s.reduce((a, b) => a + b, 0) / n, p50: s[Math.floor(n / 2)], p95: s[Math.min(n - 1, Math.floor(n * 0.95))], max: s[n - 1] };
  };
  const round = (o) => JSON.parse(JSON.stringify(o, (k, v) => (typeof v === 'number' ? +v.toFixed(3) : v)));

  // --- Views --------------------------------------------------------------------------------
  // The game's own chart, from the harness's dev server: the page has it loaded already.
  const chart = () => import('/src/world/chart.ts');
  const dayTime = app.settings.timeOfDay;
  const place = (p) => sb.teleport([p.position.x, p.position.y, p.position.z], [p.heading.x, p.heading.y, p.heading.z]);
  const toMenu = () => {
    if (app.state !== 'menu') app.quit();
  };
  const toPlay = async () => {
    if (app.state === 'menu') {
      app.play();
      // Through the dive at once.
      for (let i = 0; i < 4 && app.state === 'dive'; i++) {
        app.stateTime = DIVE_SECONDS;
        step();
      }
    }
    if (app.state === 'pause') app.resume();
  };
  const spawn = () => app.playable.spawn;
  const toSpawn = () => {
    const s = spawn();
    sb.teleport([s.position.x, s.position.y, s.position.z], [s.heading.x, s.heading.y, s.heading.z]);
  };

  /**
   * Each view's set-up: `before(i, n)` runs before every frame (settling and measured), `start()`
   * once after settling, right before the measured frames, `after()` once they are done.
   */
  const views = {
    async menu() {
      toMenu();
      // The orbit turns with the app's clock: pinned, so every run sees the same side.
      return {
        before: () => {
          app.time = 0;
        },
      };
    },
    async dive() {
      toMenu();
      await settle(4);
      app.play();
      // Settled at a fifth of the way down, then from 20 % to 100 % across the measured frames.
      return {
        before: (i, n) => {
          app.stateTime = DIVE_SECONDS * (0.2 + (0.8 * i) / Math.max(1, n - 1)) - 1 / 60;
        },
      };
    },
    async street() {
      await toPlay();
      place(app.playable.content.courses['flow-level3'].start);
      return {};
    },
    async roof() {
      await toPlay();
      toSpawn();
      return {};
    },
    async swing() {
      await toPlay();
      toSpawn();
      return {
        // Hold the right hand: fire and swing off the roof; measured from a third of a second in.
        start: () => {
          sb.press('right');
          for (let i = 0; i < 20; i++) step();
        },
      };
    },
    async night() {
      await toPlay();
      sb.settings({ timeOfDay: 'night' });
      toSpawn();
      return {};
    },
    async edge() {
      await toPlay();
      sb.settings({ timeOfDay: dayTime });
      // The Edge Road where it lies furthest from the centre: inland, by the forest and the hills.
      const { chartToLocal, frameAt, newFrame } = await chart();
      const road = app.playable.layout.streets.find((l) => l.role === 'edge');
      const [x, z] = road.points.reduce((a, b) => (Math.hypot(b[0], b[1]) > Math.hypot(a[0], a[1]) ? b : a));
      const l = Math.hypot(x, z);
      const f = frameAt(x, z, newFrame());
      // Facing out of town, across the road.
      const out = ['x', 'y', 'z'].map((k) => (f.east[k] * x + f.south[k] * z) / l);
      const p = chartToLocal(x, 1.02, z, { x: 0, y: 0, z: 0 });
      sb.teleport([p.x, p.y, p.z], out);
      return {};
    },
    async rain() {
      await toPlay();
      place(app.playable.content.courses['flow-level3'].start);
      const look = app.world.look;
      const { rain, wet, hour } = look;
      Object.assign(look, { rain: 0.8, wet: 1, hour: 22.5, snap: true });
      return { after: () => Object.assign(look, { rain, wet, hour, snap: true }) };
    },
  };
  // No tutorial: its last step would cut the hero away to its turning spot mid-measurement.
  sb.settings({ tutorialDone: true });
  app.ui.tutorial.stop();
  // Nor the commercial a new game opens with: the world is what is measured.
  if (app.story) app.story.host.progress.opened = true;

  window.__perf = {
    /**
     * Switch the tier in Settings and step frames until the world has switched (at once: the tiers
     * share their shader programs), then three more: how long the switch took, the Settings call
     * alone (it resizes the canvas, which waits on a software GPU), and the longest frame on the way.
     */
    async setTier(q) {
      stopLoop();
      gl.finish();
      const programsBefore = r.info.programs?.length ?? 0;
      const t0 = performance.now();
      sb.settings({ quality: q });
      const settingsMs = performance.now() - t0;
      let worst = 0;
      let frames = 0;
      const timed = () => {
        gl.finish();
        const f0 = performance.now();
        step();
        worst = Math.max(worst, performance.now() - f0);
        frames++;
      };
      for (let i = 0; i < 3000; i++) {
        timed();
        if (app.world.quality.tier === q) break;
        await sleep(20);
      }
      const ms = performance.now() - t0;
      for (let i = 0; i < 3; i++) {
        await sleep(20);
        timed();
      }
      startLoop();
      await sleep(300);
      return { ms: Math.round(ms), settingsMs: Math.round(settingsMs), worstFrame: Math.round(worst), frames, pixelRatio: r.getPixelRatio(), parallelCompile: r.extensions.has('KHR_parallel_shader_compile'), programsBefore, programs: r.info.programs?.length ?? 0 };
    },
    async view(name, frames, gapMs) {
      stopLoop();
      let after;
      try {
        sb.release('left');
        sb.release('right');
        const set = await views[name]();
        const { before, start } = set;
        after = set.after;
        await settle(name === 'menu' ? 6 : 90, before ? () => before(0, frames) : undefined);
        start?.();
        const rows = [];
        longTasks.length = 0;
        window.__phoneGl?.fresh();
        for (let i = 0; i < frames; i++) {
          await sleep(gapMs);
          gl.finish();
          acc.passes = {};
          acc.cats = {};
          acc.cascadeCats = {};
          counting = true;
          const t0 = performance.now();
          step(before ? () => before(i, frames) : undefined);
          const ms = performance.now() - t0;
          counting = false;
          const p = app.profile;
          rows.push({ ms, total: p.total, render: p.render, sim: p.sim, world: p.world, calls: info.calls, passes: acc.passes, cats: acc.cats, cascadeCats: acc.cascadeCats });
        }
        sb.release('right');
        const sent = window.__phoneGl?.report().perFrame;
        const pass = (k) => ({ calls: stat(rows.map((x) => x.passes[k]?.calls ?? 0)), tris: stat(rows.map((x) => x.passes[k]?.tris ?? 0)) });
        const cats = {};
        const cascadeCats = {};
        for (const row of rows) for (const [k, v] of Object.entries(row.cats)) bump(cats, k, v.calls / rows.length, v.tris / rows.length);
        for (const row of rows) for (const [k, v] of Object.entries(row.cascadeCats)) bump(cascadeCats, k, v.calls / rows.length, v.tris / rows.length);
        const lod = app.world.buildings?.lod?.stats;
        return round({
          view: name,
          frames,
          state: app.state,
          pixelRatio: r.getPixelRatio(),
          cpu: stat(rows.map((x) => x.total)),
          render: stat(rows.map((x) => x.render)),
          sim: stat(rows.map((x) => x.sim)),
          world: stat(rows.map((x) => x.world)),
          calls: stat(rows.map((x) => x.calls)),
          tris: stat(rows.map((x) => x.passes.main?.tris ?? 0)),
          main: pass('main'),
          cascade: pass('cascade'),
          map: pass('map'),
          post: pass('post'),
          upload: pass('upload'),
          cats,
          cascadeCats,
          ...(sent ? { sent } : {}),
          longTasks: longTasks.map((x) => x.ms).sort((a, b) => b - a).slice(0, 3),
          lod: lod ? { ...lod } : null,
          gpuMB: app.world.stats().gpuMB,
        });
      } finally {
        after?.();
        startLoop();
      }
    },
    /**
     * Hold a view still for a screenshot: the app steps on with no time passing (the menu's orbit at
     * its pinned clock), so it draws exactly what was measured; the dive half way down.
     */
    async hold(view) {
      held = true;
      stopLoop();
      if (view === 'dive') {
        toMenu();
        app.time = 0;
        step();
        app.play();
      }
      // One frame, drawn in an animation frame so it is presented, then nothing: a software GPU kept
      // busy drawing frame after frame never lets the screenshot through.
      await new Promise((res) =>
        requestAnimationFrame(() => {
          if (view === 'menu') app.time = 0;
          if (view === 'dive') app.stateTime = DIVE_SECONDS * 0.6;
          app.step(0, performance.now());
          res();
        }),
      );
      gl.finish();
    },
    release() {
      held = false;
      startLoop();
    },
    memory() {
      return { ...r.info.memory, programs: r.info.programs?.length ?? 0, heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null, gpuMB: app.world.stats().gpuMB };
    },
  };
}
