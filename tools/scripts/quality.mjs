// Quality tiers, dynamic resolution and frame pacing in the real game (DESIGN §12.4, §15.7; PLAN M5):
//
//   node tools/shoot.mjs game --touch --no-shot --script tools/scripts/quality.mjs   (a phone: Auto starts on Medium)
//   node tools/shoot.mjs game --no-shot --script tools/scripts/quality.mjs           (a desktop: Auto starts on High)
//
// 1. Auto's starting tier for the device the browser says it is.
// 2. Auto under load. The adapter ignores frames over 0.25 s (hitches say nothing) and software
//    rendering is slower than that, so the real loop cannot exercise it here: instead the app's
//    frame() is driven by hand on a virtual clock (the page's performance.now replaced, the frame's
//    work stubbed out), with frame times from a model: (a) a GPU-bound scene that a lower resolution
//    brings back to 60 fps: the ratio steps down and holds, no tier drops; (b) one too slow even at
//    the lowest ratio: the ratio goes to its floor, then the tier drops; (c) a CPU-bound one (CDP's
//    CPU throttling, or iOS Low Power Mode's 30 Hz): a lower resolution does not help, so the
//    adapter undoes its step and holds, and drops no tier.
// 3. The four tiers switched live in Settings, three times round, in play: no reload, no new shader
//    programs (every tier shares them), no growth in geometries, textures or the JS heap, and the
//    longest frame of each switch (the GPU drained before each frame: software rendering's
//    back-pressure is not the main thread's). After every switch, and then after a step of the
//    resolution, a rotation of the screen, and the graphics context lost and given back (iOS does that
//    when memory is short), the first frame is looked at: how light it is on average (0 is black), and
//    what the GPU complains of (0: nothing).
//    And after each of the changes that can come in the middle of play (a step of the resolution, another tier, a
//    container of another size) the canvas is read at the very end of the frame it came in, as the browser takes it:
//    a canvas that is resized after it was drawn is black for that frame.
// 4. Frame pacing: the real loop at the menu for a few seconds with the world's drawing left out, so
//    frames keep up with the display. The game time each frame advanced as the app takes it now
//    (whole refresh intervals from requestAnimationFrame's timestamps, app/framePacer.ts) and as it
//    took it before (performance.now() deltas in the frame callback): their spread, and how far each
//    lies from a whole number of intervals.
export async function run(h) {
  await h.page.waitForFunction(() => window.__sandbox.playable === true, null, { timeout: 600000 });
  const start = await h.page.evaluate(() => {
    window.__qualityMarker = Math.random();
    const app = window.__sandbox.app;
    return { level: app.quality.level, tier: app.quality.quality.tier, adaptive: app.quality.adaptive, pixelRatio: app.renderer.getPixelRatio(), range: app.quality.range, ua: navigator.userAgent.includes('iPhone') ? 'iPhone' : 'desktop' };
  });
  h.log(`1. Auto starts: ${JSON.stringify(start)}`);

  // --- 4. Frame pacing (first, while nothing else has disturbed the loop) ----------------------
  const pacing = await h.page.evaluate(async () => {
    const app = window.__sandbox.app;
    const r = app.renderer;
    const world = app.world;
    // The software GPU's backlog first: frames come again only once it has drawn what is queued.
    r.setAnimationLoop(null);
    r.getContext().finish();
    await new Promise((res) => {
      let steady = 0;
      let prev = 0;
      const t0 = performance.now();
      const tick = (t) => {
        steady = prev && t - prev < 25 ? steady + 1 : 0;
        prev = t;
        if (steady >= 30 || performance.now() - t0 > 180000) res();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    world.render = () => {};
    const before = [];
    const after = [];
    let lastNow = 0;
    const frame = app.frame;
    const step = app.step;
    app.frame = function (time) {
      const now = performance.now();
      if (lastNow) before.push((now - lastNow) / 1000);
      lastNow = now;
      return frame.call(this, time);
    };
    app.step = function (dt, now) {
      after.push(dt);
      return step.call(this, dt, now);
    };
    app.last = performance.now();
    r.setAnimationLoop((time) => app.frame(time));
    await new Promise((res) => setTimeout(res, 5000));
    delete app.frame;
    delete app.step;
    delete world.render;
    const interval = app.pacer.interval;
    const describe = (xs) => {
      const s = xs.slice(10);
      if (s.length === 0) return { frames: 0 };
      const mean = s.reduce((a, b) => a + b, 0) / s.length;
      const sd = Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / s.length);
      const off = s.map((x) => Math.abs(x - Math.max(1, Math.round(x / interval)) * interval));
      const ms = (x) => +(x * 1000).toFixed(3);
      return { frames: s.length, meanMs: ms(mean), sdMs: ms(sd), offWholeMeanMs: ms(off.reduce((a, b) => a + b, 0) / off.length), offWholeMaxMs: ms(Math.max(...off)), within01ms: +(off.filter((x) => x < 1e-4).length / off.length).toFixed(3) };
    };
    return { intervalMs: +(interval * 1000).toFixed(4), before: describe(before), after: describe(after) };
  });
  h.log(`4. frame pacing, measured interval ${pacing.intervalMs} ms:`);
  h.log(`   before (performance.now() deltas): ${JSON.stringify(pacing.before)}`);
  h.log(`   after (whole refreshes):          ${JSON.stringify(pacing.after)}`);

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
            if (n % 30 === 0) await new Promise((res) => setTimeout(res, 0));
          }
        } finally {
          performance.now = realNow;
          delete app.step;
          app.last = realNow();
          r.setAnimationLoop((time) => app.frame(time));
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

  // --- 3. Live switches, three times round --------------------------------------------------------------
  const switches = await h.page.evaluate(async () => {
    const sb = window.__sandbox;
    const app = sb.app;
    const r = app.renderer;
    const gl = r.getContext();
    // (A new game opens with the commercial; this one has seen it.)
    if (app.story) app.story.host.progress.opened = true;
    if (app.state === 'menu') sb.play();
    const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
    const snapshot = () => ({ programs: r.info.programs?.length ?? 0, geometries: r.info.memory.geometries, textures: r.info.memory.textures, heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null });
    const out = [];
    // The picture as it was just drawn, in 49 places.
    const px = new Uint8Array(4);
    const look = () => {
      app.step(1 / 60, performance.now());
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      let sum = 0;
      for (let y = 1; y < 8; y++) {
        for (let x = 1; x < 8; x++) {
          gl.readPixels((w * x) >> 3, (h * y) >> 3, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          sum += px[0] + px[1] + px[2];
        }
      }
      return { size: `${w}x${h}`, light: Math.round(sum / 147), error: gl.getError() };
    };
    r.setAnimationLoop(null);
    try {
      // Through the dive at once (its 2.8 s).
      for (let i = 0; i < 4 && app.state === 'dive'; i++) {
        app.stateTime = 2.8;
        app.step(1 / 60, performance.now());
      }
      // Down among the buildings: over the clouds a frame is put together in another order.
      sb.teleportNear(40, 60);
      for (let i = 0; i < 40; i++) app.step(1 / 60, performance.now());
      const round = ['low', 'medium', 'high', 'ultra'];
      for (const tier of [...round, ...round, ...round]) {
        gl.finish();
        const before = snapshot();
        const t0 = performance.now();
        sb.settings({ quality: tier });
        const settingsMs = performance.now() - t0;
        const first = look();
        let worst = 0;
        let frames = 0;
        for (let i = 0; i < 6; i++) {
          gl.finish();
          const f0 = performance.now();
          app.step(1 / 60, performance.now());
          worst = Math.max(worst, performance.now() - f0);
          frames++;
          await sleep(10);
        }
        out.push({ tier, settingsMs: Math.round(settingsMs), frames, worstFrameMs: Math.round(worst), applied: app.world.quality.tier === tier, first, before, after: snapshot() });
      }
      // A step of the resolution as Auto takes it, and a screen turned on its side and back.
      const box = app.container.style, resized = {};
      const { ratio } = app.view;
      app.view.draw(ratio * 0.7);
      resized['a lower resolution'] = look();
      app.view.draw(ratio);
      box.width = `${app.container.clientHeight}px`;
      app.view.look();
      resized['another shape'] = look();
      box.width = '';
      app.view.look();
      resized['back again'] = look();
      // The same in the middle of a frame of the real loop, and what the browser is left with at the end of it.
      const left = () => {
        const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
        const row = new Uint8Array(w * 4);
        let light = 0;
        for (const y of [0.25, 0.5, 0.75]) {
          gl.readPixels(0, Math.floor(h * y), w, 1, gl.RGBA, gl.UNSIGNED_BYTE, row);
          for (let i = 0; i < row.length; i += 4) light += (row[i] + row[i + 1] + row[i + 2]) / 3;
        }
        return { size: `${w}x${h}`, light: Math.round(light / (3 * w)), error: gl.getError() };
      };
      const { quality } = app;
      const inFrame = async (name, change, step = null) => {
        let seen = null;
        quality.frame = () => {
          if (step) quality.dyn.pixelRatio *= 0.8;
          return step;
        };
        // (The loop has stood still: this is not the moment for the app to look at the container by itself.)
        app.last = performance.now();
        app.fitIn = 60;
        await new Promise((done) => {
          // Told after the app's own observer of the same box: the last to see the canvas before it is shown.
          const observer = new ResizeObserver(() => { seen = left(); });
          observer.observe(app.container);
          requestAnimationFrame(() => requestAnimationFrame((time) => {
            change?.();
            app.frame(time);
            seen = left();
            setTimeout(() => {
              observer.disconnect();
              done();
            }, 100);
          }));
        });
        resized[`in the frame of ${name}`] = seen;
      };
      sb.settings({ quality: 'auto' });
      look();
      try {
        await inFrame('a step of the resolution', null, 'resize');
        await inFrame('another tier', null, 'tier');
        await inFrame('a container of another size', () => { box.width = '80%'; });
        await inFrame('the one after that', null);
      } finally {
        delete quality.frame;
        box.width = '';
        app.view.look();
      }
      look();
      const lose = gl.getExtension('WEBGL_lose_context');
      const on = (name) => new Promise((res) => r.domElement.addEventListener(name, () => setTimeout(res, 0), { once: true }));
      const lost = on('webglcontextlost'), restored = on('webglcontextrestored');
      lose.loseContext();
      await lost;
      lose.restoreContext();
      await restored;
      resized['the context lost and restored'] = look();
      resized['the frame after that'] = look();
      return { out, resized, reloaded: window.__qualityMarker === undefined };
    } finally {
      app.last = performance.now();
      r.setAnimationLoop((time) => app.frame(time));
    }
  });
  h.log(`3. live switches (no reload: ${!switches.reloaded}):`);
  for (const s of switches.out) h.log(`   -> ${s.tier}: applied ${s.applied}, Settings call ${s.settingsMs} ms, longest of the next ${s.frames} frames ${s.worstFrameMs} ms; programs ${s.before.programs} -> ${s.after.programs}, geometries ${s.before.geometries} -> ${s.after.geometries}, textures ${s.before.textures} -> ${s.after.textures}, heap ${s.before.heapMB} -> ${s.after.heapMB} MB; the first picture ${s.first.size}, light ${s.first.light}, GL error ${s.first.error}`);
  for (const [name, s] of Object.entries(switches.resized)) h.log(`   ${name}: ${s.size}, light ${s.light}, GL error ${s.error}`);
}
