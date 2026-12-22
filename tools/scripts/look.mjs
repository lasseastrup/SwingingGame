/**
 * Fixed views of the picture for `tools/shoot.mjs game`: the camera stands where it is told, the
 * interface is hidden, and every field of the world's look (contracts/look.ts) can be set. The same
 * view before and after a change is the same picture, which the chase camera never gives.
 *
 *   VIEWS="street,roof,sky" TOD=golden \
 *     node tools/shoot.mjs game --size 1280x640 --dpr 1 --no-shot --query quality=high \
 *     --script tools/scripts/look.mjs --out shots/look
 *
 * VIEWS is a comma-separated list of the names below, or LOOKS is a JSON array of shots:
 *   { "name", "view" (a name below) or "at": {...}, "tod", "look": {...}, "quality", "settle" }
 * where `at` is { x, z } chart metres, `y` metres up, `yaw` degrees (0 north, 90 east), `pitch`
 * degrees up, `fov`; or `street: [x, z]` for the middle of the street nearest that point, looking
 * along it (`turn` degrees off); or `orbit: true` for the menu's view.
 * TOD, LOOK (JSON) and QUALITY give the defaults for every shot.
 */
export const VIEWS = {
  // Down a downtown avenue at a driver's height, toward the afternoon sun and away from it.
  street: { street: [40, 60], y: 2.4, pitch: 6, fov: 62 },
  streetEast: { street: [40, 60], y: 2.4, pitch: 6, fov: 62, turn: 180 },
  // Between the towers, where the swinging happens.
  air: { x: 30, z: 95, y: 42, yaw: 335, pitch: -4, fov: 65 },
  // From a high roof across the city, into the light and away from it.
  roofWest: { x: 90, z: 30, y: 118, yaw: 275, pitch: -14, fov: 60 },
  roofEast: { x: -60, z: 40, y: 118, yaw: 95, pitch: -14, fov: 60 },
  // Old town, low, where golden hour is nearly sunset.
  oldtown: { street: [260, 150], y: 3, pitch: 8, fov: 62 },
  // The sky over the city's edge, toward the evening sun and away from it, and overhead.
  sky: { x: 60, z: 60, y: 140, yaw: 280, pitch: 4, fov: 75 },
  skyEast: { x: 60, z: 60, y: 140, yaw: 80, pitch: 4, fov: 75 },
  zenith: { x: 60, z: 60, y: 140, yaw: 280, pitch: 72, fov: 80 },
  // The western shore: beach, water and the sun over it.
  shore: { x: -420, z: 60, y: 6, yaw: 280, pitch: -4, fov: 62 },
  // Down on the streets from a tower's height.
  down: { x: 20, z: 70, y: 95, yaw: 20, pitch: -52, fov: 62 },
  orbit: { orbit: true },
};

export async function run(h) {
  const sb = (fn, ...a) => h.sandbox(fn, ...a);
  await h.page.waitForFunction(() => window.__sandbox.playable === true, null, { timeout: 90000 });
  const defaults = { tod: process.env.TOD || 'golden', look: process.env.LOOK ? JSON.parse(process.env.LOOK) : {}, quality: process.env.QUALITY };
  await sb('settings', { tutorialDone: true, timeOfDay: defaults.tod });
  await sb('play');
  await sb('ff', 3.2, 30, false);
  await h.page.addStyleTag({ content: '* { visibility: hidden !important; } canvas { visibility: visible !important; }' });
  const list = process.env.LOOKS ? JSON.parse(process.env.LOOKS) : (process.env.VIEWS || 'street,air,roofWest,roofEast').split(',').map((v) => ({ name: v, view: v }));
  let tod = defaults.tod;
  for (const s of list) {
    const want = s.tod ?? defaults.tod;
    const quality = s.quality ?? defaults.quality;
    if (want !== tod || quality) await sb('settings', { timeOfDay: want, ...(quality ? { quality } : {}) });
    tod = want;
    if (s.hero) {
      await sb('teleportNear', s.hero[0], s.hero[1]);
      await sb('ff', s.heroTime ?? 1.2, 60, false);
    }
    const at = { ...(s.view || !s.at ? (VIEWS[s.view] ?? VIEWS.street) : {}), ...(s.at ?? {}) };
    const ms = await h.page.evaluate(draw, { at, look: { ...defaults.look, ...(s.look ?? {}) }, settle: s.settle ?? 0, keep: !!s.keep });
    await h.shot(s.name);
    h.log(s.name, `${Math.round(ms)} ms`);
  }
  h.log(JSON.stringify(await h.page.evaluate(() => {
    const { app } = window.__sandbox;
    const s = window.__sandbox.stats?.() ?? {};
    return { programs: app.renderer.info.programs?.length, textures: app.renderer.info.memory.textures, geometries: app.renderer.info.memory.geometries, gpuMB: app.world.stats().gpuMB, load: app.world.stats().load, stats: Object.keys(s) };
  })));
}

/** In the page: set the look, stand the camera where `at` says and draw one frame. */
async function draw({ at, look, settle, keep }) {
  const chart = await import('/src/world/chart.ts');
  const { newLook } = await import('/src/contracts/look.ts');
  const app = window.__sandbox.app;
  const world = app.world;
  const v = () => app.camera.position.clone();
  const pose = { position: v(), target: v(), up: v(), fov: at.fov ?? 60, shift: 0 };
  Object.assign(world.look, keep ? {} : newLook(), look, { snap: true });
  let focus = null;
  // Markers and sparks keep their size on the screen: from space the game hides them, and so do we.
  app.showPlayViews?.(!at.orbit && !at.bare);
  if (at.orbit) {
    const c = app.renderer.domElement;
    world.orbitPose(at.time ?? 0, { width: c.clientWidth, height: c.clientHeight, left: at.left ?? c.clientWidth * 0.3 }, pose);
  } else {
    let { x = 0, z = 0, y = 2, yaw = 0 } = at;
    if (at.street) {
      const playable = await world.playable;
      let best = Infinity;
      for (const st of playable.layout.streets) {
        for (let i = 0; i + 1 < st.points.length; i++) {
          const [ax, az] = st.points[i], [bx, bz] = st.points[i + 1];
          const d = Math.hypot((ax + bx) / 2 - at.street[0], (az + bz) / 2 - at.street[1]);
          if (d >= best) continue;
          best = d;
          x = (ax + bx) / 2;
          z = (az + bz) / 2;
          yaw = (Math.atan2(bx - ax, -(bz - az)) * 180) / Math.PI;
        }
      }
      // Look the way that is more westerly, toward the afternoon sun.
      if (Math.sin((yaw * Math.PI) / 180) > 0) yaw += 180;
      yaw += at.turn ?? 0;
    }
    const f = chart.frameAt(x, z, chart.newFrame());
    const a = (yaw * Math.PI) / 180, p = ((at.pitch ?? 0) * Math.PI) / 180;
    const ahead = (k) => Math.sin(a) * f.east[k] - Math.cos(a) * f.south[k];
    const dir = {};
    for (const k of ['x', 'y', 'z']) dir[k] = Math.cos(p) * ahead(k) + Math.sin(p) * f.up[k];
    chart.chartToLocal(x, y, z, pose.position);
    pose.target.set(pose.position.x + dir.x * 10, pose.position.y + dir.y * 10, pose.position.z + dir.z * 10);
    pose.up.set(f.up.x, f.up.y, f.up.z);
    focus = { x: pose.position.x + dir.x * 10, y: pose.position.y + dir.y * 10, z: pose.position.z + dir.z * 10 };
  }
  const mode = at.orbit ? 'orbit' : 'street';
  const step = (dt) => {
    world.applyCamera(app.camera, pose, mode);
    world.update(dt, app.camera, pose, focus);
    world.render(app.renderer, app.camera, dt);
  };
  // The street lights' map is made a few milliseconds a frame: have it now.
  world.planet.cityGlow?.finish();
  // Buildings' detail streams in over a few frames; `settle` runs more of them (s), drawn.
  for (let i = 0; i < 3; i++) {
    world.look.snap = true;
    step(1 / 60);
    await new Promise((r) => setTimeout(r, 30));
  }
  for (let t = 0; t < settle; t += 1 / 15) step(1 / 15);
  // Reading a pixel back waits for the GPU (Chrome's `finish` does not), before and after.
  const gl = app.renderer.getContext();
  const px = new Uint8Array(4);
  const sync = () => {
    app.renderer.setRenderTarget(null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  };
  sync();
  const t0 = performance.now();
  step(1 / 60);
  sync();
  return performance.now() - t0;
}
