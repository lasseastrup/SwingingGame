/**
 * Results buttons and the whole tutorial with touch only:
 *
 *   node tools/shoot.mjs ui --touch --no-shot --query "screen=results&medal=gold&backdrop=none&controls=hands" --script tests/ui/harness/play.mjs
 *
 * The tutorial runs on the sandbox's input-driven stand-in game: a held side attaches a line, a
 * release 0.7–1.1 s after the press is perfect and a tap under 0.18 s zips (timed from the touch
 * events' own timestamps, as the game does), and after 3.2 s of game time without a line the hero
 * is on the ground in a plaza with nothing to swing from. Conditions the tutorial times itself are
 * awaited by polling, since software rendering runs the game slower than the clock.
 */
import { check, state, tap, waitFor } from './lib.mjs';

/** Hold a finger down for `seconds` (real time, which is what release timing uses). */
async function hold(h, id, x, y, seconds) {
  await h.touch.down(id, x, y);
  await h.wait(seconds * 1000);
  await h.touch.up(id);
}

const step = (h, id) => waitFor(h, (s) => s.tutorial.step === id && s.tutorial.phase === 'prompt', `the "${id}" prompt`, 30000);

export async function run(h) {
  // Results: Retry, Next and Menu.
  let s = await state(h);
  check(s.screen === 'results', 'results shown');
  await tap(h, '[data-action="retry"]');
  s = await state(h);
  check(s.screen === 'play' && s.calls.at(-1) === 'challenge:ring-midtown', `Retry restarts the challenge (${s.calls.at(-1)})`);
  await h.sandbox('results', 'silver');
  await h.wait(400);
  await tap(h, '[data-action="next"]');
  s = await state(h);
  check(s.screen === 'play' && s.calls.at(-1) === 'challenge:ring-oldtown', `Next starts the next challenge (${s.calls.at(-1)})`);
  await h.sandbox('results', 'none');
  await h.wait(500);
  await h.shot('play-results-none');
  await tap(h, '[data-screen="results"] [data-action="quit"]');
  s = await state(h);
  check(s.screen === 'menu' && s.calls.at(-1) === 'quit', 'Menu quits to the menu');
  check(s.presses.left + s.presses.right === 0, 'no results button pressed a hand');

  // The tutorial, played with touch.
  await h.sandbox('tutorialStart');
  const { width: W, height: H } = h.page.viewportSize();
  const L = [W * 0.25, H * 0.5];
  const R = [W * 0.75, H * 0.5];
  await step(h, 'hold-right');
  await h.shot('play-tutorial-hold-right');
  const t0 = (await state(h)).gameTime;
  await h.touch.down(1, ...R);
  await step(h, 'let-go');
  await h.touch.up(1);
  await step(h, 'hold-left');
  await h.touch.down(2, ...L);
  await step(h, 'alternate');
  await h.touch.up(2);
  await hold(h, 3, ...R, 0.4);
  await hold(h, 4, ...L, 0.4);
  await step(h, 'upswing');
  await hold(h, 5, ...R, 0.85);
  s = await waitFor(h, (x) => x.tutorial.phase === 'praise', 'praise for the upswing');
  await h.wait(250);
  await h.shot('play-tutorial-perfect');
  await step(h, 'zip');
  await h.touch.down(6, ...R);
  await h.touch.up(6);
  await step(h, 'turn');
  await waitFor(h, (x) => x.mode === 'running', 'the hero to land', 30000);
  // Hold a side on the ground until the tutorial has seen half a second of it.
  await h.touch.down(7, ...L);
  s = await waitFor(h, (x) => !x.tutorial.active, 'the tutorial to finish', 30000);
  await h.touch.up(7);
  check(s.tutorialDone === false, 'finished, not skipped');
  check(s.settings.tutorialDone === true && s.calls.includes('tutorialDone'), 'tutorialDone saved and reported');
  h.log(`tutorial played through in ${(s.gameTime - t0).toFixed(1)} s of game time`);
}
