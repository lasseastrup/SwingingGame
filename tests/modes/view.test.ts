/**
 * The modes' view without a renderer (src/modes/view.ts): at most four meshes whatever the mode, sparks
 * hidden once collected, rings shown for a ring run and the Summit's goal, a line for every challenge.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { GameEvent } from '../../src/contracts/game';
import { ChallengeMode } from '../../src/modes/challenge';
import { FreeSwingMode } from '../../src/modes/free';
import { ModesView } from '../../src/modes/view';
import type { RingCourse, Spark, SummitCourse } from '../../src/world/content/types';
import { at, descriptor, east, placement, snapAt } from './helpers';

const sparks: Spark[] = Array.from({ length: 20 }, (_, i) => ({ id: i, position: at(1000 + i * 30, 15, 0), kind: 'street' as const }));
const rings: RingCourse = {
  id: 'r',
  kind: 'rings',
  start: placement(1000, 0),
  path: [at(1000, 0, 0), at(1400, 0, 0)],
  length: 400,
  rings: [1100, 1200, 1300].map((x, index) => ({ index, center: at(x, 15, 0), normal: east(x, 0), radius: 6, along: x - 1000, turnBefore: false })),
};

/** Meshes that would draw: visible, with something in them. */
function draws(root: THREE.Object3D): string[] {
  const out: string[] = [];
  root.traverseVisible((o) => {
    const m = o as THREE.InstancedMesh;
    if ((o as THREE.Mesh).isMesh && (m.count === undefined || m.count > 0)) out.push(o.name);
  });
  return out;
}

describe('ModesView', () => {
  it('draws only the sparks in Free Swing, and pops a collected one away', () => {
    const view = new ModesView({ sparks });
    const mode = new FreeSwingMode(sparks, placement(1000, 0), { collected: [3] });
    view.setMode(mode);
    expect(draws(view.root)).toEqual(['modes-sparks']);
    const pop = view['sparks']['popAt'] as Float32Array;
    expect(pop[3]).toBe(1);
    expect(pop[4]).toBe(0);
    const out: GameEvent[] = [];
    mode.update(1 / 60, snapAt(1119, 15, 0, 0), [], out);
    mode.update(1 / 60, snapAt(1121, 15, 0, 0.1), [], out);
    for (const e of out) view.onEvent(e);
    expect(out[0]).toMatchObject({ type: 'collect', id: 4 });
    expect(pop[4]).toBeGreaterThan(0);
    view.update(1);
    // The pop runs in onBeforeRender; call it as a render would.
    view['sparks'].mesh.onBeforeRender(null as never, null as never, null as never, null as never, null as never, null as never);
    expect(pop[4]).toBe(1);
    view.dispose();
  });

  it('draws rings, the arrow and the start line for a ring run, in four draw calls at most', () => {
    const view = new ModesView({ sparks });
    const mode = new ChallengeMode(descriptor('r', 'rings'), rings);
    view.setMode(mode);
    expect(draws(view.root).sort()).toEqual(['modes-arrow', 'modes-line', 'modes-rings']);
    expect(view['rings'].mesh.count).toBe(3);
    const arrow = view['arrowMaterial'].uniforms.uDir.value as THREE.Vector3;
    // The arrow points from the first ring toward the second: east.
    const e = east(1100, 0);
    expect(arrow.x * e.x + arrow.y * e.y + arrow.z * e.z).toBeGreaterThan(0.99);
    view.dispose();
  });

  it('shows the Summit goal as a ring round the tip, with no arrow', () => {
    const view = new ModesView({ sparks });
    const summit: SummitCourse = { id: 'summit', kind: 'summit', start: placement(430, 0), path: [at(430, 0, 0)], length: 200, goal: at(430, 180, 40), goalRadius: 6 };
    view.setMode(new ChallengeMode(descriptor('summit', 'summit'), summit));
    view.update(1 / 60);
    expect(draws(view.root).sort()).toEqual(['modes-line', 'modes-rings']);
    view.setMode(null);
    expect(draws(view.root)).toEqual([]);
    view.dispose();
  });
});
