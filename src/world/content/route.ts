/**
 * Routes through the city: polylines in chart metres along street centrelines, and the helpers that
 * turn them into planet-local points, directions and placements. Chart x may run past CIRCUMFERENCE
 * (a route that crosses the seam stays continuous): the chart map is periodic in x.
 */
import type { CityLayout, DistrictId, Point2, StreetLine } from '../../contracts/city';
import { STAND_HEIGHT } from '../../contracts/game';
import type { Vec3 } from '../../contracts/world';
import { chartToLocal, frameAt, newFrame, wrapX } from '../chart';
import type { Placement } from './types';

/** Corners of a route in chart metres, joined by straight legs. */
export type ChartRoute = Point2[];

/** A chart polyline with no leg longer than `step` (corners kept). */
export function densify(route: ChartRoute, step: number): Point2[] {
  const out: Point2[] = [];
  for (let i = 0; i + 1 < route.length; i++) {
    const [x0, z0] = route[i];
    const [x1, z1] = route[i + 1];
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / step));
    for (let k = 0; k < n; k++) out.push([x0 + ((x1 - x0) * k) / n, z0 + ((z1 - z0) * k) / n]);
  }
  if (route.length > 0) out.push([route[route.length - 1][0], route[route.length - 1][1]]);
  return out;
}

/** Chart points to planet-local points `height` metres above the ground. */
export function toLocal(points: readonly Point2[], height = 0): Vec3[] {
  return points.map(([x, z]) => chartToLocal(x, height, z, { x: 0, y: 0, z: 0 }));
}

/** Cumulative length (m) at each point of a planet-local polyline. */
export function cumulative(points: readonly Vec3[]): number[] {
  const out = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    out.push(out[i - 1] + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
  }
  return out;
}

/** Length of a chart polyline in chart metres. */
export function chartLength(route: readonly Point2[]): number {
  let l = 0;
  for (let i = 1; i < route.length; i++) l += Math.hypot(route[i][0] - route[i - 1][0], route[i][1] - route[i - 1][1]);
  return l;
}

/** The point `s` chart metres along a chart polyline, and the unit direction of the leg it is on. */
export function pointAlong(route: readonly Point2[], s: number): { x: number; z: number; dx: number; dz: number } {
  let rest = Math.max(0, s);
  for (let i = 0; i + 1 < route.length; i++) {
    const [x0, z0] = route[i];
    const [x1, z1] = route[i + 1];
    const l = Math.hypot(x1 - x0, z1 - z0);
    if (l < 1e-9) continue;
    if (rest <= l || i + 2 === route.length) {
      const f = Math.min(1, rest / l);
      return { x: x0 + (x1 - x0) * f, z: z0 + (z1 - z0) * f, dx: (x1 - x0) / l, dz: (z1 - z0) / l };
    }
    rest -= l;
  }
  const [x, z] = route[route.length - 1] ?? [0, 0];
  return { x, z, dx: 1, dz: 0 };
}

/** The planet-local unit vector for the chart direction (dx, dz) at chart (x, z). */
export function chartDirection(x: number, z: number, dx: number, dz: number, out: Vec3 = { x: 0, y: 0, z: 0 }): Vec3 {
  const f = frameAt(x, z, frame);
  out.x = f.east.x * dx + f.south.x * dz;
  out.y = f.east.y * dx + f.south.y * dz;
  out.z = f.east.z * dx + f.south.z * dz;
  const l = Math.hypot(out.x, out.y, out.z) || 1;
  out.x /= l;
  out.y /= l;
  out.z /= l;
  return out;
}
const frame = newFrame();

/** Standing on the city ground at chart (x, z), facing the chart direction (dx, dz). */
export function groundPlacement(x: number, z: number, dx: number, dz: number): Placement {
  return { position: chartToLocal(x, STAND_HEIGHT, z, { x: 0, y: 0, z: 0 }), heading: chartDirection(x, z, dx, dz) };
}

// ---------------------------------------------------------------------------------------------
// Reading the street plan from the layout

/** Every street's centreline x (north–south streets), sorted, once each. */
export function streetXs(layout: CityLayout): number[] {
  const xs = new Set<number>();
  for (const s of layout.streets) if (s.kind === 'street') xs.add(Math.round(s.points[0][0] * 100) / 100);
  return [...xs].sort((a, b) => a - b);
}

/** The avenues' centreline z, north to south. */
export function avenueZs(layout: CityLayout): number[] {
  return layout.streets
    .filter((s) => s.kind === 'avenue')
    .map((s) => s.points[0][1])
    .sort((a, b) => a - b);
}

/** The streets inside a district, west to east, as their centreline x. */
export function districtStreets(layout: CityLayout, id: DistrictId): number[] {
  const d = layout.districts.find((s) => s.id === id);
  if (!d) return [];
  // Half a metre of slack: the district's first street lies on its western boundary.
  return streetXs(layout).filter((x) => wrapX(x - d.x0 + 0.5) < d.x1 - d.x0);
}

export function districtSpan(layout: CityLayout, id: DistrictId): { x0: number; x1: number } {
  const d = layout.districts.find((s) => s.id === id);
  return d ? { x0: d.x0, x1: d.x1 } : { x0: 0, x1: 0 };
}

export function streetById(layout: CityLayout, id: string): StreetLine | undefined {
  return layout.streets.find((s) => s.id === id);
}

/** The width of the road at a street line, kerb to kerb (m); the avenue's when unknown. */
export function kerbWidth(layout: CityLayout, kind: StreetLine['kind']): number {
  return layout.streets.find((s) => s.kind === kind)?.width ?? 14.8;
}
