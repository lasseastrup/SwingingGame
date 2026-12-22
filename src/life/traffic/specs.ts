/**
 * What every kind of vehicle is to the traffic: its size, how it drives and how often it is seen.
 * The models in `models/` are built to these boxes; the simulation's body for a vehicle is the box.
 *
 * Sizes are toy sizes: next to the hero (2.6 m long, 1.4 m high) a hatchback is a big sister and a
 * bus a house. Lengths are kept short for their height, which is what makes a vehicle look like it
 * came out of a box, and the limousine is the exception that proves it.
 */
import type { VehicleKind } from '../../contracts/life';

export interface VehicleSpec {
  kind: VehicleKind;
  length: number;
  width: number;
  /** To the roof the hero can stand on. */
  height: number;
  /** Axles ahead of and behind the middle (m); a turn is steered by them. */
  front: number;
  rear: number;
  wheel: number;
  /** Cruising speed as a share of the road's. */
  pace: number;
  /** Pulls away at this (m/s²). */
  accel: number;
  /** Too big for the streets: keeps to the avenues, the Ring and the Edge Road. */
  wide: boolean;
  /** How hard it is to shove: 1 is a family car. */
  mass: number;
  /** Share of the moving traffic, and of the parked cars. */
  moving: number;
  parked: number;
  /** Pitch of its horn, as a strength for the `honk` cue. */
  horn: number;
}

const spec = (kind: VehicleKind, length: number, width: number, height: number, o: Partial<VehicleSpec> = {}): VehicleSpec => ({
  kind,
  length,
  width,
  height,
  front: length * 0.31,
  rear: length * 0.31,
  wheel: 0.34,
  pace: 1,
  accel: 2.6,
  wide: false,
  mass: 1,
  moving: 0,
  parked: 0,
  horn: 0.6,
  ...o,
});

/** By `VehicleKind`, in the order the traffic numbers them. */
export const SPECS: readonly VehicleSpec[] = [
  spec('hatchback', 3.2, 1.62, 1.5, { moving: 10, parked: 12 }),
  spec('sedan', 3.9, 1.68, 1.42, { moving: 9, parked: 10 }),
  spec('taxi', 3.9, 1.7, 1.46, { moving: 10, parked: 1.5, pace: 1.12, accel: 3.2 }),
  spec('van', 4.1, 1.8, 2.1, { moving: 6, parked: 6, mass: 1.5, wheel: 0.36 }),
  spec('pickup', 4.2, 1.76, 1.62, { moving: 4, parked: 5, mass: 1.3, wheel: 0.4 }),
  spec('bus', 8.6, 2.26, 2.95, { front: 2.75, rear: 2.55, moving: 5, wide: true, mass: 5, pace: 0.85, accel: 1.7, wheel: 0.46, horn: 1 }),
  spec('truck', 6.8, 2.16, 2.8, { front: 2.35, rear: 1.95, moving: 3.5, wide: true, mass: 4, pace: 0.88, accel: 1.8, wheel: 0.46, horn: 1 }),
  spec('pizza', 3.6, 1.72, 1.95, { moving: 3, parked: 1.2, pace: 1.2, accel: 3.4, mass: 1.2 }),
  spec('icecream', 4.1, 1.84, 2.2, { moving: 2.4, parked: 1.4, pace: 0.75, mass: 1.6, horn: 0.5 }),
  spec('garbage', 6.2, 2.16, 2.7, { front: 2.15, rear: 1.75, moving: 2, wide: true, mass: 4.5, pace: 0.7, accel: 1.6, wheel: 0.46, horn: 1 }),
  spec('limo', 10.8, 1.7, 1.42, { front: 4.35, rear: 4.05, moving: 1.6, wide: true, mass: 2.4, pace: 0.9, accel: 2 }),
  spec('hotdog', 4.3, 1.7, 1.75, { moving: 2, parked: 0.8, mass: 1.2 }),
  spec('tractor', 3.1, 1.72, 2.2, { front: 1.05, rear: 0.75, moving: 1.8, parked: 0.6, pace: 0.42, accel: 1.4, mass: 2, wheel: 0.62, horn: 0.8 }),
  spec('dnv', 3.6, 1.66, 1.5, { moving: 2.6, parked: 1.6, pace: 0.8, accel: 1.8 }),
  spec('scooter', 1.75, 0.72, 1.45, { front: 0.6, rear: 0.58, moving: 4, parked: 4, pace: 1.05, accel: 3.4, mass: 0.4, wheel: 0.26, horn: 0.35 }),
  // Not road traffic: they have their own courses, or are only ever hired.
  spec('boat', 6.4, 2.3, 1.5, { mass: 3 }),
  spec('blimp', 26, 8.4, 9, { mass: 50 }),
  spec('balloon', 1.5, 1.5, 1.3, { mass: 3 }),
];

export const KIND = Object.fromEntries(SPECS.map((s, i) => [s.kind, i])) as Record<VehicleKind, number>;
/** Kinds the road traffic is drawn from. */
export const ROAD_KINDS: readonly number[] = SPECS.flatMap((s, i) => (s.moving > 0 ? [i] : []));
