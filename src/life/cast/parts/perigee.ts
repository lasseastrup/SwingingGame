/**
 * Professor Perigee: astronomer. Up all night and so is her hair. A brass telescope on her back,
 * charts in her satchel, round glasses full of eyes. When she looks up (which is mostly) the
 * telescope comes over her shoulder and she looks through it.
 */
import type { ActorOptions } from '../../../contracts/story';
import type { Human, Style } from '../human';
import type { Player } from '../player';
import type { ModelSource } from '../troupe';
import { GESTURES, borrow, mood } from '../puppet/acting';
import { Bob, Dangle } from '../puppet/dangle';
import { PuppetGeometryBuilder } from '../puppet/geometry';
import { baseLook } from '../puppet/look';
import { INK, NODE, REST } from '../puppet/layout';
import { P, nodePoint, nodes, pivotNode, writeNode, type Point } from '../puppet/rig';
import { Shape, curve, type V3 } from '../puppet/shape';
import { attach, body, hold, onHead, outOf, soft } from './kit';

const { sin, cos, max, min, abs, PI } = Math;
const HY = REST.headUp;

/** Her hair, in clouds: where they are over the neck and how big. */
const CLOUDS: readonly (readonly [number, number, number, number])[] = [
  [0, HY + 0.05, -0.17, 0.27], [0.02, HY + 0.3, -0.06, 0.205], [-0.2, HY + 0.24, -0.02, 0.175], [0.215, HY + 0.26, -0.04, 0.18],
  [-0.315, HY + 0.07, -0.06, 0.155], [0.32, HY + 0.085, -0.07, 0.165], [-0.285, HY - 0.115, -0.09, 0.135], [0.275, HY - 0.13, -0.09, 0.14],
  [-0.095, HY + 0.285, 0.125, 0.125], [0.1, HY + 0.3, 0.115, 0.115],
];

function hair(s: Shape, near: boolean): void {
  s.on(NODE.d).ink(INK.hair, 0.12);
  CLOUDS.forEach(([x, y, z, r], k) => {
    if (near || k !== 9) s.blob({ at: [x, y, z], r: [r, r * 0.95, r * 0.96], rot: [k, k * 2, k * 3], rings: near ? 9 : 5 });
  });
  if (!near) return;
  // Grey where she has been thinking hardest.
  s.ink(INK.hat2, 0.2);
  const arc = (k: number, a0: number, a1: number, tilt: number) => {
    const [x, y, z, r] = CLOUDS[k];
    const pts: V3[] = [];
    for (let i = 0; i <= 5; i++) {
      const f = a0 + ((a1 - a0) * i) / 5;
      pts.push([x + sin(f) * r * cos(tilt), y + cos(f) * r * 0.96, z + sin(tilt) * r * 0.97 * abs(cos(f * 0.5)) + 0.004]);
    }
    s.tube(pts, [0.006, 0.013, 0.016, 0.015, 0.011, 0.005], { cap: 1 });
  };
  arc(2, -1.7, -0.2, 0.75);
  arc(3, 0.1, 1.6, 0.7);
  arc(1, -0.8, 0.7, 0.5);
  arc(5, 0.6, 2.2, 0.6);
  arc(4, -2.2, -0.7, 0.6);
  // Hairs that have given up.
  s.ink(INK.hair, 0.12);
  s.tube(curve([[0.05, HY + 0.47, -0.05], [0.09, HY + 0.57, -0.03], [0.03, HY + 0.62, 0.02], [0.0, HY + 0.57, 0.05]], 3), 0.0095, { cap: 1 });
  s.tube(curve([[-0.33, HY + 0.34, -0.03], [-0.42, HY + 0.4, -0.02], [-0.47, HY + 0.35, 0.02]], 3), 0.0095, { cap: 1 });
  s.tube(curve([[0.43, HY + 0.16, -0.05], [0.52, HY + 0.2, -0.03], [0.53, HY + 0.12, 0.01]], 3), 0.009, { cap: 1 });
  // The pencil she is looking for.
  s.ink(INK.prop, 0.4).tube([[-0.33, HY + 0.3, 0.13], [-0.12, HY + 0.4, 0.17]], 0.013, { cap: 0, e: 4 });
  s.ink(INK.top2, 0.2).tube([[-0.12, HY + 0.4, 0.17], [-0.085, HY + 0.4165, 0.176]], [0.013, 0.003], { cap: 0 });
  s.ink(INK.mouth, 0.2).capsule([-0.345, HY + 0.293, 0.1275], [-0.335, HY + 0.298, 0.129], 0.0145);
}

function glasses(s: Shape, near: boolean): void {
  s.on(NODE.head).ink(INK.line, 0.7);
  for (const x of [-1, 1]) {
    const at = onHead(x * 0.425, -0.02, 0.03);
    s.torus(at, 0.083, 0.0115, { axis: outOf(x * 0.25, -0.02), steps: near ? 22 : 9 });
    if (near) s.tube([onHead(x * 0.76, 0.02, 0.026), onHead(x * 1.08, 0.05, 0.022), onHead(x * 1.42, 0.06, 0.02)], 0.009, { cap: 1 });
  }
  if (near) s.tube(curve([onHead(-0.14, 0.02, 0.036), onHead(0, 0.055, 0.042), onHead(0.14, 0.02, 0.036)], 3), 0.0095, { cap: 1 });
}

/** Along +y, the eye at the origin. */
function telescope(s: Shape, near: boolean): void {
  s.on(NODE.c).ink(INK.prop, 0.85).lathe([[0.03, 0], [0.04, 0.004], [0.041, 0.05], [0.027, 0.062], [0.029, 0.23], [0.034, 0.236], [0.036, 0.47], [0.043, 0.476], [0.046, 0.77], [0.058, 0.78], [0.0625, 0.85], [0.055, 0.856], [0.052, 0.835]]);
  s.ink(INK.prop2, 0.9);
  for (const [y, r, h] of [[0.228, 0.038, 0.026], [0.464, 0.047, 0.03], [0.764, 0.062, 0.032]]) s.lathe([[r * 0.8, y - h / 2], [r, y - h / 2 + 0.004], [r, y + h / 2 - 0.004], [r * 0.8, y + h / 2]]);
  s.ink(INK.light, 1).blob({ at: [0, 0.836, 0], r: [0.052, 0.014, 0.052], rings: near ? 5 : 4 });
  if (near) s.ink(INK.prop2, 0.9).torus([0, 0.35, 0.05], 0.016, 0.006, { axis: [1, 0, 0], steps: 9 }).tube([[0, 0.56, 0.04], [0, 0.56, 0.075]], [0.008, 0.014], { cap: 1 });
}

function satchel(s: Shape, near: boolean): void {
  s.on(NODE.b).ink(INK.shoe, 0.3).box([0, 0, 0], [0.085, 0.17, 0.215], { round: 0.5, e: 4.5 });
  if (near) {
    s.ink(INK.sole, 0.3).box([-0.012, 0.045, 0], [0.075, 0.1, 0.22], { round: 0.4, e: 5 });
    s.ink(INK.prop2, 0.9).box([-0.053, 0.0, 0], [0.008, 0.03, 0.026], { round: 0.5 });
  }
  // Forty letters’ worth of evidence.
  const rolls: [V3, V3, number][] = [[[0.0, 0.02, 0.06], [-0.06, 0.39, 0.13], 0.031], [[0.0, 0.02, -0.055], [-0.035, 0.44, -0.15], 0.034], [[0.012, 0.02, 0.0], [0.045, 0.32, -0.02], 0.027]];
  for (const [a, b, r] of rolls) {
    s.ink(INK.top2, 0.05).tube([a, b], r, { cap: 0 });
    if (!near) continue;
    const at = (t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    s.ink(INK.line, 0).tube([at(1.002), at(1.004)], [r * 0.62, r * 0.62], { cap: 0 });
    s.ink(INK.mouth, 0.2).tube([at(0.62), at(0.68)], r * 1.08, { cap: 0 });
  }
}

function build(near: boolean, instances: number) {
  const b = new PuppetGeometryBuilder();
  body(b, near, { extras: false });
  const s = new Shape(1);
  s.on(NODE.head).ink(INK.palm, 0.35).blob({ at: onHead(0, -0.15, 0.014), r: [0.038, 0.034, 0.034], rings: near ? 8 : 4 });
  s.on(NODE.head).ink(INK.top2, 0.05);
  hair(s, near);
  glasses(s, near);
  telescope(s, near);
  satchel(s, near);
  // A roll-neck; it is cold on roofs. And the strap of the telescope.
  s.on(NODE.chest).ink(INK.top2, 0.05).torus([0, 0.885, 0.012], 0.105, 0.043, { axis: [0, 1, -0.1], steps: near ? 20 : 8 });
  s.ink(INK.shoe, 0.35);
  s.tube(near ? curve([[0.165, 0.865, -0.02], [0.13, 0.86, 0.1], [0.045, 0.745, 0.222], [-0.075, 0.62, 0.247], [-0.175, 0.53, 0.19]], 3) : [[0.165, 0.865, -0.02], [0.1, 0.82, 0.17], [-0.05, 0.64, 0.25], [-0.18, 0.525, 0.19]], 0.024, { flat: 0.4, ref: [1, -0.85, 0], cap: 1 });
  if (near) {
    s.tube(curve([[0.165, 0.865, -0.03], [0.1, 0.8, -0.17], [-0.03, 0.68, -0.232], [-0.16, 0.54, -0.19]], 3), 0.024, { flat: 0.4, ref: [1, -0.85, 0], cap: 1 });
    s.ink(INK.prop2, 0.9).box([0.035, 0.735, 0.237], [0.05, 0.05, 0.012], { round: 0.4, rot: [-0.25, 0, 0.75] });
    // On her lapel: the subject.
    s.ink(INK.light, 0.5).blob({ at: [-0.112, 0.765, 0.19], r: [0.02, 0.02, 0.01], rot: [-0.3, -0.5, 0], rings: 5 });
  }
  b.shape(s, near ? 14 : 6);
  // An overall that was a coat, open in front, with the night on the inside.
  b.cloth(near ? 26 : 8, near ? 9 : 3, (u, v) => {
    const k = u * 2 - 1;
    const f = PI + k * (2.42 - 0.16 * v);
    const r = 0.232 + 0.085 * v + 0.012 * v * sin(u * 31);
    return { p: [sin(f) * r, 0.575 - 0.37 * v - 0.03 * v * cos(k * 2.6), cos(f) * r * 0.98 - 0.015 * v], node: NODE.hips, node2: NODE.a, blend: soft(0.05, 1, v) };
  }, { ink: INK.top, lining: INK.bottom2, thick: 0.013, flip: true, gloss: 0.1 });
  return b.build(instances);
}

export const PERIGEE: ModelSource = { key: 'perigee', build };

const at: Point = { x: 0, y: 0, z: 0 };
const back = new Float64Array(12);

export function perigee(o: ActorOptions): Style {
  const look = baseLook();
  look.ink = {
    skin: 0x84502f, palm: 0xb3714a, hair: 0x6c6680, hat2: 0xb0a9c6, top: 0x7a63dd, top2: 0xf5ead0, bottom: 0x2c3364, bottom2: 0x262a5c, shoe: 0xa8642f, sole: 0xc98a4a,
    prop: 0xd69a2c, prop2: 0xffdf8c, line: 0x1c1430, mouth: 0xcf4a45, light: 0xeaf8ff,
  };
  look.shine = { shoe: 0.4 };
  look.body = [0.92, 0.94, 0.98, 0.94];
  look.head = [1, 1, 1, 0.12];
  look.prints = [6, 1, 0, 1];
  look.socks = 0.5;
  look.eyes = [0.116, 0.425, -0.02, 0.96];
  look.nose = 0;
  look.ears = 0;
  look.cuffs = [0.26, 0.1];
  look.odd = [0, 0, 1.1, 0.55];
  Object.assign(look.build, { scale: 0.99 * (o.scale ?? 1), legs: 0.01, sleeve: 1.5, sleeveCut: 0.86, handSize: 1.12, shoeSize: 1.26 });
  const cloud = new Dangle(13, 0.2, 0.2, 0.16);
  const hem = new Dangle(8, 0.4, 0.45, 0.24);
  const bag = new Dangle(9, 0.25, 0.3, 0.12);
  const tube = new Dangle(11, 0.3, 0.1, 0.1);
  const aim = new Bob(13, 0.75);
  let looking = 0;
  return {
    model: PERIGEE,
    look,
    mood: 'worried',
    moodK: 0.35,
    gait: { bounce: 0.75, sway: 0.25, stoop: 0.1 },
    seed: 0.6,
    crown: HY + 0.5,
    own: {
      idle(p, a, c) {
        GESTURES.idle(p, a, borrow(c, 0));
        // Hands that are looking for a pencil; eyes that keep going back to it.
        const w = sin(c.clock * 2.3);
        for (const right of [false, true]) hold(p, right, 0.06, 0.755 + 0.012 * w, 0.255, 0.8, 2.0, right ? -0.35 : -0.2, 0.05, 0.5, 0.45);
        const up = max(0, sin(c.clock * 0.85)) ** 3;
        p[a + P.headPitch] -= 0.4 * up;
        p[a + P.lookY] += 0.9 * up;
        p[a + P.browH] += 0.4 * up;
      },
      talk(p, a, c) {
        // Twice as fast as anybody can listen.
        GESTURES.gab(p, a, borrow(c, 0.7, c.clock * 1.5));
        p[a + P.y] += 0.025 * max(0, sin(c.clock * 9));
        p[a + P.headPitch] -= 0.06;
        p[a + P.pop] = 0.2;
      },
      lookUp(p, a, c) {
        mood(p, a, 'awe', 0.6);
        p[a + P.headPitch] -= 0.6;
        p[a + P.chePitch] -= 0.1;
        p[a + P.hipPitch] -= 0.04;
        p[a + P.headYaw] += 0.05 * sin(c.clock * 0.7);
        p[a + P.lookY] = 0;
        p[a + P.lookX] = 0;
      },
      holdSign(p, a, c) {
        GESTURES.point(p, a, borrow(c));
      },
    },
    tweak(p, _h, pl, dt) {
      looking = pl.gesture === 'lookUp' && pl.v < 0.2 ? 1 : 0;
      aim.step(looking, dt);
      if (!looking) return;
      // Both hands where the telescope will be, given where the head goes.
      p[P.headRoll] = 0;
      const yaw = p[P.headYaw], pitch = p[P.headPitch];
      const cy = cos(yaw), sy = sin(yaw), cp = cos(pitch), sp = sin(pitch);
      for (const right of [false, true]) {
        const x = -EYE[0], y = EYE[1], z = EYE[2] + (right ? 0.1 : 0.36);
        const X = cy * x + sy * (sp * y + cp * z);
        const Y = REST.neckY + p[P.neck] + cp * y - sp * z;
        const Z = 0.012 - sy * x + cy * (sp * y + cp * z);
        if (right) hold(p, true, -X + 0.045, Y - 0.075, Z - 0.02, 0.25, 1.35, -0.1, 0.1, 0.35, 0.72);
        else hold(p, false, X + 0.03, Y - 0.095, Z, 0.35, 2.5, 0.35, 0.05, 0.5, 0.62);
      }
    },
    dress(out, h: Human, pl: Player, dt, cut) {
      const r = h.row;
      const s = pl.stand;
      const k = 1 / h.size;
      const pose = h.pose;
      // Hair, a moment behind the rest of her, and on end when she is.
      nodePoint(NODE.head, 0, HY + 0.3, -0.05, at);
      cloud.step(at.x, at.y, at.z, s, dt, cut);
      pivotNode(NODE.d, NODE.head, 0, HY, 0, -cloud.l * k * 0.5, cloud.f * k * 1.5, -cloud.l * k * 1.5, 1 + 0.07 * min(1, max(0, pose[P.pop])) + max(-0.05, min(0.08, cloud.u * k * 0.8)));
      writeNode(out, r, NODE.d);
      nodePoint(NODE.hips, 0, 0.24, -0.25, at);
      hem.step(at.x, at.y, at.z, s, dt, cut);
      pivotNode(NODE.a, NODE.hips, 0, 0.55, 0, 0, -hem.f * k * 1.7 - hem.u * k * 0.8, -hem.l * k * 1.7);
      writeNode(out, r, NODE.a);
      nodePoint(NODE.hips, -0.29, 0.4, 0, at);
      bag.step(at.x, at.y, at.z, s, dt, cut);
      attach(NODE.b, NODE.hips, -0.285, 0.43, 0.01, 0.1, -bag.f * k * 3, bag.l * k * 3 - 0.06);
      writeNode(out, r, NODE.b);
      // The telescope: slung across her back, or at her eye, or on its way over her shoulder.
      nodePoint(NODE.chest, 0.2, 1.1, -0.28, at);
      tube.step(at.x, at.y, at.z, s, dt, cut);
      attach(NODE.c, NODE.chest, -0.11, 0.485, -0.262, 0, -0.03 + tube.f * k * 1.2, -0.79 - tube.l * k * 1.2);
      const t = min(1, max(0, aim.x));
      if (t > 0.002) {
        const n = NODE.c * 12;
        for (let i = 0; i < 12; i++) back[i] = nodes[n + i];
        attach(NODE.c, NODE.head, -EYE[0], EYE[1], EYE[2], 0, PI / 2, 0);
        const e = t * t * (3 - 2 * t);
        const over = sin(PI * e);
        for (let i = 0; i < 12; i++) nodes[n + i] = back[i] + (nodes[n + i] - back[i]) * e;
        nodes[n + 3] -= 0.3 * over;
        nodes[n + 7] += 0.32 * over;
      }
      writeNode(out, r, NODE.c);
    },
  };
}

/** Her right eye, in front of its glass (head space, x to the right). */
const EYE = (() => {
  const [x, y, z] = onHead(0.425, -0.02, 0.05);
  return [x, y, z] as const;
})();
