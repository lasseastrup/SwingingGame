/**
 * The course of the day on the wall: not a poster but the calendar, with today's sheet up and the hero
 * hanging from the date. The sheets of the days since the player last looked come off while they watch;
 * when it has been driven today, it says so with a stamp.
 */
import type { CueId, Progress } from '../../contracts/game';
import { dayRays, dayStamp, hangingCar, tally } from '../art/posters';
import { star } from '../art/ink';
import { DAILY } from '../copy/daily';
import { sheetOf, todayOf, type Sheet } from '../daily';
import { blocking, h, svg } from '../dom';
import { balance, measureType } from '../fit';
import { formatTime } from '../format';
import { handwriting } from '../lettering/hand';
import { PAINTS, STICKER_SHAPE, wordArt } from '../lettering/word';
import { play } from '../motion';
import type { ChallengeDescriptor } from '../types';
import { medalTimes } from './parts';

/** The date's height (rem). */
const TALL = 9.8;
/** More days than this in a row are a number, not strokes. */
const STROKES = 10;
/** Whose sheets come off, the last one first. */
const GONE = ['YESTERDAY', 'THE DAY BEFORE', 'BEFORE THAT', 'EARLIER'];

/** The corner by which tomorrow will take it, and what is under it. */
const CURL = '<svg viewBox="0 0 100 100"><path d="M-6 106L106 -6V106Z" fill="#fff"/><path d="M0 100C22 82 34 58 24 24C58 34 82 22 100 0Z" fill="#ecdcb6" stroke="#0b1030" stroke-width="9" stroke-linejoin="round"/></svg>';

const drawn = (cls: string, markup: string) => {
  const el = h('span', { class: cls, 'aria-hidden': 'true' });
  el.innerHTML = markup;
  return el;
};

/** A sheet with its date on it; `rest` goes underneath. Only today, while it is there to be driven, is loud. */
function sheet(s: Sheet, paint: 'coral' | 'white', loud: boolean, ...rest: (HTMLElement | null)[]): HTMLElement {
  const art = wordArt(s.number, { shape: STICKER_SHAPE, paint: PAINTS[paint], jitter: 4 });
  const number = drawn('cal__date', art.svg);
  number.style.width = `${((TALL * art.width) / art.height).toFixed(2)}rem`;
  return h('span', { class: 'cal__sheet' }, drawn('cal__art', dayRays(!loud)), h('span', { class: 'cal__weekday' }, s.weekday), number, ...rest);
}

function row(n: number): HTMLElement {
  const el = h('span', { class: 'cal__row' });
  if (n > STROKES) el.append(h('b', null, String(n)));
  else {
    const t = tally(n);
    const strokes = drawn('cal__tally', t.svg);
    strokes.style.width = `${(2.7 * t.aspect).toFixed(2)}em`;
    el.append(strokes);
  }
  const words = handwriting(DAILY.row(n), { pen: 14 });
  const line = drawn('cal__hand', words.svg);
  line.style.width = `${(1.75 * words.aspect).toFixed(2)}em`;
  el.append(line);
  return el;
}

export function dayPoster(c: ChallengeDescriptor, progress: Progress, now = new Date()): HTMLElement {
  const { done, run } = todayOf(progress.stats, now);
  const s = sheetOf(now);
  const best = progress.bestTimes[c.id];
  const name = c.name.toUpperCase();
  const lines = balance(name, name.length > 12 ? 2 : 1, measureType(900));
  const today = sheet(
    s,
    'coral',
    !done,
    h('span', { class: 'po__name' }, ...lines.map((l) => h('span', null, l))),
    h('span', { class: 'po__desc' }, run > 0 ? row(run) : null, run > 0 && !done ? null : h('span', null, done ? DAILY.done : DAILY.same)),
    medalTimes(c.medalTimes, progress.medals[c.id] ?? null),
  );
  today.append(drawn('cal__curl', CURL));
  // Whoever has driven it has let go of the date, and left a hand print.
  if (done) today.append(drawn('cal__stamp', dayStamp(...DAILY.stamp)));
  else today.querySelector('.cal__date')!.append(drawn('cal__car', hangingCar()));
  if (best !== undefined) today.append(h('span', { class: 'po__best' }, h('small', null, 'Best'), formatTime(best)));
  const burst = h('span', { class: 'cal__star' }, svg(`<svg viewBox="0 0 100 100" aria-hidden="true"><path d="${star(50, 50, 48, 39, 14)}"/></svg>`), h('b', null, ...DAILY.star.map((w) => h('span', null, w))));
  return blocking(
    h(
      'button',
      {
        type: 'button',
        class: `po cal is-daily ps-press pop${done ? ' is-done' : ''}`,
        'data-action': 'challenge',
        'data-id': c.id,
        'data-kind': c.kind,
        style: '--i:0;--lean:-1.4deg',
        'aria-label': `${DAILY.kind}, ${s.weekday} ${s.number} ${s.month}: ${c.name}${run > 0 ? `. ${run} ${DAILY.row(run)}` : ''}${done ? '. Done' : ''}`,
      },
      h('span', { class: 'cal__pad' }),
      today,
      h('span', { class: 'cal__bind' }, h('i', null), h('i', null), h('b', null, s.month)),
      done ? null : burst,
    ),
  );
}

export interface TearHooks {
  cue(id: CueId, strength: number): void;
}

/** `days` sheets come off one after the other and sail down past the wall. */
export function tearOff(poster: HTMLElement, days: number, hooks: TearHooks, now = new Date()): void {
  const bind = poster.querySelector('.cal__bind');
  if (!bind) return;
  // The one that has been up the longest lies on top.
  for (let back = 1; back <= days; back++) {
    const old = sheet(sheetOf(now, back), 'white', false, h('span', { class: 'po__name' }, h('span', null, GONE[Math.min(back, GONE.length) - 1])));
    old.classList.add('is-old');
    bind.before(old);
    const after = 640 + (days - back) * 190;
    const side = back % 2 ? 1 : -1;
    const a = play(
      old,
      [
        { transform: 'none' },
        { transform: 'rotate(-2.2deg) translateY(-.5rem)', offset: 0.16, easing: 'cubic-bezier(.5,0,.9,.4)' },
        { transform: 'rotate(6deg) translate(.8rem,1.4rem)', offset: 0.34, easing: 'cubic-bezier(.4,.1,.9,.6)' },
        { transform: `rotate(${28 + 9 * back}deg) translate(${(17 + 5 * side).toFixed(1)}rem,40rem)` },
      ],
      860,
      'linear',
      'forwards',
      after,
    );
    window.setTimeout(() => poster.isConnected && hooks.cue('paperShuffle', 0.8), after + 160);
    if (a) a.onfinish = () => old.remove();
    else old.remove();
  }
}

/** Rubber on paper: up, down, and the wall shakes a little. */
export function stampDown(poster: HTMLElement, hooks: TearHooks): void {
  const stamp = poster.querySelector<HTMLElement>('.cal__stamp');
  if (!stamp) return;
  const after = 520;
  play(stamp, [{ transform: 'scale(2.7) rotate(20deg)', opacity: 0 }, { transform: 'scale(2.3) rotate(16deg)', opacity: 1, offset: 0.35 }, { transform: 'scale(.93)', offset: 0.72 }, { transform: 'none' }], 260, 'cubic-bezier(.6,0,.9,.6)', 'backwards', after);
  play(poster, [{ transform: 'none' }, { transform: 'translateY(.5rem) scale(.975)', offset: 0.25 }, { transform: 'translateY(-.15rem) scale(1.006)', offset: 0.6 }, { transform: 'none' }], 300, 'ease-out', 'none', after + 185);
  window.setTimeout(() => poster.isConnected && hooks.cue('stamp', 1), after + 185);
}
