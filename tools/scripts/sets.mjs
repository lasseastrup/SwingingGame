/**
 * The story's stage furniture (src/story/sets/), piece by piece on a street of the real city, in the
 * game's own light:
 *
 *   ONLY=nanasHouse,clamp TOD=golden \
 *     node tools/shoot.mjs game --size 1280x640 --dpr 1 --no-shot --query quality=high \
 *     --script tools/scripts/sets.mjs --out shots/sets
 *
 * SHOTS is a JSON array of {kind, text, colour, seed, dist, side, up, look, fov, scale, set: {param: value}, time}:
 * the camera stands `dist` metres in front, `side` to its right and `up` high, looking at `look` metres up.
 */
const ALL = [
  { kind: 'nanasHouse', dist: 12, side: 4.5, up: 3.4, look: 1.9, fov: 58, set: { light: 0.2 }, at: 'verge' },
  { kind: 'nanasHouse', name: 'nanasDoor', dist: 3.2, side: 1.4, up: 1.9, look: 1.5, fov: 60, set: { light: 1, door: 1 }, at: 'verge' },
  { kind: 'clampomatic', dist: 13, side: 6.5, up: 2.6, look: 3, fov: 52, set: { jaw: 1, heat: 1 } },
  { kind: 'clampomatic', name: 'clampSide', dist: -2, side: 13, up: 3.6, look: 3, fov: 50 },
  { kind: 'podium', dist: 5.2, side: 2, up: 2.1, look: 1.2, fov: 48 },
  { kind: 'deliveryBay', dist: -5.5, side: -0.6, up: 3.0, look: 0, fov: 55 },
  { kind: 'hat', dist: 2.6, side: 0.8, up: 0.9, look: 0.45, fov: 40 },
  { kind: 'clamp', dist: 0.6, side: 2.0, up: 0.9, look: 0.6, lift: 0.6, fov: 40 },
  { kind: 'pram', dist: 2.4, side: 2.4, up: 1.4, look: 0.7, fov: 42 },
  { kind: 'questionMark', dist: 4.6, side: 1.3, up: 1.2, look: 1, fov: 40 },
  { kind: 'finish', dist: -11, side: 1.5, up: 2.2, look: 3, fov: 58 },
  { kind: 'beacon', dist: 8, side: 2, up: 2.2, look: 3.2, fov: 52, time: 1.3, seed: 1 },
  { kind: 'arm', dist: 3.6, side: 0.8, up: 1.0, look: 0.95, fov: 42 },
  { kind: 'balloon', dist: 15, side: 6, up: 3, look: 6.6, fov: 58, colour: 0xff6b57 },
  { kind: 'hungTable', dist: 11, side: 5, up: 7.5, look: 5.5, lift: 4, fov: 52 },
  { kind: 'hungTable', name: 'hungTableLow', dist: 9, side: 3, up: 1.4, look: 8, lift: 8, fov: 60 },
  { kind: 'iceCream', dist: 2.6, side: 0.7, up: 1.1, look: 0.4, fov: 40 },
  { kind: 'wreckage', dist: 7, side: 3, up: 2.4, look: 1, lift: 2, fov: 50, seed: 1 },
  { kind: 'sunglasses', dist: 1.9, side: 0.3, up: 1.1, look: 1, lift: 1, fov: 40 },
  { kind: 'pen', dist: 11, side: 4, up: 3.4, look: 0.9, fov: 58 },
  { kind: 'lostGlove', dist: 2.6, side: 0.5, up: 1.1, look: 0.55, fov: 40, colour: 0xff6b57 },
  { kind: 'tornBoard', dist: 13, side: 2, up: 3, look: 3.4, lift: 3.4, fov: 50, colour: 0x2fc4b2 },
];

export async function run(h) {
  const sb = (fn, ...a) => h.sandbox(fn, ...a);
  await h.page.waitForFunction(() => window.__sandbox.playable === true, null, { timeout: 90000 });
  await sb('settings', { tutorialDone: true, timeOfDay: process.env.TOD || 'golden' });
  await sb('play');
  await sb('ff', 3.2, 30, false);
  await h.page.addStyleTag({ content: '* { visibility: hidden !important; } canvas { visibility: visible !important; }' });
  const only = process.env.ONLY?.split(',');
  const list = process.env.SHOTS ? JSON.parse(process.env.SHOTS) : ALL.filter((s) => !only || only.includes(s.name ?? s.kind));
  if (process.env.WORD) list.push({ kind: 'word', text: process.env.WORD, dist: 9, side: 1.4, up: 1.4, look: 1.3, fov: 58 });
  for (const s of list) {
    const r = await h.page.evaluate(stand, s);
    await h.shot(s.name ?? s.kind);
    h.log(s.name ?? s.kind, JSON.stringify(r));
  }
}

/** In the page: puts one piece on a street, the camera in front of it, and draws. */
async function stand(s) {
  const app = window.__sandbox.app;
  const { world, sets } = app;
  const places = (window.__places ??= await (async () => {
    const { Places } = await import('/src/story/places.ts');
    const playable = await world.playable;
    return new Places(playable.layout, playable.leafy);
  })());
  app.life.root && (app.life.root.visible = false);
  for (const r of app.life.roots) r.visible = false;
  app.views.character.root.visible = false;
  app.views.effects.root.visible = false;
  const { homeOf } = await import('/src/story/missions/nana.ts');
  const { beside } = await import('/src/story/camera.ts');
  const spot = s.at === 'verge' ? homeOf(places).gate : places.reversed ? places.on(places.stretch([40, 60], 60, { minWidth: 9 }), 30) : null;
  sets.finish();
  const made = [];
  const up = { ...spot.point };
  const l = Math.hypot(up.x, up.y, up.z);
  for (const k of ['x', 'y', 'z']) up[k] /= l;
  const lift = (p, m) => ({ x: p.x + up.x * m, y: p.y + up.y * m, z: p.z + up.z * m });
  if (s.kind === 'word') {
    [...s.text].forEach((text, i) => {
      const p = sets.make('letters', { text, seed: i });
      p.place(beside(spot.point, spot.ahead, 0, 0, -(i - (s.text.length - 1) / 2) * -2.2, { x: 0, y: 0, z: 0 }), spot.ahead);
      made.push(p);
    });
  } else {
    const p = sets.make(s.kind, { text: s.text, colour: s.colour, seed: s.seed ?? 0 });
    p.place(lift(spot.point, s.lift ?? 0), spot.ahead);
    if (s.scale) p.scale(s.scale);
    for (const [k, v] of Object.entries(s.set ?? {})) p.set(k, v);
    made.push(p);
  }
  for (let t = 0; t < (s.time ?? 0.5); t += 1 / 30) sets.update(1 / 30);
  const v = () => app.camera.position.clone();
  const pose = { position: v(), target: v(), up: v(), fov: s.fov ?? 50, shift: 0 };
  // `side` is to the piece's own right.
  const e = beside(spot.point, spot.ahead, s.dist, s.up, s.side, { x: 0, y: 0, z: 0 });
  pose.position.set(e.x, e.y, e.z);
  const t = lift(spot.point, s.look ?? 1);
  pose.target.set(t.x, t.y, t.z);
  pose.up.set(up.x, up.y, up.z);
  app.showPlayViews?.(true);
  app.views.effects.root.visible = app.views.character.root.visible = false;
  world.planet.cityGlow?.finish();
  for (let i = 0; i < 3; i++) {
    world.look.snap = true;
    world.applyCamera(app.camera, pose, 'street');
    world.update(1 / 60, app.camera, pose, spot.point);
    world.render(app.renderer, app.camera, 1 / 60);
    await new Promise((r) => setTimeout(r, 30));
  }
  const drawn = { ...sets.batch.drawn, chart: places.chart(spot.point).map(Math.round) };
  for (const p of made) p.remove();
  return drawn;
}
