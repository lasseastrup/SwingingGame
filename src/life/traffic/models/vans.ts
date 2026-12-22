/** Boxes on wheels: the van (whoever it belongs to), Slice of Life's, and the ice-cream van. */
import { stuff, type Rect, type Stuff, type Toy } from '../../kit/toy';
import { MOVE } from '../../kit/toy';
import { SPECS, KIND } from '../specs';
import { INSIDE, ROOF, badge, BADGES } from '../art';
import { S, blinkers, bumper, cabin, eyes, mirrors, mouth, plate, tails, tub, wheels, type Mouth } from './parts';

interface VanLook {
  kind: 'van' | 'pizza' | 'icecream';
  bonnet: number;
  belt: number;
  /** Where the windscreen stands on the bonnet, and how far it leans back. */
  screen: number;
  lean: number;
  glass0: number;
  glass1: number;
  /** Where the driver's window begins, as a share of the side from the back. */
  door: number;
  mouth: Mouth;
  mouthSize: readonly [number, number, number];
  eye: readonly [number, number, number];
  body?: Stuff;
  low?: Stuff;
  roof?: Stuff;
  livery?: true | Rect;
  badge?: (typeof BADGES)[number];
}

function van(t: Toy, o: VanLook): void {
  const spec = SPECS[KIND[o.kind]];
  const end = spec.length / 2;
  const w = spec.width / 2 - 0.045;
  const face = end - 0.07;
  const r = spec.wheel;
  tub(t, {
    top: [[-face, o.belt, w - 0.04], [-spec.rear, o.belt, w], [0, o.belt, w], [o.screen, o.belt, w], [face, o.bonnet, w - 0.08]],
    floor: 0.24,
    shoulder: 0.12,
    sill: 0.05,
    nose: 0.16,
    arches: [[spec.front, r, r + 0.07], [-spec.rear, r, r + 0.07]],
    body: o.low,
  });
  cabin(t, {
    belt: o.belt - 0.08,
    glass0: o.glass0,
    glass1: o.glass1,
    roof: spec.height - 0.012,
    low: [w - 0.03, -face + 0.04, o.screen + 0.05],
    high: [w - 0.1, -face + 0.1, o.screen - o.lean],
    corner: 0.15,
    posts: [[o.door, o.door + 0.045]],
    body: o.body,
    top: o.roof ?? o.body,
    dome: 0.012,
    blindBack: true,
    blindFrom: 1,
    livery: o.livery,
    liveryLeft: o.kind === 'icecream',
    inside: INSIDE.van,
  });
  wheels(t, w - 0.06, spec.front, spec.rear, r, 0.24);
  bumper(t, 0.33, face - 0.01, w + 0.01, 0.09, 0.085, S.trim);
  bumper(t, 0.33, -face + 0.01, w + 0.01, 0.09, 0.085, S.trim);
  eyes(t, { x: o.eye[0], y: o.eye[1], z: face - 0.02, r: o.eye[2] });
  mouth(t, o.mouth, o.mouthSize[0], face - 0.012, o.mouthSize[1], o.mouthSize[2]);
  blinkers(t, o.eye[0] + 0.06, o.eye[1] - o.eye[2] - 0.08, face - 0.035, 0.045);
  tails(t, w - 0.13, 0.78, -face + 0.012, 0.06, 0.13);
  plate(t, 0.33, face + 0.085, 1);
  plate(t, 0.62, -face - 0.012, -1);
  mirrors(t, w - 0.05, o.glass0 + 0.16, o.screen - 0.2, o.body ?? S.paint, 1.15);
  if (t.detail === 0) {
    // Two rear doors, their hinges and a handle; and two windows nobody has cleaned.
    const back = -face + 0.045;
    t.put(0, (o.glass0 + o.glass1) / 2 - 0.02, back - 0.018, () => t.box(0, 0, 0, 0.008, (o.glass1 - o.glass0) / 2 + 0.02, 0.012, 0, S.under, { n: 0 }), { pitch: 0.07 });
    t.both(() => t.put(0.34, o.glass1 - 0.3, back - 0.012, () => t.box(0, 0, 0, 0.24, 0.17, 0.02, 0.06, S.glass, { n: 1, skip: '+z' }), { pitch: 0.07 }));
    t.box(0.09, o.glass0 + 0.12, back - 0.045, 0.05, 0.014, 0.018, 0, S.chrome, { n: 0 });
    for (const x of [-0.08, 0.36]) t.put(x - 0.12, o.glass0 + 0.02, o.screen + 0.06, () => t.box(0.13, 0, 0, 0.15, 0.008, 0.01, 0, S.trim, { n: 0 }), { roll: 0.12, pitch: -0.4 });
    if (o.badge) t.put(0, 0.79, -face - 0.004, () => t.panel(0.3, 0.0375, badge(o.badge!), S.picturePaint), { yaw: Math.PI });
  }
}

/** Somebody's van. What it says on the side is the instance's own. */
export function tradesman(t: Toy): void {
  van(t, {
    kind: 'van', bonnet: 0.86, belt: 0.98, screen: 1.36, lean: 0.36, glass0: 1.02, glass1: 1.88, door: 0.64,
    mouth: 'smirk', mouthSize: [0.62, 0.27, 0.07], eye: [0.57, 0.72, 0.14], livery: true, badge: 'Van',
  });
  // A roof rack with a ladder that is longer than the van is not a joke; one that is shorter is.
  if (t.detail === 0) {
    const y = SPECS[KIND.van].height + 0.05;
    for (const z of [-1.2, -0.1]) t.box(0, y - 0.02, z, 0.62, 0.02, 0.025, 0, S.trim, { n: 0 });
    for (const x of [0.2, 0.5]) t.box(x, y + 0.02, -0.65, 0.02, 0.025, 0.85, 0, S.cream, { n: 0 });
    for (let i = 0; i < 6; i++) t.box(0.35, y + 0.02, -1.35 + i * 0.28, 0.14, 0.014, 0.016, 0, S.cream, { n: 0 });
  }
}

/** Slice of Life's delivery van, with the slice. */
export function pizza(t: Toy): void {
  const red = stuff(0xc9333f, { gloss: 0.55 });
  van(t, {
    kind: 'pizza', bonnet: 0.82, belt: 0.94, screen: 1.14, lean: 0.34, glass0: 0.98, glass1: 1.72, door: 0.6,
    mouth: 'smile', mouthSize: [0.56, 0.2, 0.06], eye: [0.52, 0.7, 0.15], body: red, low: red, roof: S.cream, livery: true, badge: 'Probably Fine',
  });
  const y = SPECS[KIND.pizza].height;
  const crust = stuff(0xcf9150, { gloss: 0.35 });
  const cheese = stuff(0xf4d58a, { gloss: 0.55 });
  const sauce = stuff(0xc0392f, { gloss: 0.5 });
  const salami = stuff(0xa8323a, { gloss: 0.5 });
  t.moving(MOVE.sway, 0, y, -0.3, () => {
    t.box(0, y + 0.06, -0.3, 0.07, 0.09, 0.07, 0.02, S.trim, { skip: '-y' });
    // The slice stands on its point, a little askew, crust up, and has begun to drip.
    t.put(0, y + 0.1, -0.3, () => {
      t.slab([[0, 0], [0.56, 1.0], [0.3, 1.09], [0, 1.12], [-0.3, 1.09], [-0.56, 1.0]], 0.13, 0.03, cheese);
      if (t.detail < 2) t.slab([[0, 0.03], [0.52, 1.0], [0, 1.1], [-0.52, 1.0]], 0.085, 0, sauce);
      t.tube([[-0.6, 1.02, 0], [-0.31, 1.13, 0], [0, 1.165, 0], [0.31, 1.13, 0], [0.6, 1.02, 0]], 0.105, t.seg(10, 5), crust);
      if (t.detail === 2) return;
      for (const s of [1, -1]) {
        for (const [x, h, r] of [[0.02, 0.42, 0.1], [-0.22, 0.8, 0.12], [0.2, 0.84, 0.11]] as const) {
          t.put(x * s, h, s * 0.062, () => t.turn([[r, 0], [r * 0.95, 0.02], [r * 0.7, 0.026], [0, 0.018]], t.seg(12, 6), salami, { axis: 'z' }), { yaw: s > 0 ? 0 : Math.PI });
        }
        if (t.detail === 0) for (const [x, len] of [[0.24, 0.2], [-0.12, 0.3], [0.09, 0.13]] as const) {
          const edge = Math.abs(x) / 0.56;
          t.tube([[x * s, edge + 0.04, s * 0.05], [x * s, edge - len * 0.5, s * 0.062], [x * s, edge - len, s * 0.06]], [0.045, 0.035, 0.05], 7, cheese);
        }
      }
    }, { yaw: 0.35, roll: 0.06 });
  });
}

/** Mr Brisk's ice-cream van. The cone is to scale with his ambitions. */
export function icecream(t: Toy): void {
  const pink = stuff(0xeba6b4, { gloss: 0.55 });
  const milk = stuff(0xfaf4e6, { gloss: 0.55 });
  const w = SPECS[KIND.icecream].width / 2 - 0.045;
  const height = SPECS[KIND.icecream].height;
  van(t, {
    kind: 'icecream', bonnet: 0.86, belt: 0.98, screen: 1.3, lean: 0.3, glass0: 1.02, glass1: 1.92, door: 0.64,
    mouth: 'smile', mouthSize: [0.6, 0.26, 0.09], eye: [0.55, 0.76, 0.16], body: milk, low: pink, roof: pink, livery: true,
  });
  if (t.detail < 2) {
    // The hatch, on the kerb's side, with its awning and a shelf.
    const x = -w + 0.03;
    t.box(x, 1.52, -0.85, 0.05, 0.27, 0.62, 0.05, S.trim, { skip: '+x' });
    t.box(x - 0.028, 1.52, -0.85, 0.03, 0.23, 0.575, 0, stuff(0x57424a, { gloss: 0.3, glow: 6 }), { n: 0, skip: '+x' });
    t.box(x - 0.12, 1.24, -0.85, 0.13, 0.02, 0.66, 0.015, S.cream, { skip: '+x' });
    const stripes = 8;
    const mint = stuff(0x86cabd, { gloss: 0.3 });
    for (let i = 0; i < stripes; i++) {
      const z = -0.85 + ((i + 0.5) / stripes - 0.5) * 1.4;
      t.put(x - 0.18, 1.86, z, () => t.box(0, 0, 0, 0.21, 0.014, 0.7 / stripes, 0, i % 2 ? S.white : mint, { n: 0 }), { roll: 0.42 });
      if (t.detail === 0) t.put(x - 0.372, 1.775, z, () => t.turn([[0.7 / stripes, -0.012], [0.7 / stripes, 0.012], [0, 0.012]], 8, i % 2 ? S.white : mint, { axis: 'x', from: Math.PI * 0.5, to: Math.PI * 1.5 }));
    }
  }
  const waffle = stuff(0xd9a15e, { gloss: 0.35 });
  const lines = stuff(0xb47c40, { gloss: 0.3 });
  const vanilla = stuff(0xfbf0d6, { gloss: 0.5 });
  const berry = stuff(0xe58aa2, { gloss: 0.5 });
  t.moving(MOVE.sway, 0, height, -0.25, () => {
    t.put(0, height - 0.02, -0.25, () => {
      const n = t.seg(16, 7);
      t.turn([[0.11, 0], [0.13, 0.04], [0.42, 0.86], [0.47, 0.88], [0.47, 0.97], [0.36, 0.98]], n, waffle);
      if (t.detail === 0) {
        // The waffle's lattice: two sets of ribs, wound opposite ways.
        for (const turn of [1, -1]) for (let i = 0; i < 6; i++) {
          const path: [number, number, number][] = [];
          for (let k = 0; k <= 5; k++) {
            const f = k / 5;
            const r = 0.135 + 0.292 * f;
            const a = (i / 6) * Math.PI * 2 + turn * f * 1.3;
            path.push([Math.cos(a) * r, 0.05 + 0.8 * f, Math.sin(a) * r]);
          }
          t.tube(path, 0.014, 4, lines, { round: false });
        }
      }
      t.ball(0, 1.12, 0, 0.45, 0.36, 0.45, berry, { segments: 18, rings: 9 });
      t.ball(0.02, 1.5, 0.01, 0.36, 0.33, 0.36, vanilla, { segments: 16, rings: 9 });
      if (t.detail < 2) {
        t.turn([[0.45, 1.06], [0.5, 1.0], [0.46, 0.94], [0.36, 0.95]], n, berry);
        t.ball(0.05, 1.87, 0, 0.1, 0.1, 0.1, stuff(0xb3202f, { gloss: 0.8 }), { segments: 10, rings: 6 });
        t.put(-0.2, 1.62, -0.1, () => t.box(0, 0.22, 0, 0.055, 0.3, 0.055, 0.02, stuff(0x7a4a32, { gloss: 0.35 })), { roll: 0.45, pitch: 0.2 });
      }
    }, { roll: -0.05 });
  });
}

/** The words painted on a roof, for whoever comes by from above: read from behind the vehicle. */
export function roofText(t: Toy, y: number, z: number, hx: number, which: keyof typeof ROOF, s: Stuff): void {
  if (t.detail < 2) t.put(0, y, z, () => t.panel(hx, hx * 1.13, ROOF[which], s), { pitch: -Math.PI / 2, yaw: Math.PI });
}
