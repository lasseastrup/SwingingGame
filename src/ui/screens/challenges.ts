/**
 * The challenge list (DESIGN §11, §12.1): each challenge with its kind, medal times, the medal held
 * and the best time. Challenges open one after another.
 */
import type { Medal, Progress } from '../../contracts/game';
import { blocking, h, svg } from '../dom';
import { formatTime, formatTimeShort } from '../format';
import { icon, medalMarkup, type IconName } from '../icons';
import { MEDALS, isChallengeUnlocked, medalCounts } from '../progress';
import type { ChallengeDescriptor, ChallengeKind } from '../types';
import { sheet } from './sheet';

const KIND_ICON: Record<ChallengeKind, IconName> = { rings: 'rings', lap: 'lap', summit: 'summit', flow: 'flow' };
const KIND_LABEL: Record<ChallengeKind, string> = { rings: 'Ring run', lap: 'Circuit', summit: 'Climb', flow: 'Flow trial' };

export function kindLabel(kind: ChallengeKind): string {
  return KIND_LABEL[kind];
}

export class ChallengesScreen {
  readonly el: HTMLElement;
  private readonly list: HTMLElement;
  private readonly summary: HTMLElement;
  private challenges: ChallengeDescriptor[] = [];

  constructor() {
    const s = sheet('challenges', 'Challenges');
    this.el = s.el;
    this.summary = h('div', { class: 'ps-medalsum', 'aria-label': 'Medals won' });
    s.extra.append(this.summary);
    this.list = h('div', { class: 'ps-chals ps-enter' });
    s.body.append(this.list);
  }

  get items(): readonly ChallengeDescriptor[] {
    return this.challenges;
  }

  set(list: readonly ChallengeDescriptor[]): void {
    this.challenges = [...list];
  }

  /** Rebuild the cards from the list and the player's progress (on open, not per frame). */
  render(progress: Progress, unlockAll: boolean): void {
    const counts = medalCounts(progress, this.challenges);
    this.summary.replaceChildren(
      ...(['gold', 'silver', 'bronze'] as Medal[]).map((m) => h('span', { class: 'ps-num' }, svg(medalMarkup(m)), String(counts[m]))),
    );
    if (this.challenges.length === 0) {
      this.list.replaceChildren(h('p', { class: 'ps-empty' }, 'Challenges are on their way.'));
      return;
    }
    this.list.replaceChildren(
      ...this.challenges.map((c, i) => {
        const open = unlockAll || isChallengeUnlocked(this.challenges, i, progress);
        return this.card(c, progress, open, this.challenges[i - 1]);
      }),
    );
  }

  private card(c: ChallengeDescriptor, progress: Progress, open: boolean, prev: ChallengeDescriptor | undefined): HTMLElement {
    const held = progress.medals[c.id] ?? null;
    const best = progress.bestTimes[c.id];
    const heldRank = held ? MEDALS.indexOf(held) : -1;
    const medals = h(
      'div',
      { class: 'ps-chal__medals' },
      ...[...MEDALS].reverse().map((m) => {
        const earned = MEDALS.indexOf(m) <= heldRank;
        return h(
          'span',
          { class: `ps-chal__medal${earned ? ' is-earned' : ''}`, title: m },
          svg(medalMarkup(earned ? m : 'none')),
          h('span', { class: 'ps-num' }, formatTimeShort(c.medalTimes[m])),
        );
      }),
    );
    const card = h(
      'button',
      {
        type: 'button',
        class: `ps-chal ps-press${open ? '' : ' is-locked'}`,
        'data-action': open ? 'challenge' : 'locked',
        'data-id': c.id,
        'data-kind': c.kind,
        'aria-label': `${c.name}${open ? '' : ' (locked)'}`,
      },
      h('span', { class: 'ps-chal__icon' }, icon(open ? KIND_ICON[c.kind] : 'lock')),
      h('span', { class: 'ps-chal__name' }, c.name),
      h(
        'span',
        { class: 'ps-chal__best' },
        h('small', null, 'BEST'),
        h('span', { class: 'ps-num' }, best !== undefined ? formatTime(best) : '–'),
      ),
      h('span', { class: 'ps-chal__desc' }, open ? c.description : `Finish ${prev?.name ?? 'the one before'} to unlock`),
      medals,
    );
    return blocking(card);
  }
}
