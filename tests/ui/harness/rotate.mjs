/**
 * The rotate-your-phone card pauses the game, and turning back leaves the pause screen waiting:
 *
 *   node tools/shoot.mjs ui --touch --no-shot --query "screen=hud&backdrop=none" --script tests/ui/harness/rotate.mjs
 */
import { check, state, tap, tapAt, waitFor } from './lib.mjs';

export async function run(h) {
  let s = await state(h);
  check(s.screen === 'play' && !s.blocked, 'playing in landscape');
  // Frames can be seconds apart under software WebGL, so wait for time to move rather than sample it.
  const t0 = s.gameTime;
  await waitFor(h, (x) => x.gameTime > t0, 'the game to run', 30000);

  // Portrait: the card covers everything and the game stops.
  await h.page.setViewportSize({ width: 390, height: 844 });
  s = await waitFor(h, (x) => x.blocked, 'the rotate card');
  check(await h.page.isVisible('.rt.is-open'), 'the card is shown');
  check(s.screen === 'pause' && s.paused, `rotating mid-play opens the pause screen (${s.screen})`);
  check(s.calls.includes('rotate:true') && s.calls.includes('pause'), 'onRotate(true) and onPause were called');
  const t1 = s.gameTime;
  await h.wait(900);
  check((await state(h)).gameTime === t1, 'the game stays paused behind the card');
  await tapAt(h, 195, 640);
  check((await state(h)).presses.left === 0, 'a tap on the card presses no hand');
  await h.shot('rotate-portrait-card');

  // Landscape again: the card goes, the pause screen waits for the player.
  await h.page.setViewportSize({ width: 844, height: 390 });
  s = await waitFor(h, (x) => !x.blocked, 'the card to go');
  check(s.screen === 'pause' && s.paused, 'turning back shows the pause screen, not play');
  check(s.calls.includes('rotate:false'), 'onRotate(false) was called');
  check((await state(h)).gameTime === t1, 'still paused');
  await h.shot('rotate-back-paused');
  await tap(h, '[data-action="resume"]', 500);
  const t2 = (await state(h)).gameTime;
  await waitFor(h, (x) => x.gameTime > t2, 'resume to run the game again', 30000);
  h.log('rotate ok');
}
