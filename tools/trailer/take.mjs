/**
 * A day's filming for the trailer: the shots named in SHOTS (or all of them), one after the other, each
 * with its own `lead` of undrawn time. See the film camera (`tools/film.mjs`) for size, speed and stills.
 *
 *   SHOTS=canyon,dive node tools/film.mjs tools/trailer/take.mjs --out film/trailer --quality high
 *
 * FROM and TO (frames) film only a part of each.
 */
export async function run(film) {
  await film.sandbox('settings', { tutorialDone: true, timeOfDay: 'golden' });
  await film.sandbox('gameClock');
  // Titles stay; everything else of the interface is for players.
  await film.page.addStyleTag({ content: '.ps-pages, .hud, .mo, .tt, .cn, .hud__shout, .dl, .ts, .nav, body:not([data-shows="fine"]) .cu-fine { display: none !important }' });
  const list = await film.eval(async () => {
    window.__trailer = await import('/tools/trailer/shots/index.ts');
    return Object.entries(window.__trailer.SHOTS).map(([name, s]) => ({ name, lead: s.lead ?? 0, frames: s.frames, shows: s.shows ?? 'title', covered: s.covered ?? null }));
  });
  const wanted = process.env.SHOTS ? process.env.SHOTS.split(',') : list.map((s) => s.name);
  await film.roll();
  for (const name of wanted) {
    const s = list.find((x) => x.name === name);
    if (!s) {
      film.log(`no shot called ${name}`);
      continue;
    }
    const ok = await film.eval((n) => {
      const shot = window.__trailer.SHOTS[n];
      document.body.dataset.shows = shot.shows ?? 'title';
      return window.__sandbox.direct((k) => shot.play(k));
    }, name);
    if (!ok) throw new Error('No stage to film on');
    if (s.lead) await film.skip(s.lead / film.fps);
    // While a title covers everything there is no city to draw behind it.
    const from = Number(process.env.FROM) || 0;
    const to = Math.min(Number(process.env.TO) || s.frames, s.frames);
    if (from) await film.skip(from / film.fps);
    await film.shot(name, (to - from) / film.fps, (i) => !(s.covered && from + i >= s.covered[0] && from + i < s.covered[1]));
  }
}
