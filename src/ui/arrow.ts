/**
 * Where the HUD's off-screen objective arrow goes (DESIGN §9.8, §12.2). Pure and DOM-free, so the
 * placement is tested in Node; `hud/waypoints.ts` draws it.
 *
 * The arrow says which way to turn. It sits where a ray from the middle of the screen, in the
 * direction of the objective, first meets its track: a rectangle inside the safe area whose top
 * edge runs below the HUD's top row, with its corners cut back round the cluster, the stick and the
 * two buttons. So it is clamped to the edge on the objective's side and never covers the objective
 * card, the speedometer, the pause button or a thumb, at any phone size or safe area. The cut-backs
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
import { controlsLayout, unit, type Spot } from './hud/layout';
import type { Insets } from './safeArea';

/** The HUD's geometry as `styles/hud.css` lays it out, in units of 1/10 rem: CSS px on a phone (keep the two in step). */
export const ARROW_GEOMETRY = Object.freeze({
  /** From the arrow's centre to the end of its pointer. */
  reach: 36,
  /** Gap kept between the pointer and anything it must not touch. */
  gap: 5,
  /** Bottom of the top row (the card, the chain at its biggest), below the safe area's top. */
  chipsBottom: 84,
  /** The cluster, top right (fame, bolts, the speedometer): its width, right margin and bottom. */
  meterWidth: 218,
  meterRight: 4,
  meterBottom: 90,
  /** The hand that counts high fives comes in at the left edge as far as this (`.hf`, from three quarters of the inset). */
  fivesRight: 96,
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
   * Corners the arrow keeps out of: the cluster's (top right), the stick's (bottom left) and the
   * buttons' (bottom right), each grown by the arrow's reach and running off into its corner.
   */
  avoid: { x0: number; y0: number; x1: number; y1: number }[];
  /** One more of those, for the card that brings a sticker (`besideCard`): it changes nothing while its left side is at `right`. */
  card: { x0: number; y0: number; x1: number; y1: number };
  /** The controls themselves: the stick, HAND and SLAP. */
  controls: Spot[];
  /** How far from the middle the arrow keeps on the bottom edge. */
  heroClear: number;
  /** The safe area, for deciding whether a target is on screen. */
  safe: { x0: number; y0: number; x1: number; y1: number };
  /** The arrow's own reach on this screen (px). */
  reach: number;
}

export function arrowZones(width: number, height: number, insets: Insets): ArrowZones {
  const g = ARROW_GEOMETRY;
  const s = unit(width, height) / 10;
  const reach = g.reach * s;
  const edge = reach + g.gap;
  const sx0 = insets.left;
  const sx1 = width - insets.right;
  const sy0 = insets.top;
  const sy1 = height - insets.bottom;
  const { stick, hand, slap } = controlsLayout(width, height, insets);
  // Never a rectangle turned inside out on a tiny viewport: it collapses onto the middle instead.
  const cx = width / 2;
  const cy = height / 2;
  const right = Math.max(cx, sx1 - edge);
  const card = { x0: right, y0: -Infinity, x1: Infinity, y1: Infinity };
  return {
    cx,
    cy,
    left: Math.min(cx, sx0 + edge),
    right,
    top: Math.min(cy, sy0 + g.chipsBottom * s + edge),
    bottom: Math.max(cy, sy1 - edge),
    avoid: [
      { x0: sx1 - (g.meterRight + g.meterWidth) * s - edge, y0: -Infinity, x1: Infinity, y1: sy0 + g.meterBottom * s + edge },
      // On a small phone these would reach up to the middle, and the arrow would leap along their tops.
      { x0: -Infinity, y0: Math.max(cy + 12, stick.y - stick.r - edge), x1: stick.x + stick.r + edge, y1: Infinity },
      { x0: slap.x - slap.r - edge, y0: Math.max(cy + 12, Math.min(hand.y - hand.r, slap.y - slap.r) - edge), x1: Infinity, y1: Infinity },
      card,
    ],
    card,
    controls: [stick, hand, slap],
    heroClear: Math.min(Math.max(g.heroClear, g.heroShare * height), slap.x - slap.r - edge - cx),
    safe: { x0: sx0, y0: sy0, x1: sx1, y1: sy1 },
    reach,
  };
}

/** The track's left edge while high fives are being counted there: beside that hand, not behind it. */
export function besideFives(z: ArrowZones): number {
  const s = z.reach / ARROW_GEOMETRY.reach;
  return Math.min(z.cx, Math.max(z.left, z.safe.x0 * 0.75 + ARROW_GEOMETRY.fivesRight * s + z.reach));
}

/**
 * How far in the track's corner has to come (`card.x0`) for the card that brings a sticker, which hangs from
 * the right edge below the cluster (`left` and `bottom`, px). Below it the pins have the edge to themselves
 * again; but where it comes near the height of the middle, as it does on a phone, they stay beside it all the
 * way down: the nearer it is, the faster they would shoot along under it.
 */
export function besideCard(z: ArrowZones, left: number, bottom: number): number {
  const edge = z.reach + ARROW_GEOMETRY.gap;
  const below = z.cy - (bottom + edge);
  // Fast is more than 7000 px per radian, which is what the stick's corner makes of it on the smallest phone.
  z.card.y1 = below * 7000 > (z.right - z.cx) ** 2 ? bottom + edge : Infinity;
  return Math.min(z.right, Math.max(z.cx + z.heroClear, left - edge));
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
  return placeAngle(angle, z, out);
}

/** Place the arrow for something that lies `angle` (rad, screen axes) from the middle of the screen. */
export function placeAngle(angle: number, z: ArrowZones, out: ArrowPlacement): ArrowPlacement {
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
