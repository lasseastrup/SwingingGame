import { describe, expect, it } from 'vitest';
import {
  BELT_HALF_LATITUDE,
  BELT_HALF_WIDTH_Z,
  CIRCUMFERENCE,
  GROUND_RADIUS as R,
  chartToLocal,
  chartToTangent,
  deltaX,
  frameAt,
  latitudeOfZ,
  localToChart,
  newFrame,
  placementMatrix,
  sagitta,
  scaleAtZ,
  wrapX,
  zOfLatitude,
} from '../src/world/chart';

const v = () => ({ x: 0, y: 0, z: 0 });
const len = (a: { x: number; y: number; z: number }) => Math.hypot(a.x, a.y, a.z);
const dot = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
  a.x * b.x + a.y * b.y + a.z * b.z;

describe('belt chart', () => {
  it('puts the chart origin on the equator at longitude 0, one radius out', () => {
    const p = chartToLocal(0, 0, 0, v());
    expect(p.x).toBeCloseTo(R, 9);
    expect(p.y).toBeCloseTo(0, 9);
    expect(p.z).toBeCloseTo(0, 9);
  });

  it('round-trips chart → local → chart across the belt and the seam', () => {
    for (const x of [0, 1, 1234.5, CIRCUMFERENCE - 0.001, CIRCUMFERENCE / 2]) {
      for (const z of [-BELT_HALF_WIDTH_Z, -100, 0, 37.5, BELT_HALF_WIDTH_Z]) {
        for (const y of [0, 2, 150]) {
          const p = chartToLocal(x, y, z, v());
          const c = localToChart(p.x, p.y, p.z, v());
          expect(deltaX(c.x, x)).toBeCloseTo(0, 6);
          expect(c.y).toBeCloseTo(y, 6);
          expect(c.z).toBeCloseTo(z, 6);
        }
      }
    }
  });

  it('wraps x with the circumference', () => {
    const a = chartToLocal(10, 0, 20, v());
    const b = chartToLocal(10 + CIRCUMFERENCE, 0, 20, v());
    expect(a.x).toBeCloseTo(b.x, 6);
    expect(a.y).toBeCloseTo(b.y, 6);
    expect(a.z).toBeCloseTo(b.z, 6);
    expect(wrapX(-1)).toBeCloseTo(CIRCUMFERENCE - 1, 9);
    expect(deltaX(5, CIRCUMFERENCE - 5)).toBeCloseTo(10, 9);
    expect(deltaX(CIRCUMFERENCE - 5, 5)).toBeCloseTo(-10, 9);
  });

  it('runs north toward negative z, and the belt edges sit at ±26°', () => {
    expect(latitudeOfZ(-100)).toBeGreaterThan(0);
    expect(latitudeOfZ(zOfLatitude(0.3))).toBeCloseTo(0.3, 12);
    expect(latitudeOfZ(-BELT_HALF_WIDTH_Z)).toBeCloseTo(BELT_HALF_LATITUDE, 12);
    expect(BELT_HALF_WIDTH_Z).toBeGreaterThan(320);
    expect(BELT_HALF_WIDTH_Z).toBeLessThan(340);
  });

  it('is conformal: a small step east and a small step south grow by the same scale', () => {
    for (const z of [0, -150, 300]) {
      const h = 1e-3;
      const p = chartToLocal(500, 0, z, v());
      const e = chartToLocal(500 + h, 0, z, v());
      const s = chartToLocal(500, 0, z + h, v());
      const k = scaleAtZ(z);
      expect(Math.hypot(e.x - p.x, e.y - p.y, e.z - p.z) / h).toBeCloseTo(k, 5);
      expect(Math.hypot(s.x - p.x, s.y - p.y, s.z - p.z) / h).toBeCloseTo(k, 5);
      const up = chartToLocal(500, h, z, v());
      expect(Math.hypot(up.x - p.x, up.y - p.y, up.z - p.z) / h).toBeCloseTo(k, 5);
    }
    expect(scaleAtZ(0)).toBe(1);
    expect(scaleAtZ(BELT_HALF_WIDTH_Z)).toBeCloseTo(Math.cos(BELT_HALF_LATITUDE), 12);
  });

  it('gives a right-handed orthonormal frame that matches the map’s derivatives', () => {
    for (const [x, z] of [[0, 0], [1700, -250], [4000, 310]]) {
      const f = frameAt(x, z, newFrame());
      expect(len(f.east)).toBeCloseTo(1, 12);
      expect(len(f.up)).toBeCloseTo(1, 12);
      expect(len(f.south)).toBeCloseTo(1, 12);
      expect(dot(f.east, f.up)).toBeCloseTo(0, 12);
      expect(dot(f.east, f.south)).toBeCloseTo(0, 12);
      expect(dot(f.up, f.south)).toBeCloseTo(0, 12);
      // east × up = south, as x × y = z.
      const c = {
        x: f.east.y * f.up.z - f.east.z * f.up.y,
        y: f.east.z * f.up.x - f.east.x * f.up.z,
        z: f.east.x * f.up.y - f.east.y * f.up.x,
      };
      expect(dot(c, f.south)).toBeCloseTo(1, 12);
      // The frame's axes point the way the chart's axes go.
      const p = chartToLocal(x, 0, z, v());
      const ex = chartToLocal(x + 0.01, 0, z, v());
      const sz = chartToLocal(x, 0, z + 0.01, v());
      const d1 = { x: ex.x - p.x, y: ex.y - p.y, z: ex.z - p.z };
      const d2 = { x: sz.x - p.x, y: sz.y - p.y, z: sz.z - p.z };
      expect(dot(d1, f.east) / len(d1)).toBeCloseTo(1, 6);
      expect(dot(d2, f.south) / len(d2)).toBeCloseTo(1, 6);
      expect(dot(p, f.up) / len(p)).toBeCloseTo(1, 12);
    }
  });

  it('places rigid objects on the ground, standing along the local up', () => {
    const m = placementMatrix(800, -120);
    const g = chartToLocal(800, 0, -120, v());
    expect(m[12]).toBeCloseTo(g.x, 9);
    expect(m[13]).toBeCloseTo(g.y, 9);
    expect(m[14]).toBeCloseTo(g.z, 9);
    const up = { x: m[4], y: m[5], z: m[6] };
    expect(dot(up, g) / len(g)).toBeCloseTo(1, 12);
    const sunk = placementMatrix(800, -120, 2);
    expect(len({ x: sunk[12], y: sunk[13], z: sunk[14] })).toBeCloseTo(R - 2, 9);
  });

  it('maps a lot corner to the tangent plane of its building, near the local metres', () => {
    const [u, w] = chartToTangent(1010, 30, 1000, 20);
    const k = scaleAtZ(20);
    // 10 m east and 10 m south in the chart are about 10·k m in the building's own metres.
    expect(u).toBeCloseTo(10 * k, 1);
    expect(w).toBeCloseTo(10 * k, 1);
    // Across the seam the same holds.
    const [u2] = chartToTangent(5, 0, CIRCUMFERENCE - 5, 0);
    expect(u2).toBeCloseTo(10, 2);
  });

  it('measures the curvature a flat footprint has to cover', () => {
    expect(sagitta(0)).toBe(0);
    expect(sagitta(25)).toBeCloseTo((25 * 25) / (2 * R), 2);
  });
});
