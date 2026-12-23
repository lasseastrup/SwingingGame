/**
 * Sparks for Free Swing (DESIGN §11): about 150 glowing pickups along good swing lines, on rooftops,
 * at the tops of landmarks, in the park and out in the countryside.
 *
 * - **Street** sparks hang over the Ring, the radials, the Edge Road and the streets at swing
 *   height, spread along all of them by length.
 * - **Roof** sparks sit just above a roof, one per sector of the city, so running across the
 *   rooftops (or landing on one) finds them.
 * - **Landmark** sparks crown the Needle (above its roof and above its spire's tip), the harbour's
 *   cranes and the water towers.
 * - **Park** sparks float over the park's lawns and its trees.
 * - **Countryside** sparks float over trees in the forest round the city, from the planet's tree
 *   anchors.
 *
 * Every spark is checked against the world (a 2 m sphere round it must be clear of buildings, trees
 * and the ground) and nudged or skipped if it is not. Ids are indices into the list, in the order
 * above; the countryside comes last, so a world without its trees (the Node tests) still gives every
 * other spark the same id.
 */
import type { CityLayout, Point2 } from '../../contracts/city';
import type { AnchorFeature, Vec3, WorldQuery } from '../../contracts/world';
import { newAnchorFeature, newGroundSample, newRayHit, newSphereContact } from '../../contracts/world';
import { Rng, mixSeed } from '../../core/rng';
import { chartToLocal, localToChart } from '../chart';
import { districtAt } from '../layout/index';
import { steps } from '../layout/polygon';
import { pointAlong } from './route';
import type { Spark, SparkKind } from './types';

export interface SparkSource {
  seed: number;
  layout: CityLayout;
  query: WorldQuery;
  /** The planet's countryside tree anchors (kind 'tree', outside the city), for the countryside sparks. */
  countryside?: readonly AnchorFeature[];
}

/** How many of each kind to aim for (about 150 in all). */
export const SPARK_TARGETS: Readonly<Record<SparkKind, number>> = Object.freeze({
  street: 66,
  roof: 42,
  landmark: 10,
  park: 12,
  countryside: 20,
});

/** A spark is collected when the hero's centre passes within this distance (m). */
export const SPARK_RADIUS = 3;
/** The space a spark keeps clear round itself (m). */
const CLEAR = 2;

interface Draft {
  kind: SparkKind;
  position: Vec3;
}

export function placeSparks(src: SparkSource): Spark[] {
  const drafts: Draft[] = [
    ...streetSparks(src),
    ...roofSparks(src),
    ...landmarkSparks(src),
    ...parkSparks(src),
    ...countrySparks(src),
  ];
  return drafts.map((d, id) => ({ id, position: d.position, kind: d.kind }));
}

const contacts = [newSphereContact()];
const hit = newRayHit();
const ground = newGroundSample();

/** Clear of everything solid, and above the ground or sea. */
function clear(query: WorldQuery, p: Vec3): boolean {
  if (query.collideSphere(p, CLEAR, contacts) > 0) return false;
  const g = query.groundAt(p, ground);
  return Math.hypot(p.x, p.y, p.z) - g.radius > CLEAR;
}

/** The first of the candidate chart points (x, height, z) that is clear, or null. */
function firstClear(query: WorldQuery, tries: [number, number, number][]): Vec3 | null {
  for (const [x, h, z] of tries) {
    const p = chartToLocal(x, h, z, { x: 0, y: 0, z: 0 });
    if (clear(query, p)) return p;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------

function streetSparks({ seed, layout, query }: SparkSource): Draft[] {
  const rng = new Rng(mixSeed(seed, 0x5a4c1));
  const out: Draft[] = [];
  // Every street line, end to end, as one long walk: sparks every `step` of it, each nudged a
  // little along and across its street.
  const lines = layout.streets.map((l) => (l.closed ? [...l.points, l.points[0]] : l.points));
  const lengths = lines.map((pts) => {
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    return len;
  });
  const total = lengths.reduce((a, b) => a + b, 0);
  const step = total / SPARK_TARGETS.street;
  let walked = rng.range(0, step);
  for (let i = 0; i < lines.length; i++) {
    for (; walked < lengths[i]; walked += step) {
      const p = pointAlong(lines[i], Math.min(lengths[i], Math.max(0, walked + rng.range(-step * 0.2, step * 0.2))));
      const h = lowDistrict(layout, p.x, p.z) ? rng.range(7, 11) : rng.range(10, 20);
      const off = rng.range(-3, 3);
      // Left of travel in the chart is (dz, −dx).
      const q = firstClear(query, [
        [p.x + p.dz * off, h, p.z - p.dx * off],
        [p.x, h - 3, p.z],
        [p.x, h + 4, p.z],
      ]);
      if (q) out.push({ kind: 'street', position: q });
    }
    walked -= lengths[i];
  }
  return out;
}

/** The old town and the harbour build low: sparks there hang lower. */
function lowDistrict(layout: CityLayout, x: number, z: number): boolean {
  const d = districtAt(layout, x, z);
  return d === 'oldtown' || d === 'harbour';
}

function centroid(outline: readonly Point2[]): Point2 {
  let x = 0;
  let z = 0;
  for (const p of outline) {
    x += p[0];
    z += p[1];
  }
  return [x / outline.length, z / outline.length];
}

/**
 * The roof straight below chart (x, z): the top of whatever a ray from high above meets, or null. The middle of a
 * roof is where its two triangles meet, and a ray down that seam may slip through it or not, by a rounding error:
 * so it looks a few centimetres beside.
 */
export function roofAt(query: WorldQuery, x: number, z: number): { point: Vec3; height: number } | null {
  const top = chartToLocal(x + 0.043, 320, z + 0.017, { x: 0, y: 0, z: 0 });
  const r = Math.hypot(top.x, top.y, top.z);
  const down = { x: -top.x / r, y: -top.y / r, z: -top.z / r };
  if (!query.raycast(top, down, 330, hit) || hit.surface !== 'roof') return null;
  const c = localToChart(hit.point.x, hit.point.y, hit.point.z, { x: 0, y: 0, z: 0 });
  return { point: { ...hit.point }, height: c.y };
}

function roofSparks({ seed, layout, query }: SparkSource): Draft[] {
  const rng = new Rng(mixSeed(seed, 0x2007));
  const n = SPARK_TARGETS.roof;
  // Sectors of the city: lots in order round the centre, in n runs of about equal count.
  const centres = layout.lots.filter((l) => !l.landmark).map((l) => centroid(l.outline));
  centres.sort((a, b) => steps(Math.atan2(a[1], a[0])) - steps(Math.atan2(b[1], b[0])));
  const bins: Point2[][] = Array.from({ length: n }, (_, k) => centres.slice(Math.floor((k * centres.length) / n), Math.floor(((k + 1) * centres.length) / n)));
  const out: Draft[] = [];
  for (const bin of bins) {
    // Up to three tries per stretch: a lot whose centre is open sky (a courtyard) has no roof.
    for (let t = 0; t < 3 && bin.length > 0; t++) {
      const [x, z] = bin[rng.int(0, bin.length - 1)];
      const roof = roofAt(query, x, z);
      if (!roof) continue;
      const p = firstClear(query, [
        [x, roof.height + 1.8, z],
        [x, roof.height + 3, z],
      ]);
      if (p) {
        out.push({ kind: 'roof', position: p });
        break;
      }
    }
  }
  return out;
}

function landmarkSparks({ layout, query }: SparkSource): Draft[] {
  const out: Draft[] = [];
  const near = Array.from({ length: 96 }, newAnchorFeature);
  for (const lot of layout.lots) {
    if (!lot.landmark || out.length >= SPARK_TARGETS.landmark) continue;
    const [x, z] = centroid(lot.outline);
    if (lot.landmark === 'needle') {
      // Above the spire's tip, and on the roof at its foot.
      let tip: Vec3 | null = null;
      const n = query.anchorFeaturesNear(chartToLocal(x, 180, z, { x: 0, y: 0, z: 0 }), 60, near);
      for (let i = 0; i < n; i++) if (near[i].kind === 'spire') tip = near[i].position;
      if (tip) {
        const c = localToChart(tip.x, tip.y, tip.z, { x: 0, y: 0, z: 0 });
        const p = firstClear(query, [
          [c.x, c.y + 3, c.z],
          [c.x, c.y + 4.5, c.z],
        ]);
        if (p) out.push({ kind: 'landmark', position: p });
      }
      const roof = roofAt(query, x + 9, z + 9);
      if (roof) {
        const p = firstClear(query, [[x + 9, roof.height + 1.8, z + 9]]);
        if (p) out.push({ kind: 'landmark', position: p });
      }
      continue;
    }
    // Cranes and water towers: just above their highest anchor (a crane's tower top, a tank's rim).
    const n = query.anchorFeaturesNear(chartToLocal(x, 30, z, { x: 0, y: 0, z: 0 }), 45, near);
    let top: Vec3 | null = null;
    let topH = -Infinity;
    for (let i = 0; i < n; i++) {
      const a = near[i];
      if (a.kind !== 'crane' && a.kind !== 'other') continue;
      const c = localToChart(a.position.x, a.position.y, a.position.z, { x: 0, y: 0, z: 0 });
      if (c.y > topH) {
        topH = c.y;
        top = a.position;
      }
    }
    if (!top) continue;
    const c = localToChart(top.x, top.y, top.z, { x: 0, y: 0, z: 0 });
    const p = firstClear(query, [
      [c.x, c.y + 3, c.z],
      [c.x, c.y + 5, c.z],
    ]);
    if (p) out.push({ kind: 'landmark', position: p });
  }
  return out;
}

function parkSparks({ seed, layout, query }: SparkSource): Draft[] {
  const rng = new Rng(mixSeed(seed, 0x9a4c));
  const out: Draft[] = [];
  const parks = layout.parks.filter((p) => p.length >= 3);
  if (parks.length === 0) return out;
  for (let k = 0; k < SPARK_TARGETS.park * 4 && out.length < SPARK_TARGETS.park; k++) {
    const poly = parks[k % parks.length];
    const xs = poly.map((p) => p[0]);
    const zs = poly.map((p) => p[1]);
    const x = rng.range(Math.min(...xs) + 8, Math.max(...xs) - 8);
    const z = rng.range(Math.min(...zs) + 8, Math.max(...zs) - 8);
    if (!inside(poly, x, z)) continue;
    const p = firstClear(query, [
      [x, rng.range(4, 9), z],
      [x, 14, z],
    ]);
    // Keep them apart: one spark per patch of lawn.
    if (p && out.every((o) => Math.hypot(o.position.x - p.x, o.position.y - p.y, o.position.z - p.z) > 40)) out.push({ kind: 'park', position: p });
  }
  return out;
}

function inside(poly: readonly Point2[], x: number, z: number): boolean {
  let s = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) s = !s;
  }
  return s;
}

function countrySparks({ seed, layout, query, countryside }: SparkSource): Draft[] {
  if (!countryside || countryside.length === 0) return [];
  const rng = new Rng(mixSeed(seed, 0xc0de));
  const n = SPARK_TARGETS.countryside;
  // Trees in the forest round the city (within about 350 m of its edge), by their direction from
  // the centre, one spark per sector where there is a tree.
  const outline = layout.outline;
  const reach = Math.max(...outline.map(([x, z]) => Math.hypot(x, z))) + 350;
  const bins: AnchorFeature[][] = Array.from({ length: n }, () => []);
  for (const a of countryside) {
    if (a.kind !== 'tree') continue;
    const c = localToChart(a.position.x, a.position.y, a.position.z, { x: 0, y: 0, z: 0 });
    if (!(Math.hypot(c.x, c.z) < reach)) continue;
    const t = (Math.atan2(c.z, c.x) + Math.PI) / (2 * Math.PI);
    bins[Math.min(n - 1, Math.floor(t * n))].push(a);
  }
  const out: Draft[] = [];
  for (const bin of bins) {
    if (bin.length === 0) continue;
    const a = bin[rng.int(0, bin.length - 1)];
    const r = Math.hypot(a.position.x, a.position.y, a.position.z);
    for (const lift of [4, 6, 9]) {
      const p = { x: a.position.x * (1 + lift / r), y: a.position.y * (1 + lift / r), z: a.position.z * (1 + lift / r) };
      if (clear(query, p)) {
        out.push({ kind: 'countryside', position: p });
        break;
      }
    }
  }
  return out;
}
