/**
 * The main menu (DESIGN §12.1): the title over the planet, Play (or Continue), Challenges,
 * Settings, New Planet and Credits. The left part of the screen holds the column; the right part
 * stays clear for the planet the app renders behind it.
 */
import { blocking, button, h, svg, text } from '../dom';
import { icon } from '../icons';
import { logoSvg } from '../logo';

export class MenuScreen {
  readonly el: HTMLElement;
  private readonly playLabel: HTMLElement;
  private readonly medalBadge: HTMLElement;
  private readonly medalCount = text('0');
  private readonly seedText = text('1');

  constructor() {
    const play = button('play', 'Play', { icon: icon('play'), variant: 'primary xl wide' });
    this.playLabel = play.querySelector('.ps-btn__label')!;
    this.medalBadge = h('span', { class: 'ps-badge', 'aria-label': 'medals' }, icon('trophy'), this.medalCount);
    const challenges = button('challenges', 'Challenges', { icon: icon('trophy') });
    challenges.append(this.medalBadge);

    this.el = blocking(
      h(
        'section',
        { class: 'ps-screen ps-menu', 'data-screen': 'menu', 'aria-label': 'Main menu' },
        h(
          'div',
          { class: 'ps-safe' },
          h(
            'div',
            { class: 'ps-menu__col ps-enter' },
            h('h1', { class: 'ps-menu__logo' }, svg(logoSvg())),
            play,
            h(
              'div',
              { class: 'ps-menu__grid' },
              challenges,
              button('settings', 'Settings', { icon: icon('sliders') }),
              button('newplanet', 'New Planet', { icon: icon('planet') }),
              button('credits', 'Credits', { icon: icon('info') }),
            ),
          ),
          blocking(
            h(
              'button',
              { type: 'button', class: 'ps-menu__planet ps-press', 'data-action': 'newplanet', 'aria-label': 'Planet seed' },
              icon('planet'),
              h('span', null, 'Planet ', h('b', { class: 'ps-num' }, this.seedText)),
            ),
          ),
        ),
      ),
    );
  }

  setContinue(on: boolean): void {
    this.playLabel.textContent = on ? 'Continue' : 'Play';
  }

  setSeed(seed: number): void {
    this.seedText.data = String(seed);
  }

  setMedals(count: number): void {
    this.medalCount.data = String(count);
    this.medalBadge.style.display = count > 0 ? '' : 'none';
  }
}
