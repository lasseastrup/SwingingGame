/**
 * Six people of Handover with something to say, as their portraits have them (`ui/art/cast.ts`): the
 * woman with the bagel, the woman with the hair, the man with the hat, the fan, the man on principle
 * and the large man. They are a `person` like anybody else and can do whatever one can; but each has a
 * body, a way of standing about and loose ends of their own, and is the same every time.
 *
 * Meant to be hired by the half dozen: 5 000 to 10 000 triangles each from near by, 700 to 1 400 from far off.
 */
import type { ActorGesture, ActorOptions, BystanderId } from '../../../contracts/story';
import type { Human, Style } from '../human';
import type { Player } from '../player';
import type { ModelSource } from '../troupe';
import { GESTURES, drift, ease, mood } from '../puppet/acting';
import { Bob, Dangle } from '../puppet/dangle';
import { PuppetGeometryBuilder } from '../puppet/geometry';
import { baseLook } from '../puppet/look';
import { INK, LIMB, NODE, PRINT, REST } from '../puppet/layout';
import { P, hangNode, nodePoint, nodes, setNode, stretchNode, writeNode, type Point } from '../puppet/rig';
import { Shape, along, curve, type V3 } from '../puppet/shape';
import { cap, front } from '../puppet/wardrobe';
import { attach, bend, chestAt, facing, hold, inHand, onBody, onHead, onSkull, shoes, soft, type Girth } from './kit';
import { hypot } from '../puppet/hypot';

const { sin, cos, max, min, abs, PI } = Math;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const HY = REST.headUp;

/** Head, body and limbs, a little better made than those of somebody who only walks past. */
function folk(b: PuppetGeometryBuilder, near: boolean, skirt = false): void {
  b.torso(near ? 18 : 8, near ? 1 : 0.5);
  if (skirt) b.skirt(near ? 20 : 8, near ? 5 : 2);
  b.head(near ? 24 : 10, near ? 17 : 7, near);
  for (const limb of [LIMB.armL, LIMB.armR]) b.hose(limb, near ? 8 : 4, near ? 5 : 2, near ? 7 : 3, INK.top, INK.skin);
  for (const limb of [LIMB.legL, LIMB.legR]) b.hose(limb, near ? 9 : 4, near ? 5 : 2, near ? 4 : 1, INK.bottom, INK.skin);
  for (const right of [false, true]) b.hand(right, near ? 12 : 6, near ? 1 : 0.6, INK.skin, near ? INK.palm : INK.skin);
  shoes(b, near ? 13 : 6, near);
}

/** A ribbon lying on a head of a certain build. */
const across = (h: readonly [number, number, number, number], pts: readonly (readonly [number, number])[], lift: number, n: number): V3[] => curve(pts.map(([yaw, pitch]) => onSkull(h, yaw, pitch, lift)), n);

const at: Point = { x: 0, y: 0, z: 0 };
type Hold = Partial<Record<ActorGesture, true>>;
/** What takes both hands. */
const BOTH: Hold = { hang: true, clap: true, hug: true, knit: true, holdSign: true, panic: true, cheer: true };

// ---------------------------------------------------------------------------------------------
// The woman with the bagel. It has been in more scenes than she has.

function bagelBuild(near: boolean, instances: number) {
  const b = new PuppetGeometryBuilder();
  folk(b, near, true);
  const s = new Shape(1).on(NODE.head).ink(INK.hair, 0.5);
  // A bob with a will of its own at the ends, and a fringe from the parting on her left.
  cap(s, {
    fat: 0.05, tilt: -0.58, from: -0.24, rings: near ? 11 : 6, z: -0.022,
    hem: (a) => 0.1 * front(a - 0.18, 0.42) + 0.02 * front(a + 0.5, 0.3) - 0.12 * front(abs(a) - 1.35, 0.42),
  });
  s.blob({ at: [0, HY - 0.13, -0.13], r: [0.325, 0.235, 0.19], rings: near ? 7 : 5, e: 2.4 });
  for (const x of [-1, 1]) {
    s.tube(
      near ? curve([[x * 0.215, HY + 0.13, 0.15], [x * 0.302, HY - 0.02, 0.075], [x * 0.305, HY - 0.19, 0.03], [x * 0.355, HY - 0.29, 0.04]], 3) : [[x * 0.24, HY + 0.1, 0.13], [x * 0.305, HY - 0.12, 0.04], [x * 0.35, HY - 0.29, 0.04]],
      near ? along([0.045, 0.082, 0.098, 0.026], 3) : [0.05, 0.1, 0.03], { cap: near ? 2 : 1 });
  }
  // The sweep of the fringe.
  if (near) s.tube(curve([onHead(0.42, 0.75, 0.02), onHead(-0.05, 0.62, 0.035), onHead(-0.6, 0.36, 0.032), onHead(-0.95, 0.02, 0.022)], 3), along([0.03, 0.058, 0.055, 0.02], 3), { flat: 0.6, ref: [0, 0.3, 1], cap: 2 });
  b.shape(s, near ? 16 : 7);

  const c = new Shape(1);
  // A white collar over the mustard.
  c.on(NODE.chest).ink(INK.sole, 0.1);
  for (const x of [-1, 1]) c.tube(near ? curve([[x * 0.016, 0.79, 0.2], [x * 0.062, 0.86, 0.184], [x * 0.118, 0.905, 0.105]], 2) : [[x * 0.02, 0.8, 0.2], [x * 0.11, 0.9, 0.11]], near ? along([0.01, 0.034, 0.03], 2) : [0.012, 0.034], { flat: 0.32, ref: [1, x * 0.6, 0.1], cap: 1 });
  if (near) for (const y of [0.735, 0.665]) c.on(NODE.hips, NODE.chest, chestAt(y)).ink(INK.sole, 0.5).blob({ at: onBody(BAGEL_GIRTH, y, 0, 0.002), r: [0.0135, 0.0135, 0.008], rot: facing(onBody(BAGEL_GIRTH, y, 0, 1)), rings: 4 });
  // The bagel: its plane is the palm's. Shiny, and with everything on it.
  c.on(NODE.c).ink(INK.prop2, 0.55).torus([0, 0, 0], 0.062, 0.0385, { axis: [0, 0, 1], steps: near ? 16 : 8 });
  if (near) {
    c.ink(INK.palm, 0.1).torus([0, 0, -0.012], 0.064, 0.0345, { axis: [0, 0, 1], steps: 12 });
    c.ink(INK.sole, 0.3);
    for (let i = 0; i < 9; i++) {
      const f = i * 2.4, r = 0.062 + 0.019 * sin(i * 5.1);
      c.blob({ at: [cos(f) * r, sin(f) * r, 0.0365 - 0.4 * abs(r - 0.062)], r: [0.0085, 0.0052, 0.004], rot: [0, 0, i * 1.9], rings: 3 });
    }
  }
  b.shape(c, near ? 10 : 6);
  return b.build(instances);
}
const BAGEL_GIRTH: Girth = { body: [0.94, 0.96, 1.12, 0.92], belly: 0.008 };

function bagel(o: ActorOptions): Style {
  const look = baseLook();
  look.ink = {
    skin: 0xffd3ae, palm: 0xf2b08c, hair: 0x7a2f2a, top: 0xe2ad33, top2: 0xfffaf0, bottom: 0x2d6f78, bottom2: 0xfffaf0, shoe: 0x7a2f2a, sole: 0xfff3dc, prop2: 0xd08436, line: 0x2a1418, mouth: 0xd4606a, light: 0xffffff,
  };
  look.shine = { hair: 0.3, shoe: 0.5 };
  look.body = [...BAGEL_GIRTH.body];
  look.belly = BAGEL_GIRTH.belly;
  look.head = [1, 1.02, 1, -0.12];
  look.skirt = [0.27, 0.115, 'bottom'];
  look.prints = [PRINT.plain, 1, PRINT.dots, 0.9];
  look.socks = 0.2;
  look.eyes = [0.104, 0.42, -0.04, 0];
  look.paint = [0, 0, 0, 1];
  look.nose = 0.75;
  look.ears = 0;
  look.odd = [0, 0, 0.85, 0.05];
  Object.assign(look.build, { scale: 1.03 * (o.scale ?? 1), legs: 0.05, trunk: 0.01, armR: 0.035, legR: 0.047, sleeve: 1.32, sleeveCut: 0.9, trouserCut: 0, handSize: 1.06 });
  /** 0 in her hand … 1 between her teeth, because she needs both of them. */
  const teeth = new Bob(17, 0.8);
  const held = new Float64Array(12);
  return {
    model: MODELS.crowd1,
    look,
    mood: 'happy',
    moodK: 0.55,
    gait: { bounce: 0.45, sway: 0.7, stoop: 0 },
    seed: 0.58,
    own: {
      idle(p, a, c) {
        GESTURES.idle(p, a, c);
        // Every so often there is a little less of it.
        const u = c.clock % 8.2;
        const bite = ease((u - 5.4) / 0.35) * (1 - ease((u - 6.3) / 0.4));
        carry(p, a, bite);
        if (bite > 0.02) {
          p[a + P.open] = max(p[a + P.open], 0.75 * bite * (u < 5.95 ? 1 : 0));
          p[a + P.lidU] = max(p[a + P.lidU], 0.9 * bite);
        }
        const chew = u > 6.2 && u < 8 ? 1 : 0;
        if (chew) {
          p[a + P.curve] = 0.55;
          p[a + P.blush] = 0.5;
          p[a + P.squash] += 0.008 * sin(u * 17);
          p[a + P.open] = 0.05 + 0.05 * sin(u * 17);
          p[a + P.wide] = 0.7;
        }
      },
      think(p, a, c) {
        GESTURES.think(p, a, c);
        carry(p, a, 0.12);
      },
    },
    habit: (p) => carry(p, 0, 0),
    dress(out, h: Human, pl: Player, dt) {
      const k = teeth.step(BOTH[pl.gesture] ? 1 : 0, dt);
      inHand(NODE.c, false, 0.004, 0.112, 0.062, 0, 0.1, 0.3);
      if (k > 0.01) {
        const o = NODE.c * 12;
        for (let i = 0; i < 12; i++) held[i] = nodes[o + i];
        attach(NODE.c, NODE.head, 0, HY - 0.125, 0.288, 0, 0.12, 0.1 * sin(pl.cue.clock * 3), 1);
        for (let i = 0; i < 12; i++) nodes[o + i] += (held[i] - nodes[o + i]) * (1 - k);
      }
      writeNode(out, h.row, NODE.c);
    },
    tweak(p, _h, pl) {
      if (!BOTH[pl.gesture] || pl.speaking) return;
      // Mmf.
      p[P.open] = 0.42;
      p[P.round] = 0.75;
      p[P.teeth] = 0;
    },
  };
}
/** Held up where everybody can see it; `to` 1 is where it goes. */
function carry(p: Float32Array, a: number, to: number): void {
  const u = to;
  p[a + P.lx] = 0.255 * (1 - u) + 0.075 * u;
  p[a + P.ly] = 0.8 * (1 - u) + 0.985 * u;
  p[a + P.lz] = 0.235 * (1 - u) + 0.345 * u;
  p[a + P.lYaw] = 0;
  p[a + P.lPitch] = 0.3 * (1 - u) + 0.1 * u;
  p[a + P.lRoll] = 0.16 + 0.3 * u;
  p[a + P.lTwist] = 0.55 * (1 - u) + 0.35 * u;
  p[a + P.lSpread] = 0.3;
  p[a + P.lIndex] = 0.52;
  p[a + P.lCurl] = 0.58;
  p[a + P.lThumb] = 0.55;
  p[a + P.lBow] = 0.05;
  p[a + P.lDrop] = 0.75;
}

// ---------------------------------------------------------------------------------------------
// The woman with the hair. It started as a fringe. Somebody lives there.

function hairBuild(near: boolean, instances: number) {
  const b = new PuppetGeometryBuilder();
  folk(b, near, true);
  const s = new Shape(1).on(NODE.head).ink(INK.hair, 0.12);
  cap(s, { fat: 0.05, tilt: -0.5, from: -0.05, rings: near ? 7 : 4, hem: (a) => 0.045 * front(a, 0.6) - 0.06 * front(abs(a) - 1.1, 0.4) });
  s.on(NODE.d);
  // Weather, permanently overhead: [x, y, z, r] from the middle of her head.
  const puffs: [number, number, number, number][] = near
    ? [[0, 0.4, -0.1, 0.41], [0.31, -0.06, -0.06, 0.18], [-0.31, -0.06, -0.06, 0.18], [0.37, 0.17, -0.05, 0.225], [-0.37, 0.17, -0.05, 0.225], [0.43, 0.47, -0.06, 0.25], [-0.43, 0.47, -0.06, 0.25], [0.23, 0.79, -0.06, 0.275], [-0.22, 0.81, -0.06, 0.28], [0, 0.6, 0.15, 0.25], [0.2, 0.36, 0.13, 0.2], [-0.21, 0.35, 0.13, 0.2], [0, 0.05, -0.24, 0.27], [0, 0.55, -0.3, 0.3]]
    : [[0, 0.42, -0.1, 0.46], [0.34, 0.08, -0.05, 0.23], [-0.34, 0.08, -0.05, 0.23], [0.42, 0.47, -0.06, 0.27], [-0.42, 0.47, -0.06, 0.27], [0.21, 0.8, -0.06, 0.29], [-0.21, 0.8, -0.06, 0.29]];
  const from = s.mark;
  for (const [x, y, z, r] of puffs) s.blob({ at: [x, y, z], r: [r, r * 0.96, r], rings: near ? 8 : 5 });
  if (near) {
    // Where the light catches it.
    s.ink(INK.hat2, 0.3);
    for (const x of [-1, 1]) {
      s.tube(curve([[x * 0.5, 0.63, 0.13], [x * 0.58, 0.55, 0.12], [x * 0.59, 0.45, 0.12]], 2), [0.008, 0.015, 0.016, 0.015, 0.008], { cap: 1 });
      s.tube(curve([[x * 0.32, 0.93, 0.13], [x * 0.21, 0.985, 0.13], [x * 0.09, 0.95, 0.12]], 2), [0.008, 0.015, 0.016, 0.015, 0.008], { cap: 1 });
      s.tube(curve([[x * 0.46, 0.27, 0.13], [x * 0.52, 0.2, 0.12], [x * 0.51, 0.11, 0.1]], 2), [0.007, 0.013, 0.014, 0.013, 0.007], { cap: 1 });
    }
    s.tube(curve([[-0.27, 0.48, 0.31], [-0.17, 0.55, 0.34], [-0.04, 0.545, 0.35]], 2), [0.008, 0.015, 0.016, 0.015, 0.008], { cap: 1 });
  }
  bend(s, from, (y) => [NODE.d, NODE.e, soft(0.05, 0.8, y)]);
  b.shape(s, near ? 16 : 7);

  const c = new Shape(1);
  // The tenant. (Its own nest is a hollow above her brow.)
  c.on(NODE.f).ink(INK.prop, 0.15).blob({ at: [0, 0.055, -0.01], r: [0.074, 0.066, 0.094], rot: [-0.2, 0, 0], rings: near ? 7 : 4 });
  c.tube([[0, 0.055, -0.07], [0, 0.07, -0.165]], [0.045, 0.016], { flat: 0.45, ref: [1, 0, 0], cap: 1 });
  if (near) {
    for (const x of [-1, 1]) c.ink(INK.prop2, 0.15).blob({ at: [x * 0.064, 0.062, -0.025], r: [0.02, 0.043, 0.076], rot: [-0.3, x * 0.16, 0], rings: 5 });
    c.ink(INK.sole, 0.1).blob({ at: [0, 0.045, 0.045], r: [0.047, 0.043, 0.042], rings: 5 });
  }
  c.on(NODE.g).ink(INK.prop, 0.15).blob({ at: [0, 0.03, 0.006], r: [0.054, 0.05, 0.053], rings: near ? 7 : 4 });
  c.ink(INK.shoe, 0.4).tube([[0, 0.026, 0.05], [0, 0.021, 0.087]], [0.0145, 0.003], { cap: 1 });
  if (near) for (const x of [-1, 1]) {
    c.ink(INK.line, 0.95).blob({ at: [x * 0.03, 0.041, 0.043], r: [0.0098, 0.0112, 0.007], rings: 4 });
    c.ink(INK.light, 0.4).blob({ at: [x * 0.0285 - 0.003, 0.0455, 0.0488], r: [0.0031, 0.0031, 0.002], rings: 3 });
  }
  // Earrings like dinner plates, to be seen from in front.
  for (const [node, x] of [[NODE.b, 1], [NODE.c, -1]] as const) c.on(node).ink(INK.shoe, 0.8).blob({ at: [x * 0.026, -0.066, 0.012], r: [0.058, 0.06, 0.02], rot: [0, x * 0.35, 0], rings: near ? 6 : 4 });
  // A belt to match.
  c.on(NODE.hips, NODE.chest, chestAt(0.6)).ink(INK.shoe, 0.5).tube(curve(Array.from({ length: 9 }, (_, i) => onBody(HAIR_GIRTH, 0.6, PI + (i / 8) * 2 * PI, 0.002)), near ? 3 : 1), 0.02, { flat: 0.55, ref: [0, 1, 0], cap: 0 });
  b.shape(c, near ? 9 : 5);
  return b.build(instances);
}
const HAIR_GIRTH: Girth = { body: [0.9, 0.84, 0.98, 0.9], belly: 0.0 };

function hair(o: ActorOptions): Style {
  const look = baseLook();
  look.ink = {
    skin: 0x8a5232, palm: 0xb9744c, hair: 0x4a1f3d, hat2: 0x8a4573, top: 0x8f7cf0, top2: 0x8f7cf0, bottom: 0x8f7cf0, shoe: 0xeab23a, sole: 0xe8ecf6, prop: 0xa3adca, prop2: 0x6d779c, line: 0x1a0f16, mouth: 0xcf5b60, light: 0xffffff,
  };
  look.body = [...HAIR_GIRTH.body];
  look.belly = HAIR_GIRTH.belly;
  look.head = [0.95, 1.0, 0.97, -0.25];
  look.skirt = [0.3, 0.13, 'top'];
  look.socks = 0;
  look.eyes = [0.112, 0.4, -0.07, 0];
  look.paint = [0, 0, 0, 1];
  look.nose = 0.7;
  look.ears = 0;
  look.odd = [0, 0, 0.9, 0.55];
  Object.assign(look.build, { scale: 1.02 * (o.scale ?? 1), legs: 0.12, trunk: 0.0, armR: 0.034, legR: 0.043, sleeve: 1.36, sleeveCut: 0.34, trouserCut: 0, handSize: 1.04, shoeSize: 1.05 });
  const cloud = new Dangle(8.2, 0.2, 0.2, 0.3);
  const rings = new Dangle(12, 0.14, 0.15, 0.06);
  const bird = new Bob(14, 0.35);
  let peek = 0;
  let turn = 0;
  let turnTo = 0;
  let next = 0;
  return {
    model: MODELS.crowd2,
    look,
    mood: 'happy',
    moodK: 0.6,
    gait: { bounce: 0.5, sway: 1, stoop: -0.03 },
    seed: 0.685,
    crown: HY + 0.52,
    over: 0.62,
    shade: 0.42,
    own: {
      idle(p, a, c) {
        GESTURES.idle(p, a, c);
        // Is it all still there? It is.
        const u = c.clock % 10.5;
        const k = ease((u - 6) / 0.5) * (1 - ease((u - 9) / 0.5));
        if (k <= 0) return;
        const pat = max(0, sin(u * 9));
        for (let i = 0; i < 14; i++) p[a + P.lx + i] += (PAT[i] - (i === 0 ? 0.035 * pat : 0) - p[a + P.lx + i]) * k;
        p[a + P.lookX] = mix(p[a + P.lookX], 0.5, k);
        p[a + P.lookY] = mix(p[a + P.lookY], 0.7, k);
        p[a + P.headRoll] -= 0.07 * k;
        p[a + P.curve] = max(p[a + P.curve], 0.8 * k);
      },
    },
    tweak(p) {
      // Whatever she holds up goes round the hair: what goes into it is not seen again.
      for (const h of [P.lx, P.rx]) {
        const k = ease((p[h + 1] - 1.2) / 0.15) * ease((p[h] - 0.15) / 0.12);
        if (k <= 0) continue;
        p[h] = mix(p[h], max(0.58, p[h] + 0.14), k);
        p[h + 1] = mix(p[h + 1], 1.25 + 0.4 * (p[h + 1] - 1.25), k);
        p[h + 2] = mix(p[h + 2], max(0.3, p[h + 2]), k);
      }
    },
    dress(out, h: Human, pl: Player, dt, cut) {
      const r = h.row, s = pl.stand, k = 1 / h.size, t = pl.cue.clock;
      // The bottom goes where she goes. The rest hears about it later.
      nodePoint(NODE.head, 0, HY + 0.62, -0.06, at);
      cloud.step(at.x, at.y, at.z, s, dt, cut);
      const { l, u, f } = cloud;
      const wild = pl.gesture === 'float' || pl.gesture === 'hang' ? 0.06 : 0;
      const squash = max(-0.25, min(0.3, u * k * 1.3)) + 0.014 * sin(t * 1.6);
      attach(NODE.d, NODE.head, 0, HY, 0, 0, 0, 0);
      setNode(NODE.e, l * k * 0.8 + wild * sin(t * 1.9), squash * 0.35, f * k * 0.8 + wild * cos(t * 1.5), 0, f * k * 0.7, -l * k * 0.7);
      stretchNode(NODE.e, 1 - squash * 0.35, 1 + squash * 0.5, 1 - squash * 0.35);
      hangNode(NODE.e, NODE.d);
      writeNode(out, r, NODE.d);
      writeNode(out, r, NODE.e);
      // The bird looks out, and ducks when it gets windy.
      const windy = min(1, pl.v / 5 + abs(l) * 3 + (pl.gesture === 'cheer' || pl.gesture === 'jump' || pl.gesture === 'panic' ? 0.7 : 0));
      peek = bird.step(-0.07 * windy + 0.012 * max(0, sin(t * 2.3)) - 0.01, dt);
      if (t > next) {
        // Birds do not turn their heads, they have turned them.
        next = t + 0.5 + 1.7 * abs(sin(t * 12.9));
        turnTo = pl.heed > 0.4 && sin(t * 7.7) > -0.2 ? max(-1.2, min(1.2, pl.yaw)) : 1.3 * sin(t * 5.3);
      }
      turn += (turnTo - turn) * min(1, dt * 22);
      attach(NODE.f, NODE.e, 0.135, 0.5 + peek, 0.33, 0.35, 0.02, -0.06);
      writeNode(out, r, NODE.f);
      attach(NODE.g, NODE.f, 0, 0.095, 0.05, turn - 0.35, 0.1 * sin(t * 0.9), 0.25 * sin(turnTo * 9));
      writeNode(out, r, NODE.g);
      nodePoint(NODE.head, 0, HY - 0.12, 0, at);
      rings.step(at.x, at.y, at.z, s, dt, cut);
      for (let x = -1; x < 2; x += 2) {
        const node = x > 0 ? NODE.b : NODE.c;
        attach(node, NODE.head, x * 0.262, HY - 0.13, 0.05, 0, -rings.f * k * 8, rings.l * k * 8 - h.pose[P.headRoll]);
        writeNode(out, r, node);
      }
    },
  };
}

/** The hand that pats it (as `BRIM`). */
const PAT = [0.6, 1.16, 0.1, 0, -0.1, -0.3, 1.5, 0.3, 0.1, 0.16, 0.4, 1, 0.12, 0.3];

// ---------------------------------------------------------------------------------------------
// The man with the hat: new. The label is still on it. He may take it back.

const HAT_AT = HY + 0.13;
function hatBuild(near: boolean, instances: number) {
  const b = new PuppetGeometryBuilder();
  folk(b, near);
  const s = new Shape(1).on(NODE.d).ink(INK.hat, 0.35);
  s.lathe(near ? [[0.286, -0.012], [0.29, 0.06], [0.288, 0.13], [0.262, 0.205], [0.2, 0.262], [0.11, 0.29], [0, 0.297]] : [[0.288, -0.01], [0.285, 0.14], [0.2, 0.26], [0, 0.297]], { sz: 1.02 });
  s.ink(INK.hat2, 0.4).lathe([[0.289, 0.008], [0.2985, 0.012], [0.2985, 0.07], [0.289, 0.076]], { sz: 1.02 });
  s.ink(INK.hat, 0.35);
  const from = s.mark;
  s.lathe([[0.27, -0.018], [0.36, -0.02], [0.415, -0.006], [0.424, 0.008], [0.41, 0.016], [0.35, 0.002], [0.27, 0.004]], { sz: 0.94 });
  // Curled up at the sides, as a bowler is.
  for (let i = from; i < s.rings.length; i++) {
    const r = s.rings[i];
    const R = hypot(r.ux, r.uy, r.uz) / 0.94;
    r.wave = { x: 0, y: 1, z: 0, at: (f) => sin(f) ** 2, k: 0.055 * max(0, (R - 0.28) / 0.14) ** 1.4 };
  }
  if (near) s.ink(INK.hat2, 0.4).blob({ at: [0.292, 0.042, 0.02], r: [0.016, 0.03, 0.03], rings: 5 });
  b.shape(s, near ? 22 : 9);

  const c = new Shape(1);
  // Short at the sides.
  c.on(NODE.head).ink(INK.hair, 0.2).tube(
    [[0.27, HY + 0.07, 0.07], [0.29, HY + 0.02, -0.04], [0.2, HY + 0.0, -0.215], [0, HY - 0.01, -0.285], [-0.2, HY + 0.0, -0.215], [-0.29, HY + 0.02, -0.04], [-0.27, HY + 0.07, 0.07]],
    [0.02, 0.055, 0.075, 0.08, 0.075, 0.055, 0.02], { ref: [0, 1, 0], flat: 0.5, cap: near ? 2 : 1 });
  // The moustache he had before the hat: a wave from the middle, and up at the ends.
  c.on(NODE.g).ink(INK.hair, 0.35);
  const m = (x: number) => (near ? across(HAT_HEAD, [[x * 0.02, -0.285], [x * 0.17, -0.3], [x * 0.36, -0.385], [x * 0.55, -0.335], [x * 0.66, -0.22]], 0.022, 2) : across(HAT_HEAD, [[x * 0.05, -0.29], [x * 0.36, -0.385], [x * 0.64, -0.24]], 0.022, 1));
  for (const x of [-1, 1]) c.tube(m(x), near ? along([0.028, 0.041, 0.039, 0.024, 0.008], 2) : [0.036, 0.04, 0.012], { cap: near ? 2 : 1, flat: 0.8, ref: [0, 1, 0.2] });
  c.on(NODE.head).ink(INK.palm, 0.3).blob({ at: onSkull(HAT_HEAD, 0, -0.17, 0.018), r: [0.049, 0.042, 0.042], rings: near ? 8 : 4 });
  // A bow tie, tied by somebody who knows how.
  c.on(NODE.chest).ink(INK.prop, 0.35);
  for (const x of [-1, 1]) c.tube([[x * 0.012, 0.862, 0.176], [x * 0.052, 0.868, 0.178], [x * 0.092, 0.872, 0.16]], [0.018, 0.034, 0.047], { flat: 0.42, ref: [0, 1, 0], cap: near ? 1 : 0 });
  c.blob({ at: [0, 0.863, 0.184], r: [0.022, 0.024, 0.02], rings: near ? 5 : 4 });
  // The label: string, card, and what it says.
  c.on(NODE.e).ink(INK.sole, 0.1).tube([[0, 0.0, 0], [0, -0.052, 0]], 0.0042, { cap: 0 });
  c.ink(INK.sole, 0.05).slab([0, -0.108, 0], [0.105, 0.118, 0.008]);
  if (near) {
    c.ink(INK.mouth, 0.1).slab([0.004, -0.092, 0], [0.066, 0.013, 0.0098]);
    c.slab([-0.006, -0.12, 0], [0.046, 0.013, 0.0098]);
    c.ink(INK.line, 0.1).slab([0.0, -0.144, 0], [0.07, 0.006, 0.0094]);
  }
  // A handkerchief like the tie.
  if (near) c.on(NODE.chest).ink(INK.prop, 0.2).tube([onBody(HAT_GIRTH, 0.765, 0.62, 0.004), onBody(HAT_GIRTH, 0.8, 0.6, 0.008)], [0.026, 0.012], { flat: 0.35, ref: [1, 0, 0], cap: 1 });
  b.shape(c, near ? 10 : 6);
  return b.build(instances);
}
const HAT_HEAD: [number, number, number, number] = [0.98, 1.03, 0.99, 0.1];
const HAT_GIRTH: Girth = { body: [1.04, 1.02, 0.94, 0.92], belly: 0.02 };

function hat(o: ActorOptions): Style {
  const look = baseLook();
  look.ink = {
    skin: 0xb97a4c, palm: 0xa1643b, hair: 0x33201a, hat: 0x6a3a2a, hat2: 0x1d1a2c, top: 0x4a5a9a, top2: 0xfffaf0, bottom: 0x3e4a82, bottom2: 0x5c6cab, shoe: 0x3a2620, sole: 0xfff6e4, prop: 0x19b8aa, line: 0x1a1016, mouth: 0xd23a48, light: 0xffffff,
  };
  look.shine = { shoe: 0.6, hat: 0.15 };
  look.body = [...HAT_GIRTH.body];
  look.belly = HAT_GIRTH.belly;
  look.head = [...HAT_HEAD];
  look.prints = [PRINT.jacket, 1, PRINT.pinstripe, 0.9];
  look.eyes = [0.098, 0.41, -0.005, 0];
  look.nose = 0.02;
  look.ears = 1.1;
  look.odd = [0, 0, 1.05, 0.5];
  Object.assign(look.build, { scale: 1.07 * (o.scale ?? 1), legs: 0.05, trunk: 0.05, armR: 0.037, legR: 0.047, sleeve: 1.38, sleeveCut: 0.9, trouserCut: 0.9, handSize: 1.08, shoeSize: 1.06 });
  const up = new Bob(17, 0.35);
  const label = new Dangle(9.5, 0.1, 0.25, 0.12);
  let doff = 0;
  return {
    model: MODELS.crowd3,
    look,
    mood: 'smug',
    moodK: 0.45,
    lids: 0.12,
    gait: { bounce: 0.35, sway: 0.5, stoop: -0.06 },
    seed: 0.36,
    crown: HAT_AT + 0.27,
    own: {
      idle(p, a, c) {
        GESTURES.idle(p, a, c);
        p[a + P.chePitch] -= 0.05;
        // Is it straight? It is straight.
        const u = c.clock % 9.5;
        const k = ease((u - 6.6) / 0.4) * (1 - ease((u - 8.1) / 0.45));
        if (k <= 0) return;
        const j = 0.012 * sin(u * 16) * k;
        lift(p, a, k, j);
        p[a + P.lookY] = 0.75 * k;
        p[a + P.headPitch] -= 0.05 * k;
      },
      wave(p, a, c) {
        // It is not for waving, it is for raising.
        const u = c.t % 2.6;
        const k = ease(u / 0.3) * (1 - ease((u - 2.1) / 0.35));
        doff = ease((u - 0.3) / 0.25) * (1 - ease((u - 1.6) / 0.3));
        GESTURES.idle(p, a, c);
        lift(p, a, k, 0.2 * doff);
        p[a + P.hipPitch] += 0.1 * doff;
        p[a + P.headPitch] += 0.06 * doff;
        mood(p, a, 'happy');
      },
    },
    tweak(_p, _h, pl) {
      if (pl.gesture !== 'wave') doff = 0;
    },
    dress(out, h: Human, pl: Player, dt, cut) {
      const r = h.row, s = pl.stand, k = 1 / h.size, { pose } = h;
      const y = up.step(0.07 * max(0, pose[P.pop] - 0.3) + 0.2 * doff, dt);
      attach(NODE.d, NODE.head, -0.05 * doff, (HAT_AT + max(-0.006, y)) * HAT_HEAD[1], -0.012, 0, -0.06 - 0.25 * doff, 0.03 - 0.2 * doff);
      writeNode(out, r, NODE.d);
      nodePoint(NODE.d, 0.372, -0.0, 0.11, at);
      label.step(at.x, at.y, at.z, s, dt, cut);
      attach(NODE.e, NODE.d, 0.372, 0.018, 0.12, 0.35, -label.f * k * 7, label.l * k * 7 + 0.05 * sin(pl.cue.clock * 1.3) - 0.12);
      writeNode(out, r, NODE.e);
      // It goes along with what he says.
      const open = pose[P.open];
      attach(NODE.g, NODE.head, 0, 0.012 * open, 0.004 * open, 0, 0, 0.03 * sin(pl.cue.clock * 7) * min(1, open * 3));
      writeNode(out, r, NODE.g);
    },
  };
}
/** The right hand at the brim, and as much higher as the hat is. */
function lift(p: Float32Array, a: number, k: number, up: number): void {
  for (let i = 0; i < 14; i++) p[a + P.rx + i] += (BRIM[i] + (i === 1 ? up : 0) - p[a + P.rx + i]) * k;
}
/** That hand (x, y, z; yaw, pitch, roll, twist; spread, index, curl, thumb; size; bow, drop). */
const BRIM = [0.375, 1.3, 0.13, 0, -0.1, -0.5, 1.2, 0.1, 0.45, 0.55, 0.6, 1, 0.1, 0.2];

// ---------------------------------------------------------------------------------------------
// The fan. The foam hand came with the ticket. There was no ticket.

function fanBuild(near: boolean, instances: number) {
  const b = new PuppetGeometryBuilder();
  folk(b, near);
  const s = new Shape(1).on(NODE.head).ink(INK.hair, 0.25);
  cap(s, { fat: 0.04, tilt: -0.55, from: -0.12, rings: near ? 8 : 5, hem: (a) => 0.05 * cos(a * 5 + 0.7) * front(a, 1.3) - 0.03 });
  // A mop: every lock for itself.
  const locks: [V3, V3, number][] = [
    [[0.02, 0.24, 0.1], [-0.17, 0.2, 0.27], 0.085], [[0.05, 0.25, 0.1], [0.08, 0.18, 0.295], 0.085], [[0.1, 0.23, 0.06], [0.27, 0.1, 0.19], 0.085],
    [[0.02, 0.27, -0.02], [-0.1, 0.42, 0.06], 0.08], [[0.06, 0.27, -0.02], [0.2, 0.4, 0.02], 0.08], [[-0.12, 0.2, -0.04], [-0.34, 0.2, 0.0], 0.085], [[0.16, 0.18, -0.06], [0.36, 0.12, -0.05], 0.085], [[0, 0.2, -0.12], [0.02, 0.36, -0.22], 0.09],
  ];
  for (const [p, q, r] of near ? locks : locks.slice(0, 6)) s.tube([[p[0], HY + p[1], p[2]], [(p[0] + q[0]) / 2, HY + (p[1] + q[1]) / 2 + 0.045, (p[2] + q[2]) / 2 + 0.02], [q[0], HY + q[1], q[2]]], [r, r * 0.86, r * 0.2], { cap: near ? 2 : 1 });
  b.shape(s, near ? 11 : 6);

  const c = new Shape(1);
  // Paint, applied with feeling.
  if (near) for (const x of [-1, 1]) for (const y of [-0.13, -0.27]) c.on(NODE.head).ink(x < 0 ? INK.prop : INK.prop2, 0.15).tube(across(FAN_HEAD, [[x * 0.5, y - 0.035], [x * 0.72, y], [x * 0.96, y + 0.012]], 0.0015, 2), [0.011, 0.016, 0.017, 0.016, 0.012], { flat: 0.3, ref: [0, 1, 0], cap: 1 });
  c.on(NODE.head).ink(INK.palm, 0.3).blob({ at: onSkull(FAN_HEAD, 0, -0.1, 0.012), r: [0.042, 0.035, 0.035], rings: near ? 7 : 4 });
  // The scarf, in both colours of the logo.
  c.on(NODE.chest).ink(INK.prop, 0.05).torus([0, 0.9, 0.006], 0.152, 0.058, { axis: [0, 1, -0.14], steps: near ? 16 : 8 });
  const tail = (node: number, x: number, z: number, long: number, bits: number) => {
    for (let i = 0; i < bits; i++) {
      const y0 = -(long * i) / bits, y1 = -(long * (i + 1)) / bits;
      c.on(node).ink(i % 2 ? INK.prop2 : INK.prop, 0.05).tube([[x, y0, z], [x, y1, z + 0.004]], 0.05, { flat: 0.34, ref: [1, 0, 0], cap: 0 });
    }
    if (near) for (let i = -2; i <= 2; i++) c.ink(i % 2 ? INK.prop2 : INK.prop, 0.05).tube([[x + i * 0.02, -long + 0.005, z], [x + i * 0.0225, -long - 0.045, z + 0.004]], 0.0075, { cap: 0 });
  };
  tail(NODE.a, 0.062, 0.012, 0.33, near ? 5 : 3);
  tail(NODE.b, -0.05, 0, 0.24, near ? 4 : 2);
  // Across the shirt, in his own hand: ?
  if (near) {
    const on = (x: number, y: number) => onBody(FAN_GIRTH, y, x / 0.2, 0.004);
    c.on(NODE.hips, NODE.chest, 0.7).ink(INK.prop2, 0.1).tube(curve([on(-0.045, 0.655), on(-0.02, 0.69), on(0.03, 0.688), on(0.036, 0.65), on(0.004, 0.622), on(0.0, 0.596)], 2), 0.0125, { flat: 0.4, ref: [0, 0, 1], cap: 1 });
    c.blob({ at: on(0, 0.562), r: [0.0145, 0.0145, 0.006], rings: 4 });
  }
  b.shape(c, near ? 10 : 6);

  // The hand: number one, and so are you.
  const h = new Shape(1).on(NODE.f).ink(INK.prop, 0.04);
  h.blob({ at: [0, 0.21, 0], r: [0.165, 0.175, 0.072], rings: near ? 9 : 5, e: 2.7, ev: 2.5 });
  h.tube([[-0.045, 0.3, 0], [-0.045, 0.6, 0]], [0.066, 0.062], { flat: 0.86, ref: [1, 0, 0], cap: near ? 4 : 2 });
  h.tube([[0.1, 0.17, 0.005], [0.185, 0.24, 0.01], [0.21, 0.335, 0.01]], [0.055, 0.056, 0.05], { flat: 0.95, ref: [0, 0, 1], cap: near ? 3 : 1 });
  for (const x of near ? [0.028, 0.09] : [0.06]) h.tube([[x, 0.31, 0.02], [x, 0.345, 0.02]], near ? [0.044, 0.044] : [0.07, 0.07], { flat: 1.3, ref: [1, 0, 0], cap: near ? 3 : 1 });
  h.lathe([[0.082, -0.03], [0.092, -0.024], [0.09, 0.07], [0.08, 0.09]], { sz: 0.78 });
  if (near) {
    h.ink(INK.sole, 0.08).tube(curve([[-0.068, 0.245, 0.071], [-0.04, 0.288, 0.0745], [0.022, 0.288, 0.0765], [0.036, 0.24, 0.0755], [-0.002, 0.202, 0.0755], [-0.006, 0.168, 0.0735]], 3), 0.0165, { flat: 0.35, ref: [0, 0, 1], cap: 2 });
    h.blob({ at: [-0.006, 0.12, 0.069], r: [0.0195, 0.0195, 0.009], rings: 5 });
  }
  b.shape(h, near ? 14 : 7);
  return b.build(instances);
}
const FAN_HEAD: [number, number, number, number] = [1.03, 1.02, 1.0, 0.15];
const FAN_GIRTH: Girth = { body: [1.02, 0.98, 0.98, 0.9], belly: 0.012 };

function fan(o: ActorOptions): Style {
  const look = baseLook();
  look.ink = {
    skin: 0xe9ae7c, palm: 0xcf8a58, hair: 0xf0b43c, top: 0xfbf8f2, top2: 0xfbf8f2, bottom: 0x3f5f9c, bottom2: 0x88a8cd, shoe: 0xfbf8f2, sole: 0xffffff, prop: 0x17b8a8, prop2: 0xf2922a, line: 0x26161a, mouth: 0xc93a44, light: 0xffffff,
  };
  look.body = [...FAN_GIRTH.body];
  look.belly = FAN_GIRTH.belly;
  look.head = [...FAN_HEAD];
  look.socks = 0.22;
  look.eyes = [0.108, 0.42, 0.0, 0];
  look.nose = 0.02;
  look.ears = 1.05;
  look.odd = [0, 0, 1.15, 0.12];
  Object.assign(look.build, { scale: 1.0 * (o.scale ?? 1), legs: 0.05, trunk: 0.02, armR: 0.037, legR: 0.049, sleeve: 1.45, sleeveCut: 0.36, trouserCut: 0.62, trouser: 1.46, handSize: 1.05, shoeSize: 1.16 });
  const scarf = new Dangle(8, 0.22, 0.45, 0.24);
  const foam = new Dangle(11, 0.18, 0.2, 0.16);
  return {
    model: MODELS.crowd4,
    look,
    mood: 'joy',
    moodK: 0.75,
    gait: { bounce: 1, sway: 0.4, stoop: 0.04 },
    seed: 0.82,
    own: {
      idle(p, a, c) {
        // Standing still is for other people's fans.
        const s = sin(c.clock * 5.4);
        p[a + P.y] += 0.03 * max(0, s);
        p[a + P.squash] += 0.018 * s;
        p[a + P.swayX] += 0.03 * sin(c.clock * 2.7);
        number1(p, c.clock, 1);
        p[a + P.headRoll] += 0.06 * sin(c.clock * 2.7);
      },
      talk(p, a, c) {
        GESTURES.talk(p, a, c);
        number1(p, c.clock, 0.8);
      },
    },
    habit: (p, _h, pl) => number1(p, pl.cue.clock, 0.45),
    dress(out, h: Human, pl: Player, dt, cut) {
      const r = h.row, s = pl.stand, k = 1 / h.size;
      nodePoint(NODE.chest, 0, 0.6, 0.2, at);
      scarf.step(at.x, at.y, at.z, s, dt, cut);
      const lean = -0.1 - scarf.f * k * 1.7 - 0.12 * h.pose[P.hipPitch], swing = scarf.l * k * 1.7;
      attach(NODE.a, NODE.chest, 0.05, 0.885, 0.19, 0, lean, swing + 0.07);
      attach(NODE.b, NODE.chest, -0.045, 0.885, 0.197, 0, lean, swing - 0.05);
      writeNode(out, r, NODE.a);
      writeNode(out, r, NODE.b);
      // Foam: it arrives a moment after the hand that is in it.
      nodePoint(NODE.handL, 0, 0.45, 0, at);
      foam.step(at.x, at.y, at.z, s, dt, cut);
      inHand(NODE.f, false, 0, 0.0, 0.01, 0, 0.35 * foam.f * k, -0.9 * foam.l * k, 1.08);
      writeNode(out, r, NODE.f);
    },
  };
}
/** The left arm is up with it, more or less. */
function number1(p: Float32Array, clock: number, k: number): void {
  const w = sin(clock * 5.4) * k;
  hold(p, false, 0.42 + 0.05 * w, 0.72 + 0.42 * k, 0.12, 0.05, 0.1, 0.2 + 0.24 * w, 0.02, 0.5, 0.5);
}

// ---------------------------------------------------------------------------------------------
// The man on principle. Arms folded since 1974; the eyebrows do the talking.

function principleBuild(near: boolean, instances: number) {
  const b = new PuppetGeometryBuilder();
  // (The skirt is the cardigan's: it was knitted to last, and a little long.)
  folk(b, near, true);
  const s = new Shape(1).on(NODE.head).ink(INK.hair, 0.05);
  // What is left, kept at the sides.
  s.tube(
    near ? curve([[0.258, HY + 0.05, 0.085], [0.302, HY + 0.035, -0.03], [0.215, HY - 0.005, -0.215], [0, HY - 0.03, -0.29], [-0.215, HY - 0.005, -0.215], [-0.302, HY + 0.035, -0.03], [-0.258, HY + 0.05, 0.085]], 2) : [[0.26, HY + 0.05, 0.08], [0.3, HY + 0.03, -0.05], [0, HY - 0.03, -0.29], [-0.3, HY + 0.03, -0.05], [-0.26, HY + 0.05, 0.08]],
    near ? along([0.025, 0.082, 0.082, 0.07, 0.082, 0.082, 0.025], 2) : [0.03, 0.085, 0.075, 0.085, 0.03], { ref: [0, 1, 0], flat: 0.62, cap: near ? 2 : 1 });
  if (near) for (const x of [-1, 1]) for (const [y, z, dy] of [[0.09, -0.02, 0.05], [0.03, -0.09, 0.0], [-0.03, -0.02, -0.045]]) s.tube([[x * 0.3, HY + y, z], [x * 0.37, HY + y + dy, z - 0.035]], [0.045, 0.008], { cap: 1 });
  // Thought has been here.
  if (near) {
    s.ink(INK.palm, 0.1);
    for (const [y, w] of [[0.62, 0.34], [0.76, 0.24]]) s.tube(across(MAN_HEAD, [[-w, y - 0.02], [0, y + 0.02], [w, y - 0.02]], -0.0025, 3), 0.0062, { cap: 1 });
  }
  s.ink(INK.palm, 0.3).blob({ at: onSkull(MAN_HEAD, 0, -0.1, 0.024), r: [0.056, 0.05, 0.053], rings: near ? 9 : 5 });
  // Eyebrows, on nodes of their own: each four locks thick.
  for (const [node, x] of [[NODE.d, 1], [NODE.e, -1]] as const) {
    s.on(node).ink(INK.hat2, 0.05);
    s.tube([[x * -0.055, -0.012, 0.004], [x * 0.0, 0.006, 0.014], [x * 0.062, -0.008, 0.0]], [0.026, 0.035, 0.016], { flat: 0.8, ref: [0, 1, 0], cap: near ? 2 : 1 });
    if (near) for (const [px, dx, dy] of [[-0.045, -0.012, 0.03], [-0.012, 0.012, 0.037], [0.024, 0.026, 0.03], [0.05, 0.034, 0.012]]) s.tube([[x * px, 0.004, 0.012], [x * (px + dx), dy, 0.034]], [0.018, 0.003], { cap: 1 });
  }
  b.shape(s, near ? 11 : 6);

  const c = new Shape(1);
  // Shirt collar, tie: the dark red one.
  c.on(NODE.chest).ink(INK.top2, 0.1);
  for (const x of [-1, 1]) c.tube([[x * 0.014, 0.838, 0.178], [x * 0.06, 0.875, 0.158], [x * 0.105, 0.908, 0.105]], [0.01, 0.028, 0.026], { flat: 0.35, ref: [1, x * 0.6, 0.1], cap: 1 });
  c.on(NODE.hips, NODE.chest, 0.85).ink(INK.prop, 0.25).tube([onBody(MAN_GIRTH, 0.855, 0, 0.018), onBody(MAN_GIRTH, 0.78, 0, 0.012), onBody(MAN_GIRTH, 0.69, 0, 0.012), onBody(MAN_GIRTH, 0.655, 0, 0.012)], [0.017, 0.027, 0.036, 0.006], { flat: 0.34, ref: [1, 0, 0], cap: 1 });
  c.on(NODE.chest).blob({ at: onBody(MAN_GIRTH, 0.868, 0, 0.02), r: [0.025, 0.02, 0.018], rings: 4 });
  if (near) {
    // Leather buttons.
    for (const y of [0.605, 0.54, 0.475]) c.on(NODE.hips, NODE.chest, chestAt(y)).ink(INK.shoe, 0.5).blob({ at: onBody(MAN_GIRTH, y, 0.07, 0.006), r: [0.0165, 0.0165, 0.009], rot: facing(onBody(MAN_GIRTH, y, 0.07, 1)), rings: 4 });
  }
  b.shape(c, near ? 9 : 5);
  return b.build(instances);
}
const MAN_HEAD: [number, number, number, number] = [1.02, 1.04, 1.02, 0.35];
const MAN_GIRTH: Girth = { body: [0.98, 1.12, 1.04, 0.98], belly: 0.034 };

function principle(o: ActorOptions): Style {
  const look = baseLook();
  look.ink = {
    skin: 0xffc7a6, palm: 0xee9c7c, hair: 0xd3d8e2, hat2: 0xf4f5fa, top: 0x7c8a42, top2: 0xfffdf6, bottom: 0x6b5a4c, bottom2: 0x5b6a30, shoe: 0x6a4028, sole: 0xeadfca, prop: 0x8a2f3a, line: 0x2a181a, mouth: 0xc65a55, light: 0xffffff,
  };
  look.body = [...MAN_GIRTH.body];
  look.belly = MAN_GIRTH.belly;
  look.head = [...MAN_HEAD];
  look.skirt = [0.14, 0.004, 'top'];
  look.prints = [PRINT.jacket, 1, 0, 1];
  look.eyes = [0.086, 0.38, 0.0, 0];
  look.nose = 0.02;
  look.ears = 1.35;
  // His own are the bushy ones.
  look.odd = [0, 0, 0, 0];
  Object.assign(look.build, { scale: 1.02 * (o.scale ?? 1), legs: -0.03, trunk: 0.03, armR: 0.037, legR: 0.046, sleeve: 1.42, sleeveCut: 0.9, trouserCut: 0.92, trouser: 1.42, handSize: 1.1, shoeSize: 1.08 });
  return {
    model: MODELS.crowd5,
    look,
    mood: 'unimpressed',
    moodK: 0.85,
    lids: 0.2,
    gait: { bounce: 0.1, sway: 0.35, stoop: 0.13 },
    seed: 0.13,
    own: {
      idle(p, a, c) {
        folded(p);
        p[a + P.hipY] += 0.004 * sin(c.clock * 1.5);
        p[a + P.headYaw] += 0.16 * drift(c.clock * 0.6, 0.4);
        // One eyebrow at a time.
        const u = c.clock % 6;
        p[a + P.browH] += 0.9 * ease((u - 3.6) / 0.2) * (1 - ease((u - 4.8) / 0.3));
        // The foot has something to say as well.
        if (u > 1 && u < 2.8) p[a + P.frPitch] -= 0.26 * max(0, sin(u * 11));
      },
      talk(p, a, c) {
        folded(p);
        // Out comes one hand, to count on. Then it goes back.
        const u = c.clock % 4.4;
        const k = ease((u - 0.9) / 0.35) * (1 - ease((u - 3.1) / 0.4));
        const beat = sin(c.clock * 8);
        const h = a + P.rx;
        for (let i = 0; i < 14; i++) p[h + i] += (POINT[i] + (i === 1 ? 0.03 * beat : i === 4 ? 0.16 * beat : 0) - p[h + i]) * k;
        p[a + P.headPitch] += 0.05 * beat * k;
        p[a + P.browA] -= 0.3 * k;
      },
      think(p, a, c) {
        folded(p);
        GESTURES.think(p, a, c);
        p[a + P.headPitch] += 0.08;
      },
    },
    dress(out, h: Human, pl: Player) {
      const { pose, row } = h;
      const lid = 0.02 * pose[P.lidU];
      const t = pl.cue.clock % 6;
      for (let x = -1; x < 2; x += 2) {
        const node = x > 0 ? NODE.d : NODE.e;
        // Up, and together: the left one is the sceptic.
        const alone = x > 0 && pl.gesture === 'idle' && t > 3.6 && t < 5 ? 0.012 : 0;
        const high = 0.026 * max(-1, min(1.4, pose[P.browH])) - lid + alone;
        const p = onBrow(x * 0.335, 0.235 + high * 3);
        attach(node, NODE.head, p[0], p[1], p[2], x * 0.36, -0.2, x * (0.1 - 0.42 * pose[P.browA]));
        writeNode(out, row, node);
      }
    },
  };
}
/** The hand he counts on (as `BRIM`). */
const POINT = [0.27, 0.98, 0.3, 0, 0.35, 0.05, 0.9, 0, 0, 0.95, 0.6, 1.08, 0.04, 0.8];
const brow: [number, number, number] = [0, 0, 0];
/** Where an eyebrow is, on his forehead. (`onSkull`, without making anything.) */
function onBrow(yaw: number, pitch: number): [number, number, number] {
  const c = cos(pitch);
  brow[0] = sin(yaw) * c * (REST.headW + 0.012) * MAN_HEAD[0];
  brow[1] = (HY + sin(pitch) * REST.headH) * MAN_HEAD[1];
  brow[2] = cos(yaw) * c * (REST.headD + 0.016) * MAN_HEAD[2];
  return brow;
}
/** Folded: the right hand under the left arm, the left one over the right. */
function folded(p: Float32Array): void {
  hold(p, true, -0.015, 0.715, 0.205, 1.55, 1.5, -1.42, 0.12, 0.6, 0.3);
  hold(p, false, -0.03, 0.675, 0.262, 1.55, 1.5, -1.5, 0.12, 0.65, 0.3);
  for (const h of [P.lx, P.rx]) {
    p[h + 7] = 0;
    p[h + 10] = 0.35;
    p[h + 11] = 0.93;
  }
  p[P.chePitch] -= 0.05;
}

// ---------------------------------------------------------------------------------------------
// The large man. He does not fit. He has never fitted.

function largeBuild(near: boolean, instances: number) {
  const b = new PuppetGeometryBuilder();
  folk(b, near);
  const s = new Shape(1);
  // A nose to go with the rest, and all the hair there is.
  s.on(NODE.head).ink(INK.palm, 0.3).blob({ at: onSkull(BIG_HEAD, 0, -0.03, 0.026), r: [0.08, 0.063, 0.06], rings: near ? 9 : 5 });
  s.ink(INK.hair, 0.3).tube(near ? curve([[0.0, HY * BIG_HEAD[1] + 0.29, 0.02], [0.02, HY * BIG_HEAD[1] + 0.37, 0.03], [0.075, HY * BIG_HEAD[1] + 0.385, 0.06], [0.07, HY * BIG_HEAD[1] + 0.33, 0.085]], 2) : [[0, HY * BIG_HEAD[1] + 0.29, 0.02], [0.05, HY * BIG_HEAD[1] + 0.38, 0.05]], near ? along([0.03, 0.026, 0.02, 0.007], 2) : [0.034, 0.014], { cap: 1 });
  // The corners of a chin.
  if (near) s.ink(INK.palm, 0.1).tube(across(BIG_HEAD, [[-0.3, -0.86], [0, -0.96], [0.3, -0.86]], 0.002, 3), 0.0065, { cap: 1 });
  b.shape(s, near ? 14 : 6);
  return b.build(instances);
}
const BIG_HEAD: [number, number, number, number] = [1.12, 1.0, 1.08, 1.05];
const BIG_GIRTH: Girth = { body: [1.62, 1.82, 1.5, 1.0], belly: 0.075 };

function large(o: ActorOptions): Style {
  const look = baseLook();
  look.ink = {
    skin: 0xb97a4c, palm: 0xa1623a, hair: 0x2a1c18, top: 0xf0932c, top2: 0xfff4dc, bottom: 0x35436b, bottom2: 0x4d5d8c, shoe: 0x5d3f34, sole: 0xf3ead6, line: 0x1e1216, mouth: 0xc4504c, light: 0xffffff,
  };
  look.body = [...BIG_GIRTH.body];
  look.belly = BIG_GIRTH.belly;
  look.head = [...BIG_HEAD];
  // One band round a great deal of shirt.
  look.prints = [PRINT.band, 1, 0, 1];
  look.eyes = [0.076, 0.3, 0.03, 0];
  look.nose = 0.02;
  look.ears = 0.95;
  look.odd = [0, 0, 1.1, 0.3];
  // Twice the man at both ends: small feet would be a joke at his expense.
  Object.assign(look.build, { scale: 1.44 * (o.scale ?? 1), legs: -0.03, trunk: 0.09, arms: 1.12, armR: 0.054, legR: 0.072, sleeve: 1.4, sleeveCut: 0.42, trouserCut: 0.93, trouser: 1.3, handSize: 1.3, shoeSize: 1.36 });
  return {
    model: MODELS.crowd6,
    look,
    mood: 'happy',
    moodK: 0.6,
    lids: 0.14,
    gait: { bounce: 0.15, sway: 0.9, stoop: -0.05 },
    seed: 0.27,
    push: 5,
    shade: 0.72,
    habit(p) {
      // His arms go round him.
      for (const h of [P.lx, P.rx]) {
        p[h] = max(p[h], 0.42);
        p[h + 5] += 0.12;
        p[h + 12] += 0.05;
      }
    },
    own: {
      idle(p, a, c) {
        // From one foot to the other: it takes a while.
        const s = sin(c.clock * 0.9);
        GESTURES.idle(p, a, c);
        for (const h of [P.lx, P.rx]) p[a + h] = max(p[a + h], 0.44);
        p[a + P.swayX] += 0.045 * s;
        p[a + P.hipRoll] += 0.03 * s;
        p[a + P.headRoll] -= 0.05 * s;
        p[a + P.wide] = max(p[a + P.wide], 1.35);
      },
    },
    tweak(p, _h, pl) {
      // Everything about him is in the middle of a wide face.
      p[P.wide] *= 1.25;
      p[P.blush] = max(p[P.blush], 0.4);
      if (pl.gesture === 'clap' || pl.gesture === 'hug') for (const h of [P.lx, P.rx]) p[h + 2] = max(p[h + 2], 0.42);
    },
  };
}

// ---------------------------------------------------------------------------------------------

const MODELS: Record<BystanderId, ModelSource> = {
  crowd1: { key: 'crowd1', build: bagelBuild },
  crowd2: { key: 'crowd2', build: hairBuild },
  crowd3: { key: 'crowd3', build: hatBuild },
  crowd4: { key: 'crowd4', build: fanBuild },
  crowd5: { key: 'crowd5', build: principleBuild },
  crowd6: { key: 'crowd6', build: largeBuild },
};

export const BYSTANDERS: Record<BystanderId, (o: ActorOptions) => Style> = {
  crowd1: bagel, crowd2: hair, crowd3: hat, crowd4: fan, crowd5: principle, crowd6: large,
};

/** For whoever sews ahead of time. */
export const BYSTANDER_MODELS: readonly ModelSource[] = Object.values(MODELS);
