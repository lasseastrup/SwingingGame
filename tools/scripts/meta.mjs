/**
 * The meta-game in the real game: the car on its garage stand, the map's data, a photograph, a lost
 * glove about to be found and a billboard before and after. Pictures of each, in about a minute.
 *
 *   node tools/shoot.mjs game --size 1280x640 --dpr 1 --no-shot --query quality=medium --script tools/scripts/meta.mjs --out shots/meta
 */
export async function run(h) {
  const { page } = h;
  const shot = (n) => h.shot(n);
  const log = (t) => h.log(t);
  await page.waitForFunction(() => window.__sandbox?.playable, null, { timeout: 90000 });
  const run = (f, a) => page.evaluate(f, a);
  await run(() => {
    const h = window.__sandbox;
    h.settings({ tutorialDone: true });
    const p = h.app.career.progress;
    p.story.opened = true;
    p.bolts = 900;
    h.ff(0.2);
  });
  // The garage, over the menu.
  await run(() => {
    const h = window.__sandbox;
    h.app.desk.openGarage();
    h.ff(1.2);
  });
  await shot('garage');
  const garage = await run(() => {
    const h = window.__sandbox;
    h.app.desk.preview('hat', 'cone');
    h.app.desk.preview('paint', 'mint');
    h.ff(0.6);
    return h.app.career.garage((x) => x).entries.length;
  });
  await shot('garage-try');
  log(`garage: ${garage} things`);
  await run(() => window.__sandbox.app.desk.closeGarage());
  const map = await run(() => {
    const v = window.__sandbox.app.desk.map();
    return v && { pins: v.pins.map((p) => `${p.id} ${p.x.toFixed(0)},${p.z.toFixed(0)} ${p.label}`), hero: v.hero };
  });
  log(JSON.stringify(map));
  // Into the city, beside a glove.
  await run(() => {
    const h = window.__sandbox;
    h.app.story.abort();
    h.app.story.begin = () => {};
    h.app.enter('play');
    h.ff(0.2);
  });
  const near = async (name, id, off) => {
    await run(([id, off]) => {
      const h = window.__sandbox;
      const g = h.app.gloves[id];
      const r = Math.hypot(g.point.x, g.point.y, g.point.z);
      const p = [g.point.x, g.point.y, g.point.z].map((v, i) => v * (1 + 1.02 / r) - [g.ahead.x, g.ahead.y, g.ahead.z][i] * -off);
      h.teleport(p, [-g.ahead.x, -g.ahead.y, -g.ahead.z]);
      h.ff(1.2);
    }, [id, off]);
    await shot(name);
  };
  await near('glove-street', 8, 6);
  // From the glove's side: photo mode's camera, round the car.
  const beside = (name, yaw, distance) => run(([yaw, distance]) => {
    const h = window.__sandbox;
    h.pause();
    h.app.openPhoto();
    h.app.photo.change({ blur: 0, fov: 50 });
    Object.assign(h.app.photo.orbit, { yaw, distance, pitch: 0.12 });
    h.ff(0.1);
  }, [yaw, distance]).then(() => shot(name)).then(() => run(() => {
    const h = window.__sandbox;
    h.app.closePhoto();
    h.resume();
    h.ff(0.1);
  }));
  await near('glove-roof', 13, -4);
  await beside('glove-roof-side', 2.4, 7);
  // A billboard: in front of it, and after.
  const board = await run(() => {
    const h = window.__sandbox;
    const s = h.app.world.signs;
    if (!s) return null;
    const b = s.billboards.find((x) => x.id === 3) ?? s.billboards[0];
    const at = (d, up = 0) => ['x', 'y', 'z'].map((k) => b.position[k] + b.normal[k] * d + b.up[k] * up);
    h.teleport(at(24, 2.5), ['x', 'y', 'z'].map((k) => -b.normal[k]));
    h.ff(0.05);
    h.app.sim.push?.({ x: -b.normal.x * 30 + b.up.x * 7, y: -b.normal.y * 30 + b.up.y * 7, z: -b.normal.z * 30 + b.up.z * 7 });
    return { id: b.id, count: s.billboards.length, advert: b.advert };
  });
  log(JSON.stringify(board));
  await shot('board-before');
  for (let i = 0; i < 4; i++) {
    await run(() => window.__sandbox.ff(0.3));
    await shot(`board-${i}`);
  }
  log(JSON.stringify(await run(() => window.__sandbox.app.career.progress.billboards)));
  // A photograph.
  await run(() => {
    const h = window.__sandbox;
    h.pause();
    h.app.openPhoto();
    h.app.photo.change({ filter: 'postcard', gesture: 'flex', blur: 0.7 });
    h.app.photo.orbit.yaw = 0.5;
    h.app.photo.orbit.distance = 6;
    h.ff(0.5);
  });
  await shot('photo');
}
