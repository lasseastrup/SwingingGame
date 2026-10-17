import { describe, expect, it } from 'vitest';
import { UI_ATTR, isUiTarget } from '../../src/ui/target';
import { INSET_PRESETS, insetsFromSearch, parseInsets } from '../../src/ui/safeArea';

/** Just enough of an element tree for `closest('[data-ui]')`. */
class FakeElement {
  readonly attrs = new Set<string>();
  constructor(readonly parentElement: FakeElement | null = null, ...attrs: string[]) {
    for (const a of attrs) this.attrs.add(a);
  }
  closest(selector: string): FakeElement | null {
    const m = /^\[([\w-]+)\]$/.exec(selector);
    if (!m) throw new Error(`unsupported selector ${selector}`);
    for (let e: FakeElement | null = this; e; e = e.parentElement) if (e.attrs.has(m[1])) return e;
    return null;
  }
}

class FakeText {
  constructor(readonly parentElement: FakeElement | null) {}
}

const target = (x: unknown) => x as EventTarget;

describe('isUiTarget', () => {
  const app = new FakeElement(null);
  const canvas = new FakeElement(app);
  const hud = new FakeElement(app);
  const handIndicator = new FakeElement(hud);
  const pauseButton = new FakeElement(hud, UI_ATTR);
  const pauseIcon = new FakeElement(pauseButton);
  const menu = new FakeElement(app, UI_ATTR);
  const menuLabel = new FakeElement(new FakeElement(menu));

  it('lets presses on the play area through to the hands', () => {
    expect(isUiTarget(target(canvas))).toBe(false);
    expect(isUiTarget(target(app))).toBe(false);
    expect(isUiTarget(target(hud))).toBe(false);
    expect(isUiTarget(target(handIndicator))).toBe(false);
  });

  it('keeps presses on buttons and menus, and anything inside them, from the hands', () => {
    expect(isUiTarget(target(pauseButton))).toBe(true);
    expect(isUiTarget(target(pauseIcon))).toBe(true);
    expect(isUiTarget(target(menu))).toBe(true);
    expect(isUiTarget(target(menuLabel))).toBe(true);
  });

  it('handles text nodes, nulls and odd targets', () => {
    expect(isUiTarget(target(new FakeText(pauseButton)))).toBe(true);
    expect(isUiTarget(target(new FakeText(canvas)))).toBe(false);
    expect(isUiTarget(target(new FakeText(null)))).toBe(false);
    expect(isUiTarget(null)).toBe(false);
    expect(isUiTarget(target({}))).toBe(false);
    expect(isUiTarget(target(globalThis))).toBe(false);
  });
});

describe('safe-area override', () => {
  it('parses l,t,r,b in CSS px', () => {
    expect(parseInsets('47,0,47,21')).toEqual({ left: 47, top: 0, right: 47, bottom: 21 });
    expect(parseInsets('59')).toEqual({ left: 59, top: 0, right: 0, bottom: 0 });
    expect(parseInsets(' 10 , ,5 ')).toEqual({ left: 10, top: 0, right: 5, bottom: 0 });
  });

  it('knows the presets', () => {
    expect(parseInsets('notch')).toEqual(INSET_PRESETS.notch);
    expect(parseInsets('Island')).toEqual(INSET_PRESETS.island);
    expect(insetsFromSearch('?scene=ui&insets=notch')).toEqual(INSET_PRESETS.notch);
  });

  it('rejects nonsense', () => {
    expect(parseInsets(null)).toBeNull();
    expect(parseInsets('')).toBeNull();
    expect(parseInsets('a,b')).toBeNull();
    expect(parseInsets('-4,0,0,0')).toBeNull();
    expect(parseInsets('1,2,3,4,5')).toBeNull();
    expect(parseInsets('9999')).toBeNull();
    expect(insetsFromSearch('?scene=ui')).toBeNull();
  });
});
