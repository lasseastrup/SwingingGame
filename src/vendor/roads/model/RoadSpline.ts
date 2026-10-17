import { CubicBezierCurve3, CurvePath, Vector3 } from 'three';
import { ControlPoint, type ControlPointJSON } from './ControlPoint';
import { uid, reserveUid } from '../core/uid';
import { clamp, type Vec2 } from '../core/xz';

/**
 * A user-authored road centreline: a chain of cubic Beziers driven by control
 * points with handles.
 *
 * ## Why extend CurvePath
 *
 * `CurvePath.getPoint(t)` is **already arc-length parameterised** — it converts
 * `t` into a distance along the whole path, locates the sub-curve, and calls
 * that curve's own `getPointAt`. So `t` here means "fraction of total length",
 * not "fraction of Bezier parameter", and evenly spaced `u` gives evenly spaced
 * points. That is exactly what a road sweep needs, and it means we do not hand
 * roll a length lookup table.
 *
 * Corollary: do **not** call `getPointAt(u)` on this class. That would run the
 * base `Curve` length LUT on top of an already-uniform mapping — redundant work
 * and extra interpolation error. Use `pointAt` / the raw `getPoint`.
 *
 * ## The `u` convention
 *
 * Everywhere in this codebase, `u` is normalised arc length in `[0, 1]` along a
 * spline. Junctions, profile sections and trims all address the road in `u`.
 */
export class RoadSpline extends CurvePath<Vector3> {
  readonly id: string;
  name: string;
  points: ControlPoint[] = [];
  closed = false;

  /**
   * Bumped on every geometric edit. Caches downstream (polyline, graph, mesh)
   * compare against it instead of trying to diff control points.
   */
  version = 0;

  private flatCache: FlatPolyline | null = null;
  private cachedLength = 0;

  constructor(id?: string, name?: string) {
    super();
    this.id = id ?? uid('s');
    this.name = name ?? this.id;
  }

  // -------------------------------------------------------------------------
  // Editing
  // -------------------------------------------------------------------------

  addPoint(position: Vector3, index?: number): ControlPoint {
    const cp = new ControlPoint(position);
    if (index === undefined || index >= this.points.length) this.points.push(cp);
    else this.points.splice(Math.max(0, index), 0, cp);
    this.rebuild();
    return cp;
  }

  removePoint(id: string): boolean {
    const i = this.points.findIndex((p) => p.id === id);
    if (i < 0) return false;
    this.points.splice(i, 1);
    this.rebuild();
    return true;
  }

  pointById(id: string): ControlPoint | undefined {
    return this.points.find((p) => p.id === id);
  }

  get isValid(): boolean {
    return this.points.length >= 2;
  }

  /** Total centreline length in metres. */
  get length(): number {
    return this.cachedLength;
  }

  /**
   * Recompute `auto` handles, rebuild the Bezier chain, and invalidate caches.
   * Must be called after any control point or handle change.
   */
  rebuild(): void {
    this.updateAutoHandles();
    this.curves.length = 0;

    const n = this.points.length;
    if (n >= 2) {
      const segCount = this.closed ? n : n - 1;
      const a = new Vector3();
      const b = new Vector3();
      for (let i = 0; i < segCount; i++) {
        const p0 = this.points[i];
        const p1 = this.points[(i + 1) % n];
        const curve = new CubicBezierCurve3(
          p0.position.clone(),
          p0.controlOut(a).clone(),
          p1.controlIn(b).clone(),
          p1.position.clone(),
        );
        // The default 200 subdivisions per sub-curve is far more than a road
        // segment needs and it is recomputed on every edit. Scale it to the
        // chord instead: sub-centimetre length error at a fraction of the cost.
        const chord = p0.position.distanceTo(p1.position);
        curve.arcLengthDivisions = Math.round(clamp(chord * 0.5, 16, 128));
        this.add(curve);
      }
    }

    this.updateArcLengths();
    this.cachedLength = this.curves.length > 0 ? super.getLength() : 0;
    this.flatCache = null;
    this.version += 1;
  }

  /**
   * Derive handles for points in `auto` mode from their neighbours.
   *
   * Direction is the normalised average of the incoming and outgoing chord
   * directions (a cardinal spline in Bezier form, so C1 continuous), but each
   * handle's *length* is a third of its own adjacent chord. Scaling each side
   * independently is what keeps a short segment next to a long one from
   * ballooning into an overshoot loop.
   */
  private updateAutoHandles(): void {
    const n = this.points.length;
    if (n < 2) return;

    const dirPrev = new Vector3();
    const dirNext = new Vector3();
    const tangent = new Vector3();

    for (let i = 0; i < n; i++) {
      const cp = this.points[i];
      if (cp.mode !== 'auto') continue;

      const hasPrev = this.closed || i > 0;
      const hasNext = this.closed || i < n - 1;
      const prev = this.points[(i - 1 + n) % n];
      const next = this.points[(i + 1) % n];

      let lenPrev = 0;
      let lenNext = 0;

      if (hasPrev) {
        dirPrev.subVectors(cp.position, prev.position);
        lenPrev = dirPrev.length();
        if (lenPrev > 1e-6) dirPrev.divideScalar(lenPrev);
        else dirPrev.set(0, 0, 0);
      } else {
        dirPrev.set(0, 0, 0);
      }

      if (hasNext) {
        dirNext.subVectors(next.position, cp.position);
        lenNext = dirNext.length();
        if (lenNext > 1e-6) dirNext.divideScalar(lenNext);
        else dirNext.set(0, 0, 0);
      } else {
        dirNext.set(0, 0, 0);
      }

      tangent.copy(dirPrev).add(dirNext);
      if (tangent.lengthSq() < 1e-12) {
        // Doubled-back or degenerate neighbours: fall back to whichever chord exists.
        tangent.copy(hasNext ? dirNext : dirPrev);
      }
      if (tangent.lengthSq() < 1e-12) {
        cp.handleIn.set(0, 0, 0);
        cp.handleOut.set(0, 0, 0);
        continue;
      }
      tangent.normalize();

      const outLen = (hasNext ? lenNext : lenPrev) / 3;
      const inLen = (hasPrev ? lenPrev : lenNext) / 3;
      cp.handleOut.copy(tangent).multiplyScalar(outLen);
      cp.handleIn.copy(tangent).multiplyScalar(-inLen);
    }
  }

  // -------------------------------------------------------------------------
  // Evaluation
  // -------------------------------------------------------------------------

  /**
   * Position at normalised arc length `u`.
   *
   * Wraps `CurvePath.getPoint`, which returns `null` when the internal walk
   * runs off the end of the cumulative length table — reachable at `u === 1`
   * through pure floating point. Clamping is not enough on its own, so the tail
   * falls back to the final control point.
   */
  pointAt(u: number, target = new Vector3()): Vector3 {
    if (this.curves.length === 0) {
      return target.copy(this.points[0]?.position ?? ZERO);
    }
    const t = clamp(u, 0, 1);
    const p = this.getPoint(t, target);
    if (p) return p;
    const last = this.curves[this.curves.length - 1];
    return last.getPoint(1, target);
  }

  /**
   * Unit tangent at `u`, by central difference.
   *
   * `Curve.getTangent` would work, but it uses a fixed 1e-4 delta in `t`, which
   * on a 400 m spline is a 0.04 m chord — noisy near sub-curve joins. Scaling
   * the delta to the spline's length keeps the estimate stable.
   */
  tangentAt(u: number, target = new Vector3()): Vector3 {
    const total = this.cachedLength || 1;
    const delta = clamp(0.5 / total, 1e-5, 1e-2);
    const t = clamp(u, 0, 1);
    const t0 = Math.max(0, t - delta);
    const t1 = Math.min(1, t + delta);
    const a = this.pointAt(t0, _tmpA);
    const b = this.pointAt(t1, _tmpB);
    target.subVectors(b, a);
    if (target.lengthSq() < 1e-12) target.set(0, 0, 1);
    return target.normalize();
  }

  /**
   * Which Bezier segment (and therefore which pair of control points) contains
   * `u`. Used when inserting a point so it lands between the right neighbours.
   */
  segmentIndexAt(u: number): number {
    if (this.curves.length === 0) return 0;
    const target = clamp(u, 0, 1) * this.cachedLength;
    const cumulative = this.getCurveLengths();
    for (let i = 0; i < cumulative.length; i++) {
      if (cumulative[i] >= target) return i;
    }
    return this.curves.length - 1;
  }

  /** Convert a distance in metres to a delta in `u`. */
  distanceToU(metres: number): number {
    return this.cachedLength > 1e-6 ? metres / this.cachedLength : 0;
  }

  /** Convert a `u` delta to metres. */
  uToDistance(du: number): number {
    return du * this.cachedLength;
  }

  // -------------------------------------------------------------------------
  // Flattened polyline (intersection + picking)
  // -------------------------------------------------------------------------

  /**
   * A cached XZ polyline approximation.
   *
   * Deliberately sampled at a **fixed** accuracy rather than the display
   * resolution. Junction positions must not move when the user drags the mesh
   * resolution slider, so intersection detection gets its own tolerance and the
   * renderer gets its own.
   */
  flatPolyline(): FlatPolyline {
    if (this.flatCache && this.flatCache.version === this.version) return this.flatCache;
    this.flatCache = buildFlatPolyline(this);
    return this.flatCache;
  }

  /**
   * Nearest point on the spline to a world XZ position.
   * Coarse scan over the cached polyline, then a short golden-section refine.
   */
  closestU(target: Vec2): { u: number; distance: number } {
    const poly = this.flatPolyline();
    let bestU = 0;
    let bestSq = Infinity;

    for (let i = 0; i < poly.points.length - 1; i++) {
      const a = poly.points[i];
      const b = poly.points[i + 1];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const lenSq = abx * abx + abz * abz;
      let t = 0;
      if (lenSq > 1e-12) {
        t = clamp(((target.x - a.x) * abx + (target.z - a.z) * abz) / lenSq, 0, 1);
      }
      const px = a.x + abx * t;
      const pz = a.z + abz * t;
      const dSq = (target.x - px) ** 2 + (target.z - pz) ** 2;
      if (dSq < bestSq) {
        bestSq = dSq;
        bestU = poly.us[i] + (poly.us[i + 1] - poly.us[i]) * t;
      }
    }

    // Refine against the real curve; the polyline chord can be off by a few cm
    // on tight curves and section selection wants better than that.
    const span = 2 / Math.max(1, poly.points.length);
    let lo = Math.max(0, bestU - span);
    let hi = Math.min(1, bestU + span);
    for (let i = 0; i < 24; i++) {
      const m1 = lo + (hi - lo) * 0.382;
      const m2 = lo + (hi - lo) * 0.618;
      const d1 = flatDistSq(this.pointAt(m1, _tmpA), target);
      const d2 = flatDistSq(this.pointAt(m2, _tmpB), target);
      if (d1 < d2) hi = m2;
      else lo = m1;
    }
    const u = (lo + hi) * 0.5;
    return { u, distance: Math.sqrt(flatDistSq(this.pointAt(u, _tmpA), target)) };
  }

  // -------------------------------------------------------------------------
  // Serialisation
  // -------------------------------------------------------------------------

  /**
   * Named `serialize` rather than `toJSON` because `CurvePath` already defines
   * `toJSON` with an incompatible shape — overriding it would mean either
   * emitting three's curve format or lying about the return type.
   */
  serialize(): RoadSplineJSON {
    return {
      id: this.id,
      name: this.name,
      closed: this.closed,
      points: this.points.map((p) => p.toJSON()),
    };
  }

  static fromJSON(j: RoadSplineJSON): RoadSpline {
    reserveUid(j.id);
    const s = new RoadSpline(j.id, j.name);
    s.closed = j.closed;
    s.points = j.points.map((p) => {
      reserveUid(p.id);
      return ControlPoint.fromJSON(p);
    });
    s.rebuild();
    return s;
  }
}

export interface RoadSplineJSON {
  id: string;
  name: string;
  closed: boolean;
  points: ControlPointJSON[];
}

/** Flattened centreline used by intersection detection and picking. */
export interface FlatPolyline {
  version: number;
  points: Vec2[];
  /** `u` value of each point, same length as `points`. */
  us: number[];
  /** Height of each point, kept so overpass classification can compare Y. */
  ys: number[];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** Fixed sampling accuracy for the intersection polyline. */
const FLAT_MAX_SEG = 1.5; // metres
const FLAT_MAX_ANGLE = (2.5 * Math.PI) / 180; // radians

function buildFlatPolyline(spline: RoadSpline): FlatPolyline {
  const points: Vec2[] = [];
  const us: number[] = [];
  const ys: number[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  const total = spline.length;
  const push = (u: number, p: Vector3) => {
    points.push({ x: p.x, z: p.z });
    us.push(u);
    ys.push(p.y);
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  };

  if (total < 1e-6 || spline.curves.length === 0) {
    const p = spline.pointAt(0, new Vector3());
    push(0, p);
    push(1, p.clone());
    return { version: spline.version, points, us, ys, minX, maxX, minZ, maxZ };
  }

  // Dense candidate walk, keeping a sample whenever either the distance budget
  // or the heading budget is spent. Straight runs stay sparse, curves densify.
  // Heading is taken from the chord to the previous candidate, which costs one
  // curve evaluation per step instead of the three `tangentAt` would need.
  const dense = Math.min(4000, Math.max(32, Math.ceil(total / 0.4)));
  const p = new Vector3();

  const first = spline.pointAt(0, new Vector3());
  const previous = first.clone();
  const lastKept = first.clone();
  let lastAngle = Number.NaN;
  push(0, first);

  for (let i = 1; i < dense; i++) {
    const u = i / dense;
    spline.pointAt(u, p);

    const angle = Math.atan2(p.z - previous.z, p.x - previous.x);
    if (Number.isNaN(lastAngle)) lastAngle = angle;

    const moved = Math.hypot(p.x - lastKept.x, p.z - lastKept.z);
    const turned = Math.abs(wrap(angle - lastAngle));
    if (moved >= FLAT_MAX_SEG || turned >= FLAT_MAX_ANGLE) {
      push(u, p);
      lastKept.copy(p);
      lastAngle = angle;
    }
    previous.copy(p);
  }

  push(1, spline.pointAt(1, p));
  return { version: spline.version, points, us, ys, minX, maxX, minZ, maxZ };
}


function wrap(a: number): number {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r <= -Math.PI) r += Math.PI * 2;
  return r;
}

const flatDistSq = (p: Vector3, t: Vec2): number => (p.x - t.x) ** 2 + (p.z - t.z) ** 2;

const ZERO = new Vector3();
const _tmpA = new Vector3();
const _tmpB = new Vector3();
