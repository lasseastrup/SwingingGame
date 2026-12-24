/**
 * What the vehicles of Handover have in common: wheels, eyes (they are headlights), mouths (they are
 * grilles), bumpers, plates, lamps, and the two shapes nearly all of them are made of, a tub with
 * wheel arches and a cabin with real panes.
 */
import { ART, GLOW, MOVE, SIDE, rounded, stuff, type Rect, type Slice, type Stuff, type Toy } from '../../kit/toy';

/** What vehicles are made of. `paint` takes the colour of the one it is on. */
export const S = {
  paint: stuff(0xffffff, { paint: 1, gloss: 0.52 }),
  paintDoors: stuff(0xffffff, { paint: 1, gloss: 0.52, art: ART.atlas }),
  paintDark: stuff(0xb8b8b8, { paint: 1, gloss: 0.45 }),
  paintLid: stuff(0xe2e2e2, { paint: 1, gloss: 0.5 }),
  cream: stuff(0xf3ead2, { gloss: 0.5 }),
  white: stuff(0xf6f3ec, { gloss: 0.5 }),
  glass: stuff(0x2a5660, { gloss: 0.78, glow: GLOW.window }),
  glassArt: stuff(0x2a5660, { gloss: 0.78, glow: GLOW.window, art: ART.atlas }),
  rubber: stuff(0x2a292e, { gloss: 0.14 }),
  tread: stuff(0x1f1e22, { gloss: 0.08 }),
  hub: stuff(0xf0e9d8, { gloss: 0.6 }),
  hubDark: stuff(0x54525a, { gloss: 0.4 }),
  hubPaint: stuff(0xf4f4f4, { paint: 1, gloss: 0.6 }),
  chrome: stuff(0xd7dadc, { gloss: 1 }),
  chromeFlat: stuff(0xb9c4c8, { gloss: 0.8 }),
  trim: stuff(0x3b3a42, { gloss: 0.32 }),
  under: stuff(0x1c1b20, { gloss: 0.08 }),
  // (Light, because all of it is in the shade of what is above.)
  pan: stuff(0x918e98, { gloss: 0.12 }),
  frame: stuff(0x59565f, { gloss: 0.2 }),
  iron: stuff(0xb9b2a8, { gloss: 0.45 }),
  mouth: stuff(0x211c22, { gloss: 0.3 }),
  lens: stuff(0xfdf4dc, { gloss: 0.72, glow: GLOW.head }),
  pupil: stuff(0x2c2a31, { gloss: 0.72 }),
  tail: stuff(0xc4212e, { gloss: 0.66, glow: GLOW.tail }),
  reverse: stuff(0xf2ede0, { gloss: 0.6 }),
  blinkL: stuff(0xe8933a, { gloss: 0.6, glow: GLOW.left }),
  blinkR: stuff(0xe8933a, { gloss: 0.6, glow: GLOW.right }),
  beacon: stuff(0xe8933a, { gloss: 0.7, glow: GLOW.beacon }),
  plate: stuff(0xf5f1e4, { gloss: 0.4, art: ART.plate }),
  livery: stuff(0xffffff, { paint: 1, gloss: 0.5, art: ART.livery }),
  board: stuff(0x15161c, { gloss: 0.5, art: ART.plate, glow: GLOW.sign }),
  picture: stuff(0xffffff, { gloss: 0.4, art: ART.atlas }),
  picturePaint: stuff(0xffffff, { paint: 1, gloss: 0.5, art: ART.atlas }),
  pictureCream: stuff(0xf3ead2, { gloss: 0.5, art: ART.atlas }),
  sign: stuff(0xffffff, { gloss: 0.4, art: ART.atlas, glow: GLOW.sign }),
} as const;

/** The whole of an instance's own cell. */
export const CELL: Rect = [0.008, 0.015, 0.992, 0.985];

// ---------------------------------------------------------------------------------------------
// Wheels

/** A wheel standing at (x, r, z); its outside is away from the car's middle. */
export function wheel(t: Toy, x: number, z: number, r: number, w: number, front: boolean, cap: Stuff = S.hubPaint): void {
  const side = Math.sign(x);
  t.moving(front ? MOVE.steer : MOVE.wheel, x, r, z, () => {
    t.put(x, r, z, () => {
      const h = w / 2;
      if (t.detail === 2) {
        t.turn([[r, -h], [r, h], [0, h]], 7, (j) => (j === 0 ? S.tread : S.rubber), { axis: 'x' });
        return;
      }
      if (t.detail === 1) {
        t.turn([[r * 0.96, -h], [r, h * 0.5], [r * 0.7, h], [0, h * 1.1]], 9, (j) => (j < 2 ? S.rubber : S.hub), { axis: 'x' });
        return;
      }
      const profile: [number, number][] = [
        [r * 0.55, -h],
        [r * 0.95, -h * 0.9],
        [r, -h * 0.45],
        [r, h * 0.45],
        [r * 0.93, h * 0.94],
        [r * 0.68, h],
        [r * 0.62, h * 0.84],
        [r * 0.4, h * 1.02],
        [r * 0.24, h * 1.04],
        [r * 0.19, h * 1.22],
        [0, h * 1.26],
      ];
      // A pressed-steel wheel: dark slots round it, so it is seen to turn.
      t.turn(profile, 15, (j, i) => (j === 2 ? S.tread : j < 6 ? S.rubber : j === 6 ? (i % 3 === 0 ? S.hubDark : S.hub) : j === 7 ? S.hub : cap), { axis: 'x' });
    }, { scale: [side, 1, 1] });
  });
}

/** Two axles of two wheels. */
export function wheels(t: Toy, track: number, front: number, rear: number, r: number, w: number, cap?: Stuff): void {
  for (const s of [1, -1]) {
    wheel(t, s * track, front, r, w, true, cap);
    wheel(t, s * track, -rear, r, w, false, cap);
  }
}

// ---------------------------------------------------------------------------------------------
// Faces

export interface EyeLook {
  /** How far apart, how high, how far forward the front of the face is there; radius. */
  x: number;
  y: number;
  z: number;
  r: number;
  /** Turned outwards by this much (radians), and tilted. */
  out?: number;
  tilt?: number;
  rim?: Stuff;
  lid?: Stuff;
  /**
   * For eyes the size of a car: the pupil's share of the eye, and where it looks, turned out and down
   * (radians). They keep their pupils and their roundness from across the street too.
   */
  big?: { pupil: number; out: number; down: number };
}

/** A pair of headlights: a round lens in a rim, and a lid that hangs over it the way it does. */
export function eyes(t: Toy, e: EyeLook): void {
  t.both((s) => {
    t.put(e.x, e.y, e.z, () => {
      if (t.detail === 2) {
        t.turn([[e.r * 1.15, 0.02], [0, 0.08]], 6, S.lens, { axis: 'z' });
        return;
      }
      const big = e.big;
      const n = big ? t.seg(30, 18) : t.seg(15, 8);
      const deep = -e.r * 0.3;
      // The rim sits on the face; the ball of the lens looks out of it.
      t.turn([[e.r * 1.25, -0.05], [e.r * 1.25, 0.025], [e.r * 1.12, 0.05], [e.r * 0.94, 0.04]], n, e.rim ?? S.chrome, { axis: 'z' });
      const rows = t.detail === 0 ? 4 : big ? 3 : 2;
      const lens: [number, number][] = [];
      for (let i = 0; i <= rows; i++) {
        const a = (Math.PI / 2) * (1 - i / rows);
        lens.push([Math.sin(a) * e.r, Math.cos(a) * e.r + deep]);
      }
      t.turn(lens, n, S.lens, { axis: 'z' });
      if (big) {
        const q = big.pupil * e.r, up = Math.sqrt(1 - big.pupil * big.pupil) * e.r;
        t.put(0, 0, deep, () => t.turn([[q, up * 0.985], [q * 0.96, up * 1.02], [q * 0.6, e.r], [0, e.r * 1.035]], t.seg(20, 12), S.pupil, { axis: 'z' }), { yaw: big.out, pitch: big.down });
      } else if (t.detail === 0) {
        // The bulb, as dark as a pupil, looking a little inwards and down.
        t.put(-0.12 * e.r, -0.08 * e.r, deep, () => t.turn([[e.r * 0.4, e.r * 0.93], [e.r * 0.3, e.r * 0.99], [0, e.r * 1.03]], 11, S.pupil, { axis: 'z' }));
      }
      const R = e.r * 1.09;
      // The hinge goes across the eye, whichever way that looks.
      const phase = t.phase;
      t.phase = (s * (e.out ?? 0.12)) / Math.PI;
      t.moving(MOVE.lid, 0, 0, deep, () => {
        const nu = big ? 13 : t.detail === 0 ? 9 : 5, nv = big ? 9 : t.detail === 0 ? 5 : 2;
        t.grid(
          nu,
          nv + 1,
          (i, j, o) => {
            const b = ((i / (nu - 1)) * 2 - 1) * 1.45;
            const a = 1.52 + (Math.max(0, j - 1) / (nv - 1)) * 2.3;
            const q = j === 0 ? R * 0.92 : R;
            o[0] = Math.sin(b) * q;
            o[1] = Math.cos(b) * Math.sin(a) * q;
            o[2] = Math.cos(b) * Math.cos(a) * q + deep;
          },
          (_i, j) => (j === 0 ? S.paintDark : (e.lid ?? S.paintLid)),
        );
      });
      t.phase = phase;
    }, { yaw: e.out ?? 0.12, pitch: e.tilt ?? 0 });
  });
}

/** What a grille says. Nobody has ever remarked on it. */
export type Mouth = 'flat' | 'smile' | 'frown' | 'teeth' | 'oh' | 'smirk';

/** A grille: a dark slot of half-size (hx, hy) with a rim and bars, bent the way its owner feels. */
export function mouth(t: Toy, kind: Mouth, y: number, z: number, hx: number, hy: number, o: { bars?: number; rim?: Stuff; bar?: Stuff } = {}): void {
  const bend = kind === 'smile' ? 0.55 : kind === 'frown' ? -0.5 : kind === 'smirk' ? 0.3 : 0;
  const lift = (x: number): number => bend * hx * 0.5 * (x / hx) ** 2 + (kind === 'smirk' ? 0.13 * x : 0);
  const steps = t.detail === 0 ? 10 : 6;
  if (t.detail === 2) {
    t.box(0, y, z, hx, hy, 0.012, 0, S.mouth, { skip: '-z' });
    return;
  }
  // The slot as a flat sausage that follows the bend.
  const slot = (rx: number, ry: number, front: number, s: Stuff): void => {
    t.grid(
      steps + 1,
      5,
      (i, j, out) => {
        // Rounded ends, a few points round each: the height closes towards them.
        const q = Math.min(ry, rx);
        const k = i / steps;
        const turn = 0.3;
        const x = k < turn ? -rx + q * (1 - Math.cos((k / turn) * (Math.PI / 2))) : k > 1 - turn ? rx - q * (1 - Math.cos(((1 - k) / turn) * (Math.PI / 2))) : ((k - 0.5) / (0.5 - turn)) * (rx - q);
        const f = Math.min(1, (rx - Math.abs(x)) / q);
        const h = ry * Math.sqrt(Math.max(0, 1 - (1 - f) ** 2));
        const v = [-1, -0.72, 0, 0.72, 1][j];
        const edge = Math.abs(v) === 1 ? 0 : 1;
        out[0] = x;
        out[1] = y + lift(x) + v * h;
        out[2] = z + front * edge - 0.03 * (1 - edge);
      },
      s,
      { out: [0, 0, 1] },
    );
  };
  slot(hx + 0.035, hy + 0.035, 0.02, o.rim ?? S.chrome);
  slot(hx, hy, 0.032, S.mouth);
  if (t.detail > 0) return;
  const bars = o.bars ?? (kind === 'teeth' ? 7 : 0);
  for (let i = 0; i < bars; i++) {
    const x = ((i + 0.5) / bars) * 2 - 1;
    const f = Math.min(1, (hx - Math.abs(x * hx)) / Math.min(hy, hx));
    const h = hy * Math.sqrt(Math.max(0, 1 - (1 - f) ** 2)) * (kind === 'teeth' ? 0.86 : 0.78);
    if (h < 0.015) continue;
    t.box(x * hx * 0.96, y + lift(x * hx), z + 0.03, (hx / bars) * (kind === 'teeth' ? 0.8 : 0.3), h, 0.018, 0.012, o.bar ?? S.chrome, { skip: '-z' });
  }
}

/** A bumper all across: a fat bar with round ends. */
export function bumper(t: Toy, y: number, z: number, hx: number, hy: number, hz: number, s: Stuff, wrap = 0.1): void {
  if (t.detail === 2) {
    t.box(0, y, z, hx, hy, hz, 0, s, { skip: '-y' });
    return;
  }
  const sign = Math.sign(z);
  const n = t.detail === 0 ? 8 : 4;
  const path: [number, number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const k = (i / n) * 2 - 1;
    path.push([k * (hx - hy * 0.6), 0, (-sign * wrap * k ** 4) / (hz / hy)]);
  }
  t.put(0, y, z, () => t.tube(path, hy, t.detail === 0 ? 9 : 6, s), { scale: [1, 1, hz / hy] });
}

/** Rear lamps with the indicators beside them; `z` is the back of the body. */
export function tails(t: Toy, x: number, y: number, z: number, hx: number, hy: number, o: { round?: boolean; side?: boolean } = {}): void {
  for (const s of [1, -1]) {
    const blink = s > 0 ? S.blinkL : S.blinkR;
    if (t.detail === 2) {
      t.box(s * x, y, z, hx * 1.25, hy * 1.25, 0.03, 0, S.tail, { skip: '+z' });
      continue;
    }
    if (o.round) {
      t.put(s * x, y, z, () => {
        const n = t.seg(12, 7);
        t.turn([[hx * 1.18, 0.02], [hx * 1.18, -0.03], [hx, -0.04]], n, S.chrome, { axis: 'z' });
        t.turn([[hx, -0.035], [hx * 0.62, -0.062]], n, S.tail, { axis: 'z' });
        t.turn([[hx * 0.62, -0.062], [0, -0.07]], n, blink, { axis: 'z' });
      });
      continue;
    }
    t.box(s * x, y, z, hx, hy, 0.045, 0.03, S.tail, { skip: '+z' });
    const b = o.side ? { x: x - hx - 0.045, y, hx: 0.04, hy } : { x, y: y + hy + 0.045, hx, hy: 0.035 };
    t.box(s * b.x, b.y, z, b.hx, b.hy, 0.04, 0.025, blink, { skip: '+z' });
  }
}

/** Front indicators: small lamps under or beside the eyes. */
export function blinkers(t: Toy, x: number, y: number, z: number, r: number): void {
  if (t.detail === 2) return;
  for (const s of [1, -1]) t.box(s * x, y, z, r * 1.5, r * 0.75, 0.03, 0.03, s > 0 ? S.blinkL : S.blinkR, { skip: '-z' });
}

/** The number plate, at the front (dir 1) or the back (dir −1). */
export function plate(t: Toy, y: number, z: number, dir: 1 | -1, hx = 0.27): void {
  if (t.detail === 2) return;
  t.put(0, y, z, () => {
    if (t.detail === 0) t.box(0, 0, -0.022, hx + 0.02, hx * 0.25 + 0.02, 0.012, 0, S.trim, { n: 0, skip: '-z' });
    t.panel(hx, hx * 0.25, CELL, S.plate);
  }, { yaw: dir > 0 ? 0 : Math.PI });
}

/** A pair of mirrors: small ears. */
export function mirrors(t: Toy, x: number, y: number, z: number, s: Stuff = S.paint, size = 1): void {
  if (t.detail === 2) return;
  t.both(() => {
    if (t.detail === 0) t.box(x + 0.035, y - 0.02, z, 0.05, 0.02, 0.02, 0.012, S.trim, { n: 0 });
    t.box(x + 0.11 * size, y + 0.02, z, 0.06 * size, 0.068 * size, 0.05 * size, 0.04 * size, s, { n: 1 });
    if (t.detail === 0) t.put(x + 0.11 * size, y + 0.02, z - 0.051 * size, () => t.panel(0.042 * size, 0.048 * size, [0, 0, 0, 0], S.chromeFlat), { yaw: Math.PI });
  });
}

// ---------------------------------------------------------------------------------------------
// The tub and the cabin

export interface TubShape {
  /** From back to front: [z, height of the top, half the width]. The ends are the ends of the body. */
  top: readonly (readonly [number, number, number])[];
  floor: number;
  /** Rounding of the shoulders, of the lower edge, and of the ends. */
  shoulder: number;
  sill: number;
  nose: number;
  /** Wheel arches: [z of the axle, its height, radius]. */
  arches: readonly (readonly [number, number, number])[];
  /** Half-width at the bottom, as a share of that at the top. */
  tuck?: number;
  sides?: Stuff;
  body?: Stuff;
  /** The lips over the wheels (false: none). */
  lips?: boolean;
  lip?: Stuff;
  /** Where the side's picture lies: its place in the atlas, and the stretch of the side it covers. */
  art?: { rect: Rect; z0: number; z1: number; y0: number; y1: number };
}

/** A body with real wheel arches, drawn through cross-sections from back to front. */
export function tub(t: Toy, o: TubShape): void {
  const first = o.top[0], last = o.top[o.top.length - 1];
  if (t.detail === 2) {
    // A block, as high as its middle and as wide.
    const mid = o.top[o.top.length >> 1];
    t.loft('z', [
      { at: first[0], a: first[2] - 0.06, b0: o.floor + 0.05, b1: first[1] - 0.04, r: 0.1 },
      { at: mid[0], a: mid[2], b0: o.floor, b1: mid[1], r: 0.1 },
      { at: last[0], a: last[2] - 0.06, b0: o.floor + 0.05, b1: last[1] - 0.04, r: 0.1 },
    ], { round: 1 }, o.body ?? S.paint, { caps: [o.body ?? S.paint, o.body ?? S.paint] });
    return;
  }
  const at = (z: number, k: 1 | 2): number => {
    let i = 0;
    while (i < o.top.length - 2 && o.top[i + 1][0] < z) i++;
    const a = o.top[i], b = o.top[i + 1];
    const f = Math.max(0, Math.min(1, (z - a[0]) / (b[0] - a[0])));
    // Eased between the points: a line drawn with a curve ruler.
    const e = f * f * (3 - 2 * f) * 0.6 + f * 0.4;
    return a[k] + (b[k] - a[k]) * e;
  };
  const floorAt = (z: number): number => {
    for (const [c, y, r] of o.arches) {
      if (Math.abs(z - c) > r + 1e-6) continue;
      // Never up into the rounding of the shoulder: the lip hides the difference.
      return Math.max(o.floor, Math.min(y + Math.sqrt(Math.max(0, r * r - (z - c) ** 2)), at(z, 1) - o.shoulder - o.sill - 0.035));
    }
    return o.floor;
  };
  const zs: number[] = [];
  const n = t.detail === 0 ? 6 : 4;
  for (const [c, , r] of o.arches) {
    zs.push(c - r - 0.002, c + r + 0.002);
    for (let i = 0; i <= n; i++) zs.push(c - r * Math.cos((Math.PI * i) / n));
  }
  for (const [z] of o.top.slice(1, -1)) if (o.arches.every(([c, , r]) => Math.abs(z - c) > r + 0.03)) zs.push(z);
  zs.push(first[0] + o.nose, last[0] - o.nose);
  if (t.detail === 0) for (let i = 0; i + 1 < o.top.length; i++) {
    const m = (o.top[i][0] + o.top[i + 1][0]) / 2;
    if (o.arches.every(([c, , r]) => Math.abs(m - c) > r + 0.05)) zs.push(m);
  }
  zs.sort((a, b) => a - b);
  const slice = (z: number, clampTo = z): Slice => {
    const w = at(clampTo, 2);
    return { at: z, a: w - 0.02, a0: (w - 0.02) * (o.tuck ?? 0.985), b0: floorAt(z), b1: at(clampTo, 1) - 0.025, r: o.shoulder, r0: o.sill, bowA: 0.022, bowB: 0.028 };
  };
  const inner = zs.filter((z, i) => z > first[0] + o.nose - 1e-6 && z < last[0] - o.nose + 1e-6 && (i === 0 || z - zs[i - 1] > 1e-4)).map((z) => slice(z));
  const all = rounded([{ ...slice(first[0], first[0] + o.nose * 0.5), at: first[0] }, ...inner.slice(1, -1), { ...slice(last[0], last[0] - o.nose * 0.5), at: last[0] }], o.nose, t.detail === 0 ? 3 : 2);
  const body = o.body ?? S.paint;
  const sides = o.sides ?? body;
  const lined = o.art;
  const belly = t.detail === 0 ? [0.25, 0.5, 0.75] : [0.5];
  const inArch = (z: number): boolean => o.arches.some(([c, , r]) => Math.abs(z - c) < r);
  t.loft('z', all, { round: t.detail === 0 ? 3 : 2, b1: belly, left: belly.slice(0, 2), right: belly.slice(0, 2) }, (side, _pane, j) => (side === SIDE.b0 ? (inArch((all[j].at + all[j + 1].at) / 2) ? S.under : S.pan) : side === SIDE.left || side === SIDE.right ? sides : body), {
    caps: [body, body],
    uv: lined
      ? (_s, _a, b, z, out) => {
          out[3] = lined.rect[0] + (lined.rect[2] - lined.rect[0]) * Math.max(0, Math.min(1, (z - lined.z0) / (lined.z1 - lined.z0)));
          out[4] = lined.rect[3] + (lined.rect[1] - lined.rect[3]) * Math.max(0, Math.min(1, (b - lined.y0) / (lined.y1 - lined.y0)));
        }
      : undefined,
  });
  if (o.lips !== false && t.detail === 0) {
    // A lip over every wheel, thickest at the top.
    const k = 8;
    for (const [c, y, r] of o.arches) {
      const w = at(c, 2);
      t.both(() => {
        const path: [number, number, number][] = [];
        const thick: number[] = [];
        for (let i = 0; i <= k; i++) {
          const a = Math.PI * (-0.03 + (1.06 * i) / k);
          path.push([0, y + Math.sin(a) * (r + 0.005), c - Math.cos(a) * (r + 0.005)]);
          thick.push(0.034 + 0.02 * Math.sin(a));
        }
        t.put(w - 0.012, 0, 0, () => t.tube(path, thick, 6, o.lip ?? body), { scale: [1.25, 1, 1] });
      });
    }
  }
  // What the wheels stand in front of: nobody sees through a car.
  const lo = Math.min(...o.top.map((p) => p[1])) - 0.08;
  const hw = Math.min(...o.top.map((p) => p[2])) * 0.66;
  t.box(0, (o.floor + lo) / 2 + 0.01, (first[0] + last[0]) / 2, hw, (lo - o.floor) / 2, (last[0] - first[0]) / 2 - 0.2, 0, S.under, { n: 0 });
  underneath(t, o.floor, hw, first[0], last[0], o.arches.map((a) => a[0]));
}

/**
 * What a vehicle has underneath: nobody had ever looked, until somebody drove through the lot of them and they were in
 * the picture belly up (DESIGN §3.11). Two rails, axles, an engine's sump with the shaft to the back, and an exhaust.
 */
export function underneath(t: Toy, floor: number, wide: number, back: number, front: number, axles: readonly number[]): void {
  if (t.detail === 2) return;
  const n = t.detail === 0 ? 7 : 4;
  const nose = Math.max(...axles), tail = axles.length > 1 ? Math.min(...axles) : back + 0.2;
  // As thick as the vehicle is wide. (The pan bulges a little: well clear of it, or they flicker.)
  const k = wide / 0.54;
  const y = floor - 0.035;
  t.both(() => t.box(wide * 0.72, y, (front + back) / 2, 0.05 * k, 0.03, (front - back) / 2 - 0.3, 0, S.frame, { n: 0, skip: '+y' }));
  for (const z of axles) t.tube([[-wide - 0.12, y, z], [wide + 0.12, y, z]], 0.045 * k, n, S.iron, { round: false });
  t.box(0, y - 0.01, nose - 0.32 * k, 0.17 * k, 0.055, 0.3 * k, t.detail === 0 ? 0.045 : 0, S.iron, { n: t.detail === 0 ? 1 : 0 });
  t.tube([[0, y, nose - 0.55 * k], [0, y, tail]], 0.034 * k, n, S.iron, { round: false });
  if (axles.length > 1) t.ball(0, y, tail, 0.13 * k, 0.085 * k, 0.13 * k, S.iron, { segments: n + 1, rings: 3 });
  // The exhaust goes round the back axle, and its silencer is where one always hears it.
  const x = -wide * 0.36;
  const can = tail + Math.min(0.95, (nose - tail) * 0.45);
  t.tube([[x * 0.3, y, nose - 0.5 * k], [x, y, nose - 0.8 * k], [x, y, can]], 0.03 * k, n, S.frame, { round: false });
  t.tube([[x, y - 0.01, can], [x, y - 0.01, can - 0.42 * k]], 0.085 * k, n + 1, S.chromeFlat);
  t.tube([[x, y, can - 0.4 * k], [x * 1.25, y - 0.02, tail], [x * 1.25, y, back + 0.1]], 0.03 * k, n, S.frame, { round: false });
}

export interface CabinShape {
  /** Belt (where it leaves the body), glass from and to, and the roof's height. */
  belt: number;
  glass0: number;
  glass1: number;
  roof: number;
  /** Half-width and the z of the back and the front, at the belt and at the top of the glass. */
  low: readonly [number, number, number];
  high: readonly [number, number, number];
  /** Rounding seen from above. */
  corner: number;
  /** Pillars between the side windows: [from, to] along the side, back to front, 0…1. */
  posts?: readonly (readonly [number, number])[];
  body?: Stuff;
  top?: Stuff;
  glass?: Stuff;
  /** How far the roof hangs over. */
  eaves?: number;
  dome?: number;
  /** What is seen through the windscreen, the rear window and the left side windows (read back to front). */
  inside?: { front: Rect; back: Rect; side: Rect };
  /** Closed behind: no rear window, or no side windows behind this post (counted from the back). */
  blindBack?: boolean;
  blindFrom?: number;
  /** What the closed sides wear: the instance's livery, or a piece of the atlas (read as text on both sides). */
  livery?: true | Rect;
  /** Only on the left: something else is on the kerb's side. */
  liveryLeft?: boolean;
}

/** A cabin: four panes between round corner pillars, and a roof that overhangs them a little. */
export function cabin(t: Toy, o: CabinShape): void {
  const body = o.body ?? S.paint;
  const top = o.top ?? body;
  const glass = o.glass ?? (o.inside && t.detail < 2 ? S.glassArt : S.glass);
  const mix = (y: number): Slice => {
    const f = (y - o.belt) / (o.glass1 - o.belt);
    const a = o.low[0] + (o.high[0] - o.low[0]) * f;
    const b0 = o.low[1] + (o.high[1] - o.low[1]) * f;
    const b1 = o.low[2] + (o.high[2] - o.low[2]) * f;
    return { at: y, a, b0, b1, r: o.corner };
  };
  const e = o.eaves ?? 0.025;
  const g1 = mix(o.glass1);
  const grow = (s: Slice, d: number, y: number): Slice => ({ at: y, a: s.a + d, b0: s.b0 - d, b1: s.b1 + d, r: Math.max(0.03, s.r + d), bowB: s.bowB });
  const rise = o.roof - o.glass1;
  const pane0 = mix(o.glass0);
  const middle = mix((o.glass0 + o.glass1) / 2);
  // The glass bellies out a little, so that it catches the sky somewhere whichever way it faces.
  for (const s of [pane0, g1]) s.bowB = 0.05;
  pane0.bowA = g1.bowA = 0.006;
  middle.bowB = 0.065;
  middle.bowA = 0.02;
  middle.a += 0.008;
  const slices: Slice[] = [
    { ...mix(o.belt), bowB: 0.05 },
    pane0,
    ...(t.detail === 0 ? [middle] : []),
    g1,
    grow(g1, e, o.glass1 + rise * 0.16),
    grow(g1, e, o.glass1 + rise * 0.5),
    grow(g1, e * 0.4 - 0.02, o.glass1 + rise * 0.82),
    grow(g1, -0.1, o.glass1 + rise * 0.97),
    ...(t.detail === 0 ? [grow(g1, -0.28, o.roof + (o.dome ?? 0))] : []),
  ];
  const lastPane = t.detail === 0 ? 2 : 1;
  if (t.detail === 2) {
    t.loft('y', [slices[0], pane0, g1, { ...grow(g1, e * 0.5, o.roof) }], { round: 1 }, (_s, _p, j) => (j === 1 ? glass : j === 0 ? body : top), { caps: [null, top] });
    return;
  }
  // The side windows are cut by their posts, and every pane once more in its middle when it is near
  // enough to see it curve; seen from the ring, the right side runs back.
  const posts = o.posts ?? [];
  const left = posts.flat();
  const right = [...left].reverse().map((f) => 1 - f);
  const across = t.detail === 0 ? [0.25, 0.5, 0.75] : [];
  const blind = o.blindFrom;
  const worn = o.livery === undefined ? body : o.livery === true ? S.livery : S.picturePaint;
  const pane = (side: number, p: number): Stuff => {
    if (side === SIDE.corner) return body;
    if (side === SIDE.b0) return o.blindBack ? body : glass;
    if (side === SIDE.b1) return glass;
    // Panes alternate: window, post, window, …
    if (p % 2 === 1) return body;
    const back = side === SIDE.left ? p / 2 : posts.length - p / 2;
    return blind !== undefined && back < blind ? (o.liveryLeft && side === SIDE.right ? body : worn) : glass;
  };
  t.loft('y', slices, { round: t.detail === 0 ? 3 : 2, left, right, b0: across, b1: across }, (side, p, j) => (j === 0 ? body : j <= lastPane ? pane(side, p) : top), {
    caps: [null, top],
    uv: o.inside || o.livery
      ? (side, a, b, y, out) => {
          // Which pane a corner's end belongs to does not matter: only panes show the picture.
          const s = mix(y);
          const end = Math.abs(a) < s.a - o.corner * 0.6;
          const v = 1 - (y - o.glass0) / (o.glass1 - o.glass0);
          if (blind !== undefined && !end) {
            const z0 = s.b0 + o.corner, z1 = z0 + (s.b1 - s.b0 - 2 * o.corner) * (posts[blind - 1]?.[0] ?? 1);
            if (b < z1 + 1e-4) {
              // Text reads from left to right: on the left side that is from front to back.
              const f = Math.max(0, Math.min(1, (b - z0) / (z1 - z0)));
              const c = o.livery === true || o.livery === undefined ? CELL : o.livery;
              out[3] = c[0] + (c[2] - c[0]) * (a > 0 ? 1 - f : f);
              out[4] = c[1] + (c[3] - c[1]) * Math.max(0, Math.min(1, v));
              return;
            }
          }
          if (!o.inside) return;
          const wide = o.low[0] - o.corner * 0.5;
          const r = !end || side === SIDE.left || side === SIDE.right ? o.inside.side : b > (s.b0 + s.b1) / 2 ? o.inside.front : o.inside.back;
          // Seen from outside: the left side from back to front, the front with the car's left on the right.
          const u = r === o.inside.side ? (b - o.low[1]) / (o.low[2] - o.low[1]) : r === o.inside.front ? (a + wide) / (2 * wide) : (wide - a) / (2 * wide);
          out[3] = r[0] + (r[2] - r[0]) * Math.max(0, Math.min(1, u));
          out[4] = r[1] + (r[3] - r[1]) * Math.max(0, Math.min(1, v));
        }
      : undefined,
  });
}
