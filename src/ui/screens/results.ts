/**
 * After a course: the medal, the time, and where on the road between the medals that time stopped.
 */
import type { Medal } from '../../contracts/game';
import { glove } from '../art/glove';
import { draw, placed, svg as drawing } from '../art/ink';
import { carSide } from '../art/props';
import { DAILY } from '../copy/daily';
import { FINE } from '../copy/fine';
import { blocking, button, h, svg, text } from '../dom';
import { formatDelta, formatTime, formatTimeShort } from '../format';
import { icon, medalMarkup } from '../icons';
import { MEDALS } from '../progress';
import type { ResultsData } from '../types';
import { kindLabel } from './challenges';

const MEDAL_WORD: Record<Medal, string> = { gold: 'Gold!', silver: 'Silver!', bronze: 'Bronze!' };
const LINE: Record<Medal | 'none', string> = {
  gold: 'There is nothing above gold. We looked.',
  silver: 'Shiny. There is one shinier.',
  bronze: 'It is a medal, and it is yours.',
  none: 'You got there. The medals got there first.',
};

/**
 * Where a time stands on the road, 0 (start) to 1 (gold and better): bronze, silver and gold lie at
 * 0.3, 0.6 and 0.9, whatever their times, and slower than bronze runs out towards 0.
 */
export function roadPlace(time: number, t: Record<Medal, number>): number {
  const stops: [number, number][] = [[t.bronze, 0.3], [t.silver, 0.6], [t.gold, 0.9]];
  if (time >= t.bronze) return Math.max(0.05, 0.3 - 0.25 * Math.min(1, (time - t.bronze) / Math.max(1, t.bronze * 0.4)));
  for (let i = 1; i < 3; i++) {
    const [a, pa] = stops[i - 1];
    const [b, pb] = stops[i];
    if (time > b) return pa + ((a - time) / Math.max(1e-6, a - b)) * (pb - pa);
  }
  return Math.min(1, 0.9 + (0.1 * (t.gold - time)) / Math.max(1, t.gold * 0.15));
}

export class ResultsScreen {
  readonly el: HTMLElement;
  data: ResultsData | null = null;
  private readonly medalBox = h('div', { class: 'rs__medal pop', 'data-medal': 'none' });
  private readonly kicker = text('');
  private readonly name = text('');
  private readonly time = text('');
  private readonly newBest = h('span', { class: 'rs__new' }, 'New best!');
  private readonly line = h('p', { class: 'rs__line' });
  private readonly road = h('div', { class: 'rs__road' });
  private readonly next: HTMLButtonElement;

  constructor() {
    this.next = button('next', 'Next', { icon: icon('next'), variant: 'coral big', extra: { 'data-default': true } });
    // The label goes before the arrow on Next.
    this.next.append(this.next.querySelector('svg')!);
    this.el = blocking(
      h(
        'section',
        { class: 'ps-screen rs', 'data-screen': 'results', role: 'dialog', 'aria-label': 'Results' },
        this.medalBox,
        h(
          'div',
          { class: 'rs__info' },
          h('p', { class: 'rs__kicker' }, this.kicker),
          h('h2', { class: 'rs__name' }, this.name),
          h('p', { class: 'rs__time' }, h('span', null, this.time), this.newBest),
          this.line,
          this.road,
          h('div', { class: 'rs__actions' }, button('quit', 'Menu', { icon: icon('home'), variant: 'plain' }), button('retry', 'Again', { icon: icon('restart'), variant: 'teal big' }), this.next),
        ),
        h('p', { class: 'pg__fine' }, `*${FINE.results}`),
      ),
    );
  }

  /** `days` is what there is to say about the course of the day. */
  set(d: ResultsData, days?: string): void {
    this.data = d;
    const kind = d.medal ?? 'none';
    this.medalBox.dataset.medal = kind;
    this.medalBox.innerHTML = d.medal ? bigMedal(d.medal) : noMedal();
    this.kicker.data = `${d.challenge.daily ? DAILY.kind : kindLabel(d.challenge.kind)} · ${d.medal ? MEDAL_WORD[d.medal] : 'Finished'}`;
    this.name.data = d.challenge.name;
    this.time.data = formatTime(d.time);
    this.newBest.style.display = d.newBest ? '' : 'none';
    // The next medal up is the one to chase (none after gold).
    const target = MEDALS[(d.medal ? MEDALS.indexOf(d.medal) : -1) + 1];
    const chase = target && !d.newBest ? `Best ${formatTime(d.best)} (${formatDelta(d.time - d.best)}). ` : '';
    this.line.textContent = chase + (days ?? LINE[kind]);

    const t = d.challenge.medalTimes;
    const car = h('span', { class: 'rs__car' });
    car.innerHTML = drawing(draw(carSide(), { ink: 6 }), '-4 12 108 82');
    this.road.style.setProperty('--at', String(roadPlace(d.time, t)));
    this.road.replaceChildren(
      ...MEDALS.map((m, i) => {
        const earned = d.medal !== null && i <= MEDALS.indexOf(d.medal);
        return h('span', { class: `rs__stop${earned ? ' is-earned' : ''}`, style: `left:${30 + i * 30}%` }, svg(medalMarkup(earned ? m : 'none')), h('small', null, formatTimeShort(t[m])));
      }),
      h('span', { class: 'rs__lane' }, car),
    );
    this.next.style.display = d.next ? '' : 'none';
    // Without a next course, once more is the thing to do.
    const again = this.el.querySelector('[data-action="retry"]')!;
    again.toggleAttribute('data-default', !d.next);
    this.next.toggleAttribute('data-default', !!d.next);
  }
}

const METAL: Record<Medal, [face: string, edge: string, light: string]> = {
  gold: ['#ffcf3f', '#e39a12', '#fff3b8'],
  silver: ['#dfe6f4', '#9aa8c6', '#ffffff'],
  bronze: ['#f0a263', '#b9692f', '#ffd9b5'],
};

const LEFT_RIBBON = 'M18 -8H44L62 40L40 50Z';
const RIGHT_RIBBON = 'M82 -8H56L38 40L60 50Z';
const IN_VIEW = 'viewBox="-4 -14 108 132" aria-hidden="true"';

/** Where the medal would have been; and somebody who saw all of it, and liked it. */
function noMedal(): string {
  const place = `<g fill="#19234f" stroke="#8493cf" stroke-width="2.6" stroke-dasharray="6.5 6" stroke-linecap="round" stroke-linejoin="round"><path d="${RIGHT_RIBBON}"/><path d="${LEFT_RIBBON}"/><circle cx="50" cy="70" r="43"/></g>`;
  return `<svg ${IN_VIEW}>${place}${placed(glove('thumb', { ink: 4.4, rim: 4 }), { x: 0, y: 18, scale: 0.74, turn: 9 }, 50, 50)}</svg>`;
}

/** The medal as a sticker the size of a plate, with a hand for a coat of arms. */
function bigMedal(m: Medal): string {
  const [face, edge, light] = METAL[m];
  const ink = '#0b1030';
  const ribbon = (d: string, c: string) => `<path d="${d}" fill="${c}" stroke="${ink}" stroke-width="4" stroke-linejoin="round"/>`;
  const teeth = Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * Math.PI * 2;
    return `${i ? 'Q' : 'M'}${i ? `${(50 + 45 * Math.cos(a - Math.PI / 24)).toFixed(1)} ${(70 + 45 * Math.sin(a - Math.PI / 24)).toFixed(1)} ` : ''}${(50 + 40 * Math.cos(a)).toFixed(1)} ${(70 + 40 * Math.sin(a)).toFixed(1)}`;
  }).join('');
  return (
    `<svg ${IN_VIEW}><g stroke="#fff" stroke-width="13" stroke-linejoin="round" fill="#fff"><path d="${LEFT_RIBBON}"/><path d="${RIGHT_RIBBON}"/><circle cx="50" cy="70" r="43"/></g>` +
    `${ribbon(LEFT_RIBBON, '#ff6b57')}${ribbon(RIGHT_RIBBON, '#19c6b5')}` +
    `<path d="${teeth}Z" fill="${edge}" stroke="${ink}" stroke-width="4" stroke-linejoin="round"/><circle cx="50" cy="70" r="32" fill="${face}"/><circle cx="50" cy="70" r="27" fill="none" stroke="${edge}" stroke-width="2.4"/>` +
    `<path d="M26 62A26 26 0 0 1 42 46" fill="none" stroke="${light}" stroke-width="5" stroke-linecap="round"/>` +
    // The hand, struck into the metal.
    `<g fill="none" stroke="${edge}" stroke-linecap="round" stroke-width="7.6"><path d="M43 68L38 54M50 66V50M57 68L62 54M60 76L70 70"/></g><ellipse cx="50" cy="76" rx="12.5" ry="11" fill="${edge}"/></svg>`
  );
}
