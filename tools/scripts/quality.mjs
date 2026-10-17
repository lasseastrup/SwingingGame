// Quality tiers and dynamic resolution in the real game (DESIGN §12.4, §15.7; PLAN M5):
//
//   node tools/shoot.mjs game --touch --no-shot --script tools/scripts/quality.mjs   (a phone: Auto starts on Medium)
//   node tools/shoot.mjs game --no-shot --script tools/scripts/quality.mjs           (a desktop: Auto starts on High)
//
// 1. Auto's starting tier for the device the browser says it is.
// 2. Auto under load. The adapter ignores frames over 0.25 s (hitches say nothing) and software
//    rendering is slower than that, so the real loop cannot exercise it here: instead the app's
//    frame() is driven by hand on a virtual clock (the page's performance.now replaced, the render
//    step stubbed out), with frame times from a model: (a) a GPU-bound scene that a lower resolution
//    brings back to 60 fps: the ratio steps down and holds, no tier drops; (b) one too slow even at
//    the lowest ratio: the ratio goes to its floor, then the tier drops; (c) a CPU-bound one (CDP's
//    CPU throttling, or iOS Low Power Mode's 30 Hz): a lower resolution does not help, so the
//    adapter undoes its step and holds, and drops no tier.
// 3. Low, Medium and High switched live in Settings, twice round, in play: no reload, no new shader
//    programs after the first round (every tier shares them), no growth in geometries, textures or
//    the JS heap, and the longest frame of each switch.
export async function run(h) {
  await h.page.waitForFunction(() => window.__sandbox.playable === true, null, { timeout: 240000 });
  const start = await h.page.evaluate(() => {
    window.__qualityMarker = Math.random();
    const app = window.__sandbox.app;
    return { level: app.quality.level, tier: app.quality.quality.tier, adaptive: app.quality.adaptive, pixelRatio: app.renderer.getPixelRatio(), range: app.quality.range, ua: navigator.userAgent.includes('iPhone') ? 'iPhone' : 'desktop' };
  });
  h.log(`1. Auto starts: ${JSON.stringify(start)}`);

  // --- 2. Auto under load, on a virtual clock ----------------------------------------------------
  // Frame time = base + perPixel x (pixel ratio / 1.5)^2: a GPU whose cost falls with the pixels.
  const scenario = async (name, base, perPixel, seconds) =>
    h.page.evaluate(
      async ([name, base, perPixel, seconds]) => {
        const sb = window.__sandbox;
        const app = sb.app;
        const r = app.renderer;
        // Auto afresh: a fixed tier, then Auto again (a new adapter, its history cleared).
        sb.settings({ quality: 'high' });
        sb.settings({ quality: 'auto' });
        r.setAnimationLoop(null);
        const realNow = performance.now.bind(performance);
        const realStep = app.step;
        let clock = realNow();
        performance.now = () => clock;
        app.step = () => {};
        const trace = [`start: ${app.quality.quality.tier} ${r.getPixelRatio().toFixed(2)}`];
        let last = '';
        try {
          app.last = clock;
          for (let t = 0, n = 0; t < seconds; n++) {
            const pr = app.quality.pixelRatio;
            const dt = base + perPixel * (pr / 1.5) ** 2;
            clock += dt * 1000;
            t += dt;
            app.frame();
            const state = `${app.quality.quality.tier} ${r.getPixelRatio().toFixed(2)}`;
            if (state !== last) {
              trace.push(`${t.toFixed(1)} s: ${state} (frames ${(dt * 1000).toFixed(1)} ms)`);
              last = state;
            }
            // Let a tier switch (the world's, after its programs are ready) land.
            if (n % 30 === 0) await new Promise((res) => setTimeout(res, 0));
          }
        } finally {
          performance.now = realNow;
          app.step = realStep;
          app.last = realNow();
          r.setAnimationLoop(() => app.frame());
        }
        await new Promise((res) => setTimeout(res, 50));
        return { name, trace, auto: { ...app.quality.auto, minPixelRatio: +app.quality.auto.minPixelRatio.toFixed(2) }, tier: app.quality.quality.tier, worldTier: app.world.quality.tier };
      },
      [name, base, perPixel, seconds],
    );
  // (a) 40 ms at Medium's top ratio, under 17.5 ms at about 0.8: back to 60 fps.
  h.log(`2a. ${JSON.stringify(await scenario('GPU-bound, fixable by resolution', 0.006, 0.034, 60))}`);
  // (b) over 30 ms even at the lowest ratio: the ratio goes to its floor, then the tier drops.
  h.log(`2b. ${JSON.stringify(await scenario('GPU-bound, too slow at any ratio', 0.028, 0.02, 90))}`);
  // (c) 30 ms whatever the resolution.
  h.log(`2c. ${JSON.stringify(await scenario('CPU-bound (or a 30 Hz display)', 0.03, 0, 60))}`);

  // --- 4. Live switches, twice round --------------------------------------------------------------
  const switches = await h.page.evaluate(async () => {
    const sb = window.__sandbox;
    const app = sb.app;
    const r = app.renderer;
    const gl = r.getContext();
    if (app.state === 'menu') sb.play();
    const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    const snapshot = () => ({ programs: r.info.programs?.length ?? 0, geometries: r.info.memory.geometries, textures: r.info.memory.textures, heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null });
    const out = [];
    r.setAnimationLoop(null);
    try {
      for (const tier of ['low', 'medium', 'high', 'low', 'medium', 'high']) {
        const before = snapshot();
        const t0 = performance.now();
        sb.settings({ quality: tier });
        let worst = 0;
        let frames = 0;
        for (let i = 0; i < 400; i++) {
          gl.finish();
          const f0 = performance.now();
          app.step(1 / 60, performance.now());
          worst = Math.max(worst, performance.now() - f0);
          frames++;
          if (app.world.quality.tier === tier && !app.world.wantQuality && i >= 3) break;
          await sleep(10);
        }
        out.push({ tier, ms: Math.round(performance.now() - t0), frames, worstFrameMs: Math.round(worst), before, after: snapshot() });
      }
    } finally {
      app.last = performance.now();
      r.setAnimationLoop(() => app.frame());
    }
    return { out, reloaded: window.__qualityMarker === undefined };
  });
  h.log(`3. live switches (no reload: ${!switches.reloaded}):`);
  for (const s of switches.out) h.log(`   -> ${s.tier}: ${s.ms} ms over ${s.frames} frames, longest frame ${s.worstFrameMs} ms; programs ${s.before.programs} -> ${s.after.programs}, geometries ${s.before.geometries} -> ${s.after.geometries}, textures ${s.before.textures} -> ${s.after.textures}, heap ${s.before.heapMB} -> ${s.after.heapMB} MB`);
}
