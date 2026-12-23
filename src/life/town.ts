/**
 * What the living systems all want to know about the town, worked out once per city whoever asks
 * first: the roads as they are driven, how high the paving is anywhere, and where the road is up.
 */
import type { CityLayout, DistrictId, Point2 } from '../contracts/city';
import type { Vec3 } from '../contracts/world';
import { mixSeed, mulberry32 } from '../core/rng';
import { GROUND_RADIUS, localToChart } from '../world/chart';
import { CURB_HEIGHT, CURB_WIDTH, ROAD_CLASSES, halfCarriageway } from '../world/layout/params';
import { buildRoads, lineAt, type RoadEdge, type Roads } from './traffic/roads';

/** Lawns and yards lie this much over the city ground, between the carriageway and the footways. */
export const YARD_Y = 0.03;
/** Half the planted strip down the middle of a boulevard (chart m). */
const MEDIAN = 1.75;

/** A place where the road is up: a stretch of kerb that is not for parking. */
export interface Works {
  edge: number;
  /** 1: the right-hand kerb seen along the stretch, −1: the other. */
  side: 1 | -1;
  /** From and to, along the stretch (chart m). */
  from: number;
  to: number;
}

export interface Town {
  roads: Roads;
  ground: Paving;
  works: Works[];
}

const CELL = 24;

/** How high the paving is: carriageway, footway, or the yards behind it. */
export class Paving {
  private readonly cells = new Map<number, number[]>();
  /** Segments of the centrelines: ends, half carriageway, where the footway ends, whether there is a planted strip. */
  private readonly seg: number[] = [];
  private readonly c = { x: 0, y: 0, z: 0 };

  constructor(roads: Roads) {
    for (const e of roads.edges) {
      const k = ROAD_CLASSES[e.cls];
      const half = halfCarriageway(k);
      const walk = half + CURB_WIDTH + k.sidewalkWidth;
      for (let i = 0; i + 1 < e.at.length; i++) {
        const id = this.seg.length;
        const ax = e.line[i * 2], az = e.line[i * 2 + 1], bx = e.line[i * 2 + 2], bz = e.line[i * 2 + 3];
        this.seg.push(ax, az, bx, bz, half, walk, k.medianWidth > 0 ? 1 : 0);
        for (let x = Math.floor((Math.min(ax, bx) - walk) / CELL); x <= Math.floor((Math.max(ax, bx) + walk) / CELL); x++) {
          for (let z = Math.floor((Math.min(az, bz) - walk) / CELL); z <= Math.floor((Math.max(az, bz) + walk) / CELL); z++) {
            const key = cellKey(x, z);
            const list = this.cells.get(key);
            if (list) list.push(id);
            else this.cells.set(key, [id]);
          }
        }
      }
    }
  }

  /** Metres over the city ground at a chart point. */
  over(x: number, z: number): number {
    const list = this.cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return YARD_Y;
    const s = this.seg;
    let walk = false;
    for (const i of list) {
      const ax = s[i], az = s[i + 1];
      const dx = s[i + 2] - ax, dz = s[i + 3] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (d < s[i + 4]) {
        // On somebody's carriageway, or among the flowers in the middle of it.
        if (s[i + 6] === 0 || d > MEDIAN) return 0;
        walk = true;
      } else if (d < s[i + 5]) walk = true;
    }
    return walk ? CURB_HEIGHT : YARD_Y;
  }

  /** The same for a planet-local point: the radius of the paving under it, inside the city. */
  radius(p: Readonly<Vec3>): number {
    localToChart(p.x, p.y, p.z, this.c);
    return GROUND_RADIUS + this.over(this.c.x, this.c.z);
  }
}

const cellKey = (x: number, z: number): number => (x + 2048) * 4096 + z + 2048;

/** Is a chart point inside a polygon? */
export function within(p: readonly Point2[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    if (p[i][1] > z !== p[j][1] > z && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) inside = !inside;
  }
  return inside;
}

export function districtAt(layout: CityLayout, x: number, z: number): DistrictId | null {
  for (const d of layout.districts) for (const p of d.polygons) if (within(p, x, z)) return d.id;
  return null;
}

/** Half a dozen holes in the road, on stretches with parking, well apart. */
function digUp(roads: Roads, seed: number): Works[] {
  const r = mulberry32(mixSeed(seed, 0xd161));
  const out: Works[] = [];
  const at: { x: number; z: number }[] = [];
  const c = { x: 0, z: 0 };
  const long = roads.edges.filter((e: RoadEdge) => e.to - e.from > 46 && (e.parkRight || e.parkLeft) && e.cls !== 'lane');
  for (let tries = 0; tries < 200 && out.length < 8 && long.length > 0; tries++) {
    const e = long[Math.floor(r() * long.length)];
    const from = e.from + 13 + r() * (e.to - e.from - 40);
    lineAt(e, from, c);
    if (at.some((q) => Math.hypot(q.x - c.x, q.z - c.z) < 120)) continue;
    at.push({ x: c.x, z: c.z });
    out.push({ edge: e.id, side: e.parkRight && (!e.parkLeft || r() < 0.5) ? 1 : -1, from, to: from + 12.5 });
  }
  return out;
}

interface Making {
  job: Generator<void, Town>;
  town: Town | null;
}
const towns = new WeakMap<CityLayout, Making>();

function* make(layout: CityLayout, seed: number): Generator<void, Town> {
  const roads = yield* buildRoads(layout.streets, seed);
  yield;
  const ground = new Paving(roads);
  yield;
  return { roads, ground, works: digUp(roads, seed) };
}

/** The town of a layout. Several may be working on it, a slice each; the work is done once. */
export function* townOf(layout: CityLayout, seed: number): Generator<void, Town> {
  let m = towns.get(layout);
  if (!m) towns.set(layout, (m = { job: make(layout, seed), town: null }));
  while (!m.town) {
    const step = m.job.next();
    if (step.done) m.town = step.value;
    else yield;
  }
  return m.town;
}
