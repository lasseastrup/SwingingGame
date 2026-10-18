import { describe, expect, it } from 'vitest';
import {
  CHART_K,
  CITY_CENTRE,
  CITY_LATITUDE,
  CITY_LONGITUDE,
  GROUND_RADIUS as R,
  arcFromCentre,
  chartToLocal,
  chartToTangent,
  frameAt,
  localToChart,
  newFrame,
  placementMatrix,
  sagitta,
  scaleAt,
} from '../src/world/chart';

const v = () => ({ x: 0, y: 0, z: 0 });
const len = (a: { x: number; y: number; z: number }) => Math.hypot(a.x, a.y, a.z);
const dot = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) =>
  a.x * b.x + a.y * b.y + a.z * b.z;

/** Points across the city and a little beyond it. */
const POINTS: [number, number][] = [
  [0, 0],
  [120, -40],
  [-300, 260],
  [480, 90],
  [-90, -610],
  [700, -700],
];

describe('city chart', () => {
  it('puts the chart origin at the city’s centre, one radius out', () => {
    const p = chartToLocal(0, 0, 0, v());
    expect(len(p)).toBeCloseTo(R, 9);
    expect(Math.asin(p.y / R)).toBeCloseTo(CITY_LATITUDE, 12);
    expect(Math.atan2(-p.z, p.x)).toBeCloseTo(CITY_LONGITUDE, 12);
    expect(dot(p, CITY_CENTRE) / R).toBeCloseTo(1, 12);
  });

  it('runs x east and z south at the centre', () => {
    const f = frameAt(0, 0, newFrame());
    // East at longitude λ is (−sin λ, 0, −cos λ); south has a negative y.
    expect(f.east.x).toBeCloseTo(-Math.sin(CITY_LONGITUDE), 12);
    expect(f.east.y).toBeCloseTo(0, 12);
    expect(f.east.z).toBeCloseTo(-Math.cos(CITY_LONGITUDE), 12);
    expect(f.south.y).toBeLessThan(0);
  });

  it('round-trips chart → local → chart across the city', () => {
    for (const [x, z] of POINTS) {
      for (const y of [0, 2, 150]) {
        const p = chartToLocal(x, y, z, v());
        const c = localToChart(p.x, p.y, p.z, v());
        expect(c.x).toBeCloseTo(x, 6);
        expect(c.y).toBeCloseTo(y, 6);
        expect(c.z).toBeCloseTo(z, 6);
      }
    }
  });

  it('puts the ground on the sphere and heights along the radius', () => {
    for (const [x, z] of POINTS) {
      expect(len(chartToLocal(x, 0, z, v()))).toBeCloseTo(R, 9);
      // A chart height is metres up, wherever the ground's scale is.
      expect(len(chartToLocal(x, 10, z, v())) - R).toBeCloseTo(10, 9);
    }
  });

  it('is conformal on the ground: a small step east or south grows by the same scale, a step up does not', () => {
    for (const [x, z] of POINTS) {
      const h = 1e-3;
      const p = chartToLocal(x, 0, z, v());
      const e = chartToLocal(x + h, 0, z, v());
      const s = chartToLocal(x, 0, z + h, v());
      const up = chartToLocal(x, h, z, v());
      const k = scaleAt(x, z);
      expect(Math.hypot(e.x - p.x, e.y - p.y, e.z - p.z) / h).toBeCloseTo(k, 5);
      expect(Math.hypot(s.x - p.x, s.y - p.y, s.z - p.z) / h).toBeCloseTo(k, 5);
      expect(Math.hypot(up.x - p.x, up.y - p.y, up.z - p.z) / h).toBeCloseTo(1, 5);
    }
  });

  it('scales 1.03 at the centre, 1 about 250 m out and 0.9 at the city’s edge', () => {
    expect(scaleAt(0, 0)).toBeCloseTo(1 / CHART_K, 12);
    expect(scaleAt(0, 0)).toBeGreaterThan(1.02);
    expect(scaleAt(0, 0)).toBeLessThan(1.04);
    expect(Math.abs(scaleAt(250, 0) - 1)).toBeLessThan(0.005);
    expect(scaleAt(0, 480)).toBeGreaterThan(0.89);
    expect(scaleAt(0, 480)).toBeLessThan(0.93);
    // It depends only on the distance from the centre.
    expect(scaleAt(300, 400)).toBeCloseTo(scaleAt(-500, 0), 12);
  });

  it('measures the arc from the centre', () => {
    for (const [x, z] of POINTS) {
      const p = chartToLocal(x, 0, z, v());
      // acos near 1 loses half the digits; 6 places is a tenth of a millimetre on the ground.
      expect(arcFromCentre(x, z)).toBeCloseTo(Math.acos(Math.min(1, dot(p, CITY_CENTRE) / R)), 6);
    }
  });

  it('gives a right-handed orthonormal frame that matches the map’s derivatives', () => {
    for (const [x, z] of POINTS) {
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
    const m = placementMatrix(300, -120);
    const g = chartToLocal(300, 0, -120, v());
    expect(m[12]).toBeCloseTo(g.x, 9);
    expect(m[13]).toBeCloseTo(g.y, 9);
    expect(m[14]).toBeCloseTo(g.z, 9);
    const up = { x: m[4], y: m[5], z: m[6] };
    expect(dot(up, g) / len(g)).toBeCloseTo(1, 12);
    const sunk = placementMatrix(300, -120, 2);
    expect(len({ x: sunk[12], y: sunk[13], z: sunk[14] })).toBeCloseTo(R - 2, 9);
  });

  it('maps a lot corner to the tangent plane of its building, near the local metres', () => {
    const [u, w] = chartToTangent(410, 30, 400, 20);
    const k = scaleAt(400, 20);
    // 10 m east and 10 m south in the chart are about 10·k m in the building's own metres.
    expect(u).toBeCloseTo(10 * k, 1);
    expect(w).toBeCloseTo(10 * k, 1);
  });

  it('measures the curvature a flat footprint has to cover', () => {
    expect(sagitta(0)).toBe(0);
    expect(sagitta(25)).toBeCloseTo((25 * 25) / (2 * R), 2);
  });
});
