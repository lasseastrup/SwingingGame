/**
 * Pip, nine: the first person to put a hand up. Hair that nobody has won an argument with, two front
 * teeth with a gap, a plaster on the forehead and one on the knee, one sock up. The sign is home-made
 * and the question mark is in a different pen, because the first one ran out.
 */
import type { ActorOptions } from '../../../contracts/story';
import { PIP_SIGN, signCell } from '../../crowd/signs';
import type { Human, Style } from '../human';
import type { Player } from '../player';
import type { ModelSource } from '../troupe';
import { GESTURES, mood } from '../puppet/acting';
import { Dangle } from '../puppet/dangle';
import { MODE, PuppetGeometryBuilder } from '../puppet/geometry';
import { baseLook } from '../puppet/look';
import { INK, LIMB, NODE, REST } from '../puppet/layout';
import { P, nodePoint, nodes, pivotNode, setNode, toBody, writeNode } from '../puppet/rig';
import { Shape, curve, type V3 } from '../puppet/shape';
import { cap, front } from '../puppet/wardrobe';
import { body, lock, onHead } from './kit';

const { sin, cos, max, min } = Math;
const HY = REST.headUp;
/** From the hand up the stick to the middle of the board, and down to its foot (m). */
const BOARD = 0.86;

/** Hair: locks going everywhere from the crown, in two browns, and one that has given up on the rest. */
function hair(s: Shape, near: boolean): void {
  s.on(NODE.head).ink(INK.hair, 0.25);
  cap(s, { fat: 0.022, tilt: -0.66, from: -0.08, rings: near ? 9 : 6, hem: (a) => 0.07 * front(a, 0.8) - 0.06 * front(Math.abs(a) - 1.4, 0.35) });
  // Yaw and pitch at the root, on the way and at the tip, and how far off the head: fringe, sides, back, top.
  const locks: [V3, V3, V3, number, number][] = [
    [[-0.5, 1.25, 0.03], [-0.16, 0.92, 0.075], [0.06, 0.6, 0.035], 0.08, 0],
    [[0.3, 1.3, 0.03], [0.5, 0.95, 0.075], [0.72, 0.66, 0.035], 0.082, 1],
    [[-0.7, 1.2, 0.03], [-0.66, 0.86, 0.07], [-0.44, 0.55, 0.03], 0.078, 1],
    [[0.7, 1.2, 0.03], [1.0, 0.82, 0.07], [1.16, 0.44, 0.05], 0.08, 0],
    [[-1.0, 1.2, 0.03], [-1.14, 0.78, 0.07], [-1.05, 0.36, 0.045], 0.08, 0],
    [[1.2, 1.1, 0.03], [1.5, 0.62, 0.07], [1.62, 0.16, 0.085], 0.085, 0],
    [[-1.3, 1.1, 0.03], [-1.6, 0.6, 0.07], [-1.72, 0.14, 0.09], 0.085, 1],
    [[1.9, 1.1, 0.03], [2.1, 0.5, 0.075], [2.2, -0.06, 0.09], 0.09, 1],
    [[-1.9, 1.1, 0.03], [-2.15, 0.5, 0.075], [-2.25, -0.08, 0.09], 0.09, 0],
    [[2.6, 1.0, 0.03], [2.7, 0.4, 0.08], [2.75, -0.2, 0.07], 0.095, 0],
    [[-2.6, 1.0, 0.03], [-2.75, 0.4, 0.08], [-2.7, -0.2, 0.07], 0.095, 1],
    [[0.0, 1.1, 0.02], [0.3, 1.25, 0.1], [0.42, 1.0, 0.16], 0.085, 0],
    [[-0.4, 1.3, 0.02], [-0.7, 1.15, 0.1], [-0.8, 0.9, 0.17], 0.085, 0],
    [[2.4, 1.35, 0.02], [1.6, 1.15, 0.1], [1.35, 0.92, 0.17], 0.085, 1],
    [[-2.6, 1.3, 0.02], [-2.0, 1.1, 0.1], [-1.7, 0.86, 0.17], 0.085, 0],
    [[3.1, 1.2, 0.02], [3.0, 0.9, 0.1], [2.8, 0.62, 0.16], 0.09, 0],
  ];
  for (const [a, b, c, r, light] of near ? locks : locks.slice(0, 11)) lock(s.ink(light ? INK.hat : INK.hair, 0.25), a, b, c, r, near, 0.12);
}

/** The sign: a slat, and a square of card that was a box; its origin where the hand holds it. */
function sign(b: PuppetGeometryBuilder, near: boolean): void {
  const s = new Shape(1).on(NODE.b).ink(INK.prop2, 0.1);
  s.box([0, 0.14, -0.012], [0.052, 1.62, 0.026], { round: 0.008 });
  s.ink(INK.prop, 0.05).slab([0, BOARD, 0.008], [0.62, 0.42, 0.018], [0, 0, 0.02]);
  if (near) for (const y of [0.183, -0.178]) s.ink(INK.line, 0.6).blob({ at: [0, BOARD + y, 0.02], r: [0.01, 0.01, 0.007], rings: 4 });
  b.shape(s, near ? 8 : 4);
  // The writing: a sheet just in front of the card.
  const W = 0.29;
  const H = 0.19;
  b.cloth(1, 1, (u, v) => ({ p: [(u * 2 - 1) * W, BOARD + (v * 2 - 1) * H, 0.0205], node: NODE.b }), { ink: INK.prop, mode: MODE.sign, thick: 0.002, gloss: 0.05 });
}

/** A plaster: a rounded strip lying on the forehead, with its pad. */
function plaster(b: PuppetGeometryBuilder): void {
  const at = (u: number, v: number): V3 => {
    const x = (u * 2 - 1) * 0.2;
    const y = (v * 2 - 1) * 0.058;
    const round = Math.sqrt(1 - 0.8 * max(0, (Math.abs(u * 2 - 1) - 0.72) / 0.28) ** 2);
    const c = cos(0.5), n = sin(0.5);
    return onHead(0.4 + x * c - y * round * n, 0.5 + x * n + y * round * c, 0.008);
  };
  b.cloth(12, 3, (u, v) => ({ p: at(u, v), node: NODE.head, ink: Math.abs(u - 0.5) < 0.16 ? INK.sole : INK.hat2 }), { ink: INK.hat2, thick: 0.012, gloss: 0.1 });
}

export const PIP: ModelSource = {
  key: 'pip',
  build(near, instances) {
    const b = new PuppetGeometryBuilder();
    body(b, near, { bareLegs: [LIMB.legL] });
    const mop = new Shape(1);
    hair(mop, near);
    b.shape(mop, near ? 10 : 6);
    const s = new Shape(1);
    // The cowlick, on a spring.
    s.on(NODE.a).ink(INK.hair, 0.3).tube(curve([[0, HY + 0.26, -0.08], [-0.01, HY + 0.42, -0.13], [0.06, HY + 0.52, -0.09], [0.15, HY + 0.5, 0.0]], near ? 3 : 1), near ? [0.062, 0.062, 0.06, 0.057, 0.052, 0.046, 0.038, 0.03, 0.02, 0.01] : [0.062, 0.056, 0.04, 0.012], { cap: 2 });
    if (near) {
      // The sock that has come down.
      s.on(NODE.footL).ink(INK.sole, 0.05).torus([0, 0.075, -0.018], 0.041, 0.017, { axis: [0.1, 1, 0.12], steps: 14 });
      s.torus([0, 0.1, -0.02], 0.039, 0.015, { axis: [-0.16, 1, -0.05], steps: 14 });
      // Laces, for tripping over.
      for (const node of [NODE.footL, NODE.footR]) for (const z of [0.045, 0.075]) s.on(node).ink(INK.sole, 0.1).tube([[-0.036, 0.09 - (z - 0.045) * 0.35, z], [0, 0.1 - (z - 0.045) * 0.35, z + 0.004], [0.036, 0.09 - (z - 0.045) * 0.35, z]], 0.007, { cap: 1 });
    }
    b.shape(s, near ? 14 : 7);
    sign(b, near);
    if (near) {
      plaster(b);
      b.patch(LIMB.legR, 0.08, 0.34, 0, 1.05, INK.hat2, 1.12);
      b.patch(LIMB.legR, 0.14, 0.28, 0, 0.42, INK.sole, 1.17);
    }
    return b.build(instances);
  },
};

const at = { x: 0, y: 0, z: 0 };
const foot = { x: 0, y: 0, z: 0 };

export function pip(o: ActorOptions): Style {
  const look = baseLook();
  look.ink = {
    skin: 0xb97a4c, palm: 0xd29468, hair: 0x38231a, hat: 0x5a3826, hat2: 0xf6c793, top: 0xf0604e, top2: 0xfff6e6, bottom: 0x3a5a92, bottom2: 0x5b7fc0, shoe: 0x2fb6a4, sole: 0xfdf6e8,
    prop: 0xfff0d6, prop2: 0xd9ae78, line: 0x2a1b1a, mouth: 0xdb5f58,
  };
  look.body = [0.86, 0.9, 0.92, 0.88];
  look.head = [1.1, 1.06, 1.08, 0.1];
  look.prints = [1, 2.2, 0, 1];
  look.socks = 0.36;
  look.eyes = [0.128, 0.42, -0.06, 0];
  look.paint = [0, 0, 1, 0];
  look.nose = 0.86;
  look.ears = 1.55;
  look.cuffs = [0.3, 0.22];
  look.odd = [1, 0, 1.15, 0.15];
  const [col, row] = signCell(PIP_SIGN);
  look.sign = [col, row, BOARD, 1];
  Object.assign(look.build, { scale: 0.76 * (o.scale ?? 1), legs: -0.01, trunk: -0.03, legR: 0.047, armR: 0.036, sleeve: 1.42, sleeveCut: 0.3, trouser: 1.75, trouserCut: 0.43, handSize: 1.22, shoeSize: 1.34 });
  const lick = new Dangle(15, 0.16, 0.25, 0.3);
  let raised = 0;
  /** Both hands wanted: the sign leans on a shoulder meanwhile. */
  let leaning = false;
  return {
    model: PIP,
    look,
    mood: 'happy',
    moodK: 0.85,
    gait: { bounce: 1, sway: 0.4, stoop: 0 },
    seed: 0.31,
    own: {
      // Up with it, on tiptoe, the other hand on a hip: this is what it says.
      holdSign(p, a, c) {
        GESTURES.handsOnHips(p, a, c);
        const w = sin(c.clock * 6.5);
        for (const f of [P.fly, P.fry]) p[a + f] += 0.035;
        for (const f of [P.flPitch, P.frPitch]) p[a + f] += 0.4;
        p[a + P.hipY] += 0.04 + 0.02 * w;
        p[a + P.headRoll] += 0.08 * sin(c.clock * 3.2);
        mood(p, a, 'eager');
      },
    },
    crown: 0.8,
    habit(p) {
      // The sign's stick, held beside the body with its foot on the ground.
      hold(p, 0.5, 0.62, 0.1);
    },
    tweak(p, _h, pl) {
      const g = pl.gesture;
      // Up with it when there is something to celebrate; one arm stays with the sign whatever happens.
      const up = g === 'holdSign' || g === 'cheer' ? 1 : g === 'jump' || g === 'highFive' || g === 'wave' ? 0.45 : min(0.3, pl.v * 0.4);
      raised = up;
      leaning = g === 'clap' || g === 'hug';
      if (leaning) return;
      const bounce = 0.05 * sin(pl.cue.clock * 7);
      hold(p, 0.5 - 0.04 * up, 0.62 + 0.52 * up + bounce * up, 0.1);
      if (g === 'idle') p[P.y] += 0.02 * max(0, sin(pl.cue.clock * 3.1)) * max(0, sin(pl.cue.clock * 0.7));
    },
    dress(out, h: Human, pl: Player, dt, cut) {
      const r = h.row;
      // The cowlick lags behind the head, and has opinions about jumping.
      nodePoint(NODE.head, 0, 0.82, 0, at);
      lick.step(at.x, at.y, at.z, pl.stand, dt, cut);
      pivotNode(NODE.a, NODE.head, 0, HY + 0.26, -0.07, 0, lick.f * 2.6 - lick.u * 1.2, -lick.l * 2.6, 1);
      writeNode(out, r, NODE.a);
      // The sign: through the left hand, its foot on the ground unless it is being waved.
      const o = NODE.handL * 12;
      const hx = nodes[o + 1] * 0.085 + nodes[o + 2] * 0.03 + nodes[o + 3];
      const hy = nodes[o + 5] * 0.085 + nodes[o + 6] * 0.03 + nodes[o + 7];
      const hz = nodes[o + 9] * 0.085 + nodes[o + 10] * 0.03 + nodes[o + 11];
      const lean = 0.05 * sin(pl.cue.clock * (3 + 5 * raised)) * (0.35 + raised);
      setNode(NODE.b, hx, hy, hz, 0.12, 0.03 + 0.4 * h.pose[P.hipPitch] - 0.42 * min(1, pl.v), -0.13 + lean, 1);
      if (leaning) setNode(NODE.b, 0.245, 0.64, 0.02, 0.15, -0.04, -0.07, 1);
      if (raised < 0.05) {
        // Standing on the ground: slide it through the hand so its foot does.
        toBody(pl.stand.x, pl.stand.y, pl.stand.z, foot);
        nodes[NODE.b * 12 + 7] = foot.y + 0.66;
      }
      writeNode(out, r, NODE.b);
    },
  };
}

/** The left hand round the sign's stick. */
function hold(p: Float32Array, x: number, y: number, z: number): void {
  p[P.lx] = x;
  p[P.ly] = y;
  p[P.lz] = z;
  p[P.lYaw] = 0;
  p[P.lPitch] = 1.35;
  p[P.lRoll] = 0.05;
  p[P.lTwist] = 1.5;
  p[P.lSpread] = 0.05;
  p[P.lIndex] = 0.9;
  p[P.lCurl] = 0.92;
  p[P.lThumb] = 0.7;
  p[P.lSize] = 1;
  p[P.lBow] = 0.02;
  p[P.lDrop] = 0.5;
}
