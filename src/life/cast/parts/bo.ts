/**
 * Farmer Bo: in no hurry. A hat that was one once, a beard that goes along with whatever he says,
 * dungarees, wellingtons, and a straw that comes and goes. Nothing he sees surprises him, and he
 * has seen a cow up there.
 */
import type { ActorOptions } from '../../../contracts/story';
import type { Human, Style } from '../human';
import type { Player } from '../player';
import type { ModelSource } from '../troupe';
import { GESTURES, borrow, drift, mood, type Cue } from '../puppet/acting';
import { Bob, Dangle } from '../puppet/dangle';
import { PuppetGeometryBuilder } from '../puppet/geometry';
import { baseLook } from '../puppet/look';
import { INK, NODE, REST } from '../puppet/layout';
import { P, nodePoint, writeNode, type Point } from '../puppet/rig';
import { Shape, curve, type V3 } from '../puppet/shape';
import { cap, front } from '../puppet/wardrobe';
import { attach, body, hold, onHead } from './kit';
import { hypot } from '../puppet/hypot';

const { sin, cos, max, min, abs } = Math;
const HY = REST.headUp;
const HAT_Y = HY + 0.125;
/** His head, against everybody else's: width, height, depth. */
const HEAD = [1.04, 1.0, 1.03] as const;
const on = (yaw: number, pitch: number, lift: number): V3 => {
  const [x, y, z] = onHead(yaw, pitch, lift);
  return [x * HEAD[0], y * HEAD[1], z * HEAD[2]];
};

/** The part of it that moves with the jaw. */
function beard(s: Shape, near: boolean): void {
  s.on(NODE.b).ink(INK.hair, 0.08);
  // From ear to ear below the mouth, and then some.
  const n = near ? 4 : 1;
  const edge: V3[] = [on(1.38, -0.05, 0.0), on(1.12, -0.42, 0.012), on(0.72, -0.72, 0.03), on(0, -0.86, 0.045), on(-0.72, -0.72, 0.03), on(-1.12, -0.42, 0.012), on(-1.38, -0.05, 0.0)];
  s.tube(curve(edge, n), near ? alongside([0.035, 0.07, 0.092, 0.105, 0.092, 0.07, 0.035], 4) : [0.035, 0.07, 0.092, 0.105, 0.092, 0.07, 0.035], { cap: near ? 2 : 1 });
  // The rest of it: a bib of its own, in locks.
  s.blob({ at: [0, HY - 0.3, 0.13], r: [0.185, 0.115, 0.115], rot: [0.25, 0, 0], rings: near ? 9 : 5 });
  const locks: [number, number, number, number][] = [[0, -0.405, 0.15, 0.075], [0.085, -0.375, 0.145, 0.066], [-0.085, -0.375, 0.145, 0.066], [0.155, -0.315, 0.115, 0.058], [-0.155, -0.315, 0.115, 0.058]];
  for (const [x, y, z, r] of near ? locks : locks.slice(0, 3)) s.tube([[x * 0.85, HY + y + 0.11, z], [x, HY + y, z + 0.012], [x * 1.04, HY + y - 0.065, z - 0.01]], [r, r * 0.86, r * 0.16], { cap: near ? 2 : 1 });
  if (near) {
    s.ink(INK.hat2, 0.05);
    for (const [x, y] of [[0.045, -0.36], [-0.045, -0.36], [0.115, -0.31], [-0.115, -0.31]]) s.tube([[x, HY + y + 0.05, 0.236 - abs(x) * 0.33], [x * 1.06, HY + y - 0.02, 0.232 - abs(x) * 0.33]], [0.0065, 0.004], { cap: 1 });
  }
}

const alongside = (v: number[], n: number) => curve(v.map((x) => [x, 0, 0] as V3), n).map((p) => p[0]);

function hat(b: PuppetGeometryBuilder, near: boolean): void {
  const s = new Shape(1).on(NODE.d).ink(INK.hat, 0.05);
  // The crown, sat on more than once.
  s.lathe([[0.285, -0.01], [0.287, 0.06], [0.268, 0.15], [0.225, 0.222], [0.15, 0.25], [0.06, 0.226], [0, 0.215]], { sz: 1.02 });
  s.ink(INK.mouth, 0.1).lathe([[0.287, 0.012], [0.298, 0.016], [0.293, 0.075], [0.28, 0.08]], { sz: 1.02 });
  s.ink(INK.hat, 0.05);
  const from = s.mark;
  s.lathe([[0.2, -0.004], [0.32, 0.012], [0.43, 0.006], [0.53, -0.01], [0.592, -0.026], [0.594, -0.04], [0.53, -0.026], [0.43, -0.012], [0.32, -0.006], [0.2, -0.016]], { sz: 0.94 });
  // The brim has gone its own way: down over the ears, up in front, and torn where the goat was.
  const brim = (f: number) => -0.62 * sin(f) ** 2 + 0.1 * cos(f) + 0.12 * sin(3 * f + 0.6) - 0.1 * cos(5 * f);
  for (let i = from; i < s.rings.length; i++) {
    const r = s.rings[i];
    const R = hypot(r.ux, r.uy, r.uz) / 0.94;
    const k = max(0, (R - 0.3) / 0.3) ** 1.5;
    r.wave = { x: 0, y: 1, z: 0, at: brim, k: 0.15 * k };
    r.style = { ...r.style, node2: NODE.e, blend: min(1, k) };
  }
  if (near) {
    // Woven, once.
    s.ink(INK.hat2, 0.05);
    for (const [y, r] of [[0.115, 0.2785], [0.165, 0.2635], [0.208, 0.2365]]) s.torus([0, y, 0], r, 0.0055, { steps: 26 });
    const spike = (f: number, l: number, u: number) => {
      const k = 0.15;
      const y = -0.03 + brim(f) * k;
      s.on(NODE.d, NODE.e, 1).tube([[sin(f) * 0.57, y, cos(f) * 0.57 * 0.94], [sin(f + 0.05) * (0.6 + l), y + u, cos(f + 0.05) * (0.6 + l) * 0.94]], [0.007, 0.003], { cap: 1 });
    };
    s.ink(INK.hat, 0.05);
    spike(0.9, 0.07, 0.02);
    spike(1.02, 0.045, -0.015);
    spike(-1.3, 0.08, 0.025);
    spike(2.6, 0.08, 0.02);
    spike(-2.5, 0.05, -0.02);
  }
  b.shape(s, near ? 34 : 10);
}

function wellies(s: Shape, near: boolean): void {
  for (const node of [NODE.footL, NODE.footR]) {
    s.on(node).ink(INK.shoe, 0.6).lathe([[0.06, 0.02], [0.064, 0.06], [0.06, 0.1], [0.063, 0.15], [0.07, 0.178], [0.07, 0.188], [0.05, 0.186]], { at: [0, 0, -0.018], sz: 1.08 });
    if (near) s.ink(INK.sole, 0.4).lathe([[0.066, 0.166], [0.0735, 0.17], [0.0735, 0.186], [0.066, 0.19]], { at: [0, 0, -0.018], sz: 1.08 });
  }
}

function build(near: boolean, instances: number) {
  const b = new PuppetGeometryBuilder();
  body(b, near, {});
  hat(b, near);
  const s = new Shape(1);
  beard(s, near);
  b.shape(s, near ? 16 : 7);
  const t = new Shape(1);
  cap(t.on(NODE.head).ink(INK.hair, 0.1), { fat: 0.024, tilt: -0.7, from: -0.32, rings: near ? 8 : 5, hem: (a) => 0.1 * front(a, 0.6) });
  wellies(t, near);
  t.on(NODE.head).ink(INK.palm, 0.35).blob({ at: onHead(0, -0.09, 0.022), r: [0.058, 0.05, 0.05], rings: near ? 9 : 4 });
  // A moustache to go with it.
  t.on(NODE.g).ink(INK.hair, 0.08);
  for (const x of [-1, 1]) t.tube(near ? curve([on(x * 0.02, -0.19, 0.02), on(x * 0.27, -0.215, 0.036), on(x * 0.58, -0.36, 0.026)], 3) : [on(x * 0.03, -0.19, 0.02), on(x * 0.56, -0.34, 0.026)], near ? [0.027, 0.035, 0.04, 0.041, 0.036, 0.027, 0.013] : [0.045, 0.02], { cap: near ? 2 : 1, flat: 0.75, ref: [0, 1, 0] });
  // The straw.
  t.on(NODE.c).ink(INK.hat, 0.2).tube(near ? curve([[0, 0, -0.03], [0, 0.005, 0.1], [0, 0.03, 0.2], [0, 0.075, 0.29]], 2) : [[0, 0, -0.03], [0, 0.075, 0.29]], near ? [0.0105, 0.0105, 0.01, 0.0095, 0.009, 0.0085, 0.008] : [0.013, 0.01], { cap: 1 });
  if (near) for (let k = 0; k < 4; k++) t.blob({ at: [k % 2 ? 0.012 : -0.012, 0.075 + k * 0.02, 0.29 + k * 0.027], r: [0.015, 0.03, 0.013], rot: [0.95, k % 2 ? 0.3 : -0.3, 0], rings: 4 });
  // Buttons on the straps, one of them from something else.
  t.on(NODE.chest);
  for (const x of [-1, 1]) t.ink(x > 0 ? INK.prop : INK.sole, 0.7).blob({ at: [x * 0.098, 0.735, 0.2], r: [0.024, 0.024, 0.013], rings: near ? 5 : 4 });
  b.shape(t, near ? 12 : 6);
  return b.build(instances);
}

export const BO: ModelSource = { key: 'bo', build };

const at: Point = { x: 0, y: 0, z: 0 };

export function bo(o: ActorOptions): Style {
  const look = baseLook();
  look.ink = {
    skin: 0xe8b084, palm: 0xd08c5c, hair: 0xd27a3e, hat: 0xe3bd68, hat2: 0xb98739, top: 0xd9574c, top2: 0xd9574c, bottom: 0x3f7fc4, bottom2: 0x6aa2dc, shoe: 0x4f8a4c, sole: 0xf0e3c0,
    prop: 0xf0c03e, line: 0x2a1a18, mouth: 0xc9383f, light: 0xffffff,
  };
  look.shine = { shoe: 0.6 };
  look.body = [1.08, 1.16, 1.1, 1.05];
  look.belly = 0.03;
  look.head = [...HEAD, 0.35];
  look.prints = [5, 2, 0, 1];
  look.socks = 0.2;
  look.eyes = [0.108, 0.4, 0.01, 0];
  look.nose = 0.02;
  look.ears = 1.1;
  look.cuffs = [0.3, 0.1];
  look.odd = [0, 0, 1.45, 0.1];
  Object.assign(look.build, { scale: 1.07 * (o.scale ?? 1), legs: 0.03, armR: 0.043, legR: 0.056, sleeve: 1.4, sleeveCut: 0.52, trouser: 1.26, trouserCut: 0.62, handSize: 1.24, shoeSize: 1.34 });
  const brim = new Dangle(9, 0.2, 0.2, 0.16);
  const chin = new Dangle(12, 0.25, 0.15, 0.1);
  const straw = new Bob(15, 0.18);
  const jaw = new Bob(20, 0.55);
  let chewing = 0;
  return {
    model: BO,
    look,
    mood: 'happy',
    moodK: 0.35,
    lids: 0.4,
    gait: { bounce: 0.3, sway: 0.9, stoop: -0.05 },
    seed: 0.2,
    crown: HAT_Y + 0.27,
    push: 3.5,
    own: {
      idle: lounge,
      talk(p, a, c) {
        const nod = drift(c.clock * 1.4, 0.3);
        lounge(p, a, c);
        // He may go as far as moving the hand.
        const u = max(0, sin(c.clock * 1.1)) ** 2;
        p[a + P.lx] += 0.16 * u;
        p[a + P.ly] += 0.03 * u;
        p[a + P.lz] += 0.04 * u;
        p[a + P.lCurl] = p[a + P.lIndex] = 0.8 - 0.55 * u;
        p[a + P.headRoll] += 0.09 * nod;
        p[a + P.headPitch] += 0.05 * sin(c.clock * 2.2);
        p[a + P.open] = 0.15 + 0.3 * abs(sin(c.clock * 4.1) * sin(c.clock * 1.7));
      },
      shrug(p, a, c) {
        GESTURES.shrug(p, a, c);
        mood(p, a, 'happy', 0.3);
        p[a + P.browH] = 0.7;
      },
      holdSign(p, a, c) {
        GESTURES.wave(p, a, c);
      },
    },
    dress(out, h: Human, pl: Player, dt, cut) {
      const r = h.row;
      const s = pl.stand;
      const k = 1 / h.size;
      const pose = h.pose;
      const t = pl.cue.clock;
      nodePoint(NODE.head, 0, HAT_Y, 0, at);
      brim.step(at.x, at.y, at.z, s, dt, cut);
      attach(NODE.d, NODE.head, 0, HAT_Y + 0.03 * max(0, pose[P.pop] - 0.3), -0.035, 0, -0.14, 0.03);
      // Up and down it flaps: the free end is a ring, so it rises rather than turns.
      attach(NODE.e, NODE.d, 0, max(-0.12, min(0.16, brim.u * k * 0.9)), 0, 0, brim.f * k * 1.8 + 0.015 * sin(t * 1.1), -brim.l * k * 1.8);
      writeNode(out, r, NODE.d);
      writeNode(out, r, NODE.e);
      // The jaw takes the beard with it; the moustache only hears about it.
      chewing = max(0, sin(t * 0.37)) > 0.5 && pose[P.open] < 0.1 ? min(1, chewing + dt * 2) : max(0, chewing - dt * 3);
      const say = jaw.step(max(0, pose[P.open]), dt);
      const chew = chewing * 0.012 * sin(t * 6.5);
      nodePoint(NODE.head, 0, HY - 0.35, 0.15, at);
      chin.step(at.x, at.y, at.z, s, dt, cut);
      attach(NODE.b, NODE.head, chew, -0.055 * say + max(-0.03, min(0.05, chin.u * k * 0.4)), 0.004 * say, -chin.l * k * 0.8, chin.f * k * 0.7 + 0.03 * say, 0);
      writeNode(out, r, NODE.b);
      attach(NODE.g, NODE.head, chew * 0.5, 0.03 * min(1, say), 0.008 * say);
      writeNode(out, r, NODE.g);
      // The straw points at whatever it was going to say.
      const tilt = straw.step(-0.12 - 0.35 * pose[P.open] + 0.18 * chewing * sin(t * 6.5) + 0.25 * pose[P.browH], dt);
      attach(NODE.c, NODE.head, STRAW[0], STRAW[1] - 0.03 * say, STRAW[2], -0.95 + 0.06 * sin(t * 1.9), -tilt - 0.1, 0);
      writeNode(out, r, NODE.c);
    },
  };
}

/** One thumb behind a strap, one hand in a pocket, weight on one leg. */
function lounge(p: Float32Array, a: number, c: Cue): void {
  GESTURES.idle(p, a, borrow(c, 0, c.clock * 0.7));
  hold(p, false, 0.165, 0.63, 0.25, 0.75, 2.3, -0.4, 0.09, 0.35, 0.8);
  hold(p, true, 0.235, 0.49, 0.1, 2.75, 0.9, 0.25, 0.1, 0.1, 0.5);
  p[a + P.hipX] += 0.02;
  p[a + P.hipRoll] -= 0.05;
  p[a + P.cheRoll] += 0.06;
  p[a + P.chePitch] -= 0.05;
}

/** The corner of his mouth (head space). */
const STRAW = on(-0.17, -0.375, -0.004);
