/**
 * The Clamp-o-Matic: the Department's whole budget on six wheels. Two jaws the size of parked cars, a
 * throat clamps come out of, a deck for the Inspector to stand on (5.25 m up), and one large red button
 * 5.6 m up that the instructions ask nobody to press.
 */
import { type Toy } from '../../life/kit/toy';
import { wheel } from '../../life/traffic/models/parts';
import { ART_AT } from './art';
import { eye, M } from './stuffs';

type P3 = [number, number, number];

/** Where a jaw turns: a little inside the machine, on either side of its throat (the left one's; the right one's is −x). */
export const JAW: P3 = [0.95, 3.0, 2.35];
/** Where the button sits. */
export const BUTTON: P3 = [0, 5.66, 0.6];

export function clampomatic(t: Toy): void {
  // Chassis and wheels.
  t.box(0, 1.0, -0.4, 2.1, 0.3, 3.85, 0.12, M.dark);
  for (const z of [2.75, -0.35, -3.35]) for (const s of [1, -1]) wheel(t, s * 2.22, z, 0.68, 0.62, z > 2, M.beige);
  for (const s of [1, -1]) {
    // Arches over the wheels, and a skirt in the colours of danger.
    for (const z of [2.75, -0.35, -3.35]) t.put(s * 2.24, 0.68, z, () => t.turn([[0.92, -0.36], [0.98, -0.3], [0.98, 0.3], [0.92, 0.36], [0.84, 0.36], [0.84, -0.36], [0.92, -0.36]], t.seg(16, 8), M.beigeDark, { axis: 'x', from: -Math.PI / 2, to: Math.PI / 2 }));
    for (const [z, hz] of [[1.2, 0.58], [-1.85, 0.52]] as const) {
      t.box(s * 2.3, 1.05, z, 0.24, 0.36, hz, 0.06, M.yellow);
      t.put(s * 2.545, 1.05, z, () => t.panel(hz * 0.96, 0.15, ART_AT.hazard, M.picture), { yaw: s * (Math.PI / 2) });
    }
  }
  // The body, in the Department's own beige.
  t.box(0, 3.05, -1.75, 2.28, 1.78, 2.62, 0.34, M.beige, { n: 3 });
  t.box(0, 1.62, -1.75, 2.36, 0.14, 2.7, 0.1, M.beigeDark);
  t.box(0, 4.5, -1.75, 2.34, 0.1, 2.68, 0.08, M.beigeDark);
  for (const s of [1, -1]) {
    t.put(s * 2.29, 3.42, -1.75, () => t.panel(2.24, 0.49, ART_AT.clampName, M.picture), { yaw: s * (Math.PI / 2) });
    t.put(s * 2.29, 2.72, -1.75, () => t.panel(1.7, 0.16, ART_AT.clampSmall, M.picture), { yaw: s * (Math.PI / 2) });
    // Vents that glow when things get out of hand.
    if (t.detail < 2) for (let i = 0; i < 5; i++) t.box(s * 2.28, 2.06 + i * 0.075, -3.5, 0.03, 0.02, 0.5, 0.01, M.alarm);
    // Stacks at the back corners, with little lids.
    t.put(s * 1.75, 0, -4.05, () => {
      t.turn([[0.2, 1.4], [0.2, 5.7], [0.26, 5.72], [0.26, 5.95], [0.18, 5.95], [0.17, 5.6]], t.seg(14, 7), M.chrome);
      for (const y of [2.2, 4.1]) t.turn([[0.24, y], [0.26, y + 0.05], [0.24, y + 0.1]], t.seg(14, 7), M.dark);
    });
  }
  t.put(0, 2.75, -4.385, () => {
    t.panel(1.2, 0.375, ART_AT.clamping, M.picture);
    t.put(0, -0.8, 0, () => t.panel(1.3, 0.11, ART_AT.hazard, M.picture));
  }, { yaw: Math.PI });
  t.both(() => t.put(1.72, 2.2, -4.36, () => t.turn([[0.16, 0.0], [0.16, 0.05], [0.1, 0.09], [0, 0.1]], t.seg(12, 6), M.alarm, { axis: 'z' }), { yaw: Math.PI }));

  // The neck, and a throat with a conveyor in it.
  t.box(0, 3.0, 1.35, 1.72, 1.42, 1.05, 0.3, M.yellow, { n: 3 });
  t.put(0, 3.0, 2.4, () => {
    t.turn([[1.02, -0.06], [1.05, 0.05], [0.95, 0.14], [0.8, 0.1]], t.seg(28, 10), M.dark, { axis: 'z' });
    // The throat: dark, with something red a long way down it, and the rollers clamps arrive on.
    t.turn([[0.86, 0.1], [0.8, 0.04], [0.42, 0.022], [0.3, 0.02], [0, 0.018]], t.seg(28, 10), (j) => (j === 3 ? M.alarm : M.black), { axis: 'z' });
    if (t.detail < 2) for (let i = 0; i < 4; i++) t.box(0, -0.66 + i * 0.12, 0.09 - i * 0.012, 0.5 + 0.07 * i, 0.034, 0.03, 0.02, M.steel);
  });
  for (const s of [1, -1]) {
    t.put(s * 1.725, 3.45, 1.32, () => {
      t.turn([[0.62, 0.0], [0.62, 0.035], [0.57, 0.045]], t.seg(24, 9), M.chrome, { axis: 'z' });
      t.put(0, 0, 0.02, () => t.slab(Array.from({ length: 24 }, (_, i): [number, number] => [Math.cos((i / 24) * Math.PI * 2) * 0.58, Math.sin((i / 24) * Math.PI * 2) * 0.58]), 0.04, 0, M.white, { front: { rect: ART_AT.noHands, stuff: M.picture } }));
    }, { yaw: s * (Math.PI / 2) });
  }
  // It does not like you. It has not met you.
  for (const s of [1, -1]) {
    t.put(s * 0.78, 4.12, 2.36, () => {
      t.turn([[0.45, -0.1], [0.45, 0.03], [0.4, 0.09], [0.33, 0.06]], t.seg(20, 9), M.chrome, { axis: 'z' });
      t.put(0, 0, -0.05, () => eye(t, 0.36, { look: [-s * 0.16, -0.1] }));
      t.put(0, 0.27, 0.2, () => t.box(0, 0, 0, 0.46, 0.13, 0.17, 0.09, M.dark), { roll: s * 0.36 });
    });
  }
  t.put(0, 1.72, 2.41, () => t.panel(1.45, 0.12, ART_AT.hazard, M.picture));
  t.box(0, 1.02, 3.5, 2.35, 0.34, 0.2, 0.16, M.yellow);
  t.put(0, 1.02, 3.705, () => t.panel(2.1, 0.17, ART_AT.hazard, M.picture));
  t.both(() => t.put(1.85, 1.02, 3.7, () => t.turn([[0.17, 0.0], [0.17, 0.05], [0.12, 0.08], [0, 0.1]], t.seg(14, 7), M.lamp, { axis: 'z' })));

  // The deck: the Inspector has always wanted a deck.
  t.box(0, 4.95, -1.35, 1.82, 0.3, 2.35, 0.08, M.dark);
  t.box(0, 5.235, -1.35, 1.74, 0.02, 2.27, 0, M.steel, { n: 0, skip: '-y' });
  const rails: [number, number][] = [[1.72, 0.85], [1.72, -3.58], [-1.72, -3.58], [-1.72, 0.85]];
  for (const y of [0.55, 1.02]) t.tube(rails.map(([x, z]): P3 => [x, 5.25 + y, z]), 0.045, t.seg(7, 4), M.yellow);
  for (const [x, z] of [...rails, [1.72, -1.35], [-1.72, -1.35], [0, -3.58]] as [number, number][]) t.tube([[x, 5.2, z], [x, 6.28, z]], 0.045, t.seg(7, 4), M.yellow);
  // Two lamps that turn when it is cross.
  for (const s of [1, -1]) {
    t.put(s * 1.72, 6.32, 0.85, () => {
      t.turn([[0.13, 0], [0.13, 0.06]], t.seg(12, 6), M.dark);
      t.turn([[0.11, 0.06], [0.11, 0.24], [0.07, 0.32], [0, 0.34]], t.seg(14, 7), M.beacon);
    });
  }
  // A lectern for the button. The arrow was not in the plans.
  t.box(0, 5.4, 0.6, 0.4, 0.19, 0.36, 0.05, M.yellow);
  t.put(0, 5.42, 0.965, () => t.panel(0.3, 0.17, ART_AT.press, M.picture));
  t.turn([[0.31, 5.585], [0.31, 5.63], [0.27, 5.65]], t.seg(20, 9), M.chrome);
  // Hoses, because there is always one more hose.
  if (t.detail < 2) {
    for (const s of [1, -1]) {
      t.tube([[s * 1.3, 4.3, 0.9], [s * 1.95, 4.4, 1.2], [s * 1.98, 3.6, 1.8], [s * 1.6, 3.1, 2.1]], 0.07, t.seg(8, 5), M.dark);
      t.tube([[s * 1.4, 1.7, 1.7], [s * 1.95, 1.9, 1.5], [s * 1.98, 2.6, 0.7], [s * 2.1, 2.8, 0.2]], 0.055, t.seg(8, 5), M.red);
    }
  }
}

/** The button by itself: it can be pressed. */
export function button(t: Toy): void {
  t.shadeLow = 1;
  t.turn([[0.25, -0.06], [0.25, 0.04], [0.22, 0.1], [0.13, 0.135], [0, 0.145]], t.seg(20, 9), M.alarm);
}

/** The left jaw, about its hinge, shut: a crescent of plate as tall as a door, with teeth. */
export function jaw(t: Toy): void {
  t.shadeLow = 1;
  t.turn([[0, -0.74], [0.28, -0.74], [0.32, -0.7], [0.32, 0.7], [0.28, 0.74], [0, 0.74]], t.seg(18, 8), M.dark);
  t.turn([[0.12, -0.84], [0.12, 0.84], [0, 0.86]], t.seg(12, 6), M.chrome);
  // The blade: a rounded plate carried round part of an ellipse, thinner and lower toward its tip.
  const A0 = -0.98;
  const A1 = 2.42;
  const rows = t.detail === 0 ? 25 : t.detail === 1 ? 14 : 8;
  const round = t.detail === 0 ? 16 : 8;
  const mid = (a: number): [number, number] => [Math.cos(a) * 0.98 - 0.08, Math.sin(a) * 1.3 + 1.06];
  const out = (a: number): [number, number] => {
    const x = Math.cos(a) / 0.98, z = Math.sin(a) / 1.3;
    const l = Math.hypot(x, z);
    return [x / l, z / l];
  };
  const thick = (f: number): number => 0.21 - 0.11 * f;
  const high = (f: number): number => 0.62 - 0.26 * f * f;
  t.grid(
    round,
    rows + 2,
    (i, j, o) => {
      const f = Math.max(0, Math.min(1, (j - 1) / (rows - 1)));
      const a = A0 + (A1 - A0) * f;
      const end = j === 0 || j === rows + 1 ? 0 : 1;
      const b = ((i + 0.5) / round) * Math.PI * 2;
      const c = Math.cos(b), s = Math.sin(b);
      // Flat sides, round edges.
      const n = Math.sign(c) * Math.abs(c) ** 0.55 * thick(f) * end;
      const y = Math.sign(s) * Math.abs(s) ** 0.55 * high(f) * end;
      const [x, z] = mid(a);
      const [ox, oz] = out(a);
      o[0] = x + ox * n;
      o[1] = y;
      o[2] = z + oz * n;
    },
    (_i, j) => (j > 3 && j < rows - 1 && Math.floor(j / (t.detail === 0 ? 2 : 1)) % 3 === 0 ? M.ink : M.yellow),
    { ring: true },
  );
  if (t.detail === 2) return;
  for (const [k, a] of [0.75, 1.2, 1.64, 2.06].entries()) {
    const f = (a - A0) / (A1 - A0);
    const [x, z] = mid(a);
    const [ox, oz] = out(a);
    for (const s of k % 2 ? [0] : [1, -1]) {
      t.put(x - ox * thick(f) * 0.85, s * high(f) * 0.52, z - oz * thick(f) * 0.85, () => t.turn([[0.135, -0.03], [0.13, 0.05], [0.07, 0.24], [0.02, 0.34], [0, 0.35]], t.seg(9, 5), M.white, { axis: 'z' }), { yaw: Math.atan2(-ox, -oz) });
    }
  }
}

/** The right one: the left one in a mirror. */
export function rightJaw(t: Toy): void {
  t.put(0, 0, 0, () => jaw(t), { scale: [-1, 1, 1] });
}
