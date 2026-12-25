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
 * KILL=pictures kills it once in the middle of the city and looks at what the game paints for itself: shop signs, the
 * screens with a photograph on them, what is on the vehicles, the hill behind the commercial, and a photograph taken
 * afterwards. The process takes all 2D canvases with it, which a card that is only taken away does not
 * (src/render/canvases.ts). To be done in both kinds of browser, with and without `--card`, and with `quality=low`.
 *
 * With `--init tools/device/slowDriver.js` and `driver=300` it is an error if anything is drawn before the driver has
 * finished with it: that is what the second loss used to come from.
 *
 * KILL=never takes nothing away: the moments of WHEN, one after the other, and the graphics card has to be there all the
 * time, and to have wanted every program. That is for a machine with Windows, where the game is drawn through Direct3D
 * (.github/workflows/pages.yml).
 *
 * KILL=refused, with that `--init` and `refuse=particles,moon` too, is a driver that will not have some of the programs,
 * which costs the picture with the first thing drawn (as it was on every PC with Windows, by the smoke): the game has to
 * do without them, in the menu and in the street, and Settings to say so.
 */
import { VIEWS, draw } from './look.mjs';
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
  const bare = async (name) => {
    const ui = (on) => h.page.evaluate((on) => void (document.querySelector('.ps-ui').style.opacity = on ? '' : '0'), on);
    await ui(false);
    await h.shot(name);
    await ui(true);
  };
  const shot = async (name) => {
    await h.page.evaluate(picture, 'shown');
    await bare(name);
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
    if (after.state === 'pause') await sb('resume');
    await leave(when);
    // From a set the car goes back to the city, which it was not in when all was painted again.
    if (was.set) await h.page.evaluate(picture, 'home');
  };
  const leave = async (when) => {
    if (when === 'garage') await h.page.evaluate(() => window.__sandbox.app.desk.closeGarage());
    if (when === 'moon') await h.page.evaluate(() => window.__sandbox.app.visit(null));
    if (when === 'film') await sb('quit');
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

  const shown = () => until(() => window.__sandbox?.app?.watch.state === 'there' && !window.__sandbox.app.ui.loader.visible);

  const pictures = async () => {
    const still = () => h.page.evaluate(() => window.__sandbox.app.renderer.setAnimationLoop(null));
    const see = async (name, when, where) => {
      if (where) await h.page.evaluate(draw, { at: where, look: { rain: 0, wet: 0 }, settle: 0 });
      return h.page.evaluate(seen, { name, when });
    };
    await playable();
    await still();
    await street({ timeOfDay: 'day' });
    await h.page.evaluate(downToTheTraffic);
    await sb('ff', 6, 30, false);
    const views = { shops: { ...VIEWS.oldtown, turn: 35, y: 2.2 }, avenue: VIEWS.street, screen: { screen: 0 }, vehicle: await h.page.evaluate(besideTheLargest), set: null, photograph: null };
    await see('avenue', 'before', views.avenue);
    await h.page.evaluate(seen, { name: 'photograph', when: 'before', hang: true });
    const was = {};
    for (const [name, where] of Object.entries(views)) {
      was[name] = await see(name, 'before', where);
      if (name !== 'photograph') await bare(`${name}-before`);
    }
    await h.killGraphics();
    await until(() => window.__sandbox.contextLost());
    await shown();
    await still();
    for (const [name, where] of Object.entries(views)) {
      const now = await see(name, 'after', where);
      if (name !== 'photograph') await bare(`${name}-after`);
      // (Missing pictures come to 2.8 % of a street and more, moving water and film grain to 1.7 %.)
      say(was[name].light > 4 && now.differ < now.pixels / 40, `${name}: ${((100 * now.differ) / now.pixels).toFixed(2)} % of it is not as it was, light ${was[name].light} → ${now.light}`);
    }
  };

  const kill = async (how) => {
    await playable();
    await h.wait(3500);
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
    await h.killGraphics();
    await until(() => window.__sandbox.contextLost());
    await shown();
    h.log(`killed once: painted again after ${since()} (tier ${tier} → ${(await about()).tier})`);
    if (how === '1') return plays('killed once');
    await h.wait(1500);
    t = Date.now();
    await h.killGraphics();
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

  const refused = async () => {
    await playable();
    await h.wait(2500);
    const how = () => h.page.evaluate(() => {
      const { app } = window.__sandbox;
      const small = document.querySelector('.sg__small');
      return { losses: app.watch.losses, there: app.watch.state === 'there', small: small?.hidden ? '' : small?.textContent, drawn: window.__slowDriver.refused.map((r) => r.name) };
    });
    const names = new URL(h.page.url()).searchParams.get('refuse').split(',');
    for (const where of ['menu', 'street']) {
      if (where === 'street') {
        await street({ timeOfDay: 'golden' });
        await sb('live');
        await h.key.down('KeyW');
        await h.wait(3000);
        await h.key.up('KeyW');
      }
      const now = await how();
      const { light } = await h.page.evaluate(picture, 'after');
      await h.shot(`refused-${where}`);
      say(now.losses === 0 && now.there && now.drawn.length === 0 && light > 1 && names.every((n) => now.small.includes(n)), `${where}, without ${names.join(' and ')}: ${now.losses} losses, light ${light}, Settings: ${now.small || 'nothing'}`);
    }
  };

  const never = async (moments) => {
    // (The city takes minutes where the processor draws, and has the shaders to compile besides.)
    await until(() => window.__sandbox?.playable === true, null, 600000);
    await h.wait(5000);
    // (Which is why the window may be small until now. But the menu has its planet beside the buttons: it needs some room.)
    const { width } = h.page.viewportSize();
    if (width < 640) await h.page.setViewportSize({ width: 640, height: 360 });
    await h.wait(1500);
    const t = Date.now();
    for (const when of moments) {
      await h.page.evaluate(() => window.__sandbox.app.renderer.setAnimationLoop(null));
      await MOMENTS[when]();
      const { light } = await h.page.evaluate(picture, 'after');
      const { losses, there, refused, programs } = await h.page.evaluate(async () => {
        const { programsOf } = await import('/src/render/programs.ts');
        const { watch, renderer } = window.__sandbox.app;
        return { losses: watch.losses, there: watch.state === 'there' && !renderer.getContext().isContextLost(), refused: [...programsOf(renderer).refused], programs: renderer.info.programs.length };
      });
      const { state, set } = await about();
      await bare(when);
      say(there && losses === 0 && refused.length === 0 && light > 1, `${when}: ${state}${set ? ` (${set})` : ''}, light ${light}, ${programs} programs, ${losses} losses, ${refused.length ? `turned down: ${refused.join(', ')}` : 'none turned down'} (${((Date.now() - t) / 1000).toFixed(0)} s)`);
      await leave(when);
      if (!there) break;
    }
  };

  const WHEN = (process.env.WHEN || 'film,menu,street,night,garage').split(',');
  if (process.env.KILL === 'pictures') await pictures();
  else if (process.env.KILL === 'never') await never(WHEN);
  else if (process.env.KILL === 'refused') await refused();
  else if (process.env.KILL) await kill(process.env.KILL);
  else for (const when of WHEN) await (MOMENTS[when] ? still(when) : underWay(when));
  if (troubles.length) throw new Error(`${troubles.length} not good: ${troubles.join(' | ')}`);
}

/** In the page: the moment as it is, drawn a few times (what one frame leaves to the next has to settle), and how it differs from the one before. */
function picture(which) {
  const { app } = window.__sandbox;
  const { width, height } = app.renderer.domElement;
  for (let i = 0; i < 6; i++) app.step(0, performance.now());
  // (Read back, not copied: once its graphics process has died Chrome may hand out black for a copy.)
  const gl = app.renderer.getContext();
  const data = new Uint8Array(width * height * 4);
  app.renderer.setRenderTarget(null);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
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

/** In the page: a view (the camera's as it stands, the commercial's set, or a photograph as the story takes it), and how it differs from the one before. */
async function seen({ name, when, hang = false }) {
  const { app } = window.__sandbox;
  const { renderer, world, studio } = app;
  let { width, height } = renderer.domElement;
  let data;
  if (name === 'photograph') {
    const taken = world.photograph(960, 600);
    world.render(renderer, app.camera, 0);
    const c = await taken;
    if (hang) world.signs.photo(c, 'CAR WITH ARMS SEEN');
    ({ width, height } = c);
    ({ data } = c.getContext('2d').getImageData(0, 0, width, height));
  } else {
    if (name === 'set') {
      studio.enter('advert');
      studio.shot('wide');
      studio.cue('lightsOn');
      for (let t = 0; t < 2; t += 1 / 30) studio.update(1 / 30);
      studio.render(renderer);
      studio.leave();
    } else world.render(renderer, app.camera, 0);
    const gl = renderer.getContext();
    data = new Uint8Array(width * height * 4);
    renderer.setRenderTarget(null);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
  }
  const all = (window.__views ??= {});
  if (when === 'before') all[name] = data;
  let light = 0, differ = 0;
  for (let i = 0; i < data.length; i += 4) {
    light += data[i] + data[i + 1] + data[i + 2];
    if (Math.max(Math.abs(data[i] - all[name][i]), Math.abs(data[i + 1] - all[name][i + 1]), Math.abs(data[i + 2] - all[name][i + 2])) > 8) differ++;
  }
  return { pixels: width * height, light: +(light / (width * height * 3)).toFixed(1), differ };
}

/** In the page: puts the car on a street in the middle of the city. There is no traffic anywhere but round it, and none under a roof it stands on. */
async function downToTheTraffic() {
  const { chartToLocal } = await import('/src/world/chart.ts');
  const { layout } = await window.__sandbox.app.world.playable;
  let at = null, best = Infinity;
  for (const { points } of layout.streets) {
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1], points[i]];
      const d = Math.hypot((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      if (d < best) [best, at] = [d, [a, b]];
    }
  }
  const [a, b] = at;
  const from = chartToLocal((a[0] + b[0]) / 2, 1, (a[1] + b[1]) / 2, { x: 0, y: 0, z: 0 });
  const to = chartToLocal(b[0], 1, b[1], { x: 0, y: 0, z: 0 });
  const xyz = (p) => [p.x, p.y, p.z];
  window.__sandbox.teleport(xyz(from), xyz({ x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }));
}

/** In the page: where to stand to have the largest vehicle there is in front of one, for look.mjs. */
async function besideTheLargest() {
  const { localToChart } = await import('/src/world/chart.ts');
  const { slots } = window.__sandbox.app.story.host.bodies;
  const size = (b) => b.half.x * b.half.y * b.half.z;
  const [b] = slots.filter((x) => x?.active && x.kind === 'vehicle').sort((a, z) => size(z) - size(a));
  const at = (away) => {
    const { position: p, right: r } = b;
    return { ...localToChart(p.x + r.x * away, p.y + r.y * away, p.z + r.z * away, { x: 0, y: 0, z: 0 }) };
  };
  const from = at(b.half.x + 6), to = at(0);
  return { x: from.x, z: from.z, y: 2.2, yaw: (Math.atan2(to.x - from.x, from.z - to.z) * 180) / Math.PI, pitch: -4, fov: 60 };
}
