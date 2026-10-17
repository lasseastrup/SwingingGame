/**
 * Helpers for the buildings' sandbox scenes (src/sandbox/scenes/buildings*.ts, city-standin.ts): the stand-in
 * layout with landmarks assigned (the real layout assigns its own), and cameras and a sun set up in the chart's
 * local frame, so a view of any district looks the same on the curved planet.
 */
import * as THREE from 'three';
import type { CityLayout, Lot } from '../../contracts/city';
import { buildStandInLayout } from '../placeholder';
import { chartToLocal, frameAt, newFrame } from '../chart';
import type { StandInLights } from '../../render/litMaterial';

/**
 * The stand-in layout (placeholder.ts) with landmarks on some of its lots: the Needle on the tallest downtown
 * lot nearest the equator, cranes along the harbour's southern edge, water towers on a few low old-town and
 * harbour blocks.
 */
export function standInWithLandmarks(seed = 1): CityLayout {
  const layout = buildStandInLayout(seed);
  const lots = layout.lots.map((l) => ({ ...l }));
  const zOf = (l: Lot) => l.outline.reduce((s, p) => s + p[1], 0) / l.outline.length;
  const xOf = (l: Lot) => l.outline.reduce((s, p) => s + p[0], 0) / l.outline.length;
  const downtown = lots.filter((l) => l.district === 'downtown');
  downtown.sort((a, b) => b.storeys[1] - a.storeys[1] || Math.abs(zOf(a)) - Math.abs(zOf(b)));
  if (downtown[0]) downtown[0].landmark = 'needle';
  const harbour = lots.filter((l) => l.district === 'harbour');
  const south = harbour.filter((l) => zOf(l) > 160).sort((a, b) => xOf(a) - xOf(b));
  for (let i = 0; i < south.length; i += Math.max(1, Math.floor(south.length / 4))) south[i].landmark = 'crane';
  const low = lots.filter((l) => (l.district === 'oldtown' || l.district === 'harbour') && !l.landmark && l.storeys[1] <= 7);
  for (let i = 3; i < low.length; i += 14) low[i].landmark = 'waterTower';
  return { ...layout, lots };
}

/** A planet-local point from chart (x, z) and a height above the ground. */
export function chartPoint(x: number, y: number, z: number): THREE.Vector3 {
  return chartToLocal(x, y, z, new THREE.Vector3());
}

/** The local up at chart (x, z). */
export function upAt(x: number, z: number): THREE.Vector3 {
  const f = frameAt(x, z, newFrame());
  return new THREE.Vector3(f.up.x, f.up.y, f.up.z);
}

/** Aim the stand-in sun from the given local direction (east, up, south) at chart (x, z): an afternoon light by default. */
export function sunAt(lights: StandInLights, x: number, z: number, east = -0.45, up = 0.62, south = 0.55): void {
  const f = frameAt(x, z, newFrame());
  const d = new THREE.Vector3(
    f.east.x * east + f.up.x * up + f.south.x * south,
    f.east.y * east + f.up.y * up + f.south.y * south,
    f.east.z * east + f.up.z * up + f.south.z * south,
  );
  lights.setSun(d);
}
