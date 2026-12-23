/**
 * What reaches the ground from above, per vertex: lamplight and shop windows by night, and how much of
 * the sky the walls beside it leave (`ground.ts` shades with both). A lamp's pool and a wall's shade are
 * metres across, so the paving's own vertices are fine enough to hold them.
 */
export interface LampSpot {
  x: number;
  z: number;
  /** Its light, against a street lamp's (1). */
  glow?: number;
}

/** A stretch of wall, in chart metres; `glow` is how brightly its ground floor lights the street (0…1). */
export interface WallSpan {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  glow: number;
}

const CELL = 16;
/** Beyond this a lamp or a shopfront adds nothing, and a wall takes nothing. */
const LAMP_REACH = 15;
const WALL_REACH = 7;

export class GroundLight {
  private readonly lamps = new Map<number, LampSpot[]>();
  private readonly walls = new Map<number, WallSpan[]>();
  private readonly outlines = new Map<number, WallSpan[][]>();

  /** `buildings`: each one's walls at street level, as a closed outline. */
  constructor(buildings: readonly WallSpan[][]) {
    for (const spans of buildings) {
      for (const w of spans) this.put(this.walls, w, Math.min(w.ax, w.bx), Math.min(w.az, w.bz), Math.max(w.ax, w.bx), Math.max(w.az, w.bz), WALL_REACH);
      const xs = spans.map((w) => w.ax), zs = spans.map((w) => w.az);
      this.put(this.outlines, spans, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), 0);
    }
  }

  addLamps(lamps: readonly LampSpot[]): void {
    for (const l of lamps) this.put(this.lamps, l, l.x, l.z, l.x, l.z, LAMP_REACH);
  }

  /** How far the nearest wall is from (x, z), at most `WALL_REACH`; 0 inside a building. */
  room(x: number, z: number): number {
    const key = Math.floor(x / CELL) * 4096 + Math.floor(z / CELL);
    for (const spans of this.outlines.get(key) ?? NONE) {
      let inside = false;
      for (const w of spans) if (w.az > z !== w.bz > z && x < ((w.bx - w.ax) * (z - w.az)) / (w.bz - w.az) + w.ax) inside = !inside;
      if (inside) return 0;
    }
    let best = WALL_REACH;
    for (const w of this.walls.get(key) ?? NONE) best = Math.min(best, distance(w, x, z));
    return best;
  }

  private put<T>(map: Map<number, T[]>, item: T, x0: number, z0: number, x1: number, z1: number, reach: number): void {
    for (let i = Math.floor((x0 - reach) / CELL); i <= Math.floor((x1 + reach) / CELL); i++) {
      for (let j = Math.floor((z0 - reach) / CELL); j <= Math.floor((z1 + reach) / CELL); j++) {
        const key = i * 4096 + j;
        const list = map.get(key);
        if (list) list.push(item);
        else map.set(key, [item]);
      }
    }
  }

  /**
   * Light and sky at chart (x, z), into `out`: `light` 0…1 is the root of the lamplight (the shader
   * squares it: the eye sees steps in the dark that eight bits of light would make), `sky` 0…1.
   */
  at(x: number, z: number, out: { light: number; sky: number }): void {
    const key = Math.floor(x / CELL) * 4096 + Math.floor(z / CELL);
    let light = 0;
    for (const l of this.lamps.get(key) ?? NONE) {
      const d2 = (l.x - x) * (l.x - x) + (l.z - z) * (l.z - z);
      if (d2 > LAMP_REACH * LAMP_REACH) continue;
      // Steeper than a bare bulb's: the heads have shades, and a pool of light needs an edge.
      const f = 1 / (1 + d2 / 34);
      light += (l.glow ?? 1) * f * f * (1 - d2 / (LAMP_REACH * LAMP_REACH));
    }
    let shut = 0;
    let glow = 0;
    for (const w of this.walls.get(key) ?? NONE) {
      const d = distance(w, x, z);
      if (d > WALL_REACH) continue;
      const near = Math.exp(-(d * d) / 6.5);
      shut = 1 - (1 - shut) * (1 - near * 0.36);
      glow = Math.max(glow, w.glow * Math.exp(-(d * d) / 11));
    }
    out.light = Math.min(1, Math.sqrt(Math.min(1, light * 0.85 + glow * 0.8)));
    out.sky = 1 - shut;
  }
}

const NONE: never[] = [];

function distance(w: WallSpan, x: number, z: number): number {
  const dx = w.bx - w.ax, dz = w.bz - w.az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - w.ax) * dx + (z - w.az) * dz) / l2)) : 0;
  return Math.hypot(w.ax + dx * t - x, w.az + dz * t - z);
}
