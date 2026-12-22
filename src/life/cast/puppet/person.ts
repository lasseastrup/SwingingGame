/**
 * An ordinary citizen's geometry, at two levels of detail: the parts everybody has, and three empty
 * grids for hair, hat and whatever they are carrying (wardrobe.ts). About 3 000 triangles near, 600
 * far away; people without a hat pay for its vertices but draw none of its triangles.
 */
import type { InstancedBufferGeometry } from 'three';
import { MODE, PuppetGeometryBuilder } from './geometry';
import { INK, KIND, LIMB, NODE } from './layout';
import { Shape } from './shape';
import { SLOT_GRID, SLOT_INDEX, wardrobe, type SlotName } from './wardrobe';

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
  const w = wardrobe();
  for (const slot of Object.keys(SLOT_GRID) as SlotName[]) {
    const [segments, rings] = SLOT_GRID[slot][near ? 0 : 1];
    b.slot(SLOT_INDEX[slot], w.column(slot, near ? 0 : 1), segments, rings);
  }
  return b.build(instances);
}
