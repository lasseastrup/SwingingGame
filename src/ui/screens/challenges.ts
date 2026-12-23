/**
 * The courses: a wall of race posters to push along with a thumb. Each has the course's picture, name
 * and medal times, and the best time stamped on it. Courses open one after another.
 */
import type { Medal, Progress } from '../../contracts/game';
import { posterArt, POSTER } from '../art/posters';
import { FINE } from '../copy/fine';
import { blocking, h, svg } from '../dom';
import { balance, measureType } from '../fit';
import { formatTime, formatTimeShort } from '../format';
import { medalMarkup } from '../icons';
import { MEDALS, isChallengeUnlocked, medalCounts } from '../progress';
import type { ChallengeDescriptor, ChallengeKind } from '../types';
import { page } from './parts';

export function kindLabel(kind: ChallengeKind): string {
  return POSTER[kind].label;
}

export class ChallengesScreen {
  readonly el: HTMLElement;
  private readonly list = h('div', { class: 'cs__wall' });
  private readonly summary = h('div', { class: 'cs__sum', 'aria-label': 'Medals won' });
  private challenges: ChallengeDescriptor[] = [];

  constructor() {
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
    // The first course without a medal is the one to do next: bring it into view.
    const next = this.challenges.findIndex((c, i) => !progress.medals[c.id] && (unlockAll || isChallengeUnlocked(this.challenges, i, progress)));
    const el = this.list.children[Math.max(0, next)] as HTMLElement | undefined;
    if (el) {
      el.setAttribute('data-default', '');
      this.list.scrollLeft = next > 1 ? el.offsetLeft - this.list.clientWidth * 0.36 : 0;
    }
  }

  private poster(c: ChallengeDescriptor, i: number, nth: number, progress: Progress, open: boolean, before: ChallengeDescriptor | undefined): HTMLElement {
    const held = progress.medals[c.id] ?? null;
    const best = progress.bestTimes[c.id];
    const rank = held ? MEDALS.indexOf(held) : -1;
    const name = c.name.toUpperCase();
    // At most two lines, evenly broken: posters are set by hand.
    const lines = balance(name, name.length > 10 ? 2 : 1, measureType(900));
    const art = h('span', { class: 'po__art', 'aria-hidden': 'true' });
    art.innerHTML = posterArt(c.kind, nth, !open);
    const el = h(
      'button',
      {
        type: 'button',
        class: `po ps-press pop${open ? '' : ' is-locked'}${c.daily ? ' is-daily' : ''}`,
        'data-action': open ? 'challenge' : 'locked',
        'data-id': c.id,
        'data-kind': c.kind,
        style: `--i:${Math.min(i, 6)};--lean:${[-1.2, 0.8, -0.5, 1.3][i % 4]}deg`,
        'aria-label': `${c.name}${open ? '' : ' (locked)'}`,
      },
      art,
      h('span', { class: 'po__kind' }, c.daily ? 'Today only' : kindLabel(c.kind)),
      h('span', { class: 'po__name' }, ...lines.map((l) => h('span', null, l))),
      h('span', { class: 'po__desc' }, open ? c.description : `Finish ${before?.name ?? 'the one before'} first`),
      h(
        'span',
        { class: 'po__medals' },
        ...[...MEDALS].reverse().map((m) => {
          const earned = MEDALS.indexOf(m) <= rank;
          return h('span', { class: `ps-chal__medal${earned ? ' is-earned' : ''}`, title: m }, svg(medalMarkup(earned ? m : 'none')), h('span', null, formatTimeShort(c.medalTimes[m])));
        }),
      ),
      best !== undefined ? h('span', { class: 'po__best' }, h('small', null, 'Best'), formatTime(best)) : null,
    );
    return blocking(el);
  }
}
