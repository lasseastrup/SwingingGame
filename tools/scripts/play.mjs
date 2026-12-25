// A scripted session of the real game (PLAN §6, M3): menu → Play by touch → dive → about 25 s of
// swinging with both thumbs (alternating holds of 0.6–1.2 s) → the tutorial's last steps (a zip, the
// cut to its turning spot) → night on a midtown roof → a spark collected and saved → pause → menu (Continue)
// → a challenge from the list (its dive, rings and clock, Restart) → a challenge's results and Retry
// → menu → a lost and restored WebGL context, with screenshots on the way and the CPU cost of a
// frame at street level.
//
//   node tools/shoot.mjs game --touch --no-shot --script tools/scripts/play.mjs --query "quality=medium&controls=hands"
//
// Holds are timed in game time (the `gameTime` hook), not wall time: a software renderer runs the
// game slower than real time, and a 0.8 s hold must still be a swing rather than a tap. For the
// same reason screenshots may wait a long time for a frame.
import { join, resolve } from 'node:path';

export async function run(h) {
  // The harness's own shots give up after 30 s; these wait for slow software frames.
  const out = process.argv.indexOf('--out');
  const dir = resolve(out > 0 ? process.argv[out + 1] : 'shots/game');
  const shot = async (name) => {
    const path = join(dir, `${name}.png`);
    await h.page.screenshot({ path, timeout: 240000 });
    h.log(`shot ${path}`);
  };
  const { width, height } = h.page.viewportSize();
  const hands = { left: [width * 0.22, height * 0.62], right: [width * 0.78, height * 0.62] };
  const sb = (fn, ...a) => h.sandbox(fn, ...a);
  const gameTime = () => sb('gameTime');
  const untilGame = async (t) => h.page.waitForFunction((x) => window.__sandbox.gameTime() >= x, t, { timeout: 180000, polling: 40 });
  const state = () => sb('state');
  const snap = async () => {
    const s = await sb('snapshot');
    return s ? `${s.mode} ${s.speed.toFixed(1)} m/s alt ${s.altitude.toFixed(1)} m flow ${s.flow.toFixed(0)}` : 'none';
  };

  await h.page.waitForFunction(() => window.__sandbox.playable === true, null, { timeout: 180000 });
  await h.wait(1200);
  await shot('01-menu');
  const load = (await sb('stats')).world?.load;
  h.log(`load ${JSON.stringify(load)}`);

  // (With the story told: a new game begins with the commercial, and its car has no arms yet.)
  await h.page.evaluate(() => {
    const { progress } = window.__sandbox.app.story.host;
    progress.opened = true;
    progress.done.push('arms', 'pizza', 'hat', 'legs', 'ticket', 'cow', 'disguise', 'friends', 'moon', 'nana');
  });

  // Play, by touch on the menu's button.
  const play = await h.page.locator('[data-action="play"]').first().boundingBox();
  await h.touch.tap(play.x + play.width / 2, play.y + play.height / 2, 80);
  await h.page.waitForFunction(() => window.__sandbox.state() === 'dive', null, { timeout: 60000 });
  // Mid-dive: half way down (the dive takes 2.8 s of the app's clock).
  const dive = await sb('clock');
  await h.page.waitForFunction((t) => window.__sandbox.clock() >= t, dive + 1.4, { timeout: 180000, polling: 40 });
  await shot('02-dive');
  await h.page.waitForFunction(() => window.__sandbox.state() === 'play', null, { timeout: 180000 });
  await h.wait(400);
  await shot('03-roof');
  h.log(`on the roof: ${await snap()}`);

  // Swing: alternate sides, holding 0.6–1.2 s of game time with short gaps.
  const holds = [
    ['right', 0.9],
    ['left', 0.8],
    ['right', 1.1],
    ['left', 0.7],
    ['right', 1.0],
    ['left', 1.2],
    ['right', 0.8],
    ['left', 0.9],
    ['right', 0.6],
    ['left', 1.0],
    ['right', 1.1],
    ['left', 0.8],
    ['right', 0.9],
    ['left', 0.7],
    ['right', 1.0],
    ['left', 1.1],
    ['right', 0.8],
    ['left', 0.9],
    ['right', 1.2],
    ['left', 0.8],
    ['right', 0.9],
    ['left', 1.0],
    ['right', 0.7],
    ['left', 1.0],
  ];
  const shots = new Map([
    [0, 'first-swing'],
    [5, 'mid-swing'],
    [11, 'swing-12'],
    [17, 'swing-18'],
    [23, 'swing-24'],
  ]);
  const start = await gameTime();
  let id = 1;
  for (let i = 0; i < holds.length; i++) {
    const [hand, seconds] = holds[i];
    const t0 = await gameTime();
    await h.touch.down(id, ...hands[hand]);
    if (shots.has(i)) {
      await untilGame(t0 + seconds * 0.6);
      await shot(`04-${String(i + 1).padStart(2, '0')}-${shots.get(i)}`);
      h.log(`hold ${i + 1} (${hand}): ${await snap()}`);
    }
    await untilGame(t0 + seconds);
    await h.touch.up(id++);
    await untilGame(t0 + seconds + 0.2);
  }
  const played = (await gameTime()) - start;
  h.log(`played ${played.toFixed(1)} s of game time: ${await snap()}`);
  await shot('05-after-swinging');

  // The CPU cost of a frame where the hero is now (the loop paused, frames spaced out).
  const m = await sb('measure', 40, 300);
  h.log(`frame CPU ms: total ${JSON.stringify(m.total)} sim ${JSON.stringify(m.sim)} views ${JSON.stringify(m.views)} world ${JSON.stringify(m.world)} audio+HUD ${JSON.stringify(m.other)} render ${JSON.stringify(m.render)}`);
  h.log(`draw calls ${JSON.stringify(m.calls)} triangles ${JSON.stringify(m.triangles)}`);
  const stats = await sb('stats');
  h.log(`stats ${JSON.stringify({ tier: stats.tier, pixelRatio: stats.pixelRatio, memory: stats.memory, programs: stats.programs, heapMB: stats.heapMB, lod: stats.world?.lod, roads: stats.world?.roads, gpuMB: stats.world?.gpuMB, cascadeCells: stats.world?.cascadeCells })}`);
  h.log(`breakdown ${JSON.stringify(await breakdown(h))}`);

  // The tutorial's last steps: quick taps until one zips, then its last step cuts to a roof with
  // nothing in reach, where holding a side turns the hero.
  const tutorial = () => h.page.evaluate(() => {
    const t = window.__sandbox.app.ui.tutorial;
    return { active: t.active, step: t.step, phase: t.phase };
  });
  h.log(`tutorial after swinging: ${JSON.stringify(await tutorial())}`);
  for (let i = 0; i < 8; i++) {
    const t = await tutorial();
    if (!t.active || t.step === 'turn') break;
    // A tap zips only when it fires a line: wait (up to 3 s of game time) for an anchor in reach.
    const g0 = await gameTime();
    const ready = await h.page.waitForFunction(
      (until) => {
        const s = window.__sandbox.snapshot();
        if (s.targetRight.valid) return 'right';
        if (s.targetLeft.valid) return 'left';
        return window.__sandbox.gameTime() >= until ? 'right' : false;
      },
      g0 + 3,
      { timeout: 180000, polling: 40 },
    );
    const side = await ready.jsonValue();
    const t0 = await gameTime();
    await h.touch.down(id, ...hands[side]);
    await untilGame(t0 + 0.05);
    await h.touch.up(id++);
    await untilGame(t0 + 1.2);
  }
  const turn = await tutorial();
  if (turn.step === 'turn') {
    const c0 = await sb('clock');
    await h.page.waitForFunction((t) => window.__sandbox.clock() >= t, c0 + 1, { timeout: 180000, polling: 40 });
    await shot('06-tutorial-turn');
    h.log(`turning spot: ${await snap()}`);
    const t0 = await gameTime();
    await h.touch.down(id, ...hands.left);
    await untilGame(t0 + 1.2);
    await h.touch.up(id++);
    await untilGame(t0 + 1.6);
  }
  h.log(`tutorial at the end: ${JSON.stringify(await tutorial())}; settings ${JSON.stringify(await sb('settings', {}))}`);

  // Night (DESIGN §9.7): the time of day set to night, a roof in midtown, then a couple of swings.
  const dayTime = (await sb('settings', {})).timeOfDay;
  await sb('settings', { timeOfDay: 'night' });
  await sb('teleportNear', 260, 0);
  const night = await sb('clock');
  await h.page.waitForFunction((t) => window.__sandbox.clock() >= t, night + 0.5, { timeout: 180000, polling: 40 });
  await shot('07-night-roof');
  for (const [hand, seconds] of [
    ['right', 1.0],
    ['left', 0.9],
    ['right', 1.0],
  ]) {
    const t0 = await gameTime();
    await h.touch.down(id, ...hands[hand]);
    await untilGame(t0 + seconds);
    if (hand === 'left') await shot('08-night-swing');
    await h.touch.up(id++);
    await untilGame(t0 + seconds + 0.2);
  }
  h.log(`night: ${await snap()}`);
  await sb('settings', { timeOfDay: dayTime });

  // Free Swing's sparks: put the hero on one, and see it collected and saved on the device.
  const saved = (await sb('content')).saved;
  const spark = await h.page.evaluate(() => {
    const app = window.__sandbox.app;
    const s = app.content.sparks.find((k) => !app.freeSwing.isCollected(k.id));
    return s ? [s.position.x, s.position.y, s.position.z] : null;
  });
  if (spark) {
    const rho = Math.hypot(spark[0], spark[2]);
    await sb('teleport', spark, [spark[2] / rho, 0, -spark[0] / rho]);
    const t = await gameTime();
    await untilGame(t + 0.3);
    h.log(`sparks saved: ${saved} -> ${(await sb('content')).saved}; HUD ${JSON.stringify((await sb('mode')).status.sparks)}`);
  }

  // Pause and back to the menu, by touch on the HUD's pause button and the pause screen.
  const pause = await h.page.locator('[data-action="pause"]').first().boundingBox();
  await h.touch.tap(pause.x + pause.width / 2, pause.y + pause.height / 2, 80);
  await h.page.waitForFunction(() => window.__sandbox.state() === 'pause', null, { timeout: 60000 });
  await h.wait(500);
  await shot('09-pause');
  const quit = await h.page.locator('[data-action="quit"]').first().boundingBox();
  await h.touch.tap(quit.x + quit.width / 2, quit.y + quit.height / 2, 80);
  await h.page.waitForFunction(() => window.__sandbox.state() === 'menu', null, { timeout: 60000 });
  await h.wait(800);
  await shot('10-menu-again');

  // A challenge from the menu's list, by touch: the dive to its start, its rings and clock, Restart.
  h.log(`content ${JSON.stringify(await sb('content'))}`);
  const tap = async (selector) => {
    const b = await h.page.locator(selector).first().boundingBox();
    await h.touch.tap(b.x + b.width / 2, b.y + b.height / 2, 80);
  };
  await tap('[data-action="challenges"]');
  await h.wait(800);
  await shot('11-challenges');
  await tap('[data-action="challenge"][data-id="rings-avenue"]');
  await h.page.waitForFunction(() => window.__sandbox.state() === 'play', null, { timeout: 300000 });
  await h.wait(400);
  await shot('12-challenge-start');
  for (const [hand, seconds] of [
    ['right', 1.0],
    ['left', 0.9],
    ['right', 1.0],
    ['left', 0.9],
  ]) {
    const t0 = await gameTime();
    await h.touch.down(id, ...hands[hand]);
    await untilGame(t0 + seconds);
    await h.touch.up(id++);
    await untilGame(t0 + seconds + 0.2);
  }
  await shot('13-challenge-running');
  h.log(`challenge: ${JSON.stringify(await sb('mode'))}`);
  await tap('[data-action="pause"]');
  await h.page.waitForFunction(() => window.__sandbox.state() === 'pause', null, { timeout: 60000 });
  await h.wait(500);
  await shot('14-challenge-pause');
  await tap('[data-action="restart"]');
  await h.page.waitForFunction(() => window.__sandbox.state() === 'play', null, { timeout: 60000 });
  const r0 = await sb('clock');
  await h.page.waitForFunction((t) => window.__sandbox.clock() >= t, r0 + 0.3, { timeout: 180000, polling: 40 });
  await shot('15-challenge-restarted');
  h.log(`after restart: ${JSON.stringify(await sb('mode'))}`);

  // The results screen: the Summit, started with a press and then finished by moving the hero to
  // its goal (a check of the app's end-of-challenge flow, not a run), then Retry.
  await sb('challenge', 'summit');
  const s0 = await gameTime();
  await h.touch.down(id, ...hands.right);
  await untilGame(s0 + 0.3);
  await h.touch.up(id++);
  const goal = await h.page.evaluate(() => {
    const g = window.__sandbox.app.mode.course.goal;
    return [g.x, g.y, g.z];
  });
  await sb('teleport', goal, [1, 0, 0]);
  await h.page.waitForFunction(() => window.__sandbox.state() === 'results', null, { timeout: 180000 });
  await h.wait(800);
  await shot('16-results');
  h.log(`results: ${JSON.stringify(await sb('mode'))}`);
  await tap('[data-action="retry"]');
  await h.page.waitForFunction(() => window.__sandbox.state() === 'play', null, { timeout: 60000 });
  const q0 = await sb('clock');
  await h.page.waitForFunction((t) => window.__sandbox.clock() >= t, q0 + 0.3, { timeout: 180000, polling: 40 });
  await shot('17-retry');
  h.log(`after retry: ${JSON.stringify(await sb('mode'))}`);
  await tap('[data-action="pause"]');
  await h.page.waitForFunction(() => window.__sandbox.state() === 'pause', null, { timeout: 60000 });
  await tap('[data-action="quit"]');
  await h.page.waitForFunction(() => window.__sandbox.state() === 'menu', null, { timeout: 60000 });
  const types = await sb('events');
  const count = {};
  for (const t of types) count[t] = (count[t] ?? 0) + 1;
  h.log(`events ${JSON.stringify(count)}`);
  const audio = await h.page.evaluate(() => {
    const a = window.__sandbox.app.views.audio;
    const i = a.info();
    const b = i.bank;
    return { state: a.state, scene: i.scene, layers: i.layers, voices: i.voices, bank: { totalMs: b.totalMs, mainThreadMs: b.mainThreadMs, buffers: b.buffers, MB: +(b.bytes / 1048576).toFixed(1), error: b.error } };
  });
  h.log(`audio ${JSON.stringify(audio)}`);

  // A lost WebGL context (iOS drops it under memory pressure) comes back with the world drawn again.
  await sb('loseContext');
  await h.wait(500);
  await sb('restoreContext');
  const back = await sb('clock');
  await h.page.waitForFunction((t) => window.__sandbox.clock() >= t, back + 0.3, { timeout: 180000, polling: 40 });
  await shot('18-context-restored');
  h.log(`state at the end: ${await state()}`);
}

/**
 * Draw calls and triangles of one frame (every pass: the near shadow cascade, the scene, post),
 * then without each part of the world in turn, and the scene pass alone: where a frame's work goes.
 */
function breakdown(h) {
  return h.page.evaluate(async () => {
    const app = window.__sandbox.app;
    const world = app.world;
    const r = app.renderer;
    r.setAnimationLoop(null);
    await new Promise((res) => setTimeout(res, 300));
    const measure = () => {
      r.info.reset();
      app.step(1 / 60, performance.now());
      return [r.info.render.calls, r.info.render.triangles];
    };
    const parts = {
      roads: world.roads?.group,
      furniture: world.furniture?.group,
      buildings: world.buildings?.group,
      // The hero, the effects and the modes' sparks and rings; then the modes' part alone.
      dynamic: world.dynamicGroup,
      modes: app.modesView?.root,
      terrain: world.planet.view.terrain,
      ocean: world.planet.view.ocean,
    };
    const all = measure();
    const out = { all: { calls: all[0], triangles: all[1] } };
    for (const [k, g] of Object.entries(parts)) {
      if (!g) continue;
      g.visible = false;
      const m = measure();
      g.visible = true;
      out[k] = { calls: all[0] - m[0], triangles: all[1] - m[1] };
    }
    // The countryside's props, drawn whenever the planet decides they may show over the horizon.
    const view = world.planet.view;
    view.setPropsVisible(false);
    const np = measure();
    view.setPropsVisible(true);
    out.countrysideProps = { calls: all[0] - np[0], triangles: all[1] - np[1] };
    // The scene pass and post alone: the shadow squares round the hero off for one render.
    world.planet.setShadowFocus(null);
    r.info.reset();
    world.planet.render(r, app.camera, 1 / 60);
    out.withoutCascade = { calls: r.info.render.calls, triangles: r.info.render.triangles };
    app.last = performance.now();
    r.setAnimationLoop(() => app.frame());
    return out;
  });
}
