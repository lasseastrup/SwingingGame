/**
 * Portraits of the hero in the real game, for `tools/shoot.mjs game`: the city's light, streets and
 * traffic, with the camera put round the car instead of behind it.
 *
 *   SHOTS='[{"name":"day","tod":"day","angle":30,"dist":5}]' \
 *     node tools/shoot.mjs game --size 1280x640 --dpr 1 --no-shot --query quality=high \
 *     --script tools/scripts/hero.mjs --out shots/car
 *
 * Every shot: { name, at: [x, z] (chart metres; stays where it is when left out), tod, look: {...},
 *   angle (degrees round the car: 0 from ahead, 90 from its left, 180 from behind), elev, dist, fov,
 *   ly (height looked at), wear: { hat, gloves, … }, gesture, mood, carry: { item, … }, acts: {...}
 *   (written straight into HeroActing), stick: [x, y], action: true,
 *   run (s, before the acting starts), time (s, after it), chase: true (the game's own camera),
 *   burst: [kind, scale] or event: {…a GameEvent, its position filled in}, thrown at `where`: [left, up,
 *   ahead] of the feet (m), `after` seconds before the picture (0.15), bursts: [[kind, scale, [l, u, a]], …] }
 */
export async function run(h) {
  const sb = (fn, ...a) => h.sandbox(fn, ...a);
  await h.page.waitForFunction(() => window.__sandbox.playable === true, null, { timeout: 90000 });
  const shots = JSON.parse(process.env.SHOTS || '[{"name":"hero"}]');
  let tod = shots[0].tod ?? 'day';
  await sb('settings', { tutorialDone: true, timeOfDay: tod });
  await sb('play');
  await sb('ff', 3.2, 30, false);
  await h.page.addStyleTag({ content: '* { visibility: hidden !important; } canvas { visibility: visible !important; }' });
  for (const s of shots) {
    if (s.tod && s.tod !== tod) {
      await sb('settings', { timeOfDay: (tod = s.tod) });
      // The hour only moves on when a frame is drawn, and the car's lamps go by the hour.
      await h.page.evaluate(draw, s);
    }
    if (s.at) {
      await sb('teleportNear', s.at[0], s.at[1]);
      await sb('ff', 1.4, 60, false);
    }
    if (s.wear) await h.page.evaluate((w) => window.__sandbox.app.views.character.applyLoadout({ paint: 'classic', gloves: 'white', hat: 'none', eyes: 'standard', wheels: 'standard', horn: 'honk', trail: 'none', bell: 'ding', ...w }), s.wear);
    if (s.stick) await sb('stick', s.stick[0], s.stick[1]);
    if (s.action !== undefined) await sb('action', s.action);
    if (s.run) await sb('ff', s.run, 60, false);
    await h.page.evaluate((s) => {
      const acts = window.__sandbox.app.playing.acts;
      acts.gesture(s.gesture ?? null, s.length ?? 0);
      acts.mood = s.mood ?? 'neutral';
      Object.assign(acts.out, { arms: 1, leftGone: false, rightGone: false, disguise: false, ...(s.acts ?? {}) });
      Object.assign(acts.out.carry, { item: null, hand: 'left', roof: false, count: 1, leanX: 0, leanZ: 0, ...(s.carry ?? {}) });
    }, s);
    const bursts = [...(s.bursts ?? []), ...(s.burst ? [[...s.burst, s.where]] : [])];
    const thrown = bursts.length > 0 || s.event;
    await sb('ff', s.time ?? 0.8, 60, !!s.chase && !thrown);
    if (thrown) {
      await h.page.evaluate(
        ({ bursts, event, where }) => {
          const { app } = window.__sandbox;
          const c = app.sim.current;
          const V = () => app.camera.position.clone();
          const up = V().copy(c.up);
          const ahead = V().copy(c.heading);
          const left = V().crossVectors(up, ahead);
          const place = ([l, u, a]) => V().copy(c.position).addScaledVector(up, u - 1).addScaledVector(left, l).addScaledVector(ahead, a);
          const fx = app.views.effects;
          for (const [kind, scale, at] of bursts) fx.burst(kind, place(at ?? [1.4, 1.4, 0.6]), up, scale ?? 1);
          if (event) fx.onEvent({ position: place(where ?? [1.4, 1.4, 0.6]), ...event });
        },
        { bursts, event: s.event ?? null, where: s.where },
      );
      await sb('ff', s.after ?? 0.15, 60, !!s.chase);
    }
    if (!s.chase) await h.page.evaluate(draw, s);
    await h.shot(s.name);
    if (s.stick) await sb('stick', 0, 0);
    if (s.action) await sb('action', false);
  }
  h.log(JSON.stringify(await h.page.evaluate(() => {
    const { app } = window.__sandbox;
    return { programs: app.renderer.info.programs?.length, profile: app.profile };
  })));
}

/** In the page: stand the camera round the car and draw one frame. */
async function draw(s) {
  const { newLook } = await import('/src/contracts/look.ts');
  const app = window.__sandbox.app;
  const world = app.world;
  const c = app.sim.current;
  const V = () => app.camera.position.clone();
  const up = V().copy(c.up);
  const ahead = V().copy(c.heading);
  ahead.addScaledVector(up, -ahead.dot(up)).normalize();
  const left = V().crossVectors(up, ahead);
  const a = ((s.angle ?? 30) * Math.PI) / 180;
  const e = ((s.elev ?? 10) * Math.PI) / 180;
  const feet = V().copy(c.position).addScaledVector(up, -1);
  const target = feet.clone().addScaledVector(up, s.ly ?? 0.75);
  const d = s.dist ?? 5;
  const position = target.clone().addScaledVector(ahead, Math.cos(a) * Math.cos(e) * d).addScaledVector(left, Math.sin(a) * Math.cos(e) * d).addScaledVector(up, Math.sin(e) * d);
  const pose = { position, target, up, fov: s.fov ?? 35, shift: 0 };
  Object.assign(world.look, newLook(), s.look ?? {}, { snap: true });
  app.showPlayViews?.(!s.bare);
  world.planet.cityGlow?.finish();
  for (let i = 0; i < 3; i++) {
    world.look.snap = true;
    world.applyCamera(app.camera, pose, 'street');
    world.update(1 / 60, app.camera, pose, c.position);
    world.render(app.renderer, app.camera, 1 / 60);
    await new Promise((r) => setTimeout(r, 30));
  }
}
