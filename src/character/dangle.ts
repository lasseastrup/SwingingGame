/** Things on the car that are not quite fixed to it: an aerial, a hat, a tower of pizza boxes. */

/**
 * A stalk standing on the body, leaning away from where the body is pushed: an angle about the car's
 * left axis and one about its forward axis, on a loose spring.
 */
export class Dangle {
  /** Lean about the car's left (+ forwards) and about its forward axis (+ to its right). */
  x = 0;
  z = 0;
  private vx = 0;
  private vz = 0;

  constructor(
    /** How fast it swings (Hz), how soon it stops (damping ratio), how far a push of 1 m/s² leans it (rad), and no further than. */
    public hz: number,
    public zeta: number,
    public gain: number,
    public limit: number,
  ) {}

  reset(): void {
    this.x = this.z = this.vx = this.vz = 0;
  }

  kick(vx: number, vz: number): void {
    this.vx += vx;
    this.vz += vz;
  }

  /** `ax`, `az`: the body's acceleration along its left and forward axes (m/s²). */
  step(ax: number, az: number, dt: number): void {
    if (!(dt > 0)) return;
    const w = this.hz * 2 * Math.PI;
    const g = this.gain;
    const L = this.limit;
    const tx = clamp(-g * az, -L, L);
    const tz = clamp(g * ax, -L, L);
    // (Small steps of a stable integrator: a long frame must not fling the hat off.)
    const n = Math.min(6, Math.max(1, Math.ceil(dt * w * 1.6)));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.vx += (w * w * (tx - this.x) - 2 * this.zeta * w * this.vx) * h;
      this.x += this.vx * h;
      this.vz += (w * w * (tz - this.z) - 2 * this.zeta * w * this.vz) * h;
      this.z += this.vz * h;
    }
    if (!Number.isFinite(this.x + this.z + this.vx + this.vz)) this.reset();
    const m = L * 1.6;
    if (Math.abs(this.x) > m) {
      this.x = Math.sign(this.x) * m;
      this.vx *= -0.3;
    }
    if (Math.abs(this.z) > m) {
      this.z = Math.sign(this.z) * m;
      this.vz *= -0.3;
    }
  }
}

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : Number.isFinite(x) ? x : 0;
}
