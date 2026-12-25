/**
 * The hill set: everything that turns out to be standing round the car when the lights go up, and how
 * it all comes down. One mesh on a skeleton of its own; what topples does so as a stiff board about
 * its foot, which is what it is.
 */
import * as THREE from 'three';
import type { Slices } from '../character/clay';
import { KIND, placed } from '../character/hero/mesh';
import { CarRig, riggedMesh } from '../character/hero/rig';
import { STAGE } from './floor';
import type { Floor } from './floor';
import { Kit, STUFF, glow } from './kit';
import { cat, directorsChair, flat, flightCase, ladder, pine, sandwichTable, softbox, spot, stand, truss, windMachine } from './props';

const B = {
  still: 0, pine: 1, pineB: 2, pineC: 3, cloud: 4, lampR: 5, lampL: 6, flatL: 7, flatLB: 8, flatR: 9, flatRB: 10, box: 11,
  catBody: 12, catHead: 13, catTail: 14, fanHead: 15, fanBlades: 16, boom: 17, batten: 18, chair: 19, table: 20, ladder: 21, cases: 22,
} as const;

/** Where the wind comes from. */
const FAN = { x: 5.35, z: -0.5, ry: -1.75 } as const;
const CAT = { x: 2.75, y: 4.47, z: -0.55 } as const;
/** The overhead softbox: its middle and size, as the lamp in the shots has it. */
export const TOP_BOX = { x: 0, y: 3.55, z: 0.1, w: 2.4, d: 4.8 } as const;
/** The cardboard pine within the car's reach. */
export const PINE = { x: -1.72, z: 1.12 } as const;

/** A thing that can fall over: where its foot is, which way it goes, and how it is getting on. */
class Topple {
  angle = 0;
  private rate = 0;
  private drop = 0;
  private fall = 0;
  private on = false;
  private hits = 0;
  /** How far it has slid down the floor since the floor became a slope (m), and how fast. */
  slid = 0;
  private slip = 0;
  constructor(
    readonly bone: number,
    readonly foot: readonly [number, number, number],
    readonly to: readonly [number, number],
    readonly tall: number,
    /** How far it can turn before something stops it (rad), and whether it then goes over the edge. */
    readonly stop: number,
    readonly over: boolean,
  ) {}

  push(rate = 0.35): void {
    if (!this.on) this.rate = rate;
    this.on = true;
  }

  reset(): void {
    this.angle = this.rate = this.drop = this.fall = this.hits = this.slid = this.slip = 0;
    this.on = false;
  }

  /** Down a floor that slopes: `pull` in m/s², less what holds it. */
  slide(pull: number, dt: number): void {
    if (pull <= 0 && this.slip <= 0) return;
    this.slip = Math.max(0, this.slip + pull * dt);
    this.slid += this.slip * dt;
  }

  /** @returns how hard it hit something just now (0: it did not). */
  step(dt: number): number {
    if (!this.on) return 0;
    let hit = 0;
    if (this.drop === 0 || !this.over) this.rate += ((1.5 * 9.8) / this.tall) * Math.sin(this.angle) * dt;
    this.angle += this.rate * dt;
    if (this.angle > this.stop) {
      if (this.hits === 0) hit = this.rate * this.tall * 0.12;
      this.hits++;
      if (this.over) {
        // Past the edge there is nothing to lie on.
        this.fall += 9.8 * dt;
        this.drop += this.fall * dt + 1e-4;
        this.rate *= 1 - 1.5 * dt;
      } else {
        this.angle = this.stop;
        this.rate = this.hits < 4 && this.rate > 0.4 ? -this.rate * 0.26 : 0;
      }
    }
    return hit;
  }

  pose(rig: CarRig): void {
    const [x, y, z] = this.foot;
    axis.set(this.to[1], 0, -this.to[0]).normalize();
    m.makeRotationAxis(axis, this.angle);
    // (Beyond the edge of the floor there is no floor.)
    const beyond = Math.max(0, this.slid - z - STAGE.z);
    m.setPosition(v.set(-x, -y, -z).applyMatrix4(m).add(w.set(x, y - this.drop - 0.45 * beyond * beyond, z - this.slid)));
    rig.set(this.bone, m);
  }
}

const axis = new THREE.Vector3();
const v = new THREE.Vector3();
const w = new THREE.Vector3();
const m = new THREE.Matrix4();
const n = new THREE.Matrix4();

export class Scenery {
  readonly mesh: THREE.SkinnedMesh;
  readonly rig = new CarRig();
  /** How steep the floor is (rad), once it is. */
  tilt = 0;
  private readonly topples: Record<'chair' | 'cases' | 'table' | 'pine' | 'pineB' | 'pineC' | 'lampL' | 'lampR' | 'flatL' | 'flatLB' | 'flatR' | 'flatRB' | 'ladder', Topple>;
  /** A thud: how hard (about 0 … 1). For the camera, and for whoever makes the noises. */
  onHit: (hard: number) => void = () => {};
  /** The overhead box hangs by one end once its chain has gone (0 … 1), the batten falls (m), the wind blows (0 … 1). */
  private hang = 0;
  private hangRate = 0;
  private snapped = false;
  /** How long ago its other chains went too. */
  private gone = -1;
  battenDrop = 0;
  private battenRate = 0;
  battenLoose = false;
  wind = 0;
  /** What the cat looks at, by an angle about up (rad), and how interested its tail is. */
  catLook = 0.25;
  private catTurn = 0.25;
  private blades = 0;
  private wobble = 0;
  private wobbleRate = 0;
  private time = 0;

  /** All of it, built a few milliseconds at a time. */
  static *built(material: THREE.Material[]): Slices<Scenery> {
    return new Scenery(material, yield* build());
  }

  private constructor(material: THREE.Material[], geometry: THREE.BufferGeometry) {
    this.mesh = riggedMesh('studio-scenery', geometry, material, this.rig);
    this.mesh.frustumCulled = false;
    const e = Math.PI / 2;
    this.topples = {
      pine: new Topple(B.pine, [PINE.x, 0, PINE.z], [-0.93, 0.36], 2.3, 1.1, false),
      pineB: new Topple(B.pineB, [-3.5, 0, -3.1], [-0.5, -0.86], 3.1, e - 0.05, false),
      pineC: new Topple(B.pineC, [3.7, 0, -3.5], [0.4, 0.92], 2.7, e - 0.05, false),
      lampL: new Topple(B.lampL, [-3.35, 0, 1.65], [-0.96, -0.25], 2.6, e - 0.16, false),
      lampR: new Topple(B.lampR, [4.35, 0, 1.75], [0.55, -0.83], 2.5, e - 0.2, false),
      flatL: new Topple(B.flatL, [-8.5, 0, -1.2], [-1, 0], 5.2, e, true),
      flatLB: new Topple(B.flatLB, [-7.6, 0, -5.2], [-0.72, -0.7], 5.2, e, true),
      flatR: new Topple(B.flatR, [8.5, 0, -1.2], [1, 0], 5.2, e, true),
      flatRB: new Topple(B.flatRB, [7.6, 0, -5.2], [0.72, -0.7], 5.2, e, true),
      chair: new Topple(B.chair, [2.75, 0, 5.35], [0.2, -1], 1.4, 0.25, false),
      cases: new Topple(B.cases, [6.9, 0, -2.5], [0, -1], 1.3, 0, false),
      table: new Topple(B.table, [-5.9, 0, 0.6], [0, -1], 1.2, 0, false),
      ladder: new Topple(B.ladder, [-5.75, 0, -3.1], [-0.8, 0.6], 2.4, e - 0.1, false),
    };
  }

  /** What holds each of them against the slope (m/s²): the chair has nothing to hold on to. */
  private static readonly GRIP: readonly (readonly [keyof Scenery['topples'], number])[] = [
    ['chair', 0.9], ['table', 2.6], ['cases', 3.1], ['pine', 1.7], ['pineB', 1.2], ['pineC', 1.5], ['lampL', 2.4], ['lampR', 2.0], ['ladder', 1.4],
  ];

  /** The dark each thing stands in. */
  stands(floor: Floor): void {
    const s = floor.uStands.value;
    const put = [
      [PINE.x, PINE.z - 0.1, 0.55, 0.6], [-3.5, -3.3, 0.7, 0.6], [3.7, -3.7, 0.6, 0.6], [-3.35, 1.65, 0.75, 0.5], [4.35, 1.75, 0.75, 0.5], [FAN.x, FAN.z, 0.95, 0.75],
      [2.75, 5.35, 0.62, 0.65], [-5.9, 0.6, 1.25, 0.75], [-5.75, -3.1, 0.7, 0.5], [6.9, -2.5, 1.0, 0.85], [7.1, 4.3, 0.6, 0.5], [-7.7, -2.4, 1.0, 0.8], [6.4, 5.6, 0.75, 0.8],
    ];
    s.forEach((q, i) => (put[i] ? q.set(put[i][0], put[i][1], put[i][2], put[i][3]) : q.set(0, 0, 1, 0)));
  }

  reset(): void {
    for (const t of Object.values(this.topples)) t.reset();
    this.tilt = 0;
    this.hang = this.hangRate = this.battenDrop = this.battenRate = this.wobble = this.wobbleRate = 0;
    this.snapped = this.battenLoose = false;
    this.gone = -1;
    this.wind = 0;
    this.catLook = this.catTurn = 0.25;
    this.update(0);
  }

  push(what: keyof Scenery['topples'], rate?: number): void {
    this.topples[what].push(rate);
  }

  /** Somebody knocks on the pine. */
  knock(hard = 1): void {
    this.wobbleRate += 1.6 * hard;
  }

  /** The overhead box loses a chain. */
  snap(): void {
    this.snapped = true;
  }

  update(dt: number): void {
    this.time += dt;
    const { rig, time: t } = this;
    // The pine first wobbles on its foot, as cardboard does.
    this.wobbleRate += (-this.wobble * 190 - this.wobbleRate * 4.2) * dt;
    this.wobble += this.wobbleRate * dt;
    if (this.tilt > 0) for (const [name, grip] of Scenery.GRIP) this.topples[name].slide(9.8 * Math.sin(this.tilt) - grip, dt);
    for (const [name, q] of Object.entries(this.topples)) {
      const hit = q.step(dt);
      if (hit > 0) this.onHit(Math.min(1, hit));
      if (name === 'pine') {
        q.angle += this.wobble;
        q.pose(rig);
        q.angle -= this.wobble;
      } else q.pose(rig);
    }
    // A cloud on two strings.
    rig.set(B.cloud, m.makeRotationZ(0.012 * Math.sin(t * 0.7)).setPosition(0.03 * Math.sin(t * 0.7), 0, 0));
    if (this.snapped) {
      this.hangRate += (9.8 / TOP_BOX.d) * 1.5 * Math.cos(this.hang) * dt - this.hangRate * 0.9 * dt;
      this.hang += this.hangRate * dt;
    }
    // (It hinges on the chains at its far end.)
    const hinge = v.set(TOP_BOX.x, TOP_BOX.y + 0.45, TOP_BOX.z - TOP_BOX.d / 2);
    m.makeRotationX(this.hang).setPosition(hinge);
    if (this.hang > 1.25 && this.gone < 0) this.gone = 0;
    if (this.gone >= 0) {
      // Down, and away over the back edge.
      this.gone += dt;
      const g = this.gone;
      m.elements[13] -= Math.min(4.9 * g * g, hinge.y + (g > 1.05 ? 4.9 * (g - 1.05) ** 2 * 2 : 0));
      m.elements[14] -= 2.2 * g + 3.1 * g * g;
    }
    rig.set(B.box, m.multiply(n.makeTranslation(-hinge.x, -hinge.y, -hinge.z)));
    if (this.battenLoose) {
      this.battenRate += 9.8 * dt;
      this.battenDrop += this.battenRate * dt;
    }
    rig.set(B.batten, m.makeRotationZ(-0.05 * Math.min(this.battenDrop, 4)).setPosition(0, -this.battenDrop, -0.4 * Math.min(this.battenDrop, 3)));
    // The wind.
    this.blades += this.wind * 17 * dt;
    m.copy(placed(FAN.x, 0, FAN.z, 0, FAN.ry)).multiply(n.makeTranslation(0, 1.35, 0)).multiply(n.makeRotationX(0.02 * Math.sin(t * 3) * this.wind));
    rig.set(B.fanHead, m);
    rig.set(B.fanBlades, m.multiply(n.makeRotationZ(this.blades)));
    rig.set(B.boom, m.makeRotationZ(0.006 * Math.sin(t * 1.1)));
    // The cat is not concerned.
    this.catTurn += (this.catLook - this.catTurn) * (1 - Math.exp(-dt * 2.2));
    m.makeTranslation(CAT.x, CAT.y, CAT.z).multiply(n.makeRotationY(0.15));
    rig.set(B.catBody, m);
    n.makeRotationY(this.catTurn).setPosition(0, 0.42, 0.045);
    rig.set(B.catHead, n.premultiply(m));
    n.makeRotationZ(0.16 * Math.sin(t * 1.3) + 0.08 * Math.sin(t * 2.9)).setPosition(0.02, 0.05, -0.13);
    rig.set(B.catTail, n.premultiply(m));
    rig.flush();
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.rig.dispose();
  }
}

function* build(): Slices<THREE.BufferGeometry> {
  const k = new Kit();
  const { black, steel, rubber, timber, ply } = STUFF;
  yield;

  // The platform's own edge: from close up a world, from the side a table.
  k.at(B.still);
  const { x: X, z: Z } = STAGE;
  for (const s of [-1, 1]) {
    k.box(2 * X, 0.3, 0.04, 0, -0.155, s * Z, ply);
    k.box(0.04, 0.3, 2 * Z, s * X, -0.155, 0, ply);
  }
  k.box(2 * X - 0.04, 0.02, 2 * Z - 0.04, 0, -0.3, 0, timber);
  yield;

  // Pines. Whoever ordered them ordered them by the metre.
  k.at(B.pine, PINE.x, 0, PINE.z, 0.24);
  pine(k, 2.3, 0x3f8f58);
  k.at(B.pineB, -3.5, 0, -3.1, 0.18);
  pine(k, 3.1, 0x357c56);
  k.at(B.pineC, 3.7, 0, -3.5, -0.2);
  pine(k, 2.7, 0x4a9a5c);
  yield;

  // A cloud, on strings, slightly too low.
  k.at(B.cloud, -3.2, 3.72, -4.1, 0.08);
  const puff: [number, number][] = [];
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * 2 * Math.PI;
    const bump = Math.sin(a) > -0.2 ? 0.1 * Math.abs(Math.sin(a * 2.6 + 0.4)) : 0;
    puff.push([Math.cos(a) * (0.95 + bump), Math.max(-0.2, Math.sin(a) * (0.42 + bump * 1.6))]);
  }
  k.cut(puff, 0.03, 0, 0, 0, { color: 0xf6f3ea, gloss: 0.1 }, ply);
  for (const x of [-0.6, 0.55]) k.rod([x, 0.2, 0], [x, 3.4, 0], 0.005, STUFF.white, 4);
  yield;

  // Lamps: a big one overhead on chains, a soft one on a stand, a hard one on a stand.
  k.at(B.box);
  softbox(k, 0, TOP_BOX.w, TOP_BOX.d, placed(TOP_BOX.x, TOP_BOX.y, TOP_BOX.z, Math.PI / 2), 0.34);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.rod([sx * TOP_BOX.w * 0.4, TOP_BOX.y + 0.1, TOP_BOX.z + sz * TOP_BOX.d * 0.42], [sx * TOP_BOX.w * 0.18, 6.6, TOP_BOX.z + sz * TOP_BOX.d * 0.36], 0.009, steel, 4);
  k.at(B.lampR, 4.35, 0, 1.75);
  stand(k, 2.15);
  softbox(k, 2, 1.25, 1.85, lookFrom(0, 2.2, 0, -4.35, 0.75, -1.6), 0.5);
  k.at(B.lampL, -3.35, 0, 1.65);
  stand(k, 2.3);
  spot(k, 3, 0, 2.42, 0, 0.42, 2.05, 1.25);
  yield;

  // The rig: a girder on two towers, spotlights along it, somebody's jacket, and a cat.
  k.at(B.still, 0, 4.3, -0.55);
  truss(k, 8.9);
  for (const x of [-8.7, 8.7]) for (const [dx, dz] of [[-0.16, -0.16], [0.16, -0.16], [0.16, 0.16], [-0.16, 0.16]]) k.at(B.still).rod([x + dx, 0, -0.55 + dz], [x + dx, 4.5, -0.55 + dz], 0.022, steel, 5);
  for (const x of [-8.7, 8.7]) for (let y = 0.3; y < 4.3; y += 0.55) k.rod([x - 0.16, y, -0.39], [x + 0.16, y + 0.4, -0.39], 0.011, steel, 4).box(0.32, 0.02, 0.32, x, y, -0.55, steel);
  k.at(B.still, 0, 4.3, -0.55);
  spot(k, 5, -5.2, -0.42, 0.1, 0.6, 0.95, 1.1);
  spot(k, 5, 5.4, -0.42, 0.1, 0.62, -0.85, 1.1);
  spot(k, 1, -2.1, -0.4, -0.1, 0.25, Math.PI - 0.2, 1.0);
  spot(k, 1, 4.35, -0.4, -0.1, 0.25, Math.PI + 0.15, 1.0);
  k.cable([[-8.7, 0.1, 0.05], [-5.4, 0.18, 0.12], [-2.1, 0.12, 0.05], [0.4, 0.2, 0.1], [4.3, 0.12, 0.05], [8.7, 0.16, 0]], 0.014, rubber);
  cat(k, B.catBody, B.catHead, B.catTail);
  yield;

  // Black flats at the sides, one the wrong way round.
  k.at(B.flatL, -8.5, 0, -1.2, 1.18);
  flat(k, 3.5, 4.9, 0x23252d, 'SKY (SPARE)');
  k.at(B.flatLB, -7.6, 0, -5.2, 0.5);
  flat(k, 3.2, 5.2, 0x2b2e38, 'FLAT 2');
  k.at(B.flatR, 8.5, 0, -1.2, -1.18 + Math.PI);
  flat(k, 3.5, 4.9, 0x23252d, 'WRONG WAY ROUND');
  k.at(B.flatRB, 7.6, 0, -5.2, -0.5);
  flat(k, 3.2, 5.2, 0x2b2e38, 'FLAT 4');
  // The way out, for later.
  k.at(B.flatLB, -7.6, 0, -5.2, 0.5);
  k.box(0.86, 0.34, 0.08, 0.55, 3.72, 0.08, black);
  k.text('EXIT', 0.2, 0.042, 0.55, 3.72, 0.135, glow(0x43ff9a, 0.9));
  yield;

  // The canvas' batten and its ropes.
  k.at(B.batten, 0, 6.12, -6.3);
  k.rod([-6.9, 0, 0], [6.9, 0, 0], 0.045, timber, 8);
  for (let i = 0; i < 9; i++) k.rod([-6.4 + i * 1.6, 0, 0], [-6.4 + i * 1.6, 3.2, 0.1], 0.012, { kind: KIND.cloth, color: 0xd8c79c }, 4);
  yield;

  // A boom, held up by a stand because its person is at lunch too.
  k.at(B.boom);
  k.at(B.boom, 7.1, 0, 4.3);
  stand(k, 2.0, 0.7);
  k.at(B.boom);
  k.rod([8.6, 1.75, 5.2], [1.35, 2.92, 1.72], 0.017, black, 6);
  k.cable([[8.5, 1.72, 5.15], [7.2, 1.6, 4.4], [6.4, 0.4, 4.7], [7.4, 0.03, 5.6], [9.3, 0.03, 5.2]], 0.01, rubber);
  k.m.lathe([[0, -0.26], [0.055, -0.24], [0.085, -0.16], [0.09, 0.1], [0.07, 0.22], [0, 0.26]], 14, B.boom, { kind: KIND.cloth, color: 0x8d8f98, param: 2 }, placed(1.08, 2.83, 1.6, 0.5, -0.45, 1.25));

  windMachine(k, B.still, B.fanHead, B.fanBlades, FAN.x, FAN.z, FAN.ry);

  k.at(B.chair, 2.75, 0, 5.35, Math.PI + 0.42);
  directorsChair(k);

  k.at(B.table, -5.9, 0, 0.6, 0.42);
  sandwichTable(k);

  k.at(B.ladder, -5.75, 0, -3.1, 0.5);
  ladder(k, 2.4);

  k.at(B.cases, 6.9, 0, -2.5, -0.5);
  flightCase(k, 1.5, 0.75, 0.75, 0, 'HILLS');
  k.at(B.cases, 6.85, 0, -2.52, -0.62);
  flightCase(k, 1.0, 0.5, 0.6, 0.76, 'HILLS (SMALL)');
  k.at(B.cases, -7.7, 0, -2.4, 0.8);
  flightCase(k, 1.4, 0.9, 0.75, 0, 'ROAD, 40 M');
  k.at(B.cases, 6.4, 0, 5.6, -0.8);
  flightCase(k, 1.1, 0.6, 0.7, 0, 'APPLAUSE');
  yield;

  // Cables: from every lamp to somewhere they should not go.
  k.at(B.still);
  k.cable([[-3.35, 0.03, 1.65], [-4.4, 0.03, 2.6], [-5.6, 0.03, 1.5], [-7.0, 0.03, 1.9], [-9.5, 0.03, 1.4]], 0.016, rubber);
  k.cable([[4.35, 0.03, 1.75], [4.9, 0.03, 2.9], [6.6, 0.03, 2.7], [7.8, 0.03, 3.4], [9.5, 0.03, 2.2]], 0.016, rubber);
  k.cable([[FAN.x, 0.03, FAN.z], [6.6, 0.03, 0.4], [7.0, 0.03, -0.9], [8.2, 0.03, -0.2], [9.5, 0.03, 0.4]], 0.02, { color: 0xff7a1f, gloss: 0.4 });
  k.cable([[-2.2, 0.03, 7.6], [0.4, 0.03, 6.6], [2.2, 0.03, 7.1], [4.6, 0.03, 6.2], [9.5, 0.03, 6.9]], 0.016, rubber);
  yield;

  // The board somebody claps, waiting by the chair.
  k.at(B.chair, 1.62, 0, 4.7, 0.3, -0.32);
  k.box(0.42, 0.3, 0.012, 0, 0.17, 0, { color: 0x1b1d22, gloss: 0.2 });
  for (let i = 0; i < 6; i++) k.box(0.07, 0.045, 0.014, -0.175 + i * 0.07, 0.345, 0, { color: i % 2 ? 0xf4efe2 : 0x1b1d22, gloss: 0.3 }), k.box(0.07, 0.045, 0.014, -0.165 + i * 0.068, 0.415 + i * 0.012, 0, { color: i % 2 ? 0x1b1d22 : 0xf4efe2, gloss: 0.3 }, 0, 0, 0.18);
  k.text('A CAR', 0.075, 0.014, 0, 0.225, 0.008, { color: 0xf4efe2, gloss: 0.1 });
  k.text('TAKE 212', 0.05, 0.01, 0, 0.12, 0.008, { color: 0xf4efe2, gloss: 0.1 });
  yield;
  return k.build('studio-scenery');
}

/** At x, y, z with +z towards a point (both in the prop's frame). */
function lookFrom(x: number, y: number, z: number, tx: number, ty: number, tz: number): THREE.Matrix4 {
  const at = new THREE.Vector3(x, y, z);
  const to = new THREE.Vector3(tx - x, ty - y, tz - z).normalize();
  const side = new THREE.Vector3(0, 1, 0).cross(to).normalize();
  return new THREE.Matrix4().makeBasis(side, new THREE.Vector3().crossVectors(to, side), to).setPosition(at);
}
