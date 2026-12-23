/**
 * Nana: small, round, and never surprised by anything. Needles through her bun, her glasses on her
 * head (she will ask about them), pearls, a flowered skirt, slippers. With her knitting (variant
 * `knitting`) she knits, walking or standing, something long in two colours that follows her over
 * the floor; `holdSign` holds up what it turned out to be, and after that it is somebody else's.
 */
import type { ActorOptions } from '../../../contracts/story';
import type { Human, Style } from '../human';
import type { Player } from '../player';
import type { ModelSource } from '../troupe';
import { GESTURES, mood } from '../puppet/acting';
import { Dangle } from '../puppet/dangle';
import { MODE, PuppetGeometryBuilder } from '../puppet/geometry';
import { baseLook } from '../puppet/look';
import { INK, LIMB, NODE, REST } from '../puppet/layout';
import { P, nodePoint, nodes, setNode, toBody, writeHose, writeNode, type Point } from '../puppet/rig';
import { Shape, curve, type V3 } from '../puppet/shape';
import { cap, front } from '../puppet/wardrobe';
import { body, facing, inHand, onHead, outOf } from './kit';

const { sin, cos, max, abs, PI, hypot } = Math;
const HY = REST.headUp;

function hair(s: Shape, near: boolean): void {
  s.on(NODE.head).ink(INK.hair, 0.45);
  cap(s, { fat: 0.05, tilt: -0.52, from: -0.22, rings: near ? 12 : 6, hem: (a) => 0.125 * front(a, 0.46) - 0.05 * front(abs(a) - 0.95, 0.4) - 0.05 * front(abs(a) - 1.6, 0.4) });
  // Rolled at the sides, over the ears.
  for (const x of [-1, 1]) {
    s.blob({ at: [x * 0.278, HY - 0.015, 0.02], r: [0.07, 0.135, 0.125], rot: [0.1, 0, x * 0.1], rings: near ? 8 : 4 });
    if (near) s.ink(INK.hat2, 0.4).tube(curve([[x * 0.18, HY + 0.24, 0.16], [x * 0.29, HY + 0.1, 0.13], [x * 0.335, HY - 0.05, 0.09]], 4), 0.012, { cap: 2 }).ink(INK.hair, 0.45);
  }
  // The bun, wound up, and what holds it.
  s.blob({ at: [0, HY + 0.4, -0.05], r: [0.15, 0.118, 0.145], rings: near ? 9 : 5 });
  if (near) {
    const swirl: V3[] = [];
    for (let k = 0; k <= 22; k++) {
      const t = k / 22;
      const f = t * PI * 4.2 + 3.3;
      const r = 0.148 * (1 - t) ** 0.6;
      swirl.push([sin(f) * r, HY + 0.4 + 0.118 * Math.sqrt(max(0, 1 - (r / 0.15) ** 2)), -0.05 + cos(f) * r]);
    }
    s.ink(INK.hat2, 0.4).tube(swirl, 0.011, { cap: 1 });
  }
  s.ink(INK.hat, 0.6);
  for (const x of [-1, 1]) s.tube([[x * 0.3, HY + 0.62, -0.075], [-x * 0.2, HY + 0.29, -0.03]], [0.0135, 0.012], { cap: 1 });
  s.ink(INK.prop, 0.8);
  for (const x of [-1, 1]) s.blob({ at: [x * 0.312, HY + 0.628, -0.076], r: [0.04, 0.04, 0.04], rings: near ? 7 : 4 });
}

/** Up on her head, where she will never find them. */
function glasses(s: Shape, near: boolean): void {
  s.on(NODE.head);
  for (const x of [-1, 1]) {
    const at = onHead(x * 0.34, 0.92, 0.062);
    const out = outOf(x * 0.2, 0.78);
    s.ink(INK.light, 1).blob({ at, r: [0.078, 0.078, 0.012], rot: facing(out), rings: near ? 6 : 4 });
    s.ink(INK.line, 0.6).torus(at, 0.08, 0.0125, { axis: out, steps: near ? 20 : 8 });
    if (near) s.tube([onHead(x * 0.66, 0.86, 0.06), onHead(x * 1.0, 0.72, 0.062), onHead(x * 1.35, 0.5, 0.065)], 0.0095, { cap: 1 });
  }
  if (near) s.tube([onHead(-0.1, 0.95, 0.07), onHead(0, 0.98, 0.075), onHead(0.1, 0.95, 0.07)], 0.0105, { cap: 1 });
}

function slippers(s: Shape, near: boolean): void {
  for (const node of [NODE.footL, NODE.footR]) {
    s.on(node).ink(INK.shoe, 0.05).blob({ at: [0, 0.04, 0.036], r: [0.068, 0.06, 0.118], from: -0.42, rings: near ? 7 : 4, e: 2.3 });
    s.ink(INK.sole, 0.05).lathe([[0.98, 0], [1.05, 0.004], [1.05, 0.016], [0.98, 0.02]], { at: [0, 0, 0.036], sx: 0.068, sz: 0.12, e: 2.3 });
    if (near) for (const [x, y, z, r] of [[0, 0.108, 0.075, 0.034], [0.022, 0.1, 0.09, 0.024], [-0.022, 0.1, 0.066, 0.024], [0.012, 0.112, 0.055, 0.022]]) s.ink(INK.sole, 0.02).blob({ at: [x, y, z], r: [r, r, r], rings: 5 });
  }
}

/** Two needles, the ball of wool, and two lengths of knitting on the free hoses. */
function knitting(b: PuppetGeometryBuilder, near: boolean): void {
  const s = new Shape(1);
  for (const node of [NODE.a, NODE.b]) {
    s.on(node).ink(INK.hat, 0.7).tube([[0, -0.1, 0], [0, 0.23, 0]], [0.0115, 0.006], { cap: 1 });
    s.ink(INK.prop, 0.8).blob({ at: [0, -0.112, 0], r: [0.026, 0.026, 0.026], rings: near ? 6 : 4 });
  }
  s.on(NODE.c).ink(INK.prop, 0.05).blob({ at: [0, 0, 0], r: [0.1, 0.1, 0.1], rings: near ? 10 : 5 });
  if (near) for (const [x, y, z] of [[1, 0.2, 0.1], [0.2, 1, 0.3], [0.1, 0.3, 1], [1, -0.7, 0.5], [-0.6, 0.8, 0.9]] as V3[]) s.torus([0, 0, 0], 0.096, 0.0115, { axis: [x, y, z], steps: 18 });
  b.shape(s, near ? 14 : 6);
  // A sleeve: open at one end, ribbed at the other. Which nobody knows yet.
  const rings: [number, number][] = [];
  const n = near ? 26 : 9;
  rings.push([0, 0.001], [0, 0.86]);
  for (let k = 0; k <= n; k++) rings.push([k / n, k > n * 0.88 ? 1.16 : 0.92 + 0.08 * sin((k / n) * 9)]);
  rings.push([1, 0.94], [0.985, 0.001]);
  for (const limb of [LIMB.a, LIMB.b]) b.free(limb, near ? 14 : 6, rings, INK.prop, MODE.knit, 0.02);
}

function build(near: boolean, instances: number, wool: boolean) {
  const b = new PuppetGeometryBuilder();
  body(b, near, { skirt: true, shoes: false });
  const s = new Shape(1);
  hair(s, near);
  glasses(s, near);
  b.shape(s, near ? 18 : 7);
  const t = new Shape(1);
  slippers(t, near);
  t.on(NODE.head).ink(INK.light, 1);
  for (const x of [-1, 1]) t.blob({ at: onHead(x * 1.27, -0.36, 0.03), r: [0.032, 0.034, 0.032], rings: near ? 7 : 4 });
  if (near) {
    // Laughter, kept at the corners of the eyes.
    t.ink(INK.palm, 0.05);
    for (const x of [-1, 1]) for (const [a, c] of [[0.045, 0.07], [-0.02, -0.03]]) t.tube([onHead(x * 0.66, a, 0.0), onHead(x * 0.73, (a + c) / 2 + 0.004, 0.001), onHead(x * 0.8, c, 0.0)], [0.0035, 0.005, 0.003], { cap: 1 });
    t.on(NODE.head).ink(INK.palm, 0.35).blob({ at: onHead(0, -0.13, 0.012), r: [0.04, 0.034, 0.034], rings: 8 });
  }
  if (!wool) {
    // Something long, in two colours, already round her neck.
    t.on(NODE.chest).ink(INK.prop, 0.03).torus([0, 0.888, 0.012], 0.148, 0.054, { axis: [0, 1, -0.12], steps: near ? 24 : 9 });
    const end: V3[] = [[0.085, 0.875, 0.17], [0.112, 0.79, 0.215], [0.124, 0.69, 0.242], [0.128, 0.59, 0.25], [0.128, 0.5, 0.254]];
    t.tube(near ? curve(end, 2) : [end[0], end[2], end[4]], near ? [0.05, 0.055, 0.058, 0.06, 0.062, 0.063, 0.064, 0.064, 0.064] : 0.06, { flat: 0.36, ref: [1, 0, 0], cap: 1 });
    t.ink(INK.prop2, 0.03);
    if (near) {
      // Stripes round it, and a fringe.
      for (const f of [-0.5, 0.05, 0.62, 1.3, 2.1, 3.1, 4.1]) {
        const n: V3 = [cos(f), 0, -sin(f)];
        t.torus([sin(f) * 0.148, 0.888 + cos(f) * 0.0178, 0.012 + cos(f) * 0.148], 0.0535, 0.0055, { axis: n, steps: 12 });
      }
      for (const [y, z] of [[0.765, 0.226], [0.655, 0.2465], [0.545, 0.2525]]) t.tube([[0.121 + (0.765 - y) * 0.04, y + 0.017, z], [0.122 + (0.765 - y) * 0.04, y - 0.017, z + 0.002]], 0.0665, { flat: 0.4, ref: [1, 0, 0], cap: 0 });
      for (let k = -2; k <= 2; k++) t.tube([[0.128 + k * 0.024, 0.5, 0.254], [0.129 + k * 0.027, 0.455, 0.256]], [0.0085, 0.01], { cap: 1 });
    }
  }
  b.shape(t, near ? 14 : 6);
  if (wool) knitting(b, near);
  return b.build(instances);
}

export const NANA: ModelSource = { key: 'nana', build: (near, n) => build(near, n, false) };
export const NANA_KNITTING: ModelSource = { key: 'nana-knitting', build: (near, n) => build(near, n, true) };

const at: Point = { x: 0, y: 0, z: 0 };
const end: Point = { x: 0, y: 0, z: 0 };
const hose = new Float64Array(12);
/** A quarter of a turn of wool behind her (m, body space): where the end of it lies when she stands. */
const TAIL = { x: 0.52, z: -0.12 };

export function nana(o: ActorOptions): Style {
  const wool = o.variant === 'knitting';
  const look = baseLook();
  look.ink = {
    skin: 0xffd8b8, palm: 0xf0a988, hair: 0xf1eeff, hat2: 0xc9c2ea, top: 0x1c9f92, top2: 0xfff3e0, bottom: 0x5a4a8a, bottom2: 0xff9ec4, shoe: 0xf08fb8, sole: 0xfff6ee,
    hat: 0xe9b23a, prop: 0xf0604e, prop2: 0xffe3d3, line: 0x2a2036, mouth: 0xd9605c, light: 0xffffff,
  };
  look.body = [0.98, 1.1, 1.14, 0.98];
  look.belly = 0.025;
  look.head = [1.04, 0.98, 1.02, 0.16];
  look.skirt = [0.335, 0.075, 'bottom'];
  look.prints = [6, 1, 11, 1.15];
  look.socks = 0.5;
  look.eyes = [0.112, 0.42, -0.05, 0];
  look.nose = 0.02;
  look.ears = 0.9;
  look.cuffs = [0.14, 0];
  look.odd = [0, 0, 1.05, 0.34];
  Object.assign(look.build, { scale: 0.93 * (o.scale ?? 1), legs: -0.03, sleeve: 1.42, sleeveCut: 0.82, trouserCut: 0.02, handSize: 1.12, shoeSize: 1.2 });
  const ends = [new Dangle(7, 0.5, 0.9, 1.1), new Dangle(8, 0.35, 0.4, 0.8)];
  const ball = new Dangle(5, 0.7, 0.95, 1.3);
  let given = !wool;
  let held = 0;
  const knits = () => wool && !given;
  return {
    model: wool ? NANA_KNITTING : NANA,
    look,
    mood: 'happy',
    moodK: 0.6,
    lids: 0.24,
    gait: { bounce: 0.25, sway: 0.7, stoop: 0.16 },
    seed: 0.1,
    crown: HY + 0.47,
    own: {
      idle(p, a, c) {
        if (knits()) GESTURES.knit(p, a, c);
        else GESTURES.idle(p, a, c);
      },
      talk(p, a, c) {
        if (!knits()) return GESTURES.talk(p, a, c);
        GESTURES.knit(p, a, c);
        p[a + P.headPitch] -= 0.16;
        p[a + P.lookY] = 0;
      },
      think(p, a, c) {
        if (!knits()) return GESTURES.think(p, a, c);
        // The needles stop. That is how one can tell.
        GESTURES.knit(p, a, { ...c, clock: 0.3 });
        mood(p, a, 'think', 0.8);
        p[a + P.headPitch] -= 0.2;
        p[a + P.headRoll] += 0.16;
      },
      hug(p, a, c) {
        // As wide as they go: it is a big parcel.
        const s = sin(c.clock * 2.1);
        for (const right of [false, true]) {
          const h = a + (right ? P.rx : P.lx);
          p[h] = 0.3 - 0.03 * s;
          p[h + 1] = 0.88 + (right ? 0.05 : -0.03);
          p[h + 2] = 0.4 + 0.02 * s;
          p[h + 3] = 0.25;
          p[h + 4] = 1.05;
          p[h + 5] = 0.1;
          p[h + 6] = 1.35;
          p[h + 7] = 0.45;
          p[h + 8] = 0.1;
          p[h + 9] = 0.16;
          p[h + 10] = 0.15;
          p[h + 11] = 1;
          p[h + 12] = 0.03;
          p[h + 13] = 0.3;
        }
        p[a + P.hipRoll] += 0.05 * s;
        p[a + P.hipPitch] += 0.16;
        p[a + P.headRoll] += 0.3;
        p[a + P.headPitch] += 0.02;
        mood(p, a, 'love');
        p[a + P.lidU] = 1;
      },
      holdSign(p, a, c) {
        // One in each hand, held up by the shoulders, for somebody to put their arms in.
        const w = 0.02 * sin(c.clock * 2.4);
        for (const right of [false, true]) {
          const h = a + (right ? P.rx : P.lx);
          p[h] = 0.33;
          p[h + 1] = 1.3 + w;
          p[h + 2] = 0.3;
          p[h + 3] = 0;
          p[h + 4] = 0.5;
          p[h + 5] = 0.05;
          p[h + 6] = 0.4;
          p[h + 7] = 0.1;
          p[h + 8] = p[h + 9] = 0.85;
          p[h + 10] = 0.8;
          p[h + 11] = 1;
          p[h + 12] = 0.02;
          p[h + 13] = 0.4;
        }
        p[a + P.hipY] += 0.02;
        mood(p, a, 'happy');
        p[a + P.lidU] = 0;
        p[a + P.lidL] = 0.5;
      },
    },
    habit(p, _h, pl) {
      // Walking is no reason to put it down.
      if (knits() && pl.v > 0.1) GESTURES.knit(p, 0, pl.cue);
    },
    tweak(p, _h, pl, dt) {
      p[P.browA] += 0.3;
      const holding = pl.gesture === 'holdSign';
      if (holding) held += dt;
      // Handed over: from now on she has her hands free.
      else if (held > 0.4) given = true;
      if (holding) return;
      held = 0;
      if (knits() && pl.v > 0.1) p[P.headPitch] -= 0.1;
    },
    dress(out, h: Human, pl: Player, dt, cut) {
      if (!wool) return;
      const r = h.row;
      const s = pl.stand;
      const holding = pl.gesture === 'holdSign';
      const k = 1 / h.size;
      // Needles, through the fists and crossed in front.
      if (!given && !holding) {
        inHand(NODE.a, false, 0.01, 0.075, 0.035, 0, -0.5, 1.25);
        inHand(NODE.b, true, -0.01, 0.075, 0.035, 0, -0.5, -1.25);
      } else for (const n of [NODE.a, NODE.b]) setNode(n, 0, 0.5, 0, 0, 0, 0, 0.001);
      writeNode(out, r, NODE.a);
      writeNode(out, r, NODE.b);
      if (given && !holding) {
        hose.fill(0);
        for (let i = 1; i < 12; i += 3) hose[i] = 0.5;
        writeHose(out, r, LIMB.a, hose, 0, 0);
        writeHose(out, r, LIMB.b, hose, 0, 0);
        setNode(NODE.c, 0, 0.5, 0, 0, 0, 0, 0.001);
        writeNode(out, r, NODE.c);
        return;
      }
      if (holding) {
        // A sleeve from each hand, swinging a little.
        for (let i = 0; i < 2; i++) {
          const H = (i ? NODE.handR : NODE.handL) * 12;
          const x = nodes[H + 1] * 0.08 + nodes[H + 2] * 0.03 + nodes[H + 3];
          const y = nodes[H + 5] * 0.08 + nodes[H + 6] * 0.03 + nodes[H + 7];
          const z = nodes[H + 9] * 0.08 + nodes[H + 10] * 0.03 + nodes[H + 11];
          nodePoint(i ? NODE.handR : NODE.handL, 0, 0.08, 0.03, at);
          ends[i].step(at.x - s.ux * 0.7 * h.size, at.y - s.uy * 0.7 * h.size, at.z - s.uz * 0.7 * h.size, s, dt, cut || held < 0.05);
          const l = ends[i].l * k, f = ends[i].f * k;
          hang(x, y, z, x + l, y - 0.72 + 0.4 * hypot(l, f), z + f);
          writeHose(out, r, i ? LIMB.b : LIMB.a, hose, 0.072, 0.072);
        }
        setNode(NODE.c, 0, 0.5, 0, 0, 0, 0, 0.001);
        writeNode(out, r, NODE.c);
        return;
      }
      // One long piece from the needles to the floor and after her; the thread, and the ball it comes from.
      const wx = (nodes[NODE.handL * 12 + 3] + nodes[NODE.handR * 12 + 3]) / 2;
      const wy = (nodes[NODE.handL * 12 + 7] + nodes[NODE.handR * 12 + 7]) / 2;
      const wz = (nodes[NODE.handL * 12 + 11] + nodes[NODE.handR * 12 + 11]) / 2;
      const spot = (d: Dangle, x: number, z: number) => {
        d.step(s.x + (s.lx * x + s.fx * z) * h.size, s.y + (s.ly * x + s.fy * z) * h.size, s.z + (s.lz * x + s.fz * z) * h.size, s, dt, cut);
        const q = d.l * k + x, w = d.f * k + z;
        toBody(s.x, s.y, s.z, end);
        end.x += q;
        end.z += w;
      };
      spot(ends[0], TAIL.x, TAIL.z);
      const floor = end.y + 0.062;
      hose[0] = wx;
      hose[1] = wy + 0.075;
      hose[2] = wz + 0.075;
      hose[3] = wx + 0.05;
      hose[4] = floor - 0.12;
      hose[5] = wz + 0.24;
      hose[6] = wx * 0.4 + end.x * 0.6 + 0.12;
      hose[7] = floor - 0.05;
      hose[8] = (wz + 0.3) * 0.45 + end.z * 0.55 + 0.1;
      hose[9] = end.x;
      hose[10] = floor;
      hose[11] = end.z;
      writeHose(out, r, LIMB.a, hose, 0.066, 0.07);
      spot(ball, -0.42, 0.34);
      const roll = hypot(ball.l, ball.f) * 9 * k;
      setNode(NODE.c, end.x, end.y + 0.1, end.z, ball.f * 3, roll, ball.l * 3);
      writeNode(out, r, NODE.c);
      hang(wx - 0.03, wy + 0.09, wz + 0.08, end.x, end.y + 0.14, end.z);
      writeHose(out, r, LIMB.b, hose, 0.0062, 0.0062);
    },
  };
}

/** A hanging piece: straight down out of one end, slack before the other. */
function hang(x: number, y: number, z: number, x1: number, y1: number, z1: number): void {
  const h = y - y1;
  hose[0] = x;
  hose[1] = y;
  hose[2] = z;
  hose[3] = x + (x1 - x) * 0.08;
  hose[4] = y - h * 0.4;
  hose[5] = z + (z1 - z) * 0.08;
  hose[6] = x + (x1 - x) * 0.6;
  hose[7] = y - h * 0.8;
  hose[8] = z + (z1 - z) * 0.6;
  hose[9] = x1;
  hose[10] = y1;
  hose[11] = z1;
}
