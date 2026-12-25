/**
 * The property department: makes, places and moves the stage furniture (`story/pieces.ts` says what
 * there is). Everything stiff is an instance in one toy batch, a piece being one or a few of them (a
 * house and its door); what bends is in one mesh of hoses. A model is built when it is first asked for;
 * a mission can have its set built ahead, a slice between frames (`prepare`).
 */
import * as THREE from 'three';
import type { Vec3 } from '../../contracts/world';
import { Atlas } from '../../life/kit/atlas';
import { Later } from '../../life/kit/slices';
import { Toy } from '../../life/kit/toy';
import { LOOK, ToyBatch } from '../../life/kit/toyBatch';
import { melon } from '../../life/traffic/models/odd';
import { GROUND_RADIUS } from '../../world/chart';
import type { Piece, PieceKind, PieceMaker } from '../pieces';
import { paintSets } from './art';
import { Hoses } from './hoses';
import { frontDoor, HINGE, nanasHouse } from './house';
import { BUTTON, button, clampomatic, JAW, jaw, rightJaw } from './machine';
import * as models from './models';
import { COLOURS } from './stuffs';

/** Instances for one story's worth of furniture: the credits alone put up fifty letters. */
const SLOTS = 192;
const VERTICES = 170_000;
const INDICES = 620_000;

type Build = (t: Toy) => void;

/** Every shape by name; `letter:A` and `wreckage:3` are made to order. */
const SHAPES: Record<string, Build> = {
  podium: models.podium,
  lectern: models.lectern,
  deliveryBay: models.deliveryBay,
  hat: (t) => models.hat(t),
  smallHat: (t) => models.hat(t, true),
  clamp: models.clamp,
  clampomatic,
  button,
  jaw,
  rightJaw,
  pen: models.pen,
  pram: (t) => models.pram(t, melon),
  questionMark: models.questionMark,
  finish: models.finish,
  blower: models.blower,
  dancerFace: models.dancerFace,
  nanasHouse,
  frontDoor,
  arm: models.arm,
  glove: (t) => models.glove(t),
  gloveGrip: (t) => models.glove(t, true),
  balloon: models.balloon,
  hungTable: models.hungTable,
  iceCream: models.iceCream,
  sunglasses: models.sunglasses,
  lostGlove: models.lostGlove,
  tornBoard: models.tornBoard,
};

/** What a piece is made of, for having it ready before it is wanted. */
const PARTS: Partial<Record<PieceKind, readonly string[]>> = {
  clampomatic: ['clampomatic', 'button', 'jaw', 'rightJaw'],
  beacon: ['blower', 'dancerFace'],
  nanasHouse: ['nanasHouse', 'frontDoor'],
  longArm: ['glove', 'gloveGrip'],
};

export interface SetsOptions {
  /** The atlas's real size: half on phones. */
  atlas?: number;
}

export class SetPieces implements PieceMaker {
  readonly group = new THREE.Group();
  readonly batch: ToyBatch;
  readonly hoses = new Hoses();
  private readonly atlas: Atlas;
  private readonly later = new Later();
  private readonly shapes = new Map<string, number>();
  private readonly free: number[] = [];
  private readonly pieces = new Set<SetPiece>();
  time = 0;

  constructor(o: SetsOptions = {}) {
    this.atlas = new Atlas(o.atlas ?? 2048, 'sets', paintSets);
    this.batch = new ToyBatch('sets', { instances: SLOTS, vertices: VERTICES, indices: INDICES, atlas: this.atlas.texture, mid: 34, far: 90, shadow: 130, smallest: 0.0012, ground: GROUND_RADIUS });
    for (let i = SLOTS - 1; i >= 0; i--) this.free.push(i);
    this.group.name = 'sets';
    this.group.add(this.batch, this.hoses.mesh);
    this.group.matrixAutoUpdate = false;
    this.later.add(this.atlas.make());
  }

  /** Has the models of some pieces built between the next frames. */
  prepare(kinds: readonly PieceKind[], letters = ''): void {
    const names = [...kinds.flatMap((k) => PARTS[k] ?? (SHAPES[k] ? [k] : [])), ...[...new Set(letters)].map((c) => `letter:${c}`)];
    this.later.add(this.building(names));
  }

  private *building(names: readonly string[]): Generator<void> {
    for (const n of names) {
      if (this.shapes.has(n)) continue;
      this.shape(n);
      yield;
    }
  }

  /** A shape's number, built now if it is not there yet. */
  shape(name: string): number {
    const known = this.shapes.get(name);
    if (known !== undefined) return known;
    const [kind, what] = name.split(':');
    const build: Build = kind === 'letter' ? (t) => models.letter(t, what) : kind === 'wreckage' ? (t) => models.wreckage(t, Number(what)) : SHAPES[name];
    const versions = [0, 1, 2].map((detail) => {
      const t = new Toy(detail);
      build(t);
      return t.finish();
    });
    const id = this.batch.addShape(versions);
    for (const g of versions) g.dispose();
    this.shapes.set(name, id);
    return id;
  }

  make(kind: PieceKind, o: { text?: string; colour?: number; seed?: number } = {}): Piece {
    const seed = o.seed ?? 0;
    const colour = o.colour ?? COLOURS[Math.abs(seed) % COLOURS.length];
    const piece = this.build(kind, seed, colour, o.text ?? '');
    this.pieces.add(piece);
    return piece;
  }

  private build(kind: PieceKind, seed: number, colour: number, text: string): SetPiece {
    switch (kind) {
      case 'letters':
        return new SetPiece(this, [`letter:${text || '?'}`], colour);
      case 'questionMark':
        return new SetPiece(this, ['questionMark'], 0xff6b57);
      case 'wreckage':
        return new SetPiece(this, [`wreckage:${seed % 3}`], colour);
      case 'nanasHouse':
        return new NanasHouse(this);
      case 'clampomatic':
        return new ClampOMatic(this);
      case 'pram':
        return new Pram(this);
      case 'beacon':
        return new AirDancer(this, seed, colour);
      case 'longArm':
        return new LongArm(this);
      case 'sunglasses':
        return new Sunglasses(this);
      case 'balloon':
        return new Balloon(this, colour);
      case 'hungTable':
        return new HungTable(this);
      default:
        return new SetPiece(this, [kind], colour);
    }
  }

  slot(): number {
    return this.free.pop() ?? -1;
  }

  give(slot: number): void {
    if (slot < 0) return;
    this.batch.show(slot, -1);
    this.free.push(slot);
  }

  drop(p: SetPiece): void {
    this.pieces.delete(p);
  }

  /** Once a frame, after the story has moved its things. */
  update(dt: number): void {
    this.time += dt;
    this.hoses.begin();
    for (const p of this.pieces) p.draw(this.time, dt);
    this.hoses.end();
    this.batch.commit();
  }

  /** Everything still wanted, now. */
  finish(): void {
    this.later.finish();
  }

  dispose(): void {
    this.later.cancel();
    this.batch.dispose();
    this.hoses.dispose();
    this.atlas.dispose();
  }
}

// ---------------------------------------------------------------------------------------------

const X = new THREE.Vector3();
const Y = new THREE.Vector3();
const Z = new THREE.Vector3();
const E = new THREE.Euler(0, 0, 0, 'YXZ');
const R = new THREE.Matrix4();
const L = new THREE.Matrix4();
const colourOf = new THREE.Color();

/** A piece: a frame in the world and the parts that stand in it. */
class SetPiece implements Piece {
  protected readonly slots: number[] = [];
  /** Where it stands: the frame (left, up, forward) and its foot, planet-local metres. */
  protected readonly frame = new THREE.Matrix4();
  protected readonly end = new THREE.Vector3();
  protected readonly params = new Map<string, number>();
  private readonly shapes: number[];
  private readonly spun = new THREE.Euler(0, 0, 0, 'YXZ');
  private size = 1;
  private shown = true;
  /** Not drawn before it has been put somewhere. */
  private placed = false;
  private gone = false;
  private moved = true;

  constructor(
    protected readonly sets: SetPieces,
    parts: readonly string[],
    colour = 0xffffff,
  ) {
    this.shapes = parts.map((p) => sets.shape(p));
    colourOf.set(colour);
    for (const _ of parts) {
      const slot = sets.slot();
      this.slots.push(slot);
      if (slot < 0) continue;
      const look = sets.batch.look;
      const k = slot * LOOK.size;
      look.fill(0, k, k + LOOK.size);
      look[k + LOOK.paint] = colourOf.r;
      look[k + LOOK.paint + 1] = colourOf.g;
      look[k + LOOK.paint + 2] = colourOf.b;
      look[k + LOOK.livery] = -1;
      look[k + LOOK.plate] = -1;
      look[k + LOOK.window] = 1;
    }
    sets.batch.touch();
  }

  place(p: Vec3, ahead: Vec3, up?: Vec3): void {
    if (up) Y.set(up.x, up.y, up.z);
    else Y.set(p.x, p.y, p.z);
    Y.normalize();
    Z.set(ahead.x, ahead.y, ahead.z);
    X.crossVectors(Y, Z);
    if (X.lengthSq() < 1e-8) X.crossVectors(Y, Z.set(0.31, 0.2, 0.93));
    X.normalize();
    Z.crossVectors(X, Y);
    this.frame.makeBasis(X, Y, Z).setPosition(p.x, p.y, p.z);
    this.placed = this.moved = true;
  }

  turn(pitch: number, yaw: number, roll: number): void {
    this.spun.set(pitch, yaw, roll, 'YXZ');
    this.moved = true;
  }

  scale(s: number): void {
    this.size = s;
    this.moved = true;
  }

  reachTo(p: Vec3): void {
    this.end.set(p.x, p.y, p.z);
    this.moved = true;
  }

  set(param: string, value: number): void {
    this.params.set(param, value);
    this.moved = true;
  }

  get visible(): boolean {
    return this.shown;
  }

  set visible(on: boolean) {
    this.shown = on;
    this.moved = true;
  }

  remove(): void {
    if (this.gone) return;
    this.gone = true;
    for (const s of this.slots) this.sets.give(s);
    this.sets.drop(this);
  }

  protected get drawn(): boolean {
    return this.shown && this.placed && !this.gone;
  }

  protected param(name: string): number {
    return this.params.get(name) ?? 0;
  }

  /** Writes what has changed into the batch. */
  draw(time: number, dt: number): void {
    this.live(time, dt);
    if (!this.moved) return;
    this.moved = false;
    for (let i = 0; i < this.slots.length; i++) this.sets.batch.show(this.slots[i], this.drawn ? this.shapes[i] : -1);
    if (!this.drawn) return;
    E.copy(this.spun);
    R.makeRotationFromEuler(E).premultiply(this.frame);
    for (let i = 0; i < this.slots.length; i++) this.part(i, R);
  }

  /** Puts one part into the piece's frame; `local` moves it within. */
  protected part(i: number, whole: THREE.Matrix4, local?: THREE.Matrix4): void {
    const slot = this.slots[i];
    if (slot < 0) return;
    const m = local ? L.multiplyMatrices(whole, local) : whole;
    const e = m.elements;
    // A part's own place grows with the piece.
    const s = this.size;
    const f = this.frame.elements;
    const px = f[12] + (e[12] - f[12]) * s, py = f[13] + (e[13] - f[13]) * s, pz = f[14] + (e[14] - f[14]) * s;
    this.sets.batch.place(slot, px, py, pz, e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10], s);
  }

  /** What moves by itself, every frame. */
  protected live(_time: number, _dt: number): void {}

  protected look(part: number, field: keyof typeof LOOK, value: number): void {
    const slot = this.slots[part];
    if (slot < 0) return;
    this.sets.batch.look[slot * LOOK.size + LOOK[field]] = value;
    this.sets.batch.touch();
  }

  protected touch(): void {
    this.moved = true;
  }
}

const HINGED = new THREE.Matrix4();
const TURN = new THREE.Matrix4();

/** The door opens inwards (`door`), the lamps come up (`light`). */
class NanasHouse extends SetPiece {
  constructor(sets: SetPieces) {
    super(sets, ['nanasHouse', 'frontDoor']);
    this.set('light', 0);
  }

  protected override part(i: number, whole: THREE.Matrix4): void {
    if (i === 0) return super.part(0, whole);
    HINGED.makeTranslation(...HINGE).multiply(TURN.makeRotationY(this.param('door') * 1.75));
    super.part(1, whole, HINGED);
  }

  override set(param: string, value: number): void {
    super.set(param, value);
    if (param !== 'light') return;
    // There is always a lamp on. With the door open there are all of them.
    for (const p of [0, 1]) {
      this.look(p, 'head', 0.1 + 0.16 * value);
      this.look(p, 'window', 1.1 + 0.9 * value);
    }
  }
}

/** Jaws (`jaw`: 0 shut … 1 wide), and what it looks like when it has overdone it (`heat`). */
class ClampOMatic extends SetPiece {
  private open = 0;
  private readonly was = new THREE.Vector3();

  constructor(sets: SetPieces) {
    super(sets, ['clampomatic', 'button', 'jaw', 'rightJaw']);
    this.look(0, 'head', 0.5);
  }

  protected override part(i: number, whole: THREE.Matrix4): void {
    if (i === 0) return super.part(0, whole);
    if (i === 1) {
      HINGED.makeTranslation(BUTTON[0], BUTTON[1], BUTTON[2]);
    } else {
      const s = i === 2 ? 1 : -1;
      HINGED.makeTranslation(JAW[0] * s, JAW[1], JAW[2]).multiply(TURN.makeRotationY(s * (0.72 * this.open - 0.06)));
    }
    super.part(i, whole, HINGED);
  }

  protected override live(time: number, dt: number): void {
    // The jaws snap rather than swing.
    const before = this.open;
    this.open += (this.param('jaw') - this.open) * Math.min(1, dt * 16);
    if (Math.abs(this.open - before) > 1e-4) this.touch();
    const heat = this.param('heat');
    const flash = 0.5 + 0.5 * Math.sin(time * 14);
    this.look(0, 'beacon', 0.25 + heat * flash);
    this.look(0, 'tail', 0.1 + heat * (0.6 + 0.6 * flash));
    this.look(1, 'tail', 0.12 + heat * (0.5 + 0.9 * flash));
    // Its wheels turn as far as it has come.
    const e = this.frame.elements;
    const w = this.was;
    const step = (e[12] - w.x) * e[8] + (e[13] - w.y) * e[9] + (e[14] - w.z) * e[10];
    w.set(e[12], e[13], e[14]);
    if (Math.abs(step) < 2) {
      this.rolled = (this.rolled + step / 0.68) % (Math.PI * 2);
      this.look(0, 'spin', this.rolled);
    }
  }
  private rolled = 0;
}

class Pram extends SetPiece {
  constructor(sets: SetPieces) {
    super(sets, ['pram'], 0x343c7a);
  }

  override set(param: string, value: number): void {
    super.set(param, value);
    if (param === 'roll') this.look(0, 'spin', (value / 0.3) % (Math.PI * 2));
  }
}

class Sunglasses extends SetPiece {
  constructor(sets: SetPieces) {
    super(sets, ['sunglasses']);
    // They are only ever seen with the sun behind them: the glints shine by themselves.
    this.look(0, 'head', 0.7);
  }
}

class Balloon extends SetPiece {
  constructor(sets: SetPieces, colour: number) {
    super(sets, ['balloon'], colour);
  }

  protected override live(time: number): void {
    // The burner breathes: a long roar now and then, a pilot light between.
    const roar = Math.max(0, Math.sin(time * 0.9)) ** 3;
    this.look(0, 'head', 0.12 + 0.6 * roar * (0.85 + 0.15 * Math.sin(time * 37)));
  }
}

/** Table three, its candles, and the crane's rope from the hook up to where it is let down from. */
class HungTable extends SetPiece {
  private readonly rope = new THREE.Color(0x3a3f44);

  constructor(sets: SetPieces) {
    super(sets, ['hungTable']);
  }

  protected override live(time: number): void {
    this.look(0, 'head', 0.6 + 0.12 * Math.sin(time * 9) * Math.sin(time * 5.3));
    if (!this.drawn || this.end.lengthSq() < 1) return;
    PATH[0].set(0, models.HOOK + 0.5, 0).applyMatrix4(this.frame);
    PATH[1].copy(this.end);
    const e = this.frame.elements;
    this.sets.hoses.tube(PATH, 2, 6, () => 0.06, () => this.rope, X.set(e[0], e[1], e[2]));
  }
}

const PATH = Array.from({ length: 96 }, () => new THREE.Vector3());
const REF = new THREE.Vector3();
const TIP = new THREE.Matrix4();

/** From here to there, however far that is: a hose with a slow wave in it and a glove on the end. */
class LongArm extends SetPiece {
  private readonly from = new THREE.Vector3();
  private readonly colour = new THREE.Color(0x2b2a33);
  /** What black rubber looks like against a black sky with the sun on it. */
  private readonly sunlit = new THREE.Color(0xc9d6ff);

  constructor(sets: SetPieces) {
    super(sets, ['glove', 'gloveGrip']);
  }

  protected override live(time: number): void {
    if (!this.drawn) return;
    this.touch();
    const e = this.frame.elements;
    this.from.set(e[12], e[13], e[14]);
    const long = this.from.distanceTo(this.end);
    Z.subVectors(this.end, this.from).normalize();
    REF.set(e[4], e[5], e[6]);
    X.crossVectors(REF, Z);
    if (X.lengthSq() < 1e-6) X.set(e[0], e[1], e[2]);
    X.normalize();
    // A rope's worth of slack: more the longer it is, none at either end.
    const n = Math.min(PATH.length, 12 + Math.floor(Math.sqrt(long) * 2.4));
    // From far enough off to see where it goes, it has to be drawn with a thicker pen, in a colour that shows.
    const far = this.param('thick') > 1;
    const thick = Math.max(models.HOSE, this.param('thick'));
    const colour = far ? this.sunlit : this.colour;
    const sway = far ? long * 0.016 : Math.min(long * 0.02, 5);
    for (let i = 0; i < n; i++) {
      // Closer together near the ends, which is where anybody ever looks at it from.
      const f = 0.5 - 0.5 * Math.cos((i / (n - 1)) * Math.PI);
      const w = Math.sin(f * Math.PI);
      PATH[i].copy(this.from).addScaledVector(Z, long * f);
      PATH[i].addScaledVector(X, sway * w * Math.sin(f * 7 - time * 2.2));
      PATH[i].addScaledVector(REF, sway * 0.5 * w * Math.sin(f * 5 + time * 1.4));
    }
    this.sets.hoses.tube(PATH, n, 10, () => thick, () => colour, X);
  }

  protected override part(i: number, _whole: THREE.Matrix4): void {
    const slot = this.slots[i];
    if (slot < 0) return;
    const grip = this.param('grip') > 0.5;
    if ((i === 1) !== grip) return this.sets.batch.show(slot, -1);
    // Its fingers point on along the arm; its palm looks the way the piece does, as near as that can be.
    Y.subVectors(this.end, this.from).normalize();
    const e = this.frame.elements;
    X.set(e[4], e[5], e[6]);
    if (Math.abs(X.dot(Y)) > 0.95) X.set(e[0], e[1], e[2]);
    X.cross(Y).normalize();
    Z.crossVectors(X, Y);
    TIP.makeBasis(X, Y, Z).setPosition(this.end);
    const t = TIP.elements;
    this.sets.batch.place(slot, t[12], t[13], t[14], t[0], t[1], t[2], t[4], t[5], t[6], t[8], t[9], t[10], Math.max(1.5, 11 * this.param('thick')));
  }
}

const HEAD = new THREE.Matrix4();
const black = new THREE.Color(0x24232a);

/** Somebody from the car trade: six metres of cloth with a fan up its leg, waving everybody on. */
class AirDancer extends SetPiece {
  private readonly cloth: THREE.Color;
  private readonly dark: THREE.Color;
  private readonly phase: number;
  private readonly face = new THREE.Matrix4();

  constructor(sets: SetPieces, seed: number, colour: number) {
    super(sets, ['blower', 'dancerFace'], colour);
    this.cloth = new THREE.Color(colour);
    this.dark = this.cloth.clone().lerp(black, 0.18);
    this.phase = seed * 2.399;
  }

  protected override live(time: number): void {
    if (!this.drawn) return;
    this.touch();
    const e = this.frame.elements;
    X.set(e[0], e[1], e[2]);
    Y.set(e[4], e[5], e[6]);
    Z.set(e[8], e[9], e[10]);
    const t = time + this.phase;
    // Now and then the air goes out of it, and comes back.
    const puff = 1 - 0.42 * Math.max(0, Math.sin(t * 0.83)) ** 6;
    const high = 5.4;
    const n = 20;
    let x = 0, y = 0.9, z = 0;
    let shoulder = 0;
    const lean = (f: number): number => (0.5 * Math.sin(t * 3.1 - f * 4.2) + 0.33 * Math.sin(t * 5.3 - f * 6.6) + (1 - puff) * 1.6) * f;
    const nod = (f: number): number => (0.32 * Math.sin(t * 2.3 - f * 3.7 + 1) + (1 - puff) * 0.8) * f;
    const at = (i: number, out: THREE.Vector3): void => {
      out.set(e[12], e[13], e[14]).addScaledVector(X, x).addScaledVector(Y, y).addScaledVector(Z, z);
      void i;
    };
    for (let i = 0; i < n; i++) {
      at(i, PATH[i]);
      if (i === 13) shoulder = i;
      const f = i / (n - 1);
      const a = lean(f), b = nod(f);
      const step = (high * (0.7 + 0.3 * puff)) / (n - 1);
      x += Math.sin(a) * step;
      z += Math.sin(b) * Math.cos(a) * step;
      y += Math.cos(a) * Math.cos(b) * step;
    }
    const hoses = this.sets.hoses;
    const wrinkle = (i: number): number => (i === n - 1 ? 0.02 : i === n - 2 ? 0.27 : 0.33 + 0.018 * Math.sin(i * 2.6 + t * 9) - (i === 0 ? 0.05 : 0));
    hoses.tube(PATH, n, 14, wrinkle, (i) => (i % 4 === 3 ? this.dark : this.cloth), Z);
    // The face, in the middle of its head, square to its neck.
    const top = PATH[n - 4], neck = PATH[n - 6];
    REF.subVectors(top, neck).normalize();
    HEAD.makeBasis(X.crossVectors(REF, Z).normalize(), REF, Z.crossVectors(X, REF)).setPosition(PATH[n - 4]);
    this.face.copy(HEAD);
    // Arms: thrown about by everything the body does, a moment later.
    const root = new THREE.Vector3().copy(PATH[shoulder]);
    X.set(e[0], e[1], e[2]);
    Y.set(e[4], e[5], e[6]);
    Z.set(e[8], e[9], e[10]);
    for (const s of [1, -1]) {
      let ax = s * 0.24, ay = 0, az = 0;
      const m = 9;
      for (let i = 0; i < m; i++) {
        PATH[i].copy(root).addScaledVector(X, ax).addScaledVector(Y, ay).addScaledVector(Z, az);
        const f = i / (m - 1);
        const a = 0.9 * Math.sin(t * 4.3 + s - f * 3) + 0.5 - (1 - puff) * 1.5;
        const b = 0.6 * Math.sin(t * 3.4 - f * 2.4 + s * 2);
        ax += s * Math.cos(a) * 0.22;
        ay += Math.sin(a) * 0.22;
        az += Math.sin(b) * 0.1;
      }
      hoses.tube(PATH, m, 10, (i) => (i === m - 1 ? 0.03 : 0.16 - 0.006 * i), (i) => (i === 7 ? this.dark : this.cloth), Z);
    }
  }

  protected override part(i: number, whole: THREE.Matrix4): void {
    if (i === 0) return super.part(0, whole);
    const slot = this.slots[1];
    if (slot < 0) return;
    const t = this.face.elements;
    this.sets.batch.place(slot, t[12], t[13], t[14], t[0], t[1], t[2], t[4], t[5], t[6], t[8], t[9], t[10], 1);
  }
}
