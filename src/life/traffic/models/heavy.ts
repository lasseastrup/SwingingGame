/** The heavy ones: the bus, the lorry, and the Department of Gone. */
import { GLOW, stuff, type Toy } from '../../kit/toy';
import { SPECS, KIND } from '../specs';
import { BUS_WINDOWS, INSIDE } from '../art';
import { CELL, S, blinkers, bumper, cabin, eyes, mirrors, mouth, plate, tails, tub, underneath, wheels } from './parts';
import { roofText } from './vans';

export function bus(t: Toy): void {
  const spec = SPECS[KIND.bus];
  const end = spec.length / 2;
  const w = spec.width / 2 - 0.05;
  const face = end - 0.08;
  const r = spec.wheel;
  const belt = 1.42, glass0 = 1.5, glass1 = 2.4;
  tub(t, {
    top: [[-face, belt, w - 0.05], [-spec.rear, belt, w], [-0.8, belt, w], [0.9, belt, w], [spec.front, belt, w], [face, belt - 0.02, w - 0.06]],
    floor: 0.34,
    shoulder: 0.1,
    sill: 0.07,
    nose: 0.2,
    arches: [[spec.front, r, r + 0.09], [-spec.rear, r, r + 0.09]],
  });
  const posts: [number, number][] = [];
  for (let i = 1; i < 7; i++) posts.push([i / 7 - 0.006, i / 7 + 0.006]);
  cabin(t, {
    belt: belt - 0.08, glass0, glass1, roof: spec.height - 0.012,
    low: [w - 0.03, -face + 0.03, face - 0.02],
    high: [w - 0.08, -face + 0.1, face - 0.2],
    corner: 0.2, posts, top: S.cream, eaves: 0.03, dome: 0.012,
    inside: { front: INSIDE.van.front, back: INSIDE.bus, side: BUS_WINDOWS },
  });
  // A cream belt all round, where the paint meets the windows.
  if (t.detail < 2) {
    const band = (z: number, a: number): { at: number; a: number; b0: number; b1: number; r: number } => ({ at: z, a, b0: 1.31, b1: 1.41, r: 0.03 });
    t.loft('z', [band(-face - 0.014, w - 0.2), band(-face + 0.03, w - 0.08), band(-face + 0.17, w + 0.016), band(face - 0.17, w + 0.016), band(face - 0.03, w - 0.08), band(face + 0.014, w - 0.2)], { round: 1 }, S.cream, { caps: [S.cream, S.cream] });
  }
  wheels(t, w - 0.1, spec.front, spec.rear, r, 0.3, S.cream);
  bumper(t, 0.42, face, w + 0.01, 0.12, 0.1, S.trim, 0.12);
  bumper(t, 0.42, -face, w + 0.01, 0.12, 0.1, S.trim, 0.12);
  eyes(t, { x: 0.7, y: 0.95, z: face - 0.02, r: 0.2, out: 0.08 });
  // Content. It has nowhere to be, and is already late.
  mouth(t, 'smile', 0.8, face - 0.012, 0.36, 0.085);
  blinkers(t, 0.82, 0.64, face - 0.03, 0.055);
  tails(t, w - 0.16, 0.95, -face + 0.012, 0.075, 0.15);
  mirrors(t, w - 0.03, 1.95, face - 0.12, S.trim, 1.5);
  if (t.detail === 2) return;
  // Where it is going, front and back.
  t.put(0, 2.655, face - 0.155, () => (t.box(0, 0, 0, 0.82, 0.2, 0.05, 0.04, S.trim, { skip: '-z' }), t.put(0, 0, 0.055, () => t.panel(0.74, 0.16, CELL, S.board))), { pitch: -0.04 });
  t.put(0, 2.655, -face + 0.055, () => (t.box(0, 0, 0, 0.62, 0.17, 0.05, 0.04, S.trim, { skip: '-z' }), t.put(0, 0, 0.055, () => t.panel(0.56, 0.13, CELL, S.board))), { yaw: Math.PI });
  // Doors, on the kerb's side: ahead of the front axle and in the middle.
  for (const [z, half] of [[3.68, 0.36], [0.2, 0.46]] as const) {
    t.box(-w - 0.004, 1.32, z, 0.025, 0.93, half + 0.04, 0, S.trim, { n: 0, skip: '+x' });
    for (const s of [1, -1]) t.box(-w - 0.03, 1.34, z + s * half * 0.5, 0.012, 0.84, half * 0.45, 0, S.glass, { n: 0, skip: '+x' });
  }
  // The advertisement on its flank.
  t.put(w + 0.022, 0.86, 0.25, () => t.panel(1.62, 0.36, CELL, S.livery), { yaw: Math.PI / 2 });
  roofText(t, spec.height + 0.008, 0.6, 0.85, 'bus', S.pictureCream);
  if (t.detail === 0) {
    t.box(0, spec.height + 0.05, -2.9, 0.62, 0.07, 0.55, 0.06, S.cream, { skip: '-y' });
    for (const x of [-0.42, 0.42]) t.put(x - 0.14, glass0 + 0.03, face - 0.01, () => t.box(0.2, 0, 0, 0.24, 0.011, 0.012, 0, S.trim, { n: 0 }), { roll: 0.1, pitch: -0.15 });
  }
}

/** The front of a lorry: from the bumper back to `back`. */
function cab(t: Toy, kind: 'truck' | 'garbage', back: number, roof: number): { w: number; face: number } {
  const spec = SPECS[KIND[kind]];
  const w = spec.width / 2 - 0.08;
  const face = spec.length / 2 - 0.09;
  const r = spec.wheel;
  const belt = 1.24;
  tub(t, {
    top: [[back, belt, w - 0.02], [spec.front - r - 0.12, belt, w], [spec.front, belt, w], [face, belt - 0.05, w - 0.07]],
    floor: 0.4, shoulder: 0.12, sill: 0.06, nose: 0.2, arches: [[spec.front, r, r + 0.09]],
  });
  cabin(t, {
    belt: belt - 0.08, glass0: 1.3, glass1: roof - 0.26, roof,
    low: [w - 0.04, back + 0.03, face - 0.12], high: [w - 0.12, back + 0.07, face - 0.42],
    corner: 0.17, posts: [[0.24, 0.28]], blindFrom: 1, blindBack: true, dome: 0.015, inside: INSIDE.van,
  });
  bumper(t, 0.46, face, w + 0.03, 0.13, 0.1, S.trim, 0.12);
  plate(t, 0.46, face + 0.105, 1, 0.3);
  mirrors(t, w - 0.02, 1.66, face - 0.35, S.trim, 1.5);
  return { w, face };
}

/** The rest of a lorry: a frame, the hind wheels, and lamps to find it by. */
function chassis(t: Toy, kind: 'truck' | 'garbage', front: number): void {
  const spec = SPECS[KIND[kind]];
  const end = spec.length / 2;
  const w = spec.width / 2 - 0.05;
  t.box(0, 0.62, (front - end) / 2 + 0.05, 0.5, 0.13, (front + end) / 2 - 0.1, 0, S.under, { n: 0 });
  if (t.detail < 2) t.box(0, 0.486, (front - end) / 2 + 0.05, 0.5, 0.004, (front + end) / 2 - 0.1, 0, S.pan, { n: 0, skip: '+y' });
  underneath(t, 0.485, 0.62, -end + 0.2, front, [-spec.rear]);
  t.box(0, 0.5, -end + 0.1, w - 0.06, 0.1, 0.09, 0.05, S.trim);
  tails(t, w - 0.32, 0.64, -end + 0.04, 0.13, 0.06, { side: true });
  plate(t, 0.5, -end - 0.004, -1, 0.3);
  if (t.detail === 2) return;
  // Mudguards.
  t.both(() => {
    const n = t.seg(8, 4);
    t.put(w - 0.19, spec.wheel, -spec.rear, () => t.turn([[spec.wheel + 0.1, -0.17], [spec.wheel + 0.1, 0.17]], n, S.trim, { axis: 'x', from: -0.1, to: Math.PI + 0.1 }));
    t.put(w - 0.19, spec.wheel, -spec.rear, () => t.turn([[spec.wheel + 0.1, 0.17], [spec.wheel + 0.05, 0.17]], n, S.trim, { axis: 'x', from: -0.1, to: Math.PI + 0.1 }));
  });
}

export function truck(t: Toy): void {
  const spec = SPECS[KIND.truck];
  const { w, face } = cab(t, 'truck', 1.5, 2.28);
  chassis(t, 'truck', 1.6);
  wheels(t, w - 0.1, spec.front, spec.rear, spec.wheel, 0.32, S.cream);
  eyes(t, { x: 0.67, y: 0.88, z: face - 0.02, r: 0.18, out: 0.08 });
  mouth(t, 'frown', 0.86, face - 0.012, 0.34, 0.12, { bars: 6 });
  blinkers(t, 0.8, 0.62, face - 0.03, 0.05);
  // The box: most of the truck, whatever it says on it.
  const b = spec.width / 2 - 0.03;
  const box = stuff(0xf1ead9, { gloss: 0.42 });
  t.box(0, 1.77, -0.96, b, 1.01, 2.36, 0.12, box, { n: 2 });
  for (const s of [1, -1]) t.put(s * (b + 0.004), 1.78, -0.96, () => t.panel(1.86, 0.9, CELL, S.livery), { yaw: (s * Math.PI) / 2 });
  if (t.detail < 2) {
    // A roller door, and a wind deflector that has given up a little.
    t.box(0, 1.74, -3.3, 0.86, 0.86, 0.03, 0, stuff(0xcfc6b2, { gloss: 0.4 }), { n: 0, skip: '+z' });
    if (t.detail === 0) {
      for (let i = 0; i < 7; i++) t.box(0, 1.02 + i * 0.24, -3.325, 0.86, 0.012, 0.012, 0, S.trim, { n: 0, skip: '+z' });
      t.box(0, 0.98, -3.35, 0.12, 0.03, 0.03, 0.01, S.chrome, { n: 0 });
    }
    t.put(0, 2.28, 2.2, () => t.loft('z', [{ at: -0.5, a: 0.8, b0: 0, b1: 0.42, r: 0.12 }, { at: 0, a: 0.8, b0: 0, b1: 0.3, r: 0.12 }, { at: 0.45, a: 0.74, b0: 0, b1: 0.05, r: 0.02 }], { round: 2 }, S.paint, { caps: [S.paint, S.paint] }));
  }
  roofText(t, spec.height - 0.016, -0.96, 0.85, 'truck', S.pictureCream);
}

/** Department of Gone. Teeth, two lamps, and on the radiator somebody who was not thrown away. */
export function garbage(t: Toy): void {
  const spec = SPECS[KIND.garbage];
  const { w, face } = cab(t, 'garbage', 1.25, 2.24);
  chassis(t, 'garbage', 1.4);
  wheels(t, w - 0.1, spec.front, spec.rear, spec.wheel, 0.32, S.cream);
  eyes(t, { x: 0.68, y: 0.9, z: face - 0.02, r: 0.17, out: 0.08 });
  mouth(t, 'teeth', 0.84, face - 0.012, 0.36, 0.13, { bar: S.white });
  blinkers(t, 0.8, 0.64, face - 0.03, 0.05);
  const b = spec.width / 2 - 0.03;
  // A barrel of a body, ribbed, with a hatch behind that is never quite shut.
  t.loft('z', [
    { at: -2.45, a: b - 0.06, b0: 0.74, b1: 2.5, r: 0.36, r0: 0.12 },
    { at: -2.3, a: b, b0: 0.7, b1: 2.62, r: 0.4, r0: 0.12, bowB: 0.05 },
    { at: 1.0, a: b, b0: 0.7, b1: 2.62, r: 0.4, r0: 0.12, bowB: 0.05 },
    { at: 1.14, a: b - 0.06, b0: 0.74, b1: 2.54, r: 0.36, r0: 0.12 },
  ], { round: 4, b1: [0.5] }, S.paint, { caps: [S.paint, S.paint] });
  if (t.detail < 2) for (const z of [-2.2, -1.62, 0.32, 0.9]) {
    t.loft('z', [{ at: z - 0.05, a: b + 0.03, b0: 0.68, b1: 2.68, r: 0.42, r0: 0.13 }, { at: z + 0.05, a: b + 0.03, b0: 0.68, b1: 2.68, r: 0.42, r0: 0.13 }], { round: 3 }, S.paintDark, { caps: [S.paintDark, S.paintDark] });
  }
  t.loft('z', [
    { at: -3.02, a: b - 0.1, b0: 0.72, b1: 1.6, r: 0.16, r0: 0.1 },
    { at: -2.9, a: b - 0.04, b0: 0.7, b1: 1.8, r: 0.2, r0: 0.1 },
    { at: -2.4, a: b - 0.02, b0: 0.7, b1: 2.5, r: 0.34, r0: 0.1 },
  ], { round: 2 }, S.paintDark, { caps: [S.paintDark, null] });
  if (t.detail < 2) {
    t.put(0, 1.72, -2.86, () => t.box(0, 0, 0, 0.72, 0.28, 0.08, 0.05, S.under, { skip: '+z' }), { pitch: 0.55 });
    for (const [x, y, c] of [[-0.35, 1.62, 0x7d8fb3], [0.1, 1.58, 0x4d4a55], [0.42, 1.66, 0x9db384]] as const) t.ball(x, y, -2.88, 0.2, 0.17, 0.16, stuff(c, { gloss: 0.5 }), { segments: 9, rings: 5 });
    for (const s of [1, -1]) t.put(s * (b + 0.022), 1.66, -0.65, () => t.panel(0.86, 0.5, CELL, S.livery), { yaw: (s * Math.PI) / 2 });
  }
  for (const s of [1, -1]) t.put(s * 0.62, 2.24, 2.05, () => {
    const n = t.seg(12, 5);
    t.turn([[0.13, 0], [0.13, 0.05], [0.1, 0.055]], n, S.trim);
    t.turn([[0.1, 0.05], [0.1, 0.15], [0.07, 0.2], [0, 0.215]], n, S.beacon);
  });
  if (t.detail === 0) bear(t, 0.02, 1.12, face + 0.06);
}

/** A teddy bear of no fixed address. */
export function bear(t: Toy, x: number, y: number, z: number, size = 1): void {
  const fur = stuff(0xb98352, { gloss: 0.08 });
  const pale = stuff(0xe2c295, { gloss: 0.08 });
  const dark = stuff(0x2a2226, { gloss: 0.6, glow: GLOW.none });
  t.put(x, y, z, () => {
    t.ball(0, 0.13, 0, 0.11, 0.13, 0.095, fur, { segments: 10, rings: 6 });
    t.ball(0, 0.13, 0.035, 0.075, 0.09, 0.07, pale, { segments: 8, rings: 5 });
    t.ball(0, 0.32, 0.01, 0.105, 0.095, 0.095, fur, { segments: 10, rings: 6 });
    t.ball(0, 0.3, 0.085, 0.045, 0.036, 0.04, pale, { segments: 8, rings: 4 });
    t.ball(0, 0.315, 0.123, 0.016, 0.012, 0.012, dark, { segments: 6, rings: 3 });
    t.both(() => {
      t.ball(0.085, 0.4, 0, 0.042, 0.042, 0.028, fur, { segments: 8, rings: 4 });
      t.ball(0.045, 0.345, 0.088, 0.013, 0.015, 0.012, dark, { segments: 6, rings: 3 });
      t.ball(0.13, 0.18, 0.04, 0.045, 0.085, 0.045, fur, { segments: 8, rings: 4 });
      t.ball(0.085, 0.03, 0.09, 0.05, 0.05, 0.085, fur, { segments: 8, rings: 4 });
      t.ball(0.085, 0.035, 0.165, 0.032, 0.034, 0.014, pale, { segments: 8, rings: 3 });
    });
  }, { scale: size });
}
