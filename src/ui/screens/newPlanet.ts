/**
 * New Planet (DESIGN §11, §12.1): the current seed, a field to type one, a dice to roll one, and
 * the way back to the planet everyone shares (so times compare).
 */
import { planetBadgeSvg } from '../art/emblem';
import { blocking, button, h, svg, text } from '../dom';
import { MAX_SEED, parseSeed, randomSeed } from '../format';
import { icon } from '../icons';
import { sheet } from './sheet';

export class NewPlanetScreen {
  readonly el: HTMLElement;
  readonly input: HTMLInputElement;
  private readonly seedText = text('1');
  private readonly defaultNote: HTMLElement;
  private readonly error: HTMLElement;
  private readonly goButton: HTMLButtonElement;
  private readonly defaultButton: HTMLButtonElement;
  private seed = 1;

  constructor(private readonly defaultSeed: number) {
    const s = sheet('newplanet', 'New Planet');
    this.el = s.el;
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
        placeholder: 'Type a seed',
        'aria-label': 'Planet seed',
      }),
    );
    this.error = h('p', { class: 'ps-np__error', role: 'status' });
    this.defaultNote = h('p', { class: 'ps-np__default' }, 'The shared planet: everyone’s times compare here.');
    this.goButton = button('generate', 'Generate planet', { icon: icon('planet'), variant: 'primary wide' });
    this.defaultButton = button('default-planet', `Back to planet ${defaultSeed}`, { icon: icon('home'), variant: 'quiet wide' });

    s.body.append(
      h(
        'div',
        { class: 'ps-np ps-enter' },
        h(
          'div',
          null,
          h('p', { class: 'ps-np__intro' }, 'Every planet grows from a seed: the same seed always makes the same world. Type one or roll the dice.'),
          h(
            'div',
            { class: 'ps-np__current' },
            h('div', { class: 'ps-np__orb' }, svg(planetBadgeSvg('np'))),
            h('div', null, h('p', { class: 'ps-np__label' }, 'You are on'), h('p', { class: 'ps-np__seed ps-num' }, 'Planet ', this.seedText), this.defaultNote),
          ),
        ),
        h(
          'div',
          { class: 'ps-np__form' },
          h('div', { class: 'ps-np__inputrow' }, this.input, button('roll', null, { icon: icon('dice'), variant: 'teal', aria: 'Roll a random seed' })),
          this.error,
          this.goButton,
          this.defaultButton,
          h('p', { class: 'ps-np__note' }, 'A new world takes a few seconds to build. Medals and best times are kept for every planet.'),
        ),
      ),
    );

    this.input.addEventListener('input', () => this.validate());
  }

  /** The current planet's seed. */
  setSeed(seed: number): void {
    this.seed = seed;
    this.seedText.data = String(seed);
    const isDefault = seed === this.defaultSeed;
    this.defaultNote.style.display = isDefault ? '' : 'none';
    this.defaultButton.style.display = isDefault ? 'none' : '';
  }

  /**
   * Called when the screen opens: a freshly rolled seed is ready to go (Generate works straight
   * away), and nothing is focused, so no keyboard pops up.
   */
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
      this.error.textContent = this.input.value.trim() === '' ? 'Type a seed or roll the dice.' : `A seed is a whole number up to ${MAX_SEED}.`;
      this.input.classList.add('is-invalid');
    }
    return v;
  }

  private validate(): void {
    const raw = this.input.value.trim();
    const ok = raw === '' || parseSeed(raw) !== null;
    this.input.classList.toggle('is-invalid', !ok);
    this.error.textContent = ok ? '' : `A seed is a whole number up to ${MAX_SEED}.`;
    this.goButton.disabled = raw === '' || !ok;
  }
}
