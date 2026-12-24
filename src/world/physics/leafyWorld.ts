/**
 * The static world as it looks: the solid one, and the crowns of the city's trees, which nothing is
 * stopped by.
 *
 * There are two answers to "is there anything here?". A car, a flying bin and a hand on its way to a
 * ledge ask what is in their way, and a crown is not: they go through it, and leaves fly
 * (`../crowns.ts`, `src/play/foliage.ts`). Whoever *puts* something somewhere (a ring, a spark, a
 * picnic table) and whoever *looks* (the story's camera, a pigeon that wants a clear way up) means
 * the crowns as well: a ring inside a tree could be driven through and never be seen. So the simulation plays
 * in the solid world, and these ask this one.
 */
import type * as THREE from 'three';
import type { AnchorFeature, GroundSample, RayHit, SphereContact, StreetSample, Vec3, WorldQuery } from '../../contracts/world';
import { newRayHit, newSphereContact } from '../../contracts/world';
import { StaticWorldQuery } from './staticWorld';

/** As many contacts with crowns as are looked at: two trees that stand close, a dozen triangles each. */
const MOST = 24;

export class LeafyWorld implements WorldQuery {
  private readonly crowns: StaticWorldQuery;
  private readonly hit = newRayHit();
  private readonly found: SphereContact[] = Array.from({ length: MOST }, newSphereContact);
  readonly streetAt?: (p: Vec3, along: Vec3, out: StreetSample) => boolean;

  /** `crowns`: a collider in the static world's format (`crownColliders`, ../roads/furniture.ts). */
  constructor(
    readonly solid: WorldQuery,
    crowns: THREE.BufferGeometry,
  ) {
    this.crowns = new StaticWorldQuery({ colliders: [crowns], anchors: [], ground: (p, out) => solid.groundAt(p, out), groundSphereRadius: 0 });
    // Present only when there is a street plan, like the solid world's own.
    if (solid.streetAt) this.streetAt = (p, along, out) => solid.streetAt!(p, along, out);
  }

  raycast(origin: Vec3, dir: Vec3, maxDistance: number, out: RayHit): boolean {
    const solid = this.solid.raycast(origin, dir, maxDistance, out);
    const { hit } = this;
    if (!this.crowns.raycast(origin, dir, solid ? out.distance : maxDistance, hit)) return solid;
    copy(out.point, hit.point);
    copy(out.normal, hit.normal);
    out.distance = hit.distance;
    out.surface = hit.surface;
    out.objectId = hit.objectId;
    return true;
  }

  collideSphere(center: Vec3, radius: number, out: SphereContact[]): number {
    let n = this.solid.collideSphere(center, radius, out);
    const more = this.crowns.collideSphere(center, radius, this.found);
    // Both lists come deepest first, and so does what is made of them.
    for (let i = 0; i < more; i++) {
      const c = this.found[i];
      let at = n;
      while (at > 0 && out[at - 1].depth < c.depth) at--;
      if (at >= out.length) break;
      if (n < out.length) n++;
      for (let k = n - 1; k > at; k--) write(out[k], out[k - 1]);
      write(out[at], c);
    }
    return n;
  }

  groundAt(p: Vec3, out: GroundSample): GroundSample {
    return this.solid.groundAt(p, out);
  }

  anchorFeaturesNear(center: Vec3, radius: number, out: AnchorFeature[]): number {
    return this.solid.anchorFeaturesNear(center, radius, out);
  }
}

function copy(to: Vec3, from: Vec3): void {
  to.x = from.x;
  to.y = from.y;
  to.z = from.z;
}

function write(to: SphereContact, from: SphereContact): void {
  copy(to.point, from.point);
  copy(to.normal, from.normal);
  to.depth = from.depth;
  to.surface = from.surface;
  to.objectId = from.objectId;
}
