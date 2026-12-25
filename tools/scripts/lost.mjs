/**
 * Takes the graphics card away from the game, at every stage of it, and looks whether all of it is there again
 * afterwards (docs/DESIGN.md §15.8):
 *
 *   WHEN=film,menu,street,night,garage,moon node tools/shoot.mjs game --size 640x360 --dpr 1 --no-shot \
 *     --query quality=low --script tools/scripts/lost.mjs --out shots/lost
 *
 * - `film`, `menu`, `street`, `night`, `rain`, `garage`, `moon`: a moment is drawn, the card is taken away and
 *   given back, and the same moment is drawn again: it should be the same picture. (With `quality=low`: any
 *   other tier goes one down when this happens. `film` is the commercial, which only a new game has: it has to
 *   come first.)
 * - `shaping`, `painting`, `early`, `wanted`, `dive`: while the planet is being made, while its shaders are, in the
 *   menu before the city is ready, with Play pressed by then, and on the way down to the street. Each on a new
 *   page; the game should get to where it was going.
 *
 * KILL=1 has nothing to do with WHEN: the browser's graphics process is killed under the menu, as a driver on a
 * real computer may do it, and the game has to be there again and to play. KILL=2 kills it twice, which makes the
 * browser keep the page from the card for two minutes: the card with what helps has to be up, and F5 to help.
 * KILL=script loads the page afresh by a script in between, which the browser says no to as well: the game starts
 * without a picture and has to say so. (three.js says so too: three errors on the console belong to it.) KILL=wait
 * has the patience to see whether the game comes back by itself, as the card says (two minutes).
 *
 * With `--init tools/device/slowDriver.js` and `driver=300` it is an error if anything is drawn before the driver has
 * finished with it: that is what the second loss used to come from.
 */
import { stand, toTheMoon } from './moon.mjs';

export async function run(h) {
  const sb = (fn, ...a) => h.sandbox(fn, ...a);
  const until = (f, arg = null, timeout = 200000) => h.page.waitForFunction(f, arg, { timeout, polling: 40 });
  const playable = () => until(() => window.__sandbox?.playable === true);
  const troubles = [];
  const say = (ok, line) => {
    h.log(`${ok ? '' : 'NOT GOOD: '}${line}`);
    if (!ok) troubles.push(line);
  };
  const about = () => h.page.evaluate(() => {
    const { app } = window.__sandbox;
    const open = (sel) => document.querySelector(sel)?.classList.contains('is-open') ?? false;
    return { state: app.state, screen: app.ui.screen, set: app.studio?.current ?? null, loader: open('.ld'), label: document.querySelector('.ld__label')?.textContent, card: open('.sb') ? document.querySelector('.sb').innerText.replace(/\s+/g, ' ') : null, tier: app.quality.quality.tier, playable: window.__sandbox.playable };
  });
  /** Away for as long as the browser takes over it, and back; how long until there was something to see again. */
  const lose = async (away = 700) => {
    await sb('loseContext');
    await h.wait(away);
    const during = await about();
    const t = Date.now();
    await sb('restoreContext');
    return { during, back: `${((Date.now() - t) / 1000).toFixed(1)} s` };
  };

  // -------------------------------------------------------------------------------------------
  // A moment, before and after

  const FROM_STORY = 'arms,pizza,hat,legs,ticket,cow,disguise,friends,moon,nana'.split(',');
  const street = async (settings, look) => {
    await sb('settings', { tutorialDone: true, ...settings });
    // (With the story told, or it comes to fetch the car.)
    if ((await sb('state')) === 'menu') await sb('moment', 'queue', FROM_STORY);
    await sb('ff', 0.6, 30, false);
    await h.page.evaluate((look) => {
      const { app } = window.__sandbox;
      Object.assign(app.world.look, look, { snap: true });
    }, look ?? { rain: 0, wet: 0 });
    // (Until the eye is used to it: a day after a night starts out too bright, and a loss is a cut, after which it is not.)
    await sb('ff', 6, 30, false);
  };
  const MOMENTS = {
    film: async () => {
      await sb('play');
      await sb('ff', 7, 30, false);
    },
    menu: async () => {
      if ((await sb('state')) !== 'menu') await sb('quit');
      await sb('ff', 0.5, 30, false);
    },
    street: () => street({ timeOfDay: 'golden' }),
    night: () => street({ timeOfDay: 'night' }),
    rain: () => street({ timeOfDay: 'day' }, { rain: 1, wet: 1 }),
    garage: async () => {
      if ((await sb('state')) !== 'menu') await sb('quit');
      await sb('garage');
      await sb('ff', 1.2, 30, false);
    },
    moon: async () => {
      await street({ timeOfDay: 'golden' });
      await h.page.evaluate(toTheMoon, 22.6);
      // (Its stand-in is put into the sky with nobody asked: the mission has the real one compiled first.)
      await h.page.evaluate(() => window.__sandbox.app.world.precompile(window.__sandbox.app.camera));
      await h.page.evaluate(stand, { spot: [84, 8] });
      await sb('ff', 1.5, 60, false);
    },
  };
  /** Without the interface, which is in front of a game that is paused. */
  const shot = async (name) => {
    const ui = (on) => h.page.evaluate((on) => void (document.querySelector('.ps-ui').style.opacity = on ? '' : '0'), on);
    await ui(false);
    await h.page.evaluate(picture, 'shown');
    await h.shot(name);
    await ui(true);
  };
  const still = async (when) => {
    await playable();
    await h.page.evaluate(() => window.__sandbox.app.renderer.setAnimationLoop(null));
    await MOMENTS[when]();
    const was = await about();
    // The picture of a game that is paused, which is what the loss leaves behind.
    await sb('pause');
    // (A city that has just been made works out its lamps' light and more over the first seconds: not in between.)
    let before = await h.page.evaluate(picture, 'before');
    for (let i = 0; i < 8; i++) {
      await h.wait(800);
      if ((await h.page.evaluate(picture, 'after')).differ === 0) break;
      before = await h.page.evaluate(picture, 'before');
    }
    await shot(`${when}-before`);
    await sb('resume');
    const { during, back } = await lose();
    const after = await about();
    const now = await h.page.evaluate(picture, 'after');
    await shot(`${when}-after`);
    const line = `${when}: ${was.state}${was.set ? ` (${was.set})` : ''} → ${during.state}, “${during.label}” → ${after.state}${after.set ? ` (${after.set})` : ''} after ${back}; ${now.differ} of ${now.pixels} pixels differ, by ${now.most} at most; light ${before.light} → ${now.light}`;
    const paused = was.state === 'play' ? 'pause' : was.state;
    say(during.loader && !after.loader && after.state === paused && after.set === was.set && before.light > 4 && now.differ < now.pixels / 500, line);
    if (when === 'garage') await h.page.evaluate(() => window.__sandbox.app.desk.closeGarage());
    if (when === 'moon') await h.page.evaluate(() => window.__sandbox.app.visit(null));
    if (after.state === 'pause') await sb('resume');
    // From a set the car goes back to the city, which it was not in when all was painted again.
    if (when === 'film') await sb('quit');
    if (was.set) await h.page.evaluate(picture, 'home');
  };

  // -------------------------------------------------------------------------------------------
  // On the way to somewhere

  const AT = {
    shaping: () => window.__sandbox?.app?.state === 'loading' && !window.__sandbox.app.world,
    painting: () => window.__sandbox?.app?.state === 'loading' && !!window.__sandbox.app.world,
    early: () => window.__sandbox?.ready === true && !window.__sandbox.playable,
    wanted: () => window.__sandbox?.ready === true && !window.__sandbox.playable,
    dive: () => window.__sandbox?.playable === true,
  };
  const underWay = async (when) => {
    await h.page.reload({ waitUntil: 'commit' });
    await until(AT[when]);
    if (when === 'shaping' || when === 'early') await h.wait(600);
    if (when === 'wanted') await h.page.click('[data-action="play"]');
    if (when === 'dive') {
      await h.page.evaluate(() => void (window.__sandbox.app.story.host.progress.opened = true));
      await h.page.click('[data-action="play"]');
      await h.wait(900);
    }
    const was = await about();
    const { during, back } = await lose();
    await playable();
    const line = `${when}: ${was.state}, “${was.label}” → ${during.state}, “${during.label}” → there again after ${back}`;
    // Whoever had asked for it before is taken there; everybody else asks now.
    if (when === 'dive') await sb('resume');
    else if (when !== 'wanted') await h.page.click('[data-action="play"]');
    await until(() => window.__sandbox.state() === 'play' && !window.__sandbox.app.ui.loader.visible);
    await h.wait(1500);
    const seen = await h.page.evaluate(picture, 'after');
    await h.shot(when);
    const { state, set, screen } = await about();
    say(during.loader && state === 'play' && seen.light > 4, `${line}; then ${state}${set ? ` (${set})` : ''}, ${screen}, light ${seen.light}`);
  };

  // -------------------------------------------------------------------------------------------
  // The real thing

  const kill = async (how) => {
    await playable();
    await h.wait(3500);
    const cdp = await h.page.context().browser().newBrowserCDPSession();
    const strike = async () => {
      const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
      for (const p of processInfo) if (p.type === 'GPU') process.kill(p.id, 'SIGKILL');
    };
    const shown = () => until(() => window.__sandbox?.app?.watch.state === 'there' && !window.__sandbox.app.ui.loader.visible);
    const plays = async (after) => {
      await playable();
      await h.wait(1500);
      const menu = await h.page.evaluate(picture, 'after');
      await h.shot(`${after}-menu`);
      const { tier } = await about();
      await h.page.click('[data-action="play"]');
      await until(() => window.__sandbox.state() === 'play');
      // (The commercial begins in the dark.)
      await until((from) => window.__sandbox.clock() > from + 8, await sb('clock'));
      const play = await h.page.evaluate(picture, 'after');
      await h.shot(`${after}-play`);
      say(menu.light > 1 && play.light > 4, `${after}: the menu again (light ${menu.light}, tier ${tier}), and Play leads to ${(await about()).set ?? 'the street'} (light ${play.light})`);
    };
    const { tier } = await about();
    let t = Date.now();
    const since = () => `${((Date.now() - t) / 1000).toFixed(1)} s`;
    await strike();
    await until(() => window.__sandbox.contextLost());
    await shown();
    h.log(`killed once: painted again after ${since()} (tier ${tier} → ${(await about()).tier})`);
    if (how === '1') return plays('killed once');
    await h.wait(1500);
    t = Date.now();
    await strike();
    await until(() => document.querySelector('.sb.is-open') !== null);
    await h.shot('killed-twice');
    const { card } = await about();
    say(/F5|⌘/.test(card) && /1:5\d/.test(card), `killed twice: the card after ${since()}: ${card}`);
    if (how === 'script') {
      // What a button of the page does, and a new version that somebody takes: the browser says no to that one too.
      await h.page.evaluate(() => location.reload());
      await h.page.waitForEvent('load');
      await until(() => document.querySelector('.sb.is-open') !== null);
      await h.wait(400);
      await h.shot('started-without');
      const words = await h.page.evaluate(() => document.querySelector('.sb').innerText.replace(/\s+/g, ' '));
      say(/F5|⌘/.test(words), `loaded afresh by a script: no picture there either, and the card after ${since()}: ${words}`);
    }
    if (how === '2' || how === 'script') {
      await h.page.reload({ waitUntil: 'load' });
      return plays('after F5');
    }
    await h.page.waitForEvent('load', { timeout: 200000 });
    h.log(`the page loaded itself afresh after ${since()}`);
    await plays('after waiting');
  };

  if (process.env.KILL) await kill(process.env.KILL);
  else for (const when of (process.env.WHEN || 'film,menu,street,night,garage').split(',')) await (MOMENTS[when] ? still(when) : underWay(when));
  if (troubles.length) throw new Error(`${troubles.length} not good: ${troubles.join(' | ')}`);
}

/** In the page: the moment as it is, drawn a few times (what one frame leaves to the next has to settle), and how it differs from the one before. */
function picture(which) {
  const { app } = window.__sandbox;
  const canvas = app.renderer.domElement;
  const { width, height } = canvas;
  for (let i = 0; i < 6; i++) app.step(0, performance.now());
  const copy = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d', { willReadFrequently: true });
  copy.drawImage(canvas, 0, 0);
  const { data } = copy.getImageData(0, 0, width, height);
  const seen = (window.__seen ??= {});
  seen[which] = data;
  let light = 0, differ = 0, most = 0;
  const { before } = seen;
  for (let i = 0; i < data.length; i += 4) {
    light += data[i] + data[i + 1] + data[i + 2];
    if (which !== 'after' || before?.length !== data.length) continue;
    const d = Math.max(Math.abs(data[i] - before[i]), Math.abs(data[i + 1] - before[i + 1]), Math.abs(data[i + 2] - before[i + 2]));
    if (d > 2) differ++;
    most = Math.max(most, d);
  }
  return { pixels: width * height, light: +(light / (width * height * 3)).toFixed(1), differ, most };
}
