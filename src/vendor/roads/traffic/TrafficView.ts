import {
  BoxGeometry,
  Color,
  Group,
  InstancedMesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  type BufferGeometry,
} from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import type { Traffic, Vehicle } from './Traffic';
import type { Bodies, Body } from './Bodies';

/**
 * Drawing the traffic.
 *
 * The only file in this package that knows what a renderer is. Everything it
 * does is read a body's position and facing and write a matrix — no simulation, no
 * decisions, nothing another engine would have to reimplement beyond "put this
 * mesh at that pose". In Unity this is the `MonoBehaviour`; `Traffic.ts` is the
 * plain class it drives.
 *
 * Everything is instanced and allocated once for a capacity rather than per
 * vehicle, because the population changes constantly — vehicles leave at the
 * edges of the network and appear at them — and rebuilding meshes for that
 * would cost more than the simulation does.
 */

/**
 * Room allocated up front; more vehicles than this simply are not drawn.
 *
 * Generous on purpose. The starter network needs a couple of hundred, but the
 * density slider goes to seventy vehicles per kilometre of lane and nothing
 * stops a user drawing ten times this much road. Running out does not fail, it
 * quietly stops drawing the rest of the traffic, and a silent cap is a worse
 * bug than the few hundred kilobytes of matrices this costs.
 */
const CAPACITY = 1600;

/**
 * Paint. Muted and slightly desaturated, with white and grey over-represented,
 * which is what a real car park looks like and what stops a hundred vehicles
 * reading as confetti.
 */
const PAINT = [
  0xd8d8dc, 0xb8bcc2, 0x8f959c, 0x2f3338, 0x1b1e22, 0xd8d8dc, 0xb8bcc2, 0x6e7a86, 0x8c3a34,
  0x2f4d6b, 0x35543f, 0xa8863c, 0x7a3f5c,
];

export class TrafficView {
  readonly group = new Group();

  private bodies: InstancedMesh | null = null;
  private trim: InstancedMesh | null = null;
  private lights: InstancedMesh | null = null;

  private readonly bodyMaterial = new MeshStandardMaterial({
    roughness: 0.32,
    metalness: 0.55,
  });
  /** Glass and tyres share one dark material; at this scale nothing tells. */
  private readonly trimMaterial = new MeshStandardMaterial({
    color: 0x15181c,
    roughness: 0.45,
    metalness: 0.05,
  });
  private readonly lightMaterial = new MeshBasicMaterial({ toneMapped: false });

  private readonly dummy = new Object3D();
  private readonly colour = new Color();
  /** Paint per vehicle id, so a car does not change colour as it drives. */
  private readonly painted = new Map<string, number>();

  constructor() {
    this.group.name = 'traffic';
  }

  /**
   * Match the drawn fleet to the simulated one.
   *
   * Called every frame. The instance count is what was actually written, so the
   * unused tail of each buffer is never drawn and never needs clearing.
   */
  sync(traffic: Traffic, poses: Bodies): void {
    this.ensure();
    const bodies = this.bodies!;
    const trim = this.trim!;
    const lights = this.lights!;

    // Packed, and counted by what was written rather than by the fleet size: a
    // vehicle whose path went away in a rebuild has no body until the next sync
    // places it, and skipping it while still counting it would draw whatever was
    // at that index last frame — a car left parked in the air.
    let drawn = 0;
    const limit = Math.min(traffic.vehicles.length, CAPACITY);
    for (let i = 0; i < limit; i++) {
      const vehicle = traffic.vehicles[i];
      const body = poses.of(vehicle);
      if (!body) continue;
      this.place(vehicle, body);

      bodies.setMatrixAt(drawn, this.dummy.matrix);
      trim.setMatrixAt(drawn, this.dummy.matrix);
      lights.setMatrixAt(drawn, this.dummy.matrix);

      bodies.setColorAt(drawn, this.colour.setHex(this.paintOf(vehicle)));
      // Brake lights are the one cue that reads at a distance, and they are how
      // a queue forming ahead of a red light becomes visible from above.
      lights.setColorAt(drawn, vehicle.braking ? BRAKING : IDLE);
      drawn += 1;
    }

    for (const mesh of [bodies, trim, lights]) {
      mesh.count = drawn;
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
    if (lights.instanceColor) lights.instanceColor.needsUpdate = true;

    // Trim the paint table when vehicles leave, so a long run does not grow it
    // without bound.
    if (this.painted.size > CAPACITY * 2) {
      const live = new Set(traffic.vehicles.map((v) => v.id));
      for (const id of this.painted.keys()) if (!live.has(id)) this.painted.delete(id);
    }
  }

  set visible(value: boolean) {
    this.group.visible = value;
  }

  get visible(): boolean {
    return this.group.visible;
  }

  dispose(): void {
    for (const mesh of [this.bodies, this.trim, this.lights]) {
      if (mesh) {
        mesh.geometry.dispose();
        this.group.remove(mesh);
      }
    }
    this.bodies = this.trim = this.lights = null;
    this.bodyMaterial.dispose();
    this.trimMaterial.dispose();
    this.lightMaterial.dispose();
    this.painted.clear();
  }

  // -------------------------------------------------------------------------

  /**
   * Pose one vehicle.
   *
   * The unit geometry is a metre cube's worth of car built at length 1 and
   * width 1, scaled per instance, so the five vehicle types share one mesh
   * instead of needing five draw calls. Pitch is applied before yaw so a car on
   * a gradient noses up along the road rather than rolling across it.
   */
  private place(vehicle: Vehicle, body: Body): void {
    this.dummy.position.set(body.x, body.y, body.z);
    this.dummy.rotation.set(body.pitch, body.yaw, 0, 'YXZ');
    this.dummy.scale.set(vehicle.width, 1, vehicle.length);
    this.dummy.updateMatrix();
  }

  private paintOf(vehicle: Vehicle): number {
    const existing = this.painted.get(vehicle.id);
    if (existing !== undefined) return existing;
    // Derived from the id rather than drawn at random, so the same run paints
    // the same cars and a screenshot can be compared with the one before it.
    // Hashed rather than taken modulo, because an id is a lane, a tick and a
    // position now: two cars a tick apart on one lane are one character apart,
    // and a remainder of anything so nearly equal gave a whole queue one colour.
    const hex = PAINT[hashOf(vehicle.id, vehicle.style) % PAINT.length];
    this.painted.set(vehicle.id, hex);
    return hex;
  }

  private ensure(): void {
    if (this.bodies) return;

    this.bodies = new InstancedMesh(bodyGeometry(), this.bodyMaterial, CAPACITY);
    this.trim = new InstancedMesh(trimGeometry(), this.trimMaterial, CAPACITY);
    this.lights = new InstancedMesh(lightGeometry(), this.lightMaterial, CAPACITY);

    for (const mesh of [this.bodies, this.trim, this.lights]) {
      // Every instance moves every frame, so a bounding sphere would be stale
      // the moment it was computed and culling would have to redo it anyway.
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.group.add(mesh);
    }
    this.bodies.castShadow = true;
    this.trim.castShadow = true;

    // Instance colour buffers only exist once written to.
    const white = new Color(0xffffff);
    for (let i = 0; i < CAPACITY; i++) {
      this.bodies.setColorAt(i, white);
      this.lights.setColorAt(i, IDLE);
    }
  }
}

// ---------------------------------------------------------------------------
// Geometry.
//
// Built one unit long and one unit wide, and scaled per instance, so the five
// vehicle types share one mesh rather than needing five draw calls. Height is
// left unscaled: a van is longer than a car but not twice as tall.
//
// Forward is +Z, matching the yaw the simulation reports.
// ---------------------------------------------------------------------------

const BRAKING = new Color(0xff2b12);
const IDLE = new Color(0x3a1210);

/** Where the tyres sit, in unit coordinates. */
const WHEEL_RADIUS = 0.17;
const AXLE = 0.31;

function bodyGeometry(): BufferGeometry {
  // Sits on the wheels rather than on the road, which is the whole difference
  // between a car and a box sliding along the tarmac.
  const lower = new BoxGeometry(1, 0.62, 1);
  lower.translate(0, 0.25 + 0.31, 0);

  // Cabin: narrower, shorter, set back so the bonnet reads as a front.
  const cabin = new BoxGeometry(0.88, 0.44, 0.44);
  cabin.translate(0, 0.86 + 0.22, -0.05);

  return BufferGeometryUtils.mergeGeometries([lower, cabin], false);
}

/** Glazing and tyres: everything dark, in one instanced mesh. */
function trimGeometry(): BufferGeometry {
  // A slab through the cabin, slightly proud of it, so windows show on all four
  // sides without a texture or a second material on the body.
  const glass = new BoxGeometry(0.9, 0.26, 0.46);
  glass.translate(0, 1.1, -0.05);

  const parts: BufferGeometry[] = [glass];
  for (const x of [-0.45, 0.45]) {
    for (const z of [-AXLE, AXLE]) {
      const wheel = new BoxGeometry(0.13, WHEEL_RADIUS * 2, 0.17);
      wheel.translate(x, WHEEL_RADIUS, z);
      parts.push(wheel);
    }
  }
  return BufferGeometryUtils.mergeGeometries(parts, false);
}

function lightGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  for (const x of [-0.33, 0.33]) {
    const lamp = new BoxGeometry(0.2, 0.09, 0.04);
    lamp.translate(x, 0.66, -0.5);
    parts.push(lamp);
  }
  return BufferGeometryUtils.mergeGeometries(parts, false);
}

/**
 * A colour index from a vehicle's identity, mixed rather than truncated.
 *
 * Cosmetic, so it lives here rather than in the simulation — but it has to be
 * *stable*, because a car changing colour as it drives is worse than an ugly
 * one. Integer operations, so two clients paint the same city.
 */
function hashOf(id: string, style: number): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193) >>> 0;
  h = Math.imul(h ^ style, 0x01000193) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}
