/**
 * The courses: a wall of race posters to push along with a thumb. Each has the course's picture, name
 * and medal times, and the best time stamped on it. Courses open one after another; the course of the
 * day hangs in front of them all and is a calendar (`dayPoster.ts`).
 */
import type { Medal, Progress } from '../../contracts/game';
import { posterArt, POSTER } from '../art/posters';
import { FINE } from '../copy/fine';
import { sheetsToTear, todayOf } from '../daily';
import { blocking, h, svg } from '../dom';
import { balance, measureType } from '../fit';
import { formatTime } from '../format';
import { medalMarkup } from '../icons';
import { isChallengeUnlocked, medalCounts } from '../progress';
import type { ChallengeDescriptor, ChallengeKind } from '../types';
import { dayPoster, stampDown, tearOff, type TearHooks } from './dayPoster';
import { medalTimes, page } from './parts';

export function kindLabel(kind: ChallengeKind): string {
  return POSTER[kind].label;
}

export interface WallHooks extends TearHooks {
  calm(): boolean;
  /** The last day the player saw on the calendar, and the last they saw stamped. */
  daySeen(): number | null;
  dayStamped(): number | null;
  seeDay(day: number, stamped: boolean): void;
}

export class ChallengesScreen {
  readonly el: HTMLElement;
  private readonly list = h('div', { class: 'cs__wall' });
  private readonly summary = h('div', { class: 'cs__sum', 'aria-label': 'Medals won' });
  private challenges: ChallengeDescriptor[] = [];

  constructor(private readonly hooks: WallHooks) {
    const p = page('challenges', 'COURSES', { paint: 'sky', fine: `*${FINE.challenges}`, colour: '#1d2a63' });
    this.el = p.el;
    p.extra.append(this.summary);
    p.body.classList.add('cs');
    p.body.append(blocking(this.list));
  }

  get items(): readonly ChallengeDescriptor[] {
    return this.challenges;
  }

  set(list: readonly ChallengeDescriptor[]): void {
    this.challenges = [...list];
  }

  /** Put the posters up from the list and the player's progress (on open, not per frame). */
  render(progress: Progress, unlockAll: boolean): void {
    const counts = medalCounts(progress, this.challenges);
    this.summary.replaceChildren(...(['gold', 'silver', 'bronze'] as Medal[]).map((m) => h('span', null, svg(medalMarkup(m)), String(counts[m]))));
    if (this.challenges.length === 0) {
      this.list.replaceChildren(h('p', { class: 'cs__empty' }, 'The posters are still at the printer’s.'));
      return;
    }
    const seen: Partial<Record<ChallengeKind, number>> = {};
    this.list.replaceChildren(...this.challenges.map((c, i) => this.poster(c, i, (seen[c.kind] = (seen[c.kind] ?? -1) + 1), progress, unlockAll || isChallengeUnlocked(this.challenges, i, progress), this.challenges[i - 1])));
    // The first course without a medal is the one to do next, today's before all others while it is there to be done: bring it into view.
    const today = todayOf(progress.stats);
    const next = this.challenges.findIndex((c, i) => (c.daily ? !today.done : !progress.medals[c.id] && (unlockAll || isChallengeUnlocked(this.challenges, i, progress))));
    const el = this.list.children[Math.max(0, next)] as HTMLElement | undefined;
    // Back from today's for the first time: the stamp comes down in front of whoever earned it.
    const calendar = this.list.querySelector<HTMLElement>('.cal');
    const news = calendar !== null && today.done && this.hooks.dayStamped() !== today.day;
    el?.setAttribute('data-default', '');
    this.list.scrollLeft = el && next > 1 && !news ? el.offsetLeft - this.list.clientWidth * 0.36 : 0;
    if (!calendar || (!news && this.hooks.daySeen() === today.day)) return;
    const days = sheetsToTear(this.hooks.daySeen(), today.day);
    this.hooks.seeDay(today.day, news);
    if (this.hooks.calm()) return;
    if (days > 0) tearOff(calendar, days, this.hooks);
    if (news) stampDown(calendar, this.hooks);
  }

  private poster(c: ChallengeDescriptor, i: number, nth: number, progress: Progress, open: boolean, before: ChallengeDescriptor | undefined): HTMLElement {
    if (c.daily) return dayPoster(c, progress);
    const best = progress.bestTimes[c.id];
    const name = c.name.toUpperCase();
    // At most two lines, evenly broken: posters are set by hand.
    const lines = balance(name, name.length > 10 ? 2 : 1, measureType(900));
    const art = h('span', { class: 'po__art', 'aria-hidden': 'true' });
    art.innerHTML = posterArt(c.kind, nth, !open);
    const el = h(
      'button',
      {
        type: 'button',
        class: `po ps-press pop${open ? '' : ' is-locked'}`,
        'data-action': open ? 'challenge' : 'locked',
        'data-id': c.id,
        'data-kind': c.kind,
        style: `--i:${Math.min(i, 6)};--lean:${[-1.2, 0.8, -0.5, 1.3][i % 4]}deg`,
        'aria-label': `${c.name}${open ? '' : ' (locked)'}`,
      },
      art,
      h('span', { class: 'po__kind' }, kindLabel(c.kind)),
      h('span', { class: 'po__name' }, ...lines.map((l) => h('span', null, l))),
      h('span', { class: 'po__desc' }, open ? c.description : `Finish ${before?.name ?? 'the one before'} first`),
      medalTimes(c.medalTimes, progress.medals[c.id] ?? null),
      best !== undefined ? h('span', { class: 'po__best' }, h('small', null, 'Best'), formatTime(best)) : null,
    );
    return blocking(el);
  }
}
