/**
 * The main menu: the title, one big button, and a row of stickers. The column keeps to the left; the
 * right side belongs to the planet the app shows behind it (`GameApp` measures `.ps-menu__col`).
 */
import { art, albumBook, dial, garage, mapSheet, sleepingCat, trophy } from '../art/menuArt';
import { blocking, button, h, text } from '../dom';
import { FINISHED_FINE, MENU_FINE } from '../copy/fine';
import { icon } from '../icons';
import { Logo } from '../logo';
import { tile } from './parts';

export class MenuScreen {
  readonly el: HTMLElement;
  private readonly logo = new Logo(art(sleepingCat(), { box: '0 14 104 84' }));
  private readonly playLabel: HTMLElement;
  private readonly next = h('span', { class: 'mn__next' });
  private readonly medalBadge: HTMLElement;
  private readonly medalCount = text('0');
  /** A leaf of the calendar on the Courses, while today's is there to be driven. */
  private readonly leaf: HTMLElement;
  private readonly leafDay = text('');
  private readonly seedText = text('1');
  private readonly fine = text('');
  private visits = Math.floor(Math.random() * MENU_FINE.length);
  private finished = false;

  constructor() {
    const play = button('play', 'Play', { icon: icon('play'), variant: 'coral', className: 'mn__play', extra: { 'data-default': true } });
    this.playLabel = play.querySelector('.ps-btn__label')!;
    play.append(this.next);
    this.medalBadge = h('span', { class: 'tl__badge', 'aria-label': 'medals' }, this.medalCount);
    this.leaf = h('span', { class: 'tl__leaf' }, h('i'), h('b', null, this.leafDay), h('span', { class: 'sr' }, 'A new course today'));
    const courses = tile('challenges', 'Courses', art(trophy()), 'var(--sky)', { i: 14, badge: this.medalBadge });
    courses.append(this.leaf);
    this.el = blocking(
      h(
        'section',
        { class: 'ps-screen mn', 'data-screen': 'menu', 'aria-label': 'Main menu' },
        h(
          'div',
          { class: 'ps-menu__col mn__col' },
          this.logo.el,
          h('div', { class: 'mn__go pop', style: '--i:9' }, play, this.logo.fallen),
          h(
            'div',
            { class: 'mn__tiles' },
            tile('garage', 'Garage', art(garage()), 'var(--gold)', { i: 11 }),
            tile('map', 'Map', art(mapSheet()), 'var(--teal)', { i: 12 }),
            tile('album', 'Album', art(albumBook()), 'var(--pink)', { i: 13 }),
            courses,
            tile('settings', 'Settings', art(dial()), 'var(--paper)', { i: 15 }),
          ),
          h('p', { class: 'mn__fine' }, this.fine),
        ),
        h(
          'div',
          { class: 'mn__corner' },
          blocking(h('button', { type: 'button', class: 'mn__link ps-press', 'data-action': 'newplanet', 'aria-label': 'Choose a planet' }, icon('planet'), h('span', null, 'Planet ', h('b', null, this.seedText)))),
          blocking(h('button', { type: 'button', class: 'mn__link ps-press', 'data-action': 'credits' }, icon('info'), h('span', null, 'Credits'))),
        ),
      ),
    );
    this.setMedals(0, null);
    this.setContinue(false);
  }

  /** The screen comes up. `arrive` when it does so from outside the menus. */
  enter(arrive: boolean, calm: boolean): void {
    const list = this.finished ? FINISHED_FINE : MENU_FINE;
    if (arrive) this.fine.data = `*${list[this.visits++ % list.length]}`;
    this.el.classList.toggle('is-arriving', arrive && !calm);
    if (arrive && !calm) this.logo.enter();
  }

  /** `next` is what Continue continues with: "CAR WITH HAT?". */
  setContinue(on: boolean, next?: string): void {
    this.playLabel.textContent = on ? 'Continue' : 'Play';
    this.next.textContent = next ?? '';
    this.next.style.display = next ? '' : 'none';
  }

  setFinished(on: boolean, calm: boolean): void {
    this.finished = on;
    this.logo.setFinished(on, calm || !this.el.classList.contains('is-open'));
  }

  setSeed(seed: number): void {
    this.seedText.data = String(seed);
  }

  /** What is on the Courses: today's date while its course is waiting, louder until it has been looked at; else the medals. */
  setMedals(count: number, today: { number: string; fresh: boolean } | null): void {
    this.medalCount.data = String(count);
    this.medalBadge.style.display = count > 0 && !today ? '' : 'none';
    this.leafDay.data = today?.number ?? '';
    this.leaf.style.display = today ? '' : 'none';
    this.leaf.classList.toggle('is-fresh', today?.fresh ?? false);
  }
}
