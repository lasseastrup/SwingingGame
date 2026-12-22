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
import { type Clay, type ClayMesh, box, capsule, egg, lerp, meshClay, smin, smoothstep } from '../clay';
import { HERO_COLORS } from '../model';
import { FINGERS, THUMB } from './hands';
import { HeroMesh, KIND, type Look, type Profile, type WeighAt, placed, rounded } from './mesh';
import { ARM_RINGS, HAND, armBone, handBone } from './rig';

const SIDES = 10;

/** How a pair catches the light: weave (0 cotton, 1 knit, 2 none), gloss, clear coat, metal; and the arms that go with it. */
export interface GloveFinish {
  weave: number;
  gloss: number;
  coat: number;
  metal: number;
  /** sRGB. */
  arm: number;
  /** A knitted sleeve instead of rubber: its second colour. */
  sleeve?: number;
  /** Light of its own (0 … 1). */
  glow?: number;
}

const RUBBER = 0x24232a;

export const GLOVE_FINISH: Readonly<Record<GlovesId, GloveFinish>> = {
  white: { weave: 0, gloss: 0.18, coat: 0, metal: 0, arm: RUBBER },
  wool: { weave: 1, gloss: 0.03, coat: 0, metal: 0, arm: 0xfff3dc, sleeve: 0xff6b57 },
  mittens: { weave: 1, gloss: 0.05, coat: 0, metal: 0, arm: 0xf3e3c4, sleeve: 0xd2433f },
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
};

/** Pairs whose fingers are a jaw: they talk (hero/hands.ts shapes are read as an open or a shut mouth). */
export const isPuppet = (id: GlovesId): boolean => id === 'socks';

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

const palmClay = (h: HandForm): Clay => (x, y, z) => {
  // Narrow at the wrist, widest at the knuckles, the back a little domed.
  const w = lerp(0.066, 0.1, smoothstep(0, 0.13, z));
  let d = box((x * 0.1) / w, y + 0.06 * x * x, z - 0.082, 0.1, h.thick, 0.092, Math.min(0.046, h.thick * 0.95));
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
    let d = smin(palm(x, y, z), f, h.web);
    d = smin(d, thumb(x, y, z), 0.026);
    // Open at the wrist, inside the cuff.
    return d;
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

const bounds = (r = 0) => ({ min: [-0.17 - r, -0.1 - r, -0.03 - r] as [number, number, number], max: [0.22 + r, 0.1 + r, 0.4 + r] as [number, number, number] });

const cache = new Map<string, ClayMesh>();
function hand(key: string, f: Clay, cell: number, grow = 0): ClayMesh {
  let m = cache.get(`${key}${cell}`);
  if (!m) {
    m = meshClay(f, { ...bounds(grow), cell, aoReach: 0.12 });
    cache.set(`${key}${cell}`, m);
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

/** One right-hand glove of each kind, for bones from `b`. */
function buildGlove(m: HeroMesh, id: GlovesId, b: number, side: 'left' | 'right', fine: boolean): void {
  const S = fine ? 2 : 1;
  const cell = fine ? 0.0105 : 0.0165;
  const cuff = b + HAND.cuff;
  const glove = (color: number, o: Partial<Look> = {}): Look => ({ kind: KIND.glove, color, gloss: 0.18, ...o });
  switch (id) {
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

/** Both arms with a pair of gloves on. */
export function buildHands(id: GlovesId, fine = false): THREE.BufferGeometry {
  const m = new HeroMesh();
  buildArms(m, fine);
  const v0 = m.vertices;
  const i0 = m.idx.length;
  buildGlove(m, id, handBone(true), 'left', fine);
  // Built as a right hand on the left one's bones: turn it into its mirror image.
  flip(m, v0, i0);
  buildGlove(m, id, handBone(false), 'right', fine);
  for (let v = v0; v < m.vertices; v++) if (m.mat[v * 4] === KIND.glove) m.mat[v * 4 + 3] = m.si[v * 4] >= handBone(false) ? 1 : 0;
  return m.build(`hands-${id}`);
}

/** Mirror the vertices from `first` on in x, in place. */
function flip(m: HeroMesh, first: number, firstIndex: number): void {
  for (let v = first; v < m.vertices; v++) {
    m.pos[v * 3] = -m.pos[v * 3];
    m.nrm[v * 3] = -m.nrm[v * 3];
  }
  for (let t = firstIndex; t < m.idx.length; t += 3) {
    const k = m.idx[t + 1];
    m.idx[t + 1] = m.idx[t + 2];
    m.idx[t + 2] = k;
  }
}
