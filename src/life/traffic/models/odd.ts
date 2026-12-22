/** The rest of the road: pickups with something in the back, the hot dog, the tractor, scooters. */
import { MOVE, stuff, type Stuff, type Toy } from '../../kit/toy';
import { SPECS, KIND } from '../specs';
import { INSIDE, NOODLES, badge } from '../art';
import { S, blinkers, bumper, cabin, eyes, mirrors, mouth, plate, tails, tub, wheel, wheels } from './parts';

/** What is in the back of a pickup: nothing, a sofa, melons, or a smaller pickup. */
export type Load = 'none' | 'sofa' | 'melons' | 'pickup';

export function pickup(t: Toy, load: Load): void {
  const spec = SPECS[KIND.pickup];
  const end = spec.length / 2;
  const w = spec.width / 2 - 0.045;
  const face = end - 0.07;
  const r = spec.wheel;
  const belt = 0.98;
  // The bed's walls stand on a low body; the cab sits on the front half of it.
  const bed = 0.62;
  tub(t, {
    top: [[-face, bed + 0.02, w - 0.03], [-spec.rear, bed + 0.02, w], [-0.28, bed + 0.02, w], [-0.16, belt, w], [0.7, belt, w], [spec.front, (belt + 0.84) / 2 + 0.02, w], [face, 0.84, w - 0.07]],
    floor: 0.27, shoulder: 0.07, sill: 0.04, nose: 0.13,
    arches: [[spec.front, r, r + 0.07], [-spec.rear, r, r + 0.07]],
  });
  const wall = (x: number, z: number, hx: number, hz: number): void => t.box(x, 0.76, z, hx, 0.24, hz, 0.05, S.paint, { n: 1, skip: '-y' });
  const mid = (-face - 0.2) / 2, half = (face - 0.2) / 2;
  wall(w - 0.045, mid, 0.05, half);
  wall(-w + 0.045, mid, 0.05, half);
  wall(0, -face + 0.045, w - 0.02, 0.05);
  t.box(0, 0.655, mid, w - 0.09, 0.012, half - 0.04, 0, S.trim, { n: 0, skip: '-y' });
  cabin(t, {
    belt: belt - 0.06, glass0: belt + 0.035, glass1: spec.height - 0.15, roof: spec.height - 0.012,
    low: [w - 0.07, -0.24, 0.86], high: [w - 0.16, -0.16, 0.46], corner: 0.13, posts: [], top: S.paint, dome: 0.012,
    inside: INSIDE.pickup,
  });
  wheels(t, w - 0.05, spec.front, spec.rear, r, 0.27);
  bumper(t, 0.36, face - 0.01, w + 0.01, 0.1, 0.09, S.chrome);
  bumper(t, 0.36, -face + 0.01, w + 0.01, 0.09, 0.085, S.trim);
  eyes(t, { x: 0.55, y: 0.72, z: face - 0.02, r: 0.14 });
  mouth(t, 'teeth', 0.66, face - 0.012, 0.27, 0.1);
  blinkers(t, 0.6, 0.5, face - 0.03, 0.045);
  tails(t, w - 0.1, 0.78, -face - 0.01, 0.05, 0.11);
  plate(t, 0.36, face + 0.09, 1);
  plate(t, 0.56, -face - 0.03, -1);
  mirrors(t, w - 0.08, belt + 0.09, 0.56, S.trim, 1.1);
  if (t.detail === 0) {
    t.put(0, 0.79, -face - 0.012, () => t.panel(0.34, 0.0425, badge('Muddy'), S.picturePaint), { yaw: Math.PI });
    for (const x of [-0.05, 0.4]) t.put(x - 0.12, belt + 0.05, 0.88, () => t.box(0.13, 0, 0, 0.15, 0.008, 0.01, 0, S.trim, { n: 0 }), { roll: 0.12, pitch: -0.5 });
  }
  if (load === 'sofa') sofa(t, 0, 0.67, mid);
  else if (load === 'melons') melons(t, 0.67, mid, half - 0.1, w - 0.14);
  else if (load === 'pickup' && t.detail < 2) {
    // A smaller pickup. It is carrying one too.
    const smaller = (y: number, z: number, k: number, deep: number): void => t.put(0, y, z, () => {
      const c = deep === 1 ? S.paintDark : S.cream;
      t.box(0, 0.5, 0, 0.72, 0.22, 1.9, 0.14, c, { skip: '-y' });
      t.box(0, 0.86, 0.35, 0.68, 0.32, 0.62, 0.16, c, { skip: '-y' });
      t.box(0, 0.94, 0.35, 0.7, 0.16, 0.5, 0.06, S.glass, { skip: '-y' });
      t.box(0, 0.93, 0.36, 0.55, 0.15, 0.64, 0.06, S.glass, { skip: '-y' });
      for (const x of [1, -1]) for (const q of [1.2, -1.15]) t.put(x * 0.72, 0.34, q, () => t.turn([[0.34, -0.1], [0.34, 0.1], [0.16, 0.1], [0, 0.13]], t.seg(12, 6), (j) => (j < 1 ? S.rubber : S.hub), { axis: 'x' }), { scale: [x, 1, 1] });
      t.both(() => t.ball(0.42, 0.55, 1.88, 0.13, 0.13, 0.06, S.lens, { segments: 9, rings: 4 }));
      if (deep < 2) smaller(0.7, -1.02, 0.42, deep + 1);
    }, { scale: k });
    smaller(0.67, mid - 0.04, 0.42, 1);
  }
}

function sofa(t: Toy, x: number, y: number, z: number): void {
  const c = stuff(0x8a5a86, { gloss: 0.12 });
  const cushion = stuff(0xa474a0, { gloss: 0.12 });
  t.put(x, y, z, () => {
    t.box(0, 0.2, 0, 0.62, 0.14, 0.34, 0.06, c);
    t.box(0, 0.5, -0.27, 0.62, 0.32, 0.11, 0.1, c);
    for (const s of [1, -1]) {
      t.box(s * 0.6, 0.36, 0.02, 0.1, 0.22, 0.36, 0.09, c);
      if (t.detail < 2) t.box(s * 0.255, 0.39, 0.06, 0.24, 0.08, 0.28, 0.06, cushion);
    }
    if (t.detail === 0) t.put(0.3, 0.55, -0.08, () => t.box(0, 0, 0, 0.17, 0.17, 0.06, 0.06, stuff(0xefd9a0, { gloss: 0.1 })), { pitch: -0.35, roll: 0.3 });
  }, { yaw: 0.12 });
}

/** A melon: `rind` stripes along it. */
export function melon(t: Toy, x: number, y: number, z: number, r: number): void {
  const dark = stuff(0x3f7a45, { gloss: 0.5 });
  const pale = stuff(0x9cc77a, { gloss: 0.5 });
  const n = t.detail === 0 ? 14 : t.detail === 1 ? 8 : 6;
  t.put(x, y, z, () => t.turn([[0, -r], [r * 0.55, -r * 0.84], [r * 0.92, -r * 0.4], [r, 0], [r * 0.92, r * 0.4], [r * 0.55, r * 0.84], [0, r]], n, t.detail === 2 ? dark : (_j, i) => (i % 2 ? pale : dark)));
}

function melons(t: Toy, y: number, z: number, hz: number, hx: number): void {
  const r = 0.17;
  if (t.detail === 2) {
    t.box(0, y + 0.2, z, hx, 0.2, hz, 0, stuff(0x5d9054, { gloss: 0.3 }), { skip: '-y' });
    return;
  }
  for (let layer = 0; layer < 2; layer++) {
    const nx = 4 - layer, nz = 5 - layer;
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
      const px = ((i + 0.5) / nx - 0.5) * 2 * (hx - layer * 0.12), pz = z + ((k + 0.5) / nz - 0.5) * 2 * (hz - layer * 0.12);
      const inner = layer === 0 && i > 0 && i < nx - 1 && k > 0 && k < nz - 1;
      if (!inner) t.put(px, y + r + layer * 0.24, pz, () => melon(t, 0, 0, 0, r), { roll: (i * 5 + k * 3) % 7, pitch: (i * 3 + k) % 5 });
    }
  }
}

/** A hot dog that drives. */
export function hotdog(t: Toy): void {
  const spec = SPECS[KIND.hotdog];
  const end = spec.length / 2;
  const w = spec.width / 2 - 0.04;
  const r = spec.wheel;
  const bun = stuff(0xe0a868, { gloss: 0.42 });
  const crumb = stuff(0xf6dcae, { gloss: 0.25 });
  const sausage = stuff(0xb5503f, { gloss: 0.72 });
  const mustard = stuff(0xf0c23c, { gloss: 0.7 });
  const n = t.detail === 0 ? 5 : t.detail === 1 ? 3 : 1;
  // The bun: a cradle with arches for the wheels, and two halves folded up round the sausage.
  tub(t, {
    top: [[-end + 0.14, 0.82, w - 0.06], [-spec.rear, 0.9, w - 0.01], [0, 0.94, w], [spec.front, 0.9, w - 0.01], [end - 0.14, 0.82, w - 0.06]],
    floor: 0.24, shoulder: 0.2, sill: 0.06, nose: 0.22, arches: [[spec.front, r, r + 0.07], [-spec.rear, r, r + 0.07]], sides: bun, body: bun, lip: bun,
  });
  t.both(() => {
    const row = (z: number, k: number): { at: number; a: number; b0: number; b1: number; r: number } => ({ at: z, a: 0.24 * k, b0: 0.95 - 0.36 * k, b1: 0.95 + 0.3 * k, r: 0.23 * k });
    t.put(w - 0.26, 0, 0, () => t.loft('z', [row(-end + 0.24, 0.3), row(-end + 0.32, 0.72), row(-end + 0.55, 0.96), row(-0.7, 1), row(0.7, 1), row(end - 0.55, 0.96), row(end - 0.32, 0.72), row(end - 0.24, 0.3)], { round: n }, bun, { caps: [bun, bun] }), { roll: -0.12 });
  });
  t.box(0, 0.93, 0, 0.36, 0.08, end - 0.5, 0.05, crumb, { skip: '-y' });
  const path: [number, number, number][] = [];
  const thick: number[] = [];
  const m = t.detail === 2 ? 5 : 11;
  for (let i = 0; i <= m; i++) {
    const f = (i / m) * 2 - 1;
    path.push([0, 1.12 + 0.13 * f * f, f * (end - 0.34)]);
    thick.push(0.33 - 0.04 * f ** 4);
  }
  t.tube(path, thick, t.seg(16, 6), sausage);
  if (t.detail < 2) {
    // One line of mustard, in an unbroken run.
    const line: [number, number, number][] = [];
    const k = t.detail === 0 ? 40 : 16;
    for (let i = 0; i <= k; i++) {
      const f = (i / k) * 2 - 1;
      const z = f * 1.32 - 0.24;
      const zz = z / (end - 0.34);
      line.push([Math.sin(f * 15) * 0.15, 1.12 + 0.13 * zz * zz + 0.325 - 0.03 * Math.abs(Math.sin(f * 15)), z]);
    }
    t.tube(line, 0.05, t.detail === 0 ? 7 : 4, mustard);
  }
  // The driver sits in the sausage under a glass dome. It is the only place.
  t.ball(0, 1.36, 1.12, 0.31, 0.38, 0.36, S.glass, { segments: 16, rings: 6, from: 0 });
  t.turn([[0.33, 1.34], [0.345, 1.37], [0.32, 1.4]], t.seg(16, 8), S.chrome);
  const face = end - 0.1;
  wheels(t, w - 0.08, spec.front, spec.rear, r, 0.24, S.cream);
  t.put(0, 0, 0, () => eyes(t, { x: 0.21, y: 1.33, z: face - 0.03, r: 0.13, out: 0.2, rim: sausage, lid: sausage }));
  mouth(t, 'smile', 1.07, face + 0.02, 0.15, 0.045, { rim: sausage });
  bumper(t, 0.34, face - 0.04, w - 0.02, 0.09, 0.085, S.trim, 0.12);
  bumper(t, 0.34, -face + 0.04, w - 0.02, 0.09, 0.085, S.trim, 0.12);
  tails(t, 0.5, 0.64, -end + 0.15, 0.075, 0.075, { round: true });
  blinkers(t, 0.52, 0.6, end - 0.16, 0.05);
  plate(t, 0.36, face + 0.06, 1);
  plate(t, 0.6, -end + 0.128, -1);
}

/** A tractor: one of Farmer Bo's, or wishing it were. Behind it, everybody else. */
export function tractor(t: Toy): void {
  const spec = SPECS[KIND.tractor];
  const back = spec.wheel;
  const small = 0.38;
  const n = t.detail === 0 ? 4 : 2;
  const hood = stuff(0xffffff, { paint: 1, gloss: 0.5 });
  // Hood and gearbox.
  t.loft('z', [
    { at: 0.12, a: 0.37, b0: 0.52, b1: 1.2, r: 0.14, r0: 0.06, bowB: 0.02 },
    { at: 1.2, a: 0.35, b0: 0.54, b1: 1.16, r: 0.16, r0: 0.06, bowB: 0.02 },
    { at: 1.42, a: 0.32, b0: 0.58, b1: 1.1, r: 0.17, r0: 0.06 },
    { at: 1.47, a: 0.28, b0: 0.62, b1: 1.04, r: 0.16, r0: 0.06 },
  ], { round: n, b1: [0.5] }, hood, { caps: [S.under, hood] });
  t.box(0, 0.62, -0.42, 0.3, 0.2, 0.62, 0.08, S.trim);
  t.box(0, 0.5, 1.05, 0.44, 0.06, 0.08, 0.03, S.trim);
  for (const s of [1, -1]) {
    wheel(t, s * (spec.width / 2 - 0.2), -spec.rear, back, 0.38, false, S.cream);
    // The front ones are smaller, and in more of a hurry.
    t.phase = (back / small - 1) / 4;
    wheel(t, s * 0.6, spec.front, small, 0.24, true, S.cream);
    t.phase = 0;
  }
  if (t.detail === 0) {
    // Lugs on the big tyres.
    for (const s of [1, -1]) t.moving(MOVE.wheel, s * 0.66, back, -spec.rear, () => {
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        t.put(s * (spec.width / 2 - 0.2), back + Math.cos(a) * (back - 0.004), -spec.rear + Math.sin(a) * (back - 0.004), () => t.box(0, 0, 0, 0.17, 0.03, 0.028, 0, S.rubber, { n: 0, skip: '-y' }), { pitch: a });
      }
    });
  }
  // Mudguards over the big wheels.
  t.both(() => {
    const m = t.seg(10, 5);
    const arc = { axis: 'x' as const, from: Math.PI * -0.02, to: Math.PI * 0.86 };
    t.put(spec.width / 2 - 0.2, back, -spec.rear, () => t.turn([[back + 0.06, -0.22], [back + 0.1, -0.2], [back + 0.1, 0.17], [back + 0.05, 0.19]], m, S.paint, arc));
    if (t.detail < 2) t.put(spec.width / 2 - 0.2, back, -spec.rear, () => t.turn([[back + 0.05, 0.19], [back + 0.03, 0.17], [back + 0.03, -0.2], [back + 0.06, -0.22]], m, S.under, arc));
  });
  // A roof on four posts, for shade and for landing on.
  const top = spec.height;
  t.loft('y', [
    { at: top - 0.12, a: 0.6, b0: -1.12, b1: 0.3, r: 0.16 },
    { at: top - 0.05, a: 0.64, b0: -1.16, b1: 0.34, r: 0.18 },
    { at: top - 0.01, a: 0.56, b0: -1.08, b1: 0.26, r: 0.16 },
  ], { round: n }, S.cream, { caps: [S.under, S.cream] });
  if (t.detail < 2) for (const x of [0.5, -0.5]) for (const z of [-1.0, 0.16]) t.tube([[x, 1.0, z], [x * 1.02, top - 0.1, z]], 0.03, t.seg(7, 4), S.trim, { round: false });
  // Whoever drives it: dungarees, straw hat, all the time in the world.
  driver(t, 0, 0.92, -0.62, stuff(0x4f78a8, { gloss: 0.1 }), 'straw');
  t.box(0, 0.86, -0.7, 0.26, 0.06, 0.24, 0.04, S.trim);
  if (t.detail < 2) {
    t.put(0, 1.24, -0.12, () => t.turn(ringOf(0.17, 0.02), t.seg(14, 7), S.trim, { axis: 'z' }), { pitch: 0.7 });
    t.tube([[0.2, 1.12, 0.95], [0.2, 1.78, 0.95], [0.2, 1.86, 0.9]], 0.045, t.seg(8, 5), S.chromeFlat, { round: false });
  }
  eyes(t, { x: 0.2, y: 0.98, z: 1.44, r: 0.12, out: 0.18 });
  mouth(t, 'flat', 0.74, 1.462, 0.19, 0.06, { bars: 5 });
  tails(t, spec.width / 2 - 0.2, 1.12, -1.36, 0.06, 0.05);
  plate(t, 0.72, -1.06, -1);
}

/** The profile of a ring of radius r, `d` thick, for `turn`. */
function ringOf(r: number, d: number): [number, number][] {
  return [[r - d, 0], [r, -d], [r + d, 0], [r, d], [r - d, 0]];
}

const SKIN = stuff(0xd9a27e, { gloss: 0.2 });

/** A toy at the wheel: a body, a round head, a hat or a helmet, and hands held out in front. */
export function driver(t: Toy, x: number, y: number, z: number, coat: Stuff, hat: 'straw' | 'helmet', lid: Stuff = S.paint): void {
  t.put(x, y, z, () => {
    const n = { segments: 12, rings: 7 };
    t.ball(0, 0.24, 0, 0.19, 0.28, 0.16, coat, n);
    t.ball(0, 0.62, 0.02, 0.15, 0.16, 0.15, SKIN, n);
    if (t.detail < 2) t.both(() => t.tube([[0.16, 0.4, 0.02], [0.23, 0.26, 0.2], [0.17, 0.32, 0.46]], [0.06, 0.055, 0.06], t.seg(7, 4), coat));
    if (hat === 'straw') {
      const straw = stuff(0xead49a, { gloss: 0.15 });
      t.turn([[0.31, 0.68], [0.32, 0.7], [0.17, 0.73], [0.155, 0.83], [0.1, 0.86], [0, 0.865]], t.seg(14, 6), straw);
      if (t.detail === 0) t.turn([[0.176, 0.725], [0.172, 0.765]], 14, stuff(0xb0405a, { gloss: 0.2 }));
      return;
    }
    // A helmet a good deal bigger than the head, a visor, and a stripe.
    t.ball(0, 0.66, 0, 0.26, 0.26, 0.27, lid, { segments: 16, rings: 9, from: -0.55 });
    if (t.detail < 2) {
      t.put(0, 0.65, 0, () => t.grid(t.detail === 0 ? 9 : 5, 4, (i, j, o) => {
        const a = ((i / (t.detail === 0 ? 8 : 4)) * 2 - 1) * 1.05;
        const b = -0.42 + (j / 3) * 0.72;
        o[0] = Math.sin(a) * Math.cos(b) * 0.268;
        o[1] = Math.sin(b) * 0.268;
        o[2] = Math.cos(a) * Math.cos(b) * 0.278;
      }, stuff(0x26343c, { gloss: 0.8 }), { out: [0, 0, 1] }));
      if (t.detail === 0) t.tube([[0, 0.88, 0.16], [0, 0.93, 0.02], [0, 0.89, -0.14], [0, 0.78, -0.24]], 0.03, 6, S.cream);
    }
  });
}

/** A scooter: with a rider when it moves, and a box when there is supper in it. */
export function scooter(t: Toy, who: 'none' | 'rider' | 'noodles'): void {
  const spec = SPECS[KIND.scooter];
  const r = spec.wheel;
  const n = t.detail === 0 ? 4 : 2;
  t.moving(MOVE.steer, 0, r, spec.front, () => t.put(0, r, spec.front, () => t.turn(tyre(r, 0.075), t.seg(16, 7), (j) => (j < 5 ? S.rubber : S.hub), { axis: 'x' })));
  t.moving(MOVE.wheel, 0, r, -spec.rear, () => t.put(0, r, -spec.rear, () => t.turn(tyre(r, 0.085), t.seg(16, 7), (j) => (j < 5 ? S.rubber : S.hub), { axis: 'x' })));
  // The shield in front, the floor, and the tail: one line, as if poured.
  t.loft('z', [
    { at: -0.86, a: 0.06, b0: 0.5, b1: 0.66, r: 0.05 },
    { at: -0.78, a: 0.15, b0: 0.36, b1: 0.74, r: 0.1 },
    { at: -0.5, a: 0.2, b0: 0.3, b1: 0.8, r: 0.13 },
    { at: -0.15, a: 0.17, b0: 0.24, b1: 0.72, r: 0.11 },
    { at: -0.05, a: 0.15, b0: 0.2, b1: 0.36, r: 0.05 },
    { at: 0.36, a: 0.15, b0: 0.2, b1: 0.29, r: 0.04 },
  ], { round: n }, S.paint, { caps: [S.paint, S.paint] });
  t.put(0, 0.62, 0.46, () => t.box(0, 0, 0, 0.27, 0.36, 0.035, 0.03, S.paint, { n: 2, bend: (p) => void (p[2] -= p[0] * p[0] * 1.6) }), { pitch: -0.22 });
  t.ball(0, 0.4, spec.front, 0.1, 0.17, 0.3, S.paint, { segments: 12, rings: 6, from: -0.35 });
  t.box(0, 0.835, -0.42, 0.16, 0.05, 0.33, 0.045, stuff(0x5b3d36, { gloss: 0.3 }), { n: 1 });
  // One eye. It does what it can.
  t.put(0, 1.0, 0.43, () => {
    t.ball(0, 0, -0.05, 0.13, 0.12, 0.13, S.paint, { segments: 12, rings: 7 });
    if (t.detail < 2) {
      t.turn([[0.115, 0.04], [0.112, 0.085], [0.085, 0.08]], t.seg(14, 7), S.chrome, { axis: 'z' });
      t.turn([[0.09, 0.07], [0.06, 0.105], [0, 0.115]], t.seg(12, 6), S.lens, { axis: 'z' });
      t.turn([[0.034, 0.11], [0, 0.125]], 8, S.pupil, { axis: 'z' });
    } else t.box(0, 0, 0.06, 0.08, 0.08, 0.02, 0, S.lens, { skip: '-z' });
  });
  if (t.detail < 2) {
    t.tube([[-0.31, 1.05, 0.27], [-0.13, 1.06, 0.36], [0.13, 1.06, 0.36], [0.31, 1.05, 0.27]], 0.022, t.seg(7, 4), S.trim);
    t.both(() => {
      t.tube([[0.24, 1.06, 0.31], [0.3, 1.24, 0.31]], 0.009, 4, S.chrome);
      t.ball(0.31, 1.28, 0.31, 0.055, 0.055, 0.014, S.chrome, { segments: 9, rings: 4 });
    });
  }
  t.box(0, 0.62, -0.87, 0.07, 0.045, 0.025, 0.02, S.tail, { skip: '+z' });
  for (const s of [1, -1]) {
    t.box(s * 0.13, 0.62, -0.84, 0.035, 0.03, 0.025, 0.015, s > 0 ? S.blinkL : S.blinkR, { n: 0, skip: '+z' });
    t.box(s * 0.2, 0.83, 0.5, 0.035, 0.03, 0.025, 0.015, s > 0 ? S.blinkL : S.blinkR, { n: 0, skip: '-z' });
  }
  if (t.detail < 2) plate(t, 0.46, -0.84, -1, 0.13);
  if (who === 'none') {
    if (t.detail < 2) t.tube([[0.1, 0.24, -0.1], [0.24, 0.02, -0.14]], 0.018, 5, S.trim, { round: false });
    return;
  }
  driver(t, 0, 0.8, -0.32, stuff(who === 'noodles' ? 0x3f7f74 : 0x6b5a8e, { gloss: 0.12 }), 'helmet', who === 'noodles' ? S.white : S.paint);
  if (t.detail < 2) t.both(() => t.tube([[0.12, 0.88, -0.28], [0.2, 0.74, 0.12], [0.16, 0.36, 0.14]], [0.075, 0.07, 0.06], t.seg(7, 4), stuff(0x39415c, { gloss: 0.12 })));
  if (who === 'noodles') {
    const red = stuff(0xc4453f, { gloss: 0.4 });
    t.box(0, 1.08, -0.72, 0.24, 0.23, 0.2, 0.04, red);
    if (t.detail < 2) for (const [x, yaw] of [[0.243, Math.PI / 2], [-0.243, -Math.PI / 2]] as const) t.put(x, 1.08, -0.72, () => t.panel(0.19, 0.19, NOODLES, S.picture), { yaw });
    if (t.detail < 2) t.put(0, 1.08, -0.925, () => t.panel(0.22, 0.22, NOODLES, S.picture), { yaw: Math.PI });
  }
}

function tyre(r: number, h: number): [number, number][] {
  return [[r * 0.6, -h * 0.8], [r * 0.94, -h * 0.8], [r, -h * 0.2], [r, h * 0.2], [r * 0.94, h * 0.8], [r * 0.6, h * 0.8], [0, h], [0, -h], [r * 0.6, -h * 0.8]];
}

// ---------------------------------------------------------------------------------------------

/**
 * A pair of foam arms, worn out of the front windows: the shoulders at half a car's width, a metre
 * above the road. Its own shape, since only half of town wears them, and only once there is a reason.
 */
export function foamArms(t: Toy): void {
  const foam = stuff(0xfff3dc, { gloss: 0.12 });
  const sleeve = stuff(0xe86a55, { gloss: 0.12 });
  const x = 0.74, y = 1.08;
  t.both(() => t.moving(MOVE.arm, x, y, 0, () => {
    const path: [number, number, number][] = [];
    const n = t.detail === 0 ? 9 : t.detail === 1 ? 5 : 3;
    for (let i = 0; i <= n; i++) {
      const f = i / n;
      path.push([x + 0.1 + f * 0.5, y + 1.05 * f * f + 0.12 * f, 0]);
    }
    t.tube(path, 0.095, t.seg(10, 5), sleeve, { phase: true });
    // The hand: four fat fingers and a thumb.
    t.phase = 1;
    t.put(x + 0.62, y + 1.28, 0, () => {
      t.box(0, 0.12, 0, 0.2, 0.2, 0.085, 0.08, foam, { n: 2 });
      for (let i = 0; i < 4; i++) t.put(-0.15 + i * 0.1, 0.3, 0, () => t.box(0, 0.1, 0, 0.055, 0.17, 0.07, 0.05, foam, { n: 1 }), { roll: 0.16 - i * 0.107 });
      t.put(-0.19, 0.06, 0, () => t.box(0, 0.12, 0, 0.055, 0.16, 0.065, 0.05, foam, { n: 1 }), { roll: 0.95 });
      if (t.detail < 2) t.turn([[0.13, -0.1], [0.14, -0.06], [0.13, -0.02]], t.seg(10, 5), foam);
    }, { roll: -0.3 });
    t.phase = 0;
  }));
}
