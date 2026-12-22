/**
 * Free cameras on the real city for `tools/shoot.mjs game`: street level, walls close up, roofs, skylines,
 * without the hero or the interface in the way. About two seconds a view once the city has loaded.
 *
 *   VIEWS="walk,oldtown-front,roof,skyline@night" \
 *     node tools/shoot.mjs game --size 1280x640 --dpr 1 --no-shot --query quality=high \
 *     --script tools/scripts/views.mjs --out shots/views
 *
 * A view is a preset's name (PRESETS below) or its own numbers, with an optional time of day after `@`:
 *   name=eyeX,eyeY,eyeZ>targetX,targetY,targetZ[/fov]     chart metres, heights above the ground
 *   name=lot:<id>,<along>,<away>,<height>[,<yaw>,<pitch>][/fov]
 *        in front of a lot's street side: <along> 0…1 of its front, <away> metres out from it, turned
 *        <yaw> degrees from facing the wall (positive to the right) and <pitch> up
 *   name=<district>:<n>,<along>,<away>,<height>[,<yaw>,<pitch>][/fov]     the district's nth lot, tallest first
 * Logs each view's draw calls and triangles (main pass). HERO=1 keeps the hero and the interface.
 */
const PRESETS = {
  walk: 'downtown:4,0.1,9,2.2,62,8/62',
  avenue: '48,3,150>40,26,-40/62',
  'downtown-wall': 'downtown:1,0.5,7,22,-28,4/60',
  'midtown-wall': 'midtown:3,0.4,7,12,30,0/60',
  'midtown-street': 'midtown:6,0.0,8,2.4,58,8/64',
  'oldtown-front': 'oldtown:3,0.1,10,3,38,8/60',
  'oldtown-street': 'oldtown:9,0.0,7,2.4,64,6/64',
  'residential-street': 'residential:30,0.0,9,2.4,56,4/64',
  'harbour-front': 'harbour:2,0.2,16,4,30,4/62',
  roof: 'midtown:5,0.5,-6,roof+3,180,-6/70',
  skyline: '-330,95,260>40,50,-30/52',
  high: '-150,240,190>40,10,-20/60',
};

export async function run(h) {
  const sb = (fn, ...a) => h.sandbox(fn, ...a);
  const { page } = h;
  await page.waitForFunction(() => window.__sandbox.playable === true, null, { timeout: 120000 });
  const hero = process.env.HERO === '1';
  let tod = process.env.TOD || 'golden';
  await sb('settings', { tutorialDone: true, timeOfDay: tod });
  await sb('play');
  await sb('ff', 3.2, 30, false);
  if (!hero) {
    await page.evaluate(() => {
      const canvas = window.__sandbox.app.renderer.domElement;
      for (const e of document.body.querySelectorAll('*')) if (e !== canvas && !e.contains(canvas) && e.tagName !== 'SCRIPT') e.style.visibility = 'hidden';
      window.__sandbox.app.world.dynamicGroup.visible = false;
    });
  }
  if (process.env.SETUP) await page.evaluate(process.env.SETUP);
  const names = (process.env.VIEWS || 'walk,midtown-wall,oldtown-front,roof,skyline').split(/[ ,](?=[a-z][\w-]*(?:[=@,]|$))/);
  for (const item of names) {
    const [spec, at] = item.split('@');
    const eq = spec.indexOf('=');
    const name = eq < 0 ? spec : spec.slice(0, eq);
    const text = eq < 0 ? PRESETS[name] : spec.slice(eq + 1);
    if (!text) {
      h.log(`no view called ${name}`);
      continue;
    }
    const want = at || process.env.TOD || 'golden';
    if (want !== tod) await sb('settings', { timeOfDay: (tod = want) });
    const r = await page.evaluate(view, text);
    await h.shot(at ? `${name}-${at}` : name);
    h.log(name, want, JSON.stringify(r));
  }
}

/** In the page: put the camera at a view, let the city settle there, and draw one frame. */
async function view(text) {
  const { chartToLocal } = await import('/src/world/chart.ts');
  const app = window.__sandbox.app;
  const world = app.world;
  const [where, fovText] = text.split('/');
  const V = (x, y, z) => {
    const p = chartToLocal(x, y, z, { x: 0, y: 0, z: 0 });
    return app.pose.position.clone().set(p.x, p.y, p.z);
  };
  let eye, target, up;
  let note = '';
  if (where.includes('>')) {
    const [e, t] = where.split('>').map((s) => s.split(',').map(Number));
    eye = V(...e);
    target = V(...t);
  } else {
    const [who, rest] = [where.slice(0, where.indexOf(':')), where.slice(where.indexOf(':') + 1).split(',')];
    const lots = world.layout.lots;
    const tall = (l) => (world.buildings.records[lots.indexOf(l)] ?? { roof: 0 }).roof;
    const lot = who === 'lot' ? lots.find((l) => l.id === Number(rest[0])) : lots.filter((l) => l.district === who && !l.landmark).sort((a, b) => tall(b) - tall(a))[Number(rest[0])];
    const record = world.buildings.records[lots.indexOf(lot)];
    const n = lot.outline.length;
    const a = lot.outline[lot.frontEdge], c = lot.outline[(lot.frontEdge + 1) % n];
    const along = Number(rest[1]), away = Number(rest[2]);
    const height = rest[3].startsWith('roof') ? record.roof - record.sink + Number(rest[3].slice(4) || 0) : Number(rest[3]);
    const L = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const out = [(c[1] - a[1]) / L, -(c[0] - a[0]) / L];
    const px = a[0] + (c[0] - a[0]) * along, pz = a[1] + (c[1] - a[1]) * along;
    const yaw = ((Number(rest[4] || 0)) * Math.PI) / 180, pitch = ((Number(rest[5] || 0)) * Math.PI) / 180;
    const f = [-out[0], -out[1]];
    const r = [Math.cos(yaw) * f[0] - Math.sin(yaw) * f[1], Math.cos(yaw) * f[1] + Math.sin(yaw) * f[0]];
    const ex = px + out[0] * away, ez = pz + out[1] * away;
    eye = V(ex, height, ez);
    target = V(ex + r[0] * 20 * Math.cos(pitch), height + 20 * Math.sin(pitch), ez + r[1] * 20 * Math.cos(pitch));
    note = `lot ${lot.id} ${lot.district} ${record.storeys} storeys`;
  }
  up = eye.clone().normalize();
  const pose = { position: eye, target, up, fov: Number(fovText || 60), shift: 0 };
  const focus = eye.clone().addScaledVector(target.clone().sub(eye).normalize(), 25);
  await world.buildings.dressed;
  world.applyCamera(app.camera, pose, 'street');
  world.update(1 / 60, app.camera, pose, focus);
  app.renderer.info.reset();
  world.render(app.renderer, app.camera, 1 / 60);
  return { note, calls: world.mainPass.mainCalls, ktris: Math.round(world.mainPass.mainTriangles / 1000), programs: app.renderer.info.programs.length };
}
