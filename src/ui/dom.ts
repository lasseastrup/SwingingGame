/**
 * Small DOM helpers for building the UI once at start-up. Nothing here runs per frame.
 */
import { UI_ATTR } from './target';

type Child = Node | string | null | undefined | false;
type Attrs = Record<string, string | number | boolean | null | undefined>;

/**
 * Create an element: `h('button', { class: 'ps-btn', 'data-action': 'play' }, icon('play'), 'Play')`.
 * `true` sets an empty attribute, `false`/`null`/`undefined` leave it out.
 */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs | null = null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === false || v === null || v === undefined) continue;
      el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(el, children);
  return el;
}

export function append(el: Element, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
}

/** Parse trusted SVG markup (our own icons and logo) into an element. */
export function svg(markup: string): SVGSVGElement {
  const t = document.createElement('template');
  t.innerHTML = markup.trim();
  return t.content.firstElementChild as SVGSVGElement;
}

/** A text node whose `data` the HUD rewrites only when the value changes. */
export function text(initial = ''): Text {
  return document.createTextNode(initial);
}

/** Mark an element as UI: presses on it never reach the hands (see target.ts). */
export function blocking<T extends Element>(el: T): T {
  el.setAttribute(UI_ATTR, '');
  return el;
}

/** A button with an optional icon, wired by `data-action` through the root's delegated click handler. */
export function button(
  action: string,
  label: string | null,
  opts: { icon?: SVGElement | null; variant?: string; aria?: string; className?: string; extra?: Attrs } = {},
): HTMLButtonElement {
  const variants = opts.variant ? opts.variant.split(' ').map((v) => `ps-btn--${v}`) : [];
  const cls = ['ps-btn', 'ps-press', ...variants, ...(opts.className ? [opts.className] : [])].join(' ');
  const b = h(
    'button',
    { type: 'button', class: cls, 'data-action': action, 'aria-label': opts.aria ?? null, ...opts.extra },
    opts.icon ?? null,
    label !== null ? h('span', { class: 'ps-btn__label' }, label) : null,
  );
  return blocking(b);
}

/** Toggle a class only when the state changes (the HUD calls this every frame). */
export function setClass(el: Element, name: string, on: boolean, state: { [k: string]: boolean }): void {
  if (state[name] === on) return;
  state[name] = on;
  el.classList.toggle(name, on);
}

/**
 * The gamepads there are. None where the browser has no such thing, and none where a page around the
 * game has forbidden them: asking throws there, and a menu would not open for it.
 */
export function gamepads(): Gamepad[] {
  try {
    return navigator.getGamepads().filter((p): p is Gamepad => p?.connected === true);
  } catch {
    return [];
  }
}

/** Edges on the screen (CSS px). */
export interface Edges {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Whether boxes measured inside something with `zoom` come out as they are on the screen. */
let zoomCounted: boolean | undefined;

function countsZoom(): boolean {
  const probe = h('div', { style: 'position:absolute;visibility:hidden;width:10px;height:1px;zoom:2' });
  document.body.append(probe);
  const { width } = probe.getBoundingClientRect();
  probe.remove();
  return width > 15;
}

/**
 * Where an element is on the screen. Menus are set larger on a tablet with `zoom`, and browsers have
 * not always agreed what a box measured in there means: some give it as if nothing had been enlarged.
 */
export function edgesOf(el: Element): Edges {
  const r = el.getBoundingClientRect();
  let k = 1;
  if (!(zoomCounted ??= countsZoom())) for (let e: Element | null = el; e; e = e.parentElement) k *= parseFloat(getComputedStyle(e).getPropertyValue('zoom')) || 1;
  return { x0: r.left * k, y0: r.top * k, x1: r.right * k, y1: r.bottom * k };
}
