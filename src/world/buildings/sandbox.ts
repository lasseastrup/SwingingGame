/**
 * Helpers for the buildings' sandbox scenes (src/sandbox/scenes/buildings*.ts, city-standin.ts): the stand-in
 * layout with landmarks assigned (the real layout assigns its own), and cameras and a sun set up in the chart's
 * local frame, so a view of any district looks the same on the curved planet.
 */
import * as THREE from 'three';
import type { CityLayout, Lot } from '../../contracts/city';
import { mixSeed } from '../../core/rng';
import { buildStandInLayout } from '../placeholder';
import { chartToLocal, frameAt, newFrame } from '../chart';
import type { StandInLights } from '../../render/litMaterial';

/**
 * The stand-in layout (placeholder.ts) with landmarks on some of its lots: the Needle on the tallest downtown
 * lot nearest the central avenue, cranes along the harbour's northern edge (the stand-in's), water towers on
 * a few low old-town and harbour blocks.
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
  const edge = harbour.filter((l) => zOf(l) < -390).sort((a, b) => xOf(a) - xOf(b));
  for (let i = 0; i < edge.length; i += Math.max(1, Math.floor(edge.length / 4))) edge[i].landmark = 'crane';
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

/**
 * A denser stand-in: lots split across their street front (2 m apart, both halves keeping the front) until there
 * are `target` of them, widest first: the city of about 1,300 buildings the game will have (DESIGN §9.9), on
 * lots nearer real sizes. Only rectangular lots are split (the stand-in's all are).
 */
export function densify(layout: CityLayout, target: number): CityLayout {
  const lots = layout.lots.map((l) => ({ ...l, outline: l.outline.map((p) => [p[0], p[1]] as [number, number]) }));
  const front = (l: Lot) => {
    const a = l.outline[l.frontEdge];
    const b = l.outline[(l.frontEdge + 1) % 4];
    return Math.hypot(b[0] - a[0], b[1] - a[1]);
  };
  let next = lots.length;
  while (lots.length < target) {
    let best = -1;
    for (let i = 0; i < lots.length; i++) if (!lots[i].landmark && lots[i].outline.length === 4 && (best < 0 || front(lots[i]) > front(lots[best]))) best = i;
    if (best < 0 || front(lots[best]) < 18) break;
    const l = lots[best];
    const [[x0, z0], , [x1, z1]] = l.outline;
    const alongX = l.frontEdge === 0 || l.frontEdge === 2;
    const m = alongX ? (x0 + x1) / 2 : (z0 + z1) / 2;
    const rect = (a: number, b: number, c: number, d: number): [number, number][] => [[a, b], [c, b], [c, d], [a, d]];
    const A = alongX ? rect(x0, z0, m - 1, z1) : rect(x0, z0, x1, m - 1);
    const B = alongX ? rect(m + 1, z0, x1, z1) : rect(x0, m + 1, x1, z1);
    lots[best] = { ...l, outline: A, seed: mixSeed(l.seed, 1) };
    lots.push({ ...l, id: next++, outline: B, seed: mixSeed(l.seed, 2) });
  }
  lots.forEach((l, i) => (l.id = i));
  return { ...layout, lots };
}
