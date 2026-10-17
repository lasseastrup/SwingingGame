/**
 * Paving the road generator does not make, built flat in chart metres so it goes through the same
 * subdivision, bending and chunking as the roads (`chunks.ts`):
 *
 * - **The park's lawns and paths** (DESIGN §9.4): each half of the park (the central avenue runs
 *   through it) is a lawn crossed by paths along both diagonals and down the middle, which meet
 *   the footways at the corners and halfway along. Lawn and paths lie in one plane and do not
 *   overlap (the lawn is cut by the paths), so they cannot fight in depth however far away.
 * - **The boulevard's planted median**: a kerbed planter 3.5 m wide down the middle of every
 *   stretch between junctions, stopping short of each junction's stop line.
 *
 * Both also hand back where trees can go.
 */
import type { Point2 } from '../../contracts/city';
import type { CityPlan } from '../layout/index';
import { clearLot } from '../layout/clearance';
import { area, centroid, clipHalfPlane, insetConvex, tileConvex, type Polygon } from '../layout/polygon';
import type { ExtraPiece } from './chunks';
import type { FlatMesh } from './refine';
import { segmentOf } from './flat';

/** Height of the park's lawn and paths above the city ground (the footways are 0.15 m). */
export const LAWN_Y = 0.03;
/** Path width, m. */
export const PATH_WIDTH = 3;

export interface ParkGeometry {
  /** Lawn pieces (between the paths), chart metres. */
  lawns: Polygon[];
  /** The paths, as polygons. */
  paths: Polygon[];
}

export interface MedianStrip {
  /** Centreline ends of the planter, chart metres. */
  a: Point2;
  b: Point2;
  /** Unit vector from a to b. */
  dir: Point2;
  /** Half the planted width (the grass), m. */
  halfWidth: number;
}

/** Median planter dimensions: its kerbs' outer faces sit this far either side of the centreline. */
export const MEDIAN_HALF_WIDTH = 1.75;
const MEDIAN_KERB = 0.2;
const MEDIAN_HEIGHT = 0.15;
/** How far the planter stops short of each end of its stretch of road (clear of the stop line). */
const MEDIAN_SETBACK = 3.5;

export function buildParkPieces(city: CityPlan): { pieces: ExtraPiece[]; parks: ParkGeometry[] } {
  const pieces: ExtraPiece[] = [];
  const parks: ParkGeometry[] = [];
  for (const park of city.parks) {
    // The lawn reaches (almost) the footways, with its corners cut where the footway rounds a kerb
    // corner, so it never lies under the paving.
    const inset = insetConvex(park.lawn, 0.1);
    const cleared = inset.length ? clearLot(city.paving, inset, 0, 0.05) : null;
    const lawn = cleared ? cleared.outline : park.polygon;
    const geometry = parkPaths(lawn, park.polygon);
    const [cx, cz] = centroid(lawn);
    // In tiles of a few hundred square metres: re-meshing is quadratic in a piece's size.
    for (const poly of geometry.lawns) {
      for (const tile of tileConvex(poly, 900)) pieces.push({ cx, cz, material: 'grass', mesh: flatConvex(tile, LAWN_Y), remesh: true });
    }
    for (const poly of geometry.paths) {
      for (const tile of tileConvex(poly, 900)) pieces.push({ cx, cz, material: 'concrete', mesh: flatConvex(tile, LAWN_Y), remesh: true });
    }
    parks.push(geometry);
  }
  return { pieces, parks };
}

/**
 * Paths across a lawn: both diagonals of the park, and one across its middle from avenue to avenue.
 * All three cross at the centre. Every piece is convex, cut from the lawn with half-planes, and no
 * two overlap: the lawn is cut away round each path, the second diagonal is cut away round the
 * first, and the cross path round both.
 */
function parkPaths(lawn: Polygon, frame: Polygon): ParkGeometry {
  const xs = frame.map((p) => p[0]);
  const zs = frame.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const c: Point2 = [(x0 + x1) / 2, (z0 + z1) / 2];
  // Each path as a unit direction through the centre.
  const dirs: Point2[] = [
    unit([x1 - x0, z1 - z0]),
    unit([x1 - x0, z0 - z1]),
    [0, 1],
  ];
  const half = PATH_WIDTH / 2;
  // Signed distance from path k's centreline (positive on the side its normal points to).
  const normal = (d: Point2): Point2 => [-d[1], d[0]];
  const clipSide = (poly: Polygon, k: number, side: number, offset: number): Polygon => {
    const [nx, nz] = normal(dirs[k]);
    return clipHalfPlane(poly, nx * side, nz * side, (nx * c[0] + nz * c[1]) * side + offset);
  };

  // Lawn: the six sectors between the paths' rays, each kept clear of every path's strip.
  const rays = dirs.flatMap((d, k) => [
    { k, a: Math.atan2(d[1], d[0]) },
    { k, a: Math.atan2(-d[1], -d[0]) },
  ]);
  rays.sort((p, q) => p.a - q.a);
  const lawns: Polygon[] = [];
  for (let r = 0; r < rays.length; r++) {
    const a = rays[r].a;
    let b = rays[(r + 1) % rays.length].a;
    if (b <= a) b += Math.PI * 2;
    const mid: Point2 = [Math.cos((a + b) / 2), Math.sin((a + b) / 2)];
    let poly = lawn;
    for (let k = 0; k < dirs.length; k++) {
      const [nx, nz] = normal(dirs[k]);
      poly = clipSide(poly, k, Math.sign(nx * mid[0] + nz * mid[1]) || 1, half);
      if (poly.length < 3) break;
    }
    if (poly.length >= 3 && area(poly) > 1) lawns.push(poly);
  }

  // Paths: the first whole, the second either side of the first, the third either side of both.
  const strip = (k: number): Polygon => clipSide(clipSide(lawn, k, 1, -half), k, -1, -half);
  const paths: Polygon[] = [strip(0)];
  for (const side of [1, -1]) paths.push(clipSide(strip(1), 0, side, half));
  for (const end of [1, -1]) {
    // Each half of the cross path, beyond both diagonals' strips, on the side it runs to.
    const towards: Point2 = [dirs[2][0] * end, dirs[2][1] * end];
    let poly = strip(2);
    for (const k of [0, 1]) {
      const [nx, nz] = normal(dirs[k]);
      poly = clipSide(poly, k, Math.sign(nx * towards[0] + nz * towards[1]) || 1, half);
    }
    paths.push(poly);
  }
  return { lawns, paths: paths.filter((p) => p.length >= 3 && area(p) > 1) };
}

function unit(v: Point2): Point2 {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
}

/** A convex polygon as a flat fan at height y, facing up. */
function flatConvex(poly: Polygon, y: number): FlatMesh {
  const positions: number[] = [];
  for (const [x, z] of poly) positions.push(x, y, z);
  const indices: number[] = [];
  // Positive shoelace in (x, z) is anticlockwise there, which faces down: wind the other way.
  for (let i = 1; i + 1 < poly.length; i++) indices.push(0, i + 1, i);
  return { positions, indices };
}

export function buildMedianPieces(city: CityPlan): { pieces: ExtraPiece[]; medians: MedianStrip[] } {
  const pieces: ExtraPiece[] = [];
  const medians: MedianStrip[] = [];
  for (const piece of city.flat.pieces) {
    if (!piece.kept || piece.kind !== 'edge' || !piece.splineId) continue;
    if (city.network.records.get(piece.splineId)?.kind !== 'boulevard') continue;
    const seg = segmentOf(city.flat, piece);
    if (!seg) continue;
    const frames = seg.segment.frames;
    const first = frames[0].position;
    const last = frames[frames.length - 1].position;
    const ax = first.x + seg.dx, az = first.z + seg.dz;
    const bx = last.x + seg.dx, bz = last.z + seg.dz;
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 2 * MEDIAN_SETBACK + 4) continue;
    const dx = (bx - ax) / len, dz = (bz - az) / len;
    const a: Point2 = [ax + dx * MEDIAN_SETBACK, az + dz * MEDIAN_SETBACK];
    const b: Point2 = [bx - dx * MEDIAN_SETBACK, bz - dz * MEDIAN_SETBACK];
    const { grass, kerb } = planter(a, b, [dx, dz]);
    const cx = (a[0] + b[0]) / 2, cz = (a[1] + b[1]) / 2;
    pieces.push({ cx, cz, material: 'grass', mesh: grass }, { cx, cz, material: 'concrete', mesh: kerb });
    medians.push({ a, b, dir: [dx, dz], halfWidth: MEDIAN_HALF_WIDTH - MEDIAN_KERB });
  }
  return { pieces, medians };
}

/** The planter: grass on top, a kerb round it (top lip, outer faces, the two end faces). */
function planter(a: Point2, b: Point2, dir: Point2): { grass: FlatMesh; kerb: FlatMesh } {
  // Right of travel in the chart (x east, z south): (−dz, dx) is to the right of (dx, dz).
  const rx = -dir[1], rz = dir[0];
  const at = (p: Point2, lateral: number, y: number): [number, number, number] => [p[0] + rx * lateral, y, p[1] + rz * lateral];
  const outer = MEDIAN_HALF_WIDTH;
  const inner = MEDIAN_HALF_WIDTH - MEDIAN_KERB;
  const top = MEDIAN_HEIGHT;
  const foot = -0.02;
  const grass: FlatMesh = { positions: [], indices: [] };
  const kerb: FlatMesh = { positions: [], indices: [] };
  quad(grass, at(a, -inner, top), at(a, inner, top), at(b, inner, top), at(b, -inner, top), [0, 1, 0]);
  for (const side of [-1, 1]) {
    quad(kerb, at(a, side * inner, top), at(a, side * outer, top), at(b, side * outer, top), at(b, side * inner, top), [0, 1, 0]);
    quad(kerb, at(a, side * outer, foot), at(a, side * outer, top), at(b, side * outer, top), at(b, side * outer, foot), [rx * side, 0, rz * side]);
  }
  for (const [p, sign] of [
    [a, -1],
    [b, 1],
  ] as [Point2, number][]) {
    quad(kerb, at(p, -outer, foot), at(p, outer, foot), at(p, outer, top), at(p, -outer, top), [dir[0] * sign, 0, dir[1] * sign]);
  }
  return { grass, kerb };
}

/** A quad as two triangles back to back (so refinement grids it), wound to face `facing`. */
function quad(m: FlatMesh, p0: number[], p1: number[], p2: number[], p3: number[], facing: number[]): void {
  const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
  const vx = p3[0] - p0[0], vy = p3[1] - p0[1], vz = p3[2] - p0[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const flip = nx * facing[0] + ny * facing[1] + nz * facing[2] < 0;
  const base = m.positions.length / 3;
  m.positions.push(...p0, ...p1, ...p2, ...p3);
  const [a, b, c, d] = flip ? [base, base + 3, base + 2, base + 1] : [base, base + 1, base + 2, base + 3];
  // (a, b, d) then (b, c, d): the order `GeoBuilder.quad` uses, which `refineMesh` recognises.
  m.indices.push(a, b, d, b, c, d);
}

