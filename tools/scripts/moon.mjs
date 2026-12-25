/**
 * The end of the story on the Moon (mission 9) without playing it, for `tools/shoot.mjs game`: the car
 * stands on a stand-in for the giant (`moonBall.ts`), 3300 m over the Needle, and the pictures are taken
 * with the chase camera or with the mission's own shots.
 *
 *   MOON="start,rise,home,wide" node tools/shoot.mjs game --size 1280x640 --dpr 1 --no-shot \
 *     --query quality=high --script tools/scripts/moon.mjs --out shots/moon
 *
 * MOON names shots of the list below, or is a JSON array of such shots. Angles are the mission's: `spot:
 * [below, aside]` stands degrees from the tip of its nose, `shot` looks at it from out in space.
 * HOUR is the time at home.
 */
const SHOTS = {
  // The far side, in the dark, where a hand has just let the car down.
  start: { spot: [126, 10], chase: 2 },
  // Round the edge: home comes up.
  rise: { spot: [104, 8], chase: 2 },
  over: { spot: [84, 8], chase: 2 },
  nose: { spot: [12, 4], chase: 2 },
  // Home, from the nose, as the story shows it, and closer.
  home: { spot: [4.2, 0], home: 44 },
  homeNear: { spot: [4.2, 0], home: 34 },
  // Its face from out in space, with the sky behind it.
  wide: { spot: [4.2, 0], shot: { distance: 190, yaw: 24, pitch: -6, fov: 46 } },
  near: { spot: [4.2, 0], shot: { distance: 104, yaw: 20, pitch: 6, fov: 44, look: 42 } },
  // From behind it: the giant, and what it is looking at.
  behind: { spot: [4.2, 0], shot: { distance: 170, yaw: 150, pitch: 12, fov: 58, look: 0 } },
  down: { spot: [4.2, 0], beside: [-8.5, 2.3, 2.4], aim: 3.4, fov: 62 },
  portrait: { spot: [4.2, 0], beside: [4.2, 1.2, 1.6], aim: 0.6, fov: 46 },
  sun: { spot: [40, 90], toSun: true, fov: 60 },
};

export async function run(h) {
  const sb = (fn, ...a) => h.sandbox(fn, ...a);
  await h.page.waitForFunction(() => window.__sandbox.playable === true, null, { timeout: 90000 });
  await sb('settings', { tutorialDone: true, timeOfDay: 'golden', ...(process.env.QUALITY ? { quality: process.env.QUALITY } : {}) });
  // (A new game opens with the commercial; this one has seen it.)
  await h.page.evaluate(() => {
    const { story } = window.__sandbox.app;
    if (story) story.host.progress.opened = true;
  });
  await sb('play');
  await sb('ff', 3.2, 30, false);
  await h.page.addStyleTag({ content: '* { visibility: hidden !important; } canvas { visibility: visible !important; }' });
  h.log(JSON.stringify(await h.page.evaluate(toTheMoon, Number(process.env.HOUR ?? 22.6))));
  const want = process.env.MOON || 'start,rise,home,wide';
  const list = want.trim().startsWith('[') ? JSON.parse(want) : want.split(',').map((name) => ({ name, ...SHOTS[name] }));
  for (const s of list) {
    const shot = { ...(SHOTS[s.name] ?? {}), ...s };
    await h.page.evaluate(stand, shot);
    await sb('ff', shot.chase ?? 0.6, 60, !!shot.chase);
    const said = await h.page.evaluate(draw, shot);
    await h.shot(s.name);
    h.log(s.name, JSON.stringify(said));
  }
}

/** In the page: to the Moon, as the mission does it (`onTheMoon`). */
export async function toTheMoon(hour) {
  const { RoundWorld } = await import('/src/world/roundWorld.ts');
  const { moonBall } = await import('/tools/scripts/moonBall.ts');
  const { newLook } = await import('/src/contracts/look.ts');
  const app = window.__sandbox.app;
  const places = app.story.host.places;
  const V = (p) => app.pose.position.clone().set(p.x, p.y, p.z);
  const n = places.landmark('needle');
  const at = places.kerb(places.stretch([n.x, n.z], 60, { turn: 3 }), 30, 'right', 0.2);
  const up = V(at.point).normalize();
  const over = up.clone().multiplyScalar(Math.sin(1.32)).addScaledVector(V(at.ahead), Math.cos(1.32)).normalize();
  const level = over.clone().addScaledVector(up, -over.dot(up)).normalize();
  const f = over.clone().negate();
  const u = level.clone().addScaledVector(f, -level.dot(f)).normalize();
  const r = f.clone().cross(u);
  const world = new RoundWorld(60, () => 1, { right: r, up: u, ahead: f });
  Object.assign(app.world.look, newLook(), { hour, moonToward: over, moonSize: 0, wind: 0, snap: true });
  app.visit({ query: world, centre: over.clone().multiplyScalar(3300) });
  app.sim.setGravity?.(0.42);
  const ball = moonBall(60);
  // Its own axes: x to its left or right (it is much the same from both), y up, z the way it looks.
  ball.matrix.makeBasis(u.clone().cross(f), u, f);
  ball.quaternion.setFromRotationMatrix(ball.matrix);
  app.world.dynamicGroup.add(ball);
  window.__moon = { f, u, r };
  // The first pictures compile what draws them.
  window.__sandbox.app.world.planet.cityGlow?.finish();
  const s = app.world.sunward({ x: 0, y: 0, z: 0 });
  const deg = (x) => +((Math.acos(Math.max(-1, Math.min(1, x))) * 180) / Math.PI).toFixed(1);
  return { fromHome: deg(V(s).dot(f)), over: deg(V(s).dot(u)), side: deg(V(s).dot(r)) };
}

/** In the page: the car at a spot (degrees from the nose, and round it), facing the nose. */
export function stand(s) {
  const app = window.__sandbox.app;
  const { f, u, r } = window.__moon;
  const [below, aside] = s.spot;
  const b = (below * Math.PI) / 180, a = (aside * Math.PI) / 180;
  const out = f.clone().multiplyScalar(Math.cos(b)).addScaledVector(u, -Math.cos(a) * Math.sin(b)).addScaledVector(r, Math.sin(a) * Math.sin(b));
  const ahead = f.clone().addScaledVector(out, -f.dot(out)).normalize();
  window.__moon.at = { out, ahead, side: ahead.clone().cross(out) };
  app.sim.teleport(out.clone().multiplyScalar(61.05), ahead);
  Object.assign(app.world.look, s.look ?? {}, { snap: true });
}

/** In the page: the mission's shot, or whatever the chase camera makes of it. */
async function draw(s) {
  const app = window.__sandbox.app;
  const world = app.world;
  const { f, u, r, at } = window.__moon;
  const pose = { position: app.pose.position.clone(), target: app.pose.target.clone(), up: app.pose.up.clone(), fov: s.fov ?? app.pose.fov, shift: 0 };
  const hero = pose.position.clone().copy(app.sim.current.position);
  if (s.shot) {
    const yaw = ((s.shot.yaw ?? 0) * Math.PI) / 180, pitch = ((s.shot.pitch ?? 0) * Math.PI) / 180;
    const d = f.clone().multiplyScalar(Math.cos(pitch) * Math.cos(yaw)).addScaledVector(r, Math.cos(pitch) * Math.sin(yaw)).addScaledVector(u, Math.sin(pitch));
    pose.position.copy(d).multiplyScalar(s.shot.distance);
    pose.target.copy(f).multiplyScalar(s.shot.look ?? 24);
    pose.up.copy(u);
    pose.fov = s.shot.fov;
  } else if (s.home) {
    pose.position.copy(at.out).multiplyScalar(63).addScaledVector(f, 1);
    pose.target.copy(pose.position).addScaledVector(f, 200);
    pose.up.copy(u);
    pose.fov = s.home;
  } else if (s.beside) {
    const [ahead, over, side] = s.beside;
    pose.position.copy(at.out).multiplyScalar(60 + over).addScaledVector(at.ahead, ahead).addScaledVector(at.side, side);
    pose.target.copy(hero).addScaledVector(at.out, s.aim ?? 0);
    pose.up.copy(at.out);
  } else if (s.toSun) {
    const sun = pose.position.clone().copy(world.sunward({ x: 0, y: 0, z: 0 }));
    pose.position.copy(at.out).multiplyScalar(62);
    pose.target.copy(pose.position).addScaledVector(sun, 50);
    pose.up.copy(at.out);
  }
  const step = (dt) => {
    world.applyCamera(app.camera, pose, 'street');
    world.update(dt, app.camera, pose, hero);
    world.render(app.renderer, app.camera, dt);
  };
  for (let i = 0; i < 3; i++) {
    if (!s.chase || i === 0) world.look.snap = true;
    step(1 / 60);
    await new Promise((done) => setTimeout(done, 30));
  }
  const p = world.planet;
  return { eye: +p.eyeOpen.toFixed(2), day: +world.daylightAt(hero).toFixed(2), calls: p.stats.mainCalls, triangles: p.stats.mainTriangles, near: +(app.camera.near * p.metresPerUnit).toFixed(2) };
}
