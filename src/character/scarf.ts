/**
 * The scarf (DESIGN §10): a verlet chain of SCARF_LINKS links hanging from the knot at the back of
 * the neck, dragged by still air, so at speed it streams straight back from the hero and flutters:
 * the clearest speed cue on screen.
 *
 * Constraints are follow-the-leader (each link is set back to its length from the one before it),
 * which keeps the length exact and cannot explode however fast the hero moves. The only collisions
 * are a capsule round the torso and a sphere round the head, so the scarf does not hang through the
 * hero's back when standing; nothing in the world is tested.
 */
import { Matrix4, Quaternion, Vector3 } from 'three';
import { SCARF_LINKS, SCARF_LINK_LENGTH } from './rig';

const GRAVITY = 14; // a little less than the world's: cloth floats
const DRAG = 7; // per second, toward still air
const STEP = 1 / 120;

const tmp = new Vector3();
const tmp2 = new Vector3();
const seg = new Vector3();
const xAxis = new Vector3();
const yAxis = new Vector3();
const zAxis = new Vector3();
const mat = new Matrix4();

export interface ScarfColliders {
  /** Torso capsule from the pelvis to the chest top, and its radius. */
  a: Vector3;
  b: Vector3;
  radius: number;
  head: Vector3;
  headRadius: number;
}

export class Scarf {
  /** Chain points: 0 is the knot, SCARF_LINKS the tip. */
  readonly points: Vector3[] = [];
  /** Orientation of each point's cross-section: +X across the scarf, +Y back toward the knot. */
  readonly quats: Quaternion[] = [];
  private readonly prev: Vector3[] = [];
  private readonly knotStart = new Vector3();
  private time = 0;
  private ready = false;

  constructor() {
    for (let i = 0; i <= SCARF_LINKS; i++) {
      this.points.push(new Vector3());
      this.prev.push(new Vector3());
      this.quats.push(new Quaternion());
    }
  }

  /** Hang the scarf straight down the back from `knot` (after a teleport or on the first frame). */
  reset(knot: Vector3, down: Vector3, back: Vector3): void {
    for (let i = 0; i <= SCARF_LINKS; i++) {
      this.points[i].copy(knot).addScaledVector(down, i * SCARF_LINK_LENGTH * 0.9).addScaledVector(back, 0.05 * Math.min(i, 2));
      this.prev[i].copy(this.points[i]);
    }
    this.ready = true;
  }

  /**
   * Advance by `dt`. `knot` is the attachment point, `across` the hero's left (the scarf's width
   * direction at the knot), `up` the planet's up, `speed` the hero's speed (for the flutter).
   */
  update(knot: Vector3, across: Vector3, up: Vector3, speed: number, dt: number, col: ScarfColliders): void {
    if (!this.ready) this.reset(knot, tmp.copy(up).negate(), tmp2.set(0, 0, 0));
    const n = Math.min(8, Math.max(1, Math.ceil(dt / STEP - 1e-6)));
    const h = dt / n;
    const p = this.points;
    const q = this.prev;
    // Where the knot was at the start of the frame: it moves in a straight line over the substeps.
    const k0 = this.knotStart.copy(p[0]);
    const flutter = Math.min(1, speed / 25);
    for (let s = 1; s <= n; s++) {
      this.time += h;
      p[0].lerpVectors(k0, knot, s / n);
      q[0].copy(p[0]);
      const damp = Math.max(0, 1 - DRAG * h);
      for (let i = 1; i <= SCARF_LINKS; i++) {
        const x = p[i];
        const v = tmp.subVectors(x, q[i]).multiplyScalar(damp);
        q[i].copy(x);
        x.add(v).addScaledVector(up, -GRAVITY * h * h);
        if (flutter > 0) {
          // A travelling wave across the scarf: it ripples harder the faster the hero goes.
          seg.subVectors(p[i - 1], x);
          const wave = Math.sin(this.time * 26 - i * 0.9) * 55 * flutter * flutter * (i / SCARF_LINKS);
          zAxis.crossVectors(seg, across);
          if (zAxis.lengthSq() > 1e-10) x.addScaledVector(zAxis.normalize(), wave * h * h);
        }
      }
      // Follow the leader: exact link lengths, then push out of the body.
      for (let i = 1; i <= SCARF_LINKS; i++) {
        const x = p[i];
        seg.subVectors(x, p[i - 1]);
        const len = seg.length();
        if (len > 1e-9) x.copy(p[i - 1]).addScaledVector(seg, SCARF_LINK_LENGTH / len);
        else x.copy(p[i - 1]).addScaledVector(up, -SCARF_LINK_LENGTH);
        if (i >= 2) {
          pushOutOfCapsule(x, col.a, col.b, col.radius);
          pushOutOfSphere(x, col.head, col.headRadius);
        }
      }
    }
    this.orient(across);
  }

  /** Cross-section frames by parallel transport from the knot, so the ribbon never twists by itself. */
  private orient(across: Vector3): void {
    const p = this.points;
    xAxis.copy(across);
    for (let i = 0; i <= SCARF_LINKS; i++) {
      // +Y points back toward the knot (for the knot itself, away from the first link).
      if (i === 0) yAxis.subVectors(p[0], p[1]);
      else yAxis.subVectors(p[i - 1], p[i]);
      if (yAxis.lengthSq() < 1e-12) yAxis.set(0, 1, 0);
      yAxis.normalize();
      xAxis.addScaledVector(yAxis, -xAxis.dot(yAxis));
      if (xAxis.lengthSq() < 1e-10) {
        xAxis.set(1, 0, 0).addScaledVector(yAxis, -yAxis.x);
        if (xAxis.lengthSq() < 1e-10) xAxis.set(0, 0, 1).addScaledVector(yAxis, -yAxis.z);
      }
      xAxis.normalize();
      zAxis.crossVectors(xAxis, yAxis);
      mat.makeBasis(xAxis, yAxis, zAxis);
      this.quats[i].setFromRotationMatrix(mat);
    }
  }
}

function pushOutOfSphere(x: Vector3, c: Vector3, r: number): void {
  tmp.subVectors(x, c);
  const d2 = tmp.lengthSq();
  if (d2 < r * r && d2 > 1e-12) x.copy(c).addScaledVector(tmp, r / Math.sqrt(d2));
}

function pushOutOfCapsule(x: Vector3, a: Vector3, b: Vector3, r: number): void {
  seg.subVectors(b, a);
  const l2 = seg.lengthSq();
  const t = l2 > 1e-12 ? Math.min(1, Math.max(0, tmp.subVectors(x, a).dot(seg) / l2)) : 0;
  tmp2.copy(a).addScaledVector(seg, t);
  pushOutOfSphere(x, tmp2, r);
}
