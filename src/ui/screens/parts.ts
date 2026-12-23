/** Pieces the menus share: the page with its lettered title, the sticker tiles, sheets of paper. */
import type { Medal } from '../../contracts/game';
import { blocking, h, svg } from '../dom';
import { formatTimeShort } from '../format';
import { icon, medalMarkup } from '../icons';
import { PAINTS, STICKER_SHAPE, wordArt, type PaintName } from '../lettering/word';
import { MEDALS } from '../progress';

/** A heading in the game's own lettering, `size` rem high. */
export function heading(text: string, paint: PaintName, size: number, jitter = 2.2): HTMLElement {
  const a = wordArt(text, { shape: STICKER_SHAPE, paint: PAINTS[paint], jitter });
  const el = h('h2', { class: 'hh' });
  el.style.height = `${size}rem`;
  el.style.width = `${((size * a.width) / a.height).toFixed(2)}rem`;
  el.append(svg(a.svg));
  return el;
}

export interface Page {
  el: HTMLElement;
  body: HTMLElement;
  /** Beside the title, at the right. */
  extra: HTMLElement;
}

/** A full page: back, the title, what goes with it, and a line of fine print. */
export function page(name: string, title: string, o: { paint?: PaintName; fine?: string; colour?: string; label?: string } = {}): Page {
  const extra = h('div', { class: 'pg__extra' });
  const body = h('div', { class: 'pg__body' });
  const el = blocking(
    h(
      'section',
      { class: 'ps-screen pg', 'data-screen': name, role: 'dialog', 'aria-label': o.label ?? title },
      h('header', { class: 'pg__head' }, backButton(), heading(title, o.paint ?? 'mustard', 5.6), extra),
      body,
      o.fine ? h('p', { class: 'pg__fine' }, o.fine) : null,
    ),
  );
  if (o.colour) el.style.setProperty('--page', o.colour);
  return { el, body, extra };
}

export function backButton(action = 'back', label = 'Back'): HTMLElement {
  return blocking(h('button', { type: 'button', class: 'ps-btn ps-btn--icon ps-press pg__back', 'data-action': action, 'aria-label': label }, icon('back')));
}

/** The three times that win something, and which of them have. */
export function medalTimes(times: Record<Medal, number>, held: Medal | null): HTMLElement {
  const rank = held ? MEDALS.indexOf(held) : -1;
  return h(
    'span',
    { class: 'po__medals' },
    ...[...MEDALS].reverse().map((m) => {
      const earned = MEDALS.indexOf(m) <= rank;
      return h('span', { class: `ps-chal__medal${earned ? ' is-earned' : ''}`, title: m }, svg(medalMarkup(earned ? m : 'none')), h('span', null, formatTimeShort(times[m])));
    }),
  );
}

/** A square sticker with a picture that does not quite fit on it. */
export function tile(action: string, label: string, picture: string, colour: string, o: { badge?: HTMLElement; i?: number } = {}): HTMLButtonElement {
  const b = blocking(
    h(
      'button',
      { type: 'button', class: 'tl ps-press pop', 'data-action': action, style: `--face:${colour};--i:${o.i ?? 0}` },
      h('span', { class: 'tl__art', 'aria-hidden': 'true' }),
      h('span', { class: 'tl__label' }, label),
      o.badge ?? null,
    ),
  );
  b.querySelector('.tl__art')!.innerHTML = picture;
  return b;
}
