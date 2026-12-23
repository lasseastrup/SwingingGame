/**
 * The garage (VISION §5): the shelves on the left, the car on its stand to the right of them (the app's
 * 3D set, which this leaves clear), and a tag tied to whatever is being tried on. Looking is trying on;
 * what the car owns it wears at a touch, and the rest is bought with a rubber stamp, by hand.
 */
import type { CosmeticItem, CosmeticSlot } from '../../contracts/cosmetics';
import type { GarageEntry, GarageView } from '../../contracts/meta';
import { gloveSvg } from '../art/glove';
import { area, box, draw, fine, marks, part, svg as picture, tube } from '../art/ink';
import { itemArt } from '../art/items';
import { art } from '../art/menuArt';
import { TOY as T } from '../art/props';
import { FINE } from '../copy/fine';
import { blocking, h, text } from '../dom';
import { formatCount } from '../format';
import { boltSvg } from '../hud/cluster';
import { icon } from '../icons';
import { bake, ease, kick, lerp, release, ring, sample, span } from '../motion';
import { backButton, heading } from '../screens/parts';
import { pager } from '../screens/settings';

export interface GarageHooks {
  /** Another shelf is on show: the car turns its best side to it. */
  shelf(slot: CosmeticSlot): void;
  preview(slot: CosmeticSlot, id: string): void;
  equip(slot: CosmeticSlot, id: string): void;
  buy(slot: CosmeticSlot, id: string): boolean;
  cue(id: 'stamp' | 'cash' | 'equip', strength: number): void;
  tap(): void;
  reduced(): boolean;
}

/** In the order of the shelves, with the colour behind each. */
export const SLOTS: readonly { slot: CosmeticSlot; label: string; colour: string }[] = [
  { slot: 'paint', label: 'Paint', colour: T.mustard },
  { slot: 'gloves', label: 'Gloves', colour: T.teal },
  { slot: 'hat', label: 'Hat', colour: T.pink },
  { slot: 'eyes', label: 'Eyes', colour: T.sky },
  { slot: 'wheels', label: 'Wheels', colour: T.coral },
  { slot: 'trail', label: 'Trail', colour: '#a596ff' },
  { slot: 'horn', label: 'Horn', colour: '#ffb84d' },
  { slot: 'engine', label: 'Engine', colour: '#7fdb8c' },
];

/** What the rubber stamp says. */
const STAMPS = ['SOLD', 'YOURS', 'LOVELY', 'NO RETURNS', 'SUITS YOU', 'GONE'];

/** `blurb` with its *stressed* words, which in an italic line stand upright. */
export function copyLine(line: string): (Node | string)[] {
  return line.split('*').map((s, i) => (i % 2 ? h('em', null, s) : s));
}

/** What a thing costs or takes, in as few words as fit on its card. */
export function tagOf(e: GarageEntry): { kind: 'on' | 'own' | 'price' | 'deed'; text: string } {
  if (e.equipped) return { kind: 'on', text: 'On' };
  if (e.owned) return { kind: 'own', text: 'Yours' };
  const s = e.item.source;
  switch (s.by) {
    case 'bolts':
      return { kind: 'price', text: formatCount(s.price) };
    case 'gloves':
      return { kind: 'deed', text: `${s.count} gloves` };
    case 'medals':
      return { kind: 'deed', text: `${s.count} medals` };
    case 'fame':
      return { kind: 'deed', text: 'Fame' };
    default:
      return { kind: 'deed', text: 'Story' };
  }
}

const SWING = sample((t, p) => (p.r = ring(t, 0, 3.4, 1.7, 2.6)), 1.6);
const JUMP = sample((t, p) => {
  const s = release(t, 0.09, 0.16, 3.6, 8);
  p.y = -0.24 * Math.sin(Math.PI * span(t, 0, 0.18));
  p.sx = 1 + s;
  p.sy = 1 - s;
}, 0.6);
const NO = sample((t, p) => (p.x = ring(t, 0, 0.42, 6, 9)), 0.5);

/** A rubber stamp, face down. */
const STAMP = picture(
  draw([
    part(area('M40 8Q50 0 60 8Q64 20 57 30Q55 42 60 56H40Q45 42 43 30Q36 20 40 8Z', T.brown)),
    marks(tube('M45 12Q48 9 52 9', 4, '#b57a4c')),
    part(area(box(14, 54, 72, 22, 5), T.brown)),
    fine(area(box(17, 76, 66, 9, 2), T.cherry)),
    marks(tube('M22 62H70', 3.4, '#b57a4c')),
  ]),
);

interface Card {
  el: HTMLElement;
  tag: HTMLElement;
  entry: GarageEntry;
}

export class GarageScreen {
  readonly el: HTMLElement;
  private readonly tabs: { el: HTMLElement; art: HTMLElement; worn: string }[] = [];
  private readonly grid = h('div', { class: 'gr__grid ps-scroll' });
  private readonly shelves = new Map<CosmeticSlot, { el: HTMLElement; cards: Map<string, Card> }>();
  private readonly bolts = h('div', { class: 'gr__bolts' });
  private readonly boltCount = text('0');
  private readonly name = h('h3', { class: 'gr__name' });
  private readonly blurb = h('p', { class: 'gr__blurb' });
  private readonly deal = h('div', { class: 'gr__deal' });
  private readonly mark = h('span', { class: 'gr__mark', 'aria-hidden': 'true' });
  private readonly tag: HTMLElement;
  private readonly arm = h('span', { class: 'gr__arm', 'aria-hidden': 'true' });
  private view: GarageView | null = null;
  private slot = 0;
  private picked: string | null = null;
  private counted = -1;
  private counting = 0;
  /** While the stamp is in the air the tag keeps still. */
  private busy = 0;

  constructor(private readonly hooks: GarageHooks) {
    this.bolts.innerHTML = boltSvg();
    this.bolts.append(h('b', null, this.boltCount));
    const tabs = h('div', { class: 'gr__tabs', role: 'tablist' });
    SLOTS.forEach((s, i) => {
      const pic = h('span', { class: 'gr__pic', 'aria-hidden': 'true' });
      const el = blocking(h('button', { type: 'button', class: 'gr__tab ps-press', role: 'tab', 'data-action': 'garage-tab', 'data-i': i, style: `--face:${s.colour}` }, pic, h('span', { class: 'gr__label' }, s.label)));
      this.tabs.push({ el, art: pic, worn: '' });
      tabs.append(el);
    });
    this.arm.innerHTML = `<i></i><span class="gr__stamp">${STAMP}</span>${gloveSvg('grab', { ink: 4.6 })}`;
    this.tag = blocking(
      h(
        'div',
        { class: 'gr__tag', 'aria-live': 'polite' },
        h('i', { class: 'gr__string', 'aria-hidden': 'true' }),
        h('div', { class: 'gr__paper paper' }, this.name, this.blurb, this.deal, this.mark),
        this.arm,
      ),
    );
    this.el = h(
      'section',
      { class: 'ps-screen gr', 'data-screen': 'garage', role: 'dialog', 'aria-label': 'Garage' },
      h('header', { class: 'gr__head' }, backButton(), heading('GARAGE', 'mustard', 5.6)),
      this.bolts,
      blocking(h('div', { class: 'gr__panel' }, tabs, h('div', { class: 'gr__shelf paper' }, this.grid, h('p', { class: 'gr__fine' }, `*${FINE.garage}`)))),
      this.tag,
      pager('prev', 'garage-tab'),
      pager('next', 'garage-tab'),
    );
    // With keys or a pad, looking at a thing is trying it on.
    this.grid.addEventListener('focusin', (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>('.gi');
      if (el?.dataset.id && this.el.closest('.is-keys')) this.pick(el.dataset.id);
    });
  }

  /** Whether it had been closed. */
  show(view: GarageView): void {
    const fresh = this.view === null;
    this.view = view;
    this.count(view.bolts, fresh);
    SLOTS.forEach((s, i) => {
      const worn = this.worn(s.slot);
      if (this.tabs[i].worn === worn) return;
      this.tabs[i].worn = worn;
      this.tabs[i].art.innerHTML = art(itemArt(s.slot, worn));
    });
    for (const [, shelf] of this.shelves) for (const c of shelf.cards.values()) this.dress(c, this.find(c.entry.item.slot, c.entry.item.id) ?? c.entry);
    if (fresh) this.open(this.slot, true);
    else this.describe();
  }

  /** Off the stand goes whatever was only tried on. */
  leave(): void {
    this.undo();
    this.view = null;
    this.picked = null;
  }

  handle(action: string, el: HTMLElement): boolean {
    if (action === 'garage-tab') {
      const step = el.dataset.page === 'next' ? 1 : el.dataset.page === 'prev' ? -1 : 0;
      this.hooks.tap();
      this.undo();
      this.open(step ? (this.slot + step + SLOTS.length) % SLOTS.length : Number(el.dataset.i));
      if (step) this.grid.querySelector<HTMLElement>('.gi.is-picked')?.focus({ preventScroll: true });
      return true;
    }
    if (action === 'garage-item') {
      this.press(el.dataset.id ?? '');
      return true;
    }
    if (action === 'garage-buy') {
      this.buy();
      return true;
    }
    if (action === 'garage-wear') {
      const e = this.entry();
      if (e) this.wear(e);
      return true;
    }
    return false;
  }

  // -------------------------------------------------------------------------------------------

  private find(slot: CosmeticSlot, id: string): GarageEntry | undefined {
    return this.view?.entries.find((e) => e.item.slot === slot && e.item.id === id);
  }
  private worn(slot: CosmeticSlot): string {
    return (this.view?.loadout as unknown as Record<string, string> | undefined)?.[slot] ?? '';
  }
  private entry(): GarageEntry | undefined {
    return this.picked === null ? undefined : this.find(SLOTS[this.slot].slot, this.picked);
  }

  private undo(): void {
    const e = this.entry();
    if (e && !e.equipped) this.hooks.preview(e.item.slot, this.worn(e.item.slot));
  }

  private open(i: number, first = false): void {
    this.slot = i;
    const { slot, colour } = SLOTS[i];
    this.el.style.setProperty('--face', colour);
    if (!first) this.hooks.shelf(slot);
    this.tabs.forEach((t, k) => {
      t.el.setAttribute('aria-selected', String(k === i));
      if (k === i && !first) kick(t.art, JUMP);
    });
    let shelf = this.shelves.get(slot);
    if (!shelf) {
      const cards = new Map<string, Card>();
      const el = h('div', { class: 'gr__cards' });
      for (const e of this.view?.entries ?? []) {
        if (e.item.slot !== slot) continue;
        const c = this.card(e, cards.size);
        cards.set(e.item.id, c);
        el.append(c.el);
      }
      shelf = { el, cards };
      this.shelves.set(slot, shelf);
    }
    this.grid.replaceChildren(shelf.el);
    this.grid.scrollTop = 0;
    this.pick(this.worn(slot), true);
    const at = shelf.cards.get(this.worn(slot))?.el;
    if (at) this.grid.scrollTop = Math.max(0, at.offsetTop - this.grid.clientHeight * 0.4);
  }

  private card(entry: GarageEntry, i: number): Card {
    const pic = h('span', { class: 'gi__art', 'aria-hidden': 'true' });
    pic.innerHTML = art(itemArt(entry.item.slot, entry.item.id));
    const tag = h('span', { class: 'gi__tag' });
    const el = blocking(h('button', { type: 'button', class: 'gi ps-press pop', 'data-action': 'garage-item', 'data-id': entry.item.id, style: `--i:${Math.min(i, 11)}` }, pic, tag));
    const c: Card = { el, tag, entry };
    this.dress(c, entry);
    return c;
  }

  /** What has changed about a thing since its card was made. */
  private dress(c: Card, e: GarageEntry): void {
    c.entry = e;
    const t = tagOf(e);
    c.el.dataset.state = t.kind;
    c.el.classList.toggle('is-short', t.kind === 'price' && !e.affordable);
    c.el.setAttribute('aria-label', `${e.item.name}, ${t.kind === 'price' ? `${t.text} bolts` : t.kind === 'deed' ? (e.hint ?? t.text) : t.kind === 'on' ? 'on the car' : 'yours'}`);
    if (c.tag.dataset.text === t.text && c.tag.dataset.kind === t.kind) return;
    c.tag.dataset.text = t.text;
    c.tag.dataset.kind = t.kind;
    c.tag.innerHTML = t.kind === 'price' ? boltSvg() : '';
    if (t.kind === 'on') c.tag.append(icon('check'));
    c.tag.append(t.text);
  }

  /** Try it on. */
  private pick(id: string, quiet = false): void {
    if (this.picked === id && !quiet) return;
    this.picked = id;
    const cards = this.shelves.get(SLOTS[this.slot].slot)?.cards;
    for (const [k, c] of cards ?? []) {
      c.el.classList.toggle('is-picked', k === id);
      c.el.toggleAttribute('data-default', k === id);
    }
    const e = this.entry();
    if (!e) return;
    if (!quiet) {
      cards?.get(id)?.el.scrollIntoView({ block: 'nearest', behavior: this.hooks.reduced() ? 'auto' : 'smooth' });
      this.hooks.preview(e.item.slot, e.item.id);
      const el = cards?.get(id)?.el.querySelector<HTMLElement>('.gi__art');
      if (el && !this.hooks.reduced()) {
        kick(el, JUMP);
        kick(this.tag, SWING);
      }
    }
    this.describe();
  }

  private press(id: string): void {
    const before = this.picked;
    this.pick(id);
    const e = this.entry();
    if (!e) return;
    if (e.equipped) {
      // Worn already: a second touch takes it off, back to what the car came with.
      const plain = this.view?.entries.find((x) => x.item.slot === e.item.slot && x.item.source.by === 'start');
      if (before === id && plain && plain !== e) {
        this.wear(plain);
        this.pick(plain.item.id);
      } else this.hooks.tap();
    } else if (e.owned) this.wear(e);
    else {
      this.hooks.tap();
      // From the keys the way on is the button on the tag.
      if (before === id && this.el.closest('.is-keys')) this.deal.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    }
  }

  private wear(e: GarageEntry): void {
    this.hooks.cue('equip', 0.7);
    this.hooks.equip(e.item.slot, e.item.id);
    this.assume(e.item, { equipped: true });
  }

  private buy(): void {
    const e = this.entry();
    if (!e || e.owned || e.item.source.by !== 'bolts' || this.busy > performance.now()) return;
    if (!e.affordable) {
      kick(this.bolts, NO);
      kick(this.deal, NO);
      this.hooks.tap();
      return;
    }
    if (!this.hooks.buy(e.item.slot, e.item.id)) return;
    this.assume(e.item, { owned: true });
    this.stamp(e.item);
    const now = this.entry();
    if (now) this.wear(now);
  }

  /** The app sends a new view when it has written it down; until then, take it that it will. */
  private assume(item: CosmeticItem, what: { owned?: boolean; equipped?: boolean }): void {
    const v = this.view;
    if (!v) return;
    const old = this.find(item.slot, item.id);
    if (!old || (what.equipped ? old.equipped : old.owned)) return this.describe();
    const paid = what.owned && item.source.by === 'bolts' ? item.source.price : 0;
    const bolts = v.bolts - paid;
    this.show({
      bolts,
      loadout: what.equipped ? { ...v.loadout, [item.slot]: item.id } : v.loadout,
      entries: v.entries.map((e) => {
        const it = e.item.slot === item.slot && e.item.id === item.id;
        const affordable = e.item.source.by === 'bolts' && bolts >= e.item.source.price;
        if (what.equipped && e.item.slot === item.slot) return { ...e, affordable, owned: e.owned || it, equipped: it };
        return { ...e, affordable, owned: e.owned || it };
      }),
    });
  }

  /** The tag on the string. */
  private describe(): void {
    const e = this.entry();
    if (!e) return;
    const { slot } = SLOTS[this.slot];
    this.name.textContent = e.item.name;
    this.name.classList.toggle('is-long', e.item.name.length > 20);
    this.blurb.replaceChildren(...copyLine(e.item.blurb));
    const state = tagOf(e);
    const key = `${slot}:${e.item.id}:${state.kind}:${e.affordable}:${this.view?.bolts}`;
    if (this.deal.dataset.key === key) return;
    this.deal.dataset.key = key;
    this.mark.classList.remove('is-on');
    const say = (cls: string, ...kids: (Node | string)[]) => h('p', { class: `gr__state ${cls}` }, ...kids);
    if (state.kind === 'on') this.deal.replaceChildren(say('is-on', icon('check'), 'On the car'));
    else if (state.kind === 'own') this.deal.replaceChildren(this.button('garage-wear', 'Wear it', 'teal'));
    else if (state.kind === 'deed') this.deal.replaceChildren(say('is-deed', e.hint ?? 'Not for sale'));
    else {
      const price = e.item.source.by === 'bolts' ? e.item.source.price : 0;
      const b = this.button('garage-buy', formatCount(price), e.affordable ? 'coral' : 'white');
      b.prepend(h('span', { class: 'gr__buy' }, e.affordable ? 'Buy' : 'Costs'));
      b.querySelector('.ps-btn__label')!.insertAdjacentHTML('beforebegin', boltSvg());
      b.classList.toggle('is-short', !e.affordable);
      b.setAttribute('aria-label', `Buy for ${price} bolts`);
      this.deal.replaceChildren(b, ...(e.affordable ? [] : [h('small', null, `${formatCount(price - (this.view?.bolts ?? 0))} short`)]));
    }
  }

  private button(action: string, label: string, variant: string): HTMLElement {
    return blocking(h('button', { type: 'button', class: `ps-btn ps-btn--${variant} ps-press`, 'data-action': action }, h('span', { class: 'ps-btn__label' }, label)));
  }

  /** The hero does its own paperwork. */
  private stamp(item: CosmeticItem): void {
    let n = 0;
    for (const c of item.id) n = (n * 31 + c.charCodeAt(0)) >>> 0;
    this.mark.textContent = STAMPS[n % STAMPS.length];
    const hit = 0.34;
    this.busy = performance.now() + 900;
    const land = () => {
      this.mark.classList.add('is-on');
      this.hooks.cue('stamp', 1);
      this.hooks.cue('cash', 0.7);
    };
    if (this.hooks.reduced()) {
      land();
      return;
    }
    const a = bake(this.arm, (t, p) => {
      // Up for a good look, down with everything it has, and off again.
      const up = span(t, 0, 0.2);
      const down = span(t, 0.2, hit);
      const away = span(t, hit + 0.16, hit + 0.52);
      p.y = lerp(-16, -7.5, ease.out3(up)) + (down > 0 ? 7.5 * ease.in3(down) : 0) - 18 * ease.in2(away);
      p.x = 3 * (1 - ease.out3(up)) + 4 * ease.in2(away);
      p.r = -16 * Math.sin(Math.PI * 0.5 * up) * (1 - ease.in3(down)) + ring(t, hit, 3, 9, 16);
      const s = release(t, hit, 0.14, 8, 18);
      p.sx = 1 + s;
      p.sy = 1 - s;
    }, hit + 0.56);
    this.arm.classList.add('is-on');
    if (a) a.onfinish = () => { a.cancel(); this.arm.classList.remove('is-on'); };
    const shaken = bake(this.tag, (t, p) => {
      p.y = ring(t, hit, 0.5, 5, 11);
      p.r = ring(t, hit, -2.6, 3.2, 6);
      const s = release(t, hit, 0.05, 7, 14);
      p.sx = 1 + s;
      p.sy = 1 - s;
    }, hit + 0.7);
    const printed = bake(this.mark, (t, p) => {
      p.o = t < hit ? 0 : 0.94;
      const s = release(t, hit, 0.2, 6, 20);
      p.sx = p.sy = 1 + s;
    }, hit + 0.4);
    // Nothing of it stays: the next thing on the tag has not been stamped.
    for (const m of [shaken, printed]) if (m) m.onfinish = () => m.cancel();
    window.setTimeout(land, hit * 1000);
  }

  /** Bolts leave one at a time, quickly. */
  private count(to: number, at: boolean): void {
    if (to === this.counted) return;
    const from = this.counted < 0 || at || this.hooks.reduced() ? to : this.counted;
    this.counted = to;
    cancelAnimationFrame(this.counting);
    this.boltCount.data = formatCount(from);
    if (from === to) return;
    const t0 = performance.now();
    const step = (now: number) => {
      const u = span(now - t0, 0, 620);
      this.boltCount.data = formatCount(Math.round(lerp(from, to, ease.out2(u))));
      if (u < 1) this.counting = requestAnimationFrame(step);
    };
    this.counting = requestAnimationFrame(step);
    kick(this.bolts, JUMP);
  }
}
