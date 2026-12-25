/**
 * Settings, in four drawers that never need to scroll: sound, driving, picture, comfort. Every control
 * is at least 44 pt high, and a whole row is the touch target for a switch.
 */
import type { AssistLevel, ControlScheme, QualityLevel, Settings, TimeOfDay } from '../../contracts/game';
import { gloveSvg } from '../art/glove';
import { FINE } from '../copy/fine';
import { blocking, button, h, text } from '../dom';
import { formatPercent } from '../format';
import { icon, type IconName } from '../icons';
import { page } from './parts';

export type SettingChange = <K extends keyof Settings>(key: K, value: Settings[K], live: boolean) => void;

interface Option<T extends string> {
  value: T;
  label: string;
  icon?: IconName;
  note: string;
}

export const ASSIST_OPTIONS: readonly Option<AssistLevel>[] = [
  { value: 'relaxed', label: 'Relaxed', note: 'Wide aim, forgiving timing. The buildings meet you half way.' },
  { value: 'standard', label: 'Standard', note: 'Balanced aim and timing. As it left the factory.' },
  { value: 'pro', label: 'Pro', note: 'Narrow aim, tight timing, a bigger boost. For records.' },
];

const QUALITY_OPTIONS: readonly Option<QualityLevel>[] = [
  { value: 'auto', label: 'Auto', note: 'Sharp when it can be, smooth always.' },
  { value: 'low', label: 'Low', note: 'The fastest. Fewer of everything. Still two arms.' },
  { value: 'medium', label: 'Medium', note: 'A balance of detail and speed.' },
  { value: 'high', label: 'High', note: 'Full detail and shadows, for newer phones.' },
  { value: 'ultra', label: 'Ultra', note: 'Everything at once. Your phone may need to sit down.' },
];

const TIME_OPTIONS: readonly Option<TimeOfDay>[] = [
  { value: 'morning', label: 'Morning', icon: 'sunrise', note: 'Sunrise where you start. The rest of the day is round the planet.' },
  { value: 'day', label: 'Day', icon: 'sun', note: 'Midday where you start. Night is on the other side.' },
  { value: 'golden', label: 'Golden', icon: 'sunset', note: 'Golden hour. The city looks its best, and knows it.' },
  { value: 'night', label: 'Night', icon: 'moon', note: 'Windows lit, street lamps on, pigeons off duty.' },
  { value: 'cycle', label: 'All of it', icon: 'lap', note: 'The day goes round while you play. They do that.' },
];

const CONTROL_OPTIONS: readonly Option<ControlScheme>[] = [
  { value: 'stick', label: 'Stick', note: 'A stick to drive, HAND to grab, SLAP to say hello.' },
  { value: 'hands', label: 'Two hands', note: 'Each half of the screen is that side’s arm. Hold to swing.' },
];

type SegKey = 'assist' | 'quality' | 'timeOfDay' | 'controls';
type ToggleKey = 'anchorMarkers' | 'cameraShake' | 'reduceMotion' | 'subtitles';
type SliderKey = 'musicVolume' | 'sfxVolume' | 'voiceVolume';

const TABS = [
  { id: 'sound', label: 'Sound', icon: 'speaker', colour: 'var(--gold)' },
  { id: 'driving', label: 'Driving', icon: 'grab', colour: 'var(--teal)' },
  { id: 'picture', label: 'Picture', icon: 'sunset', colour: 'var(--sky)' },
  { id: 'comfort', label: 'Comfort', icon: 'motion', colour: 'var(--pink)' },
] as const satisfies readonly { id: string; label: string; icon: IconName; colour: string }[];

export class SettingsScreen {
  readonly el: HTMLElement;
  private readonly segs = new Map<SegKey, { el: HTMLElement; options: readonly Option<string>[]; note: HTMLElement }>();
  private readonly toggles = new Map<ToggleKey, HTMLElement>();
  private readonly sliders = new Map<SliderKey, { el: HTMLElement; value: Text }>();
  private readonly tabs: HTMLElement[];
  private readonly panels: HTMLElement[];
  private readonly note = h('p', { class: 'sg__saved', 'data-role': 'storage-note' });
  /** The graphics card let go of the picture: no more than this for now, and what happened (`tell`). */
  private most: Exclude<QualityLevel, 'auto'> | null = null;
  private readonly happened = h('p', { class: 'sg__small', hidden: true });
  private current: Settings | null = null;

  constructor(private readonly change: SettingChange) {
    const p = page('settings', 'SETTINGS', { fine: `*${FINE.settings}`, colour: '#26336f' });
    this.el = p.el;
    const panel = (id: string, ...rows: HTMLElement[]) => h('div', { class: 'sg__panel', role: 'tabpanel', 'data-panel': id }, ...rows);
    this.panels = [
      panel(
        'sound',
        this.slider('musicVolume', 'Music', 'All played by hand'),
        this.slider('sfxVolume', 'Effects', 'Brum, clap, boing'),
        this.slider('voiceVolume', 'Voices', 'Everyone but the Moon is loud'),
        this.toggle('subtitles', 'Subtitles', 'What was said, along the bottom'),
      ),
      panel('driving', this.segment('controls', 'Controls', CONTROL_OPTIONS), this.segment('assist', 'Swing assist', ASSIST_OPTIONS), this.toggle('anchorMarkers', 'Show what a hand would grab', 'A small ring on the building')),
      panel('picture', this.segment('timeOfDay', 'Time of day', TIME_OPTIONS), this.segment('quality', 'Quality', QUALITY_OPTIONS), this.happened),
      panel(
        'comfort',
        this.toggle('cameraShake', 'Camera shake', 'The camera feels it too'),
        this.toggle('reduceMotion', 'Reduce motion', 'Fewer bounces, calmer cards. The planet still turns.'),
        h(
          'div',
          { class: 'sg__actions' },
          button('replay-tutorial', 'Show me the ropes again', { icon: icon('tutorial'), variant: 'white small' }),
          button('reset-progress', 'Forget everything', { icon: icon('trash'), variant: 'coral small' }),
        ),
        this.note,
      ),
    ];
    this.tabs = TABS.map((t) =>
      blocking(
        h('button', { type: 'button', class: 'sg__tab ps-press', role: 'tab', 'data-action': 'settings-tab', 'data-tab': t.id, style: `--face:${t.colour}` }, icon(t.icon), h('span', null, t.label)),
      ),
    );
    p.body.classList.add('sg');
    p.body.append(h('div', { class: 'sg__tabs', role: 'tablist' }, ...this.tabs), h('div', { class: 'sg__paper paper' }, ...this.panels));
    // For the shoulder buttons.
    p.el.append(pager('prev'), pager('next'));
    this.open(0);
  }

  private open(i: number): void {
    this.tabs.forEach((t, k) => {
      t.setAttribute('aria-selected', String(k === i));
      t.toggleAttribute('data-default', k === i);
      this.panels[k].classList.toggle('is-open', k === i);
    });
    this.el.style.setProperty('--tab', TABS[i].colour);
  }

  /** What there is to know about the quality besides what was chosen; shown with the next `render`. */
  tell(most: Exclude<QualityLevel, 'auto'> | null, small: string | null): void {
    this.most = most;
    this.happened.hidden = small === null;
    this.happened.textContent = small && `*${small}`;
  }

  /** Show these settings (on open, and after each change). */
  render(s: Settings, persistent: boolean): void {
    this.current = s;
    for (const [key, seg] of this.segs) {
      const i = Math.max(0, seg.options.findIndex((o) => o.value === s[key]));
      seg.el.style.setProperty('--i', String(i));
      seg.el.querySelectorAll<HTMLElement>('[role="radio"]').forEach((b, j) => b.setAttribute('aria-checked', String(j === i)));
      seg.note.textContent = seg.options[i].note;
    }
    const held = QUALITY_OPTIONS.find((o) => o.value === this.most);
    if (held) this.segs.get('quality')!.note.textContent = `Held at ${held.label} for now: the graphics card dropped the picture. Choose another, and it is yours.`;
    for (const [key, el] of this.toggles) el.setAttribute('aria-checked', String(s[key]));
    for (const [key, sl] of this.sliders) {
      const v = s[key];
      sl.el.style.setProperty('--v', String(v));
      sl.el.setAttribute('aria-valuenow', String(Math.round(v * 100)));
      sl.value.data = v === 0 ? 'Off' : formatPercent(v);
    }
    this.note.textContent = persistent ? 'Everything is remembered on this device.' : 'This browser remembers nothing: settings last until you close the game.';
  }

  /** A delegated click from the root; returns true when it was one of ours. */
  handle(action: string, el: HTMLElement): boolean {
    if (action === 'settings-tab') {
      const now = this.tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
      const step = el.dataset.page === 'next' ? 1 : el.dataset.page === 'prev' ? -1 : 0;
      this.open(step ? (now + step + TABS.length) % TABS.length : Math.max(0, TABS.findIndex((t) => t.id === el.dataset.tab)));
      return true;
    }
    if (!this.current) return false;
    if (action === 'toggle') {
      const key = el.dataset.key as ToggleKey;
      this.change(key, !this.current[key], false);
      return true;
    }
    if (action === 'seg') {
      const key = el.dataset.key as SegKey;
      const value = el.dataset.value as Settings[SegKey];
      if (this.current[key] !== value) this.change(key, value as never, false);
      return true;
    }
    return false;
  }

  private segment<T extends string>(key: SegKey, label: string, options: readonly Option<T>[]): HTMLElement {
    const seg = h(
      'div',
      { class: 'ps-seg', role: 'radiogroup', 'aria-label': label, style: `--n:${options.length}` },
      h('span', { class: 'ps-seg__thumb', 'aria-hidden': 'true' }),
      ...options.map((o) =>
        blocking(
          h('button', { type: 'button', class: 'ps-seg__opt', role: 'radio', 'aria-checked': 'false', 'data-action': 'seg', 'data-key': key, 'data-value': o.value }, o.icon ? icon(o.icon) : null, h('span', null, o.label)),
        ),
      ),
    );
    const note = h('p', { class: 'sg__note' });
    this.segs.set(key, { el: seg, options, note });
    return h('div', { class: 'sg__row sg__row--seg' }, h('h3', null, label), seg, note);
  }

  private toggle(key: ToggleKey, label: string, sub: string): HTMLElement {
    const row = blocking(
      h(
        'button',
        { type: 'button', class: 'sg__row ps-toggle', role: 'switch', 'aria-checked': 'false', 'data-action': 'toggle', 'data-key': key },
        h('span', { class: 'sg__name' }, h('b', null, label), h('small', null, sub)),
        // A hand up for yes, a fist for no.
        h('span', { class: 'sw', 'aria-hidden': 'true' }, h('span', { class: 'sw__knob' })),
      ),
    );
    row.querySelector('.sw__knob')!.innerHTML = gloveSvg('open', { ink: 7 }) + gloveSvg('fist', { ink: 7 });
    this.toggles.set(key, row);
    return row;
  }

  private slider(key: SliderKey, label: string, sub: string): HTMLElement {
    const value = text('');
    const el = blocking(
      h(
        'div',
        { class: 'ps-slider', role: 'slider', tabindex: '0', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': '100', 'data-key': key },
        h('div', { class: 'ps-slider__track' }, h('div', { class: 'ps-slider__fill' })),
        // A wheel, which rolls along its track.
        h('div', { class: 'ps-slider__thumb' }, h('i')),
      ),
    );
    this.sliders.set(key, { el, value });
    wireSlider(el, () => this.current?.[key] ?? 0, (v, live) => this.change(key, Math.round(v * 100) / 100, live));
    return h('div', { class: 'sg__row' }, h('span', { class: 'sg__name' }, h('b', null, label), h('small', null, sub)), el, h('span', { class: 'sg__value' }, value));
  }
}

/** Unseen buttons the shoulder buttons of a gamepad press (`nav.ts`). */
export function pager(way: 'prev' | 'next', action = 'settings-tab'): HTMLElement {
  return blocking(h('button', { type: 'button', class: 'sr', tabindex: '-1', 'aria-hidden': 'true', 'data-action': action, 'data-page': way }));
}

/** Drag, tap or arrow keys over 0…1. `set(v, live)`: live while the finger is still down. */
export function wireSlider(el: HTMLElement, get: () => number, set: (v: number, live: boolean) => void, step = 0.05): void {
  let rect: DOMRect | null = null;
  let pointer = -1;
  const valueAt = (clientX: number) => {
    const r = rect ?? el.getBoundingClientRect();
    // The track's inset, where the wheel's axle stops: half its height.
    const inset = r.height / 2;
    return Math.min(1, Math.max(0, (clientX - r.left - inset) / Math.max(1, r.width - 2 * inset)));
  };
  el.addEventListener('pointerdown', (e) => {
    if (pointer !== -1) return;
    pointer = e.pointerId;
    rect = el.getBoundingClientRect();
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic pointers cannot always be captured; moves still arrive while over the slider.
    }
    el.classList.add('is-dragging');
    set(valueAt(e.clientX), true);
    e.preventDefault();
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId === pointer) set(valueAt(e.clientX), true);
  });
  const end = (e: PointerEvent) => {
    if (e.pointerId !== pointer) return;
    pointer = -1;
    rect = null;
    el.classList.remove('is-dragging');
    set(get(), false);
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('keydown', (e) => {
    // Up and down belong to the focus.
    const d = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0;
    if (!d) return;
    e.preventDefault();
    set(Math.min(1, Math.max(0, get() + d)), false);
  });
}
