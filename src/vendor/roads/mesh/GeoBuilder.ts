import { BufferAttribute, BufferGeometry } from 'three';
import type { MaterialKey } from '../model/Profile';

/** How close to the ground a vertex is to count as on it, for `GeoBuilder.shearFrom`. */
const ON_GROUND = 1e-9;

/**
 * Append-only geometry accumulator.
 *
 * Every road segment, junction and marking in the network writes into a shared
 * bucket per material, so the whole network collapses to roughly one draw call
 * per material rather than one per entity. Building into plain arrays and
 * converting once at the end avoids churning typed arrays during a drag.
 */
export class GeoBuilder {
  readonly positions: number[] = [];
  readonly uvs: number[] = [];
  private readonly tangents: number[] = [];
  private readonly indices: number[] = [];

  get vertexCount(): number {
    return this.positions.length / 3;
  }

  get isEmpty(): boolean {
    return this.indices.length === 0;
  }

  /** Read-only view of the index buffer, for coverage assertions in tests. */
  get triangles(): readonly number[] {
    return this.indices;
  }

  /**
   * Read-only view of the tangent buffer: xyz and a handedness, four per vertex.
   *
   * <b>Exposed so it can be checked, which it had never been.</b> A tangent frame is invisible in
   * every way a UV is not: the coordinates can be exactly right and the frame the renderer lights
   * them through mirrored, which turns a normal map inside out and shows up as one side of a street
   * looking wrong. The C# port has always had this readable; this is the same window.
   */
  get tangentFrames(): readonly number[] {
    return this.tangents;
  }

  /**
   * Append a vertex.
   *
   * The tangent is the world direction of increasing `u` (across the road),
   * with `w` the bitangent handedness. Supplying it matters: three only falls
   * back to deriving a tangent frame from screen-space UV derivatives when the
   * attribute is absent, and that derivation degenerates on exactly the
   * geometry a road is made of — long, thin surfaces seen at grazing angles.
   * The result is a normal map that smears into a coloured sheen down the road.
   * Every swept surface knows its own lateral axis exactly, so there is no
   * reason to make the shader guess.
   */
  vertex(
    x: number,
    y: number,
    z: number,
    u: number,
    v: number,
    tx = 1,
    ty = 0,
    tz = 0,
    tw = 1,
  ): number {
    const index = this.positions.length / 3;
    this.positions.push(x, y, z);
    this.uvs.push(u, v);
    this.tangents.push(tx, ty, tz, tw);
    return index;
  }

  /**
   * Add a triangle, skipping degenerate ones.
   *
   * Collapsed features (a section with no sidewalk, a curb of zero height)
   * deliberately produce zero-area triangles so that profiles keep a fixed
   * vertex layout and stay blendable. Culling them here is what makes that
   * trick free: no slivers in the depth buffer and no zero-length normals from
   * `computeVertexNormals`.
   */
  triangle(a: number, b: number, c: number): boolean {
    if (a === b || b === c || a === c) return false;
    if (this.areaSq(a, b, c) < DEGENERATE_AREA_SQ) return false;
    this.indices.push(a, b, c);
    return true;
  }

  /**
   * Shear every vertex from the `from`-th on vertically onto a plane: raise each by `slope` times its
   * plan offset from `center`, and tip its tangent with it.
   *
   * For a junction built flat and then tilted — see `JunctionPlane`. A vertical shear keeps every
   * flat triangle flat and every vertical face vertical, moves nothing in plan, and leaves vertices
   * shared between triangles shared, so whatever met before still meets. A vertex at `keep` is left
   * where it is: that is the ground, which does not tilt with the road over it. Within `ON_GROUND`
   * rather than exactly, because the ground is reached by more than one sum — a lerp all the way to
   * it lands a rounding away — and the two ports do not round alike.
   */
  shearFrom(from: number, center: { x: number; z: number }, slope: { x: number; z: number }, keep?: number): void {
    const p = this.positions;
    const t = this.tangents;
    for (let i = from; i < p.length / 3; i++) {
      if (keep !== undefined && Math.abs(p[i * 3 + 1] - keep) < ON_GROUND) continue;
      p[i * 3 + 1] += slope.x * (p[i * 3] - center.x) + slope.z * (p[i * 3 + 2] - center.z);
      const tx = t[i * 4];
      const tz = t[i * 4 + 2];
      const ty = t[i * 4 + 1] + slope.x * tx + slope.z * tz;
      const len = Math.hypot(tx, ty, tz);
      if (len > 1e-12) {
        t[i * 4] = tx / len;
        t[i * 4 + 1] = ty / len;
        t[i * 4 + 2] = tz / len;
      }
    }
  }

  /**
   * Remove every triangle from the `from`-th on and hand back their indices, three to a triangle.
   *
   * For a builder that has to cut what it has just laid against something it did not know about
   * when it laid it — see `yieldToArms`. The vertices stay where they are.
   */
  takeTriangles(from: number): number[] {
    return this.indices.splice(from * 3);
  }

  /** Two triangles for a quad given in winding order a-b-c-d. */
  quad(a: number, b: number, c: number, d: number): void {
    this.triangle(a, b, d);
    this.triangle(b, c, d);
  }

  private areaSq(a: number, b: number, c: number): number {
    const p = this.positions;
    const ax = p[a * 3];
    const ay = p[a * 3 + 1];
    const az = p[a * 3 + 2];
    const b0 = b * 3;
    const c0 = c * 3;
    const ux = p[b0] - ax;
    const uy = p[b0 + 1] - ay;
    const uz = p[b0 + 2] - az;
    const vx = p[c0] - ax;
    const vy = p[c0 + 1] - ay;
    const vz = p[c0 + 2] - az;
    const cx = uy * vz - uz * vy;
    const cy = uz * vx - ux * vz;
    const cz = ux * vy - uy * vx;
    return cx * cx + cy * cy + cz * cz;
  }

  toGeometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uvs), 2));
    g.setAttribute('tangent', new BufferAttribute(new Float32Array(this.tangents), 4));
    g.setIndex(this.indices.length > 65535
      ? new BufferAttribute(new Uint32Array(this.indices), 1)
      : new BufferAttribute(new Uint16Array(this.indices), 1));
    // Vertices are never shared between strips, so averaging here smooths along
    // the sweep while keeping the curb lip and every material boundary hard.
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

/** ~0.1 mm² of triangle. Below this it cannot contribute a usable normal. */
const DEGENERATE_AREA_SQ = 1e-14;

export type GeoBuckets = Map<MaterialKey, GeoBuilder>;

export function newBuckets(): GeoBuckets {
  return new Map();
}

export function bucket(buckets: GeoBuckets, key: MaterialKey): GeoBuilder {
  let b = buckets.get(key);
  if (!b) {
    b = new GeoBuilder();
    buckets.set(key, b);
  }
  return b;
}
