/**
 * Pause: what you were doing, a big way back, and everything else as stickers. In a free drive the card
 * holds the run's tallies instead of an objective. There is also a button that beeps.
 */
import { again, albumBook, art, camera, dial, door, horn, mapSheet, waiting } from '../art/menuArt';
import { BEEPS, FINE } from '../copy/fine';
import { blocking, button, h, text } from '../dom';
import { formatCount, kmh } from '../format';
import { icon } from '../icons';
import { play } from '../motion';
import { heading, tile } from './parts';

/** Free Swing's tallies as the pause screen shows them (ModeStatus.stats). Top speed in m/s. */
export interface PauseStats {
  style: number;
  topSpeed: number;
  longestChain: number;
  laps: number;
}

export interface PauseOptions {
  /** Offer Restart (in a course). */
  restart?: boolean;
  /** Offer Not now (in a mission): whoever has asked goes on waiting, and the city is the player's again. */
  mission?: boolean;
  /** A line under the title, e.g. the course's name or the spark count. */
  subtitle?: string;
  /** Free Swing's tallies; none hides the panel. */
  stats?: Readonly<PauseStats> | null;
  /** What the story wants done at the moment. */
  objective?: string | null;
}

export class PauseScreen {
  readonly el: HTMLElement;
  private readonly restart: HTMLElement;
  private readonly notNow = tile('notnow', 'Not now', art(waiting()), 'var(--paper)', { i: 6 });
  /** Where neither of the two is offered. */
  private readonly album = tile('album', 'Album', art(albumBook()), 'var(--paper)', { i: 6 });
  private readonly sub = h('p', { class: 'pz__sub' });
  private readonly card: HTMLElement;
  private readonly goal = h('p', { class: 'pz__goal' });
  private readonly stats: HTMLElement;
  private readonly values: Record<keyof PauseStats, Text>;
  private readonly beep: HTMLElement;
  private beeps = 0;

  constructor() {
    this.values = { style: text('0'), topSpeed: text('0'), longestChain: text('0'), laps: text('0') };
    const row = (label: string, value: Text, unit?: string) => h('div', null, h('dt', null, label), h('dd', null, value, unit ? h('small', null, ` ${unit}`) : null));
    this.stats = h('dl', { class: 'pz__stats' }, row('Style', this.values.style), row('Top speed', this.values.topSpeed, 'km/h'), row('Longest chain', this.values.longestChain), row('Laps', this.values.laps));
    this.card = h('div', { class: 'pz__card paper pop', style: '--i:2' }, this.sub, this.goal, this.stats);
    this.restart = tile('restart', 'Restart', art(again()), 'var(--paper)', { i: 6 });
    this.beep = tile('beep', BEEPS[0], art(horn()), 'var(--coral)', { i: 7 });
    this.el = blocking(
      h(
        'section',
        { class: 'ps-screen pz', 'data-screen': 'pause', role: 'dialog', 'aria-label': 'Paused' },
        h(
          'div',
          { class: 'pz__left' },
          h('div', { class: 'pz__title pop' }, heading('CAR WITH', 'teal', 4.6), heading('PAUSE?', 'orange', 8.8)),
          this.card,
          h('div', { class: 'pop', style: '--i:4' }, button('resume', 'Resume', { icon: icon('play'), variant: 'coral big', className: 'pz__resume', extra: { 'data-default': true } })),
        ),
        h(
          'div',
          { class: 'pz__tiles' },
          tile('map', 'Map', art(mapSheet()), 'var(--teal)', { i: 3 }),
          tile('photo', 'Photo', art(camera()), 'var(--pink)', { i: 4 }),
          tile('settings', 'Settings', art(dial()), 'var(--gold)', { i: 5 }),
          this.beep,
          this.restart,
          this.notNow,
          this.album,
          tile('quit', 'Menu', art(door()), 'var(--sky)', { i: 8 }),
        ),
        h('p', { class: 'pg__fine' }, `*${FINE.pause}`),
      ),
    );
  }

  configure(o: PauseOptions): void {
    const sixth = o.restart ? this.restart : o.mission ? this.notNow : this.album;
    for (const t of [this.restart, this.notNow, this.album]) t.style.display = t === sixth ? '' : 'none';
    this.sub.textContent = o.subtitle ?? (o.objective ? 'You were in the middle of' : 'So far');
    this.goal.textContent = o.objective ?? '';
    this.goal.style.display = o.objective ? '' : 'none';
    const s = o.objective ? null : o.stats;
    this.stats.style.display = s ? '' : 'none';
    this.card.style.display = s || o.objective || o.subtitle ? '' : 'none';
    if (s) {
      this.values.style.data = formatCount(s.style);
      this.values.topSpeed.data = String(kmh(s.topSpeed));
      this.values.longestChain.data = formatCount(s.longestChain);
      this.values.laps.data = formatCount(s.laps);
    }
    this.beeps = 0;
    this.beep.querySelector('.tl__label')!.textContent = BEEPS[0];
  }

  /** It beeps. It has something to say about being asked to. */
  honk(calm: boolean): void {
    this.beep.querySelector('.tl__label')!.textContent = BEEPS[++this.beeps % BEEPS.length];
    if (calm) return;
    const at = (r: number, sx: number, sy: number, offset: number): Keyframe => ({ transform: `rotate(${r}deg) scale(${sx},${sy})`, offset });
    play(this.beep.querySelector('.tl__art')!, [at(0, 1, 1, 0), at(-9, 0.82, 1.16, 0.16), at(8, 1.3, 0.9, 0.36), at(-4, 1.12, 1, 0.6), at(0, 1, 1, 1)], 380, 'ease-out');
  }
}
