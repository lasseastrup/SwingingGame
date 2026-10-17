/**
 * The city belt chart: the flat plane the city is laid out on, and the map that wraps it round the
 * planet (DESIGN §9.2, §15.3).
 *
 * **Chart coordinates** are metres. x runs east along the equator and wraps every CIRCUMFERENCE;
 * z runs *south*, so that (x, y, z) is right-handed like Three.js; y is height above the city ground.
 * A flat layout drawn the usual Three.js way (XZ ground plane, Y up) is already in chart coordinates.
 *
 * **Planet-local coordinates** are metres with the origin at the planet's centre and +Y through the
 * north pole. The equator is the XZ plane, and longitude 0 is +X.
 *
 * The map is Mercator, which is conformal: shapes are kept, and lengths scale by cos(latitude) the
 * same way in every direction. Height scales by the same factor, so at the ground the map is a
 * similarity, and the city at the belt's edges is a slightly smaller copy of the city at the equator
 * (0.9× at 26°). Above the ground, horizontal lengths also grow by (R + h) / R: a vertical wall in
 * the chart becomes a wall along the planet's radius.
 *
 * Closed forms used throughout: with t = z / R, latitude φ = gd(−t), so sin φ = −tanh t and
 * cos φ = 1 / cosh t.
 */

/** Radius of the city ground, in metres. */
export const GROUND_RADIUS = 700;
/** Length of the equator at ground level; chart x wraps with this period. */
export const CIRCUMFERENCE = 2 * Math.PI * GROUND_RADIUS;
/** The belt reaches this far north and south of the equator (radians). */
export const BELT_HALF_LATITUDE = (26 * Math.PI) / 180;
/** Width of the ramp from the flattened belt back to the natural terrain (radians). */
export const BELT_FEATHER = (8 * Math.PI) / 180;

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

/** Latitude (radians, north positive) of chart z. */
export function latitudeOfZ(z: number): number {
  return Math.asin(-Math.tanh(z / R));
}

/** Chart z of a latitude (radians, north positive). */
export function zOfLatitude(latitude: number): number {
  return -R * Math.atanh(Math.sin(latitude));
}

/** Chart z of the belt's northern edge (negative) and southern edge (positive) are ∓ this. */
export const BELT_HALF_WIDTH_Z = -zOfLatitude(BELT_HALF_LATITUDE);

/** Sphere metres per chart metre at chart z: cos(latitude). The same along x, along z and up. */
export function scaleAtZ(z: number): number {
  return 1 / Math.cosh(z / R);
}

/** Chart x wrapped into [0, CIRCUMFERENCE). */
export function wrapX(x: number): number {
  const w = x % CIRCUMFERENCE;
  return w < 0 ? w + CIRCUMFERENCE : w;
}

/** The shortest signed east–west distance from x0 to x1 in chart metres, in [−C/2, C/2). */
export function deltaX(x1: number, x0: number): number {
  return wrapX(x1 - x0 + CIRCUMFERENCE / 2) - CIRCUMFERENCE / 2;
}

/** Chart (x, y, z) → planet-local metres. Writes into `out` and returns it. */
export function chartToLocal<T extends Vec3Like>(x: number, y: number, z: number, out: T): T {
  const lon = x / R;
  const t = z / R;
  const cosLat = 1 / Math.cosh(t);
  const sinLat = -Math.tanh(t);
  const r = R + cosLat * y;
  out.x = r * cosLat * Math.cos(lon);
  out.y = r * sinLat;
  out.z = -r * cosLat * Math.sin(lon);
  return out;
}

/**
 * Planet-local metres → chart (x, y, z), with x in [0, CIRCUMFERENCE). Writes into `out` and
 * returns it. Undefined at the poles, which are far outside the belt.
 */
export function localToChart<T extends Vec3Like>(px: number, py: number, pz: number, out: T): T {
  const r = Math.hypot(px, py, pz);
  const sinLat = Math.max(-1, Math.min(1, py / r));
  const cosLat = Math.sqrt(1 - sinLat * sinLat);
  out.x = wrapX(R * Math.atan2(-pz, px));
  out.z = -R * Math.atanh(sinLat);
  out.y = (r - R) / cosLat;
  return out;
}

/** The chart's axes at chart (x, z) as planet-local unit vectors. Writes into `out`. */
export function frameAt(x: number, z: number, out: LocalFrame): LocalFrame {
  const lon = x / R;
  const t = z / R;
  const cosLat = 1 / Math.cosh(t);
  const sinLat = -Math.tanh(t);
  const cosLon = Math.cos(lon);
  const sinLon = Math.sin(lon);
  set(out.east, -sinLon, 0, -cosLon);
  set(out.up, cosLat * cosLon, sinLat, -cosLat * sinLon);
  set(out.south, sinLat * cosLon, -cosLat, -sinLat * sinLon);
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
  const p = chartToLocal(cx + deltaX(x, cx), 0, z, { x: 0, y: 0, z: 0 });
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
