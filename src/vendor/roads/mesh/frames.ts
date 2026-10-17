import { Vector3 } from 'three';
import type { RoadSpline } from '../model/RoadSpline';
import { wrapAngle } from '../core/xz';

/**
 * An orthonormal frame at a point on a road centreline.
 * `right` is the driver's right-hand side; `up` completes the basis.
 */
export interface Frame {
  u: number;
  /** Arc length from the start of the spline, in metres. Drives texture V. */
  distance: number;
  position: Vector3;
  tangent: Vector3;
  right: Vector3;
  up: Vector3;
  /**
   * How far the surface rises per metre of lateral offset to the right, or absent for a level one.
   *
   * A road tips across its width only where it meets a tilted junction, to match the plane at the
   * gate, and eases back to level along the blend — see `gradedCrossfall`. Applied as a shear
   * rather than as a roll of the frame, so nothing moves in plan: a roll would pull every slot
   * inward by the cosine of the tilt, which on a 10% cross-slope is 4 cm at the back of a footway,
   * and lean every kerb face off the vertical the junction's kerbs stand on.
   */
  crossfall?: number;
}

const WORLD_UP = new Vector3(0, 1, 0);

/**
 * Build the sweep frame at `u`.
 *
 * ## Why not Frenet frames
 *
 * `THREE.Curve.computeFrenetFrames()` is the obvious candidate and it is the
 * wrong tool here. The Frenet normal points toward the centre of curvature, so
 * it **flips through 180° at every inflection point** — exactly where an S-bend
 * road changes hand. Sweeping a cross-section along it turns the road inside
 * out mid-curve. Rotation-minimising frames fix the flip but drift, and they
 * still give no direct control over cross slope.
 *
 * A road always has a well-defined "up", so anchoring the frame to world up is
 * both more robust and more useful: `right` is derived from the *horizontal*
 * component of the tangent, which keeps the cross-section level across a hill
 * crest instead of tipping it, and banking becomes an explicit roll about the
 * tangent rather than an accident of the curve's geometry.
 */
export function frameAt(spline: RoadSpline, u: number, bank = 0, out?: Frame): Frame {
  const frame: Frame = out ?? {
    u: 0,
    distance: 0,
    position: new Vector3(),
    tangent: new Vector3(),
    right: new Vector3(),
    up: new Vector3(),
  };

  frame.u = u;
  frame.distance = spline.uToDistance(u);
  spline.pointAt(u, frame.position);
  spline.tangentAt(u, frame.tangent);

  // Lateral axis comes from the tangent flattened onto the ground plane, so a
  // gradient tilts the road along its length without rolling it sideways.
  _horiz.set(frame.tangent.x, 0, frame.tangent.z);
  if (_horiz.lengthSq() < 1e-12) _horiz.set(0, 0, 1);
  else _horiz.normalize();

  frame.right.copy(_horiz).cross(WORLD_UP).normalize();
  frame.up.copy(frame.right).cross(frame.tangent).normalize();

  if (bank !== 0) {
    frame.right.applyAxisAngle(frame.tangent, bank);
    frame.up.applyAxisAngle(frame.tangent, bank);
  }

  return frame;
}

export function framesFor(spline: RoadSpline, us: number[], bank = 0): Frame[] {
  return us.map((u) => frameAt(spline, u, bank));
}

/**
 * How much of the local radius a cross-section may reach across on the inside of a bend.
 *
 * The same number the junction corners have used since they were written, and for the same reason:
 * an offset of exactly the radius is a cusp and anything past it is inside out, so the limit wants
 * headroom rather than to sit on the boundary.
 */
export const SAFE_CURVE_FRACTION = 0.85;

/**
 * How far paint may sit from the centreline at each frame, so that a stripe cannot leave the road on
 * the inside of a bend.
 *
 * The surface itself no longer needs this. A bend too tight for the cross-section is trimmed and
 * paved by the sweep — see `layOut` in `sweep.ts` — which is the right answer and cannot be written
 * as a lateral offset. Paint still is a lateral offset, and a lane line 3.8 m from the crown on a
 * three-metre bend traces a curve of radius −0.8: it turns inside out and lies across the road it is
 * supposed to be marking. Holding it inside the local radius keeps it on the tarmac, which by then
 * reaches out to the mitre and so is wider here than this limit, at the cost of the line kinking
 * rather than mitring at the apex. On a hairpin that is not the thing anybody looks at.
 *
 * ## Measured per segment, not per frame
 *
 * A fold happens *across* a step: two frames, one length of road between them. So the radius that
 * binds is the one that step turns through, and the limit belongs to both of its frames. Measuring
 * instead at a frame — the heading change between its two neighbours over the distance between them
 * — averages two steps and under-reports a peak that falls inside one of them.
 *
 * `curvatureAt` on the spline is worse again for this purpose: it smooths over a fixed two-metre
 * window whatever the sampling, and a limit built on a smoothed peak is a limit that still folds.
 *
 * ## Per side
 *
 * Because a road that turns both ways constrains a different edge at each bend, and an S-curve would
 * otherwise carry one bend's limit through the inflection into the next.
 */
export function insideOffsetCaps(frames: Frame[]): { left: number[]; right: number[] } {
  const left = new Array<number>(frames.length).fill(Infinity);
  const right = new Array<number>(frames.length).fill(Infinity);

  for (let i = 1; i < frames.length; i++) {
    const before = frames[i - 1];
    const after = frames[i];
    const turn = wrapAngle(
      Math.atan2(after.tangent.z, after.tangent.x) - Math.atan2(before.tangent.z, before.tangent.x),
    );
    const run = after.distance - before.distance;
    if (run <= 1e-6 || Math.abs(turn) < 1e-9) continue;

    // Positive means turning toward the road's own right, which is the side the centre of curvature
    // is on and therefore the side that folds.
    const cap = (SAFE_CURVE_FRACTION * run) / Math.abs(turn);
    const side = turn > 0 ? right : left;
    side[i - 1] = Math.min(side[i - 1], cap);
    side[i] = Math.min(side[i], cap);
  }

  return { left, right };
}

/**
 * World position of a point given in cross-section coordinates.
 * `ground` pins the vertex to grade instead of to the frame, which is what
 * turns an elevated road's verge into an embankment automatically.
 *
 * ## Heights stand plumb
 *
 * A height is measured straight up, not along the frame's `up`. That axis is square to the road
 * surface, so on a gradient it leans back along the road — and a kerb 150 mm high on a 7.5 % slope
 * came out leaning 11 mm along it, the footway at 180 mm by 13 mm. Inside a road that is invisible.
 * At a gate it is a crack: a junction's corner is built plumb from the gate line, and the road's own
 * kerb and footway arrived 13 mm short of it on every graded arm — a strip of nothing the full width
 * of the pavement. Kerbs are built plumb, so this is also the right shape.
 *
 * Only the lean along the road is taken out. A banked road's lean across it is the bank, and stays.
 */
export function localToWorld(
  frame: Frame,
  lateral: number,
  height: number,
  target: Vector3,
  ground?: { y: number },
): Vector3 {
  target.copy(frame.position);
  target.x += frame.right.x * lateral;
  target.y += frame.right.y * lateral;
  target.z += frame.right.z * lateral;

  if (ground) {
    target.y = ground.y;
  } else {
    let ux = frame.up.x;
    const uy = frame.up.y;
    let uz = frame.up.z;
    const fx = frame.tangent.x;
    const fz = frame.tangent.z;
    const flat = fx * fx + fz * fz;
    if (flat > 1e-12) {
      const along = (ux * fx + uz * fz) / flat;
      ux -= along * fx;
      uz -= along * fz;
    }
    const size = Math.sqrt(ux * ux + uy * uy + uz * uz);
    const k = size > 1e-12 ? height / size : height;
    target.x += ux * k;
    target.y += uy * k;
    target.z += uz * k;
    if (frame.crossfall) target.y += frame.crossfall * lateral;
  }
  return target;
}

const _horiz = new Vector3();
