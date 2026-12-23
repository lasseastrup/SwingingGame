/**
 * Chef Olive: Slice of Life. Big, and bigger when she speaks. The toque has its own weather, the
 * hoops swing, the peel is a sceptre, and her eyes shut whenever she thinks of the crust.
 */
import type { ActorOptions } from '../../../contracts/story';
import type { Human, Style } from '../human';
import type { Player } from '../player';
import type { ModelSource } from '../troupe';
import { GESTURES, borrow, drift, ease, mood } from '../puppet/acting';
import { Bob, Dangle } from '../puppet/dangle';
import { PuppetGeometryBuilder } from '../puppet/geometry';
import { baseLook } from '../puppet/look';
import { INK, NODE, REST } from '../puppet/layout';
import { P, hangNode, nodePoint, pivotNode, setNode, stretchNode, writeNode, type Point } from '../puppet/rig';
import { Shape, curve } from '../puppet/shape';
import { cap, front } from '../puppet/wardrobe';
import { attach, bend, body, chestAt, facing, hold, onBody, onHead, pole, soft, type Girth } from './kit';

const { sin, cos, max, min, abs, PI } = Math;
const HY = REST.headUp;
const HAT_Y = HY + 0.15;
/** She is all of this. */
const GIRTH: Girth = { body: [1.12, 1.28, 1.24, 1.14], belly: 0.045 };
/** Where her back is, at the waist. */
const BACK = onBody(GIRTH, 0.665, PI)[2];
/** Where on the peel she holds it (m over its foot). */
const GRIP = 0.7;

function hair(s: Shape, near: boolean): void {
  s.on(NODE.head).ink(INK.hair, 0.5);
  cap(s, { fat: 0.03, tilt: -0.5, from: -0.2, rings: near ? 11 : 6, hem: (a) => 0.09 * front(a, 0.42) - 0.06 * front(abs(a) - 1.0, 0.4) });
  for (const x of [-1, 1]) {
    // A swoop from the parting over each ear.
    s.tube(near ? curve([[x * 0.12, HY + 0.2, 0.235], [x * 0.26, HY + 0.08, 0.155], [x * 0.315, HY - 0.09, 0.06], [x * 0.25, HY - 0.2, -0.02]], 3) : [[x * 0.13, HY + 0.18, 0.22], [x * 0.31, HY - 0.04, 0.08], [x * 0.26, HY - 0.18, -0.02]],
      near ? [0.05, 0.066, 0.078, 0.083, 0.084, 0.082, 0.076, 0.066, 0.052, 0.03] : [0.06, 0.085, 0.04], { cap: near ? 2 : 1, flat: 0.72, ref: [0, 0.4, 1] });
  }
  // Pinned up at the back, by somebody in a hurry.
  s.blob({ at: [0, HY - 0.1, -0.27], r: [0.13, 0.12, 0.11], rings: near ? 8 : 4 });
  if (near) s.ink(INK.prop, 0.3).tube([[-0.17, HY - 0.03, -0.3], [0.17, HY - 0.16, -0.33]], [0.012, 0.012], { cap: 1 });
}

function toque(s: Shape, near: boolean): void {
  s.on(NODE.d).ink(INK.hat, 0.06).lathe([[0.27, -0.005], [0.279, 0.0], [0.276, 0.08], [0.283, 0.17], [0.27, 0.2]], { sz: 1.02 });
  const from = s.mark;
  // Weather.
  const n = near ? 7 : 5;
  for (let k = 0; k < n; k++) {
    const f = (k / n) * PI * 2 + 0.25;
    const q = 1 + 0.12 * sin(k * 2.4);
    s.blob({ at: [sin(f) * 0.215, 0.335 + 0.035 * sin(k * 1.9 + 1), cos(f) * 0.215], r: [0.165 * q, 0.155 * q, 0.165 * q], rings: near ? 9 : 5 });
  }
  s.blob({ at: [0.01, 0.44, 0], r: [0.225, 0.17, 0.225], rings: near ? 9 : 5 });
  s.blob({ at: [0, 0.27, 0], r: [0.262, 0.13, 0.262], rings: near ? 7 : 4 });
  bend(s, from, (y) => [NODE.d, NODE.e, soft(0.16, 0.36, y)]);
  if (near) {
    s.on(NODE.d).ink(INK.hat2, 0.05);
    for (let k = 0; k < 13; k++) {
      const f = (k / 13) * PI * 2;
      s.tube([[sin(f) * 0.277, 0.05, cos(f) * 0.283], [sin(f) * 0.281, 0.18, cos(f) * 0.287]], [0.005, 0.0075], { cap: 1 });
    }
  }
}

/** Along +y, held at the origin; the blade's face to the front. */
function peel(s: Shape, near: boolean): void {
  s.on(NODE.f).ink(INK.prop, 0.25).tube([[0, -GRIP, 0], [0, 0.62, 0]], [0.021, 0.019], { cap: near ? 2 : 1 });
  s.tube(near ? curve([[0, 0.6, 0], [0, 0.72, 0], [0, 0.88, 0], [0, 0.99, 0]], 3) : [[0, 0.62, 0], [0, 0.8, 0], [0, 1.02, 0]], near ? [0.04, 0.098, 0.146, 0.17, 0.182, 0.188, 0.19, 0.189, 0.184, 0.172] : [0.05, 0.19, 0.16], { flat: 0.09, ref: [1, 0, 0], cap: near ? 6 : 1, e: 2.6 });
  s.ink(INK.prop2, 0.2).tube([[0, 0.55, 0], [0, 0.7, 0]], [0.026, 0.05], { flat: 0.42, ref: [1, 0, 0], cap: 1 });
  // Burnt into it on the first day: a slice.
  for (const z of near ? [0.0168, -0.0168] : [0.0168]) {
    s.ink(INK.sole, 0.25).tube([[0, 0.72, z], [0, 0.955, z]], [0.004, 0.092], { flat: 0.045, ref: [1, 0, 0], cap: 0 });
    s.ink(INK.prop2, 0.2).tube([[-0.09, 0.965, z], [0.09, 0.965, z]], 0.02, { flat: 0.6, ref: [0, 1, 0], cap: near ? 2 : 1 });
    s.ink(INK.mouth, 0.3);
    for (const [x, y] of [[0.024, 0.91], [-0.034, 0.888], [0.006, 0.82]]) s.blob({ at: [x, y, z * 1.25], r: [0.02, 0.02, 0.004], rings: 4 });
  }
}

function build(near: boolean, instances: number) {
  const b = new PuppetGeometryBuilder();
  body(b, near, {});
  const s = new Shape(1);
  hair(s, near);
  b.shape(s, near ? 17 : 7);
  const t = new Shape(1);
  toque(t, near);
  b.shape(t, near ? 16 : 7);
  const q = new Shape(1);
  peel(q, near);
  b.shape(q, near ? 24 : 9);
  const c = new Shape(1);
  c.on(NODE.head).ink(INK.palm, 0.35).blob({ at: onHead(0, -0.13, 0.014), r: [0.044, 0.038, 0.037], rings: near ? 8 : 4 });
  if (near) {
    c.ink(INK.hair, 0.4).blob({ at: onHead(0.4, -0.47, 0.001), r: [0.0105, 0.0105, 0.0105], rings: 5 });
    // Buttons, two by two.
    c.ink(INK.hair, 0.6);
    for (const y of [0.8, 0.735]) for (const x of [0.3, -0.3]) c.on(NODE.hips, NODE.chest, chestAt(y)).blob({ at: onBody(GIRTH, y, x, 0.002), r: [0.0165, 0.0165, 0.01], rot: facing(onBody(GIRTH, y, x, 1)), rings: 4 });
  }
  // The neckerchief: olive, naturally.
  c.on(NODE.chest).ink(INK.bottom2, 0.12).torus([0, 0.885, 0.014], 0.145, 0.042, { axis: [0, 1, -0.16], steps: near ? 22 : 8 });
  c.blob({ at: [0, 0.846, 0.178], r: [0.04, 0.036, 0.034], rings: near ? 6 : 4 });
  for (const x of [-1, 1]) c.tube([[x * 0.012, 0.84, 0.192], [x * 0.052, 0.782, 0.232]], [0.014, 0.05], { flat: 0.3, ref: [1, x * 0.7, 0], cap: 0 });
  // Hoops.
  for (const [node, x] of [[NODE.b, 1], [NODE.c, -1]] as const) c.on(node).ink(INK.shoe, 0.9).torus([x * 0.006, -0.056, 0], 0.05, 0.0095, { axis: [1, 0, 0.35 * x], steps: near ? 18 : 7 });
  // The apron's strings, tied behind, twice.
  if (near) {
    c.on(NODE.hips, NODE.chest, chestAt(0.665)).ink(INK.bottom2, 0.1).tube(curve([1.5, 2, 2.6, PI, -2.6, -2, -1.5].map((f) => onBody(GIRTH, 0.665, f, 0.006)), 2), 0.0155, { flat: 0.45, ref: [0, 1, 0], cap: 1 });
    c.on(NODE.hips);
    for (const x of [-1, 1]) {
      c.torus([x * 0.058, 0.665, BACK - 0.012], 0.045, 0.011, { axis: [0.15 * x, 0.35, 1], steps: 12, sx: 1.25 });
      c.on(NODE.hips, NODE.a, 0.6).tube([[x * 0.02, 0.66, BACK - 0.014], [x * 0.045, 0.5, BACK - 0.05], [x * 0.06, 0.38, BACK - 0.05]], 0.0115, { cap: 1 }).on(NODE.hips);
    }
  }
  b.shape(c, near ? 13 : 6);
  // The apron: long, green, over all of her, and it has seen things.
  b.cloth(near ? 26 : 8, near ? 13 : 4, (u, v) => {
    const k = u * 2 - 1;
    const y = 0.69 - 0.52 * v;
    const f = k * (1.6 - 0.36 * soft(0.3, 1, v));
    if (y > 0.47) return { p: onBody(GIRTH, y, f, 0.014 - 0.006 * soft(0.12, 0, v)), node: NODE.hips, node2: NODE.chest, blend: chestAt(y) };
    // From her widest down it is a skirt.
    const [x, , z] = onBody(GIRTH, 0.47, f, 0.014 + (0.47 - y) * 0.2 + 0.012 * (0.47 - y) * 3 * sin(u * 26));
    return { p: [x, y + 0.06 * (0.47 - y) * cos(k * 3), z], node: NODE.hips, node2: NODE.a, blend: soft(0.47, 0.17, y) };
  }, { ink: INK.bottom2, thick: 0.012, gloss: 0.1 });
  return b.build(instances);
}

export const OLIVE: ModelSource = { key: 'olive', build };

const at: Point = { x: 0, y: 0, z: 0 };

export function olive(o: ActorOptions): Style {
  const look = baseLook();
  look.ink = {
    skin: 0xe5a878, palm: 0xcf8757, hair: 0x33202a, hat: 0xfffdf8, hat2: 0xc9d2ea, top: 0xfbf7ef, top2: 0xfbf7ef, bottom: 0x39404f, bottom2: 0x7d9a2c, shoe: 0xe6a92b, sole: 0xf6d36b,
    prop: 0xc98d52, prop2: 0x9a6233, line: 0x24161c, mouth: 0xd13b40, light: 0xffffff,
  };
  look.shine = { hair: 0.5 };
  look.body = [...GIRTH.body];
  look.belly = GIRTH.belly;
  look.head = [1.03, 0.99, 1.02, 0.2];
  look.prints = [0, 1, 4, 0.55];
  look.socks = 0.3;
  look.eyes = [0.112, 0.43, -0.02, 0];
  look.paint = [0, 0, 0, 1];
  look.nose = 0.02;
  look.ears = 0.8;
  look.cuffs = [0.24, 0.24];
  look.odd = [0, 0, 1.75, 0.55];
  Object.assign(look.build, { scale: 1.12 * (o.scale ?? 1), legs: -0.01, trunk: 0.01, arms: 1.05, armR: 0.044, legR: 0.058, sleeve: 1.42, sleeveCut: 0.62, trouser: 1.5, trouserCut: 0.88, handSize: 1.16, shoeSize: 1.2 });
  const puff = new Dangle(11.5, 0.16, 0.15, 0.24);
  const hoops = new Dangle(13, 0.12, 0.15, 0.07);
  const hem = new Dangle(8.5, 0.4, 0.4, 0.2);
  const hop = new Bob(16, 0.25);
  let raised = 0;
  let leaning = false;
  return {
    model: OLIVE,
    look,
    mood: 'happy',
    moodK: 0.8,
    gait: { bounce: 0.5, sway: 0.85, stoop: -0.05 },
    seed: 0.34,
    crown: HAT_Y + 0.34,
    over: 0.26,
    shade: 0.46,
    own: {
      idle(p, a, c) {
        GESTURES.idle(p, a, borrow(c, 0));
        GESTURES.handsOnHips(p, a, c);
      },
      talk(p, a, c) {
        // A performance in two gestures: to the gods, and to the heart.
        const w = 0.5 + 0.5 * sin(c.clock * 1.9);
        const e = ease((w - 0.3) / 0.4);
        const beat = sin(c.clock * 4.4);
        hold(p, true, 0.46 * e + 0.05 * (1 - e), 1.12 * e + 0.76 * (1 - e) + 0.03 * beat, 0.2 * e + 0.31 * (1 - e), 0.45 * e + 0.9 * (1 - e), 0.35 * e + 2.3 * (1 - e), 0.55 * e - 0.6 * (1 - e), 0.05, 0.6, 0.12);
        p[a + P.rSpread] = 0.6 * e + 0.2;
        p[a + P.rThumb] = 0.1;
        mood(p, a, 'happy');
        p[a + P.chePitch] -= 0.1 * e;
        p[a + P.headPitch] -= 0.14 * e - 0.05;
        p[a + P.headRoll] += 0.1 * drift(c.clock * 1.3, c.seed);
        p[a + P.lidU] = 0.95 * (1 - e);
        p[a + P.y] += 0.015 * max(0, beat);
        p[a + P.open] = 0.2 + 0.5 * abs(sin(c.clock * 7.3) * sin(c.clock * 2.9));
      },
      holdSign(p, a, c) {
        GESTURES.handsOnHips(p, a, c);
        mood(p, a, 'eager');
        p[a + P.y] += 0.02 * max(0, sin(c.clock * 7));
      },
    },
    habit(p) {
      hold(p, false, 0.46, 0.62, 0.13, 1.35, 1.5, 0.05, 0.03);
    },
    tweak(p, _h, pl) {
      const g = pl.gesture;
      raised = g === 'holdSign' || g === 'cheer' ? 1 : g === 'jump' || g === 'panic' ? 0.6 : g === 'highFive' || g === 'wave' || g === 'dance' || g === 'float' ? 0.35 : min(0.3, pl.v * 0.4);
      leaning = g === 'clap' || g === 'hug' || g === 'hang' || g === 'knit' || g === 'sit';
      if (leaning) return;
      const bounce = sin(pl.cue.clock * 7);
      hold(p, false, 0.47 - 0.03 * raised, 0.62 + 0.5 * raised + 0.05 * bounce * raised, 0.13, 1.35, 1.5, 0.05, 0.03);
    },
    dress(out, h: Human, pl: Player, dt, cut) {
      const r = h.row;
      const s = pl.stand;
      const k = 1 / h.size;
      const pose = h.pose;
      // The toque: the band goes where she goes, the rest decides for itself.
      const up = hop.step(0.05 * max(0, pose[P.pop] - 0.3), dt);
      attach(NODE.d, NODE.head, 0, HAT_Y + max(-0.01, up), -0.03, 0, -0.1, 0.03);
      nodePoint(NODE.d, 0, 0.42, 0, at);
      puff.step(at.x, at.y, at.z, s, dt, cut);
      const breathe = 0.02 * sin(pl.cue.clock * 1.7) + 0.05 * pose[P.open];
      const squash = max(-0.3, min(0.3, puff.u * k * 1.6)) + breathe;
      setNode(NODE.e, puff.l * k * 0.8, 0.2 * -squash, puff.f * k * 0.8, 0, puff.f * k * 1.5, -puff.l * k * 1.5);
      stretchNode(NODE.e, 1 - squash * 0.5, 1 + squash, 1 - squash * 0.5);
      hangNode(NODE.e, NODE.d);
      writeNode(out, r, NODE.d);
      writeNode(out, r, NODE.e);
      nodePoint(NODE.head, 0, HY - 0.1, 0, at);
      hoops.step(at.x, at.y, at.z, s, dt, cut);
      for (let x = -1; x < 2; x += 2) {
        const node = x > 0 ? NODE.b : NODE.c;
        attach(node, NODE.head, x * 0.306, HY - 0.1, 0.045, 0, -hoops.f * k * 9, hoops.l * k * 9 - pose[P.headRoll]);
        writeNode(out, r, node);
      }
      nodePoint(NODE.hips, 0, 0.2, 0.3, at);
      hem.step(at.x, at.y, at.z, s, dt, cut);
      pivotNode(NODE.a, NODE.hips, 0, 0.56, 0.1, 0, -hem.f * k * 1.5 + hem.u * k - 0.12 * min(1, pl.v), -hem.l * k * 1.5);
      writeNode(out, r, NODE.a);
      const lean = 0.05 * sin(pl.cue.clock * (3 + 4 * raised)) * raised;
      if (leaning) setNode(NODE.f, 0.36, 0.64, 0.02, 0.2, -0.05, -0.05);
      else pole(NODE.f, s, raised, GRIP, 0.3, 0.02 + 0.4 * pose[P.hipPitch] - 0.35 * min(1, pl.v), -0.09 + lean);
      writeNode(out, r, NODE.f);
    },
  };
}
