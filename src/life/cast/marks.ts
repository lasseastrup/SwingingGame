/**
 * The mark over somebody who has something to say: a fat, glossy question mark with a pale rim, like
 * an enamel badge, that will not stand still. It turns to whoever is looking and grows with distance,
 * so it can be read from a block away without being a balloon close up. `done` is a tick that pops
 * up, enjoys its moment and goes.
 */
import type { LifeFocus } from '../../contracts/life';
import type { Vec3 } from '../../contracts/world';
import type { Mark, Player } from './player';
import type { Model, ModelSource, Troupe } from './troupe';
import { baseLook, writeLook } from './puppet/look';
import { INK, NODE } from './puppet/layout';
import { PuppetGeometryBuilder } from './puppet/geometry';
import { newStand, setNode, stretchNode, writeMisc, writeNode, writeRoot } from './puppet/rig';
import { Shape, curve, type V3 } from './puppet/shape';
import { hypot } from './puppet/hypot';

const { sin, cos, max, min, exp, PI } = Math;

const HOOK: V3[] = [[-0.25, 0.79, 0], [-0.17, 0.98, 0], [0.03, 1.03, 0], [0.22, 0.92, 0], [0.22, 0.72, 0], [0.08, 0.58, 0], [0.0, 0.47, 0], [0.0, 0.36, 0]];
const TICK: V3[] = [[-0.3, 0.52, 0], [-0.09, 0.27, 0], [0.34, 0.86, 0]];

/** A stroke, and behind it the same one wider and flat: the rim. */
function stroke(s: Shape, path: V3[], r: number, near: boolean): void {
  s.ink(INK.prop, 1).tube(path, r, { cap: near ? 4 : 2, ref: [0, 0, 1] });
  // Thin from front to back: its full width lies in the plane.
  const [a, b] = path;
  s.ink(INK.prop2, 0.5).tube(path.map(([x, y]) => [x, y, -0.05] as V3), r + 0.06, { cap: near ? 4 : 2, flat: 0.4, ref: [b[1] - a[1], a[0] - b[0], 0] });
}

const QUESTION: ModelSource = {
  key: 'mark-question',
  build(near, instances) {
    const s = new Shape(1);
    s.on(NODE.a);
    stroke(s, curve(HOOK, near ? 4 : 2), 0.1, near);
    s.on(NODE.b).ink(INK.prop, 1).blob({ at: [0, 0.115, 0], r: [0.118, 0.118, 0.112], rings: near ? 9 : 6 });
    s.ink(INK.prop2, 0.5).blob({ at: [0, 0.115, -0.055], r: [0.18, 0.18, 0.07], rings: near ? 9 : 6 });
    return new PuppetGeometryBuilder().shape(s, near ? 14 : 8).build(instances);
  },
};

const DONE: ModelSource = {
  key: 'mark-done',
  build(near, instances) {
    const s = new Shape(1);
    s.on(NODE.a);
    stroke(s, TICK, 0.105, near);
    return new PuppetGeometryBuilder().shape(s, near ? 14 : 8).build(instances);
  },
};

export const MARKS = [QUESTION, DONE];

const stand = newStand();
const at = { x: 0, y: 0, z: 0 };

export class Badge implements Mark {
  private kind: 'question' | 'done' | null = null;
  private row = -1;
  private readonly question: Model;
  private readonly done: Model;
  private t = 0;
  /** Seconds since it was told to go, or −1. */
  private going = -1;

  constructor(private readonly troupe: Troupe, private readonly seed: number) {
    this.question = troupe.model(QUESTION);
    this.done = troupe.model(DONE);
  }

  set(kind: 'question' | 'done' | null): void {
    if (kind === this.kind) return;
    if (kind === null) {
      if (this.going < 0) this.going = 0;
      return;
    }
    this.kind = kind;
    this.t = 0;
    this.going = -1;
    if (this.row < 0) this.row = this.troupe.row();
    const look = baseLook();
    look.ink = kind === 'question' ? { prop: 0xff5a47, prop2: 0xfff6e2 } : { prop: 0x1fbf8f, prop2: 0xfff6e2 };
    writeLook(this.troupe.looks, this.row, look);
    this.troupe.dressed();
  }

  update(dt: number, who: Player, f: LifeFocus): void {
    if (this.kind === null) return;
    this.t += dt;
    if (this.kind === 'done' && this.t > 1.5 && this.going < 0) this.going = 0;
    if (this.going >= 0) {
      this.going += dt;
      if (this.going > 0.32) {
        this.kind = null;
        this.going = -1;
        this.troupe.release(this.row);
        this.row = -1;
        return;
      }
    }
    if (!who.visible) return;
    const t = this.t;
    who.head(at);
    const over = who.part.over ?? 0;
    at.x += who.stand.ux * over;
    at.y += who.stand.uy * over;
    at.z += who.stand.uz * over;
    // Out with a spring, in with a hop.
    const pop = 1 - exp(-t * 9) * cos(t * 17);
    const gone = this.going < 0 ? 0 : this.going / 0.32;
    const c = f.camera;
    const far = hypot(c.x - at.x, c.y - at.y, c.z - at.z);
    const big = min(3.4, max(1, far / 17));
    const size = max(0.001, pop * (1 + 0.35 * sin(gone * PI) - gone)) * 0.82 * big;
    this.face(who, c);
    // It bounces like a ball that has somewhere to be; every so often it cannot help itself and spins.
    const beat = t * 1.25 + this.seed;
    const u = beat - Math.floor(beat);
    const h = 4 * u * (1 - u);
    const land = exp(-u * 13) + exp(-(1 - u) * 26) * 0.6;
    const every = (t * 0.16 + this.seed) % 1;
    const twirl = every > 0.88 ? ease((every - 0.88) / 0.12) * PI * 2 : 0;
    const yaw = 0.3 * sin(t * 1.3 + this.seed * 6) + twirl;
    const out = this.troupe.poses;
    writeRoot(out, this.row, stand, size, yaw, 0, 0.09 * sin(t * 2.1 + this.seed * 9), (0.16 + 0.2 * h) * big + gone * 0.4);
    // The hook squashes on to the dot, the dot on to nothing.
    const sq = 0.17 * land;
    setNode(NODE.a, 0, 0.05 * h - 0.05 * land, 0, 0, 0, 0.1 * sin(t * 3.3));
    squash(NODE.a, 1 - sq);
    writeNode(out, this.row, NODE.a);
    setNode(NODE.b, 0, 0.012 * land, 0);
    squash(NODE.b, 1 - sq * 1.7);
    writeNode(out, this.row, NODE.b);
    // Enamel shines by itself a little; at night it is a lamp.
    writeMisc(out, this.row, 0.3, 0.07 + 0.55 * f.night, 0, 0);
    this.troupe.draw(this.kind === 'done' ? this.done : this.question, this.row, far < 30, false);
  }

  /** Upright over the head, its face to the camera. */
  private face(who: Player, c: Vec3): void {
    const s = who.stand;
    stand.x = at.x;
    stand.y = at.y;
    stand.z = at.z;
    const l = hypot(at.x, at.y, at.z) || 1;
    // Marks stand upright even when their owner does not.
    const ux = who.upright ? s.ux : at.x / l, uy = who.upright ? s.uy : at.y / l, uz = who.upright ? s.uz : at.z / l;
    let x = c.x - at.x, y = c.y - at.y, z = c.z - at.z;
    const d = x * ux + y * uy + z * uz;
    x -= ux * d;
    y -= uy * d;
    z -= uz * d;
    const n = hypot(x, y, z);
    if (n > 1e-3) {
      stand.fx = x / n;
      stand.fy = y / n;
      stand.fz = z / n;
    } else {
      stand.fx = s.fx;
      stand.fy = s.fy;
      stand.fz = s.fz;
    }
    stand.ux = ux;
    stand.uy = uy;
    stand.uz = uz;
    stand.lx = uy * stand.fz - uz * stand.fy;
    stand.ly = uz * stand.fx - ux * stand.fz;
    stand.lz = ux * stand.fy - uy * stand.fx;
  }

  release(): void {
    if (this.row >= 0) this.troupe.release(this.row);
    this.row = -1;
    this.kind = null;
  }
}

const ease = (x: number) => {
  const t = min(1, max(0, x));
  return t * t * (3 - 2 * t);
};

/** Flatten a node along its up, about its origin, keeping its bulk. */
function squash(node: number, k: number): void {
  const w = 1 / Math.sqrt(max(0.2, k));
  stretchNode(node, w, k, w);
}
