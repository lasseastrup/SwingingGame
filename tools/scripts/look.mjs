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
 * along it (`turn` degrees off); or `orbit: true` for the menu's view. `moon: true` turns the camera to
 * the Moon wherever it stands (`aside` degrees to the right of it, `above` degrees over it). `round:
 * { dist, yaw, up }` stands about the hero (yaw from the way it faces; `hero: [x, z]` on the shot puts
 * it on a roof near there first), and `fly` (m/s) moves the camera ahead, for motion blur. `sunrise: h`
 * is the last shot of the credits: straight at the sun from over a meadow, at h o'clock there.
 * `gate: true` looks from Nana's gate at the Moon over her roof, as mission ten does (at `look.hour` there).
 * `play: s` is no fixed view: the game goes on for s seconds (`stick: [x, y]` held) and its own camera
 * shows where the car is by then. It starts with a fall from the sky, or at `from: [x, y, z, yaw]` (chart
 * metres and degrees, as `at`).
 * `aurora: 0…1` lights the northern sky (no field of the look asks for it).
 * `photo: "HEADLINE"` on a shot also photographs it as the story does, saves that as <name>-photo.png
 * and puts it on the city's screens for the shots after it; `at: { screen: n }` stands before one.
 * `passes: true` (or PASSES=1 for all) logs what each pass of the frame took and how many pixels it drew:
 * the GPU is waited for after every one, so they add up to more than the frame, and compare with each other.
 * TOD, LOOK (JSON) and QUALITY give the defaults for every shot. `read: ["litBlurRT"]` also saves
 * those targets of the post chain, as <name>-<target>.png (their alpha as <name>-<target>-a.png).
 */
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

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
  await h.page.waitForFunction(() => window.__sandbox.playable === true, null, { timeout: 600000 });
  const defaults = { tod: process.env.TOD || 'golden', look: process.env.LOOK ? JSON.parse(process.env.LOOK) : {}, quality: process.env.QUALITY };
  await sb('settings', { tutorialDone: true, timeOfDay: defaults.tod });
  // (A new game opens with the commercial; this one has seen it.)
  await h.page.evaluate(() => {
    const { story } = window.__sandbox.app;
    if (story) story.host.progress.opened = true;
  });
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
    if (s.play !== undefined) {
      if (s.from) {
        const [p, d] = await h.page.evaluate(async ([x, y, z, yaw]) => {
          const chart = await import('/src/world/chart.ts');
          const f = chart.frameAt(x, z, chart.newFrame()), a = (yaw * Math.PI) / 180;
          const q = chart.chartToLocal(x, y, z, { x: 0, y: 0, z: 0 });
          return [[q.x, q.y, q.z], ['x', 'y', 'z'].map((k) => Math.sin(a) * f.east[k] - Math.cos(a) * f.south[k])];
        }, s.from);
        await sb('teleport', p, d);
      }
      if (s.stick) await sb('stick', s.stick[0], s.stick[1]);
      if (s.play > 0) await sb('ff', s.play, 60, false);
      const up = await h.page.evaluate((look) => {
        const { app } = window.__sandbox;
        app.renderer.setAnimationLoop(null);
        Object.assign(app.world.look, look, { snap: true });
        app.showPlayViews?.(true);
        app.world.planet.heroSize = 0.95;
        app.world.planet.cityGlow?.finish();
        for (let i = 0; i < 2; i++) app.step(1 / 60, performance.now());
        // (A mission may have begun where the car was put down, and brought its own time of day.)
        const { planet } = app.world, m = app.story?.mission;
        return `${Math.round(app.camera.position.length() / planet.view.uniforms.uMetre.value - 700)} m up, ${planet.hour.toFixed(1)} h${m ? `, in "${m.id}"` : ''}`;
      }, { ...defaults.look, ...(s.look ?? {}) });
      await h.shot(s.name);
      if (s.stick) await sb('stick', 0, 0);
      h.log(s.name, `the camera ${up}`);
      continue;
    }
    const at = { ...(s.view || !s.at ? (VIEWS[s.view] ?? VIEWS.street) : {}), ...(s.at ?? {}) };
    await h.page.evaluate((k) => void (window.__sandbox.app.world.planet.aurora = k), s.aurora ?? 0);
    const { ms, passes } = await h.page.evaluate(draw, { at, look: { ...defaults.look, ...(s.look ?? {}) }, settle: s.settle ?? 0, keep: !!s.keep, passes: s.passes ?? !!process.env.PASSES });
    await h.shot(s.name);
    for (const target of s.read ?? []) {
      const out = process.argv.indexOf('--out');
      const dir = resolve(out > 0 ? process.argv[out + 1] : 'shots/game');
      const [rgb, a] = await h.page.evaluate(readTarget, target);
      writeFileSync(join(dir, `${s.name}-${target}.png`), Buffer.from(rgb.split(',')[1], 'base64'));
      writeFileSync(join(dir, `${s.name}-${target}-a.png`), Buffer.from(a.split(',')[1], 'base64'));
    }
    if (s.photo) {
      const out = process.argv.indexOf('--out');
      const url = await h.page.evaluate(photograph, s.photo);
      writeFileSync(join(resolve(out > 0 ? process.argv[out + 1] : 'shots/game'), `${s.name}-photo.png`), Buffer.from(url.split(',')[1], 'base64'));
    }
    h.log(s.name, `${Math.round(ms)} ms${passes ? `, ${passes}` : ''}`);
  }
  h.log(JSON.stringify(await h.page.evaluate(() => {
    const { app } = window.__sandbox;
    const s = window.__sandbox.stats?.() ?? {};
    return { programs: app.renderer.info.programs?.length, textures: app.renderer.info.memory.textures, geometries: app.renderer.info.memory.geometries, gpuMB: app.world.stats().gpuMB, load: app.world.stats().load, stats: Object.keys(s) };
  })));
}

/** In the page: the next frame as the front page gets it, on the city's screens with its headline. */
async function photograph(headline) {
  const { app } = window.__sandbox;
  const taken = app.world.photograph(960, 600);
  app.world.render(app.renderer, app.camera, 1 / 60);
  const c = await taken;
  app.world.signs?.photo(c, headline);
  return c.toDataURL('image/png');
}

/** In the page: a target of the post chain as two pictures, its colour and its alpha. */
function readTarget(name) {
  const { app } = window.__sandbox;
  const rt = app.world.planet.chain[name];
  const { width: w, height: h } = rt;
  // Three.js names the types: 1016 is half float, 1009 bytes.
  const half = rt.texture.type === 1016;
  const px = half ? new Uint16Array(w * h * 4) : new Uint8Array(w * h * 4);
  app.renderer.readRenderTargetPixels(rt, 0, 0, w, h, px);
  const real = (v) => {
    const e = (v >> 10) & 31, m = v & 1023;
    return (v & 0x8000 ? -1 : 1) * (e === 0 ? m / 1024 / 16384 : (1 + m / 1024) * 2 ** (e - 15));
  };
  const make = (alpha) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const from = ((h - 1 - y) * w + x) * 4, to = (y * w + x) * 4;
        for (let k = 0; k < 3; k++) {
          const v = px[from + (alpha ? 3 : k)];
          img.data[to + k] = half ? 255 * Math.min(1, Math.max(0, real(v))) ** (alpha ? 1 : 1 / 2.2) : v;
        }
        img.data[to + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    return c.toDataURL('image/png');
  };
  return [make(false), make(true)];
}

/** In the page: set the look, stand the camera where `at` says and draw one frame. */
export async function draw({ at, look, settle, keep, passes }) {
  const chart = await import('/src/world/chart.ts');
  const { newLook } = await import('/src/contracts/look.ts');
  const app = window.__sandbox.app;
  const world = app.world;
  const v = () => app.camera.position.clone();
  const pose = { position: v(), target: v(), up: v(), fov: at.fov ?? 60, shift: 0 };
  Object.assign(world.look, keep ? {} : newLook(), look, { snap: true });
  let focus = null;
  let ahead3 = null;
  // The light round the hero knows where it is: not so where these views look.
  world.planet.heroSize = at.round ? 0.95 : 0;
  // Markers and sparks keep their size on the screen: from space the game hides them, and so do we.
  app.showPlayViews?.(!at.orbit && !at.bare);
  // Nor the hero's: speed lines are drawn over the whole picture, wherever it falls just now.
  if (app.views.effects) app.views.effects.root.visible = !!at.round;
  if (at.orbit) {
    const c = app.renderer.domElement;
    world.orbitPose(at.time ?? 0, { width: c.clientWidth, height: c.clientHeight, left: at.left ?? c.clientWidth * 0.3 }, pose);
  } else if (at.round) {
    const s = app.sim.current;
    const set = (q) => v().set(q.x, q.y, q.z);
    const up = set(s.up), hero = set(s.position), a = ((at.round.yaw ?? 180) * Math.PI) / 180;
    const facing = set(s.heading), right = facing.clone().cross(up);
    pose.position.copy(hero).addScaledVector(facing, Math.cos(a) * at.round.dist).addScaledVector(right, Math.sin(a) * at.round.dist).addScaledVector(up, at.round.up ?? 1);
    pose.target.copy(hero).addScaledVector(up, at.round.aim ?? 0.3);
    pose.up.copy(up);
    focus = hero;
  } else if (at.screen !== undefined) {
    // Across the street from a video screen, looking up at it.
    const p = world.signs.screens[at.screen];
    const set = (q) => v().set(q.x, q.y, q.z);
    const middle = set(p.position), up = middle.clone().normalize();
    pose.position.copy(middle).addScaledVector(set(p.normal), at.dist ?? p.width * 1.7).addScaledVector(set(p.right), at.side ?? p.width * 0.7).addScaledVector(up, -(at.under ?? p.height * 0.7));
    pose.target.copy(middle);
    pose.up.copy(up);
    focus = pose.position.clone();
  } else if (at.gate) {
    // Before Nana's gate at the end of mission ten, looking up at where the story has put the Moon.
    const { homeOf } = await import('/src/story/missions/nana.ts');
    const { hourAt, upAt } = await import('/src/story/missions/kit.ts');
    const { gate } = homeOf(app.story.host.places);
    const set = (q) => v().set(q.x, q.y, q.z);
    const up = set(upAt(gate.point)), west = set(gate.ahead).negate();
    const aside = west.clone().cross(up).normalize();
    const moon = west.clone().multiplyScalar(0.86).addScaledVector(up, 0.42).addScaledVector(aside, 0.36).normalize();
    world.look.hour = hourAt(gate, look.hour ?? 17.9);
    world.look.moonToward = { x: moon.x, y: moon.y, z: moon.z };
    pose.position.copy(set(gate.point)).addScaledVector(west, -8.1).addScaledVector(up, 0.7).addScaledVector(aside, -2.6);
    pose.target.copy(pose.position).addScaledVector(moon, 80);
    pose.up.copy(up);
    pose.fov = at.fov ?? 42;
  } else if (at.sunrise) {
    const { hourAt } = await import('/src/story/missions/kit.ts');
    const s = app.story.host.places.meadow([1, 0.1], 60);
    world.look.hour = hourAt(s, at.sunrise);
    pose.up.set(s.point.x, s.point.y, s.point.z).normalize();
    pose.position.set(s.point.x, s.point.y, s.point.z).addScaledVector(pose.up, 30);
    // Where the sun will be: the first look at it places it.
    world.update(0, app.camera, pose, null);
    world.look.snap = true;
    const sun = world.sunward(v());
    const level = sun.addScaledVector(pose.up, -sun.dot(pose.up)).normalize();
    pose.target.copy(pose.position).addScaledVector(level.addScaledVector(pose.up, at.lift ?? 0.035), 100);
    pose.fov = at.fov ?? 20;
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
  const aim = () => {
    // The Moon moves with the look, so this follows it once the first frame has placed it.
    const m = world.planet.chain.dome.uniforms.uMoonDir.value;
    const u = pose.up, p = pose.position;
    const side = m.clone().cross(u).normalize();
    const d = m.clone().addScaledVector(side, Math.tan(((at.aside ?? 0) * Math.PI) / 180));
    d.addScaledVector(side.clone().cross(m).normalize(), Math.tan(((at.above ?? 0) * Math.PI) / 180));
    pose.target.copy(p).addScaledVector(d.normalize(), 10);
  };
  const mode = at.orbit ? 'orbit' : 'street';
  ahead3 = pose.target.clone().sub(pose.position).normalize();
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
    if (at.moon) aim();
    await new Promise((r) => setTimeout(r, 30));
  }
  for (let t = 0; t < settle; t += 1 / 15) step(1 / 15);
  const fly = (at.fly ?? 0) / 60;
  if (fly) {
    pose.position.addScaledVector(ahead3, -fly);
    step(1 / 60);
    pose.position.addScaledVector(ahead3, fly);
  }
  // Reading a pixel back waits for the GPU (Chrome's `finish` does not), before and after.
  const gl = app.renderer.getContext();
  const px = new Uint8Array(4);
  const sync = () => {
    app.renderer.setRenderTarget(null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  };
  sync();
  // As if the last frame had been a sixtieth of a second ago: motion blur goes by real time.
  world.planet.lastRender = performance.now() - 1000 / 60;
  const t0 = performance.now();
  step(1 / 60);
  sync();
  const ms = performance.now() - t0;
  if (!passes) return { ms };
  // The same frame again, waiting after every pass. (The shadows are drawn before the chain begins.)
  const chain = world.planet.chain, render = chain.render, took = {};
  let t = 0;
  const lap = (name) => {
    sync();
    const now = performance.now();
    took[name] = (took[name] ?? 0) + now - t;
    t = now;
  };
  chain.render = function (...a) {
    lap('shadows');
    return render.apply(this, a);
  };
  chain.onPass = lap;
  t = performance.now();
  step(1 / 60);
  delete chain.render;
  chain.onPass = null;
  const size = `${chain.scene.width}x${chain.scene.height}, targets ${(chain.bytes / 1e6).toFixed(0)} MB, world ${app.world.stats().gpuMB} MB`;
  const main = world.mainPass;
  return { ms, passes: `${size}, ${main.mainCalls} draws, ${Math.round(main.mainTriangles / 1000)}k: ${Object.entries(took).map(([k, v]) => `${k} ${v.toFixed(0)}${chain.passes[k] ? ` (${(chain.passes[k] / 1e6).toFixed(2)}M)` : ''}`).join(', ')}` };
}
