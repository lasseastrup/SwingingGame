/**
 * Arms and gloves: the rubber hoses, and a pair of hands for every pair in the catalogue.
 *
 * A glove is clay round the hand's skeleton (hero/hands.ts), meshed once with its fingers straight and
 * weighted to the joints; a mitten, a boxing glove, a lobster's claw and a sock puppet are other clay
 * round the same bones, so every gesture works in every pair (and is funnier in some). One mesh holds
 * both arms and both gloves.
 */
import * as THREE from 'three';
import type { GlovesId } from '../../contracts/cosmetics';
import { CAR } from '../carModel';
import { type Clay, type ClayMesh, type Slices, atOnce, box, capsule, claySlices, egg, lerp, smax, smin, smoothstep } from '../clay';
import { HERO_COLORS } from '../model';
import { FINGERS, THUMB } from './hands';
import { DECAL } from './decals';
import { HeroMesh, KIND, type Look, type LookAt, type Profile, type WeighAt, mixHex, placed, rounded } from './mesh';
import { ARM_RINGS, BONE, HAND, armBone, handBone } from './rig';

const SIDES = 10;

/** How a pair catches the light: weave (0 cotton, 1 knit, 2 none), gloss, clear coat, metal; and the arms that go with it. */
export interface GloveFinish {
  weave: number;
  gloss: number;
  coat: number;
  metal: number;
  /** sRGB. */
  arm: number;
  /** A knitted sleeve instead of a rubber hose: its stripes in turn (up to six). */
  sleeve?: readonly number[];
  /** How thick the arms are, next to rubber ones. */
  girth?: number;
  /** A heart knitted into the back of each, in the sleeve's first colour. */
  heart?: boolean;
  /** One end nobody has sewn in, at the left cuff. */
  yarn?: boolean;
  /** Light of its own (0 … 1). */
  glow?: number;
}

const RUBBER = 0x24232a;

export const GLOVE_FINISH: Readonly<Record<GlovesId, GloveFinish>> = {
  white: { weave: 0, gloss: 0.18, coat: 0, metal: 0, arm: RUBBER },
  mittens: { weave: 1, gloss: 0.05, coat: 0, metal: 0, arm: 0xf3e3c4, sleeve: [0xf3e3c4, 0xd2433f], girth: 1.14 },
  boxing: { weave: 2, gloss: 0.62, coat: 0.75, metal: 0, arm: RUBBER },
  dish: { weave: 2, gloss: 0.6, coat: 0.5, metal: 0, arm: RUBBER },
  oven: { weave: 2, gloss: 0.06, coat: 0, metal: 0, arm: RUBBER },
  surgeon: { weave: 2, gloss: 0.62, coat: 0.35, metal: 0, arm: 0x5fb6a4 },
  foam: { weave: 2, gloss: 0.04, coat: 0, metal: 0, arm: RUBBER },
  lobster: { weave: 2, gloss: 0.66, coat: 0.6, metal: 0, arm: 0xb8301c },
  socks: { weave: 1, gloss: 0.03, coat: 0, metal: 0, arm: RUBBER },
  paws: { weave: 2, gloss: 0.03, coat: 0, metal: 0, arm: 0xe9964a },
  gold: { weave: 2, gloss: 0.86, coat: 0, metal: 1, arm: 0x2c2620 },
  moon: { weave: 2, gloss: 0.12, coat: 0, metal: 0, arm: 0xaeb4cc, glow: 0.5 },
  // The last pair. Every colour there was in the bag: coral, mustard, teal, sky, pink, cream.
  wool: { weave: 1, gloss: 0.03, coat: 0, metal: 0, arm: 0xfff3dc, sleeve: [0xff6b57, 0xffc23d, 0x2fc4b2, 0x6cc5ff, 0xff9ac1, 0xfff3dc], girth: 1.34, heart: true, yarn: true },
};

/**
 * What a pair makes of a hand's shape: fingers, a jaw (sock puppets talk), or a pincer (hero/hands.ts
 * shapes are then only read as open or shut).
 */
export type HandStyle = 'fingers' | 'jaw' | 'claw';
export const handStyle = (id: GlovesId): HandStyle => (id === 'socks' ? 'jaw' : id === 'lobster' ? 'claw' : 'fingers');

const HAND_COLOR = { left: HERO_COLORS.left, right: HERO_COLORS.right } as const;

// ---------------------------------------------------------------------------------------------
// Clay hands (a right one: thumb on +x)

interface HandForm {
  /** Finger thickness, and how much fatter the tips are. */
  fat: number;
  tip: number;
  /** Longer or shorter fingers. */
  reach: number;
  /** Palm's half-thickness. */
  thick: number;
  /** How softly fingers run into the palm. */
  web: number;
}

const COTTON: HandForm = { fat: 1, tip: 1.1, reach: 1, thick: 0.05, web: 0.028 };

/**
 * A wrist is a ball: the cuff turns about its middle towards wherever the arm comes from, and at no angle
 * may there be daylight between the two.
 */
const wrist = (r: number): Clay => (x, y, z) => Math.hypot(x, y, z) - r;

const palmClay = (h: HandForm): Clay => (x, y, z) => {
  // Narrow at the wrist, widest at the knuckles, the back a little domed.
  const w = lerp(0.066, 0.1, smoothstep(0, 0.13, z));
  let d = box((x * 0.1) / w, y + 0.06 * x * x, z - 0.082, 0.1, h.thick, 0.092, Math.min(0.046, h.thick * 0.95));
  d = smin(d, Math.hypot(x, y, z) - h.thick - 0.011, 0.02);
  // The ball of the thumb.
  d = smin(d, egg(x - 0.052, y + 0.022, z - 0.056, 0.05, 0.036, 0.055), 0.03);
  return d;
};

function fingerClay(k: number, h: HandForm): Clay {
  const f = FINGERS[k];
  const sx = Math.sin(f.yaw);
  const sz = Math.cos(f.yaw);
  const l = (f.l1 + f.l2) * h.reach;
  const r = f.r * h.fat;
  return (x, y, z) => capsule(x, y, z, f.base.x - sx * 0.02, f.base.y, f.base.z - sz * 0.02, f.base.x + sx * l, f.base.y, f.base.z + sz * l, r * 0.97, r * h.tip);
}

function thumbClay(h: HandForm): Clay {
  const T = THUMB;
  const l = (T.l1 + T.l2) * h.reach;
  return (x, y, z) => capsule(x, y, z, T.base.x, T.base.y, T.base.z, T.base.x + T.dir.x * l, T.base.y + T.dir.y * l, T.base.z + T.dir.z * l, T.r * h.fat, T.r * h.fat * h.tip);
}

function handClay(h: HandForm): Clay {
  const palm = palmClay(h);
  const fingers = [0, 1, 2].map((k) => fingerClay(k, h));
  const thumb = thumbClay(h);
  return (x, y, z) => {
    let f = 9;
    for (const g of fingers) f = smin(f, g(x, y, z), 0.008);
    return smin(smin(palm(x, y, z), f, h.web), thumb(x, y, z), 0.026);
  };
}

/** Which joints a vertex of a five-, er, four-fingered hand follows. */
function handWeights(b: number, reach = 1): WeighAt {
  return (x, y, z, w) => {
    let best = 0.03;
    let k = -1;
    let t = 0;
    for (let i = 0; i < 3; i++) {
      const f = FINGERS[i];
      const dx = x - f.base.x;
      const dz = z - f.base.z;
      const along = dx * Math.sin(f.yaw) + dz * Math.cos(f.yaw);
      const off = Math.hypot(dx * Math.cos(f.yaw) - dz * Math.sin(f.yaw), y - f.base.y);
      if (along > -0.03 && off - 0.05 < best - 0.03 && off < 0.085) {
        best = off - 0.05 + 0.03;
        k = i;
        t = along;
      }
    }
    const T = THUMB;
    const tx = x - T.base.x;
    const ty = y - T.base.y;
    const tz = z - T.base.z;
    const s = tx * T.dir.x + ty * T.dir.y + tz * T.dir.z;
    const offT = Math.hypot(tx - T.dir.x * s, ty - T.dir.y * s, tz - T.dir.z * s);
    if (s > 0.012 && offT < 0.056 && (k < 0 || offT < best + 0.02)) {
      k = 3;
      t = s - 0.028;
    }
    if (k < 0) {
      w.a = b + HAND.palm;
      return;
    }
    const first = b + HAND.finger0 + 2 * k;
    const l1 = (k === 3 ? T.l1 - 0.028 : FINGERS[k].l1) * reach;
    if (t < 0.034) {
      w.a = b + HAND.palm;
      w.b = first;
      w.t = smoothstep(-0.03, 0.034, t);
    } else {
      w.a = first;
      w.b = first + 1;
      w.t = smoothstep(l1 - 0.03, l1 + 0.03, t);
    }
  };
}

const bounds = (r = 0) => ({ min: [-0.17 - r, -0.1 - r, -0.09 - r] as [number, number, number], max: [0.22 + r, 0.1 + r, 0.4 + r] as [number, number, number] });

const cache = new Map<string, ClayMesh>();
const NO_CLAY: ClayMesh = { position: new Float32Array(0), normal: new Float32Array(0), ao: new Float32Array(0), index: new Uint32Array(0) };
/** While a glove is only rehearsed: the clay it is going to need, not made yet. */
let rehearsed: Map<string, Slices<ClayMesh>> | null = null;

function hand(key: string, f: Clay, cell: number, grow = 0): ClayMesh {
  const id = `${key}${cell}`;
  let m = cache.get(id);
  if (!m) {
    const work = claySlices(f, { ...bounds(grow), cell, aoReach: 0.12 });
    if (rehearsed) {
      rehearsed.set(id, work);
      return NO_CLAY;
    }
    cache.set(id, (m = atOnce(work)));
  }
  return m;
}

// ---------------------------------------------------------------------------------------------
// Cuffs: turned round the wrist (z), on the cuff's bone

const ROUND = placed(0, 0, 0, Math.PI / 2, 0, 0);

/** A cotton cuff: flared, rolled over at the edge, a ribbon round it in the hand's colour. */
function rolledCuff(m: HeroMesh, bone: number, S: number, look: Look, ribbon: number | null): void {
  const p: Profile = [[0.05, -0.03], [0.068, -0.075], [0.079, -0.098], [0.094, -0.106], [0.106, -0.095], [0.105, -0.077], [0.09, -0.06], [0.073, -0.028], [0.066, 0.008], [0.058, 0.03]];
  m.lathe(rounded(p, 0.014, 2), 16 * S, bone, look, ROUND);
  if (ribbon !== null) m.lathe(rounded([[0.074, -0.049], [0.0875, -0.047], [0.0815, -0.029], [0.07, -0.027]], 0.004, 1), 16 * S, bone, { ...look, color: ribbon, gloss: 0.4 }, ROUND);
}

// ---------------------------------------------------------------------------------------------

/** Everything on one bone. */
const all = (bone: number): WeighAt => (_x, _y, _z, w) => void (w.a = bone);

/** A mitten's thumb, longer and fatter than a glove's. */
const MITT_THUMB = 0.14;
const mittThumb = (r: number): Clay => {
  const T = THUMB;
  return (x, y, z) => capsule(x, y, z, T.base.x, T.base.y, T.base.z, T.base.x + T.dir.x * MITT_THUMB, T.base.y + T.dir.y * MITT_THUMB, T.base.z + T.dir.z * MITT_THUMB, r, r * 1.08);
};

/**
 * A mitten's fingers go together, as the middle one; its thumb is whatever is nearer the thumb (of
 * radius `thumb`) than the bag (`bag`) is.
 */
function mittWeights(b: number, bag: Clay | null, thumb = 0): WeighAt {
  const T = THUMB;
  const own = bag ? mittThumb(thumb) : null;
  return (x, y, z, w) => {
    if (bag && own) {
      const along = (x - T.base.x) * T.dir.x + (y - T.base.y) * T.dir.y + (z - T.base.z) * T.dir.z;
      const k = smoothstep(-0.012, 0.03, bag(x, y, z) - own(x, y, z)) * smoothstep(0, 0.05, along);
      if (k > 0) {
        w.a = b + HAND.palm;
        w.b = b + HAND.thumb;
        w.t = k;
        return;
      }
    }
    const t = z - 0.15;
    if (t < 0.04) {
      w.a = b + HAND.palm;
      w.b = b + HAND.finger1;
      w.t = smoothstep(-0.04, 0.04, t);
    } else {
      w.a = b + HAND.finger1;
      w.b = b + HAND.finger1b;
      w.t = smoothstep(0.05, 0.12, t);
    }
  };
}

/** One bag for all the fingers, and a thumb. */
const mittBag = (w: number, t: number, l: number): Clay => {
  const palm = palmClay({ ...COTTON, thick: t * 0.9 });
  return (x, y, z) => smin(palm(x, y, z), egg(x + 0.006, y, z - l * 0.55, w, t, l * 0.5), 0.05);
};
const mitt = (bag: Clay, thumb: number): Clay => {
  const own = mittThumb(thumb);
  return (x, y, z) => smin(bag(x, y, z), own(x, y, z), 0.035);
};

/** Turned so that the thumb's bone, folded under the palm, holds a puppet's jaw level. */
function jawRest(): THREE.Matrix4 {
  const shut = new THREE.Vector3(0.02, -Math.sin(0.12 + 0.25), Math.cos(0.12 + 0.25)).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(THUMB.dir, shut).invert();
  const at = THUMB.base;
  return new THREE.Matrix4().makeTranslation(at.x, at.y, at.z).multiply(new THREE.Matrix4().makeRotationFromQuaternion(q)).multiply(new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z));
}

/** One right-hand glove of each kind, for bones from `b`. */
function buildGlove(m: HeroMesh, id: GlovesId, b: number, side: 'left' | 'right', fine: boolean): void {
  const S = fine ? 2 : 1;
  const cell = fine ? 0.0105 : 0.0178;
  const cuff = b + HAND.cuff;
  const palm = b + HAND.palm;
  const glove = (color: number, o: Partial<Look> = {}): Look => ({ kind: KIND.glove, color, gloss: 0.18, ...o });
  switch (id) {
    case 'mittens': {
      // Nana's: red with a snowflake's worth of white, cream ribbing, and a size too big.
      const red = 0xcf3f3b;
      const cream = 0xf6ead0;
      const bag = mittBag(0.118, 0.066, 0.33);
      m.clay(hand('mitten', mitt(bag, 0.046), cell, 0.03), null, mittWeights(b, bag, 0.046), (_x, _y, z, _nx, _ny, _nz, out) => {
        out.kind = KIND.glove;
        out.gloss = 0.05;
        const band = Math.abs(z - 0.105) < 0.02 || Math.abs(z - 0.2) < 0.012;
        out.color = band ? cream : red;
      });
      m.lathe(rounded([[0.05, -0.02], [0.08, -0.055], [0.088, -0.11], [0.1, -0.155], [0.108, -0.15], [0.104, -0.1], [0.098, -0.03], [0.085, 0.012], [0.06, 0.03]], 0.014, 2), 16 * S, cuff, glove(cream, { gloss: 0.05 }), ROUND);
      // A heart on the back of each.
      for (const s of [-1, 1]) m.stock(new THREE.SphereGeometry(0.026, 8, 6), palm, glove(cream), placed(s * 0.017, 0.062, 0.158, 0, 0, 0, 1, 0.3, 1));
      m.stock(new THREE.ConeGeometry(0.036, 0.05, 10).rotateX(-Math.PI / 2), palm, glove(cream), placed(0, 0.06, 0.135, 0, 0, 0, 1, 0.24, 1));
      break;
    }
    case 'boxing': {
      const red = 0xc81426;
      const T = THUMB;
      const f: Clay = (x, y, z) => {
        let d = egg(x + 0.004, y + 0.006, z - 0.182, 0.152, 0.13, 0.155);
        d = smin(d, box(x, y, z - 0.055, 0.082, 0.07, 0.07, 0.05), 0.05);
        d = smin(d, wrist(0.07)(x, y, z), 0.02);
        // The crease where the padded fingers fold.
        d = smax(d, -capsule(x, y, z, -0.2, -0.128, 0.215, 0.2, -0.128, 0.215, 0.026, 0.026), 0.03);
        return smin(d, capsule(x, y, z, T.base.x + 0.02, T.base.y - 0.01, T.base.z, T.base.x + 0.075, T.base.y - 0.02, 0.2, 0.052, 0.058), 0.018);
      };
      m.clay(
        hand('boxing', f, cell * 1.15, 0.06),
        null,
        // Too much padding to bend: it only gives a little at the knuckles.
        (_x, _y, z, w) => {
          w.a = palm;
          w.b = b + HAND.finger1;
          w.t = 0.16 * smoothstep(0.12, 0.24, z);
        },
        glove(red, { gloss: 0.62 }),
      );
      m.lathe(rounded([[0.05, -0.02], [0.082, -0.075], [0.088, -0.15], [0.1, -0.156], [0.101, -0.14], [0.098, -0.05], [0.094, 0.01], [0.07, 0.03]], 0.012, 2), 16 * S, cuff, glove(0xf4efe4, { gloss: 0.4 }), ROUND);
      m.lathe([[0.1005, -0.112], [0.1035, -0.11], [0.1035, -0.088], [0.0995, -0.086]], 16 * S, cuff, glove(red, { gloss: 0.6 }), ROUND);
      // Laces.
      for (let k = 0; k < 4; k++) {
        for (const s of [-1, 1]) m.stock(new THREE.CapsuleGeometry(0.0055, 0.04, 2, 5).rotateZ(Math.PI / 2 + s * 0.6), cuff, glove(0xffffff), placed(0, -0.099, -0.13 + k * 0.034));
      }
      break;
    }
    case 'dish': {
      const yellow = 0xffcf1f;
      m.clay(hand('dish', handClay({ ...COTTON, fat: 1.07, tip: 1.12, thick: 0.053 }), cell), null, handWeights(b), (x, y, z, _nx, ny, _nz, out) => {
        out.kind = KIND.glove;
        out.gloss = 0.6;
        // Ribs to grip a slippery plate with.
        out.color = ny < -0.4 && z > 0.05 && Math.sin(z * 190) > 0.35 ? 0xe9ae12 : yellow;
        void x;
        void y;
      });
      m.lathe(rounded([[0.05, 0], [0.078, -0.06], [0.1, -0.17], [0.118, -0.245], [0.127, -0.247], [0.124, -0.228], [0.107, -0.17], [0.09, -0.06], [0.074, 0], [0.06, 0.03]], 0.012, 2), 18 * S, cuff, glove(yellow, { gloss: 0.6 }), ROUND);
      break;
    }
    case 'oven': {
      const bag = mittBag(0.14, 0.074, 0.38);
      m.clay(hand('oven', mitt(bag, 0.058), cell * 1.12, 0.05), null, mittWeights(b, bag, 0.058), (x, _y, z, _nx, ny, _nz, out) => {
        out.kind = KIND.cloth;
        out.param = 4;
        out.gloss = 0.06;
        // Blue with white dots, and what is left of a pizza night on the palm.
        const u = Math.sin((x + z) * 62) * Math.sin((x - z) * 62);
        out.color = u > 0.72 ? 0xf6f3ea : 0x2f79c4;
        if (ny < -0.1) out.color = mixHex(out.color, 0x39281e, 1.2 - Math.hypot(x + 0.03, z - 0.25) * 16);
      });
      m.lathe(rounded([[0.05, -0.01], [0.09, -0.055], [0.1, -0.14], [0.117, -0.145], [0.118, -0.12], [0.108, -0.04], [0.092, 0.015], [0.06, 0.03]], 0.014, 2), 16 * S, cuff, { kind: KIND.cloth, param: 4, color: 0xe8503c, gloss: 0.06 }, ROUND);
      m.stock(new THREE.TorusGeometry(0.036, 0.009, 6, 12), cuff, { kind: KIND.cloth, color: 0xf6f3ea }, placed(-0.128, 0, -0.13, 0, 0, 0));
      break;
    }
    case 'surgeon': {
      const latex = 0xb9e6e4;
      m.clay(hand('surgeon', handClay({ fat: 0.86, tip: 1.02, reach: 1.06, thick: 0.044, web: 0.018 }), cell * 0.94), null, handWeights(b, 1.04), glove(latex, { gloss: 0.62 }));
      m.lathe(rounded([[0.05, 0.01], [0.068, -0.03], [0.074, -0.12], [0.083, -0.126], [0.086, -0.116], [0.08, -0.108], [0.076, -0.03], [0.066, 0.02], [0.056, 0.035]], 0.008, 2), 16 * S, cuff, glove(latex, { gloss: 0.62 }), ROUND);
      // A plaster: it was in a hurry.
      m.lathe([[0.034, -0.017], [0.0365, -0.016], [0.0365, 0.016], [0.034, 0.017]], 12 * S, b + HAND.finger0, glove(0xe3a274, { gloss: 0.2 }), placed(0.084, 0, 0.206, Math.PI / 2, 0, -0.2));
      break;
    }
    case 'foam': {
      const blue = side === 'left' ? 0x1f6bff : 0xff3d6e;
      // A slab of foam: a fist with one finger as long as an arm.
      const f: Clay = (x, y, z) => {
        let d = box(x + 0.012, y, z - 0.172, 0.158, 0.062, 0.193, 0.045);
        d = smin(d, box(x - 0.058, y, z - 0.44, 0.066, 0.06, 0.22, 0.055), 0.03);
        d = smin(d, box(x - 0.168, y, z - 0.21, 0.052, 0.056, 0.1, 0.05), 0.05);
        // Folds of the three fingers it is not holding up.
        for (const q of [-0.128, -0.072, -0.016]) d = smax(d, -capsule(x, Math.abs(y) - 0.066, z, q, 0, 0.215, q, 0, 0.4, 0.011, 0.011), 0.012);
        return smax(d, -capsule(x, Math.abs(y) - 0.066, z, -0.13, 0, 0.215, 0.05, 0, 0.215, 0.01, 0.01), 0.012);
      };
      m.clay(hand('foam', f, cell * 1.35, 0.28), null, (_x, _y, z, w) => {
        w.a = palm;
        w.b = b + HAND.finger1;
        w.t = 0.24 * smoothstep(0.26, 0.6, z);
      }, { kind: KIND.cloth, color: blue, gloss: 0.04 });
      m.lathe([[0.05, 0.0], [0.066, -0.0235], [0.076, -0.024], [0.08, 0.0]], 14 * S, palm, { kind: KIND.cloth, color: side === 'left' ? 0x0d2f80 : 0x8a1533, gloss: 0.02 }, ROUND);
      for (const y of [0.0645, -0.0645]) m.decal(DECAL.one, 0.15, 0.17, blue, all(palm), placed(-0.045, y, 0.115, y > 0 ? -Math.PI / 2 : Math.PI / 2, 0, y > 0 ? Math.PI : 0), 0xffffff);
      break;
    }
    case 'lobster': {
      const shell = 0xd8351a;
      const pale = 0xffb98a;
      const dress: LookAt = (x, y, z, _nx, ny, _nz, out) => {
        out.kind = KIND.glove;
        out.gloss = 0.66;
        // Darker down the back, pale at the tips and underneath.
        out.color = mixHex(shell, 0x9c1c0c, 0.7 * smoothstep(0.6, 1, ny) * (0.5 + 0.5 * Math.sin(z * 70 + x * 20)));
        out.color = mixHex(out.color, pale, smoothstep(-0.55, -0.95, ny) * 0.55 + smoothstep(0.36, 0.42, z) * 0.7);
        void y;
      };
      // The big half of the claw is the hand; the small half is the index finger, and nips sideways.
      const teeth = (x: number, z: number, side_: number, at: readonly number[]): number => {
        let d = 9;
        for (const q of at) d = Math.min(d, Math.hypot(x - side_, z - q) - 0.013);
        return d;
      };
      const body: Clay = (x, y, z) => {
        const k = y / 0.62;
        let d = egg(x + 0.004, k, z - 0.115, 0.112, 0.105, 0.125) * 0.8;
        d = smin(d, capsule(x, k, z, -0.05, 0, 0.17, -0.088, 0, 0.27, 0.075, 0.062) * 0.8, 0.03);
        d = smin(d, capsule(x, k, z, -0.088, 0, 0.27, -0.022, 0, 0.41, 0.06, 0.021) * 0.8, 0.03);
        return smin(d, Math.max(teeth(x, z, -0.034, [0.262, 0.302, 0.342]), Math.abs(y) - 0.02), 0.012);
      };
      const pincer: Clay = (x, y, z) => {
        const k = y / 0.72;
        let d = capsule(x, k, z, 0.066, 0, 0.14, 0.112, 0, 0.235, 0.05, 0.047) * 0.85;
        d = smin(d, capsule(x, k, z, 0.112, 0, 0.235, 0.06, 0, 0.365, 0.045, 0.02) * 0.85, 0.02);
        return smin(d, Math.max(teeth(x, z, 0.056, [0.245, 0.29]), Math.abs(y) - 0.018), 0.012);
      };
      m.clay(hand('claw', body, cell * 1.1, 0.06), null, palm, dress);
      m.clay(hand('pincer', pincer, cell, 0.06), null, b + HAND.finger0, dress);
      m.lathe(rounded([[0.05, -0.1], [0.06, -0.135], [0.084, -0.12], [0.08, -0.1], [0.066, -0.075], [0.082, -0.05], [0.076, -0.02], [0.05, 0.02]], 0.012, 2), 14 * S, cuff, glove(shell, { gloss: 0.66 }), ROUND);
      break;
    }
    case 'socks': {
      // Barry is sensible. Linda is not.
      const barry = side === 'left';
      const wool = barry ? 0x7f8f5c : 0xf07fb4;
      const stripe = barry ? 0x5b4a35 : 0xfff3f6;
      const mouth = 0xa81b2d;
      const upper: Clay = (x, y, z) => {
        let d = egg(x, y - 0.02, z - 0.2, 0.1, 0.066, 0.17);
        d = smin(d, box(x, y, z - 0.05, 0.07, 0.056, 0.07, 0.05), 0.05);
        d = smin(d, wrist(0.062)(x, y, z), 0.02);
        // A flat bite.
        return smax(d, -(y + 0.004 + 0.18 * Math.max(0, z - 0.09)) * smoothstep(0.07, 0.12, z) - 0.2 * smoothstep(0.12, 0.07, z), 0.012);
      };
      const lower: Clay = (x, y, z) => smax(egg(x, y + 0.022, z - 0.17, 0.088, 0.044, 0.135), y + 0.026, 0.012);
      const knit = (flip: number): LookAt => (_x, _y, z, _nx, ny, _nz, out) => {
        out.kind = KIND.glove;
        out.gloss = 0.03;
        out.color = Math.sin(z * 118) > 0.45 ? stripe : wool;
        if (ny * flip > 0.72 && z > 0.085) out.color = mouth;
      };
      m.clay(hand('sock-upper', upper, cell), null, mittWeights(b, null), knit(-1));
      m.clay(hand('sock-lower', lower, cell), null, b + HAND.thumb, knit(1), jawRest());
      // The tongue.
      m.stock(new THREE.SphereGeometry(0.05, 8, 6), b + HAND.thumb, glove(0xf0707e), jawRest().multiply(placed(0, -0.024, 0.2, 0, 0, 0, 0.8, 0.24, 1.3)));
      // Ribbed leg, a bit long.
      m.lathe(rounded([[0.045, 0.01], [0.074, -0.03], [0.078, -0.12], [0.09, -0.19], [0.1, -0.186], [0.09, -0.12], [0.086, -0.03], [0.07, 0.03]], 0.012, 2), 16 * S, cuff, glove(stripe, { gloss: 0.03 }), ROUND);
      const top = b + HAND.finger1;
      for (const s of [-1, 1]) {
        // Buttons, sewn on by somebody in a hurry: Barry's are not a pair.
        const r = barry && s < 0 ? 0.03 : 0.037;
        m.lathe(rounded([[r, -0.008], [r * 1.02, 0.006], [r * 0.8, 0.012], [0, 0.009]], 0.004, 1), 12 * S, top, { color: barry ? 0xf4efe0 : 0xffffff, gloss: 0.7 }, placed(s * 0.044, 0.084, 0.215, 0.5, 0, -s * 0.25));
        m.stock(new THREE.SphereGeometry(r * 0.52, 8, 5), top, { color: 0x121116, gloss: 0.85 }, placed(s * 0.044, 0.0915, 0.219, 0.5, 0, -s * 0.25, 1, 0.45, 1));
        if (barry) m.stock(new THREE.CapsuleGeometry(0.0105, 0.05, 2, 6).rotateZ(Math.PI / 2 + s * 0.35), top, { kind: KIND.cloth, color: 0x3a2a1c }, placed(s * 0.045, 0.122, 0.212));
        else for (let k = -1; k <= 1; k++) m.stock(new THREE.CapsuleGeometry(0.0042, 0.026, 2, 5).rotateX(0.5).rotateZ(-k * 0.55), top, { color: 0x17161b, gloss: 0.4 }, placed(s * 0.044 + k * 0.022, 0.128, 0.208));
      }
      if (barry) {
        // What is left of his hair.
        for (let k = -2; k <= 2; k++) m.stock(new THREE.CapsuleGeometry(0.0075, 0.05, 2, 5).rotateZ(k * 0.42), palm, { kind: KIND.cloth, color: 0x5b4a35 }, placed(k * 0.013, 0.09, 0.1));
      } else {
        for (const s of [-1, 1]) m.stock(new THREE.ConeGeometry(0.036, 0.062, 8).rotateZ(s * Math.PI / 2), palm, { kind: KIND.cloth, color: 0xd6202f }, placed(s * 0.036, 0.096, 0.105, 0, 0, 0, 1, 1, 0.55));
        m.stock(new THREE.SphereGeometry(0.017, 8, 6), palm, { kind: KIND.cloth, color: 0xd6202f }, placed(0, 0.096, 0.105));
      }
      break;
    }
    case 'paws': {
      const fur = 0xe88f3c;
      // A big soft paw: three fat toes and a dew claw, on the fingers' bones.
      const toes = FINGERS.map((g) => ({ x: g.base.x + Math.sin(g.yaw) * 0.058, z: g.base.z + Math.cos(g.yaw) * 0.058, r: 0.052 }));
      const T = THUMB;
      const base: Clay = (x, y, z) => smin(egg(x, y, z - 0.085, 0.112, 0.07, 0.105), smin(box(x, y, z - 0.03, 0.06, 0.05, 0.05, 0.045), wrist(0.06)(x, y, z), 0.02), 0.05);
      const f: Clay = (x, y, z) => {
        let d = base(x, y, z);
        for (const t of toes) d = smin(d, egg(x - t.x, y - 0.004, z - t.z, t.r, t.r * 0.98, t.r * 1.18), 0.018);
        return smin(d, egg(x - T.base.x - T.dir.x * 0.066, y - T.base.y - T.dir.y * 0.06, z - T.base.z - T.dir.z * 0.066, 0.046, 0.042, 0.046), 0.022);
      };
      m.clay(hand('paw', f, cell * 1.04, 0.03), null, handWeights(b, 0.8), (x, y, z, _nx, _ny, _nz, out) => {
        out.kind = KIND.cloth;
        out.param = 2;
        out.gloss = 0.04;
        // White socks on ginger, with a stripe or two up the back.
        const toe = smoothstep(0.185, 0.2, z + 0.008 * Math.sin(x * 90));
        const bars = y > 0.02 && Math.abs(Math.sin(z * 46 + 0.6)) > 0.93 && Math.abs(x) < 0.075 ? 0xb75f1e : fur;
        out.color = mixHex(bars, 0xfffaf0, toe);
      });
      // Toe beans.
      const bean: Look = { kind: KIND.soft, color: 0xf7889f, gloss: 0.55 };
      m.stock(new THREE.SphereGeometry(0.05, 12, 8), palm, bean, placed(0, -0.062, 0.092, 0, 0, 0, 1.05, 0.36, 0.78));
      for (const s of [-1, 1]) m.stock(new THREE.SphereGeometry(0.031, 10, 7), palm, bean, placed(s * 0.034, -0.06, 0.068, 0, 0, 0, 1, 0.36, 0.9));
      toes.forEach((t, k) => m.stock(new THREE.SphereGeometry(0.027, 10, 7), b + HAND.finger0 + 2 * k, bean, placed(t.x, -0.044, t.z + 0.006, 0, 0, 0, 0.92, 0.42, 1.12)));
      m.lathe(rounded([[0.05, -0.05], [0.06, -0.1], [0.085, -0.115], [0.1, -0.075], [0.092, -0.03], [0.05, 0.02]], 0.02, 3), 16 * S, cuff, { kind: KIND.cloth, param: 2, color: 0xfffaf0 }, ROUND);
      break;
    }
    case 'gold': {
      m.clay(hand('cotton', handClay(COTTON), cell), null, handWeights(b), glove(0xf5b93a, { gloss: 0.84, metal: 1 }));
      rolledCuff(m, cuff, S, glove(0xf5b93a, { gloss: 0.86, metal: 1 }), 0xfff0c0);
      const stone = side === 'left' ? 0x19b8d8 : 0xe8338f;
      m.stock(new THREE.OctahedronGeometry(0.03, 0), palm, { color: stone, gloss: 0.96, metal: 0.4 }, placed(0, 0.056, 0.1, 0, 0.78, 0, 1, 0.5, 1.2));
      m.stock(new THREE.TorusGeometry(0.03, 0.007, 5, 14).rotateX(Math.PI / 2), palm, glove(0xffe9b0, { gloss: 0.9, metal: 1 }), placed(0, 0.054, 0.1, 0, 0, 0, 1, 1, 1.2));
      break;
    }
    case 'moon': {
      const base = handClay({ ...COTTON, fat: 1.06, thick: 0.054 });
      const pits: [number, number, number, number][] = [[0.03, 0.075, 0.09, 0.034], [-0.045, 0.07, 0.135, 0.028], [-0.03, 0.068, 0.05, 0.02], [0.05, -0.078, 0.12, 0.03], [-0.04, -0.078, 0.07, 0.032], [0, 0.06, 0.215, 0.022], [-0.1, 0.02, 0.18, 0.02], [0.1, 0.03, 0.2, 0.018]];
      const f: Clay = (x, y, z) => {
        let d = base(x, y, z);
        for (const [cx, cy, cz, r] of pits) d = smax(d, r - Math.hypot(x - cx, y - cy, z - cz), 0.012);
        return d;
      };
      m.clay(hand('moon', f, cell * 0.92), null, handWeights(b), (x, y, z, _nx, _ny, _nz, out) => {
        out.kind = KIND.glove;
        out.gloss = 0.1;
        let pit = 0;
        for (const [cx, cy, cz, r] of pits) pit = Math.max(pit, 1 - Math.hypot(x - cx, y - cy, z - cz) / (r * 1.25));
        out.color = mixHex(0xdfe5f7, 0x8f9ac0, pit * 2.2);
      });
      rolledCuff(m, cuff, S, glove(0xcfd8f2, { gloss: 0.12 }), 0xf6e8a8);
      break;
    }
    case 'wool': {
      // Nana's second try. Better. These have fingers.
      const cream = 0xfff3dc;
      m.clay(hand('wool', handClay({ fat: 1.17, tip: 1.05, reach: 1, thick: 0.056, web: 0.032 }), cell), null, handWeights(b), glove(cream, { gloss: 0.03 }));
      // Ribbed, long enough to turn back, with a coral edge.
      const rib = (color: number): Look => ({ kind: KIND.cloth, param: 6, color, gloss: 0.03 });
      m.lathe(rounded([[0.066, -0.01], [0.094, -0.05], [0.1, -0.118], [0.114, -0.124], [0.116, -0.104], [0.111, -0.036], [0.098, 0.012], [0.07, 0.034]], 0.013, 2), 18 * S, cuff, rib(cream), ROUND);
      m.lathe([[0.1165, -0.108], [0.1185, -0.1], [0.1165, -0.082], [0.112, -0.081]], 18 * S, cuff, rib(0xff6b57), ROUND);
      break;
    }
    default: {
      const white = 0xfbfaf4;
      m.clay(hand('cotton', handClay(COTTON), cell), null, handWeights(b), glove(white));
      rolledCuff(m, cuff, S, glove(white), HAND_COLOR[side]);
    }
  }
}

/** The hoses: rings of vertices, one bone each, every one a unit of the arm's own radius. */
function buildArms(m: HeroMesh, fine: boolean): void {
  const sides = fine ? 18 : SIDES;
  for (const left of [true, false]) {
    const p: number[] = [];
    const n: number[] = [];
    const idx: number[] = [];
    const ring: number[] = [];
    for (let i = 0; i < ARM_RINGS; i++) {
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * 2 * Math.PI;
        p.push(Math.cos(a) * CAR.armRadius, Math.sin(a) * CAR.armRadius, 0);
        n.push(Math.cos(a), Math.sin(a), 0);
        ring.push(i);
      }
    }
    const w = sides + 1;
    for (let i = 0; i + 1 < ARM_RINGS; i++) {
      for (let k = 0; k < sides; k++) {
        const a = i * w + k;
        idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
      }
    }
    // The vertex's place along the arm goes in the tint, its ring in the weights.
    const first = m.vertices;
    m.add(p, n, idx, null, armBone(left), { kind: KIND.hose, param: left ? 0 : 1, gloss: 0.5 });
    for (let v = 0; v < ring.length; v++) {
      m.si[(first + v) * 4] = armBone(left) + ring[v];
      m.tint[(first + v) * 4] = Math.round((255 * ring[v]) / (ARM_RINGS - 1));
    }
  }
}

/** Where the boots sit on the doors: how far out of the shoulder the window is (m). */
export const SOCKET = { out: 0.088 } as const;
/** From the socket's bone to the foot of the spring in it, and the spring's length (m). */
export const COIL = { at: 0.03, length: 0.3 } as const;

/**
 * The rubber boots that the arms come out of, like a gear stick's: folded, fat at the window and
 * tight on the arm. On the socket's bone, whose z runs out along the arm. Inside each there is a
 * spring on a bone of its own, for when the arm is somewhere else.
 */
function buildSockets(m: HeroMesh, id: GlovesId, fine: boolean): void {
  const finish = GLOVE_FINISH[id];
  const rubber: Look = { color: finish.sleeve ? 0x2c2a33 : mixHex(finish.arm, 0x101014, 0.45), gloss: 0.45 };
  const S = fine ? 36 : 18;
  const neck = CAR.armRadius * (finish.girth ?? 1) + 0.013;
  const oval = placed(0, 0, 0, Math.PI / 2, 0, 0, 1.06, 1, 0.86);
  for (const left of [true, false]) {
    const bone = left ? BONE.socketL : BONE.socketR;
    const a = neck + 0.07;
    const b = neck + 0.036;
    const p: Profile = [[a + 0.022, -0.05], [a + 0.026, 0.012], [a, 0.028], [a, 0.032], [a + 0.004, 0.05], [b, 0.064], [b, 0.068], [b + 0.004, 0.086], [neck + 0.004, 0.1], [neck + 0.002, 0.12], [neck - 0.012, 0.124], [neck - 0.02, 0.09]];
    m.lathe(p, S, bone, rubber, oval, 0, 2 * Math.PI, -0.2);
    m.lathe([[neck - 0.02, 0.09], [0, 0.082]], S, bone, { color: 0x060508, gloss: 0.05 }, oval);
    // What it was held on by.
    const coil: THREE.Vector3[] = [];
    const turns = 6;
    const n = turns * (fine ? 18 : 8);
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const w = u * turns * 2 * Math.PI;
      const r = 0.037 * (1 - 0.12 * u);
      coil.push(new THREE.Vector3(Math.cos(w) * r, Math.sin(w) * r, u * COIL.length));
    }
    m.tube(coil, 0.0085, fine ? 8 : 3, left ? BONE.coilL : BONE.coilR, { color: 0xd6dbe2, gloss: 0.85, metal: 1 }, { caps: false });
  }
}

/** The end that was never sewn in: it hangs from its bone, curling a bit. */
function buildYarn(m: HeroMesh, color: number, fine: boolean): void {
  const at = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
  m.tube(
    [at(0, 0.012, 0), at(0.012, -0.03, 0.004), at(-0.012, -0.075, 0.008), at(0.012, -0.125, -0.004), at(-0.006, -0.17, 0), at(0.016, -0.205, 0.008), at(0.034, -0.196, 0.006)],
    [0.0085, 0.0085, 0.0085, 0.0085, 0.0085, 0.0095, 0.012],
    fine ? 8 : 4,
    BONE.yarn,
    { kind: KIND.cloth, color, gloss: 0.03 },
    { caps: true },
  );
}

/** Both arms with a pair of gloves on. */
export const buildHands = (id: GlovesId, fine = false): THREE.BufferGeometry => atOnce(handsSlices(id, fine));

/** `buildHands`, a few milliseconds at a time. */
export function* handsSlices(id: GlovesId, fine = false): Slices<THREE.BufferGeometry> {
  // The clay is what takes long, and only the glove knows which: it is put together once without any.
  const needs = new Map<string, Slices<ClayMesh>>();
  rehearsed = needs;
  try {
    buildGlove(new HeroMesh(), id, handBone(true), 'left', fine);
  } finally {
    rehearsed = null;
  }
  for (const [key, work] of needs) {
    yield;
    const made = yield* work;
    if (!cache.has(key)) cache.set(key, made);
  }
  yield;
  const m = new HeroMesh();
  buildArms(m, fine);
  yield;
  buildSockets(m, id, fine);
  yield;
  if (GLOVE_FINISH[id].yarn) buildYarn(m, 0xff6b57, fine);
  const v0 = m.vertices;
  const i0 = m.idx.length;
  buildGlove(m, id, handBone(true), 'left', fine);
  // Built as a right hand on the left one's bones: turn it into its mirror image.
  flip(m, v0, i0);
  yield;
  buildGlove(m, id, handBone(false), 'right', fine);
  yield;
  for (let v = v0; v < m.vertices; v++) if (m.mat[v * 4] === KIND.glove) m.mat[v * 4 + 3] = m.si[v * 4] >= handBone(false) ? 1 : 0;
  return m.build(`hands-${id}`);
}

/** Mirror the vertices from `first` on in x, in place. */
function flip(m: HeroMesh, first: number, firstIndex: number): void {
  for (let v = first; v < m.vertices; v++) {
    m.pos[v * 3] = -m.pos[v * 3];
    m.nrm[v * 3] = -m.nrm[v * 3];
    // (Lettering must not come out backwards: its u, kept in the gloss, turns round too.)
    if (m.mat[v * 4] === KIND.decal) m.mat[v * 4 + 1] = 255 - m.mat[v * 4 + 1];
  }
  for (let t = firstIndex; t < m.idx.length; t += 3) {
    const k = m.idx[t + 1];
    m.idx[t + 1] = m.idx[t + 2];
    m.idx[t + 2] = k;
  }
}
