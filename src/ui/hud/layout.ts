/**
 * Where the HUD puts things. Pure numbers, shared by what draws the controls, what keeps out of their
 * way (`arrow.ts`) and the input layer, which must feel the buttons where the player sees them.
 */
import type { Insets } from '../safeArea';
import type { Box } from './waypoints';

/**
 * The interface's unit in CSS px: 10 on a phone (844 × 390), and half as eager to grow as the screen.
 * It is the page's `rem`, so the style sheets and this file agree (`base.css` has the same formula).
 */
export function unit(width: number, height: number): number {
  return Math.min(16.4, Math.max(8.6, 5 + 0.5 * Math.min(height / 39, width / 84.4)));
}

/** How far the thumb moves the stick to its edge (CSS px, on every screen): `STICK_RADIUS` of the input layer. */
export const STICK_TRAVEL = 52;

export interface Spot {
  /** Centre (CSS px from the screen's top left) and radius of what is drawn there. */
  x: number;
  y: number;
  r: number;
}

export interface ControlsLayout {
  /** Where the stick rests while no thumb is on it. */
  stick: Spot;
  /** The two round buttons lie on the thumb's arc: SLAP further in and a little lower. */
  hand: Spot;
  slap: Spot;
}

/**
 * The touch controls. The phone reports the notch's inset on both sides; the corners themselves are
 * free of it, so the controls may use a quarter of it, where thumbs are.
 */
export function controlsLayout(width: number, height: number, insets: Insets): ControlsLayout {
  const u = unit(width, height);
  const rh = 4.8 * u;
  const rs = 4.1 * u;
  const hand = {
    x: width - Math.max(insets.right * 0.75 + rh + 0.9 * u, 9.2 * u),
    y: height - Math.max(insets.bottom * 0.6 + rh + 3.2 * u, 9.2 * u),
    r: rh,
  };
  const ring = STICK_TRAVEL + u;
  return {
    stick: {
      x: Math.max(insets.left * 0.75 + ring + 1.4 * u, 9.6 * u),
      y: height - (insets.bottom * 0.6 + ring + 1.4 * u),
      r: ring,
    },
    hand,
    slap: { x: hand.x - 11.2 * u, y: hand.y + 2.5 * u, r: rs },
  };
}

/** Where the points of a running chain stand, at their biggest (`.hc` in `hud.css`). */
export function chainBox(width: number, height: number, insets: Insets): Box {
  const u = unit(width, height);
  const x = width / 2 + 2.6 * u;
  return { x0: x - 9 * u, y0: insets.top, x1: x + 9 * u, y1: insets.top + 9 * u };
}

/** Two pins nearer to each other than this would print their distances over one another (rem). */
const CROWD = { x: 6.4, y: 2.6 };
/** One that has given way goes on doing so until it is clearly the nearer of the two (m), or they would take turns. */
const MANNERS = 6;

/**
 * Which of `n` pins give way: of two that stand on each other's toes, whichever is about the thing
 * further off says nothing more and stands behind. `gives` is what they did a frame ago, and what they
 * do now.
 */
export function giveWay(n: number, x: ArrayLike<number>, y: ArrayLike<number>, away: ArrayLike<number>, rem: number, gives: Uint8Array): void {
  // Bit 1 is the new answer, so that every pair is judged by the old one.
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < i; j++) {
      if (Math.abs(x[i] - x[j]) >= CROWD.x * rem || Math.abs(y[i] - y[j]) >= CROWD.y * rem) continue;
      const further = away[i] + (gives[i] & 1) * MANNERS - away[j] - (gives[j] & 1) * MANNERS;
      gives[further >= 0 ? i : j] |= 2;
    }
  }
  for (let i = 0; i < n; i++) gives[i] >>= 1;
}

/** Which button a touch means: the nearer one, so a thumb that misses the drawing still hits it. */
export function buttonAt(l: ControlsLayout, x: number, y: number): 'hand' | 'slap' {
  const d = (s: Spot) => (x - s.x) ** 2 + (y - s.y) ** 2;
  return d(l.slap) < d(l.hand) ? 'slap' : 'hand';
}
