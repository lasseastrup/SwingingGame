/**
 * Safe areas (DESIGN §15.8). In landscape the notch or Dynamic Island sits at the left or right and
 * the home indicator at the bottom, so the UI lays everything out from four CSS variables:
 * `--sa-l`, `--sa-t`, `--sa-r`, `--sa-b`. They are `env(safe-area-inset-*)` on a device, or fixed
 * values from `?insets=l,t,r,b` (CSS px) so screenshots can simulate a notch.
 */

export interface Insets {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Named presets for `?insets=`: iPhone 14 (notch) and iPhone 15 Pro (Dynamic Island), landscape. */
export const INSET_PRESETS: Readonly<Record<string, Insets>> = {
  none: { left: 0, top: 0, right: 0, bottom: 0 },
  notch: { left: 47, top: 0, right: 47, bottom: 21 },
  island: { left: 59, top: 0, right: 59, bottom: 21 },
};

/** `"l,t,r,b"` in CSS px (missing values are 0), or a preset name. Null when unusable. */
export function parseInsets(value: string | null | undefined): Insets | null {
  if (!value) return null;
  const preset = INSET_PRESETS[value.trim().toLowerCase()];
  if (preset) return { ...preset };
  const parts = value.split(',').map((s) => s.trim());
  if (parts.length === 0 || parts.length > 4) return null;
  const nums = parts.map((p) => (p === '' ? 0 : Number(p)));
  if (nums.some((n) => !Number.isFinite(n) || n < 0 || n > 400)) return null;
  const [left = 0, top = 0, right = 0, bottom = 0] = nums;
  return { left, top, right, bottom };
}

/** The `?insets=` override in a query string, if any. */
export function insetsFromSearch(search: string): Insets | null {
  return parseInsets(new URLSearchParams(search).get('insets'));
}

/** Set the four variables on `root` from an override, or back to the device's insets (null). */
export function applyInsets(root: HTMLElement, insets: Insets | null): void {
  const set = (name: string, px: number | null, env: string) =>
    root.style.setProperty(name, px === null ? `env(${env}, 0px)` : `${px}px`);
  set('--sa-l', insets ? insets.left : null, 'safe-area-inset-left');
  set('--sa-t', insets ? insets.top : null, 'safe-area-inset-top');
  set('--sa-r', insets ? insets.right : null, 'safe-area-inset-right');
  set('--sa-b', insets ? insets.bottom : null, 'safe-area-inset-bottom');
}

/**
 * The insets in effect, in CSS px, read once from a hidden probe whose padding is the four
 * variables. Call on resize, not per frame: it reads layout.
 */
export function measureInsets(probe: HTMLElement): Insets {
  const cs = getComputedStyle(probe);
  return {
    left: parseFloat(cs.paddingLeft) || 0,
    top: parseFloat(cs.paddingTop) || 0,
    right: parseFloat(cs.paddingRight) || 0,
    bottom: parseFloat(cs.paddingBottom) || 0,
  };
}
