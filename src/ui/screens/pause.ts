/**
 * Pause (DESIGN §12.6): resume, restart (challenges), settings, quit to menu.
 */
import { blocking, button, h } from '../dom';
import { icon } from '../icons';

export interface PauseOptions {
  /** Offer Restart (in a challenge). */
  restart?: boolean;
  /** A line under the title, e.g. the challenge's name or the spark count. */
  subtitle?: string;
}

export class PauseScreen {
  readonly el: HTMLElement;
  private readonly restart: HTMLButtonElement;
  private readonly sub: HTMLElement;

  constructor() {
    this.restart = button('restart', 'Restart', { icon: icon('restart') });
    this.sub = h('p', { class: 'ps-pause__sub' });
    this.el = blocking(
      h(
        'section',
        { class: 'ps-screen ps-dim', 'data-screen': 'pause', role: 'dialog', 'aria-label': 'Paused' },
        h(
          'div',
          { class: 'ps-safe ps-center' },
          h(
            'div',
            { class: 'ps-pause__box ps-enter' },
            h('h2', { class: 'ps-pause__title' }, 'Paused'),
            this.sub,
            button('resume', 'Resume', { icon: icon('play'), variant: 'primary xl wide' }),
            this.restart,
            button('settings', 'Settings', { icon: icon('sliders') }),
            button('quit', 'Quit to menu', { icon: icon('home'), variant: 'quiet' }),
          ),
        ),
      ),
    );
  }

  configure(o: PauseOptions): void {
    this.restart.style.display = o.restart ? '' : 'none';
    this.sub.textContent = o.subtitle ?? '';
    this.sub.style.display = o.subtitle ? '' : 'none';
  }
}
