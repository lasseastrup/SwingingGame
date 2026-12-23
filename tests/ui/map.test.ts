import { beforeAll, describe, expect, it } from 'vitest';
import type { CityLayout } from '../../src/contracts/city';
import { AT_SEA, DISTRICTS, IN_THE_COUNTRY, NOTES, ROADS } from '../../src/ui/copy/map';
import { inside, planMap, ADVERT_RECT, INSET_RECT, SHEET_RECT as S, TITLE_RECT, type MapPlan } from '../../src/ui/meta/mapPlan';
import { between, bounded, framing, leaned, limits, spread, type Look } from '../../src/ui/meta/mapView';
import { generateCityLayout } from '../../src/world/layout';

const PHONE = { w: 844, h: 390 };

describe('the map of Handover', () => {
  const cities: { layout: CityLayout; plan: MapPlan }[] = [];
  beforeAll(() => {
    for (const seed of [1, 2, 7]) {
      const layout = generateCityLayout(seed);
      cities.push({ layout, plan: planMap(layout) });
    }
    // Three cities take a while on a machine that is busy with other things.
  }, 60_000);

  it('draws the same map of the same city', () => {
    const again = planMap(cities[0].layout);
    expect(JSON.stringify(again)).toBe(JSON.stringify(cities[0].plan));
  });

  it('has every building on it, the city on dry land and the harbour at the sea', () => {
    for (const { layout, plan } of cities) {
      expect(plan.blocks.length + plan.landmarks.length).toBe(layout.lots.length);
      expect(plan.sea.length).toBeGreaterThan(0);
      const wet = (x: number, y: number) => plan.sea.some((s) => inside(s, x, y));
      for (const l of layout.lots) expect(wet(l.outline[0][0], l.outline[0][1]), l.id === undefined ? '' : String(l.id)).toBe(false);
      // Far out on the side of a quay there is water; on the other side there is not.
      const quay = layout.districts.find((d) => d.id === 'harbour')!.polygons[0][0];
      const k = 700 / Math.hypot(quay[0], quay[1]);
      expect(wet(quay[0] * k, quay[1] * k)).toBe(true);
      // South before north: what is nearer is painted over what is further away.
      for (let i = 1; i < plan.blocks.length; i++) expect(plan.blocks[i].front).toBeGreaterThanOrEqual(plan.blocks[i - 1].front);
    }
  });

  it('names every district inside itself, and no name twice', () => {
    for (const { layout, plan } of cities) {
      for (const d of layout.districts) {
        const mine = plan.names.filter((n) => n.id === d.id);
        expect(mine.length, d.id).toBeGreaterThanOrEqual(1);
        const n = mine[0];
        expect(n.lines.join(' ')).toBe(DISTRICTS[d.id].name);
      }
      const all = plan.names.map((n) => n.lines.join(' '));
      expect(new Set(all).size).toBe(all.length);
    }
  });

  it('keeps its small print apart, on the paper and out of the printed corners', () => {
    for (const { plan } of cities) {
      expect(plan.notes.length).toBeGreaterThan(48);
      const texts = plan.notes.map((n) => n.text);
      expect(new Set(texts).size).toBe(texts.length);
      for (const [i, a] of plan.notes.entries()) {
        expect(a.x > S.x && a.x < S.x + S.w && a.y > S.y && a.y < S.y + S.h, a.text).toBe(true);
        for (const r of [TITLE_RECT, ADVERT_RECT, INSET_RECT]) expect(a.x > r.x && a.x < r.x + r.w && a.y > r.y && a.y < r.y + r.h, a.text).toBe(false);
        for (const b of plan.notes.slice(i + 1)) expect(Math.abs(a.x - b.x) > (a.text.length + b.text.length) * 1.5 || Math.abs(a.y - b.y) > 9, `${a.text} / ${b.text}`).toBe(true);
      }
    }
  });

  it('has jokes enough, each its own and short enough to stand beside a house', () => {
    const all = [...NOTES, ...AT_SEA.map((s) => s.text), ...IN_THE_COUNTRY.map((s) => s.text)];
    expect(all.length).toBeGreaterThanOrEqual(60);
    expect(new Set(all.map((t) => t.toLowerCase())).size).toBe(all.length);
    for (const t of all) expect(t.length, t).toBeLessThanOrEqual(26);
    for (const t of ROADS.radial) expect(t.length, t).toBeLessThanOrEqual(18);
    expect(new Set(ROADS.radial).size).toBe(ROADS.radial.length);
  });
});

describe('looking at it', () => {
  const lim = limits(PHONE, 10);
  const out = (): Look => ({ x: 0, y: 0, z: 1 });

  it('shows all of it from far away and stops at its edges close up', () => {
    const whole = bounded({ x: 400, y: -900, z: 0.01 }, PHONE, lim, out());
    expect(whole.z).toBeCloseTo(lim.least);
    expect(whole.x).toBeCloseTo(S.x + S.w / 2);
    expect(S.h * whole.z).toBeLessThan(PHONE.h);
    const corner = bounded({ x: -5000, y: -5000, z: 1 }, PHONE, lim, out());
    // Some table, but not much of it.
    expect((S.x - (corner.x - PHONE.w / 2)) * 1).toBeGreaterThan(0);
    expect((S.x - (corner.x - PHONE.w / 2)) * 1).toBeLessThan(80);
    const same = bounded({ x: 10, y: 20, z: 1 }, PHONE, lim, out());
    expect(same).toEqual({ x: 10, y: 20, z: 1 });
  });

  it('leans in over the fingers', () => {
    const l = { x: 50, y: -20, z: 0.8 };
    const under = (k: Look, px: number, py: number) => [k.x + (px - PHONE.w / 2) / k.z, k.y + (py - PHONE.h / 2) / k.z];
    const before = under(l, 700, 90);
    const m = leaned(l, PHONE, lim, 700, 90, 1.6, out());
    expect(m.z).toBeCloseTo(1.28);
    const after = under(m, 700, 90);
    expect(after[0]).toBeCloseTo(before[0]);
    expect(after[1]).toBeCloseTo(before[1]);
  });

  it('starts where it is, arrives where it should and falls towards one point', () => {
    const [a, b] = [{ x: 0, y: 0, z: 0.3 }, { x: 200, y: 100, z: 1.2 }];
    expect(between(a, b, 0, out())).toEqual({ x: 0, y: 0, z: 0.3 });
    const end = between(a, b, 1, out());
    expect(end.x).toBeCloseTo(200);
    expect(end.z).toBeCloseTo(1.2);
    // The point that does not move on the screen is the same all the way.
    const fixed = (l: Look, m: Look) => (m.x * m.z - l.x * l.z) / (m.z - l.z);
    const mid = between(a, b, 0.5, out());
    expect(fixed(a, mid)).toBeCloseTo(fixed(mid, end), 3);
    // Sliding along at one height goes evenly.
    expect(between({ x: 0, y: 0, z: 1 }, { x: 80, y: 0, z: 1 }, 0.25, out()).x).toBeCloseTo(20);
  });

  it('sees the car and where it is going at once, clear of the card', () => {
    const room = { l: 60, t: 90, r: 60, b: 135 };
    const places = [{ x: 96, z: 92 }, { x: -220, z: 150 }];
    const l = framing(places, PHONE, room, lim, 1.1, out());
    for (const p of places) {
      const [px, py] = [PHONE.w / 2 + (p.x - l.x) * l.z, PHONE.h / 2 + (p.z - l.y) * l.z];
      expect(px).toBeGreaterThan(room.l);
      expect(px).toBeLessThan(PHONE.w - room.r);
      expect(py).toBeGreaterThan(room.t);
      expect(py).toBeLessThan(PHONE.h - room.b + 1);
    }
  });

  it('stands pins apart, and leaves alone those that are', () => {
    const at = [{ x: 0, z: 0 }, { x: 0, z: 0 }, { x: 4, z: 3 }, { x: 300, z: 0 }];
    const s = spread(at, 26);
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) expect(Math.hypot(s[i].x - s[j].x, s[i].z - s[j].z)).toBeGreaterThan(24);
    expect(s[3]).toEqual({ x: 300, z: 0 });
    for (const [i, p] of s.entries()) expect(Math.hypot(p.x - at[i].x, p.z - at[i].z)).toBeLessThan(40);
  });
});
