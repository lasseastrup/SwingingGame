/**
 * Damped springs for secondary motion (DESIGN §10: "joints follow their targets through critically
 * damped springs (8–15 Hz)").
 *
 * Every spring is advanced with the closed-form solution of x'' = −ω²x − 2ζωx' over the frame,
 * treating the target as fixed for that frame. The update is exact for any dt, so a long frame on a
 * phone cannot make a spring explode, and the motion does not depend on the frame rate. The solution
 * is linear in (x, v), so one set of coefficients serves scalars, vectors and rotation vectors alike.
 */
import { Quaternion, Vector3 } from 'three';

/** Angular frequency (rad/s) of a spring that oscillates at `f` Hz when undamped. */
export function hz(f: number): number {
  return 2 * Math.PI * f;
}

/** x(t) = a·x0 + b·v0 and v(t) = c·x0 + d·v0, for a displacement x from the target. */
export interface SpringCoefficients {
  a: number;
  b: number;
  c: number;
  d: number;
}

/** The coefficients that advance a spring of angular frequency `omega` and damping ratio `zeta` by `dt`. */
export function springCoefficients(omega: number, zeta: number, dt: number, out: SpringCoefficients): SpringCoefficients {
  if (!(dt > 0) || !(omega > 0)) {
    out.a = 1;
    out.b = dt > 0 ? dt : 0;
    out.c = 0;
    out.d = 1;
    return out;
  }
  if (Math.abs(zeta - 1) < 1e-4) {
    const e = Math.exp(-omega * dt);
    out.a = (1 + omega * dt) * e;
    out.b = dt * e;
    out.c = -omega * omega * dt * e;
    out.d = (1 - omega * dt) * e;
  } else if (zeta < 1) {
    const alpha = zeta * omega;
    const wd = omega * Math.sqrt(1 - zeta * zeta);
    const e = Math.exp(-alpha * dt);
    const c = Math.cos(wd * dt);
    const s = Math.sin(wd * dt);
    out.a = e * (c + (alpha * s) / wd);
    out.b = (e * s) / wd;
    out.c = (-e * omega * omega * s) / wd;
    out.d = e * (c - (alpha * s) / wd);
  } else {
    const root = Math.sqrt(zeta * zeta - 1);
    const r1 = -omega * (zeta - root);
    const r2 = -omega * (zeta + root);
    const e1 = Math.exp(r1 * dt);
    const e2 = Math.exp(r2 * dt);
    const k = 1 / (r2 - r1);
    out.a = (r2 * e1 - r1 * e2) * k;
    out.b = (e2 - e1) * k;
    out.c = r1 * r2 * (e1 - e2) * k;
    out.d = (r2 * e2 - r1 * e1) * k;
  }
  return out;
}

const co: SpringCoefficients = { a: 1, b: 0, c: 0, d: 1 };

/** A scalar spring. */
export class Spring {
  v = 0;
  constructor(
    public x = 0,
    public omega = hz(10),
    public zeta = 1,
  ) {}

  step(target: number, dt: number): number {
    springCoefficients(this.omega, this.zeta, dt, co);
    const x0 = this.x - target;
    this.x = target + co.a * x0 + co.b * this.v;
    this.v = co.c * x0 + co.d * this.v;
    return this.x;
  }

  /** Jump to a value at rest (teleports, resets). */
  snap(x: number): void {
    this.x = x;
    this.v = 0;
  }
}

/** A vector spring: the same spring on each component. */
export class VecSpring {
  readonly x = new Vector3();
  readonly v = new Vector3();
  constructor(
    public omega = hz(10),
    public zeta = 1,
  ) {}

  step(target: Vector3, dt: number): Vector3 {
    springCoefficients(this.omega, this.zeta, dt, co);
    const x0x = this.x.x - target.x;
    const x0y = this.x.y - target.y;
    const x0z = this.x.z - target.z;
    const v = this.v;
    this.x.set(target.x + co.a * x0x + co.b * v.x, target.y + co.a * x0y + co.b * v.y, target.z + co.a * x0z + co.b * v.z);
    v.set(co.c * x0x + co.d * v.x, co.c * x0y + co.d * v.y, co.c * x0z + co.d * v.z);
    return this.x;
  }

  snap(x: Vector3): void {
    this.x.copy(x);
    this.v.set(0, 0, 0);
  }
}

const dq = new Quaternion();
const disp = new Vector3();

/**
 * A rotation spring. The state is a rotation and an angular velocity (a rotation vector per second,
 * in the frame the rotations are expressed in); the displacement from the target is the rotation
 * vector of q·target⁻¹, always the short way round.
 */
export class QuatSpring {
  readonly q = new Quaternion();
  readonly w = new Vector3();
  constructor(
    public omega = hz(10),
    public zeta = 1,
  ) {}

  step(target: Quaternion, dt: number): Quaternion {
    springCoefficients(this.omega, this.zeta, dt, co);
    dq.copy(target).invert().premultiply(this.q);
    quatToRotationVector(dq, disp);
    const w = this.w;
    const nx = co.a * disp.x + co.b * w.x;
    const ny = co.a * disp.y + co.b * w.y;
    const nz = co.a * disp.z + co.b * w.z;
    w.set(co.c * disp.x + co.d * w.x, co.c * disp.y + co.d * w.y, co.c * disp.z + co.d * w.z);
    disp.set(nx, ny, nz);
    rotationVectorToQuat(disp, dq);
    this.q.multiplyQuaternions(dq, target).normalize();
    return this.q;
  }

  snap(q: Quaternion): void {
    this.q.copy(q);
    this.w.set(0, 0, 0);
  }
}

/** The rotation vector (axis × angle, angle in [0, π]) of a unit quaternion. */
export function quatToRotationVector(q: Quaternion, out: Vector3): Vector3 {
  let { x, y, z, w } = q;
  if (w < 0) {
    x = -x;
    y = -y;
    z = -z;
    w = -w;
  }
  const s = Math.sqrt(x * x + y * y + z * z);
  if (s < 1e-9) return out.set(2 * x, 2 * y, 2 * z);
  const angle = 2 * Math.atan2(s, w);
  const k = angle / s;
  return out.set(x * k, y * k, z * k);
}

/** The unit quaternion of a rotation vector. */
export function rotationVectorToQuat(v: Vector3, out: Quaternion): Quaternion {
  const angle = Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);
  if (angle < 1e-9) return out.set(v.x / 2, v.y / 2, v.z / 2, 1).normalize();
  const s = Math.sin(angle / 2) / angle;
  return out.set(v.x * s, v.y * s, v.z * s, Math.cos(angle / 2));
}
