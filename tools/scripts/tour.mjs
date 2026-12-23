/**
 * A quick look round the city for `tools/shoot.mjs game`: drops the hero near each spot, plays a few
 * seconds undrawn (`__sandbox.ff`) and takes one picture. About five seconds a spot.
 *
 *   SPOTS="tower:48:96:2:0:1,oldtown:-260:180:1.5" TOD=night \
 *     node tools/shoot.mjs game --size 1280x640 --dpr 1 --no-shot --query quality=high \
 *     --script tools/scripts/tour.mjs --out shots/tour
 *
 * A spot is `name:chartX:chartZ[:seconds[:stickX:stickY]]`: a roof near those chart metres, how long
 * to play before the picture, and where the stick is held. TOD is the time of day (default golden).
 */
export async function run(h) {
  const sb = (fn, ...a) => h.sandbox(fn, ...a);
  await h.page.waitForFunction(() => window.__sandbox.playable === true, null, { timeout: 90000 });
  await sb('settings', { tutorialDone: true, timeOfDay: process.env.TOD || 'golden' });
  // (A new game opens with the commercial; this one has seen it.)
  await h.page.evaluate(() => {
    const { story } = window.__sandbox.app;
    if (story) story.host.progress.opened = true;
  });
  await sb('play');
  await sb('ff', 3.2, 30, false);
  for (const s of (process.env.SPOTS || 'downtown:48:96').split(',')) {
    const [name, x, z, secs, sx, sy] = s.split(':');
    await sb('teleportNear', Number(x), Number(z));
    await sb('stick', Number(sx ?? 0), Number(sy ?? 0));
    await sb('ff', Number(secs ?? 1.5), 60, true);
    await h.shot(name);
    const st = await sb('snapshot');
    h.log(name, st.mode, `${st.speed.toFixed(1)} m/s`, `${st.altitude.toFixed(1)} m up`);
  }
}
