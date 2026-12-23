/**
 * What goes on in the streets (`src/story/moments.ts`), stopped for by the story's robot and
 * photographed as it goes, one after another in one browser, for `tools/shoot.mjs game`:
 *
 *   MOMENT=queue,learner node tools/shoot.mjs game --size 844x390 --dpr 1 --no-shot \
 *     --query quality=low --script tools/scripts/moments.mjs --out shots/moments
 *
 * MOMENT is their ids (commas), DONE the missions already behind the car (all of them unless told
 * otherwise), FOR the longest to look at one (seconds), EVERY the time between two pictures, PACE how
 * long the robot waits between two deeds, TOD the time of day.
 */
const ALL = 'arms,pizza,hat,legs,ticket,cow,disguise,friends,moon,nana';

export async function run(h) {
  const sb = (fn, ...a) => h.sandbox(fn, ...a);
  const n = (k, d) => Number(process.env[k] ?? d);
  await h.page.waitForFunction(() => window.__sandbox.playable === true, null, { timeout: 90000 });
  await sb('settings', { tutorialDone: true, timeOfDay: process.env.TOD || 'day' });
  await sb('gameClock');
  for (const id of (process.env.MOMENT || 'queue').split(',')) {
    await sb('robot', false);
    await sb('moment', id, (process.env.DONE ?? ALL).split(',').filter(Boolean));
    // Until it has found itself a street.
    for (let i = 0; i < 12 && (await sb('storyState')).markers === 0; i++) await sb('ff', 1, 30, false);
    await sb('robot', true, { pace: n('PACE', 2.5) });
    const every = n('EVERY', 1.5);
    let last = '';
    for (let at = every; at <= n('FOR', 26); at += every) {
      await sb('ff', every, 30, true);
      await h.shot(`${id}-${String(Math.round(at * 10)).padStart(4, '0')}`);
      const st = await sb('storyState');
      const line = `${st.held ? 'scene' : 'play'} “${st.objective ?? ''}” ${st.markers} marked`;
      if (line !== last) h.log(id, at.toFixed(1), line);
      last = line;
      if (st.markers === 0 && at > 4 && !st.held) break;
    }
  }
}
