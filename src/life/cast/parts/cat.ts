/**
 * Mister Business. A tuxedo cat with a small tie, who was in a meeting. He sits on what matters to
 * you, looks at you until you have understood, and is not impressed by any of it, being in the air
 * included. (What would impress him is not known.)
 */
import type { ActorOptions } from '../../../contracts/story';
import { paw, twitch, type Act, type Beast, type Creature, type Skeleton } from '../beast';
import type { ModelSource } from '../troupe';
import { drift, ease, mood } from '../puppet/acting';
import { Bob, Dangle } from '../puppet/dangle';
import { PuppetGeometryBuilder } from '../puppet/geometry';
import { baseLook } from '../puppet/look';
import { INK, LIMB, NODE } from '../puppet/layout';
import { P, bodyPoint, nodePoint, setNode, writeHose, writeNode, type Point } from '../puppet/rig';
import { Shape, curve } from '../puppet/shape';
import { attach, onHead, onSkull, soft } from './kit';

const { sin, cos, max, min, abs, PI } = Math;

const HEAD = [1.14, 0.9, 0.98, 0.3] as const;
const BONES: Skeleton = {
  long: 0.13,
  high: 0.262,
  fore: [0.05, 0.05, 0.047, 0.012],
  hind: [0.058, 0.045, 0.056, -0.012],
  leg: [0.036, 0.027, 0.03],
  knee: [0.01, 0.04, 0.045],
  neck: [0.018, 0.045, 0.072, 0.082, -0.075, -0.02],
  head: [0.128, 0.115],
  skull: 0.56,
  paw: 1,
};

/** White from here down the legs, and from here on in the tail. */
const SOCK = 0.66;
const TIP = 0.8;

function build(near: boolean, instances: number) {
  const b = new PuppetGeometryBuilder();
  const L = BONES.long;
  // One long cushion from the tail to the collar.
  const s = new Shape(1).ink(INK.skin, 0.32);
  const bent = s.mark;
  const side = near
    ? [[0, -0.238], [0.04, -0.232], [0.072, -0.21], [0.095, -0.17], [0.106, -0.12], [0.108, -0.07], [0.104, -0.02], [0.098, 0.03], [0.094, 0.08], [0.09, 0.125], [0.078, 0.165], [0.052, 0.195], [0, 0.208]]
    : [[0, -0.238], [0.072, -0.21], [0.106, -0.12], [0.1, 0], [0.09, 0.125], [0, 0.208]];
  s.lathe(side as [number, number][], { rot: [PI / 2, 0, 0], sz: 1.04 });
  for (let i = bent; i < s.rings.length; i++) s.rings[i].style = { ...s.rings[i].style, node: NODE.hips, node2: NODE.chest, blend: soft(-0.115, 0.115, s.rings[i].cz) };
  b.shape(s, near ? 22 : 9);
  const t = new Shape(1).ink(INK.skin, 0.32);
  for (const x of [-1, 1]) {
    t.on(NODE.hips).blob({ at: [x * 0.063, -0.03, -L + 0.012], r: [0.053, 0.086, 0.088], rot: [0.35, 0, 0], rings: near ? 13 : 5 });
  }
  // A shirt front.
  t.on(NODE.chest).ink(INK.top2, 0.12).blob({ at: [0, -0.026, 0.118], r: [0.066, 0.082, 0.095], rings: near ? 13 : 6 });
  b.shape(t, near ? 20 : 6);

  // Legs in white socks, and the paws they go with.
  const n = near ? 11 : 5;
  for (const limb of [LIMB.armL, LIMB.armR, LIMB.legL, LIMB.legR]) {
    const fore = limb === LIMB.armL || limb === LIMB.armR;
    // The shoulders are the top of the legs.
    const top = fore ? 1.5 : 1.2;
    b.free(limb, n, near ? [[0, 0], [0.004, 0.45 * top], [0.025, 0.74 * top], [0.065, 0.93 * top], [0.12, top], [0.2, 1 + (top - 1) * 0.8], [0.32, 1 + (top - 1) * 0.42], [0.45, 1 + (top - 1) * 0.12], [0.56, 1], [SOCK, 1]] : [[0, 0], [0.03, top * 0.8], [0.35, 1.1], [SOCK, 1]], INK.skin, 0, 0.32);
    b.free(limb, n, near ? [[SOCK, 1.0], [SOCK + 0.01, 1.07], [0.8, 1.06], [0.92, 1.05], [1, 1.05]] : [[SOCK, 1.05], [1, 1.05]], INK.top2, 0, 0.15);
  }
  const f = new Shape(1).ink(INK.top2, 0.15);
  for (const node of [NODE.handL, NODE.handR, NODE.footL, NODE.footR]) {
    f.on(node).blob({ at: [0, 0.027, 0.012], r: [0.039, 0.029, 0.05], rings: near ? 9 : 4, ev: 2.3 });
    if (!near) continue;
    for (const x of [-1, 0, 1]) f.blob({ at: [x * 0.022, 0.02, 0.05 - 0.007 * x * x], r: [0.0145, 0.0165, 0.019], rings: 6 });
    // What the world gets to see of them in a high five.
    f.ink(INK.palm, 0.35).blob({ at: [0, 0.0055, 0.006], r: [0.021, 0.009, 0.0175], rings: 5 });
    for (const x of [-1, 0, 1]) f.blob({ at: [x * 0.02, 0.0075, 0.043 - 0.006 * x * x], r: [0.0085, 0.008, 0.0095], rings: 4 });
    f.ink(INK.top2, 0.15);
  }
  b.shape(f, near ? 11 : 6);

  // The neck, in a shirt collar.
  b.free(LIMB.b, near ? 16 : 7, near ? [[0, 0.9], [0.2, 0.98], [0.4, 1], [0.6, 1], [0.8, 0.98], [1, 0.9]] : [[0, 0.95], [0.5, 1], [1, 0.9]], INK.skin, 0, 0.32);
  b.free(LIMB.b, near ? 18 : 7, near ? [[0.4, 0.97], [0.42, 1.1], [0.47, 1.135], [0.53, 1.13], [0.57, 1.08], [0.58, 0.97]] : [[0.4, 0.97], [0.48, 1.13], [0.58, 0.97]], INK.top2, 0, 0.3);
  // The tail, somewhat independent.
  b.free(LIMB.a, near ? 10 : 5, near ? [[0, 0], [0.004, 0.6], [0.05, 0.9], [0.12, 1], [0.22, 1.02], [0.36, 1.05], [0.5, 1.1], [0.66, 1.16], [TIP, 1.2]] : [[0, 0.7], [0.4, 1.06], [TIP, 1.2]], INK.skin, 0, 0.3);
  b.free(LIMB.a, near ? 10 : 5, near ? [[TIP, 1.2], [0.86, 1.2], [0.92, 1.1], [0.965, 0.86], [0.99, 0.5], [1, 0]] : [[TIP, 1.2], [0.94, 1.05], [1, 0]], INK.top2, 0, 0.15);

  b.head(near ? 32 : 12, near ? 23 : 8, false);
  const h = new Shape(1).on(NODE.head);
  if (near) {
    // The part that has just had some of your breakfast.
    h.ink(INK.top2, 0.15);
    for (const x of [-1, 1]) h.blob({ at: onHead(x * 0.125, -0.2, -0.004), r: [0.053, 0.036, 0.042], rings: 9 });
  }
  h.ink(INK.hat, 0.7).blob({ at: onHead(0, -0.105, near ? 0.026 : 0.01), r: [0.035, 0.021, 0.022], rings: near ? 7 : 4 });
  if (near) {
    h.ink(INK.prop2, 0.2);
    for (const x of [-1, 1]) {
      for (const [y, out, up] of [[-0.165, 0.155, 0.03], [-0.205, 0.17, -0.004], [-0.25, 0.15, -0.038]] as const) {
        const a = onHead(x * 0.24, y, 0.028);
        h.tube(curve([a, [a[0] + x * out * 0.55, a[1] + up * 0.75, a[2] + 0.004], [a[0] + x * out, a[1] + up, a[2] - 0.05]], 2), [0.0052, 0.0048, 0.0042, 0.0036, 0.0026], { cap: 1 });
      }
    }
  }
  b.shape(h, near ? 12 : 6);

  // Ears: two sails with pink in them (head space, each about its own root).
  const e = new Shape(1);
  for (const node of [NODE.a, NODE.b]) {
    e.on(node).ink(INK.skin, 0.32).lathe(near ? [[0.096, -0.03], [0.1, 0], [0.09, 0.05], [0.07, 0.1], [0.045, 0.145], [0.02, 0.178], [0, 0.19]] : [[0.1, -0.02], [0.07, 0.1], [0, 0.19]], { sz: 0.42, e: 2.4 });
    e.ink(INK.hat, 0.15).lathe(near ? [[0.05, 0.0], [0.064, 0.02], [0.056, 0.055], [0.042, 0.095], [0.024, 0.13], [0, 0.152]] : [[0.066, 0.0], [0.045, 0.09], [0, 0.152]], { at: [0, 0, 0.026], sz: 0.3, e: 2.4 });
  }
  b.shape(e, near ? 14 : 6);

  // The tie: a knot, a blade, and the wings of the collar it is tied in.
  const k = new Shape(1).on(NODE.c).ink(INK.prop, 0.45);
  k.lathe([[0.0115, -0.022], [0.0205, 0.004], [0.0215, 0.011], [0.0165, 0.016]], { sz: 0.75, e: 3 });
  k.lathe([[0.012, -0.016], [0.0165, -0.045], [0.0245, -0.118], [0.0255, -0.126], [0.0125, -0.146], [0, -0.158]], { sz: 0.24, e: 3.2 });
  if (near) {
    k.ink(INK.hat2, 0.3);
    for (const y of [-0.06, -0.1]) k.tube([[-0.0175 - (-0.06 - y) * 0.12, y - 0.006, 0.0046], [0.0175 + (-0.06 - y) * 0.12, y + 0.012, 0.0046]], 0.0036, { cap: 1, flat: 0.45, ref: [0, 1, 0] });
    k.ink(INK.top2, 0.3);
    for (const x of [-1, 1]) k.lathe([[0.004, -0.03], [0.018, -0.006], [0.021, 0.012]], { at: [x * 0.028, 0.004, -0.004], rot: [0, x * 0.5, x * 0.62], sz: 0.28, e: 3 });
  }
  b.shape(k, near ? 12 : 6);
  return b.build(instances);
}

export const CAT: ModelSource = { key: 'cat', build };

// ---------------------------------------------------------------------------------------------
// What he does

/** On his haunches, paws together. The meeting has begun. */
const seated: Act = (p, c, me) => {
  p[P.hipY] = 0.088 - BONES.high;
  p[P.hipZ] = 0.015;
  p[P.hipPitch] = -1.02;
  p[P.chePitch] = -0.12;
  paw(p, 'foreL', 0.036, 0, 0.048);
  paw(p, 'foreR', 0.036, 0, 0.048);
  paw(p, 'hindL', 0.09, 0, -0.005, 0, 0.3);
  paw(p, 'hindR', 0.09, 0, -0.005, 0, 0.3);
  me.nod.y = 0.148;
  me.nod.z = 0.055;
  me.say.wrap = 1;
  const breath = sin(c.clock * 1.9);
  p[P.squash] += 0.008 * breath;
  p[P.headRoll] += 0.05 * drift(c.clock * 0.35, c.seed);
};

/** Everything he does not need just now, put away underneath. */
const loaf: Act = (p, c, me) => {
  p[P.hipY] = 0.104 - BONES.high;
  p[P.hipZ] = 0.03;
  p[P.hipPitch] = -0.06;
  p[P.chePitch] = -0.1;
  for (const f of ['foreL', 'foreR'] as const) paw(p, f, 0.042, 0.012, 0.115, 0.1);
  for (const f of ['hindL', 'hindR'] as const) paw(p, f, 0.062, 0.004, -0.055, 0, 0.2);
  me.nod.y = 0.122;
  me.nod.z = 0.068;
  me.say.wrap = 1;
  p[P.squash] += 0.012 * sin(c.clock * 1.5);
  mood(p, 0, 'unimpressed', 0.6);
  p[P.lidU] = max(p[P.lidU], 0.62);
};

/** Curled up, nose to tail, breathing. */
const curled: Act = (p, c, me) => {
  p[P.hipY] = 0.1 - BONES.high;
  p[P.hipZ] = 0.045;
  p[P.hipYaw] = 0.62;
  p[P.hipRoll] = 0.1;
  p[P.cheYaw] = -1.18;
  p[P.chePitch] = 0.04;
  paw(p, 'foreL', 0.02, 0.0, 0.17, 0, -0.9);
  paw(p, 'foreR', 0.075, 0.0, 0.13, 0, 0.7);
  paw(p, 'hindL', 0.02, 0.0, 0.02, 0, -0.8);
  paw(p, 'hindR', 0.1, 0.0, -0.05, 0, 0.6);
  me.nod.x = -0.022;
  me.nod.y = 0.04;
  me.nod.z = 0.085;
  p[P.headYaw] = -0.42;
  p[P.headPitch] = 0.16;
  p[P.headRoll] = 0.2;
  mood(p, 0, 'asleep');
  p[P.open] = 0;
  p[P.round] = 0;
  p[P.curve] = 0.8;
  const breath = sin(c.clock * 1.55);
  p[P.squash] = 1 + 0.028 * breath;
  me.nod.y += 0.004 * breath;
  me.say.wrap = 1;
  me.say.ears = -0.25;
};

/** Everything forward, then everything back, and a yawn at you. */
const stretch: Act = (p, c, me, pl) => {
  const t = c.t;
  if (t > 3.1) {
    seated(p, c, me, pl);
    return;
  }
  const k = ease(t / 0.7) * (1 - ease((t - 2.4) / 0.6));
  p[P.hipY] = 0.03 * k;
  p[P.hipZ] = -0.03 * k;
  p[P.hipPitch] = 0.52 * k;
  p[P.chePitch] = -0.02 * k;
  for (const f of ['foreL', 'foreR'] as const) paw(p, f, 0.05 + 0.012 * k, 0, 0.142 + 0.14 * k, -0.1 * k, 0.1);
  me.nod.y = 0.128 - 0.02 * k;
  me.nod.z = 0.115 + 0.01 * k;
  const yawn = ease((t - 0.8) / 0.4) * (1 - ease((t - 2) / 0.4));
  p[P.headPitch] = -0.35 * yawn;
  p[P.open] = 1.15 * yawn;
  p[P.round] = 0.25 * yawn;
  p[P.lidU] = max(p[P.lidU], yawn);
  p[P.lidL] = max(p[P.lidL], 0.6 * yawn);
  me.say.tail = 0.9;
  me.say.ears = -0.6 * yawn;
};

/** Licks a paw, then puts the ear right with it. Several times. You can wait. */
const wash: Act = (p, c, me, pl) => {
  seated(p, c, me, pl);
  const u = (c.clock * 0.36 + c.seed) % 1;
  const rub = ease((u - 0.55) / 0.08) * (1 - ease((u - 0.94) / 0.06));
  const lick = 1 - rub;
  const l = sin(c.clock * 11) * lick;
  const r = sin(c.clock * 8.5) * rub;
  paw(p, 'foreR', 0.035 + 0.055 * rub, 0.325 + 0.012 * l + (0.115 + 0.05 * r) * rub, 0.205 - 0.025 * rub, -1.0 - 0.7 * rub, -0.5);
  p[P.headPitch] = 0.24 + 0.09 * l + 0.14 * rub;
  p[P.headYaw] = -0.1 - 0.15 * rub;
  p[P.headRoll] = 0.12 * lick - 0.3 * rub - 0.06 * r;
  mood(p, 0, 'smug', 0.7);
  p[P.lidU] = max(p[P.lidU], 0.75 + 0.25 * rub);
  p[P.open] = 0.34 * lick * (0.6 + 0.4 * l);
};

const idle: Act = (p, c, me, pl) => {
  // He stands about for as long as it could still be about food; then he sits down, and then he sees to himself.
  const t = c.t % 41;
  if (t > 33 && t < 40) wash(p, c, me, pl);
  else if (t > 5.5 && t < 40.3) seated(p, c, me, pl);
  else {
    const s = drift(c.clock * 0.7, c.seed);
    p[P.hipX] += 0.008 * s;
    p[P.hipYaw] += 0.07 * s;
    p[P.cheYaw] -= 0.1 * s;
    p[P.squash] += 0.008 * sin(c.clock * 1.9);
    me.say.tail = 0.7;
  }
};

const raised = (p: Float32Array, out: number, up: number, ahead: number, pitch: number, turn = 0) => paw(p, 'foreR', out, up, ahead, pitch, turn);

const acts: Creature['acts'] = {
  idle,
  sit: seated,
  think: loaf,
  bow: stretch,
  write: wash,
  phone: wash,
  handsOnHips: seated,
  holdSign: seated,
  lookUp(p, c, me, pl) {
    seated(p, c, me, pl);
    p[P.headPitch] = -0.72;
    p[P.lidU] = 0.1;
    me.nod.z -= 0.02;
    me.say.ears = 0.6;
  },
  talk(p, c, me, pl) {
    seated(p, c, me, pl);
    // One word at a time, and the same one.
    const m = twitch(c.clock, c.seed, 1.9, 0.75);
    p[P.open] = 0.85 * m;
    p[P.round] = 0.45 * m;
    p[P.headPitch] -= 0.2 * m;
    p[P.lidU] = min(p[P.lidU], 0.5 - 0.2 * m);
  },
  wave(p, c, me, pl) {
    seated(p, c, me, pl);
    // As seen next to many tills.
    const w = sin(c.clock * 5.2);
    raised(p, 0.122, 0.475, 0.115 + 0.02 * w, -1.15 + 0.62 * w);
    p[P.headRoll] = 0.12;
    me.say.ears = 0.4;
  },
  highFive(p, c, me, pl) {
    seated(p, c, me, pl);
    const k = ease(c.t / 0.35);
    raised(p, 0.04 + 0.105 * k, 0.435 * k, 0.05 + 0.165 * k, -1.5 * k);
    p[P.hipRoll] = -0.05;
    p[P.headRoll] = -0.14;
    mood(p, 0, 'smug', 0.6);
    me.say.ears = 0.5;
  },
  point(p, c, me, pl) {
    seated(p, c, me, pl);
    const k = ease(c.t / 0.3);
    raised(p, 0.04, 0.3 * k, 0.05 + 0.24 * k, -0.35 * k);
    me.say.ears = 0.5;
  },
  clap(p, c, me, pl) {
    seated(p, c, me, pl);
    // Slowly.
    const u = abs(sin(c.clock * 2.6)) ** 0.7;
    for (const f of ['foreL', 'foreR'] as const) paw(p, f, 0.026 + 0.075 * u, 0.27, 0.2, -1.5, -1.45);
  },
  shrug(p, c, me, pl) {
    seated(p, c, me, pl);
    const k = ease(c.t / 0.25) * (1 - ease((c.t - 1.4) / 0.4));
    p[P.headRoll] = 0.42 * k;
    p[P.chePitch] -= 0.1 * k;
    me.nod.y -= 0.03 * k;
    me.say.ears = -0.7 * k;
    p[P.lidU] = max(p[P.lidU], 0.62 * k);
  },
  facepalm(p, c, me, pl) {
    loaf(p, c, me, pl);
    const k = ease(c.t / 0.35);
    p[P.headPitch] = 0.3 * k;
    me.nod.y -= 0.02 * k;
    raised(p, 0.03, 0.225 * k, 0.12 + 0.15 * k, 1.25 * k, -0.35);
    p[P.lidU] = max(p[P.lidU], k);
    me.say.ears = -0.5 * k;
  },
  panic(p, c, me) {
    // The other shape a cat comes in.
    const k = ease(c.t / 0.12);
    const hop = max(0, sin(c.clock * 10.5)) * (0.5 + 0.5 * sin(c.clock * 1.9));
    p[P.y] = 0.05 * hop * k + 0.2 * max(0, sin(min(1, c.t / 0.45) * PI));
    p[P.yaw] = 0.85 * k;
    p[P.x] = 0.05 * sin(c.clock * 1.9) * k;
    p[P.hipY] = 0.035 * k;
    p[P.hipZ] = 0.052 * k;
    p[P.hipPitch] = -0.98 * k;
    p[P.chePitch] = 1.8 * k;
    paw(p, 'foreL', 0.05, 0, 0.1, 0.35 * k);
    paw(p, 'foreR', 0.05, 0, 0.072, 0.35 * k);
    paw(p, 'hindL', 0.055, 0, -0.075, 0.35 * k);
    paw(p, 'hindR', 0.055, 0, -0.1, 0.35 * k);
    me.nod.y = 0.075;
    me.nod.z = 0.13;
    mood(p, 0, 'scared');
    p[P.open] = 0.62;
    p[P.curve] = -1.5;
    p[P.wide] = 0.95;
    p[P.headYaw] = -0.85 * k;
    p[P.headPitch] = 0.1;
    me.say.tail = 1;
    me.say.puff = 1;
    me.say.ears = -1;
  },
  jump(p, c, me) {
    const u = (c.t % 1.7) / 1.7;
    const crouch = ease(u / 0.2) * (1 - ease((u - 0.36) / 0.05));
    const fly = u > 0.38 && u < 0.76 ? sin(((u - 0.38) / 0.38) * PI) : 0;
    p[P.hipY] = -0.1 * crouch;
    p[P.hipYaw] = 0.22 * crouch * sin(c.clock * 24);
    p[P.hipPitch] = 0.1 * crouch - 0.25 * fly;
    p[P.y] = 0.62 * fly;
    for (const f of ['foreL', 'foreR'] as const) paw(p, f, 0.05, 0.05 * fly, 0.142 + 0.09 * fly, -0.6 * fly);
    for (const f of ['hindL', 'hindR'] as const) paw(p, f, 0.055, 0.02 * fly, -0.142 - 0.07 * fly, 0.9 * fly);
    me.say.tail = 0.4 + 0.6 * fly;
    me.say.ears = 0.8 * crouch - 0.6 * fly;
  },
  cheer(p, c, me, pl) {
    // Up on his hind legs, for as long as anybody might be looking.
    const t = c.t % 4.6;
    const k = ease(t / 0.35) * (1 - ease((t - 1.5) / 0.3));
    seated(p, c, me, pl);
    if (k <= 0) {
      p[P.lookX] = 0.8;
      return;
    }
    const w = sin(c.clock * 13);
    p[P.hipPitch] -= 0.34 * k;
    p[P.hipY] += 0.05 * k;
    p[P.hipZ] += 0.02 * k;
    paw(p, 'foreL', 0.1, 0.52 * k + 0.03 * w * k, 0.09, -1.35 * k);
    paw(p, 'foreR', 0.1, 0.52 * k - 0.03 * w * k, 0.09, -1.35 * k);
    mood(p, 0, 'joy', k);
    p[P.lidU] *= 1 - k;
    me.say.ears = 0.6 * k;
  },
  dance(p, c, me) {
    // Biscuits, to a beat.
    const b = c.clock * 6.6;
    for (let i = 0; i < 4; i++) paw(p, (['foreL', 'hindR', 'foreR', 'hindL'] as const)[i], i % 2 ? 0.056 : 0.047, 0.05 * max(0, sin(b + i * PI)), i % 2 ? -0.142 : 0.142);
    p[P.hipX] = 0.016 * sin(b);
    p[P.hipYaw] = 0.13 * sin(b);
    p[P.cheYaw] = -0.2 * sin(b);
    p[P.hipY] = 0.008 * cos(b * 2);
    p[P.headRoll] = 0.16 * sin(b * 0.5);
    mood(p, 0, 'smug');
    me.say.tail = 1;
  },
  knit(p, c, me, pl) {
    loaf(p, c, me, pl);
    const b = c.clock * 3.4;
    paw(p, 'foreL', 0.046, 0.022 + 0.022 * sin(b), 0.215 + 0.018 * sin(b), 0.3 * sin(b));
    paw(p, 'foreR', 0.046, 0.022 - 0.022 * sin(b), 0.215 - 0.018 * sin(b), -0.3 * sin(b));
    p[P.lidU] = 0.8;
    p[P.curve] = 0.7;
  },
  hug(p, c, me, pl) {
    idle(p, c, me, pl);
    // It does not mean anything. He is marking you as his.
    const w = sin(c.clock * 2.1);
    me.nod.x = 0.035 * w;
    me.nod.z += 0.02 * abs(w);
    p[P.headRoll] = 0.5 * w;
    p[P.headPitch] = 0.12;
    p[P.hipX] = 0.012 * w;
    p[P.hipRoll] = 0.06 * w;
    mood(p, 0, 'love');
    p[P.lidU] = 0.9;
    me.say.tail = 1;
  },
  faint(p, c, me) {
    // Over he goes, stiff as a board.
    const k = ease(c.t / 0.45);
    p[P.roll] = -1.42 * k + 0.08 * sin(min(1, max(0, (c.t - 0.45) / 0.3)) * PI);
    p[P.y] = 0.082 * k;
    const stiff = 0.03 * k;
    paw(p, 'foreL', 0.05, 0.02, 0.142 + stiff, 0.2);
    paw(p, 'foreR', 0.05, 0.02, 0.142 + stiff, 0.2);
    paw(p, 'hindL', 0.055, 0.02, -0.142 - stiff, 0.5);
    paw(p, 'hindR', 0.055, 0.02, -0.142 - stiff, 0.5);
    me.nod.y = 0.105;
    p[P.squash] = 1 + 0.012 * sin(c.clock * 1.6);
    p[P.lidU] = c.t > 0.3 ? 1 : 0;
    p[P.open] = 0.24 * k;
    me.say.tail = 0.25;
    me.say.ears = -0.3;
  },
  float(p, c, me, pl) {
    // Others paddle.
    loaf(p, c, me, pl);
    const t = c.clock * 0.55 + c.seed * 9;
    p[P.y] = 0.04 * sin(t * 2.2);
    p[P.yaw] = 0.5 * sin(t * 0.43);
    p[P.pitch] = 0.3 * sin(t * 0.7 + 1);
    p[P.roll] = 0.5 * sin(t * 0.9);
    me.say.wrap = 0.35;
    me.say.tail = 0.35;
  },
  hang(p, c, me) {
    const s = sin(c.clock * 2.3 + c.seed * 9);
    p[P.hipY] = 0.165 - BONES.high;
    p[P.hipZ] = 0.12;
    p[P.hipPitch] = -1.42;
    p[P.chePitch] = -0.1;
    p[P.hipYaw] = 0.1 * s;
    const top = 0.72;
    paw(p, 'foreL', 0.046, top, 0.055, -1.1);
    paw(p, 'foreR', 0.046, top, 0.055, -1.1);
    paw(p, 'hindL', 0.055, 0.012 + 0.03 * max(0, s), 0.06 + 0.06 * s, 0.7);
    paw(p, 'hindR', 0.055, 0.012 + 0.03 * max(0, -s), 0.06 - 0.06 * s, 0.7);
    me.nod.y = 0.13;
    me.nod.z = 0.07;
    mood(p, 0, 'startled', 0.75);
    p[P.open] = 0.1;
    me.say.tail = 0.3;
    me.say.puff = 0.3;
    me.say.ears = -0.6;
  },
};

const at: Point = { x: 0, y: 0, z: 0 };
const curl = new Float64Array(12);
const EAR_L = onSkull(HEAD, 0.72, 0.74, -0.028);
const EAR_R = onSkull(HEAD, -0.72, 0.74, -0.028);

export function cat(o: ActorOptions): Creature {
  const asleep = o.variant === 'asleep';
  const look = baseLook();
  look.ink = {
    skin: 0x2c335e, top2: 0xfdf6e8, hair: 0xfdf6e8, hat: 0xff9db0, hat2: 0xffd9a0, prop: 0xe0334a, prop2: 0xf3ecdf, palm: 0xffa3b4, line: 0x11142c, mouth: 0xe07f8c, light: 0xffdc58,
  };
  look.shine = { hat: 0.4, prop: 0.25 };
  look.head = [...HEAD];
  // Narrow pupils in a lot of yellow; no brows, two white dots that will do.
  look.eyes = [0.116, 0.43, 0.075, 1];
  look.paint = [0, 2, 0, 0];
  look.odd = [0, 1, 0.35, 0];
  look.build.scale = 1.02 * (o.scale ?? 1);
  const tie = new Dangle(11, 0.16, 0.12, 0.12);
  const up = new Bob(7, 0.5);
  const wrap = new Bob(6, 0.8);
  const puff = new Bob(16, 0.4);
  const ears = new Bob(18, 0.45);
  const lag = new Dangle(8, 0.45, 0.1, 0.16);
  const side = o.seed !== undefined && o.seed % 2 === 1 ? -1 : 1;
  return {
    model: CAT,
    look,
    bones: BONES,
    mood: 'unimpressed',
    moodK: 0.85,
    lids: 0.36,
    crown: 0.152,
    palm: [0, 0.004, 0.012],
    shade: 0.27,
    reach: 0.46,
    stride: (v) => 0.34 + 0.24 * v,
    gaits: [1.3, 3.2],
    push: 7,
    acts: asleep ? { idle: curled, sit: curled, think: curled, float: acts.float, panic: acts.panic } : acts,
    free: { think: 0.4, faint: 0, bow: 0, write: 0.1, phone: 0.1, facepalm: 0, float: 0.6, knit: 0.2, lookUp: 0, hang: 0.4 },
    cares: asleep ? 0 : 1,
    dress(out, me: Beast, pl, dt, cut) {
      const { row, pose, say } = me;
      const k = 1 / me.size;
      const t = pl.cue.clock;
      const seed = pl.cue.seed;
      if (cut) {
        up.set(say.tail);
        wrap.set(say.wrap);
        puff.set(say.puff);
        ears.set(say.ears);
      }
      const high = up.step(say.tail, dt), round = min(1, max(0, wrap.step(say.wrap, dt))), fluff = max(0, puff.step(say.puff, dt)), prick = ears.step(say.ears, dt);
      // Ears go their own way, one at a time.
      for (const s of [1, -1]) {
        const flick = twitch(t, seed + (s > 0 ? 0 : 0.5), 4.3, 0.22);
        const back = max(0, -prick);
        const e = s > 0 ? EAR_L : EAR_R;
        attach(s > 0 ? NODE.a : NODE.b, NODE.head, e[0] + s * 0.03 * back, e[1] - 0.012 * back, e[2] - 0.02 * back, s * (0.3 + 0.55 * back - 0.2 * max(0, prick) + 0.7 * flick), -0.12 - 0.16 * back + 0.1 * prick, -s * (0.26 + 0.86 * back + 0.25 * flick));
        writeNode(out, row, s > 0 ? NODE.a : NODE.b);
      }
      // The tie hangs from the collar, straight down, being a tie.
      me.collar(0.49, at);
      const kx = at.x, ky = at.y, kz = at.z;
      setNode(NODE.c, kx, ky, kz, 0, 0, 0, 1);
      nodePoint(NODE.c, 0, -0.13, 0.005, at);
      tie.step(at.x, at.y, at.z, pl.stand, dt, cut);
      const lean = -pose[P.pitch], tip = -pose[P.roll];
      const lying = pose[P.hipPitch] > -0.5 && pose[P.hipY] < -0.12 ? 1 : 0;
      setNode(NODE.c, kx, ky + 0.004, kz + 0.002, pose[P.hipYaw] + pose[P.cheYaw], lean - tie.f * k * 6 - 0.1 - 0.95 * lying - 1.2 * max(0, tie.u * k * 4), tip + tie.l * k * 6, 1);
      writeNode(out, row, NODE.c);

      // The tail: up behind him when he is about, round his paws when he is not.
      bodyPoint(NODE.hips, 0, 0.03, -BONES.long - 0.07, at);
      const x0 = at.x, y0 = at.y, z0 = at.z;
      nodePoint(NODE.hips, 0, 0.2, -BONES.long - 0.2, at);
      lag.step(at.x, at.y, at.z, pl.stand, dt, cut);
      const swish = sin(t * 1.7 + seed * 9) * 0.6 + sin(t * 0.63) * 0.5;
      const tick = twitch(t, seed + 0.3, 2.4, 0.35);
      const lx = lag.l * k, lf = lag.f * k, lu = lag.u * k;
      const h = 0.05 + 0.27 * high;
      // Free.
      const fx1 = 0.01 * swish, fy1 = 0.02 + 0.05 * high, fz1 = -0.1 - 0.03 * fluff;
      const fx2 = 0.05 * swish * (1 - 0.7 * fluff) + lx * 0.5, fy2 = h * 0.72, fz2 = -0.17 + 0.08 * high + lf * 0.5;
      const fx3 = 0.09 * swish * (1 - 0.8 * fluff) + 0.05 * tick + lx, fy3 = h + lu * 0.5, fz3 = -0.13 + 0.07 * high - 0.05 * swish * high + lf;
      // Put away: down to the ground beside him and round to the front.
      const yaw = pose[P.hipYaw];
      const front = max(pose[P.lz], pose[P.rz]) + 0.06;
      const floor = 0.034;
      const wx1 = side * 0.15 + 0.1 * sin(yaw), wz1 = z0 - 0.045;
      const wx2 = side * 0.255, wz2 = z0 + 0.3;
      const wx3 = side * (0.02 + 0.05 * tick), wz3 = max(front, z0 + 0.24) + 0.012 * tick;
      const m = (a: number, b: number) => a + (b - a) * round;
      curl[0] = x0;
      curl[1] = y0;
      curl[2] = z0;
      curl[3] = m(x0 + fx1, wx1);
      curl[4] = m(y0 + fy1, floor);
      curl[5] = m(z0 + fz1, wz1);
      curl[6] = m(x0 + fx2, wx2);
      curl[7] = m(y0 + fy2, floor);
      curl[8] = m(z0 + fz2, wz2);
      curl[9] = m(x0 + fx3, wx3);
      curl[10] = m(y0 + fy3, floor + 0.05 * tick);
      curl[11] = m(z0 + fz3, wz3);
      writeHose(out, row, LIMB.a, curl, 0.03 + 0.018 * fluff, 0.024 + 0.05 * fluff);
    },
  };
}
