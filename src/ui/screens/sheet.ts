/**
 * The frame every full-screen menu page shares: a back button, a title, optional extras on the
 * right, and a scrolling body that ends above the home indicator.
 */
import { blocking, h } from '../dom';
import { icon } from '../icons';

export interface Sheet {
  el: HTMLElement;
  body: HTMLElement;
  extra: HTMLElement;
  scroll: HTMLElement;
}

export function sheet(name: string, title: string): Sheet {
  const extra = h('div', { class: 'ps-head__extra' });
  const body = h('div', { class: 'ps-sheet__body' });
  const scroll = h('div', { class: 'ps-scroll' }, body);
  const back = blocking(
    h('button', { type: 'button', class: 'ps-iconbtn ps-press', 'data-action': 'back', 'aria-label': 'Back' }, icon('back')),
  );
  const el = blocking(
    h(
      'section',
      { class: 'ps-screen ps-sheet', 'data-screen': name, role: 'dialog', 'aria-label': title },
      h(
        'div',
        { class: 'ps-safe' },
        h('header', { class: 'ps-head' }, back, h('h2', { class: 'ps-head__title' }, title), extra),
        scroll,
      ),
    ),
  );
  return { el, body, extra, scroll };
}
