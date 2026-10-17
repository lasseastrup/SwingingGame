/**
 * Where the HUD's off-screen objective arrow goes (DESIGN §9.8, §12.2). Pure and DOM-free, so the
 * placement is tested in Node; `hud.ts` draws it.
 *
 * The arrow says which way to turn. It sits where a ray from the middle of the screen, in the
 * direction of the objective, first meets its track: a rectangle inside the safe area whose top
 * edge runs below the HUD's top row, with its corners cut back round the speed meter and the two
 * hand indicators. So it is clamped to the edge on the objective's side and never covers the chips,
 * the meter, the pause button or a thumb's indicator, at any phone size or safe area. The cut-backs
 * are boxes that reach into the screen's corners, so every ray meets the track once and the arrow
 * slides round them without jumping.
 *
 * An objective in front but off screen is pointed at along its projection. One behind the camera
 * has no meaningful projection (the app hands over its mirror image), so only its bearing counts:
 * straight behind puts the arrow at the bottom edge pointing down (turn round), and the further it
 * lies to one side, the further the arrow moves round toward that side's edge, which is the shorter
 * way to turn. The middle of the bottom edge is the hero's (the camera frames them there), so the
 * arrow stops beside them, on the objective's side.
 */
import type { Insets } from './safeArea';

/** The HUD's geometry in CSS px, as ui.css lays it out (keep the two in step). */
export const ARROW_GEOMETRY = Object.freeze({
  /** From the arrow's centre to the end of its pointer. */
  reach: 35,
  /** Gap kept between the pointer and anything it must not touch. */
  gap: 5,
  /** Bottom of the HUD's top row's chips and of the pause button, below the safe area's top. */
  chipsBottom: 56,
  /** The speed and flow meter, top right: its width, right margin and bottom. */
  meterWidth: 186,
  meterRight: 12,
  meterBottom: 88,
  /** The hand indicators, bottom corners: size, margins from the safe area's side and bottom. */
  handSize: 72,
  handSide: 22,
  handBottom: 18,
  /** How close, along either axis, the arrow's centre may come to a hand indicator's centre. */
  handClear: 84,
  /** A target this far inside the safe area is on screen: no arrow. */
  onScreen: 28,
  /**
   * On the bottom edge, the arrow's centre keeps this far from the middle, where the hero stands: at
   * least this, and more on taller screens, where the camera's fixed field of view draws the hero
   * bigger (`heroShare` of the viewport's height).
   */
  heroClear: 66,
  heroShare: 0.17,
  /**
   * tan(vertical field of view / 2) assumed when reading a target behind the camera from its
   * mirrored projection. The camera's field of view runs from 62° to 80° (DESIGN §8); 70° is close
   * enough for a pointer, and the error only changes how fast it slides round the bottom.
   */
  tanHalfFov: 0.7,
});

/** The track and what it avoids, worked out once per viewport size (`arrowZones`). */
export interface ArrowZones {
  /** Where rays start: the middle of the viewport, the projection's centre. */
  cx: number;
  cy: number;
  /** The track's rectangle. */
  left: number;
  right: number;
  top: number;
  bottom: number;
  /**
   * Corners the arrow keeps out of: the meter's (top right) and the hand indicators' (bottom left and
   * right), each grown by the arrow's reach and running off into its corner of the screen.
   */
  avoid: { x0: number; y0: number; x1: number; y1: number }[];
  /** The hand indicators' centres. */
  hands: { x: number; y: number }[];
  /** How far from the middle the arrow keeps on the bottom edge. */
  heroClear: number;
  /** The safe area, for deciding whether a target is on screen. */
  safe: { x0: number; y0: number; x1: number; y1: number };
}

export function arrowZones(width: number, height: number, insets: Insets): ArrowZones {
  const g = ARROW_GEOMETRY;
  const edge = g.reach + g.gap;
  const sx0 = insets.left;
  const sx1 = width - insets.right;
  const sy0 = insets.top;
  const sy1 = height - insets.bottom;
  const handY = sy1 - g.handBottom - g.handSize / 2;
  const handL = sx0 + g.handSide + g.handSize / 2;
  const handR = sx1 - g.handSide - g.handSize / 2;
  const c = g.handClear;
  // Never a rectangle turned inside out on a tiny viewport: it collapses onto the middle instead.
  const cx = width / 2;
  const cy = height / 2;
  return {
    cx,
    cy,
    left: Math.min(cx, sx0 + edge),
    right: Math.max(cx, sx1 - edge),
    top: Math.min(cy, sy0 + g.chipsBottom + edge),
    bottom: Math.max(cy, sy1 - edge),
    avoid: [
      { x0: sx1 - g.meterRight - g.meterWidth - edge, y0: -Infinity, x1: Infinity, y1: sy0 + g.meterBottom + edge },
      { x0: -Infinity, y0: handY - c, x1: handL + c, y1: Infinity },
      { x0: handR - c, y0: handY - c, x1: Infinity, y1: Infinity },
    ],
    hands: [
      { x: handL, y: handY },
      { x: handR, y: handY },
    ],
    heroClear: Math.max(g.heroClear, g.heroShare * height),
    safe: { x0: sx0, y0: sy0, x1: sx1, y1: sy1 },
  };
}

/** The objective as the app gives it (HudInfo.target): CSS px, mirrored when behind. */
export interface ArrowTarget {
  show: boolean;
  x: number;
  y: number;
  behind: boolean;
}

export interface ArrowPlacement {
  show: boolean;
  /** The arrow's centre (CSS px). */
  x: number;
  y: number;
  /** Which way the pointer points (rad, screen axes: 0 right, π/2 down). */
  angle: number;
}

export function newArrowPlacement(): ArrowPlacement {
  return { show: false, x: 0, y: 0, angle: 0 };
}

/** Place the arrow for `t`, writing into `out` (no allocation). */
export function placeArrow(t: ArrowTarget, z: ArrowZones, out: ArrowPlacement): ArrowPlacement {
  out.show = false;
  if (!t.show || !Number.isFinite(t.x) || !Number.isFinite(t.y)) return out;
  let angle: number;
  if (!t.behind) {
    const m = ARROW_GEOMETRY.onScreen;
    const s = z.safe;
    if (t.x > s.x0 + m && t.x < s.x1 - m && t.y > s.y0 + m && t.y < s.y1 - m) return out;
    angle = Math.atan2(t.y - z.cy, t.x - z.cx);
  } else {
    // The mirror image's sideways offset from the middle gives the bearing off straight behind:
    // tan(bearing) = 2·|dx|·tan(fov/2) / height. 0 points straight down, a quarter turn to the side.
    const dx = z.cx - t.x;
    const h = Math.max(1, 2 * z.cy);
    const bearing = Math.atan((2 * Math.abs(dx) * ARROW_GEOMETRY.tanHalfFov) / h);
    angle = dx >= 0 ? Math.PI / 2 - bearing : Math.PI / 2 + bearing;
  }
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const d = trackHit(z, dx, dy);
  out.show = true;
  out.x = z.cx + dx * d;
  out.y = z.cy + dy * d;
  out.angle = angle;
  // Beside the hero, not on them: along the bottom edge the arrow stops short of the middle, on the
  // side it points to (the right, for an objective dead behind).
  const clear = z.heroClear;
  if (out.y >= z.bottom - 0.5 && Math.abs(out.x - z.cx) < clear) out.x = z.cx + (dx < -1e-6 ? -clear : clear);
  return out;
}

/** How far a ray from the middle travels before it leaves the track or meets something to avoid. */
function trackHit(z: ArrowZones, dx: number, dy: number): number {
  const { cx, cy } = z;
  let t = Infinity;
  if (dx > 1e-9) t = Math.min(t, (z.right - cx) / dx);
  else if (dx < -1e-9) t = Math.min(t, (z.left - cx) / dx);
  if (dy > 1e-9) t = Math.min(t, (z.bottom - cy) / dy);
  else if (dy < -1e-9) t = Math.min(t, (z.top - cy) / dy);
  // Into a corner to keep out of (a slab test: where the ray enters the box).
  for (const m of z.avoid) {
    const enter = Math.max(slabIn(cx, dx, m.x0, m.x1), slabIn(cy, dy, m.y0, m.y1));
    const leave = Math.min(slabOut(cx, dx, m.x0, m.x1), slabOut(cy, dy, m.y0, m.y1));
    if (enter <= leave && enter > 0) t = Math.min(t, enter);
  }
  return Number.isFinite(t) ? Math.max(0, t) : 0;
}

/** Where a ray from `c` along `d` enters the slab [lo, hi] (−∞ if it starts in it and runs along it, +∞ if never). */
function slabIn(c: number, d: number, lo: number, hi: number): number {
  if (Math.abs(d) < 1e-9) return c >= lo && c <= hi ? -Infinity : Infinity;
  return Math.min((lo - c) / d, (hi - c) / d);
}

/** Where it leaves the slab. */
function slabOut(c: number, d: number, lo: number, hi: number): number {
  if (Math.abs(d) < 1e-9) return c >= lo && c <= hi ? Infinity : -Infinity;
  return Math.max((lo - c) / d, (hi - c) / d);
}
