/**
 * Challenge results (DESIGN §12.6): the time, the medal, the best time, Retry and Next.
 */
import type { Medal } from '../../contracts/game';
import { blocking, button, h, svg, text } from '../dom';
import { formatDelta, formatTime, formatTimeShort } from '../format';
import { icon, medalMarkup } from '../icons';
import { MEDALS } from '../progress';
import type { ResultsData } from '../types';
import { kindLabel } from './challenges';

const MEDAL_WORD: Record<Medal, string> = { gold: 'Gold!', silver: 'Silver!', bronze: 'Bronze!' };

export class ResultsScreen {
  readonly el: HTMLElement;
  data: ResultsData | null = null;
  private readonly medalBox: HTMLElement;
  private readonly kicker = text('');
  private readonly name = text('');
  private readonly time = text('');
  private readonly newBest: HTMLElement;
  private readonly line: HTMLElement;
  private readonly medals: HTMLElement;
  private readonly next: HTMLButtonElement;

  constructor() {
    this.medalBox = h('div', { class: 'ps-results__medal', 'data-medal': 'none' });
    this.newBest = h('span', { class: 'ps-results__newbest' }, 'New best');
    this.line = h('div', { class: 'ps-results__line' });
    this.medals = h('div', { class: 'ps-results__medals' });
    this.next = button('next', 'Next', { icon: icon('next'), variant: 'primary' });
    // The label goes before the arrow on Next.
    this.next.append(this.next.querySelector('svg')!);
    this.el = blocking(
      h(
        'section',
        { class: 'ps-screen ps-dim', 'data-screen': 'results', role: 'dialog', 'aria-label': 'Results' },
        h(
          'div',
          { class: 'ps-safe ps-center' },
          h(
            'div',
            { class: 'ps-results__box ps-enter' },
            this.medalBox,
            h(
              'div',
              { class: 'ps-results__info' },
              h('p', { class: 'ps-results__kicker' }, this.kicker),
              h('h2', { class: 'ps-results__name' }, this.name),
              h('p', { class: 'ps-results__time' }, h('span', { class: 'ps-num' }, this.time), this.newBest),
              this.line,
              this.medals,
              h(
                'div',
                { class: 'ps-results__actions' },
                button('retry', 'Retry', { icon: icon('restart') }),
                this.next,
                button('quit', null, { icon: icon('home'), variant: 'quiet', aria: 'Menu', className: 'ps-iconbtn-like' }),
              ),
            ),
          ),
        ),
      ),
    );
  }

  set(d: ResultsData): void {
    this.data = d;
    const kind = d.medal ?? 'none';
    this.medalBox.dataset.medal = kind;
    this.medalBox.replaceChildren(svg(medalMarkup(kind)));
    this.kicker.data = `${kindLabel(d.challenge.kind)} · ${d.medal ? MEDAL_WORD[d.medal] : 'Finished'}`;
    this.name.data = d.challenge.name;
    this.time.data = formatTime(d.time);
    this.newBest.style.display = d.newBest ? '' : 'none';

    const parts: (Node | string)[] = [];
    if (d.newBest) parts.push(h('span', null, 'Your best time yet'));
    else parts.push(h('span', null, 'Best ', h('b', { class: 'ps-num' }, formatTime(d.best)), ` (${formatDelta(d.time - d.best)})`));
    // The next medal up is the one to chase (none after gold).
    const target = MEDALS[(d.medal ? MEDALS.indexOf(d.medal) : -1) + 1];
    if (target) parts.push(h('span', null, `${cap(target)} at `, h('b', { class: 'ps-num' }, formatTimeShort(d.challenge.medalTimes[target]))));
    this.line.replaceChildren(...parts);

    this.medals.replaceChildren(
      ...[...MEDALS].reverse().map((m) => {
        const earned = d.medal !== null && MEDALS.indexOf(m) <= MEDALS.indexOf(d.medal);
        return h(
          'span',
          { class: `ps-chal__medal${earned ? ' is-earned' : ''}` },
          svg(medalMarkup(earned ? m : 'none')),
          h('span', { class: 'ps-num' }, formatTimeShort(d.challenge.medalTimes[m])),
        );
      }),
    );
    this.next.style.display = d.next ? '' : 'none';
  }
}

function cap(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
