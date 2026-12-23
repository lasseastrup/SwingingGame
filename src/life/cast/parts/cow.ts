/**
 * The cow: a great deal of her, on four short legs. Whatever happens she has something in her mouth
 * and goes on with it, in the air as well. Which patches, which horns and how many lashes: by seed
 * (Susan is the brave one; do not look at Denise directly).
 */
import type { ActorOptions } from '../../../contracts/story';
import { Rng } from '../../../core/rng';
import { paddle, paw, twitch, type Act, type Beast, type Creature, type Skeleton } from '../beast';
import type { ModelSource } from '../troupe';
import { drift, ease, mood } from '../puppet/acting';
import { Bob, Dangle } from '../puppet/dangle';
import { MODE, PuppetGeometryBuilder } from '../puppet/geometry';
import { baseLook } from '../puppet/look';
import { INK, LIMB, NODE, PRINT } from '../puppet/layout';
import { P, bodyPoint, nodePoint, setNode, writeHose, writeNode, type Point } from '../puppet/rig';
import { Shape, curve, type V3 } from '../puppet/shape';
import { attach, onSkull, soft } from './kit';

const { sin, cos, max, min, abs, PI } = Math;

const HEAD = [0.98, 1.06, 0.98, -0.25] as const;
const BONES: Skeleton = {
  long: 0.46,
  high: 0.97,
  fore: [0.27, 0.2, 0.29, 0.02],
  hind: [0.29, 0.18, 0.31, -0.02],
  leg: [0.135, 0.105, 0.09],
  knee: [0.02, 0.05, 0.07],
  neck: [0.06, -0.02, 0.36, 0.25, -0.05, -0.1],
  head: [0.3, 0.55],
  skull: 1.1,
  paw: 1,
};

const L = BONES.long;
/** The seam between what does not move and the jaw (head space, real head). */
const MUZZLE: V3 = [0, 0.145, 0.262];
const NECK_AT = 0.49;

function build(near: boolean, instances: number) {
  const b = new PuppetGeometryBuilder();
  const s = new Shape(1).ink(INK.top, 0.18);
  const from = s.mark;
  const barrel: [number, number][] = near
    ? [[0, -0.985], [0.13, -0.975], [0.26, -0.935], [0.375, -0.86], [0.455, -0.75], [0.505, -0.6], [0.53, -0.43], [0.54, -0.24], [0.54, -0.05], [0.53, 0.14], [0.51, 0.32], [0.48, 0.48], [0.43, 0.62], [0.35, 0.73], [0.24, 0.8], [0.12, 0.835], [0, 0.845]]
    : [[0, -0.985], [0.26, -0.935], [0.455, -0.75], [0.53, -0.4], [0.535, 0.05], [0.48, 0.48], [0.24, 0.8], [0, 0.845]];
  s.lathe(barrel, { rot: [PI / 2, 0, 0], sz: 0.94, sx: 0.96, e: 2.25 });
  for (let i = from; i < s.rings.length; i++) {
    const r = s.rings[i];
    // A cow's back is nearly straight; what sags is underneath.
    r.cy = -0.035 * Math.exp(-(((r.cz + 0.1) / 0.42) ** 2));
    r.style = { ...r.style, node: NODE.hips, node2: NODE.chest, blend: soft(-0.34, 0.34, r.cz) };
  }
  b.shape(s, near ? 34 : 11, MODE.top);

  const u = new Shape(1).on(NODE.hips).ink(INK.palm, 0.3).blob({ at: [0, -0.45, -0.37], r: [0.2, 0.15, 0.21], rings: near ? 11 : 5 });
  if (near) for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) u.capsule([x * 0.085, -0.565, -0.37 + z * 0.085], [x * 0.09, -0.62, -0.37 + z * 0.09], 0.027, 0.023);
  b.shape(u, near ? 16 : 6);

  const n = near ? 13 : 6;
  for (const limb of [LIMB.armL, LIMB.armR, LIMB.legL, LIMB.legR]) {
    const hind = limb === LIMB.legL || limb === LIMB.legR;
    const top = hind ? 1.62 : 1.42;
    b.free(limb, n, near ? [[0, 0], [0.01, top * 0.5], [0.05, top * 0.82], [0.12, top * 0.97], [0.22, top], [0.36, 1 + (top - 1) * 0.72], [0.5, 1 + (top - 1) * 0.3], [0.64, 1.02], [0.78, 0.98], [0.9, 1.0], [1, 1.06]] : [[0, 0], [0.05, top * 0.85], [0.3, top * 0.92], [0.62, 1.02], [1, 1.04]], INK.top, MODE.top, 0.18);
  }
  const f = new Shape(1);
  for (const node of [NODE.handL, NODE.handR, NODE.footL, NODE.footR]) {
    f.on(node).ink(INK.shoe, 0.45);
    // Two toes, as is right.
    if (near) for (const x of [-1, 1]) f.lathe([[0.066, 0], [0.074, 0.02], [0.07, 0.07], [0.06, 0.118], [0.05, 0.126]], { at: [x * 0.052, 0, 0.022], rot: [0, x * 0.09, 0], sx: 0.98, sz: 1.72, e: 2.7 });
    else f.lathe([[0.12, 0], [0.105, 0.12]], { at: [0, 0, 0.02], sz: 1.1 });
    f.ink(INK.top, 0.15).lathe([[0.095, 0.098], [0.118, 0.108], [0.12, 0.13], [0.1, 0.15]], { at: [0, 0, 0.004] });
  }
  b.shape(f, near ? 14 : 6);

  // The neck, with the collar for the bell; the tail, with something at the end of it for the flies.
  b.free(LIMB.b, near ? 22 : 9, near ? [[0, 1.0], [0.14, 1.03], [0.28, 1.0], [0.42, 0.96], [0.56, 0.95], [0.7, 0.97], [0.85, 0.96], [1, 0.9]] : [[0, 1], [0.5, 0.96], [1, 0.9]], INK.top, MODE.top, 0.18);
  b.free(LIMB.b, near ? 22 : 9, near ? [[0.44, 0.94], [0.455, 1.02], [0.475, 1.04], [0.515, 1.04], [0.535, 1.02], [0.55, 0.94]] : [[0.44, 0.96], [0.49, 1.05], [0.55, 0.96]], INK.prop, 0, 0.45);
  b.free(LIMB.a, near ? 9 : 5, near ? [[0, 0], [0.01, 1], [0.15, 1], [0.35, 0.9], [0.55, 0.82], [0.74, 0.78]] : [[0, 1], [0.74, 0.8]], INK.light, 0, 0.18);
  b.free(LIMB.a, near ? 11 : 5, near ? [[0.72, 0.6], [0.74, 1.05], [0.79, 1.9], [0.85, 2.45], [0.91, 2.3], [0.96, 1.5], [0.99, 0.6], [1, 0]] : [[0.72, 0.8], [0.86, 2.3], [1, 0]], INK.hair, 0, 0.1);

  b.head(near ? 32 : 12, near ? 23 : 8, false);
  const HY = HEAD_Y;
  const h = new Shape(1).on(NODE.d).ink(INK.palm, 0.42);
  // The nose end of her: all one piece, and always a little damp.
  h.blob({ at: [MUZZLE[0], MUZZLE[1] + 0.035, MUZZLE[2]], r: [0.243, 0.128, 0.142], rings: near ? 15 : 7, e: 2.45, ev: 2.3 });
  if (near) {
    h.ink(INK.mouth, 0.1);
    for (const x of [-1, 1]) h.blob({ at: [x * 0.098, MUZZLE[1] + 0.082, MUZZLE[2] + 0.118], r: [0.03, 0.041, 0.022], rot: [-0.42, x * 0.38, x * -0.35], rings: 7 });
  }
  b.shape(h, near ? 26 : 9);
  // The jaw, which is what moves.
  const j = new Shape(1).on(NODE.e).ink(INK.palm, 0.36).blob({ at: [0, 0.022, 0.228], r: [0.212, 0.082, 0.128], rings: near ? 11 : 5, e: 2.4, ev: 2.2 });
  if (near) {
    // Between the two, dark: it is all that shows of the mouth when it is shut.
    j.ink(INK.prop2, 0.1).blob({ at: [0, 0.072, 0.224], r: [0.204, 0.03, 0.128], rings: 7, e: 2.4 });
    j.ink(INK.hat2, 0.3).blob({ at: [0, 0.08, 0.225], r: [0.105, 0.03, 0.1], rings: 7 });
  }
  b.shape(j, near ? 22 : 8);
  if (near) {
    // What she is having: a daisy, stalk first.
    const g = new Shape(1).on(NODE.f).ink(INK.bottom, 0.15).tube(curve([[-0.02, 0, 0], [0.08, 0.012, 0.03], [0.17, -0.02, 0.05]], 3), 0.0085, { cap: 1 });
    g.ink(INK.light, 0.1);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2;
      g.blob({ at: [0.178, -0.023 + 0.034 * sin(a), 0.052 + 0.034 * cos(a)], r: [0.008, 0.022, 0.017], rot: [a - PI / 2 === 0 ? 0 : -a + PI / 2, 0, 0], rings: 4 });
    }
    g.ink(INK.hat, 0.2).blob({ at: [0.183, -0.023, 0.052], r: [0.013, 0.02, 0.02], rings: 5 });
    b.shape(g, 7);
  }

  const e = new Shape(1);
  for (const [node, x] of [[NODE.a, 1], [NODE.b, -1]] as const) {
    // Ears like oven gloves, to either side.
    e.on(node).ink(INK.top, 0.15).lathe(near ? [[0.028, -0.02], [0.05, 0.03], [0.08, 0.09], [0.089, 0.15], [0.074, 0.215], [0.044, 0.262], [0.016, 0.282], [0, 0.286]] : [[0.03, -0.02], [0.088, 0.13], [0, 0.286]], { rot: [0, 0, -x * PI / 2], sx: 1, sz: 0.4 });
    if (near) e.ink(INK.palm, 0.15).lathe([[0.024, 0.03], [0.052, 0.08], [0.061, 0.14], [0.05, 0.2], [0.02, 0.244], [0, 0.25]], { at: [0, -0.004, 0.021], rot: [0, 0, -x * PI / 2], sx: 1, sz: 0.3 });
  }
  b.shape(e, near ? 13 : 6, MODE.plain);

  const c = new Shape(1).on(NODE.g).ink(INK.hat2, 0.35);
  for (const x of [-1, 1]) {
    const path: V3[] = [[x * 0.125, HY + 0.265, -0.045], [x * 0.215, HY + 0.33, -0.055], [x * 0.262, HY + 0.42, -0.035], [x * 0.235, HY + 0.505, 0.0]];
    c.tube(near ? curve(path, 3) : path, near ? [0.052, 0.051, 0.05, 0.048, 0.045, 0.042, 0.038, 0.032, 0.025, 0.014] : [0.055, 0.05, 0.04, 0.016], { cap: near ? 2 : 1 });
  }
  // A fringe, between.
  c.ink(INK.hair, 0.1);
  const locks: [number, number, number, number][] = [[0, 0.1, 0.055, 0.0], [0.075, 0.075, 0.05, 0.25], [-0.08, 0.08, 0.05, -0.3], [0.03, 0.13, 0.04, 0.15], [-0.045, 0.12, 0.042, -0.12]];
  for (const [x, drop, r, a] of near ? locks : locks.slice(0, 3)) c.tube(curve([[x * 0.7, HY + 0.325, -0.05], [x + a * 0.05, HY + 0.345, 0.1], [x + a * 0.12, HY + 0.33 - drop, 0.205 + 0.35 * drop]], near ? 3 : 1), near ? [r, r * 1.05, r * 1.05, r, r * 0.85, r * 0.6, r * 0.18] : [r * 1.1, r, r * 0.3], { cap: near ? 2 : 1 });
  b.shape(c, near ? 11 : 6);

  const k = new Shape(1).on(NODE.c).ink(INK.hat, 0.75);
  k.lathe(near ? [[0.082, -0.15], [0.091, -0.148], [0.088, -0.128], [0.071, -0.075], [0.06, -0.034], [0.036, -0.012], [0, -0.006]] : [[0.09, -0.15], [0.06, -0.03], [0, -0.006]], { sz: 0.86, e: 2.5 });
  if (near) {
    k.torus([0, 0.004, 0], 0.024, 0.0095, { axis: [0, 0, 1], steps: 10 });
    k.ink(INK.prop2, 0.5).blob({ at: [0, -0.152, 0], r: [0.027, 0.027, 0.027], rings: 6 });
  }
  b.shape(k, near ? 14 : 6);
  return b.build(instances);
}

/** The middle of the head in its own space. */
const HEAD_Y = 0.285 * HEAD[1];

export const COW: ModelSource = { key: 'cow', build };

// ---------------------------------------------------------------------------------------------
// What she does

/** Chewing: round and round, a pause to think, the other way round. 0–1 and a side. */
const chew = (t: number, seed: number) => {
  const n = Math.floor(t / 5.2 + seed);
  const u = (t / 5.2 + seed - n) * 5.2;
  return u > 4.3 ? 0 : (n & 1 ? -1 : 1);
};

const idle: Act = (p, c, me) => {
  const t = c.clock * 0.55;
  const s = drift(t, c.seed);
  p[P.hipX] += 0.03 * s;
  p[P.hipRoll] += 0.025 * s;
  p[P.cheYaw] += 0.05 * drift(t * 0.7, c.seed + 0.4);
  p[P.squash] += 0.006 * sin(c.clock * 1.4);
  p[P.headYaw] += 0.3 * drift(t * 0.5, c.seed + 0.7);
  p[P.headRoll] += 0.06 * s;
  me.nod.y += 0.02 * sin(c.clock * 0.9);
  // Every so often there is something down there.
  const u = (c.clock / 17 + c.seed) % 1;
  const down = ease((u - 0.52) / 0.07) * (1 - ease((u - 0.9) / 0.08));
  graze(p, me, down, c.clock);
};

function graze(p: Float32Array, me: Beast, k: number, t: number): void {
  if (k <= 0) return;
  const crop = sin(t * 3.1);
  me.nod.y += (-0.47 - me.nod.y) * k;
  me.nod.z += (0.6 - me.nod.z) * k;
  p[P.chePitch] += 0.12 * k;
  p[P.headPitch] += (0.62 + 0.06 * crop - p[P.headPitch]) * k;
  p[P.headYaw] *= 1 - 0.7 * k;
  p[P.lidU] = max(p[P.lidU], 0.6 * k);
  p[P.open] = max(p[P.open], (0.12 + 0.12 * crop) * k);
}

/** Like a dog: it is not something cows do, and she is aware of that. */
const seated: Act = (p, c, me) => {
  p[P.hipY] = 0.44 - BONES.high;
  p[P.hipZ] = 0.0;
  p[P.hipPitch] = -0.62;
  p[P.chePitch] = -0.1;
  for (const f of ['foreL', 'foreR'] as const) paw(p, f, 0.23, 0, L - 0.05);
  for (const f of ['hindL', 'hindR'] as const) paw(p, f, 0.46, 0.0, 0.14, 0, 0.3);
  me.nod.y = 0.44;
  me.nod.z = 0.36;
  p[P.squash] += 0.007 * sin(c.clock * 1.4);
  p[P.headRoll] += 0.06 * drift(c.clock * 0.5, c.seed);
};

const acts: Creature['acts'] = {
  idle,
  sit: seated,
  think(p, c, me, pl) {
    idle(p, c, me, pl);
    mood(p, 0, 'think', 0.6);
    p[P.headRoll] = 0.16;
  },
  talk(p, c, me) {
    // All of it goes into the one word.
    const m = twitch(c.clock, c.seed, 3.1, 1.5);
    p[P.open] = 0.95 * m;
    me.nod.y += 0.06 * m;
    me.nod.z += 0.1 * m;
    p[P.headPitch] = -0.32 * m;
    p[P.lidU] = max(p[P.lidU], 0.75 * m);
    p[P.squash] += 0.02 * m;
    me.say.ears = -0.5 * m;
  },
  lookUp(p, c, me, pl) {
    idle(p, c, me, pl);
    p[P.headPitch] = -0.62;
    me.nod.y = BONES.head[0] + 0.08;
    me.nod.z = BONES.head[1] - 0.06;
    p[P.lidU] *= 0.4;
  },
  bow(p, c, me) {
    const k = ease(c.t / 0.6) * (1 - ease((c.t - 1.9) / 0.6));
    p[P.chePitch] = 0.34 * k;
    p[P.hipPitch] = 0.06 * k;
    paw(p, 'foreR', 0.29, 0, 0.48 + 0.34 * k, -0.2 * k);
    me.nod.y -= 0.32 * k;
    p[P.headPitch] = 0.62 * k;
    p[P.lidU] = max(p[P.lidU], 0.9 * k);
  },
  highFive(p, c, me) {
    // Three legs are plenty.
    const k = ease(c.t / 0.4);
    paw(p, 'foreR', 0.36, 1.12 * k, 0.5 + 0.46 * k, -1.48 * k);
    p[P.hipX] = 0.05 * k;
    p[P.hipRoll] = -0.05 * k;
    p[P.cheRoll] = -0.05 * k;
    p[P.chePitch] = -0.1 * k;
    p[P.headRoll] = 0.12 * k;
    mood(p, 0, 'eager', 0.8);
    me.say.ears = 0.5;
  },
  wave(p, c, me, pl) {
    acts.highFive!(p, c, me, pl);
    p[P.rRoll] = 0.5 * sin(c.clock * 6);
    p[P.rx] += 0.06 * sin(c.clock * 6);
  },
  point(p, c, me, pl) {
    idle(p, c, me, pl);
    const k = ease(c.t / 0.35);
    paw(p, 'foreR', 0.27, 0.72 * k, 0.5 + 0.5 * k, -0.35 * k);
    me.say.ears = 0.4;
  },
  cheer(p, c, me) {
    // Up on two of them, for joy.
    const t = c.t % 2.9;
    const k = ease(t / 0.45) * (1 - ease((t - 1.45) / 0.45));
    p[P.hipPitch] = -0.72 * k;
    p[P.hipY] = 0.02 * k;
    p[P.hipZ] = 0.14 * k;
    p[P.chePitch] = -0.12 * k;
    const w = c.clock * 10;
    paw(p, 'foreL', 0.32, 0.86 * k + 0.12 * k * sin(w), 0.48 + 0.16 * k, 0.5 * k);
    paw(p, 'foreR', 0.32, 0.86 * k - 0.12 * k * sin(w), 0.48 + 0.16 * k, 0.5 * k);
    mood(p, 0, 'joy');
    p[P.headPitch] = 0.3 * k;
    me.say.tail = k;
    me.say.ears = 0.6;
  },
  jump(p, c, me) {
    const u = (c.t % 1.25) / 1.25;
    const fly = u > 0.3 && u < 0.8 ? sin(((u - 0.3) / 0.5) * PI) : 0;
    const low = u <= 0.3 ? sin((u / 0.3) * PI) : u >= 0.8 ? sin(((u - 0.8) / 0.2) * PI) : 0;
    p[P.y] = 0.42 * fly;
    p[P.hipY] = -0.12 * low;
    p[P.squash] = 1 - 0.1 * low + 0.05 * fly;
    for (const f of ['foreL', 'foreR'] as const) paw(p, f, 0.29, 0.1 * fly, 0.48 + 0.2 * fly, 0.7 * fly);
    for (const f of ['hindL', 'hindR'] as const) paw(p, f, 0.31, 0.1 * fly, -0.48 - 0.2 * fly, 0.9 * fly);
    mood(p, 0, 'joy');
    me.say.tail = 0.7 * fly;
    me.say.ears = 0.8 * fly - 0.4 * low;
  },
  dance(p, c, me) {
    const b = c.clock * 5.6;
    for (let i = 0; i < 4; i++) paw(p, (['foreL', 'hindR', 'foreR', 'hindL'] as const)[i], 0.3 + 0.03 * sin(b * 0.5), 0.14 * max(0, sin(b + (i % 2) * PI)), i % 2 ? -0.48 : 0.48);
    p[P.hipX] = 0.06 * sin(b);
    p[P.hipRoll] = 0.06 * sin(b);
    p[P.hipYaw] = 0.09 * sin(b);
    p[P.cheYaw] = -0.14 * sin(b);
    p[P.headRoll] = 0.2 * sin(b * 0.5);
    me.nod.y += 0.05 * cos(b * 2);
    mood(p, 0, 'happy');
    me.say.tail = 0.6;
  },
  panic(p, c, me) {
    const b = c.clock * 15;
    for (let i = 0; i < 4; i++) paw(p, (['foreL', 'hindR', 'foreR', 'hindL'] as const)[i], 0.3, 0.12 * max(0, sin(b + (i % 2) * PI)), i % 2 ? -0.48 : 0.48, 0.3);
    p[P.y] = 0.03 * abs(sin(b));
    p[P.hipYaw] = 0.12 * sin(c.clock * 5);
    p[P.cheYaw] = -0.22 * sin(c.clock * 5 + 0.6);
    p[P.headYaw] = 0.7 * sin(c.clock * 3.4);
    mood(p, 0, 'scared');
    p[P.open] = 0.7 + 0.2 * sin(b);
    me.say.tail = 1;
    me.say.ears = -0.9;
  },
  faint(p, c, me) {
    const k = ease(c.t / 0.55);
    p[P.roll] = -1.4 * k;
    p[P.y] = 0.4 * k;
    for (const f of ['foreL', 'foreR'] as const) paw(p, f, 0.29, 0.02, 0.5 + 0.1 * k, 0.2);
    for (const f of ['hindL', 'hindR'] as const) paw(p, f, 0.31, 0.02, -0.5 - 0.1 * k, 0.4);
    mood(p, 0, 'asleep', k);
    p[P.squash] = 1 + 0.01 * sin(c.clock * 1.3);
    me.nod.y -= 0.12 * k;
  },
  hug(p, c, me) {
    // She leans.
    const k = ease(c.t / 0.8);
    me.nod.z += 0.16 * k;
    me.nod.y -= 0.05 * k;
    p[P.headRoll] = 0.32 * k + 0.05 * sin(c.clock * 1.6);
    p[P.chePitch] = 0.05 * k;
    p[P.hipZ] = 0.06 * k;
    mood(p, 0, 'love');
    p[P.lidU] = 0.85 * k;
    me.say.tail = 0.4;
  },
  shrug(p, c, me, pl) {
    idle(p, c, me, pl);
    const k = ease(c.t / 0.3) * (1 - ease((c.t - 1.4) / 0.4));
    p[P.headRoll] = 0.3 * k;
    me.say.ears = -0.9 * k;
    me.nod.y -= 0.06 * k;
  },
  facepalm(p, c, me) {
    const k = ease(c.t / 0.5);
    me.nod.y -= 0.42 * k;
    p[P.headPitch] = 0.75 * k;
    p[P.lidU] = max(p[P.lidU], k);
    me.say.ears = -0.7 * k;
  },
  float(p, c, me) {
    paddle(p, c, me, 1);
    p[P.lidU] = max(p[P.lidU], 0.3);
    me.say.tail = 0.55 + 0.3 * sin(c.clock * 0.9);
    me.say.ears = 0.25;
  },
  hang(p, c, me) {
    // From the front hooves, like washing.
    const s = sin(c.clock * 1.9 + c.seed * 9);
    p[P.hipY] = 0.6 - BONES.high;
    p[P.hipZ] = 0.4;
    p[P.hipPitch] = -1.36;
    p[P.chePitch] = -0.12;
    p[P.hipYaw] = 0.06 * s;
    for (const f of ['foreL', 'foreR'] as const) paw(p, f, 0.27, 2.3, 0.2, 0.2);
    paw(p, 'hindL', 0.31, 0.02 + 0.1 * max(0, s), 0.14 + 0.12 * s, 0.6);
    paw(p, 'hindR', 0.31, 0.02 + 0.1 * max(0, -s), 0.14 - 0.12 * s, 0.6);
    me.nod.y = 0.44;
    me.nod.z = 0.36;
    mood(p, 0, 'startled', 0.4);
    p[P.open] = 0;
    me.say.tail = 0.1;
  },
};
acts.phone = acts.write = acts.knit = acts.handsOnHips = acts.holdSign = idle;
acts.clap = acts.dance;

const COATS: [number, number][] = [[0xfdf6ea, 0x2d3560], [0xfdf6ea, 0x7a4a36], [0xfdf3e2, 0x2d3560], [0xfbf1e0, 0x4a4458], [0xf6e2c4, 0x8a5136]];
const COLLARS = [0x2fa99a, 0xc9455a, 0x4b78c8, 0x8a63b8];
const at: Point = { x: 0, y: 0, z: 0 };
const tail = new Float64Array(12);
const EAR = onSkull(HEAD, 1.32, 0.5, -0.02);

export function cow(o: ActorOptions): Creature {
  const rng = new Rng(((o.seed ?? 0) + 11) * 7919);
  const [white, dark] = COATS[(o.seed ?? 0) % COATS.length];
  const look = baseLook();
  look.ink = {
    skin: white, top: white, top2: dark, light: white, hair: dark, hat: 0xe9b43c, hat2: 0xf3e2c0, palm: 0xf7a8b4, mouth: 0xc4607a, shoe: 0x4a3d40, prop: COLLARS[rng.int(0, COLLARS.length - 1)], prop2: 0x4c2433, line: 0x1d1626, bottom: 0x6da04c,
  };
  look.shine = { hat: 0.5, palm: 0.2 };
  look.head = [...HEAD];
  look.prints = [PRINT.patches, (o.seed ?? 0) * 0.61803 % 1 + 0.05, 0, 1];
  look.eyes = [0.142 + 0.01 * rng.next(), 0.6, 0.235, 0];
  look.paint = [0, 0, 0, 1];
  look.odd = [0, 0, 0, 0];
  look.build.scale = (o.scale ?? 1) * (0.98 + 0.05 * rng.next());
  const sleepy = 0.04 + 0.26 * rng.next() ** 1.5;
  const bell = new Dangle(8.5, 0.12, 0.1, 0.3);
  const lag = new Dangle(6, 0.3, 0.1, 0.6);
  const ears = new Bob(13, 0.35);
  const flop = new Dangle(10, 0.2, 0.2, 0.2);
  const up = new Bob(6, 0.5);
  const jaw = new Bob(17, 0.6);
  const grind = new Bob(9, 0.9);
  return {
    model: COW,
    look,
    bones: BONES,
    mood: 'neutral',
    moodK: 0.7,
    lids: sleepy,
    crown: 0.345,
    palm: [0, 0.0, 0.02],
    shade: 0.92,
    reach: 1.2,
    stride: (v) => 1.15 + 0.38 * v,
    gaits: [2.2, 5.2],
    push: 4,
    acts,
    free: { float: 0.75, faint: 0, facepalm: 0, bow: 0, lookUp: 0.3 },
    tweak(p) {
      // No brows; the lids do it, and they are kind.
      if (p[P.pop] < 0.5) p[P.browA] = max(p[P.browA], 0.75);
    },
    dress(out, me: Beast, pl, dt, cut) {
      const { row, pose, say } = me;
      const k = 1 / me.size;
      const t = pl.cue.clock;
      const seed = pl.cue.seed;
      const s = pl.stand;
      if (cut) {
        ears.set(say.ears);
        up.set(say.tail);
      }
      // The mouth: open for what she says, and otherwise at work.
      const open = max(0, pose[P.open]);
      const busy = open < 0.08 && pose[P.lidU] < 0.95 ? chew(t, seed * 3) : 0;
      const g = grind.step(busy, dt);
      const w = t * 5.4;
      const drop = jaw.step(0.075 * min(1.2, open) + 0.017 * abs(g) * (0.5 + 0.5 * cos(w)), dt);
      attach(NODE.d, NODE.head, 0.006 * g * sin(w), 0.2 * drop, 0, 0, -0.25 * drop, 0.02 * g * sin(w));
      attach(NODE.e, NODE.head, 0.036 * g * sin(w), -drop, -0.25 * drop, 0.05 * g * sin(w), 1.1 * drop, 0.06 * g * sin(w));
      writeNode(out, row, NODE.d);
      writeNode(out, row, NODE.e);
      // The daisy goes round with it. In the end it goes down, and there is another one.
      const has = pl.gesture === 'talk' || pl.gesture === 'panic' ? 0.001 : max(0.001, 1 - ease(((t + seed * 23) % 23 - 20.5) / 1.5));
      attach(NODE.f, NODE.e, 0.135 - 0.1 * (1 - has), 0.083, 0.31, -0.2 + 0.25 * g * sin(w + 0.8), 0.1, 0.12 * g * sin(w + 0.4) - 0.1, has);
      writeNode(out, row, NODE.f);
      // Horns stay where they are.
      attach(NODE.g, NODE.head, 0, 0, 0);
      writeNode(out, row, NODE.g);

      const prick = ears.step(say.ears, dt);
      nodePoint(NODE.head, 0, HEAD_Y + 0.2, 0, at);
      flop.step(at.x, at.y, at.z, s, dt, cut);
      for (const x of [1, -1]) {
        const flick = twitch(t, seed + (x > 0 ? 0.1 : 0.6), 3.4, 0.3);
        attach(x > 0 ? NODE.a : NODE.b, NODE.head, x * EAR[0], EAR[1], EAR[2] - 0.05, x * (0.1 + 0.5 * flick - 0.35 * prick), 0.15, x * (0.34 - 0.3 * prick - 0.5 * flick) + flop.u * k * x * -1.5);
        writeNode(out, row, x > 0 ? NODE.a : NODE.b);
      }

      // The bell hangs from the collar and says where she is.
      me.collar(NECK_AT, at);
      // (Sitting up, her chest is in front of it.)
      const kx = at.x, ky = at.y, kz = at.z + 0.2 * min(1, max(0, -pose[P.hipPitch] / 0.6));
      setNode(NODE.c, kx, ky, kz);
      nodePoint(NODE.c, 0, -0.12, 0, at);
      bell.step(at.x, at.y, at.z, s, dt, cut);
      setNode(NODE.c, kx, ky - 0.012, kz, pose[P.hipYaw] + pose[P.cheYaw], -pose[P.pitch] - bell.f * k * 4, -pose[P.roll] + bell.l * k * 4);
      writeNode(out, row, NODE.c);

      // The tail: hanging, swishing, or straight out behind her.
      const high = up.step(say.tail, dt);
      bodyPoint(NODE.hips, 0, 0.27, -L - 0.43, at);
      const x0 = at.x, y0 = at.y, z0 = at.z;
      nodePoint(NODE.hips, 0, -0.4, -L - 0.65, at);
      lag.step(at.x, at.y, at.z, s, dt, cut);
      const swat = twitch(t, seed + 0.2, 4.6, 0.8);
      const swish = 0.35 * sin(t * 1.5 + seed * 9) + 1.5 * swat * sin(t * 9);
      const lx = lag.l * k, lu = lag.u * k, lf = lag.f * k;
      tail[0] = x0;
      tail[1] = y0;
      tail[2] = z0;
      tail[3] = x0 + 0.03 * swish;
      tail[4] = y0 + 0.03 + 0.2 * high;
      tail[5] = z0 - 0.2 - 0.1 * high;
      tail[6] = x0 + 0.13 * swish + lx * 0.5;
      tail[7] = y0 - 0.3 + 0.62 * high + lu * 0.4 + 0.12 * swat;
      tail[8] = z0 - 0.2 - 0.16 * high + min(0, lf * 0.5);
      tail[9] = x0 + 0.28 * swish + lx;
      tail[10] = y0 - 0.66 + 1.18 * high + lu * 0.8 + 0.25 * swat;
      tail[11] = z0 - 0.2 - 0.12 * high + min(0.02, lf);
      writeHose(out, row, LIMB.a, tail, 0.034, 0.034);
    },
  };
}
