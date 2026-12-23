/**
 * An animation as one picture: stops the clock of every Web Animation at the given moments, takes a
 * shot of each and tiles them, so a movement can be looked at like a strip of film.
 *
 *   FILM="0.1,0.3,1.2" SHOW='["title",{"word":"PIZZA?"}]' node tools/shoot.mjs ui \
 *     --size 844x390 --touch --dpr 1 --no-shot --query "show=hud&insets=notch" \
 *     --script tests/ui/harness/film.mjs --out shots/film --name pizza
 *
 * SHOW is what to pass the workbench's `show` hook (a name and its options); COLS the tiles in a row;
 * NAME the picture's name; CLIP `x,y,w,h` a part of the screen. FILMS is a list of such films in one
 * run: `{name, show, at, cols, clip, before, live}`, `before` being states to be in first: `[name, options,
 * ms]`; with `live`, what was already moving goes on from where it was instead of from its beginning.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

export async function run(h) {
  const list = JSON.parse(process.env.FILMS ?? 'null') ?? [{ name: process.env.NAME ?? 'film', show: JSON.parse(process.env.SHOW ?? '["title"]'), at: process.env.FILM }];
  for (const f of list) await film(h, f);
}

export async function film(h, { name, show, at, cols, clip, live = false, before = [] }) {
  const times = String(at ?? '0.1,0.2,0.3,0.5,0.8,1.1,1.15,1.2,1.25,1.3,1.4,1.6').split(',').map(Number);
  const out = process.env.OUT ?? 'shots/film';
  const dir = join(out, `.${name}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const [state, o, ms] of before) {
    await h.page.evaluate(([s, p]) => window.__sandbox.show(s, p), [state, o ?? {}]);
    await h.wait(ms ?? 500);
  }
  // Nothing may happen by timer while the clock stands still: only the animations are being looked at.
  await h.page.evaluate(() => {
    window.__timeout ??= window.setTimeout;
    window.setTimeout = () => 0;
  });
  await h.page.evaluate(([s, o]) => window.__sandbox.show(s, o ?? {}), show);
  await h.page.evaluate(() => window.__sandbox.show('still', { on: 1 }));
  const files = [];
  const c = clip ?? process.env.CLIP;
  const box = c ? (([x, y, width, height]) => ({ x, y, width, height }))(String(c).split(',').map(Number)) : undefined;
  for (const [i, t] of times.entries()) {
    await h.page.evaluate(([s, on]) => {
      const lead = (window.__lead ??= new WeakMap());
      for (const a of document.getAnimations()) {
        a.pause();
        if (!lead.has(a)) lead.set(a, on ? Number(a.currentTime ?? 0) : 0);
        a.currentTime = lead.get(a) + s * 1000;
      }
    }, [t, live]);
    const file = join(dir, `${String(i).padStart(2, '0')}.png`);
    await h.page.screenshot({ path: file, clip: box });
    files.push(file);
  }
  await h.page.evaluate(() => {
    window.setTimeout = window.__timeout;
    window.__lead = undefined;
    window.__sandbox.show('still', { on: 0 });
    // What was stopped runs out now, so it is not in the next film.
    for (const a of document.getAnimations()) {
      if (Number.isFinite(a.effect.getComputedTiming().endTime)) a.finish();
      else a.play();
    }
  });
  const n = Number(cols ?? process.env.COLS ?? 4);
  const sheet = join(out, `${name}.png`);
  const label = files.flatMap((file, i) => ['-label', `${times[i].toFixed(2)} s`, file]);
  execFileSync('montage', [...label, '-tile', `${n}x`, '-geometry', '+3+3', '-background', '#202020', '-fill', '#ffffff', '-pointsize', '13', sheet]);
  rmSync(dir, { recursive: true, force: true });
  h.log('film', sheet, `${times.length} frames`);
}
