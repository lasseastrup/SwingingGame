/**
 * Mayor Biggs: a very small mayor under a very tall hat, with a load-bearing moustache and more chain
 * of office than there is room for. The hat has a life of its own and is always a moment behind.
 * Without it (`hatless`) there is a bald head, and one curl that thinks it is a hat.
 */
import type { ActorOptions } from '../../../contracts/story';
import type { Human, Style } from '../human';
import type { Player } from '../player';
import type { ModelSource } from '../troupe';
import { GESTURES, mood } from '../puppet/acting';
import { Bob, Dangle } from '../puppet/dangle';
import { PuppetGeometryBuilder } from '../puppet/geometry';
import { baseLook } from '../puppet/look';
import { INK, NODE, REST } from '../puppet/layout';
import { P, hangNode, nodePoint, pivotNode, setNode, stretchNode, writeNode, type Point } from '../puppet/rig';
import { Shape, curve, type V3 } from '../puppet/shape';
import { HAIR } from '../puppet/wardrobe';
import { attach, bend, body, onHead, soft } from './kit';

const { sin, cos, max, min, PI } = Math;
const HY = REST.headUp;
const HAT_Y = HY + 0.105;
/** His head, against everybody else's: width, height, depth. */
const HEAD = [1.06, 0.95, 1.03] as const;
/** The hat, from the brim up (m, before he is made small). */
const TALL = 1.12;

function hat(near: boolean, b: PuppetGeometryBuilder): void {
  const s = new Shape(1).on(NODE.d).ink(INK.hat, 0.55);
  const from = s.mark;
  // A little wider at the top, as if it were still growing.
  const profile: [number, number][] = [[0.27, -0.01]];
  const n = near ? 12 : 5;
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    profile.push([0.272 + 0.075 * t ** 1.6 - 0.012 * sin(PI * t), 0.02 + (TALL - 0.05) * t]);
  }
  profile.push([0.334, TALL - 0.006], [0.3, TALL + 0.008], [0.16, TALL + 0.02], [0, TALL + 0.022]);
  s.lathe(profile, { sz: 1.02 });
  // A streak where the light has always been.
  if (near) s.ink(INK.hat2, 0.6).tube([[0.1, 0.22, 0.262], [0.108, 0.55, 0.271], [0.118, 0.8, 0.29], [0.122, 0.96, 0.303]].map(([x, y, z]) => [-x, y, z] as [number, number, number]), [0.022, 0.026, 0.026, 0.022], { flat: 0.3, ref: [1, 0, 0], cap: 2 });
  bend(s, from, (y) => (y < TALL * 0.42 ? [NODE.d, NODE.e, soft(0.04, TALL * 0.42, y)] : [NODE.e, NODE.f, soft(TALL * 0.42, TALL, y)]));
  // Band and brim keep their shape.
  s.on(NODE.d).ink(INK.prop, 0.6).lathe([[0.268, 0.024], [0.2835, 0.028], [0.281, 0.14], [0.266, 0.146]], { sz: 1.03 });
  s.ink(INK.hat, 0.5).lathe([[0.2, 0.012], [0.3, 0.02], [0.425, 0.022], [0.452, 0.012], [0.452, -0.008], [0.42, -0.018], [0.2, -0.014]], { sz: 1.02 });
  b.shape(s, near ? 30 : 9);
}

function build(near: boolean, instances: number, bare: boolean) {
  const b = new PuppetGeometryBuilder();
  body(b, near, {});
  const s = new Shape(1);
  if (near) HAIR.monk(s, true);
  else s.on(NODE.head).ink(INK.hair, 0.1).tube([[0.27, HY + 0.02, 0.03], [0.2, HY, -0.2], [0, HY - 0.01, -0.27], [-0.2, HY, -0.2], [-0.27, HY + 0.02, 0.03]], [0.05, 0.07, 0.075, 0.07, 0.05], { ref: [0, 1, 0], flat: 0.7, cap: 1 });
  // The moustache: load-bearing, and on its own node, because it takes part in what he says.
  for (const x of [-1, 1]) {
    const on = (yaw: number, pitch: number, lift: number): V3 => {
      const [a, b, c] = onHead(x * yaw, pitch, lift);
      return [a * HEAD[0], b * HEAD[1], c * HEAD[2]];
    };
    s.on(NODE.b).ink(INK.hair, 0.15);
    s.tube(near ? curve([on(0.02, -0.17, 0.02), on(0.24, -0.235, 0.05), on(0.5, -0.22, 0.045), on(0.68, -0.1, 0.05)], 4) : [on(0.03, -0.17, 0.02), on(0.3, -0.23, 0.05), on(0.64, -0.12, 0.05)],
      near ? [0.036, 0.043, 0.05, 0.055, 0.058, 0.058, 0.055, 0.05, 0.043, 0.036, 0.029, 0.021, 0.012] : [0.045, 0.058, 0.014], { cap: near ? 3 : 1, flat: 0.72, ref: [0, 1, 0] });
    // Brows of the same make.
    if (near) s.on(NODE.head).tube(curve([onHead(x * 0.17, 0.2, 0.006), onHead(x * 0.36, 0.29, 0.02), onHead(x * 0.58, 0.215, 0.012)], 3), [0.015, 0.024, 0.029, 0.031, 0.029, 0.023, 0.012], { cap: 2, flat: 0.7, ref: [0, 1, 0] });
  }
  s.on(NODE.head).ink(INK.palm, 0.4).blob({ at: onHead(0, -0.1, 0.03), r: [0.052, 0.045, 0.046], rings: near ? 9 : 5 });
  // Bow tie.
  s.on(NODE.chest).ink(INK.mouth, 0.35);
  for (const x of [-1, 1]) s.tube([[x * 0.012, 0.868, 0.176], [x * 0.055, 0.87, 0.18], [x * 0.085, 0.87, 0.172]], [0.018, 0.034, 0.042], { flat: 0.45, ref: [0, 1, 0], cap: 1 });
  s.blob({ at: [0, 0.868, 0.182], r: [0.021, 0.024, 0.02], rings: near ? 6 : 4 });
  // The chain of office, link by link, and the medal it is about.
  const links = near ? 17 : 7;
  s.ink(INK.prop, 0.85);
  for (let k = 0; k < links; k++) {
    const u = (k / (links - 1)) * 2 - 1;
    const f = u * 1.15;
    const y = 0.845 - 0.17 * (1 - Math.abs(u) ** 1.9);
    const r = 0.205 + 0.055 * (1 - u * u);
    const q = near ? 0.0215 : 0.034;
    s.blob({ at: [sin(f) * r, y, cos(f) * r * 0.99 + 0.02], r: [q, q, q * 0.75], rings: near ? 5 : 3 });
  }
  s.on(NODE.g).torus([0, -0.05, 0.004], 0.042, 0.013, { axis: [0, 0, 1], steps: near ? 16 : 7 });
  s.ink(INK.prop2, 0.9).blob({ at: [0, -0.05, 0.004], r: [0.04, 0.04, 0.012], rings: near ? 6 : 4 });
  if (bare) {
    // One curl.
    s.on(NODE.d).ink(INK.hair, 0.3).tube(near ? curve([[0, -0.02, 0], [0.02, 0.13, 0.02], [-0.045, 0.21, 0.05], [-0.075, 0.13, 0.075], [-0.01, 0.125, 0.09]], 4) : [[0, -0.02, 0], [0.01, 0.15, 0.03], [-0.05, 0.18, 0.06]], near ? [0.026, 0.026, 0.026, 0.026, 0.026, 0.026, 0.025, 0.025, 0.024, 0.023, 0.022, 0.02, 0.018, 0.016, 0.014, 0.012, 0.009] : [0.026, 0.026, 0.014], { cap: 2 });
  }
  b.shape(s, near ? 13 : 6);
  // Tails, for a man who would like to be longer.
  b.cloth(near ? 16 : 6, near ? 8 : 3, (u, v) => {
    const slit = 0.16 * soft(0.12, 0.5, v) * Math.exp(-(((u - 0.5) / 0.11) ** 2));
    const f = PI - 1.12 * (1 - 0.35 * v) + 2.24 * (1 - 0.35 * v) * u;
    const r = 0.238 + 0.05 * v;
    return { p: [sin(f) * r, 0.555 - 0.36 * v + slit, cos(f) * r * 1.0 - 0.02 * v], node: NODE.hips, node2: NODE.a, blend: soft(0.1, 1, v) };
  }, { ink: INK.top, lining: INK.mouth, thick: 0.013, flip: true, gloss: 0.2 });
  if (!bare) hat(near, b);
  return b.build(instances);
}

export const MAYOR: ModelSource = { key: 'mayor', build: (near, n) => build(near, n, false) };
export const MAYOR_BARE: ModelSource = { key: 'mayor-hatless', build: (near, n) => build(near, n, true) };

const at: Point = { x: 0, y: 0, z: 0 };

export function mayor(o: ActorOptions): Style {
  const bare = o.variant === 'hatless';
  const look = baseLook();
  look.ink = {
    skin: 0xecb488, palm: 0xe39a70, hair: 0xffffff, top: 0x2b3668, top2: 0xffffff, bottom: 0xf2e4cb, bottom2: 0xd9bd8a, shoe: 0x20242f, sole: 0xf2f2f2,
    hat: 0x29356a, hat2: 0x51629f, prop: 0xf2b92f, prop2: 0xffe6a0, line: 0x231c26, mouth: 0xd6344a, light: 0xffffff,
  };
  look.shine = { shoe: 0.6 };
  look.body = [1.12, 1.26, 1.14, 1.02];
  look.belly = 0.045;
  look.head = [...HEAD, 0.3];
  look.prints = [6, 1, 0, 1];
  look.socks = 0.3;
  look.eyes = [0.1, 0.36, -0.0, 0];
  look.nose = 0.02;
  look.ears = 1.2;
  look.cuffs = [0.1, 0.08];
  // The painted brows make way for the real ones.
  look.odd = [0, 0, 0, 0];
  Object.assign(look.build, { scale: 0.68 * (o.scale ?? 1), legs: -0.05, trunk: -0.01, armR: 0.042, legR: 0.055, sleeve: 1.4, sleeveCut: 0.86, trouser: 1.45, trouserCut: 0.86, handSize: 1.2, shoeSize: 1.24 });
  // The hat's top, the medal, the tails, the curl.
  const top = new Dangle(10.5, 0.2, 0.12, 0.62);
  const medal = new Dangle(13, 0.18, 0.1, 0.16);
  const tails = new Dangle(10, 0.35, 0.5, 0.2);
  const curl = new Dangle(17, 0.13, 0.2, 0.26);
  const pop = new Bob(17, 0.26);
  const whisker = new Bob(24, 0.3);
  return {
    model: bare ? MAYOR_BARE : MAYOR,
    look,
    mood: bare ? 'worried' : 'smug',
    moodK: bare ? 0.6 : 0.5,
    lids: bare ? 0 : 0.12,
    gait: { bounce: 0.9, sway: 1, stoop: -0.09 },
    seed: 0.22,
    crown: bare ? HY * 0.95 + 0.43 : HAT_Y + 0.5,
    over: bare ? 0 : TALL - 0.42,
    shade: 0.3,
    own: {
      idle(p, a, c) {
        GESTURES.idle(p, a, { ...c, seed: 0 });
        // A hand on the lapel: somebody may be painting this.
        if (!bare) {
          GESTURES.handsOnHips(p, a, c);
          p[a + P.lx] = 0.175;
          p[a + P.ly] = 0.7;
          p[a + P.lz] = 0.245;
          p[a + P.lPitch] = 0.65;
          p[a + P.lTwist] = 2.35;
          p[a + P.lRoll] = -0.5;
          p[a + P.lCurl] = p[a + P.lIndex] = 0.8;
          p[a + P.lBow] = 0.1;
          p[a + P.lDrop] = 0.4;
          p[a + P.chePitch] -= 0.05;
          p[a + P.headPitch] -= 0.02;
        } else {
          // Both hands where it was.
          const w = 0.012 * sin(c.clock * 5);
          for (const h of [P.lx, P.rx]) {
            p[a + h] = 0.17;
            p[a + h + 1] = 1.36 + w;
            p[a + h + 2] = 0.05;
            p[a + h + 4] = 0.5;
            p[a + h + 6] = 0.4;
            p[a + h + 5] = -0.9;
            p[a + h + 12] = 0.1;
            p[a + h + 13] = 0.1;
          }
        }
      },
      talk(p, a, c) {
        GESTURES.talk(p, a, c);
        // Press releases are read from memory, chest first.
        p[a + P.chePitch] -= 0.08;
        p[a + P.y] += 0.03 * max(0, sin(c.clock * 4.6));
      },
      lookUp(p, a, c) {
        GESTURES.lookUp(p, a, { ...c, seed: 0.9 });
        if (bare) mood(p, a, 'sad', 0.6);
      },
    },
    habit(p) {
      p[P.chePitch] -= 0.04;
    },
    dress(out, h: Human, pl: Player, dt, cut) {
      const r = h.row;
      const s = pl.stand;
      const pose = h.pose;
      const k = 1 / h.size;
      // Tails.
      nodePoint(NODE.hips, 0, 0.25, -0.24, at);
      tails.step(at.x, at.y, at.z, s, dt, cut);
      pivotNode(NODE.a, NODE.hips, 0, 0.52, -0.2, 0, -tails.f * k * 2.2 - tails.u * k * 1.5, -tails.l * k * 2.2);
      writeNode(out, r, NODE.a);
      // The moustache says it too, half a syllable behind.
      const say = whisker.step(pose[P.open], dt);
      attach(NODE.b, NODE.head, 0, 0.034 * min(1, say) + 0.006 * sin(pl.cue.clock * 17) * min(1, say * 2), 0.012 * say, 0, 0, 0.05 * sin(pl.cue.clock * 7.3) * min(1, say * 1.6) + 0.05 * pose[P.browL]);
      writeNode(out, r, NODE.b);
      // The medal swings on its chain.
      nodePoint(NODE.chest, 0, 0.64, 0.29, at);
      medal.step(at.x, at.y, at.z, s, dt, cut);
      attach(NODE.g, NODE.chest, 0, 0.688, 0.288, 0, -medal.f * k * 7 - pose[P.hipPitch] * 0.8, medal.l * k * 7);
      writeNode(out, r, NODE.g);
      if (bare) {
        nodePoint(NODE.head, 0, HY + 0.5, 0, at);
        curl.step(at.x, at.y, at.z, s, dt, cut);
        attach(NODE.d, NODE.head, 0, (HY + 0.29) * 0.95, -0.02, 0, curl.f * k * 5, -curl.l * k * 5, 1 + max(-0.3, min(0.6, curl.u * k * 3)));
        writeNode(out, r, NODE.d);
        return;
      }
      // The hat: its foot sits on the head, its top is somewhere else for the moment.
      const jump = pop.step(0.12 * max(0, pose[P.pop] - 0.25), dt);
      attach(NODE.d, NODE.head, 0, HAT_Y + jump, -0.02, 0, -0.07 + jump * 0.8, 0.015);
      nodePoint(NODE.d, 0, TALL, 0, at);
      top.step(at.x, at.y, at.z, s, dt, cut);
      const f = (top.f * k) / TALL, l = (top.l * k) / TALL;
      const wind = 0.018 * sin(pl.cue.clock * 1.3);
      setNode(NODE.e, 0, 0, 0, 0, f * 0.75 + wind, -l * 0.75);
      stretchNode(NODE.e, 1, 1 + max(-0.16, min(0.2, top.u * k * 0.5)), 1);
      hangNode(NODE.e, NODE.d);
      pivotNode(NODE.f, NODE.e, 0, TALL * 0.4, 0, 0, f * 1.15 + wind, -l * 1.15);
      for (const n of [NODE.d, NODE.e, NODE.f]) writeNode(out, r, n);
    },
  };
}
