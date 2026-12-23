/**
 * A mission played by the story's robot (`src/story/robot.ts`) and photographed as it goes, for
 * `tools/shoot.mjs game`: undrawn between the pictures, so a five-minute mission takes about one.
 *
 *   MISSION=pizza DONE=arms EVERY=3 FOR=120 node tools/shoot.mjs game --size 1280x640 --dpr 1 --no-shot \
 *     --query quality=medium --script tools/scripts/story.mjs --out shots/pizza
 *
 * MISSION is its id, DONE the missions already behind it (commas), FROM and FOR the part to look at
 * (seconds), EVERY the time between two pictures, PACE how long the robot waits between two deeds,
 * SKIP=1 to skip the scenes, ROBOT=0 to leave the car alone. TOD is the time of day.
 * The pictures are numbered by the second they were taken at.
 */
export async function run(h) {
  const sb = (fn, ...a) => h.sandbox(fn, ...a);
  const n = (k, d) => Number(process.env[k] ?? d);
  await h.page.waitForFunction(() => window.__sandbox.playable === true, null, { timeout: 90000 });
  await sb('settings', { tutorialDone: true, timeOfDay: process.env.TOD || 'golden' });
  await sb('gameClock');
  const id = process.env.MISSION || 'arms';
  if (id === 'begin') await sb('play');
  else await sb('mission', id, (process.env.DONE || '').split(',').filter(Boolean));
  if (n('ROBOT', 1)) await sb('robot', true, { skip: n('SKIP', 0) === 1, pace: n('PACE', 2.5) });
  const every = n('EVERY', 3);
  const from = n('FROM', 0);
  if (from > 0) await sb('ff', from, 30, false);
  let at = from;
  let last = '';
  while (at < from + n('FOR', 60)) {
    await sb('ff', every, 30, true);
    at += every;
    await h.shot(String(Math.round(at * 10)).padStart(5, '0'));
    const st = await sb('storyState');
    const line = `${st.mission} ${st.held ? 'scene' : 'play'} “${st.objective ?? ''}”`;
    if (line !== last) h.log(at.toFixed(1), line);
    last = line;
    if (!st.mission && st.done.includes(id)) break;
  }
  h.log('robot', (await sb('robotLog')).slice(-40).join(' | '));
}
