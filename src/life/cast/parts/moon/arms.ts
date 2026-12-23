/**
 * What the Moon has besides itself, drawn by the puppets' program (puppet/material.ts): two arms that
 * somebody gave it back, and the letters that rise from it when it sleeps.
 *
 * Body space is the Moon's own, in radii: x to its left, y up, z the way it looks. The gloves are the
 * car's, ribbons and all, and one of them holds a car: from there it is a wall of cotton, whose weave,
 * seam and lines the shader draws (`MODE.cotton`), since nothing else says how large a white hand is.
 */
import { MODE, PuppetGeometryBuilder } from '../../puppet/geometry';
import { INK, LIMB, NODE } from '../../puppet/layout';
import { baseLook, type Look } from '../../puppet/look';
import { nodes } from '../../puppet/rig';
import { Shape, along, curve, type V3 } from '../../puppet/shape';
import type { ModelSource } from '../../troupe';
import { hypot } from '../../puppet/hypot';

const { max } = Math;

/** Radii of the Moon to a unit of the hand (which is a fifth of one from wrist to fingertip). */
export const GLOVE = 2.5;
/** The hose, in radii of the Moon. */
export const HOSE = 0.078;
/** How far from the Moon's middle its hoses begin. */
export const ROOT = 0.9;
/** The middle of the palm, in the hand's own space. */
export const PALM: V3 = [0, 0.068, 0.0425];

type Profile = readonly (readonly [number, number])[];

/** A profile turned finely, `n` rings to each of its points: up there a corner in it is as long as a car. */
const fine = (profile: Profile, n: number): [number, number][] => curve(profile.map(([r, y]): V3 => [r, y, 0]), n).map(([r, y]) => [max(0, r), y]);

function glove(b: PuppetGeometryBuilder, right: boolean, near: boolean): void {
  const node = right ? NODE.handR : NODE.handL;
  const white = INK.skin;
  const cotton = near ? MODE.cotton : MODE.plain;
  const g = new Shape(near ? 1 : 0.6).on(node).ink(white, 0.2);
  // A cushion, broader where the fingers begin.
  g.lathe(
    near
      ? fine([[0.03, -0.012], [0.041, -0.004], [0.053, 0.012], [0.064, 0.036], [0.0715, 0.064], [0.0735, 0.088], [0.0685, 0.108], [0.054, 0.122], [0.032, 0.13], [0, 0.132]], 3)
      : [[0.036, -0.012], [0.056, 0.016], [0.071, 0.062], [0.071, 0.098], [0.045, 0.126], [0, 0.132]],
    { sz: 0.56, e: 2.5 },
  );
  // The cuff, turned back, with a ribbon in the colour of the hand (they were the car's).
  g.lathe(
    near
      ? fine([[0.032, 0.012], [0.045, 0.004], [0.052, -0.01], [0.0585, -0.028], [0.0685, -0.041], [0.0775, -0.041], [0.0805, -0.032], [0.0745, -0.02], [0.062, -0.008], [0.05, 0.008], [0.036, 0.018]], 2)
      : [[0.034, 0.01], [0.056, -0.026], [0.078, -0.041], [0.078, -0.028], [0.05, 0.008]],
  );
  b.shape(g, near ? 48 : 10, cotton);
  const trim = new Shape(1).on(node).ink(right ? INK.hat2 : INK.hat, 0.4);
  const ribbon: Profile = [[0.056, -0.0165], [0.0665, -0.019], [0.0715, -0.012], [0.065, -0.004], [0.052, 0.002]];
  b.shape(trim.lathe(near ? fine(ribbon, 2) : ribbon), near ? 48 : 10);
  if (near) {
    // Three seams on the back: that is what makes it a glove.
    const seams = new Shape(1).on(node).ink(INK.line, 0.2);
    for (const i of [-1, 0, 1]) seams.tube(curve([[i * 0.026, 0.056, -0.0405], [i * 0.028, 0.076, -0.0425], [i * 0.0305, 0.096, -0.0405]], 4), 0.0034, { cap: 3 });
    b.shape(seams, 12);
  }
  // Fingers, along +y from their knuckles: the shader spreads and curls them.
  for (let f = 0; f < 4; f++) {
    const thumb = f === 3;
    const long = thumb ? 0.058 : f === 1 ? 0.083 : 0.073;
    const r = thumb ? 0.0285 : 0.0275;
    const path: V3[] = near ? [[0, -0.012, 0], [0, long * 0.25, 0], [0, long * 0.6, 0], [0, long, 0]] : [[0, -0.01, 0], [0, long, 0]];
    const thick = [r * 0.9, r * 0.98, r * 1.06, r * 1.02];
    const finger = near ? new Shape(1).tube(curve(path, 2), along(thick, 2), { cap: 7 }) : new Shape(1).tube(path, r, { cap: 2 });
    b.finger(right, f, finger, near ? 26 : 6, white, 0.2, cotton);
  }
}

export const MOON_ARMS: ModelSource = {
  key: 'moon-arms',
  build(near, instances) {
    const b = new PuppetGeometryBuilder();
    for (const right of [false, true]) {
      const n = near ? 46 : 18;
      // It sets out from under the ground (`ROOT`) and is stouter where it comes up.
      const rings: [number, number][] = [];
      for (let i = 0; i <= n; i++) rings.push([i / n, 1 + 0.42 * Math.max(0, 1 - (i / n) / 0.24) ** 2]);
      b.free(right ? LIMB.armR : LIMB.armL, near ? 32 : 9, rings, INK.top, MODE.plain, 0.7);
      glove(b, right, near);
    }
    return b.build(instances);
  },
};

/** Three Zs, on the free nodes a, b and c, a unit high. */
export const MOON_ZS: ModelSource = {
  key: 'moon-zs',
  build(near, instances) {
    const b = new PuppetGeometryBuilder();
    for (const node of [NODE.a, NODE.b, NODE.c]) {
      const z = new Shape(1).on(node).ink(INK.sole, 0.5);
      const cap = near ? 3 : 2;
      z.capsule([-0.33, 0.4, 0], [0.33, 0.4, 0], 0.155, 0.15, { cap });
      z.capsule([0.31, 0.36, 0], [-0.31, -0.36, 0], 0.13, 0.13, { cap });
      z.capsule([-0.33, -0.4, 0], [0.35, -0.4, 0], 0.15, 0.155, { cap });
      b.shape(z, near ? 12 : 7);
    }
    return b.build(instances);
  },
};

export function moonLook(): Look {
  const l = baseLook();
  l.ink = {
    // (The car's own rubber is all but black, and so is the sky up there.)
    top: 0x3b3a49,
    // White, but the sun up there is what the Moon is lit for, and it is half as light as this.
    skin: 0xe6e2da,
    palm: 0xe6e2da,
    line: 0x34333c,
    hat: 0x22d3ee,
    hat2: 0xff3fa4,
    sole: 0xdfe6ff,
  };
  return l;
}

/** Set a node by where it is, the way its palm looks and the way its fingers point (neither has to be a unit, nor square to the other). */
export function aimNode(node: number, x: number, y: number, z: number, nx: number, ny: number, nz: number, fx: number, fy: number, fz: number, k: number): void {
  const o = node * 12;
  let l = max(1e-6, hypot(fx, fy, fz));
  fx /= l;
  fy /= l;
  fz /= l;
  const d = nx * fx + ny * fy + nz * fz;
  nx -= fx * d;
  ny -= fy * d;
  nz -= fz * d;
  l = max(1e-6, hypot(nx, ny, nz));
  nx /= l;
  ny /= l;
  nz /= l;
  nodes[o] = (fy * nz - fz * ny) * k;
  nodes[o + 1] = fx * k;
  nodes[o + 2] = nx * k;
  nodes[o + 3] = x;
  nodes[o + 4] = (fz * nx - fx * nz) * k;
  nodes[o + 5] = fy * k;
  nodes[o + 6] = ny * k;
  nodes[o + 7] = y;
  nodes[o + 8] = (fx * ny - fy * nx) * k;
  nodes[o + 9] = fz * k;
  nodes[o + 10] = nz * k;
  nodes[o + 11] = z;
}
