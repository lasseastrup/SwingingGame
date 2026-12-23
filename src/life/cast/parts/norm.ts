/**
 * Inspector Norm, Department of Normal Vehicles: a beige coat to the ground, a regulation hat, the
 * smallest moustache the rules allow, and a clipboard. He does not walk, he glides, and nobody has
 * ever seen his feet. (`coatOpen`: because he has wheels.)
 */
import type { ActorOptions } from '../../../contracts/story';
import type { Human, Style } from '../human';
import type { Player } from '../player';
import type { ModelSource } from '../troupe';
import { Bob, Dangle } from '../puppet/dangle';
import { PuppetGeometryBuilder, type ClothPoint } from '../puppet/geometry';
import { baseLook } from '../puppet/look';
import { INK, LIMB, NODE, REST } from '../puppet/layout';
import { P, nodePoint, nodes, pivotNode, setNode, stretchNode, writeNode } from '../puppet/rig';
import { Shape, curve } from '../puppet/shape';
import { GESTURES, drift } from '../puppet/acting';
import { onHead } from './kit';

const { sin, cos, max, min, abs, PI, exp } = Math;

const HEAD_H = 1.12;
/** Where the hat sits, on the head's node. */
const HAT_Y = (REST.headUp + 0.115) * HEAD_H;
const HAT_Z = -0.012;

const soft = (a: number, b: number, x: number) => {
  const t = min(1, max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Piecewise linear through a list of (x, y), smoothed at the joints by nobody. */
const table = (t: readonly (readonly [number, number])[], x: number): number => {
  for (let i = 1; i < t.length; i++) if (x <= t[i][0]) return t[i - 1][1] + ((t[i][1] - t[i - 1][1]) * max(0, x - t[i - 1][0])) / (t[i][0] - t[i - 1][0]);
  return t[t.length - 1][1];
};

/** The coat's girth by height (m): shoulders, a waist, and a hem like a bell. */
const GIRTH = [[0.0, 0.262], [0.12, 0.246], [0.3, 0.218], [0.45, 0.198], [0.56, 0.186], [0.66, 0.187], [0.78, 0.187], [0.84, 0.178], [0.885, 0.15], [0.92, 0.112], [0.95, 0.094]] as const;

/** Which nodes a point of the coat hangs on: chest, hips, and the hem that lags behind (node a). */
const hung = (y: number): Pick<ClothPoint, 'node' | 'node2' | 'blend'> =>
  y > 0.5 ? { node: NODE.chest, node2: NODE.hips, blend: 1 - soft(0.5, 0.76, y) } : { node: NODE.hips, node2: NODE.a, blend: 1 - soft(0.0, 0.48, y) };

function coat(b: PuppetGeometryBuilder, near: boolean, open: boolean): void {
  // Angle from the front to the edge of the cloth: a V for the shirt and tie, then an overlap, or no overlap at all.
  const edge = (y: number) => {
    const v = 0.62 * soft(0.66, 0.92, y);
    return open ? max(v, 0.16 + 0.95 * soft(0.66, 0.05, y)) : max(v, 0.05);
  };
  const at = (u: number, v: number): ClothPoint => {
    const y = 0.95 - 0.935 * v ** 0.92;
    const d = edge(y);
    // The left front lies over the right one.
    const lap = open ? 0 : 0.34 * (1 - soft(0.6, 0.7, y));
    const f = d - lap + (2 * PI - 2 * d + lap) * u;
    const low = soft(0.5, 0.05, y);
    let r = table(GIRTH, y) * (1 + 0.045 * low * cos(f * 6 + 0.6));
    // Open, the fronts swing out like a pair of doors.
    if (open) r *= 1 + 0.34 * low * (exp(-(((u - 0) / 0.12) ** 2)) + exp(-(((u - 1) / 0.12) ** 2)));
    else r += 0.013 * (1 - soft(0.0, 0.12, u)) * (1 - soft(0.6, 0.72, y));
    const depth = 0.9 + 0.12 * low;
    return { p: [sin(f) * r, y, cos(f) * r * depth], ...hung(y), ao: 0.86 + 0.14 * soft(0.0, 0.25, y) - 0.1 * soft(0.86, 0.95, y) };
  };
  b.cloth(near ? 38 : 12, near ? 22 : 7, at, { ink: INK.bottom, lining: INK.bottom2, thick: 0.014, flip: true });
  if (!near) return;
  // The collar, turned up: it has heard things.
  b.cloth(30, 5, (u, v) => {
    const d = 0.42 + 0.2 * v;
    const f = d + (2 * PI - 2 * d) * u;
    const front = exp(-((min(u, 1 - u) / 0.09) ** 2));
    const y = 0.845 + (0.15 + 0.045 * front) * v;
    const r = 0.148 + 0.058 * v ** 0.8 + 0.02 * front * v;
    return { p: [sin(f) * r, y - 0.035 * front * (1 - v), cos(f) * r * 0.94], node: NODE.chest };
  }, { ink: INK.bottom, lining: INK.bottom2, thick: 0.016 });
  // Lapels.
  for (const s of [1, -1]) {
    b.cloth(4, 10, (u, v) => {
      const y = 0.9 - 0.22 * v;
      const wide = 0.52 * sin(PI * min(1, 0.22 + v * 0.95)) ** 0.8 + 0.02;
      const f = edge(y) * 0.92 + wide * u;
      const r = table(GIRTH, y) + 0.016 - 0.006 * u;
      return { p: [s * sin(f) * r, y, cos(f) * r * 0.9], ...hung(y), ao: 0.94 };
    }, { ink: INK.bottom, lining: INK.bottom2, thick: 0.01, flip: s > 0 });
  }
}

/** What there is to see when the coat is open: a tidy little chassis. */
function chassis(s: Shape, near: boolean): void {
  s.on(NODE.b).ink(INK.shoe, 0.6).box([0, 0.115, 0], [0.3, 0.055, 0.4], { round: 0.025 });
  s.ink(INK.sole, 0.8).tube([[0, 0.13, 0], [0, 0.42, 0]], 0.024, { cap: 1 });
  for (let k = 0; k < (near ? 5 : 2); k++) s.ink(INK.sole, 0.7).torus([0, 0.165 + k * 0.045, 0], 0.052, 0.013, { axis: [0.12, 1, 0.05], steps: 12 });
  // A number plate, naturally, and a rear light.
  s.ink(INK.prop, 0.2).slab([0, 0.118, 0.203], [0.16, 0.042, 0.012]);
  if (near) s.ink(INK.line, 0.2).slab([0, 0.118, 0.21], [0.12, 0.012, 0.006]);
  s.ink(INK.mouth, 0.9).blob({ at: [0.1, 0.12, -0.2], r: [0.022, 0.022, 0.014], rings: 5 });
  for (const node of [NODE.c, NODE.e]) {
    for (const x of [-0.155, 0.155]) {
      s.on(node).ink(INK.line, 0.3).lathe([[0, -0.026], [0.05, -0.028], [0.064, -0.018], [0.066, 0], [0.064, 0.018], [0.05, 0.028], [0, 0.026]], { at: [x, 0, 0], rot: [0, 0, PI / 2] });
      s.ink(INK.sole, 0.7).blob({ at: [x + Math.sign(x) * 0.024, 0, 0], r: [0.012, 0.028, 0.028], rings: 5 });
      if (near) for (let k = 0; k < 4; k++) s.ink(INK.prop2, 0.5).blob({ at: [x + Math.sign(x) * 0.03, 0.044 * cos((k * PI) / 2), 0.044 * sin((k * PI) / 2)], r: [0.006, 0.008, 0.008], rings: 4 });
    }
  }
}

function build(near: boolean, instances: number, open: boolean) {
  const b = new PuppetGeometryBuilder();
  b.torso(near ? 24 : 9, near ? 1 : 0.5);
  b.head(near ? 30 : 11, near ? 21 : 8, near, 14);
  for (const limb of [LIMB.armL, LIMB.armR]) b.hose(limb, near ? 10 : 5, near ? 8 : 3, near ? 4 : 1, INK.bottom, INK.skin);
  for (const right of [false, true]) b.hand(right, near ? 14 : 6, near ? 1 : 0.6, INK.skin, near ? INK.palm : INK.skin);
  coat(b, near, open);

  const s = new Shape(1);
  // A nose for irregularities: long, thin, and slightly ahead of him.
  s.on(NODE.head).ink(INK.palm, 0.3).tube(near ? curve([onHead(0, 0.04, -0.02), onHead(0, -0.03, 0.045), onHead(0, -0.11, 0.105)], 3) : [onHead(0, 0.02, -0.02), onHead(0, -0.11, 0.105)], near ? [0.018, 0.024, 0.029, 0.031, 0.028, 0.021, 0.013] : [0.026, 0.014], { cap: near ? 3 : 1 });
  // The moustache is the minimum the regulations allow.
  for (const x of [-1, 1]) s.ink(INK.hair, 0.3).blob({ at: onHead(x * 0.075, -0.222, 0.0), r: [0.036, 0.0135, 0.02], rot: [0, x * 0.1, -x * 0.32], rings: near ? 5 : 4 });
  // Short back and sides.
  s.ink(INK.hair, 0.15).blob({ at: [0, REST.headUp + 0.02, -0.03], r: [REST.headW * 1.03, REST.headH * 0.8, REST.headD * 1.05], rot: [-0.5, 0, 0], from: -0.42, to: 0.35, rings: near ? 6 : 4 });
  // The tie, regulation grey.
  s.on(NODE.chest).ink(INK.prop2, 0.35).tube([[0, 0.865, 0.148], [0, 0.8, 0.183], [0, 0.7, 0.198]], [0.02, 0.032, 0.038], { flat: 0.35, ref: [1, 0, 0], cap: 1 });
  s.blob({ at: [0, 0.872, 0.142], r: [0.026, 0.021, 0.018], rings: 4 });

  // The hat: a level brim, a crown with a dent, a band. Round enough for a close-up.
  const h = new Shape(1);
  h.on(NODE.d).ink(INK.hat, 0.12).lathe([[0, 0.012], [0.24, 0.012], [0.405, 0.0], [0.425, -0.004], [0.425, -0.016], [0.24, -0.006], [0, -0.006]], { sx: 1, sz: 1.06 });
  h.lathe([[0.252, -0.005], [0.252, 0.07], [0.242, 0.15], [0.222, 0.215], [0.18, 0.243], [0.12, 0.225], [0.05, 0.196], [0, 0.19]], { sx: 0.98, sz: 1.1 });
  h.ink(INK.hat2, 0.3).lathe([[0.257, 0.006], [0.2585, 0.01], [0.256, 0.066], [0.25, 0.068]], { sx: 0.98, sz: 1.1 });
  if (near) h.box([0.255, 0.04, 0.02], [0.02, 0.05, 0.05], { round: 0.01 });
  b.shape(h, near ? 30 : 9);

  // The clipboard: board, clip, paper, and a form with three questions. All of them are "Is it a car?"
  s.on(NODE.f).ink(INK.shoe, 0.25).slab([0, 0.16, 0.0], [0.235, 0.31, 0.014]);
  s.ink(INK.prop, 0.05).slab([0, 0.148, 0.0095], [0.205, 0.262, 0.006]);
  s.ink(INK.sole, 0.9).box([0, 0.305, 0.012], [0.09, 0.03, 0.022], { round: 0.008 });
  if (near) {
    for (let k = 0; k < 4; k++) {
      const y = 0.225 - k * 0.052;
      s.ink(INK.line, 0.05).slab([0.016, y, 0.0135], [0.12, 0.009, 0.002]);
      s.slab([-0.075, y, 0.0135], [0.02, 0.02, 0.002]);
      s.ink(INK.prop, 0.05).slab([-0.075, y, 0.0145], [0.012, 0.012, 0.002]);
    }
    s.ink(INK.mouth, 0.1).tube([[-0.092, 0.05, 0.0145], [-0.07, 0.036, 0.0145], [-0.035, 0.075, 0.0145]], 0.0045, { cap: 1 });
  }
  // A pen, behind the ear when it is not needed.
  s.on(NODE.g).ink(INK.hat2, 0.6).tube([[0, -0.07, 0], [0, 0.075, 0]], [0.0095, 0.0095], { cap: 1 });
  s.ink(INK.mouth, 0.7).tube([[0, 0.075, 0], [0, 0.1, 0]], [0.0095, 0.007], { cap: 1 });
  if (open) chassis(s, near);
  b.shape(s, near ? 16 : 7);
  if (near) {
    // Buttons, in two columns, all of them done up.
    const dots = new Shape(1);
    if (!open) for (const y of [0.655, 0.44]) for (const x of [0.056, -0.056]) dots.on(...onCoat(y)).ink(INK.shoe, 0.5).blob({ at: [x, y, cos(x / 0.2) * (table(GIRTH, y) + 0.017) * 0.92], r: [0.017, 0.017, 0.009], rings: 5 });
    // The belt.
    dots.on(NODE.hips, NODE.chest, 0.3).ink(INK.bottom2, 0.25).lathe([[0.19, 0.52], [0.208, 0.526], [0.208, 0.57], [0.19, 0.576]], { sz: 0.92 });
    if (!open) dots.ink(INK.shoe, 0.5).torus([0.0, 0.548, 0.196], 0.027, 0.0065, { axis: [0, 0, 1], steps: 10, sx: 1.2 });
    b.shape(dots, 26);
  }
  return b.build(instances);
}

const onCoat = (y: number): [number, number, number] => {
  const h = hung(y);
  return [h.node, h.node2 ?? h.node, h.blend ?? 0];
};

export const NORM: ModelSource = { key: 'norm', build: (near, n) => build(near, n, false) };
export const NORM_OPEN: ModelSource = { key: 'norm-open', build: (near, n) => build(near, n, true) };

const at = { x: 0, y: 0, z: 0 };

export function norm(o: ActorOptions): Style {
  const open = o.variant === 'coatOpen';
  const look = baseLook();
  look.ink = {
    skin: 0xffe0c4, palm: 0xffcfae, hair: 0x5c4630, top: 0xfbf8f0, bottom: 0xd6c39c, bottom2: 0x9c875f, hat: 0xb5a37c, hat2: 0x64573d, prop: 0xfffaf0, prop2: 0x7d8496,
    shoe: 0xb97f45, sole: 0xc8cdd8, line: 0x2a2430, mouth: 0xcc5a55,
  };
  look.shine = { sole: 0.4 };
  look.body = [0.84, 0.86, 0.86, 0.88];
  look.head = [0.87, HEAD_H, 0.92, -0.12];
  look.eyes = [0.1, 0.33, -0.02, 0];
  look.nose = 0.02;
  look.ears = 1.05;
  look.cuffs = [0.12, 0];
  look.odd = [0, 0, 1.1, 0.1];
  Object.assign(look.build, { scale: 1.08 * (o.scale ?? 1), legs: 0.05, trunk: 0.05, armR: 0.034, sleeve: 1.5, sleeveCut: 0.92, handSize: 1.1 });
  // Things that are late: the hem, the hat, the speed.
  const hem = new Dangle(9, 0.42, 0.55, 0.24);
  const hat = new Bob(19, 0.3);
  let quick = 0;
  let wheels = 0;
  let lastV = 0;
  return {
    model: open ? NORM_OPEN : NORM,
    look,
    mood: 'unimpressed',
    moodK: 0.75,
    lids: 0.42,
    gait: { bounce: 0, sway: 0, stoop: 0 },
    seed: 0.62,
    glides: true,
    push: 7,
    crown: HAT_Y + 0.25,
    shade: 0.42,
    own: {
      idle(p, a, c) {
        // Perfectly still, apart from whatever is wrong with everything he can see.
        p[a + P.headYaw] += 0.22 * drift(c.clock * 0.5, 0.2);
        p[a + P.headRoll] += 0.05 * drift(c.clock * 0.4, 0.7);
        const tap = max(0, sin(c.clock * 0.9)) > 0.75 ? 1 : 0;
        if (tap) p[a + P.rIndex] = 0.2 + 0.3 * max(0, sin(c.clock * 14));
      },
      handsOnHips(p, a, c) {
        GESTURES.handsOnHips(p, a, c);
        p[a + P.chePitch] -= 0.1;
        p[a + P.headPitch] += 0.12;
        board(p, a);
      },
      think(p, a, c) {
        GESTURES.think(p, a, c);
        board(p, a);
      },
      point(p, a, c) {
        GESTURES.point(p, a, c);
        p[a + P.browH] = 0.1;
        p[a + P.browA] = -0.8;
        p[a + P.curve] = -0.5;
        p[a + P.pop] = 0;
      },
    },
    habit(p) {
      board(p, 0);
      // Shoulders back.
      p[P.hipPitch] -= 0.02;
      p[P.rx] = 0.225;
      p[P.rz] = 0.02;
    },
    tweak(p, _h, pl, dt) {
      if (dt > 0) {
        const push = (pl.v - lastV) / max(dt, 1e-3);
        lastV = pl.v;
        quick += (min(1, max(-1, push / 7)) - quick) * min(1, dt * 6);
      }
      // A trolley sets off: the top is the last to hear about it, and the last to stop.
      p[P.hipPitch] -= 0.17 * quick;
      p[P.headPitch] += 0.12 * quick;
      const roll = min(1, pl.v / 2);
      p[P.y] += 0.006 * roll * abs(sin(pl.cue.clock * 21));
      p[P.hipRoll] += 0.02 * roll * sin(pl.cue.clock * 9);
      p[P.hipY] += 0.012;
    },
    dress(out, h: Human, pl: Player, dt, cut) {
      const r = h.row;
      const s = pl.stand;
      hem.step(s.x, s.y, s.z, s, dt, cut);
      const k = 1 / h.size;
      const wild = pl.gesture === 'float' || pl.gesture === 'hang' ? 1 : 0;
      const t = pl.cue.clock;
      // The hem hangs from the hips when he is off the ground, and lags behind them on it.
      setNode(NODE.a, 0, 0, 0);
      const a = NODE.a * 12;
      const l = hem.l * k + 0.03 * wild * sin(t * 2.3), f = hem.f * k - 0.05 * wild + 0.03 * wild * sin(t * 1.7);
      nodes[a + 3] = l + nodes[NODE.hips * 12 + 3] * wild;
      nodes[a + 7] = 0.05 * wild + (abs(l) + abs(f)) * 0.18;
      nodes[a + 11] = f + nodes[NODE.hips * 12 + 11] * wild;
      stretchNode(NODE.a, 1 + 0.2 * wild + 0.08 * min(1, pl.v), 1, 1 + 0.2 * wild + 0.08 * min(1, pl.v));
      writeNode(out, r, NODE.a);
      if (open) {
        wheels += dt * (pl.v / (0.066 * h.size) + wild * 5);
        const sway = wild * 0.16 * sin(t * 1.4);
        setNode(NODE.b, l * 0.4, 0.02 * wild, f * 0.4, 0, sway, sway * 0.6);
        writeNode(out, r, NODE.b);
        for (const [node, z] of [[NODE.c, 0.135], [NODE.e, -0.135]] as const) {
          pivotNode(node, NODE.b, 0, 0, 0, 0, wheels * (z > 0 ? 1 : 1.13), 0);
          const o = node * 12, q = NODE.b * 12;
          nodes[o + 3] = nodes[q + 1] * 0.066 + nodes[q + 2] * z + nodes[q + 3];
          nodes[o + 7] = nodes[q + 5] * 0.066 + nodes[q + 6] * z + nodes[q + 7];
          nodes[o + 11] = nodes[q + 9] * 0.066 + nodes[q + 10] * z + nodes[q + 11];
          writeNode(out, r, node);
        }
      }
      // The hat rises to the occasion.
      const up = hat.step(0.09 * max(0, h.pose[P.pop] - 0.3) + 0.03 * max(0, h.pose[P.browH] - 0.8), dt);
      pivotNode(NODE.d, NODE.head, 0, HAT_Y, HAT_Z, 0, 0, 0);
      setOnHead(NODE.d, 0, HAT_Y + max(-0.004, up), HAT_Z, -0.07 + up * 1.2, 0.02);
      writeNode(out, r, NODE.d);
      // The clipboard lies in the left hand, its form to whoever it concerns.
      onHand(NODE.f, NODE.handL, 0, 0.02, 0.042, -0.06, 0.05, 0, 1);
      writeNode(out, r, NODE.f);
      if (pl.gesture === 'write') onHand(NODE.g, NODE.handR, 0.03, 0.115, 0.045, 0.5, 2.4, 0.2, 1);
      else setOnHead(NODE.g, -0.262, 0.31 * HEAD_H, 0.02, 1.25, -0.06);
      writeNode(out, r, NODE.g);
      nodePoint(NODE.d, 0, 0.24, 0, at);
      pl.headAt.x = at.x;
      pl.headAt.y = at.y;
      pl.headAt.z = at.z;
    },
  };
}

/** Put a node on the head: at a point of it, tipped back (−) or forward (+) and to the side. */
function setOnHead(node: number, x: number, y: number, z: number, pitch: number, roll: number): void {
  pivotNode(node, NODE.head, 0, 0, 0, 0, pitch, roll);
  const o = node * 12, h = NODE.head * 12;
  for (let i = 0; i < 3; i++) nodes[o + 3 + i * 4] = nodes[h + i * 4] * x + nodes[h + i * 4 + 1] * y + nodes[h + i * 4 + 2] * z + nodes[h + i * 4 + 3];
}

/** Put a node in a hand, in its own size whatever the hand's. */
function onHand(node: number, hand: number, x: number, y: number, z: number, pitch: number, roll: number, yaw: number, k: number): void {
  const h = hand * 12;
  const size = Math.hypot(nodes[h], nodes[h + 4], nodes[h + 8]) || 1;
  pivotNode(node, hand, 0, 0, 0, yaw, pitch, roll, k / size);
  const o = node * 12;
  for (let i = 0; i < 3; i++) nodes[o + 3 + i * 4] = nodes[h + i * 4] * x + nodes[h + i * 4 + 1] * y + nodes[h + i * 4 + 2] * z + nodes[h + i * 4 + 3];
}

/** The left arm with the clipboard on it. */
function board(p: Float32Array, a: number): void {
  p[a + P.lx] = 0.2;
  p[a + P.ly] = 0.6;
  p[a + P.lz] = 0.245;
  p[a + P.lYaw] = 0.1;
  p[a + P.lPitch] = -0.16;
  p[a + P.lRoll] = -0.12;
  p[a + P.lTwist] = 0.15;
  p[a + P.lSpread] = 0.3;
  p[a + P.lIndex] = 0.1;
  p[a + P.lCurl] = 0.1;
  p[a + P.lThumb] = 0.9;
  p[a + P.lBow] = 0.07;
  p[a + P.lDrop] = 0.9;
}
