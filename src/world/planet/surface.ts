/**
 * The planet's surface as the simulation sees it (DESIGN §15.5–§15.6), in planet-local metres:
 * - the city ground, a sphere of GROUND_RADIUS, across the belt (|latitude| ≤ BELT_HALF_LATITUDE);
 * - the terrain mesh outside it, looked up under the query's direction on the very triangles that
 *   are drawn, so a foot never floats over or sinks into what the player sees;
 * - the sea wherever that terrain lies under water.
 *
 * Pure data and maths, no rendering: it runs in Node tests and bots. Queries allocate nothing
 * (`hypot3` is `Math.hypot` to the last bit, without the array V8 allocates for every call).
 */
import type { GroundSample, Vec3 } from '../../contracts/world';
import { BELT_HALF_LATITUDE, GROUND_RADIUS } from '../chart';
import { hypot3, type GroundFunction } from '../physics/staticWorld';
import { locatorFor, type SurfaceMesh, type TriangleLocator } from '../../vendor/tinyplanet/planet/props';
import type { PlanetScale } from './config';

const SIN_BELT = Math.sin(BELT_HALF_LATITUDE);

/** True when a unit direction's latitude is inside the city belt. */
export function inBelt(dy: number): boolean {
  return Math.abs(dy) <= SIN_BELT;
}

export class PlanetSurface {
  private readonly loc: TriangleLocator;
  private readonly M: number;
  private readonly seaR: number;

  constructor(
    readonly mesh: SurfaceMesh,
    readonly scale: PlanetScale,
  ) {
    this.loc = locatorFor(mesh);
    this.M = scale.metresPerUnit;
    this.seaR = scale.seaRadiusMetres;
  }

  /** The ground or sea along the radial line through `p` (the contract's GroundFunction). */
  readonly ground: GroundFunction = (p: Vec3, out: GroundSample): GroundSample => {
    const r = hypot3(p.x, p.y, p.z);
    const dx = r > 0 ? p.x / r : 0;
    const dy = r > 0 ? p.y / r : 1;
    const dz = r > 0 ? p.z / r : 0;
    if (inBelt(dy)) return this.write(out, GROUND_RADIUS, dx, dy, dz, false, 'ground');
    const t = this.terrainRadius(dx, dy, dz, out.normal);
    if (t < this.seaR) return this.write(out, this.seaR, dx, dy, dz, true, 'water');
    out.radius = t;
    out.water = false;
    out.surface = 'terrain';
    return out;
  };

  /**
   * Radius (m) of the drawn terrain mesh under a unit direction; writes its interpolated unit
   * normal into `normal` when given. Inside the belt this is the flattened terrain, 5 cm under the
   * city ground.
   */
  terrainRadius(dx: number, dy: number, dz: number, normal?: Vec3): number {
    const loc = this.loc;
    if (!loc.locate(dx, dy, dz)) {
      // Never on a closed mesh; fall back to the city ground rather than return nonsense.
      if (normal) setV(normal, dx, dy, dz);
      return GROUND_RADIUS;
    }
    const { ia, ib, ic, wa, wb, wc } = loc;
    const P = this.mesh.positions;
    const x = P[ia * 3] * wa + P[ib * 3] * wb + P[ic * 3] * wc;
    const y = P[ia * 3 + 1] * wa + P[ib * 3 + 1] * wb + P[ic * 3 + 1] * wc;
    const z = P[ia * 3 + 2] * wa + P[ib * 3 + 2] * wb + P[ic * 3 + 2] * wc;
    if (normal) {
      const N = this.mesh.normals;
      const nx = N[ia * 3] * wa + N[ib * 3] * wb + N[ic * 3] * wc;
      const ny = N[ia * 3 + 1] * wa + N[ib * 3 + 1] * wb + N[ic * 3 + 1] * wc;
      const nz = N[ia * 3 + 2] * wa + N[ib * 3 + 2] * wb + N[ic * 3 + 2] * wc;
      const nl = hypot3(nx, ny, nz) || 1;
      setV(normal, nx / nl, ny / nl, nz / nl);
    }
    return hypot3(x, y, z) * this.M;
  }

  /** Terrain height (terrain units, the mesh's data.x) under a unit direction. */
  terrainHeight(dx: number, dy: number, dz: number): number {
    const loc = this.loc;
    if (!loc.locate(dx, dy, dz)) return 0;
    const D = this.mesh.data;
    return D[loc.ia * 4] * loc.wa + D[loc.ib * 4] * loc.wb + D[loc.ic * 4] * loc.wc;
  }

  private write(out: GroundSample, radius: number, dx: number, dy: number, dz: number, water: boolean, surface: GroundSample['surface']): GroundSample {
    out.radius = radius;
    setV(out.normal, dx, dy, dz);
    out.water = water;
    out.surface = surface;
    return out;
  }
}

function setV(v: Vec3, x: number, y: number, z: number): void {
  v.x = x;
  v.y = y;
  v.z = z;
}
