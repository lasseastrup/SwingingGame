/** The harbour's little boats: a tub with opinions. The water is at y = 0. */
import { stuff, type Slice, type Toy } from '../../kit/toy';
import { SPECS, KIND } from '../specs';
import { CELL, S, eyes } from './parts';
import { bear } from './heavy';

export function boat(t: Toy): void {
  const spec = SPECS[KIND.boat];
  const end = spec.length / 2;
  const w = spec.width / 2 - 0.08;
  const n = t.detail === 0 ? 4 : 2;
  const deck = stuff(0xd8b98a, { gloss: 0.25 });
  // Fat in the middle, lifted at the bow, the stern cut off short.
  const line: [number, number, number, number][] = [
    [-end + 0.02, w * 0.72, 0.62, -0.3], [-end + 0.2, w * 0.86, 0.66, -0.4], [-1.6, w, 0.62, -0.45], [0, w, 0.62, -0.45],
    [1.4, w * 0.93, 0.7, -0.42], [2.3, w * 0.7, 0.82, -0.34], [2.85, w * 0.42, 0.94, -0.2], [end - 0.06, w * 0.16, 1.03, -0.02],
  ];
  const hull = (grow: number, from: number, to: number): Slice[] => line.map(([z, a, top, keel]) => ({ at: z, a: a + grow, a0: Math.max(0.05, a * 0.72), b0: from < -1 ? keel : top + from, b1: top + to, r: 0.05, r0: Math.min(0.3, a * 0.5) }));
  t.loft('z', hull(0, -9, 0), { round: n, left: [0.34], right: [0.66] }, (side, pane) => ((side === 4 && pane === 0) || (side === 2 && pane === 1) || side === 3 ? stuffLow : S.paint), { caps: [S.paint, S.paint] });
  // The rail: a fat cream roll all round the deck.
  t.loft('z', line.map(([z, a, top]) => ({ at: z, a: a + 0.055, b0: top - 0.05, b1: top + 0.07, r: 0.055 })), { round: 2 }, S.cream, { caps: [S.cream, S.cream] });
  t.loft('z', line.map(([z, a, top]) => ({ at: z * 0.985, a: a - 0.05, b0: top, b1: top + 0.075, r: 0.02 })), { round: 1 }, deck, { caps: [null, null] });
  // Wheelhouse, funnel, and somebody's bear.
  const house = stuff(0xf4eede, { gloss: 0.5 });
  const y = 0.68;
  t.loft('y', [
    { at: y - 0.05, a: 0.66, b0: -1.55, b1: 0.35, r: 0.18 },
    { at: y + 0.42, a: 0.66, b0: -1.55, b1: 0.35, r: 0.18 },
    { at: y + 0.8, a: 0.63, b0: -1.52, b1: 0.3, r: 0.18 },
    { at: y + 0.84, a: 0.72, b0: -1.62, b1: 0.42, r: 0.2 },
    { at: y + 0.92, a: 0.7, b0: -1.6, b1: 0.4, r: 0.2 },
    { at: y + 0.95, a: 0.5, b0: -1.4, b1: 0.2, r: 0.16 },
  ], { round: n, left: [0.3, 0.36, 0.64, 0.7], right: [0.3, 0.36, 0.64, 0.7] }, (side, pane, j) => (j === 1 && side !== 0 && pane % 2 === 0 ? S.glass : j < 2 ? house : S.paint), { caps: [null, S.paint] });
  const seg = t.seg(16, 7);
  t.put(0, y + 0.9, -0.9, () => t.turn([[0.24, 0], [0.22, 0.42], [0.25, 0.46], [0.25, 0.52], [0.18, 0.53], [0.17, 0.4], [0, 0.4]], seg, (j) => (j === 0 ? S.paint : j < 4 ? S.cream : S.under)), { pitch: -0.12 });
  if (t.detail < 2) {
    // Old tyres along the side, for when the quay is nearer than it looked.
    const tyre = stuff(0x2c2a30, { gloss: 0.15 });
    for (const s of [1, -1]) for (const [z, a] of [[-1.7, w], [-0.5, w], [0.7, w * 0.98], [1.45, w * 0.92]] as const) {
      t.put(s * (a + 0.02), 0.3, z, () => t.turn([[0.13, 0], [0.2, -0.075], [0.27, 0], [0.2, 0.075], [0.13, 0]], t.seg(14, 7), tyre, { axis: 'x' }));
    }
    t.tube([[0, 1.02, 2.5], [0, 1.72, 2.5]], 0.025, 6, S.cream);
    t.box(0, 1.6, 2.4, 0.008, 0.1, 0.16, 0, S.tail, { n: 0 });
    for (const s of [1, -1]) t.put(s * (w * 0.76 + 0.012), 0.6, 2.16, () => t.panel(0.4, 0.1, CELL, S.plate), { yaw: s * (Math.PI / 2 - 0.3) });
  }
  // It has a face too, at the bow. Boats always did.
  eyes(t, { x: 0.45, y: 0.72, z: 2.78, r: 0.13, out: 0.85 });
  // A nose of old rope, for the same quays.
  if (t.detail < 2) t.tube([[0, 0.98, end - 0.05], [0, 0.6, end - 0.02], [0, 0.2, end - 0.06]], [0.09, 0.12, 0.07], t.seg(9, 5), stuff(0xc9a877, { gloss: 0.1 }));
  if (t.detail === 0) bear(t, 0.35, 0.74, 1.35, 0.9);
}

const stuffLow = stuff(0x8c3b3b, { gloss: 0.35 });
