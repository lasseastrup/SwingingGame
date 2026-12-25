/**
 * Moving solids (contracts/life.ts): the registry the living systems keep their vehicles, blimp and
 * cows in, and `LivingWorld`, the static world with those bodies in it, which is what the simulation
 * plays in.
 *
 * Bodies are oriented boxes, few and coarse on purpose: a bus is one box, and the hero reads as
 * landing on a bus. The simulation asks dozens of questions per step, so `LivingWorld` first picks
 * the handful of bodies near the hero and answers from those.
 *
 * Engine-free like the simulation: it runs in Node.
 */
import type { BodyKind, BodyRegistry, DynamicBody } from '../contracts/life';
import type { AnchorFeature, GroundSample, RayHit, SphereContact, StreetSample, Vec3, WorldQuery } from '../contracts/world';
import { OBJECT_IDS, vec3 } from '../contracts/world';

/** Most bodies registered at once; the pools of the living systems fit with room to spare. */
const MAX_BODIES = 512;

export class Bodies implements BodyRegistry {
  /** By slot; null where a body was removed. */
  readonly slots: (DynamicBody | null)[] = [];

  add(kind: BodyKind): DynamicBody {
    let slot = this.slots.indexOf(null);
    if (slot < 0) slot = this.slots.length;
    if (slot >= MAX_BODIES) throw new Error(`too many moving bodies (${MAX_BODIES})`);
    const body: DynamicBody = {
      id: OBJECT_IDS.DYNAMIC + slot,
      kind,
      active: false,
      position: vec3(),
      velocity: vec3(),
      right: vec3(1, 0, 0),
      up: vec3(0, 1, 0),
      forward: vec3(0, 0, 1),
      half: vec3(1, 1, 1),
      solid: true,
      grab: true,
      mass: Infinity,
      surface: 'prop',
      tag: -1,
    };
    this.slots[slot] = body;
    return body;
  }

  remove(body: DynamicBody): void {
    const slot = body.id - OBJECT_IDS.DYNAMIC;
    if (this.slots[slot] !== body) return;
    body.active = false;
    this.slots[slot] = null;
  }

  get(id: number): DynamicBody | null {
    const slot = id - OBJECT_IDS.DYNAMIC;
    return slot >= 0 && slot < this.slots.length ? this.slots[slot] : null;
  }

  near(center: Vec3, radius: number, out: DynamicBody[]): number {
    let n = 0;
    for (let i = 0; i < this.slots.length && n < out.length; i++) {
      const b = this.slots[i];
      if (!b || !b.active) continue;
      if (!isFinite(b.position.x + b.position.y + b.position.z)) continue;
      const dx = b.position.x - center.x;
      const dy = b.position.y - center.y;
      const dz = b.position.z - center.z;
      const reach = radius + Math.sqrt(b.half.x * b.half.x + b.half.y * b.half.y + b.half.z * b.half.z);
      if (dx * dx + dy * dy + dz * dz <= reach * reach) out[n++] = b;
    }
    return n;
  }
}

const floats = (kind: BodyKind): boolean => kind === 'blimp' || kind === 'balloon' || kind === 'cow';

/** A body as the simulation sees it at the current step: carried on along its velocity within the frame. */
interface Near {
  body: DynamicBody;
  x: number;
  y: number;
  z: number;
}

/** How far round the hero bodies count: past the longest line and the farthest look of the aim. */
const REACH = 140;
const MAX_NEAR = 48;

export class LivingWorld implements WorldQuery {
  private readonly found: DynamicBody[] = [];
  private readonly list: Near[] = [];
  private count = 0;
  readonly streetAt?: (p: Vec3, along: Vec3, out: StreetSample) => boolean;

  constructor(
    readonly base: WorldQuery,
    readonly bodies: BodyRegistry,
  ) {
    const none = { id: -1 } as DynamicBody;
    for (let i = 0; i < MAX_NEAR; i++) {
      this.found.push(none);
      this.list.push({ body: none, x: 0, y: 0, z: 0 });
    }
    // Present only when the base has one: the simulation reads "no street plan" from its absence.
    if (base.streetAt) this.streetAt = (p, along, out) => base.streetAt!(p, along, out);
  }

  /**
   * Before each step: gather the bodies round `center`, placed `ahead` seconds from where their
   * owners wrote them (negative: the frame's steps lead up to the owners' positions).
   */
  beginStep(center: Vec3, ahead: number): void {
    this.count = this.bodies.near(center, REACH, this.found);
    for (let i = 0; i < this.count; i++) {
      const n = this.list[i];
      const b = this.found[i];
      n.body = b;
      n.x = b.position.x + b.velocity.x * ahead;
      n.y = b.position.y + b.velocity.y * ahead;
      n.z = b.position.z + b.velocity.z * ahead;
    }
  }

  raycast(origin: Vec3, dir: Vec3, maxDistance: number, out: RayHit): boolean {
    let hit = this.base.raycast(origin, dir, maxDistance, out);
    for (let i = 0; i < this.count; i++) {
      const n = this.list[i];
      const b = n.body;
      if (!b.solid) continue;
      if (rayBox(origin, dir, hit ? out.distance : maxDistance, n, out)) {
        out.surface = b.surface;
        out.objectId = b.id;
        hit = true;
      }
    }
    return hit;
  }

  collideSphere(center: Vec3, radius: number, out: SphereContact[]): number {
    let count = this.base.collideSphere(center, radius, out);
    for (let i = 0; i < this.count; i++) {
      const n = this.list[i];
      const b = n.body;
      if (!b.solid) continue;
      count = sphereBox(center, radius, n, out, count);
    }
    return count;
  }

  groundAt(p: Vec3, out: GroundSample): GroundSample {
    return this.base.groundAt(p, out);
  }

  anchorFeaturesNear(center: Vec3, radius: number, out: AnchorFeature[]): number {
    let count = this.base.anchorFeaturesNear(center, radius, out);
    for (let i = 0; i < this.count; i++) {
      const n = this.list[i];
      const b = n.body;
      if (!b.grab) continue;
      const dx = n.x - center.x;
      const dy = n.y - center.y;
      const dz = n.z - center.z;
      if (dx * dx + dy * dy + dz * dz > radius * radius) continue;
      // A full list gives its last place up: something that moves past is worth more than one more ledge.
      const f = out[count < out.length ? count++ : out.length - 1];
      if (!f) break;
      // Flying things are held from underneath, the rest by the roof.
      const under = floats(b.kind);
      const h = under ? -b.half.y : b.half.y;
      f.position.x = n.x + b.up.x * h;
      f.position.y = n.y + b.up.y * h;
      f.position.z = n.z + b.up.z * h;
      const s = under ? -1 : 1;
      f.normal.x = b.up.x * s;
      f.normal.y = b.up.y * s;
      f.normal.z = b.up.z * s;
      f.kind = 'body';
      f.objectId = b.id;
    }
    return count;
  }

  velocityOf(objectId: number, out: Vec3): boolean {
    const b = objectId >= OBJECT_IDS.DYNAMIC ? this.bodies.get(objectId) : null;
    if (!b || !b.active) return false;
    out.x = b.velocity.x;
    out.y = b.velocity.y;
    out.z = b.velocity.z;
    return true;
  }

  massOf(objectId: number): number {
    const b = objectId >= OBJECT_IDS.DYNAMIC ? this.bodies.get(objectId) : null;
    return b && b.active ? b.mass : Infinity;
  }

  carries(objectId: number): boolean {
    const b = objectId >= OBJECT_IDS.DYNAMIC ? this.bodies.get(objectId) : null;
    return b !== null && b.active && b.solid && !floats(b.kind);
  }

  toObject(objectId: number, p: Vec3, out: Vec3): boolean {
    const n = this.find(objectId);
    if (!n) return false;
    const { right, up, forward } = n.body;
    const x = p.x - n.x;
    const y = p.y - n.y;
    const z = p.z - n.z;
    out.x = x * right.x + y * right.y + z * right.z;
    out.y = x * up.x + y * up.y + z * up.z;
    out.z = x * forward.x + y * forward.y + z * forward.z;
    return true;
  }

  fromObject(objectId: number, local: Vec3, out: Vec3): boolean {
    const n = this.find(objectId);
    if (!n) return false;
    const { right, up, forward } = n.body;
    const { x, y, z } = local;
    out.x = n.x + right.x * x + up.x * y + forward.x * z;
    out.y = n.y + right.y * x + up.y * y + forward.y * z;
    out.z = n.z + right.z * x + up.z * y + forward.z * z;
    return true;
  }

  /** The body `objectId` where it stands at this step; null once it is gone or far away. */
  private find(objectId: number): Near | null {
    for (let i = 0; i < this.count; i++) if (this.list[i].body.id === objectId) return this.list[i].body.active ? this.list[i] : null;
    return null;
  }
}

const EPS = 1e-9;

/** The first hit of a ray on a box nearer than `max`, written into `out`; from inside, no hit. */
function rayBox(o: Vec3, d: Vec3, max: number, n: Near, out: RayHit): boolean {
  const { right, up, forward, half } = n.body;
  const rx = o.x - n.x;
  const ry = o.y - n.y;
  const rz = o.z - n.z;
  let near = 0;
  let far = max;
  let axis = -1;
  let sign = 1;
  for (let k = 0; k < 3; k++) {
    const a = k === 0 ? right : k === 1 ? up : forward;
    const h = k === 0 ? half.x : k === 1 ? half.y : half.z;
    const p = rx * a.x + ry * a.y + rz * a.z;
    const v = d.x * a.x + d.y * a.y + d.z * a.z;
    if (Math.abs(v) < EPS) {
      if (Math.abs(p) > h) return false;
      continue;
    }
    const t0 = (-Math.sign(v) * h - p) / v;
    const t1 = (Math.sign(v) * h - p) / v;
    if (t0 > near) {
      near = t0;
      axis = k;
      sign = -Math.sign(v);
    }
    if (t1 < far) far = t1;
    if (near > far) return false;
  }
  if (axis < 0) return false;
  const a = axis === 0 ? right : axis === 1 ? up : forward;
  out.distance = near;
  out.point.x = o.x + d.x * near;
  out.point.y = o.y + d.y * near;
  out.point.z = o.z + d.z * near;
  out.normal.x = a.x * sign;
  out.normal.y = a.y * sign;
  out.normal.z = a.z * sign;
  return true;
}

/** Adds the contact of a sphere with a box to `out` (deepest first), returns the new count. */
function sphereBox(c: Vec3, radius: number, n: Near, out: SphereContact[], count: number): number {
  const { right, up, forward, half } = n.body;
  const rx = c.x - n.x;
  const ry = c.y - n.y;
  const rz = c.z - n.z;
  const px = rx * right.x + ry * right.y + rz * right.z;
  const py = rx * up.x + ry * up.y + rz * up.z;
  const pz = rx * forward.x + ry * forward.y + rz * forward.z;
  const qx = Math.max(-half.x, Math.min(half.x, px));
  const qy = Math.max(-half.y, Math.min(half.y, py));
  const qz = Math.max(-half.z, Math.min(half.z, pz));
  let nx = px - qx;
  let ny = py - qy;
  let nz = pz - qz;
  let dist = Math.sqrt(nx * nx + ny * ny + nz * nz);
  let depth: number;
  let cx = qx;
  let cy = qy;
  let cz = qz;
  if (dist > EPS) {
    if (dist >= radius) return count;
    nx /= dist;
    ny /= dist;
    nz /= dist;
    depth = radius - dist;
  } else {
    // The centre is inside: out through the nearest face, the top first when it is a close call, so
    // a car driving under the hero lifts it on to its roof.
    const ex = half.x - Math.abs(px);
    const ey = (half.y - py) * 0.6;
    const ez = half.z - Math.abs(pz);
    nx = ny = nz = 0;
    if (ey <= ex && ey <= ez) {
      ny = 1;
      cy = half.y;
      dist = half.y - py;
    } else if (ex <= ez) {
      nx = px < 0 ? -1 : 1;
      cx = nx * half.x;
      dist = ex;
    } else {
      nz = pz < 0 ? -1 : 1;
      cz = nz * half.z;
      dist = ez;
    }
    depth = radius + dist;
  }
  // Deepest first, dropping the shallowest when the list is full.
  let at = Math.min(count, out.length);
  while (at > 0 && out[at - 1].depth < depth) at--;
  if (at >= out.length) return count;
  const last = Math.min(count, out.length - 1);
  const slot = out[last];
  for (let i = last; i > at; i--) out[i] = out[i - 1];
  out[at] = slot;
  slot.point.x = n.x + right.x * cx + up.x * cy + forward.x * cz;
  slot.point.y = n.y + right.y * cx + up.y * cy + forward.y * cz;
  slot.point.z = n.z + right.z * cx + up.z * cy + forward.z * cz;
  slot.normal.x = right.x * nx + up.x * ny + forward.x * nz;
  slot.normal.y = right.y * nx + up.y * ny + forward.y * nz;
  slot.normal.z = right.z * nx + up.z * ny + forward.z * nz;
  slot.depth = depth;
  slot.surface = ny > 0.6 ? 'roof' : n.body.surface;
  slot.objectId = n.body.id;
  return Math.min(count + 1, out.length);
}
