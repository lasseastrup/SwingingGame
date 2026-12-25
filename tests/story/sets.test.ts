/** The stage furniture: every piece can be had, put somewhere, moved, and given back. */
import { describe, expect, it } from 'vitest';
import type { PieceKind } from '../../src/story/pieces';
import { SetPieces } from '../../src/story/sets';

const KINDS: readonly PieceKind[] = [
  'podium', 'lectern', 'deliveryBay', 'hat', 'smallHat', 'clamp', 'clampomatic', 'wreckage', 'pen', 'pram', 'questionMark',
  'finish', 'beacon', 'nanasHouse', 'arm', 'longArm', 'balloon', 'hungTable', 'iceCream', 'letters', 'sunglasses', 'lostGlove', 'tornBoard',
];

const GROUND = { x: 0, y: 700, z: 0 };
const NORTH = { x: 0, y: 0, z: -1 };

describe('The property department', () => {
  const sets = new SetPieces();

  it.each(KINDS)('has a %s, and takes it back', (kind) => {
    const before = sets.batch.drawn.instances;
    const p = sets.make(kind, { text: 'Q', seed: 3, colour: 0xff6b57 });
    sets.update(1 / 60);
    // Nothing is drawn before it has been put somewhere: it would stand in the middle of the planet.
    expect(sets.hoses.mesh.visible).toBe(false);
    p.place(GROUND, NORTH);
    p.reachTo({ x: 0, y: 703, z: -8 });
    for (const [k, v] of [['door', 1], ['light', 0.5], ['jaw', 1], ['heat', 1], ['roll', 2], ['grip', 1]] as const) p.set(k, v);
    p.turn(0.2, 0.4, -0.1);
    p.scale(1.4);
    for (let i = 0; i < 4; i++) sets.update(1 / 60);
    p.visible = false;
    sets.update(1 / 60);
    p.visible = true;
    p.remove();
    p.remove();
    sets.update(1 / 60);
    expect(sets.hoses.mesh.visible).toBe(false);
    expect(sets.batch.drawn.instances).toBe(before);
  });

  it('puts up the credits, fifty letters at a time, without running out', () => {
    const made = [];
    for (const c of 'CARPIPOLIVEMAYORLEGSNORMBOBINSGARYNANAMOONYOU') {
      const p = sets.make('letters', { text: c, seed: made.length });
      p.place(GROUND, NORTH);
      made.push(p);
    }
    sets.update(1 / 60);
    for (const p of made) p.remove();
    for (let i = 0; i < 600; i++) sets.make('hat').remove();
    const again = sets.make('nanasHouse');
    again.place(GROUND, NORTH);
    sets.update(1 / 60);
    again.remove();
  });
});
