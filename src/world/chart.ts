/**
 * The city chart: the flat plane the city is laid out on, and the map that puts it on the planet
 * (DESIGN §9.2, §15.3).
 *
 * **Chart coordinates** are metres. The origin is the city's centre; x runs east and z runs *south*
 * there, so that (x, y, z) is right-handed like Three.js; y is height above the city ground. A flat
 * layout drawn the usual Three.js way (XZ ground plane, Y up) is already in chart coordinates.
 *
 * **Planet-local coordinates** are metres with the origin at the planet's centre and +Y through the
 * north pole. The equator is the XZ plane, and longitude 0 is +X; east at longitude λ is
 * (−sin λ, 0, −cos λ).
 *
 * The map is a stereographic projection centred on the city. It is conformal: shapes are kept, and
 * lengths scale the same way in every direction, by `scaleAt` (1.03 at the centre, 1 about 250 m out,
 * 0.9 at the city's edge). Height scales by the same factor, so at the ground the map is a similarity
 * and a block on the edge of town is a slightly smaller copy of its chart outline. Above the ground,
 * horizontal lengths also grow by (R + h) / R: a vertical wall in the chart becomes a wall along the
 * planet's radius. Nothing wraps: the chart covers the city's side of the planet, and is only ever
 * used within a kilometre or so of its centre.
 *
 * Closed forms used throughout: with (u, v) = (x, z) / (2·R·K) and q = u² + v², the unit direction is
 * n = (2u·E + 2v·S + (1 − q)·C) / (1 + q) for the centre C and the axes E, S there, and the scale is
 * 1 / (K·(1 + q)). The other way, 1 + q = 2 / (1 + n·C).
 */

/** Radius of the city ground, in metres. */
export const GROUND_RADIUS = 700;

/** Latitude and longitude (radians) of the city's centre, the chart's origin (DESIGN §9.2). */
export const CITY_LATITUDE = (21 * Math.PI) / 180;
export const CITY_LONGITUDE = (-72 * Math.PI) / 180;

/**
 * Sphere metres per chart metre at the centre is 1 / CHART_K. Below 1, so the scale is exactly 1 on
 * a circle about 250 m out and the city's extremes are as far either side of it as they can be.
 */
export const CHART_K = 0.968;

/** Anything with x, y and z: a Three.js Vector3 works, so does a plain object. */
export interface Vec3Like {
  x: number;
  y: number;
  z: number;
}

/** An orthonormal frame at a point: the chart's axes as planet-local directions. */
export interface LocalFrame {
  east: Vec3Like;
  up: Vec3Like;
  south: Vec3Like;
}

const R = GROUND_RADIUS;
/** Chart metres per unit of (u, v). */
const D = 2 * R * CHART_K;

const cosLat = Math.cos(CITY_LATITUDE);
const sinLat = Math.sin(CITY_LATITUDE);
const cosLon = Math.cos(CITY_LONGITUDE);
const sinLon = Math.sin(CITY_LONGITUDE);

/** The city's centre and the chart's east and south there, as planet-local unit vectors. */
export const CITY_CENTRE: Readonly<Vec3Like> = Object.freeze({ x: cosLat * cosLon, y: sinLat, z: -cosLat * sinLon });
export const CITY_EAST: Readonly<Vec3Like> = Object.freeze({ x: -sinLon, y: 0, z: -cosLon });
export const CITY_SOUTH: Readonly<Vec3Like> = Object.freeze({ x: sinLat * cosLon, y: -cosLat, z: -sinLat * sinLon });

const C = CITY_CENTRE;
const E = CITY_EAST;
const S = CITY_SOUTH;

/** Sphere metres per chart metre at chart (x, z). The same along x, along z and up. */
export function scaleAt(x: number, z: number): number {
  const u = x / D;
  const v = z / D;
  return 1 / (CHART_K * (1 + u * u + v * v));
}

/** Angle (radians) between the planet-local direction of chart (x, z) and the city's centre. */
export function arcFromCentre(x: number, z: number): number {
  return 2 * Math.atan(Math.hypot(x, z) / D);
}

/** Chart (x, y, z) → planet-local metres. Writes into `out` and returns it. */
export function chartToLocal<T extends Vec3Like>(x: number, y: number, z: number, out: T): T {
  const u = x / D;
  const v = z / D;
  const q = u * u + v * v;
  const inv = 1 / (1 + q);
  const r = R + y / (CHART_K * (1 + q));
  const a = 2 * u * inv;
  const b = 2 * v * inv;
  const c = (1 - q) * inv;
  out.x = r * (a * E.x + b * S.x + c * C.x);
  out.y = r * (a * E.y + b * S.y + c * C.y);
  out.z = r * (a * E.z + b * S.z + c * C.z);
  return out;
}

/**
 * Planet-local metres → chart (x, y, z). Writes into `out` and returns it. Undefined at the point
 * opposite the city, which is as far from anything the chart is used for as the planet allows.
 */
export function localToChart<T extends Vec3Like>(px: number, py: number, pz: number, out: T): T {
  const r = Math.sqrt(px * px + py * py + pz * pz);
  const nc = (px * C.x + py * C.y + pz * C.z) / r;
  const k = D / (r * (1 + nc));
  out.x = (px * E.x + py * E.y + pz * E.z) * k;
  out.z = (px * S.x + py * S.y + pz * S.z) * k;
  // The scale is 1 / (K·(1 + q)) and 1 + q = 2 / (1 + n·C).
  out.y = ((r - R) * 2 * CHART_K) / (1 + nc);
  return out;
}

/** The chart's axes at chart (x, z) as planet-local unit vectors. Writes into `out`. */
export function frameAt(x: number, z: number, out: LocalFrame): LocalFrame {
  const u = x / D;
  const v = z / D;
  const q = u * u + v * v;
  const inv = 1 / (1 + q);
  // ∂n/∂u and ∂n/∂v, each divided by their common length 2 / (1 + q).
  const ee = (1 - u * u + v * v) * inv;
  const es = -2 * u * v * inv;
  const ec = -2 * u * inv;
  const se = es;
  const ss = (1 + u * u - v * v) * inv;
  const sc = -2 * v * inv;
  const a = 2 * u * inv;
  const b = 2 * v * inv;
  const c = (1 - q) * inv;
  set(out.east, ee * E.x + es * S.x + ec * C.x, ee * E.y + es * S.y + ec * C.y, ee * E.z + es * S.z + ec * C.z);
  set(out.south, se * E.x + ss * S.x + sc * C.x, se * E.y + ss * S.y + sc * C.y, se * E.z + ss * S.z + sc * C.z);
  set(out.up, a * E.x + b * S.x + c * C.x, a * E.y + b * S.y + c * C.y, a * E.z + b * S.z + c * C.z);
  return out;
}

/** A frame with fresh vectors, for callers that keep one around. */
export function newFrame(): LocalFrame {
  return { east: { x: 0, y: 0, z: 0 }, up: { x: 0, y: 0, z: 0 }, south: { x: 0, y: 0, z: 0 } };
}

/**
 * A rigid placement for something built in its own flat local frame (a building, a prop): the
 * column-major 4×4 matrix that takes local (u, h, v) metres (u east, h up, v south) to planet-local
 * metres, with the local origin on the ground at chart (x, z) and lowered by `sink` metres.
 * Usable as `new Matrix4().fromArray(placementMatrix(...))`.
 */
export function placementMatrix(x: number, z: number, sink = 0, out: number[] = new Array(16)): number[] {
  const f = frameAt(x, z, newFrame());
  const o = chartToLocal(x, 0, z, { x: 0, y: 0, z: 0 });
  o.x -= f.up.x * sink;
  o.y -= f.up.y * sink;
  o.z -= f.up.z * sink;
  out[0] = f.east.x; out[1] = f.east.y; out[2] = f.east.z; out[3] = 0;
  out[4] = f.up.x; out[5] = f.up.y; out[6] = f.up.z; out[7] = 0;
  out[8] = f.south.x; out[9] = f.south.y; out[10] = f.south.z; out[11] = 0;
  out[12] = o.x; out[13] = o.y; out[14] = o.z; out[15] = 1;
  return out;
}

/**
 * Chart point (x, z) → (u, v) metres in the flat tangent frame of a rigid placement at chart
 * (cx, cz): u east, v south, measured on the tangent plane at the placement's origin. This is how a
 * lot outline in chart metres becomes a footprint in a building's own metres. Returns [u, v].
 */
export function chartToTangent(x: number, z: number, cx: number, cz: number): [number, number] {
  const f = frameAt(cx, cz, newFrame());
  const o = chartToLocal(cx, 0, cz, { x: 0, y: 0, z: 0 });
  const p = chartToLocal(x, 0, z, { x: 0, y: 0, z: 0 });
  // Project the point on the sphere along the radial line onto the tangent plane at o, so a
  // footprint vertex stands exactly over its lot corner.
  const r = Math.hypot(p.x, p.y, p.z);
  const nx = p.x / r, ny = p.y / r, nz = p.z / r;
  const k = R / (nx * f.up.x + ny * f.up.y + nz * f.up.z);
  const qx = nx * k - o.x, qy = ny * k - o.y, qz = nz * k - o.z;
  return [qx * f.east.x + qy * f.east.y + qz * f.east.z, qx * f.south.x + qy * f.south.y + qz * f.south.z];
}

/** How far the curved ground falls below a tangent plane at distance d from its touching point. */
export function sagitta(d: number): number {
  return R - Math.sqrt(Math.max(0, R * R - d * d));
}

function set(v: Vec3Like, x: number, y: number, z: number): void {
  v.x = x;
  v.y = y;
  v.z = z;
}
