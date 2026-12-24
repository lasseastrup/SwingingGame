/**
 * Looks for pixels that are not a number, endless, or far below nothing or above anything that shines,
 * in every picture a frame is made of, and says which pass and which object they come from:
 *
 *   PLACES=menu,street,shore LOOKS=clear,rain node tools/shoot.mjs game --init tools/device/strictGl.js \
 *     --size 640x360 --dpr 1 --no-shot --query quality=medium --script tools/scripts/invalid.mjs
 *
 * PLACES are names below, LOOKS names of weathers and hours; every pair is drawn FRAMES times with the
 * camera turning. (`garage` is the garage, where the car tries on everything there is, whatever the look;
 * `trees` the thickest wood of the planet, which the car is driven through, crowns and all.)
 * MISSION=pizza (DONE=arms,…, FOR=120, EVERY=1) has the story's robot play that mission
 * instead and looks at a frame of it every so many seconds: at all of them, with EVERY=0.0667 FPS=15.
 * (`begin` is the commercial and what follows, `street:queue` something that goes on in the street.)
 * Without `strictGl.js` it finds only what this renderer gets wrong by itself.
 *
 * SPOIL=1 tries it out first: a pixel that is not a number is put into the finished scene, as a real card would
 * leave it there, then an endless one, and one far below nothing and one far above everything; each time the
 * light of the whole picture should stay what it was. And something gets a place that is no place, which should
 * be found (with `&vertices=1` as a pixel, without it as a matrix that was sent).
 */
export async function run(h) {
  await h.page.waitForFunction(() => window.__sandbox?.playable === true, null, { timeout: 240000 });
  await h.page.evaluate(install);
  const n = (k, d) => Number(process.env[k] ?? d);
  const sb = (fn, ...a) => h.sandbox(fn, ...a);
  await sb('settings', { tutorialDone: true, timeOfDay: process.env.TOD || 'golden' });
  if (process.env.MISSION) {
    const id = process.env.MISSION;
    await sb('gameClock');
    const done = (process.env.DONE || '').split(',').filter(Boolean);
    if (id === 'begin') await sb('play');
    else if (id.startsWith('street:')) await sb('moment', id.slice(7), done);
    else await sb('mission', id, done);
    await sb('robot', true, { pace: 1.5 });
    const every = n('EVERY', 1);
    let last = '';
    for (let at = 0; at < n('FOR', 120); at += every) {
      await sb('ff', every, n('FPS', 30), true);
      const st = await sb('storyState');
      const where = `${id} at ${at.toFixed(0)} s (${st.held ? 'scene' : 'play'} “${st.objective ?? ''}”)`;
      last = await report(h, where, last);
      if (!st.mission && st.done.includes(id)) break;
    }
  } else {
    if (process.env.SPOIL) {
      for (const line of await h.page.evaluate(spoil)) h.log(line);
      await report(h, 'spoilt on purpose');
      await h.page.evaluate(() => void window.__strictGl?.sent.clear());
    }
    await h.page.evaluate(() => {
      const { app } = window.__sandbox;
      if (app.story) app.story.host.progress.opened = true;
      app.garageReady = true;
      app.renderer.setAnimationLoop(null);
    });
    const places = (process.env.PLACES || 'menu,street,shore').split(',');
    if (places.includes('menu')) {
      for (const look of (process.env.LOOKS || 'clear').split(',')) {
        await h.page.evaluate(views, { place: 'menu', look, frames: n('FRAMES', 12) });
        await report(h, `menu, ${look}`);
      }
    }
    if (places.includes('garage')) {
      await h.page.evaluate(() => void (window.__sandbox.app.garageReady = false));
      await h.page.evaluate(() => window.__sandbox.app.desk.openGarage());
      await sb('ff', 1.2, 30, true);
      await report(h, 'garage');
      const things = await h.page.evaluate(() => window.__sandbox.app.career.garage((x) => x).entries.map(({ item }) => [item.slot, item.id]));
      const only = process.env.THINGS?.split(',');
      if (only) things.splice(0, things.length, ...things.filter(([slot, id]) => only.includes(`${slot}:${id}`)));
      for (const [slot, id] of things) {
        await h.page.evaluate(([slot, id]) => window.__sandbox.app.desk.preview(slot, id), [slot, id]);
        await sb('ff', n('FRAMES', 12) / 10, 10, true);
        await report(h, `garage, ${slot} ${id}`);
      }
      h.log(`tried on in the garage: ${things.length}`);
      await h.page.evaluate(() => window.__sandbox.app.desk.closeGarage());
    }
    if (places.some((p) => p !== 'menu' && p !== 'garage')) {
      await sb('play');
      await sb('ff', 3.2, 30, false);
      for (const place of places) {
        if (place === 'menu' || place === 'garage') continue;
        for (const look of (process.env.LOOKS || 'clear').split(',')) {
          if (place === 'trees') {
            // (With the story told, or it comes to fetch the car; and the weather is set with a picture of some place.)
            await sb('moment', 'queue', 'arms,pizza,hat,legs,ticket,cow,disguise,friends,moon,nana'.split(','));
            await h.page.evaluate(views, { place: 'hills', look, frames: 1 });
            const leaves = await h.page.evaluate(wood, n('FRAMES', 12));
            await report(h, `trees, ${look}`);
            h.log(`trees, ${look}: driven through ${leaves} crowns`);
            continue;
          }
          await h.page.evaluate(views, { place, look, frames: n('FRAMES', 12) });
          await report(h, `${place}, ${look}`);
        }
      }
    }
  }
  for (const line of await h.page.evaluate(() => [...(window.__strictGl?.sent ?? [])].map(([k, v]) => `sent: ${k}, ${v.times} times: ${v.value} | ${v.from}`))) h.log(line);
  h.log(JSON.stringify(await h.page.evaluate(() => ({ frames: window.__invalid.frames, pixels: window.__invalid.total, strict: !!window.__strictGl, brightest: window.__invalid.brightest }))));
}

async function report(h, where, last = '') {
  const found = await h.page.evaluate(() => {
    window.__invalid.counted = 0;
    return window.__invalid.found.splice(0);
  });
  if (found.length === 0) return last;
  const lines = new Map();
  for (const f of found) {
    const key = `${f.pass}: ${f.who}`;
    const l = lines.get(key) ?? { pixels: 0, frames: 0, at: f.at };
    l.pixels += f.count;
    l.frames++;
    lines.set(key, l);
  }
  const text = [...lines].map(([k, l]) => `${k} (${l.pixels} pixels in ${l.frames} frames, one at ${l.at})`).join('\n        ');
  if (text !== last) h.log(`${where}\n        ${text}`);
  return text;
}

/** In the page: every picture is read right after the pass that drew it. */
function install() {
  const { app } = window.__sandbox;
  const r = app.renderer;
  const state = (window.__invalid = { found: [], frames: 0, total: 0, brightest: 0, counted: 0 });
  const buffers = new Map();
  const HALF = 1016;
  const read = (rt, x = 0, y = 0, w = rt.width, h = rt.height) => {
    const n = w * h * 4;
    const px = buffers.get(n) ?? new Uint16Array(n);
    buffers.set(n, px);
    r.readRenderTargetPixels(rt, x, y, w, h, px);
    return px;
  };
  // As halves: a twentieth below nothing, and two thousand times white.
  const LOW = 0x8000 + 0x2a66, HIGH = 0x67d0;
  const real = (v) => {
    const e = (v >> 10) & 31, f = v & 1023;
    if (e === 31) return f ? 'NaN' : v & 0x8000 ? '-Inf' : 'Inf';
    return ((v & 0x8000 ? -1 : 1) * (e === 0 ? f / 1024 / 16384 : (1 + f / 1024) * 2 ** (e - 15))).toPrecision(3);
  };
  const wrong = (v) => (v & 0x8000 ? v > LOW : v > HIGH);
  /** How many pixels of it are bad, where the first of them is, and what it holds. */
  const bad = (rt, bright) => {
    if (rt.texture.type !== HALF || rt.width < 2) return null;
    const px = read(rt);
    let count = 0, first = -1;
    for (let i = 0; i < px.length; i++) {
      const v = px[i];
      if (wrong(v)) {
        if (first < 0) first = i >> 2;
        count++;
        i |= 3;
      } else if (bright && (v & 0x8000) === 0 && v > state.brightest && (i & 3) !== 3) state.brightest = v;
    }
    return count ? { count, x: first % rt.width, y: Math.floor(first / rt.width), holds: [...px.slice(first * 4, first * 4 + 4)].map(real).join(' ') } : null;
  };
  /** Which materials they come from: the scene once more, one material at a time. */
  const census = (scene, camera, rt) => {
    const groups = new Map();
    scene.traverseVisible((o) => {
      if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite) || !o.layers.test(camera.layers)) return;
      const key = name(o);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(o);
    });
    const all = [...groups.values()].flat(), masks = all.map((o) => o.layers.mask);
    const out = [];
    try {
      for (const [key, list] of groups) {
        all.forEach((o) => (o.layers.mask = 0));
        list.forEach((o) => (o.layers.mask = masks[all.indexOf(o)]));
        r.setRenderTarget(rt);
        r.clear(true, true, false);
        r.render(scene, camera);
        const b = bad(rt, false);
        if (b) out.push({ who: key, ...b });
      }
    } finally {
      all.forEach((o, i) => (o.layers.mask = masks[i]));
      r.setRenderTarget(rt);
      r.clear(true, true, false);
      r.render(scene, camera);
    }
    return out.length ? out : [{ who: 'only when all are drawn', ...bad(rt, false) }];
  };
  const name = (o) => {
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    return m?.name || o.name || m?.type;
  };
  const planet = app.world.planet;
  const hook = () => {
    const { chain } = planet;
    if (!chain || chain.__watched) return;
    chain.__watched = true;
    const targets = { clouds: 'cloudRT', scene: 'scene', wet: 'wetRT', composite: 'pictureRT', bokeh: 'softRT' };
    let spoilt = false;
    chain.onPass = (pass) => {
      if (pass === 'film') {
        state.frames++;
        spoilt = false;
        return;
      }
      const rt = chain[targets[pass]];
      if (!rt || (spoilt && pass !== 'scene' && pass !== 'clouds')) return;
      const b = bad(rt, pass === 'scene');
      if (!b) return;
      spoilt = true;
      state.total += b.count;
      // (A census takes a picture for every material: three of a place tell enough.)
      const sources = pass === 'scene' && state.counted++ < 3 ? census(planet.scene, app.camera, rt) : [{ who: pass === 'scene' ? 'not looked into' : 'the pass itself', ...b }];
      for (const s of sources) state.found.push({ pass, who: s.who, count: s.count, at: `${s.x},${s.y}: ${s.holds}` });
    };
  };
  hook();
  const render = planet.render;
  planet.render = function (...a) {
    hook();
    return render.apply(this, a);
  };
  // The sets have a small chain of their own.
  const { studio } = app;
  if (studio) {
    const draw = studio.render;
    studio.render = function (...a) {
      draw.apply(this, a);
      const p = this.picture;
      state.frames++;
      for (const key of ['scene', 'picture']) {
        const b = bad(p[key], false);
        if (!b) continue;
        state.total += b.count;
        const sources = key === 'scene' && state.counted++ < 3 ? census(this.world, this.camera.camera, p.scene) : [{ who: 'the pass itself', ...b }];
        for (const s of sources) state.found.push({ pass: `studio ${key}`, who: s.who, count: s.count, at: `${s.x},${s.y}: ${s.holds}` });
        break;
      }
    };
  }
}

/** In the page: one thing after the other spoilt, and what becomes of the picture. */
function spoil() {
  const { app } = window.__sandbox;
  app.garageReady = true;
  app.renderer.setAnimationLoop(null);
  const r = app.renderer, gl = r.getContext(), { chain, scene } = app.world.planet, lines = [];
  const row = new Uint8Array(4 * gl.drawingBufferWidth * gl.drawingBufferHeight);
  let put = null;
  const own = chain.onPass;
  chain.onPass = (pass) => {
    own?.(pass);
    if (pass !== 'scene' || put === null) return;
    // Straight into the texture that the scene was resolved into.
    const { width, height, texture } = chain.scene, before = gl.getParameter(gl.TEXTURE_BINDING_2D);
    gl.bindTexture(gl.TEXTURE_2D, r.properties.get(texture).__webglTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, Math.round(width * 0.7), Math.round(height * 0.55), 1, 1, gl.RGBA, gl.HALF_FLOAT, new Uint16Array([put, put, put, 0x3c00]));
    gl.bindTexture(gl.TEXTURE_2D, before);
  };
  const light = () => {
    app.step(0, performance.now());
    r.setRenderTarget(null);
    gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, row);
    let sum = 0, black = 0;
    for (let i = 0; i < row.length; i += 4) {
      const l = row[i] + row[i + 1] + row[i + 2];
      sum += l / 3;
      if (l === 0) black++;
    }
    return `light ${((4 * sum) / row.length).toFixed(1)}, ${((400 * black) / row.length).toFixed(1)}% black`;
  };
  light();
  lines.push(`the picture: ${light()}`);
  for (const [name, half] of [['not a number', 0x7e00], ['endless', 0x7c00], ['far below nothing', 0xfbff], ['far above everything', 0x7bff]]) {
    put = half;
    lines.push(`with one pixel ${name}: ${light()}`);
  }
  put = null;
  chain.onPass = own;
  let lost = null;
  scene.traverseVisible((o) => {
    if (o.isMesh && !o.isInstancedMesh && o.frustumCulled && o.layers.test(app.camera.layers)) lost ??= o;
  });
  const before = lost.onBeforeRender, matrix = lost.matrixWorld.clone(), culled = lost.frustumCulled;
  lost.frustumCulled = false;
  lost.onBeforeRender = () => void (lost.matrixWorld.elements[12] = NaN);
  light();
  lost.onBeforeRender = before;
  lost.matrixWorld.copy(matrix);
  lost.frustumCulled = culled;
  const sent = [...(window.__strictGl?.sent ?? [])].map(([k]) => k);
  lines.push(`with ${lost.material?.name || lost.name || 'a mesh'} nowhere: ${sent.length ? `sent ${sent.join(', ')}` : 'nobody was told'}`);
  return lines;
}

/** In the page: on wheels into the thickest wood there is, a tenth of a second from picture to picture. Returns how many crowns it went into. */
function wood(frames) {
  const { app, teleport, stick, ff } = window.__sandbox;
  const all = app.playable.crowns, near = new Int32Array(48);
  let most = 0, m = null;
  for (let i = all.inCity; i < all.count; i++) {
    const at = all.middle(i, { x: 0, y: 0, z: 0 }), n = all.near(at, 20, near);
    if (n > most) (most = n), (m = at);
  }
  const r = Math.hypot(m.x, m.y, m.z), across = Math.hypot(m.x, m.z);
  // East, whatever that is good for here.
  const way = [m.z / across, 0, -m.x / across], up = [m.x / r, m.y / r, m.z / r];
  teleport([m.x, m.y, m.z].map((k, j) => k - 40 * way[j] + 3 * up[j]), way);
  stick(0, 1);
  ff(1.5, 30, false);
  let crowns = 0;
  for (let i = 0; i < frames; i++) {
    app.eventLog.length = 0;
    ff(0.1, 30, true);
    crowns += app.eventLog.filter((e) => e.type === 'leaves' && e.what === 'in').length;
  }
  stick(0, 0);
  return crowns;
}

/** In the page: `frames` pictures of a place in some weather, looking about. */
async function views({ place, look, frames }) {
  const { app } = window.__sandbox;
  const chart = await import('/src/world/chart.ts');
  const PLACES = {
    // Low down the middle of a street, over the roofs, in the old town, at the shore, right over the water, and straight down.
    street: { x: 40, z: 60, y: 2.4, pitch: 4 },
    air: { x: 30, z: 95, y: 42, pitch: -10 },
    roofs: { x: 90, z: 30, y: 118, pitch: -18 },
    oldtown: { x: 262, z: 150, y: 3, pitch: 8 },
    shore: { x: -420, z: 60, y: 6, pitch: -6 },
    water: { x: -520, z: 80, y: 1.4, pitch: -30 },
    down: { x: 20, z: 70, y: 95, pitch: -88 },
    sea: { x: -560, z: 100, y: 60, pitch: -89 },
    clouds: { x: 60, z: 60, y: 260, pitch: -10 },
    above: { x: 60, z: 60, y: 420, pitch: -35 },
    zenith: { x: 60, z: 60, y: 140, pitch: 80 },
    hills: { x: 320, z: -420, y: 14, pitch: -8 },
  };
  const LOOKS = {
    clear: { hour: null, rain: 0, wet: 0, snow: 0, fog: 0 },
    noon: { hour: 12.5, rain: 0, wet: 0, snow: 0, fog: 0 },
    dusk: { hour: 20.4, rain: 0, wet: 0, snow: 0, fog: 0 },
    night: { hour: 23.5, rain: 0, wet: 0, snow: 0, fog: 0 },
    dawn: { hour: 5.6, rain: 0, wet: 0, snow: 0, fog: 0.4 },
    rain: { hour: 21.5, rain: 1, wet: 1, snow: 0, fog: 0 },
    shower: { hour: 15, rain: 0.5, wet: 0.9, snow: 0, fog: 0 },
    snow: { hour: 13, rain: 0, wet: 0, snow: 1, fog: 0.2 },
    fog: { hour: 8, rain: 0, wet: 0.3, snow: 0, fog: 1 },
  };
  const w = app.world;
  const { hour, ...rest } = LOOKS[look];
  Object.assign(w.look, rest, { hour, snap: true });
  if (place === 'menu') {
    for (let i = 0; i < frames; i++) {
      app.time += 9.7;
      app.step(1 / 60, performance.now());
      w.look.snap = false;
    }
    return;
  }
  const at = PLACES[place];
  const f = chart.frameAt(at.x, at.z, chart.newFrame());
  const own = app.lens;
  let turn = 0;
  app.lens = (pose) => {
    const p = chart.chartToLocal(at.x, at.y, at.z, { x: 0, y: 0, z: 0 });
    const a = turn, up = (at.pitch * Math.PI) / 180;
    const dir = ['x', 'y', 'z'].map((k) => (Math.sin(a) * f.east[k] - Math.cos(a) * f.south[k]) * Math.cos(up) + f.up[k] * Math.sin(up));
    pose.position.set?.(p.x, p.y, p.z) ?? Object.assign(pose.position, p);
    const to = { x: p.x + dir[0] * 20, y: p.y + dir[1] * 20, z: p.z + dir[2] * 20 };
    pose.target.set?.(to.x, to.y, to.z) ?? Object.assign(pose.target, to);
    const top = Math.abs(at.pitch) > 80 ? f.south : f.up;
    pose.up.set?.(top.x, top.y, top.z) ?? Object.assign(pose.up, { x: top.x, y: top.y, z: top.z });
  };
  for (let i = 0; i < frames; i++) {
    turn = (i * 2 * Math.PI) / frames + 0.1;
    app.step(1 / 60, performance.now());
    w.look.snap = false;
  }
  app.lens = own;
}
