/**
 * An ordinary citizen's geometry, at three levels of detail: the parts everybody has, and three empty
 * grids for hair, hat and whatever they are carrying (wardrobe.ts). About 5 000 triangles near, 1 300
 * far away, 750 at the end of the street; people without a hat pay for its vertices but draw none of
 * its triangles.
 */
import type { InstancedBufferGeometry } from 'three';
import { MODE, PuppetGeometryBuilder } from './geometry';
import { INK, KIND, LIMB, NODE } from './layout';
import { Shape } from './shape';
import { SLOT_GRID, SLOT_INDEX, wardrobe, type Lod } from './wardrobe';

/** A pair of shoes: a rounded toe box on a pale sole. */
export function shoes(b: PuppetGeometryBuilder, segments: number, near: boolean, ink: number = INK.shoe, sole: number = INK.sole, gloss = 0.35): void {
  const s = new Shape(1);
  for (const node of [NODE.footL, NODE.footR]) {
    s.on(node).ink(ink, gloss).blob({ at: [0, 0.038, 0.036], r: [0.066, 0.062, 0.116], from: -0.42, rings: near ? 6 : 4, e: 2.3 });
    if (near) {
      s.blob({ at: [0, 0.062, -0.02], r: [0.054, 0.05, 0.056], rings: 5 });
      s.ink(sole, 0.1).lathe([[0.97, 0], [1.04, 0.004], [1.04, 0.018], [0.98, 0.022]], { at: [0, 0, 0.036], sx: 0.066, sz: 0.118, e: 2.3 });
    }
  }
  b.shape(s, segments, MODE.plain, KIND.node);
}

export function personGeometry(near: boolean, instances: number): InstancedBufferGeometry {
  const b = new PuppetGeometryBuilder();
  b.torso(near ? 16 : 8, near ? 1 : 0.5);
  b.skirt(near ? 16 : 8, near ? 4 : 2);
  b.head(near ? 18 : 10, near ? 13 : 7, near);
  for (const limb of [LIMB.armL, LIMB.armR]) b.hose(limb, near ? 7 : 4, near ? 4 : 2, near ? 6 : 3, INK.top, INK.skin);
  for (const limb of [LIMB.legL, LIMB.legR]) b.hose(limb, near ? 8 : 4, near ? 5 : 2, near ? 3 : 1, INK.bottom, INK.skin);
  for (const right of [false, true]) b.hand(right, near ? 10 : 6, near ? 1 : 0.6, INK.skin, near ? INK.palm : INK.skin);
  shoes(b, near ? 12 : 6, near);
  worn(b, near ? 0 : 1);
  return b.build(instances);
}

/** Somebody at the end of the street: mittens for hands, and nothing that would not be missed. Everybody's shadow, too. */
export function figureGeometry(instances: number): InstancedBufferGeometry {
  const b = new PuppetGeometryBuilder();
  b.torso(8, 0);
  b.skirt(8, 1);
  b.head(8, 5, false);
  for (const limb of [LIMB.armL, LIMB.armR]) b.hose(limb, 4, 1, 2, INK.top, INK.skin);
  for (const limb of [LIMB.legL, LIMB.legR]) b.hose(limb, 4, 1, 1, INK.bottom, INK.skin);
  for (const right of [false, true]) b.hand(right, 5, 0, INK.skin, INK.skin);
  shoes(b, 5, false);
  worn(b, 2);
  return b.build(instances);
}

/** The empty grids of a level of detail. */
function worn(b: PuppetGeometryBuilder, lod: Lod): void {
  const w = wardrobe();
  for (const slot of ['hair', 'hat', 'prop'] as const) {
    const [segments, rings] = SLOT_GRID[slot][lod];
    b.slot(SLOT_INDEX[slot], w.column(slot, lod), segments, rings);
  }
}
