/**
 * Settings (DESIGN §12.4): volumes, Swing Assist, graphics quality, comfort switches, time of day,
 * replay tutorial and reset progress. Every control is at least 44 pt tall, and a whole row is the
 * touch target for a switch.
 */
import type { AssistLevel, ControlScheme, QualityLevel, Settings, TimeOfDay } from '../../contracts/game';
import { blocking, button, h, text } from '../dom';
import { formatPercent } from '../format';
import { icon, type IconName } from '../icons';
import { sheet } from './sheet';

export type SettingChange = <K extends keyof Settings>(key: K, value: Settings[K], live: boolean) => void;

interface Option<T extends string> {
  value: T;
  label: string;
  icon?: IconName;
  note: string;
}

export const ASSIST_OPTIONS: readonly Option<AssistLevel>[] = [
  { value: 'relaxed', label: 'Relaxed', note: 'Wide aim, strong pump, forgiving timing. Great for first swings.' },
  { value: 'standard', label: 'Standard', note: 'Balanced aim and release timing: the game as it is tuned.' },
  { value: 'pro', label: 'Pro', note: 'Narrow aim, a tight release window and a bigger boost. For records.' },
];

const QUALITY_OPTIONS: readonly Option<QualityLevel>[] = [
  { value: 'auto', label: 'Auto', note: 'Adjusts the resolution to keep the game smooth.' },
  { value: 'low', label: 'Low', note: 'Fastest: simpler lighting and fewer details.' },
  { value: 'medium', label: 'Medium', note: 'A balance of detail and speed.' },
  { value: 'high', label: 'High', note: 'Full detail and shadows, for newer phones.' },
];

const TIME_OPTIONS: readonly Option<TimeOfDay>[] = [
  { value: 'morning', label: 'Morning', icon: 'sunrise', note: 'Sunrise where you start. Drive round the planet for the rest of the day.' },
  { value: 'day', label: 'Day', icon: 'sun', note: 'Midday where you start. Drive round the planet for the rest of the day.' },
  { value: 'golden', label: 'Golden', icon: 'sunset', note: 'Golden hour where you start: the city looks its best.' },
  { value: 'night', label: 'Night', icon: 'moon', note: 'Night where you start: the windows and street lamps are lit.' },
];

const CONTROL_OPTIONS: readonly Option<ControlScheme>[] = [
  { value: 'stick', label: 'Stick', note: 'Free roam: a stick on the left to drive and drift, a button on the right to hop and grab with an arm. Challenges keep two hands.' },
  { value: 'hands', label: 'Two hands', note: 'Each side of the screen shoots out that side’s arm: hold to swing, hold longer to turn.' },
];

type SegKey = 'assist' | 'quality' | 'timeOfDay' | 'controls';
type ToggleKey = 'anchorMarkers' | 'cameraShake' | 'reduceMotion';
type SliderKey = 'musicVolume' | 'sfxVolume';

interface SegView {
  el: HTMLElement;
  options: readonly Option<string>[];
  note: HTMLElement | null;
}

export class SettingsScreen {
  readonly el: HTMLElement;
  private readonly segs = new Map<SegKey, SegView>();
  private readonly toggles = new Map<ToggleKey, HTMLElement>();
  private readonly sliders = new Map<SliderKey, { el: HTMLElement; value: Text; icon: HTMLElement }>();
  private current: Settings | null = null;

  constructor(private readonly change: SettingChange) {
    const s = sheet('settings', 'Settings');
    this.el = s.el;

    const sound = card(
      'Sound',
      this.slider('musicVolume', 'Music', 'music'),
      this.slider('sfxVolume', 'Effects', 'speaker'),
    );
    const controls = card('Controls', this.segment('controls', 'Controls', CONTROL_OPTIONS, true));
    const assist = card('Swing Assist', this.segment('assist', 'Swing Assist', ASSIST_OPTIONS, true));
    const time = card('Time of day', this.segment('timeOfDay', 'Time of day', TIME_OPTIONS, true, true));
    const quality = card('Graphics', this.segment('quality', 'Graphics quality', QUALITY_OPTIONS, true));
    const comfort = card(
      'Display and comfort',
      this.toggle('anchorMarkers', 'Anchor markers', 'marker'),
      this.toggle('cameraShake', 'Camera shake', 'shake'),
      this.toggle('reduceMotion', 'Reduce motion', 'motion'),
    );
    const actions = h(
      'div',
      { class: 'ps-settings__actions' },
      button('replay-tutorial', 'Replay tutorial', { icon: icon('tutorial'), variant: 'quiet' }),
      button('reset-progress', 'Reset progress', { icon: icon('trash'), variant: 'quiet danger-text' }),
    );

    s.body.append(
      h(
        'div',
        { class: 'ps-settings ps-enter' },
        h('div', { class: 'ps-settings__col' }, controls, sound, assist, time),
        h(
          'div',
          { class: 'ps-settings__col' },
          quality,
          comfort,
          actions,
          h('p', { class: 'ps-settings__note', 'data-role': 'storage-note' }, 'Settings are saved on this device.'),
        ),
      ),
    );
  }

  /** Show these settings (on open, and after each change). */
  render(s: Settings, persistent: boolean): void {
    this.current = s;
    for (const [key, seg] of this.segs) {
      const value = s[key];
      const i = Math.max(0, seg.options.findIndex((o) => o.value === value));
      seg.el.style.setProperty('--i', String(i));
      seg.el.querySelectorAll<HTMLElement>('[role="radio"]').forEach((b, j) => b.setAttribute('aria-checked', String(j === i)));
      if (seg.note) seg.note.textContent = seg.options[i].note;
    }
    for (const [key, el] of this.toggles) el.setAttribute('aria-checked', String(s[key]));
    for (const [key, sl] of this.sliders) this.showSlider(key, s[key], sl);
    const note = this.el.querySelector('[data-role="storage-note"]');
    if (note) note.textContent = persistent ? 'Settings are saved on this device.' : 'Storage is off in this browser: settings last until you close the game.';
  }

  /** A delegated click from the root; returns true when it was one of ours. */
  handle(action: string, el: HTMLElement): boolean {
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

  private segment<T extends string>(key: SegKey, label: string, options: readonly Option<T>[], withNote: boolean, icons = false): HTMLElement {
    const seg = h(
      'div',
      { class: `ps-seg${icons ? ' ps-seg--icons' : ''}`, role: 'radiogroup', 'aria-label': label, style: `--n:${options.length}` },
      h('span', { class: 'ps-seg__thumb', 'aria-hidden': 'true' }),
      ...options.map((o) =>
        blocking(
          h(
            'button',
            { type: 'button', class: 'ps-seg__opt', role: 'radio', 'aria-checked': 'false', 'data-action': 'seg', 'data-key': key, 'data-value': o.value },
            o.icon ? icon(o.icon) : null,
            o.label,
          ),
        ),
      ),
    );
    const note = withNote ? h('p', { class: 'ps-row__note' }) : null;
    this.segs.set(key, { el: seg, options, note });
    return h('div', { class: 'ps-row ps-row--stack' }, seg, note);
  }

  private toggle(key: ToggleKey, label: string, iconName: IconName): HTMLElement {
    const row = blocking(
      h(
        'button',
        { type: 'button', class: 'ps-row ps-toggle', role: 'switch', 'aria-checked': 'false', 'data-action': 'toggle', 'data-key': key },
        icon(iconName, 'ps-icon ps-row__icon'),
        h('span', { class: 'ps-row__label' }, label),
        h('span', { class: 'ps-switch', 'aria-hidden': 'true' }),
      ),
    );
    this.toggles.set(key, row);
    return row;
  }

  private slider(key: SliderKey, label: string, iconName: 'music' | 'speaker'): HTMLElement {
    const value = text('');
    const iconHolder = h('span', { class: 'ps-row__iconwrap' }, icon(iconName, 'ps-icon ps-row__icon'));
    const el = blocking(
      h(
        'div',
        { class: 'ps-slider', role: 'slider', tabindex: '0', 'aria-label': label, 'aria-valuemin': '0', 'aria-valuemax': '100', 'data-key': key },
        h('div', { class: 'ps-slider__track' }, h('div', { class: 'ps-slider__fill' })),
        h('div', { class: 'ps-slider__thumb' }),
      ),
    );
    const view = { el, value, icon: iconHolder };
    iconHolder.dataset.icon = iconName;
    this.sliders.set(key, view);
    this.wireSlider(key, el);
    return h('div', { class: 'ps-row' }, iconHolder, h('span', { class: 'ps-row__label', style: 'flex:0 0 auto;min-width:64px' }, label), el, h('span', { class: 'ps-row__value ps-num' }, value));
  }

  private wireSlider(key: SliderKey, el: HTMLElement): void {
    let rect: DOMRect | null = null;
    let pointer = -1;
    const valueAt = (clientX: number) => {
      const r = rect ?? el.getBoundingClientRect();
      const inset = 14; // the track's inset, where the thumb's centre stops
      return Math.min(1, Math.max(0, (clientX - r.left - inset) / Math.max(1, r.width - 2 * inset)));
    };
    // The change comes back through render(), which moves the thumb and swaps in the mute icon.
    const set = (v: number, live: boolean) => this.change(key, Math.round(v * 100) / 100, live);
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
      if (e.pointerId !== pointer) return;
      set(valueAt(e.clientX), true);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      pointer = -1;
      rect = null;
      el.classList.remove('is-dragging');
      if (this.current) set(this.current[key], false);
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('keydown', (e) => {
      if (!this.current) return;
      const step = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 0.05 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -0.05 : 0;
      if (!step) return;
      e.preventDefault();
      set(Math.min(1, Math.max(0, this.current[key] + step)), false);
    });
  }

  private showSlider(key: SliderKey, v: number, sl: { el: HTMLElement; value: Text; icon: HTMLElement }): void {
    sl.el.style.setProperty('--v', String(v));
    sl.el.setAttribute('aria-valuenow', String(Math.round(v * 100)));
    sl.value.data = formatPercent(v);
    const want = v === 0 ? 'mute' : key === 'musicVolume' ? 'music' : 'speaker';
    if (sl.icon.dataset.icon !== want) {
      sl.icon.dataset.icon = want;
      sl.icon.replaceChildren(icon(want, 'ps-icon ps-row__icon'));
    }
  }
}

function card(title: string, ...rows: HTMLElement[]): HTMLElement {
  return h('section', { class: 'ps-card' }, h('h3', { class: 'ps-card__title' }, title), ...rows);
}
