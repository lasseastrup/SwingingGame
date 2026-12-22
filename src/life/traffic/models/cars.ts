/** The cars: a hatchback, a saloon, the taxi, the limousine, and the Department's own. */
import { GLOW, stuff, type Stuff, type Toy } from '../../kit/toy';
import { SPECS, KIND } from '../specs';
import { BADGES, DEPARTMENT, DOORS, INSIDE, ROOF_ART, badge } from '../art';
import { S, blinkers, bumper, cabin, eyes, mirrors, mouth, plate, tails, tub, wheels, type Mouth } from './parts';

interface CarLook {
  kind: 'hatchback' | 'sedan' | 'taxi' | 'limo' | 'dnv';
  /** Heights: bonnet at its front, belt, boot at its back. */
  bonnet: number;
  belt: number;
  boot: number;
  /** Cabin from back to front: foot of the rear window, its top, top of the windscreen, its foot. */
  cabin: readonly [number, number, number, number];
  posts: readonly (readonly [number, number])[];
  mouth: Mouth;
  /** Height, half-width, half-height. */
  mouthSize: readonly [number, number, number];
  /** Half the distance between them, height, radius. */
  eye: readonly [number, number, number];
  badge?: (typeof BADGES)[number];
  round?: boolean;
  roof?: Stuff;
  bumper?: Stuff;
  rim?: Stuff;
}

/** Everything a car is, but for what makes it that car. */
function car(t: Toy, o: CarLook): void {
  const spec = SPECS[KIND[o.kind]];
  const end = spec.length / 2;
  const w = spec.width / 2 - 0.045;
  const face = end - 0.07;
  const r = spec.wheel;
  tub(t, {
    top: [
      [-face, o.boot - 0.05, w - 0.08],
      [-spec.rear, o.boot, w - 0.005],
      [o.cabin[0] + 0.1, o.belt, w],
      [0, o.belt, w],
      [o.cabin[3] - 0.05, o.belt, w],
      [spec.front, (o.belt + o.bonnet) / 2 + 0.02, w - 0.005],
      [face, o.bonnet, w - 0.08],
    ],
    floor: 0.2,
    shoulder: 0.12,
    sill: 0.04,
    nose: 0.17,
    arches: [[spec.front, r, r + 0.065], [-spec.rear, r, r + 0.065]],
    sides: S.paintDoors,
    art: { rect: DOORS[o.kind], z0: -end, z1: end, y0: 0.2, y1: 0.9 },
  });
  cabin(t, {
    belt: o.belt - 0.06,
    glass0: o.belt + 0.03,
    glass1: spec.height - 0.14,
    roof: spec.height - 0.012,
    low: [w - 0.08, o.cabin[0], o.cabin[3]],
    high: [w - 0.17, o.cabin[1], o.cabin[2]],
    corner: 0.13,
    posts: o.posts,
    top: o.roof,
    dome: 0.012,
    inside: INSIDE[o.kind],
  });
  wheels(t, w - 0.06, spec.front, spec.rear, r, 0.23);
  const b = o.bumper ?? S.trim;
  bumper(t, 0.31, face - 0.01, w + 0.01, 0.085, 0.085, b);
  bumper(t, 0.31, -face + 0.01, w + 0.01, 0.085, 0.085, b);
  eyes(t, { x: o.eye[0], y: o.eye[1], z: face - 0.02, r: o.eye[2], rim: o.rim });
  mouth(t, o.mouth, o.mouthSize[0], face - 0.012, o.mouthSize[1], o.mouthSize[2]);
  blinkers(t, o.eye[0] + 0.05, o.eye[1] - o.eye[2] - 0.075, face - 0.035, 0.045);
  tails(t, w - 0.21, o.boot - 0.17, -face + 0.012, 0.085, o.round ? 0.085 : 0.07, { round: o.round, side: !o.round });
  plate(t, 0.31, face + 0.085, 1);
  plate(t, o.boot - 0.38, -face - 0.012, -1);
  mirrors(t, w - 0.08, o.belt + 0.08, o.cabin[3] - 0.24);
  if (t.detail === 0) {
    // Wipers, left lying as they stopped.
    for (const x of [-0.05, 0.38]) t.put(x - 0.12, o.belt + 0.045, o.cabin[3] + 0.02, () => t.box(0.13, 0, 0, 0.15, 0.008, 0.01, 0, S.trim, { n: 0 }), { roll: 0.12, pitch: -0.5 });
    t.tube([[-w + 0.35, 0.2, -face + 0.1], [-w + 0.35, 0.19, -end + 0.01]], 0.035, 8, S.chromeFlat, { round: false });
    if (o.badge) t.put(0, o.boot - 0.24, -face - 0.004, () => t.panel(0.3, 0.0375, badge(o.badge!), S.picturePaint), { yaw: Math.PI });
  }
}

export function hatchback(t: Toy): void {
  car(t, {
    kind: 'hatchback', bonnet: 0.75, belt: 0.88, boot: 0.9,
    cabin: [-1.38, -1.14, 0.2, 0.62], posts: [[0.44, 0.5]],
    mouth: 'smile', mouthSize: [0.5, 0.2, 0.055], eye: [0.48, 0.63, 0.15], round: true, roof: S.cream, badge: 'Adequate 1.1',
  });
}

export function sedan(t: Toy): void {
  car(t, {
    kind: 'sedan', bonnet: 0.73, belt: 0.86, boot: 0.84,
    cabin: [-1.24, -0.82, 0.3, 0.74], posts: [[0.47, 0.53]],
    mouth: 'flat', mouthSize: [0.55, 0.28, 0.07], eye: [0.53, 0.63, 0.125], bumper: S.chrome, badge: 'Sensible',
  });
}

export function taxi(t: Toy): void {
  car(t, {
    kind: 'taxi', bonnet: 0.74, belt: 0.87, boot: 0.85,
    cabin: [-1.26, -0.88, 0.3, 0.74], posts: [[0.47, 0.53]],
    mouth: 'teeth', mouthSize: [0.54, 0.28, 0.085], eye: [0.53, 0.64, 0.135], round: true, roof: S.white, badge: 'Probably Fine',
  });
  const y = SPECS[KIND.taxi].height;
  if (t.detail < 2) t.box(0, y + 0.02, -0.25, 0.34, 0.035, 0.12, 0, S.trim, { n: 0, skip: '-y' });
  t.box(0, y + 0.145, -0.25, 0.3, 0.1, 0.085, 0.05, S.cream, { skip: '-y' });
  for (const yaw of [0, Math.PI]) t.put(0, y + 0.145, -0.25, () => t.put(0, 0, 0.088, () => t.panel(0.26, 0.08, ROOF_ART.taxi, S.sign)), { yaw });
}

/** Beige. A line for a mouth, small eyes, no opinion. */
export function dnv(t: Toy): void {
  const trim = stuff(0x9a8d76, { gloss: 0.3 });
  car(t, {
    kind: 'dnv', bonnet: 0.79, belt: 0.89, boot: 0.89,
    cabin: [-1.3, -1.1, 0.36, 0.62], posts: [[0.3, 0.36], [0.62, 0.68]],
    mouth: 'flat', mouthSize: [0.54, 0.26, 0.022], eye: [0.54, 0.66, 0.1], bumper: trim, rim: trim, badge: 'Regulation',
  });
  const spec = SPECS[KIND.dnv];
  // The roof lamp: one, amber, regulation size.
  t.box(0, spec.height + 0.015, -0.2, 0.2, 0.02, 0.1, 0, S.trim, { n: 0, skip: '-y' });
  t.turn([[0.075, spec.height + 0.03], [0.075, spec.height + 0.1], [0.05, spec.height + 0.135], [0, spec.height + 0.145]], t.seg(12, 5), S.beacon);
  if (t.detail < 2) for (const s of [1, -1]) t.put(s * (spec.width / 2 - 0.016), 0.56, 0, () => t.panel(0.5, 0.094, DEPARTMENT, S.picturePaint), { yaw: (s * Math.PI) / 2 });
}

/** Longer than necessary. */
export function limo(t: Toy): void {
  const spec = SPECS[KIND.limo];
  const end = spec.length / 2;
  const posts: [number, number][] = [];
  for (let i = 1; i < 9; i++) posts.push([i / 9 - 0.006, i / 9 + 0.006]);
  car(t, {
    kind: 'limo', bonnet: 0.75, belt: 0.87, boot: 0.83,
    cabin: [-end + 1.15, -end + 1.55, end - 1.75, end - 1.3], posts,
    mouth: 'smirk', mouthSize: [0.54, 0.26, 0.07], eye: [0.55, 0.63, 0.12], bumper: S.chrome, badge: 'Unnecessary XL',
  });
  // A pennant on each wing, so that everybody knows.
  if (t.detail === 0) {
    const flag = stuff(0xb0344a, { gloss: 0.2, glow: GLOW.none });
    t.both(() => {
      t.tube([[0.66, 0.78, end - 0.55], [0.66, 1.08, end - 0.55]], 0.008, 5, S.chrome);
      t.box(0.66, 1.03, end - 0.645, 0.006, 0.042, 0.085, 0, flag, { n: 0 });
    });
  }
}
