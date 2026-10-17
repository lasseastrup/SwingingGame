import { describe, expect, it, vi } from 'vitest';
import polygonClipping from 'polygon-clipping';
import { shoelace2, type CityLayout, type Lot } from '../../src/contracts/city';
import { CIRCUMFERENCE, BELT_HALF_WIDTH_Z } from '../../src/world/chart';
import { generateCityLayout, generateCityPlan } from '../../src/world/layout/index';
import { PavingIndex } from '../../src/world/layout/clearance';
import { AVENUE_Z, DISTRICT_ORDER } from '../../src/world/layout/params';
import { centroid, edgeLength, interiorAngle, simple } from '../../src/world/layout/polygon';

// Building the city takes a second or two; under a loaded machine several times that.
vi.setConfig({ testTimeout: 120_000 });

const city = generateCityPlan(1);
const layout = city.layout;

/** A stable text form of a layout, for comparing two runs. */
function hash(l: CityLayout): string {
  return JSON.stringify(l, (_k, v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v));
}

describe('the city layout', () => {
  it('is deterministic per seed', () => {
    const again = generateCityLayout(1);
    expect(hash(again)).toBe(hash(layout));
    const other = generateCityLayout(2);
    expect(hash(other)).not.toBe(hash(layout));
    // A different seed changes the lots, not just one number.
    expect(other.lots.length === layout.lots.length && hash({ ...other, seed: 1 }) === hash(layout)).toBe(false);
  });

  it('has six districts in order round the belt, each a sixth of it', () => {
    expect(layout.districts.map((d) => d.id)).toEqual([...DISTRICT_ORDER]);
    for (let i = 0; i < layout.districts.length; i++) {
      const d = layout.districts[i];
      expect(d.x0).toBeGreaterThanOrEqual(0);
      expect(d.x0).toBeLessThan(CIRCUMFERENCE);
      expect(d.x1 - d.x0).toBeCloseTo(CIRCUMFERENCE / 6, 6);
      const next = layout.districts[(i + 1) % layout.districts.length];
      expect(Math.abs(((next.x0 - d.x1) % CIRCUMFERENCE + CIRCUMFERENCE) % CIRCUMFERENCE)).toBeLessThan(1e-6);
    }
  });

  it('makes lots that meet the contract', () => {
    expect(layout.lots.length).toBeGreaterThan(1200);
    layout.lots.forEach((lot, i) => {
      expect(lot.id).toBe(i);
      expect(shoelace2(lot.outline)).toBeGreaterThan(0);
      expect(simple(lot.outline)).toBe(true);
      for (let k = 0; k < lot.outline.length; k++) {
        expect(edgeLength(lot.outline, k)).toBeGreaterThanOrEqual(0.3);
        expect(interiorAngle(lot.outline, k)).toBeGreaterThanOrEqual(70);
      }
      expect(lot.frontEdge).toBeGreaterThanOrEqual(0);
      expect(lot.frontEdge).toBeLessThan(lot.outline.length);
      expect(lot.storeys[0]).toBeGreaterThanOrEqual(1);
      expect(lot.storeys[1]).toBeGreaterThanOrEqual(lot.storeys[0]);
      expect(Number.isInteger(lot.seed)).toBe(true);
      // One period: starts in [0, C) and may run past its end.
      const minX = Math.min(...lot.outline.map((p) => p[0]));
      expect(minX).toBeGreaterThanOrEqual(0);
      expect(minX).toBeLessThan(CIRCUMFERENCE);
      // Inside the flattened belt.
      for (const [, z] of lot.outline) expect(Math.abs(z)).toBeLessThan(BELT_HALF_WIDTH_Z);
    });
  });

  it('puts each lot in the district its centre is in', () => {
    for (const lot of layout.lots) {
      const [cx] = centroid(lot.outline);
      const d = layout.districts.find((s) => {
        const rel = (((cx - s.x0) % CIRCUMFERENCE) + CIRCUMFERENCE) % CIRCUMFERENCE;
        return rel < s.x1 - s.x0;
      });
      expect(d?.id).toBe(lot.district);
    }
  });

  it('keeps every lot at least 1 m from every road surface, with no paving inside one', () => {
    // Every paved triangle (asphalt, kerbs and footways, the median's grass), not just footways.
    const all = new PavingIndex(city.flat.pieces, ['asphalt', 'concrete', 'grass']);
    let closest = Infinity;
    for (const lot of layout.lots) {
      expect(all.overlaps(lot.outline), `lot ${lot.id} overlaps paving`).toBe(false);
      const d = all.clearance(lot.outline, 3);
      closest = Math.min(closest, d);
      expect(d, `lot ${lot.id} is ${d.toFixed(3)} m from the road`).toBeGreaterThanOrEqual(1);
    }
    expect(closest).toBeLessThan(1.6);
  });

  it('never overlaps one lot with another', () => {
    const cell = 50;
    const grid = new Map<string, Lot[]>();
    const boxes = new Map<number, [number, number, number, number]>();
    for (const lot of layout.lots) {
      const xs = lot.outline.map((p) => p[0]);
      const zs = lot.outline.map((p) => p[1]);
      const box: [number, number, number, number] = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
      boxes.set(lot.id, box);
      for (let gx = Math.floor(box[0] / cell); gx <= Math.floor(box[2] / cell); gx++) {
        for (let gz = Math.floor(box[1] / cell); gz <= Math.floor(box[3] / cell); gz++) {
          const k = `${gx},${gz}`;
          const list = grid.get(k) ?? [];
          list.push(lot);
          grid.set(k, list);
        }
      }
    }
    // Lots that run past the seam also meet lots at the start of the period.
    const shifted = (l: Lot) => l.outline.map(([x, z]) => [x - CIRCUMFERENCE, z] as [number, number]);
    let pairs = 0;
    const checked = new Set<string>();
    for (const list of grid.values()) {
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const a = list[i], b = list[j];
          const key = `${Math.min(a.id, b.id)}:${Math.max(a.id, b.id)}`;
          if (checked.has(key)) continue;
          checked.add(key);
          const ba = boxes.get(a.id)!, bb = boxes.get(b.id)!;
          // Neighbours: boxes within 8 m of each other (lots stand apart, so most boxes do not touch).
          const m = 8;
          if (ba[0] > bb[2] + m || bb[0] > ba[2] + m || ba[1] > bb[3] + m || bb[1] > ba[3] + m) continue;
          pairs++;
          const overlap = polygonClipping.intersection([closed(a.outline)], [closed(b.outline)]);
          expect(areaOf(overlap), `lots ${a.id} and ${b.id} overlap`).toBeLessThan(0.01);
        }
      }
    }
    const pastSeam = layout.lots.filter((l) => Math.max(...l.outline.map((p) => p[0])) > CIRCUMFERENCE);
    for (const a of pastSeam) {
      for (const b of layout.lots) {
        if (Math.min(...b.outline.map((p) => p[0])) > 200) continue;
        const overlap = polygonClipping.intersection([closed(shifted(a))], [closed(b.outline)]);
        expect(areaOf(overlap), `lots ${a.id} and ${b.id} overlap across the seam`).toBeLessThan(0.01);
      }
    }
    expect(pairs).toBeGreaterThan(layout.lots.length);
  });

  it('reserves the landmarks', () => {
    const needles = layout.lots.filter((l) => l.landmark === 'needle');
    expect(needles).toHaveLength(1);
    expect(needles[0].district).toBe('downtown');
    expect(Math.abs(centroid(needles[0].outline)[1])).toBeLessThan(80);
    const cranes = layout.lots.filter((l) => l.landmark === 'crane');
    expect(cranes.length).toBeGreaterThanOrEqual(2);
    expect(cranes.length).toBeLessThanOrEqual(4);
    for (const c of cranes) expect(c.district).toBe('harbour');
    const towers = layout.lots.filter((l) => l.landmark === 'waterTower');
    expect(towers.length).toBeGreaterThanOrEqual(1);
    expect(towers.length).toBeLessThanOrEqual(3);
    for (const t of towers) expect(t.district).toBe('harbour');
  });

  it('builds tallest at the equator and downtown', () => {
    const at = (district: string, near: boolean) =>
      layout.lots.filter((l) => l.district === district && !l.landmark && (Math.abs(centroid(l.outline)[1]) < 100) === near);
    const mean = (ls: Lot[]) => ls.reduce((s, l) => s + l.storeys[1], 0) / ls.length;
    expect(mean(at('downtown', true))).toBeGreaterThan(mean(at('downtown', false)));
    expect(mean(at('downtown', true))).toBeGreaterThan(mean(at('midtown', true)));
    expect(mean(at('midtown', true))).toBeGreaterThan(mean(at('oldtown', true)));
  });

  it('has a park two blocks by three, and street lines sampled every 10 m or less', () => {
    expect(layout.parks.length).toBe(2);
    for (const park of layout.parks) expect(shoelace2(park)).toBeGreaterThan(2 * 30_000);
    const avenues = layout.streets.filter((s) => s.kind === 'avenue');
    expect(avenues.map((a) => a.points[0][1])).toEqual([...AVENUE_Z]);
    for (const a of avenues) expect(a.closed).toBe(true);
    expect(layout.streets.filter((s) => s.kind === 'boulevard')).toHaveLength(1);
    expect(layout.streets.filter((s) => s.kind === 'street').length).toBeGreaterThanOrEqual(40);
    for (const s of layout.streets) {
      expect(s.width).toBeGreaterThan(6);
      const pts = s.closed ? [...s.points, [s.points[0][0] + CIRCUMFERENCE, s.points[0][1]]] : s.points;
      for (let i = 1; i < pts.length; i++) {
        expect(Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])).toBeLessThanOrEqual(10 + 1e-9);
      }
    }
  });
});

function closed(p: [number, number][]): [number, number][] {
  return [...p.map(([x, z]) => [x, z] as [number, number]), [p[0][0], p[0][1]]];
}

function areaOf(mp: [number, number][][][]): number {
  let a = 0;
  for (const poly of mp) {
    for (let r = 0; r < poly.length; r++) {
      const ring = poly[r];
      let s = 0;
      for (let i = 0; i + 1 < ring.length; i++) s += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
      a += (r === 0 ? 1 : -1) * Math.abs(s / 2);
    }
  }
  return a;
}
