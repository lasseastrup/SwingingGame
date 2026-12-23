// Load-time breakdown of the real world (DESIGN §15.4: menu in under 3 s, playable in under 8 s on
// an iPhone 12): when the menu showed and the city became playable, each stage's own time, and the
// main thread's long tasks after the menu is up (the menu's planet should keep turning while the
// city loads: PLAN M5 asks for no hitch over about 100 ms there).
//
// Measure against a production build, so Vite's dev transforms are not counted:
//
//   SOURCEMAPS=1 npm run build && npx vite preview --port 4173 &
//   node tools/shoot.mjs game --url http://127.0.0.1:4173/ --touch --no-shot --wait 0 --script tools/scripts/load.mjs
//
// The page is loaded a second time with observers installed before any of the game's code runs
// (long tasks, gaps between animation frames, the synchronous WebGL calls that wait on the driver,
// and a CPU profile of the main thread from the menu to a few seconds after the city is playable).
// Software rendering inflates every task that waits on the GPU (shader compiles, buffer uploads):
// a long task here is a hitch to look into, its length is not what a phone takes. Each long task
// is split into its waits on the driver (a program's first use waits for its compile and for
// everything queued before it) and the rest.
/**
 * A profile frame's function and place in the source, through the production build's source map
 * (dist/assets/<file>.map) when there is one; otherwise as the bundle names it.
 */
const consumers = new Map();
async function original(f) {
  const file = f.url.split('/').pop();
  const fallback = `${f.functionName || '(anonymous)'} ${file}:${f.lineNumber + 1}`;
  if (!file?.endsWith('.js')) return fallback;
  if (!consumers.has(file)) {
    let c = null;
    try {
      const { SourceMapConsumer } = await import('source-map-js');
      const { readFileSync } = await import('node:fs');
      c = new SourceMapConsumer(JSON.parse(readFileSync(`dist/assets/${file}.map`, 'utf8')));
    } catch {
      c = null;
    }
    consumers.set(file, c);
  }
  const c = consumers.get(file);
  if (!c) return fallback;
  const p = c.originalPositionFor({ line: f.lineNumber + 1, column: f.columnNumber });
  if (!p.source) return fallback;
  return `${p.name ?? f.functionName ?? '(anonymous)'} ${p.source.replace(/^(\.\.\/)+/, '')}:${p.line}`;
}

export async function run(h) {
  const cdp = await h.page.context().newCDPSession(h.page);
  await h.page.addInitScript(() => {
    const load = (window.__load = { long: [], gaps: [] });
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) load.long.push([e.startTime, e.duration]);
      }).observe({ type: 'longtask', buffered: true });
    } catch {
      /* not in this browser */
    }
    // The WebGL calls that wait for the driver, timed (those over 20 ms kept, with their start).
    load.waits = [];
    const P = window.WebGL2RenderingContext?.prototype;
    for (const n of ['getProgramInfoLog', 'getShaderInfoLog', 'getProgramParameter', 'getShaderParameter', 'getUniformLocation', 'getActiveUniform', 'getAttribLocation', 'getError', 'readPixels', 'finish', 'getBufferSubData', 'clientWaitSync']) {
      const f = P?.[n];
      if (typeof f !== 'function') continue;
      P[n] = function (...a) {
        const t = performance.now();
        const r = f.apply(this, a);
        const ms = performance.now() - t;
        if (ms > 20) load.waits.push([t, ms, n]);
        return r;
      };
    }
    let last = 0;
    const tick = (t) => {
      if (last && t - last > 50) load.gaps.push([last, t - last]);
      last = t;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
  await h.page.reload({ waitUntil: 'load' });
  // As soon as the shell exists (its hooks are installed in its constructor), so the profile covers the menu's first frames.
  await h.page.waitForFunction(() => typeof window.__sandbox?.state === 'function', null, { timeout: 900000, polling: 10 });
  await cdp.send('Profiler.start');
  // The page's clock when the profile began, to place its samples on the page's clock.
  const pageAtStart = await h.page.evaluate(() => performance.now());
  await h.page.waitForFunction(() => window.__sandbox.playable === true, null, { timeout: 900000 });
  await h.wait(3000);
  const { profile } = await cdp.send('Profiler.stop');
  const r = await h.page.evaluate(() => {
    const s = window.__sandbox.stats();
    const nav = performance.getEntriesByType('navigation')[0];
    return {
      menuAt: window.__sandbox.info.menuAt,
      playableAt: window.__sandbox.info.playableAt,
      domContentLoaded: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      load: s.world?.load,
      spawn: s.world?.spawn,
      heapMB: s.heapMB,
      gpuMB: s.world?.gpuMB,
      long: window.__load.long,
      gaps: window.__load.gaps,
      waits: window.__load.waits,
      // When the world began, in the page's clock: its stages are timed from it.
      worldOrigin: typeof window.__sandbox.app.world?.since === 'function' ? performance.now() - window.__sandbox.app.world.since() : null,
    };
  });
  h.log(`menu at ${Math.round(r.menuAt)} ms, playable at ${Math.round(r.playableAt)} ms (since navigation), DOM ready at ${r.domContentLoaded} ms`);
  h.log(`stages (ms since the world began): ${JSON.stringify(r.load)}`);
  h.log(`spawn ${JSON.stringify(r.spawn)}, JS heap ${r.heapMB} MB, GPU ~${r.gpuMB} MB`);
  const after = r.long.filter(([t]) => t >= r.menuAt - 1).sort((a, b) => b[1] - a[1]);
  h.log(`long tasks after the menu showed (start ms, length ms), longest first: ${JSON.stringify(after.slice(0, 12).map(([t, d]) => [Math.round(t), Math.round(d)]))}`);
  h.log(`long tasks over 100 ms after the menu: ${after.filter(([, d]) => d > 100).length}; total ${Math.round(after.reduce((s, [, d]) => s + d, 0))} ms`);
  // Each long task's waits on the driver (synchronous WebGL calls inside it).
  const waitIn = ([t, d]) => r.waits.filter(([w]) => w >= t && w < t + d).reduce((s, [, ms]) => s + ms, 0);
  h.log(`of which waiting on the driver: ${Math.round(after.reduce((s, x) => s + waitIn(x), 0))} ms; longest tasks less those waits (ms): ${JSON.stringify(after.map((x) => Math.round(x[1] - waitIn(x))).sort((a, b) => b - a).slice(0, 8))}`);
  // The tasks with the most of their own work, with when the world's stages ended (same clock).
  const own = after.map(([t, d]) => [Math.round(t), Math.round(d), Math.round(d - waitIn([t, d]))]).sort((a, b) => b[2] - a[2]);
  h.log(`long tasks by own work (start, length, own ms): ${JSON.stringify(own.slice(0, 6))}`);
  // What the three with the most own work ran (self time by function, from the CPU profile).
  {
    const byId = new Map(profile.nodes.map((n) => [n.id, n]));
    const times = [];
    let at = 0;
    for (let i = 0; i < profile.samples.length; i++) times.push((at += profile.timeDeltas[i] ?? 0));
    const t0 = pageAtStart - times[0] / 1000;
    for (const [start, len] of own.slice(0, 3)) {
      const self = new Map();
      for (let i = 0; i < profile.samples.length; i++) {
        const t = t0 + times[i] / 1000;
        if (t < start || t > start + len) continue;
        const f = byId.get(profile.samples[i]).callFrame;
        const k = await original(f);
        self.set(k, (self.get(k) ?? 0) + (profile.timeDeltas[i] ?? 0) / 1000);
      }
      const top = [...self].sort((a, b) => b[1] - a[1]).slice(0, 6);
      h.log(`  task at ${start} (${len} ms): ${top.map(([k, v]) => `${k} ${Math.round(v)}`).join(' | ')}`);
    }
  }
  if (r.worldOrigin !== null && r.load) {
    const marks = Object.entries(r.load)
      .filter(([k, v]) => k.endsWith('At') && typeof v === 'number')
      .map(([k, v]) => `${k} ${Math.round(r.worldOrigin + v)}`);
    h.log(`world stages done at (page clock, ms): ${marks.join(', ')}`);
  }
  const kinds = new Map();
  for (const [t, ms, n] of r.waits) if (t >= r.menuAt) kinds.set(n, (kinds.get(n) ?? 0) + ms);
  h.log(`driver waits after the menu by call (ms): ${JSON.stringify(Object.fromEntries([...kinds].map(([k, v]) => [k, Math.round(v)])))}`);
  const gaps = r.gaps.filter(([t]) => t >= r.menuAt).sort((a, b) => b[1] - a[1]);
  h.log(`frame gaps over 50 ms after the menu (start, length): ${JSON.stringify(gaps.slice(0, 8).map(([t, d]) => [Math.round(t), Math.round(d)]))}`);
  // Main-thread JS by function (self time) between the menu and three seconds after playable.
  const self = new Map();
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const dt = profile.timeDeltas;
  for (let i = 0; i < profile.samples.length; i++) {
    const n = byId.get(profile.samples[i]);
    const f = n.callFrame;
    if (f.functionName === '(idle)' || f.functionName === '(program)' || f.functionName === '(garbage collector)') {
      const k = f.functionName;
      self.set(k, (self.get(k) ?? 0) + (dt[i] ?? 0) / 1000);
      continue;
    }
    const k = `${f.functionName || '(anonymous)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}`;
    self.set(k, (self.get(k) ?? 0) + (dt[i] ?? 0) / 1000);
  }
  const top = [...self].sort((a, b) => b[1] - a[1]).slice(0, 15);
  h.log(`main thread self time (ms), menu → playable + 3 s: ${top.map(([k, v]) => `${k} ${Math.round(v)}`).join(' | ')}`);
}
