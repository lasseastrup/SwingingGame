/**
 * New planet: an order form. A number to type or roll for, and the way back to the planet everyone
 * shares (so times compare).
 */
import { planetBadgeSvg } from '../art/emblem';
import { FINE } from '../copy/fine';
import { blocking, button, h, svg, text } from '../dom';
import { MAX_SEED, parseSeed, randomSeed } from '../format';
import { icon } from '../icons';
import { page } from './parts';

export class NewPlanetScreen {
  readonly el: HTMLElement;
  readonly input: HTMLInputElement;
  private readonly seedText = text('1');
  private readonly defaultNote: HTMLElement;
  private readonly error = h('p', { class: 'np2__error', role: 'status' });
  private readonly goButton: HTMLButtonElement;
  private readonly defaultButton: HTMLButtonElement;
  private seed = 1;

  constructor(private readonly defaultSeed: number) {
    const p = page('newplanet', 'NEW PLANET?', { paint: 'teal', fine: `*${FINE.newplanet}`, colour: '#141b46', label: 'New planet' });
    this.el = p.el;
    this.input = blocking(
      h('input', {
        class: 'ps-input',
        type: 'text',
        inputmode: 'numeric',
        pattern: '[0-9]*',
        maxlength: '13',
        autocomplete: 'off',
        autocorrect: 'off',
        spellcheck: 'false',
        enterkeyhint: 'go',
        placeholder: 'Any number',
        'aria-label': 'Planet number',
      }),
    );
    this.defaultNote = h('p', { class: 'np2__shared' }, 'The one everybody shares, so times compare.');
    this.goButton = button('generate', 'Make it', { icon: icon('planet'), variant: 'coral big', extra: { 'data-default': true } });
    this.defaultButton = button('default-planet', `Back to planet ${defaultSeed}`, { icon: icon('home'), variant: 'plain' });
    const orb = h('div', { class: 'np2__orb' }, svg(planetBadgeSvg('np')));
    p.body.classList.add('np2');
    p.body.append(
      h('div', { class: 'np2__now pop' }, orb, h('p', { class: 'np2__tag' }, h('small', null, 'You are on'), h('b', null, 'Planet ', this.seedText)), this.defaultNote),
      h(
        'div',
        { class: 'np2__form paper pop', style: '--i:2' },
        h('h3', null, 'Order form'),
        h('p', { class: 'np2__intro' }, 'Every planet grows from a number. The same number always grows the same planet.'),
        h('div', { class: 'np2__row' }, this.input, button('roll', null, { icon: icon('dice'), variant: 'teal icon', aria: 'Roll a random number' })),
        this.error,
        h('div', { class: 'np2__row' }, this.goButton, this.defaultButton),
        h('p', { class: 'np2__note' }, 'Takes a few seconds. Your fame, your medals and your clothes come with you.'),
      ),
    );
    this.input.addEventListener('input', () => this.validate());
  }

  /** The current planet's seed. */
  setSeed(seed: number): void {
    this.seed = seed;
    this.seedText.data = String(seed);
    const isDefault = seed === this.defaultSeed;
    this.defaultNote.style.visibility = isDefault ? '' : 'hidden';
    this.defaultButton.style.display = isDefault ? 'none' : '';
  }

  /** The screen opens with a number ready to go, and nothing focused, so no keyboard pops up. */
  reset(random?: () => number): void {
    this.roll(random);
  }

  roll(random?: () => number): number {
    let s = randomSeed(random);
    if (s === this.seed) s = (s + 1) % (MAX_SEED + 1);
    this.input.value = String(s);
    this.validate();
    return s;
  }

  /** The seed to generate, or null (with a message shown) when the field holds no valid seed. */
  value(): number | null {
    const v = parseSeed(this.input.value);
    if (v === null) {
      this.error.textContent = this.input.value.trim() === '' ? 'Type a number, or roll the dice.' : `Whole numbers, up to ${MAX_SEED}. We only have so many.`;
      this.input.classList.add('is-invalid');
    }
    return v;
  }

  private validate(): void {
    const raw = this.input.value.trim();
    const ok = raw === '' || parseSeed(raw) !== null;
    this.input.classList.toggle('is-invalid', !ok);
    this.error.textContent = ok ? '' : `Whole numbers, up to ${MAX_SEED}. We only have so many.`;
    this.goButton.disabled = raw === '' || !ok;
  }
}
