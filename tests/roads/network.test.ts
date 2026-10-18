import { describe, expect, it, vi } from 'vitest';
import { generateCityPlan } from '../../src/world/layout/index';
import { MIN_CROSSING_DEG, RADIALS } from '../../src/world/layout/params';
import { buildFlatRoads } from '../../src/world/roads/flat';

vi.setConfig({ testTimeout: 120_000 });

const city = generateCityPlan(1);
const { graph } = city.flat;
const records = city.network.records;

describe('the road network', () => {
  it('has the Ring, eight radials, the Edge Road and the neighbourhoods’ streets', () => {
    const roles = [...records.values()].map((r) => r.role);
    expect(roles.filter((r) => r === 'ring')).toHaveLength(RADIALS);
    expect(roles.filter((r) => r === 'radial')).toHaveLength(RADIALS);
    expect(roles.filter((r) => r === 'edge')).toHaveLength(RADIALS);
    expect(roles.filter((r) => r === 'grid').length).toBeGreaterThanOrEqual(50);
    // The Ring is the boulevard; radials and the Edge Road are avenues.
    for (const r of records.values()) {
      if (r.role === 'ring') expect(r.kind).toBe('boulevard');
      if (r.role === 'radial' || r.role === 'edge') expect(r.kind).toBe('avenue');
      if (r.role === 'grid') expect(r.kind).toBe('street');
    }
  });

  it('makes no dead ends and no L-corners: every stretch of road ends at a junction of three or more arms', () => {
    const byId = new Map(graph.junctions.map((j) => [j.id, j]));
    let checked = 0;
    for (const piece of city.flat.pieces) {
      if (piece.kind !== 'edge') continue;
      const edge = graph.edges.find((e) => e.id === piece.id)!;
      for (const end of [edge.startJunctionId, edge.endJunctionId]) {
        expect(end, `${edge.id} has an open end`).not.toBeNull();
        expect(byId.get(end!)!.arms.length).toBeGreaterThanOrEqual(3);
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(150);
    // No two-armed nodes at all (where two road ends meet end to end).
    expect(graph.junctions.filter((j) => j.arms.length < 3)).toEqual([]);
    // Every road end of the plan is one of the junctions.
    for (const r of city.plan.roads) {
      for (const p of [r.points[0], r.points[r.points.length - 1]]) {
        expect(graph.junctions.some((j) => Math.hypot(j.center.x - p[0], j.center.z - p[1]) < 6), `${r.id} ends nowhere`).toBe(true);
      }
    }
  });

  it('meets every road at a good angle, with junctions well apart', () => {
    let worst = 180;
    for (const j of graph.junctions) {
      // Measured at the gates, where each road leaves the junction.
      for (let a = 0; a < j.arms.length; a++) {
        for (let b = a + 1; b < j.arms.length; b++) {
          const p = j.arms[a].gateHeading;
          const q = j.arms[b].gateHeading;
          const angle = (Math.acos(Math.max(-1, Math.min(1, p.x * q.x + p.z * q.z))) * 180) / Math.PI;
          worst = Math.min(worst, angle);
        }
      }
    }
    // A street meets the road it ends on at MIN_CROSSING_DEG or more; where that road is the Edge
    // Road at one of its bends, the arm on the far side of the bend is turned by the bend too. Well
    // above the road generator's 12° floor either way.
    expect(worst).toBeGreaterThan(MIN_CROSSING_DEG - 12);
    const js = graph.junctions;
    let closest = Infinity;
    for (let i = 0; i < js.length; i++) {
      for (let k = i + 1; k < js.length; k++) closest = Math.min(closest, Math.hypot(js[i].center.x - js[k].center.x, js[i].center.z - js[k].center.z));
    }
    expect(closest).toBeGreaterThan(25);
  });

  it('builds every stretch of road and every junction it moves exactly as building it again would', () => {
    // The cache moves a piece built once to wherever its key repeats. Build without it and compare
    // every moved piece's paving (paint aside: a moved edge keeps its template's dash phase).
    const fresh = buildFlatRoads(city.network.network, { noCache: true });
    const freshById = new Map(fresh.pieces.map((p) => [p.id, p]));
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
    }
  });
});
