/** Every vehicle's model, by kind; some kinds come in more than one version. */
import type { BufferGeometry } from 'three';
import type { VehicleKind } from '../../../contracts/life';
import { Toy } from '../../kit/toy';
import { boat } from './boat';
import { dnv, hatchback, limo, sedan, taxi } from './cars';
import { bus, garbage, truck } from './heavy';
import { foamArms, hotdog, pickup, scooter, tractor } from './odd';
import { icecream, pizza, tradesman } from './vans';

type Model = (t: Toy) => void;

/** The road's vehicles and the harbour's; the blimp and the balloons are built by the sky. */
const MODELS: Partial<Record<VehicleKind, readonly Model[]>> = {
  hatchback: [hatchback],
  sedan: [sedan],
  taxi: [taxi],
  van: [tradesman],
  pickup: [(t) => pickup(t, 'none'), (t) => pickup(t, 'sofa'), (t) => pickup(t, 'melons'), (t) => pickup(t, 'pickup')],
  bus: [bus],
  truck: [truck],
  pizza: [pizza],
  icecream: [icecream],
  garbage: [garbage],
  limo: [limo],
  hotdog: [hotdog],
  tractor: [tractor],
  dnv: [dnv],
  // The first is a parked one.
  scooter: [(t) => scooter(t, 'none'), (t) => scooter(t, 'rider'), (t) => scooter(t, 'noodles')],
  boat: [boat],
};

/** How many versions a kind comes in (0: not one of the traffic's). */
export const versionsOf = (kind: VehicleKind): number => MODELS[kind]?.length ?? 0;

/** The model of a kind, at a detail (0 close up … 2 down the road). */
export function vehicleGeometry(kind: VehicleKind, detail: number, version = 0): BufferGeometry {
  const t = new Toy(detail);
  const all = MODELS[kind];
  if (!all) throw new Error(`no model of a ${kind} here`);
  all[version % all.length](t);
  return t.finish();
}

export function armsGeometry(detail: number): BufferGeometry {
  const t = new Toy(detail);
  t.shadeTop = 0.01;
  foamArms(t);
  return t.finish();
}
