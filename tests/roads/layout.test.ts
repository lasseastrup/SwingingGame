import { describe, expect, it, vi } from 'vitest';
import polygonClipping from 'polygon-clipping';
import { shoelace2, type CityLayout, type Lot } from '../../src/contracts/city';
import { defaultCityOutline } from '../../src/world/planet/config';
import { beyondOutline } from '../../src/world/site';
import { districtAt, generateCityLayout, generateCityPlan } from '../../src/world/layout/index';
import { PavingIndex } from '../../src/world/layout/clearance';
import { centroid, contains, edgeLength, interiorAngle, simple } from '../../src/world/layout/polygon';

// Building the city takes a second or so; under a loaded machine several times that.
vi.setConfig({ testTimeout: 120_000 });

const city = generateCityPlan(1);
const layout = city.layout;
const outline = defaultCityOutline();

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

  it('has all six districts, which tile the city between its Edge Road and the quays', () => {
    expect(new Set(layout.districts.map((d) => d.id))).toEqual(new Set(['downtown', 'midtown', 'oldtown', 'park', 'harbour', 'residential']));
    // Downtown is the middle; the park is inland of the Ring.
    expect(districtAt(layout, 0, 0)).toBe('downtown');
    for (const d of layout.districts) for (const p of d.polygons) expect(shoelace2(p)).toBeGreaterThan(0);
  });

  it('makes lots that meet the contract, all inside the city', () => {
    expect(layout.lots.length).toBeGreaterThan(250);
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
      // On the flat ground: inside the outline, clear of its edge.
      for (const [x, z] of lot.outline) expect(beyondOutline(outline, x, z)).toBeLessThan(-1);
    });
  });

  it('puts each lot in the district its centre is in', () => {
    for (const lot of layout.lots) {
      const [cx, cz] = centroid(lot.outline);
      expect(districtAt(layout, cx, cz)).toBe(lot.district);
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
    const boxes = layout.lots.map((lot) => {
      const xs = lot.outline.map((p) => p[0]);
      const zs = lot.outline.map((p) => p[1]);
      return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
    });
    let pairs = 0;
    for (let i = 0; i < layout.lots.length; i++) {
      for (let j = i + 1; j < layout.lots.length; j++) {
        const ba = boxes[i], bb = boxes[j];
        // Neighbours: boxes within 8 m of each other (lots stand apart, so most boxes do not touch).
        const m = 8;
        if (ba[0] > bb[2] + m || bb[0] > ba[2] + m || ba[1] > bb[3] + m || bb[1] > ba[3] + m) continue;
        pairs++;
        const overlap = polygonClipping.intersection([closed(layout.lots[i].outline)], [closed(layout.lots[j].outline)]);
        expect(areaOf(overlap), `lots ${i} and ${j} overlap`).toBeLessThan(0.01);
      }
    }
    expect(pairs).toBeGreaterThan(layout.lots.length);
  });

  it('reserves the landmarks', () => {
    const needles = layout.lots.filter((l) => l.landmark === 'needle');
    expect(needles).toHaveLength(1);
    expect(needles[0].district).toBe('downtown');
    expect(Math.hypot(...centroid(needles[0].outline))).toBeLessThan(120);
    const cranes = layout.lots.filter((l) => l.landmark === 'crane');
    expect(cranes.length).toBeGreaterThanOrEqual(2);
    expect(cranes.length).toBeLessThanOrEqual(4);
    // On the quays: between the Edge Road and the water.
    for (const c of cranes) {
      expect(c.district).toBe('harbour');
      const [x, z] = centroid(c.outline);
      expect(beyondOutline(outline, x, z)).toBeGreaterThan(-45);
    }
    const towers = layout.lots.filter((l) => l.landmark === 'waterTower');
    expect(towers.length).toBeGreaterThanOrEqual(1);
    expect(towers.length).toBeLessThanOrEqual(3);
  });

  it('builds tallest downtown, falling off toward the edge', () => {
    const radius = (l: Lot) => Math.hypot(...centroid(l.outline));
    const of = (district: string, ok: (l: Lot) => boolean) => layout.lots.filter((l) => l.district === district && !l.landmark && ok(l));
    const mean = (ls: Lot[]) => ls.reduce((s, l) => s + l.storeys[1], 0) / ls.length;
    expect(mean(of('downtown', () => true))).toBeGreaterThan(mean(of('midtown', () => true)));
    expect(mean(of('midtown', () => true))).toBeGreaterThan(mean(of('oldtown', () => true)));
    // The same district is lower further out.
    const res = of('residential', () => true).sort((a, b) => radius(a) - radius(b));
    const half = Math.floor(res.length / 2);
    expect(mean(res.slice(0, half))).toBeGreaterThan(mean(res.slice(half)));
  });

  it('has a park inland, and street lines sampled every 10 m or less', () => {
    expect(layout.parks.length).toBe(1);
    expect(shoelace2(layout.parks[0])).toBeGreaterThan(2 * 8_000);
    const ring = layout.streets.filter((s) => s.role === 'ring');
    const edge = layout.streets.filter((s) => s.role === 'edge');
    expect(ring).toHaveLength(1);
    expect(edge).toHaveLength(1);
    expect(ring[0].closed && edge[0].closed).toBe(true);
    expect(layout.streets.filter((s) => s.role === 'radial')).toHaveLength(8);
    expect(layout.streets.filter((s) => s.role === 'street').length).toBeGreaterThanOrEqual(50);
    // The Ring goes round downtown, the Edge Road round everything.
    expect(contains(ring[0].points, 0, 0)).toBe(true);
    for (const lot of layout.lots) {
      const [x, z] = centroid(lot.outline);
      if (lot.district !== 'harbour') expect(contains(edge[0].points, x, z), `lot ${lot.id} is outside the Edge Road`).toBe(true);
    }
    for (const s of layout.streets) {
      expect(s.width).toBeGreaterThan(6);
      const pts = s.closed ? [...s.points, s.points[0]] : s.points;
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
