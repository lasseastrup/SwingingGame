import { describe, expect, it, vi } from 'vitest';
import { CIRCUMFERENCE } from '../../src/world/chart';
import { generateCityPlan } from '../../src/world/layout/index';
import { AVENUE_Z } from '../../src/world/layout/params';
import { buildFlatRoads, isKept } from '../../src/world/roads/flat';
import type { Junction } from '../../src/vendor/roads/graph/NetworkGraph';

vi.setConfig({ testTimeout: 120_000 });

const city = generateCityPlan(1);
const { graph } = city.flat;
const records = city.network.records;
const kept = (j: Junction) => isKept(j.center.x);
const keptJunctions = graph.junctions.filter(kept);

describe('the road network', () => {
  it('has about forty streets, five avenues and one boulevard', () => {
    expect(city.plan.streets.length).toBeGreaterThanOrEqual(38);
    expect(city.plan.streets.length).toBeLessThanOrEqual(46);
    const kinds = [...records.values()].filter((r) => r.copy === 0).map((r) => r.kind);
    expect(kinds.filter((k) => k === 'avenue')).toHaveLength(AVENUE_Z.length);
    expect(kinds.filter((k) => k === 'boulevard')).toHaveLength(1);
  });

  it('spaces streets 80–130 m apart, narrowest in the old town', () => {
    const xs = city.plan.streets.map((s) => s.x);
    for (let i = 0; i < xs.length; i++) {
      const gap = (i + 1 < xs.length ? xs[i + 1] : xs[0] + CIRCUMFERENCE) - xs[i];
      expect(gap).toBeGreaterThanOrEqual(80);
      expect(gap).toBeLessThanOrEqual(130);
    }
  });

  it('makes no dead ends and no L-corners: every kept stretch of road ends at a junction of three or more arms', () => {
    const byId = new Map(graph.junctions.map((j) => [j.id, j]));
    let checked = 0;
    for (const piece of city.flat.pieces) {
      if (!piece.kept || piece.kind !== 'edge') continue;
      const edge = graph.edges.find((e) => e.id === piece.id)!;
      for (const end of [edge.startJunctionId, edge.endJunctionId]) {
        expect(end, `${edge.id} has an open end`).not.toBeNull();
        expect(byId.get(end!)!.arms.length).toBeGreaterThanOrEqual(3);
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(300);
    // No two-armed nodes at all in the kept city (where two road ends meet end to end).
    expect(keptJunctions.filter((j) => j.arms.length < 3)).toEqual([]);
  });

  it('ends every street in a tee on an avenue', () => {
    let tees = 0;
    for (const j of keptJunctions) {
      for (const arm of j.arms) {
        const r = records.get(arm.splineId)!;
        if (r.kind !== 'street' || !arm.terminal) continue;
        expect(j.arms).toHaveLength(3);
        const others = j.arms.filter((a) => a !== arm).map((a) => records.get(a.splineId)!.kind);
        expect(others).toEqual(['avenue', 'avenue']);
        tees++;
      }
    }
    // Two per street, and two more for each of the park's interrupted streets.
    expect(tees).toBe(2 * city.plan.streets.length + 4);
  });

  it('crosses the grid with the boulevard at angles well above the 12° floor, clear of other junctions', () => {
    const angles: number[] = [];
    for (const j of keptJunctions) {
      const boulevard = j.arms.filter((a) => records.get(a.splineId)!.kind === 'boulevard');
      if (boulevard.length === 0) continue;
      // Measured at the gates, where each road leaves the junction: the boulevard bends inside
      // its junctions, so the node's own tangent is an average of the two runs it joins.
      for (const b of boulevard) {
        for (const o of j.arms.filter((a) => records.get(a.splineId)!.kind !== 'boulevard')) {
          const cos = Math.abs(b.gateHeading.x * o.gateHeading.x + b.gateHeading.z * o.gateHeading.z);
          angles.push((Math.acos(Math.min(1, cos)) * 180) / Math.PI);
        }
      }
    }
    expect(angles.length).toBeGreaterThan(20);
    expect(Math.min(...angles)).toBeGreaterThan(20);
    // Varied, not one angle repeated.
    expect(Math.max(...angles) - Math.min(...angles)).toBeGreaterThan(15);
    for (let i = 0; i < keptJunctions.length; i++) {
      for (let k = i + 1; k < keptJunctions.length; k++) {
        const a = keptJunctions[i].center, b = keptJunctions[k].center;
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(45);
      }
    }
  });

  it('builds every stretch of road and every junction it moves exactly as building it again would', () => {
    // The cache moves a piece built once to wherever its key repeats. Build without it and compare
    // every moved piece's paving (paint aside: a moved edge keeps its template's dash phase).
    const fresh = buildFlatRoads(city.network.network, { noCache: true });
    const freshById = new Map(fresh.pieces.map((p) => [p.id, p]));
    let compared = 0;
    for (const piece of city.flat.pieces) {
      if (!piece.offset) continue;
      const other = freshById.get(piece.id)!;
      const materials = piece.kind === 'junction' ? ['asphalt', 'concrete', 'grass', 'paintWhite', 'paintYellow'] : ['asphalt', 'concrete', 'grass'];
      for (const m of materials) {
        const a = piece.buckets.get(m as never);
        const b = other.buckets.get(m as never);
        expect(a?.triangles.length ?? 0, `${piece.id} ${m}`).toBe(b?.triangles.length ?? 0);
        if (!a || !b) continue;
        expect([...a.triangles]).toEqual([...b.triangles]);
        let worst = 0;
        for (let k = 0; k < a.positions.length; k += 3) {
          worst = Math.max(
            worst,
            Math.abs(a.positions[k] + piece.offset[0] - b.positions[k]),
            Math.abs(a.positions[k + 1] - b.positions[k + 1]),
            Math.abs(a.positions[k + 2] + piece.offset[1] - b.positions[k + 2]),
          );
        }
        // A tenth of a millimetre: the road generator refines junction contacts to tolerances, so
        // two copies of one crossing agree to a few micrometres, not to the last bit.
        expect(worst, `${piece.id} ${m}`).toBeLessThan(1e-4);
      }
      compared++;
    }
    expect(compared).toBeGreaterThan(400);
  });
});
