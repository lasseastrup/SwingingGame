/**
 * The loose things of Handover: what each kind weighs, how it flies, bounces and comes to rest. The
 * numbers are a toy box's, not a physics book's: everything goes a little too far, turns a little too
 * often, and hangs in the air just long enough to be looked at.
 */
import type { PropKind } from '../../contracts/life';

/**
 * What it is to the ground: a box, something round (a turned shape standing on its end: two radii and
 * a height), or a ball. Metres.
 */
export type Form = { box: readonly [hx: number, hy: number, hz: number] } | { round: readonly [low: number, high: number, height: number] } | { ball: number };

export interface PropSpec {
  kind: PropKind;
  form: Form;
  /** How high its centre of mass is when it stands (m). */
  com: number;
  /** In bins (a bin is 1): who gives way to whom. */
  mass: number;
  /** How much of a blow it takes along, and how much of it goes up. */
  go: number;
  up: number;
  /** Bounce off the ground (0…1), grip on it, how fast it likes to turn (rad/s at a good blow). */
  bounce: number;
  grip: number;
  spin: number;
  /** Share of gravity it falls with, and how hard the air holds it (1/s). */
  fall: number;
  drag: number;
  /** Rolling costs it this much (1/s): a football's is tiny. */
  roll: number;
  /** How much it gives when it lands: a duck a lot, a hydrant hardly. */
  soft: number;
  /** Bolted down, as far as anybody knew: a thump on the ground does not make it hop. */
  rooted?: boolean;
  /** Swims, when it lands in the harbour. */
  floats?: boolean;
  /** Rights itself when it comes to rest: some things will not be seen lying down. */
  proud?: boolean;
  /** Lets its air out, opens, glides: comes down upright and in its own time. */
  glides?: boolean;
}

const standard = { mass: 1, go: 1, up: 1, bounce: 0.42, grip: 0.55, spin: 9, fall: 1, drag: 0.06, roll: 0.8, soft: 0.16 };
const of = (kind: PropKind, form: Form, com: number, o: Partial<PropSpec> = {}): PropSpec => ({ ...standard, kind, form, com, ...o });

/** In the contract's order: a kind's index is its place in here. */
export const PROPS: readonly PropSpec[] = [
  of('bin', { round: [0.27, 0.31, 0.98] }, 0.46, { bounce: 0.46, spin: 10, soft: 0.3 }),
  of('cone', { round: [0.2, 0.05, 0.66] }, 0.2, { mass: 0.4, bounce: 0.4, spin: 13, up: 1.15 }),
  of('hydrant', { round: [0.2, 0.16, 0.84] }, 0.36, { mass: 2.4, up: 1.35, bounce: 0.36, spin: 12, rooted: true }),
  of('mailbox', { box: [0.29, 0.62, 0.26] }, 0.66, { mass: 2, spin: 7, up: 1.05, rooted: true }),
  of('newsbox', { box: [0.27, 0.56, 0.23] }, 0.6, { mass: 1.6, spin: 7.5 }),
  of('bench', { box: [0.86, 0.42, 0.28] }, 0.38, { mass: 2.6, spin: 5.5, up: 1.05, rooted: true }),
  of('cafeChair', { box: [0.22, 0.43, 0.22] }, 0.42, { mass: 0.45, spin: 13, up: 1.2, bounce: 0.5 }),
  of('cafeTable', { round: [0.24, 0.37, 0.74] }, 0.5, { mass: 0.8, spin: 9 }),
  of('parasol', { round: [0.24, 0.9, 2.45] }, 1.35, { mass: 0.7, spin: 3, up: 1.7, go: 0.8, bounce: 0.2, fall: 0.5, glides: true }),
  of('planter', { round: [0.27, 0.36, 0.66] }, 0.3, { mass: 1.7, spin: 7, soft: 0.25 }),
  of('melon', { ball: 0.21 }, 0.21, { mass: 0.45, spin: 14, up: 1.2, bounce: 0.35, roll: 0.35, soft: 0.5 }),
  of('crate', { box: [0.31, 0.29, 0.31] }, 0.29, { mass: 0.9, spin: 9 }),
  of('cardboardBox', { box: [0.27, 0.2, 0.22] }, 0.2, { mass: 0.3, spin: 11, bounce: 0.3, drag: 0.16, fall: 0.9, soft: 0.4 }),
  of('barrier', { box: [0.8, 0.5, 0.2] }, 0.5, { mass: 1.1, spin: 8, rooted: true }),
  of('sign', { box: [0.46, 1.15, 0.07] }, 1.3, { mass: 0.9, spin: 7.5, up: 1.1, rooted: true }),
  of('parkingMeter', { round: [0.13, 0.15, 1.38] }, 0.8, { mass: 1, spin: 11, rooted: true }),
  of('barrel', { round: [0.28, 0.28, 0.88] }, 0.44, { mass: 1.5, spin: 9, roll: 0.22, bounce: 0.44, floats: true }),
  of('binBag', { ball: 0.29 }, 0.26, { mass: 0.5, spin: 6, bounce: 0.12, grip: 0.8, roll: 3, soft: 1.1 }),
  of('gnome', { round: [0.17, 0.07, 0.64] }, 0.22, { mass: 0.5, spin: 14, up: 1.25, proud: true, soft: 0.3 }),
  of('flamingo', { box: [0.12, 0.47, 0.24] }, 0.62, { mass: 0.35, spin: 10, up: 1.3, bounce: 0.3 }),
  of('lamp', { round: [0.17, 0.25, 1.62] }, 1, { mass: 0.6, spin: 7, up: 1.1 }),
  of('pizzaBox', { box: [0.23, 0.045, 0.23] }, 0.045, { mass: 0.25, spin: 9, fall: 0.62, drag: 0.3, bounce: 0.2 }),
  of('hat', { round: [0.27, 0.15, 0.27] }, 0.1, { mass: 0.15, spin: 10, fall: 0.5, drag: 0.4, up: 1.4, bounce: 0.25, floats: true, soft: 0.7 }),
  of('mattress', { box: [0.52, 0.13, 0.98] }, 0.13, { mass: 1.1, spin: 4.5, bounce: 0.66, up: 1.25, floats: true, soft: 0.8 }),
  of('football', { ball: 0.19 }, 0.19, { mass: 0.25, spin: 16, bounce: 0.74, roll: 0.09, up: 0.9, go: 1.15, drag: 0.05, floats: true, soft: 0.9 }),
  of('duck', { ball: 0.22 }, 0.2, { mass: 0.2, spin: 9, bounce: 0.8, up: 1.35, roll: 0.9, floats: true, proud: true, soft: 1.2 }),
  of('drum', { round: [0.31, 0.31, 0.36] }, 0.18, { mass: 0.7, spin: 10, bounce: 0.62, roll: 0.25, floats: true, soft: 0.4 }),
  of('letter', { box: [0.17, 0.012, 0.11] }, 0.012, { mass: 0.05, spin: 6, fall: 0.18, drag: 1.5, bounce: 0.05 }),
  of('clamp', { round: [0.33, 0.33, 0.26] }, 0.13, { mass: 1.6, spin: 9, bounce: 0.4 }),
  of('glove', { box: [0.2, 0.27, 0.11] }, 0.24, { mass: 0.3, spin: 10, fall: 0.7, bounce: 0.35, soft: 0.9 }),
  of('balloon', { ball: 0.27 }, 1.25, { mass: 0.05, spin: 1, fall: -0.16, drag: 1.6, up: 0.6, go: 0.5, bounce: 0.6, soft: 1 }),
  of('teddy', { round: [0.2, 0.14, 0.58] }, 0.2, { mass: 0.35, spin: 9, bounce: 0.3, proud: true, soft: 1 }),
];

export const PROP = Object.fromEntries(PROPS.map((s, i) => [s.kind, i])) as Readonly<Record<PropKind, number>>;

/** A ball round all of it, about its centre of mass. */
export const reachOf = (s: PropSpec): number =>
  'ball' in s.form ? s.form.ball : 'box' in s.form ? Math.hypot(...s.form.box) : Math.hypot(Math.max(s.form.round[0], s.form.round[1]), Math.max(s.com, s.form.round[2] - s.com));
export const REACH: readonly number[] = PROPS.map(reachOf);
