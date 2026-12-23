/**
 * A run of the swinging bot (tools/bots/feel.mjs --record), played again in the game itself with the same
 * thumbs, and pictures of it on one sheet: what the numbers look like.
 *
 *   node tools/bots/feel.mjs --play street --thumb hold --runs 1 --record shots/feel/tape
 *   REPLAY=shots/feel/tape/street-hold-0.json node tools/shoot.mjs game --script tools/scripts/replay.mjs \
 *     --size 640x360 --dpr 1 --query "quality=medium" --no-shot
 *
 * REPLAY_FROM, REPLAY_EVERY, REPLAY_COUNT: the first picture (s), the time between two (s), how many.
 * REPLAY_CLOSE=0.3: only that much of the picture, round the car (with --dpr 2 or 3, to see how it hangs).
 */
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const DONE = 'arms,pizza,hat,legs,ticket,cow,disguise,friends,moon,nana'.split(',');

export async function run(h) {
  const { page } = h;
  const tape = JSON.parse(readFileSync(process.env.REPLAY, 'utf8'));
  const from = Number(process.env.REPLAY_FROM ?? 0.2);
  const every = Number(process.env.REPLAY_EVERY ?? 0.2);
  const count = Number(process.env.REPLAY_COUNT ?? 24);
  const { width, height } = page.viewportSize();
  const close = Number(process.env.REPLAY_CLOSE ?? 0);
  await page.waitForFunction(() => window.__sandbox.playable === true, null, { timeout: 240000 });
  await h.sandbox('settings', { tutorialDone: true, timeOfDay: 'day' });
  await h.sandbox('gameClock');
  await h.sandbox('moment', 'queue', DONE);
  await h.sandbox('ff', 1, 30, false);
  await page.evaluate((tape) => {
    const p = tape.position, d = tape.heading;
    window.__sandbox.teleport([p.x, p.y, p.z], [d.x, d.y, d.z]);
    const pl = window.__sandbox.app.sim.sim.player;
    pl.standing = false;
    pl.supported = false;
    Object.assign(pl.v, tape.velocity);
    window.__tape = { frames: tape.frames, i: 0, down: false };
  }, tape);
  const pictures = [];
  let t = 0;
  for (let k = 0; k < count; k++) {
    const until = from + k * every;
    const seen = await page.evaluate((frames) => {
      const s = window.__sandbox, tape = window.__tape;
      for (let n = 0; n < frames && tape.i < tape.frames.length; n++) {
        const [x, y, down] = tape.frames[tape.i++];
        s.stick(x, y);
        if (Boolean(down) !== tape.down) s.action((tape.down = Boolean(down)));
        s.ff(1 / 60, 60, n === frames - 1);
      }
      const now = s.app.sim.sim.snapshot;
      return { over: tape.i >= tape.frames.length, speed: now.speed, mode: now.mode, high: now.altitude };
    }, Math.max(1, Math.round((until - t) * 60)));
    t = until;
    const clip = close ? { x: (width * (1 - close)) / 2, y: height * (0.58 - close / 2), width: width * close, height: height * close } : undefined;
    pictures.push({ image: (await page.screenshot({ type: 'jpeg', quality: 80, clip })).toString('base64'), label: `${t.toFixed(1)} s · ${seen.speed.toFixed(0)} m/s · ${seen.high.toFixed(0)} m up · ${seen.mode}` });
    if (seen.over) break;
  }
  // All of them on one sheet.
  const across = Number(process.env.REPLAY_ACROSS ?? 4);
  const sheet = await page.context().newPage();
  await sheet.setViewportSize({ width: across * width, height: Math.ceil(pictures.length / across) * height });
  await sheet.setContent(`<body style="margin:0;display:flex;flex-wrap:wrap;background:#000">${pictures.map((p) => `<div style="position:relative;width:${width}px;height:${height}px"><img src="data:image/jpeg;base64,${p.image}" style="width:100%;height:100%"><b style="position:absolute;left:6px;top:4px;color:#fff;font:14px sans-serif;text-shadow:0 0 3px #000,0 0 3px #000">${p.label}</b></div>`).join('')}</body>`);
  const file = `${process.env.REPLAY_OUT ?? 'shots'}/${basename(process.env.REPLAY, '.json')}${process.env.REPLAY_NAME ?? ''}.jpg`;
  await sheet.screenshot({ path: file, type: 'jpeg', quality: 82 });
  h.log(file);
}
