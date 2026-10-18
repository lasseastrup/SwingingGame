/**
 * Pause (DESIGN §12.6): resume, restart (challenges), settings, quit to menu. In Free Swing it also
 * shows the run's tallies (DESIGN §11): style points, top speed, longest chain and laps, beside the
 * buttons, where they can be read at leisure without crowding the play view.
 */
import { blocking, button, h, text } from '../dom';
import { formatCount, kmh } from '../format';
import { icon, type IconName } from '../icons';

/** Free Swing's tallies as the pause screen shows them (ModeStatus.stats). Top speed in m/s. */
export interface PauseStats {
  style: number;
  topSpeed: number;
  longestChain: number;
  laps: number;
}

export interface PauseOptions {
  /** Offer Restart (in a challenge). */
  restart?: boolean;
  /** A line under the title, e.g. the challenge's name or the spark count. */
  subtitle?: string;
  /** Free Swing's tallies; none hides the panel. */
  stats?: Readonly<PauseStats> | null;
}

export class PauseScreen {
  readonly el: HTMLElement;
  private readonly restart: HTMLButtonElement;
  private readonly sub: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly values: Record<keyof PauseStats, Text>;

  constructor() {
    this.restart = button('restart', 'Restart', { icon: icon('restart') });
    this.sub = h('p', { class: 'ps-pause__sub' });
    this.values = { style: text('0'), topSpeed: text('0'), longestChain: text('0'), laps: text('0') };
    const row = (name: IconName, label: string, value: Text, unit: Text | string | null) =>
      h(
        'div',
        { class: 'ps-stat' },
        h('span', { class: 'ps-stat__icon' }, icon(name)),
        h('span', { class: 'ps-stat__label' }, label),
        h('span', { class: 'ps-stat__value ps-num' }, h('b', null, value), unit !== null ? h('small', null, unit) : null),
      );
    this.panel = h(
      'div',
      { class: 'ps-pause__stats', role: 'group', 'aria-label': 'This run' },
      h('p', { class: 'ps-pause__kicker' }, 'This run'),
      row('sparkle', 'Style', this.values.style, null),
      row('gauge', 'Top speed', this.values.topSpeed, 'km/h'),
      row('chain', 'Longest chain', this.values.longestChain, null),
      row('lap', 'Circuits', this.values.laps, null),
    );
    this.el = blocking(
      h(
        'section',
        { class: 'ps-screen ps-dim', 'data-screen': 'pause', role: 'dialog', 'aria-label': 'Paused' },
        h(
          'div',
          { class: 'ps-safe ps-center' },
          h(
            'div',
            { class: 'ps-pause ps-enter' },
            h('h2', { class: 'ps-pause__title' }, 'Paused'),
            this.sub,
            h(
              'div',
              { class: 'ps-pause__body' },
              this.panel,
              h(
                'div',
                { class: 'ps-pause__box' },
                button('resume', 'Resume', { icon: icon('play'), variant: 'primary xl wide' }),
                this.restart,
                button('settings', 'Settings', { icon: icon('sliders') }),
                button('quit', 'Quit to menu', { icon: icon('home'), variant: 'quiet' }),
              ),
            ),
          ),
        ),
      ),
    );
  }

  configure(o: PauseOptions): void {
    this.restart.style.display = o.restart ? '' : 'none';
    this.sub.textContent = o.subtitle ?? '';
    this.sub.style.display = o.subtitle ? '' : 'none';
    const s = o.stats;
    this.el.classList.toggle('has-stats', !!s);
    if (!s) return;
    this.values.style.data = formatCount(s.style);
    this.values.topSpeed.data = String(kmh(s.topSpeed));
    this.values.longestChain.data = formatCount(s.longestChain);
    this.values.laps.data = formatCount(s.laps);
  }
}
