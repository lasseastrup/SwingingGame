// The app flow end to end (PLAN §6): menu → Play → dive → play → pause → resume → quit.
// Run: node tools/shoot.mjs game --touch --no-shot --script tools/scripts/flow.mjs
export async function run(h) {
  const state = () => h.sandbox('state');
  const expect = async (want) => {
    const got = await state();
    if (got !== want) throw new Error(`expected state ${want}, got ${got}`);
    h.log(`state: ${got}`);
  };
  await expect('menu');
  await h.shot('01-menu');
  await h.sandbox('play');
  await h.wait(900);
  await h.shot('02-dive');
  // Game time runs slower than wall time when software rendering drops frames: wait for the state.
  await h.page.waitForFunction(() => window.__sandbox.state() === 'play', null, { timeout: 60000 });
  await expect('play');
  await h.shot('03-play');
  // Both hands, by touch: a press on each half of the screen.
  const { width, height } = h.page.viewportSize();
  await h.touch.down(1, width * 0.25, height * 0.6);
  await h.touch.down(2, width * 0.75, height * 0.6);
  await h.wait(200);
  await h.touch.up(1);
  await h.touch.up(2);
  await h.sandbox('pause');
  await expect('pause');
  await h.shot('04-pause');
  await h.sandbox('resume');
  await expect('play');
  await h.sandbox('quit');
  await expect('menu');
  h.log(`timing p95 ${(await h.sandbox('timing')).p95.toFixed(2)} ms`);
}
