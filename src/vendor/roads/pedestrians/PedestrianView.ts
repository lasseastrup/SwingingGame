import {
  BoxGeometry,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  MeshStandardMaterial,
  Matrix4,
  Quaternion,
  Vector3,
} from 'three';
import { BODY_TYPES, type Pedestrian, type Pedestrians } from './Pedestrians';

/**
 * Drawing the people.
 *
 * The only file in the pedestrian package that knows what a renderer is, which
 * is what keeps `Pedestrians.ts` portable. Same arrangement as the traffic
 * side, and for the same reason.
 *
 * Three instanced meshes — a body, a head and a leg — sized per person from a
 * unit box, and the leg drawn twice. There is no skeleton and no animation
 * clip: a walking figure at this scale is carried by three things, and in this
 * order — facing the way it is going, bobbing twice a stride, and having two
 * legs that swap. A rig would cost far more than it is worth for something
 * 1.7 m tall seen from fifty metres up, and would not read any better.
 *
 * The legs are the cheapest of the three and the one that does most: without
 * them a person is a box, and a box that glides is a bollard on a conveyor.
 */

/**
 * Room allocated up front; more people than this are simply not drawn.
 *
 * Generous for the same reason the traffic view's is: running out does not
 * fail, it quietly stops drawing, and a silent cap is worse than the matrices.
 */
const CAPACITY = 2000;

/** How far the body rises and falls over a stride, m. */
const BOB = 0.035;
/** And how far it rolls side to side, radians. */
const SWAY = 0.045;

export class PedestrianView {
  readonly group = new Group();

  private readonly bodies: InstancedMesh;
  private readonly heads: InstancedMesh;
  private readonly legs: InstancedMesh;
  private readonly bodyMaterial: MeshStandardMaterial;
  private readonly headMaterial: MeshStandardMaterial;
  private readonly legMaterial: MeshStandardMaterial;
  constructor() {
    this.bodyMaterial = new MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
    this.headMaterial = new MeshStandardMaterial({ roughness: 0.7, metalness: 0 });

    // Unit boxes, scaled per instance. One geometry each means one draw call
    // each however many people there are.
    this.legMaterial = new MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
    this.bodies = new InstancedMesh(new BoxGeometry(1, 1, 1), this.bodyMaterial, CAPACITY);
    this.heads = new InstancedMesh(new BoxGeometry(1, 1, 1), this.headMaterial, CAPACITY);
    // Pivoted at the hip rather than the middle, so scaling the box swings it
    // from the top the way a leg does.
    const leg = new BoxGeometry(1, 1, 1);
    leg.translate(0, -0.5, 0);
    this.legs = new InstancedMesh(leg, this.legMaterial, CAPACITY * 2);

    for (const mesh of [this.bodies, this.heads, this.legs]) {
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      // People are small and everywhere; culling the whole batch on a bounding
      // sphere that spans the city achieves nothing but a wrong answer.
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.group.add(mesh);
    }
  }

  set visible(on: boolean) {
    this.group.visible = on;
  }

  /** Copy the simulation's poses into the instance buffers. */
  sync(pedestrians: Pedestrians): void {
    const people = pedestrians.people;
    const count = Math.min(people.length, CAPACITY);

    for (let i = 0; i < count; i++) {
      const person = people[i];
      const type = BODY_TYPES[person.style] ?? BODY_TYPES[0];

      // Twice a stride, because the body rises on each foot.
      const phase = person.stride * Math.PI * 4;
      const walking = person.speed > 0.15 ? 1 : 0;
      const bob = Math.sin(phase) * BOB * walking;
      const sway = Math.sin(phase * 0.5) * SWAY * walking;

      const shoulders = 0.42 * type.build;
      const depth = 0.26 * type.build;
      const hip = person.height * 0.46;
      const bodyHeight = person.height * 0.72 - hip;
      const headSize = person.height * 0.15;

      _quat.setFromAxisAngle(_up, person.yaw);
      _roll.setFromAxisAngle(_forward, sway);
      _quat.multiply(_roll);

      _position.set(person.x, person.y + hip + bodyHeight * 0.5 + bob, person.z);
      _scale.set(shoulders, bodyHeight, depth);
      _matrix.compose(_position, _quat, _scale);
      this.bodies.setMatrixAt(i, _matrix);

      _position.set(person.x, person.y + hip + bodyHeight + headSize * 0.5 + bob, person.z);
      _scale.set(headSize, headSize, headSize);
      _matrix.compose(_position, _quat, _scale);
      this.heads.setMatrixAt(i, _matrix);

      // Two legs, half a stride out of phase, swinging about the hip. Sideways
      // they sit a hip's width apart, which is `right2` of the way they face.
      const swing = Math.sin(phase * 0.5) * 0.42 * walking;
      const stance = shoulders * 0.26;
      const across = { x: Math.cos(person.yaw), z: -Math.sin(person.yaw) };
      for (const side of [-1, 1]) {
        _quat.setFromAxisAngle(_up, person.yaw);
        _leg.setFromAxisAngle(_right, swing * side);
        _quat.multiply(_leg);

        _position.set(
          person.x + across.x * stance * side,
          person.y + hip + bob,
          person.z + across.z * stance * side,
        );
        _scale.set(shoulders * 0.36, hip, depth * 0.7);
        _matrix.compose(_position, _quat, _scale);
        this.legs.setMatrixAt(i * 2 + (side > 0 ? 1 : 0), _matrix);
        legsFor(person, _colour);
        this.legs.setColorAt(i * 2 + (side > 0 ? 1 : 0), _colour);
      }

      colourFor(person, _colour);
      this.bodies.setColorAt(i, _colour);
      skinFor(person, _colour);
      this.heads.setColorAt(i, _colour);
    }

    this.bodies.count = count;
    this.heads.count = count;
    this.legs.count = count * 2;
    for (const mesh of [this.bodies, this.heads, this.legs]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const mesh of [this.bodies, this.heads, this.legs]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.bodyMaterial.dispose();
    this.headMaterial.dispose();
    this.legMaterial.dispose();
  }
}

/** Clothing, from the id, so a person keeps the same coat across frames. */
function colourFor(person: Pedestrian, out: Color): void {
  // Muted and mostly dark: a crowd of saturated primaries reads as confetti.
  out.setHSL(hue(person.id, 1), 0.24 + hue(person.id, 2) * 0.3, 0.22 + hue(person.id, 3) * 0.34);
}

/** Trousers: darker than the coat, and less varied, because they mostly are. */
function legsFor(person: Pedestrian, out: Color): void {
  out.setHSL(hue(person.id, 4), 0.16, 0.12 + hue(person.id, 5) * 0.2);
}

function skinFor(person: Pedestrian, out: Color): void {
  out.setHSL(0.07, 0.32, 0.3 + hue(person.id, 6) * 0.42);
}

/**
 * A number in [0, 1) from a person's id and which part of them is being dressed.
 *
 * Hashed rather than scaled off the id, which used to be a counter and is now a
 * footway, a tick and a position: two people who arrived a tick apart share all
 * but one character, and anything short of a real mix gave them the same coat.
 */
function hue(id: string, part: number): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193) >>> 0;
  h = Math.imul(h ^ part, 0x01000193) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const _matrix = new Matrix4();
const _position = new Vector3();
const _scale = new Vector3();
const _quat = new Quaternion();
const _roll = new Quaternion();
const _colour = new Color();
const _up = new Vector3(0, 1, 0);
const _forward = new Vector3(0, 0, 1);
const _right = new Vector3(1, 0, 0);
const _leg = new Quaternion();
