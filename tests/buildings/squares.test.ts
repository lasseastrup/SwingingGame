/** What stands in the middle of the squares: where it goes, what of it is solid, and that both sides of it agree. */
import { describe, expect, it, vi } from 'vitest';
import { OBJECT_IDS } from '../../src/contracts/world';
import { GROUND_RADIUS, chartToLocal, localToChart, scaleAt } from '../../src/world/chart';
import { Dresser } from '../../src/world/dressing/builder';
import { PLINTH, buildSquare, squareSolids } from '../../src/world/dressing/squares';
import { PASSAGE, PIECES, planYards, toSpot, yardLamps, type YardKind, type YardSpot } from '../../src/world/dressing/yards';
import { generateCityPlan } from '../../src/world/layout/index';
import { contains, pointSegment2 } from '../../src/world/layout/polygon';
import { cityOutlineFor } from '../../src/world/planet/config';
import { buildCityRoads } from '../../src/world/roads/index';
import { cityYards, wallSpans } from '../../src/world/roads/yards';

vi.setConfig({ testTimeout: 120_000 });

/** Points all along a piece's edge, chart metres. */
function rim(s: YardSpot): [number, number][] {
  const k = 1 / scaleAt(s.x, s.z), out: [number, number][] = [];
  for (let i = 0; i <= 10; i++) {
    for (const [a, b] of [[i / 5 - 1, -1], [i / 5 - 1, 1], [-1, i / 5 - 1], [1, i / 5 - 1]]) {
      const u = (a * s.w * k) / 2, v = (b * s.d * k) / 2;
      out.push([s.x + s.dz * u + s.dx * v, s.z - s.dx * u + s.dz * v]);
    }
  }
  return out;
}

describe.each([5150, 7])('the squares of city %i', (seed) => {
  const city = generateCityPlan(seed, cityOutlineFor(seed));
  const yards = cityYards(city);
  const walls = wallSpans(city.layout);
  const spots = planYards(yards, city.layout, walls, seed);
  const of = (k: YardKind) => spots.filter((s) => s.kind === k);

  it('have one statue, one lighthouse by the water, and enough of the rest', () => {
    expect(of('statue')).toHaveLength(1);
    // Another planet's quays may all be too narrow for one; the game's are not.
    if (seed === 5150) expect(of('lighthouse')).toHaveLength(1);
    for (const s of of('lighthouse')) expect(yards.some((y) => y.quay && contains(y.polygon, s.x, s.z))).toBe(true);
    expect(spots.length).toBeGreaterThan(40);
    for (const k of Object.keys(PIECES) as YardKind[]) expect(of(k).length, k).toBeLessThanOrEqual((PIECES[k] as { most?: number }).most ?? 1);
    expect((Object.keys(PIECES) as YardKind[]).filter((k) => !of(k).length).length).toBeLessThanOrEqual(seed === 5150 ? 1 : 6);
  });

  it('are planned the same every time', () => {
    expect(planYards(cityYards(city), city.layout, wallSpans(city.layout), seed)).toEqual(spots);
  });

  it('leave a way round every piece, clear of walls, roads and each other', () => {
    const tight: string[] = [];
    for (const s of spots) {
      const k = scaleAt(s.x, s.z), yard = yards.find((y) => contains(y.polygon, s.x, s.z));
      expect(yard, s.kind).toBeDefined();
      for (const [x, z] of rim(s)) {
        if (!contains(yard!.polygon, x, z)) tight.push(`${s.kind} out of its yard`);
        let near = Infinity;
        for (const w of walls) for (const q of w) near = Math.min(near, pointSegment2(x, z, q.ax, q.az, q.bx, q.bz));
        // The grid reads between its points, so give it half a metre.
        if (Math.sqrt(near) * k < PASSAGE - 0.5) tight.push(`${s.kind} ${(Math.sqrt(near) * k).toFixed(2)} m from a wall`);
        for (const o of spots) if (o !== s && toSpot(o, x, z) < PASSAGE - 0.5) tight.push(`${s.kind} at ${o.kind}`);
      }
    }
    expect(tight).toEqual([]);
  });

  it('put their lamps where nobody drives into a wall', () => {
    const lamps = yardLamps(spots);
    expect(lamps.length).toBeGreaterThan(20);
    for (const l of lamps) {
      let near = Infinity;
      for (const w of walls) for (const q of w) near = Math.min(near, pointSegment2(l.x, l.z, q.ax, q.az, q.bx, q.bz));
      expect(Math.sqrt(near)).toBeGreaterThan(0.8);
      expect(Math.hypot(l.dx, l.dz)).toBeCloseTo(1, 6);
      for (const s of spots) expect(toSpot(s, l.x, l.z)).toBeGreaterThan(0.4);
    }
  });

  it('are solid where they look it, closed, and know whose they are', () => {
    const { position: p, index, objectId } = squareSolids(spots);
    expect(index.every((i) => i < objectId.length)).toBe(true);
    const volume = new Map<number, number>();
    let out = 0;
    const at = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
      const id = objectId[index[i]] - OBJECT_IDS.FURNITURE;
      const s = spots[id];
      // Volumes from the piece's own middle, or the planet's size eats the digits.
      const o = chartToLocal(s.x, 0, s.z, { x: 0, y: 0, z: 0 });
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = [a, b, c].flatMap((v) => [p[v] - o.x, p[v + 1] - o.y, p[v + 2] - o.z]);
      volume.set(id, (volume.get(id) ?? 0) + (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6);
      localToChart(p[a], p[a + 1], p[a + 2], at);
      if (toSpot(s, at.x, at.z) > 1.4 || Math.hypot(p[a], p[a + 1], p[a + 2]) > GROUND_RADIUS + 16) out++;
    }
    expect(out).toBe(0);
    for (const [id, v] of volume) expect(v, spots[id].kind).toBeGreaterThan(0.02);
    expect(volume.size).toBeGreaterThan(spots.length * 0.7);
    // A plinth one can stand on.
    const plinth = spots.findIndex((s) => s.kind === 'statue');
    let top = 0;
    for (let i = 0; i < objectId.length; i++) if (objectId[i] === OBJECT_IDS.FURNITURE + plinth) top = Math.max(top, Math.hypot(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]) - GROUND_RADIUS);
    expect(top).toBeCloseTo(PLINTH, 0);
  });

  it('look what they are: the same code twice, once for the eyes and once for the car', () => {
    const solids = squareSolids(spots);
    let k = 0;
    for (const s of spots) {
      const near = new Dresser([0, 0, 0]), far = new Dresser([0, 0, 0]);
      buildSquare(s, near, far, (pos) => {
        for (const v of pos) expect(solids.position[k++]).toBeCloseTo(v, 3);
      });
      expect(near.count + far.count).toBeGreaterThan(100);
    }
    expect(k).toBe(solids.position.length);
  });
});

describe('the roads', () => {
  it('plant trees round the squares, and light them', () => {
    const { furniture } = buildCityRoads(generateCityPlan(5150, cityOutlineFor(5150)));
    expect(furniture.squares.length).toBeGreaterThan(40);
    expect(furniture.solids!.index.length).toBeGreaterThan(1000);
    for (const t of furniture.trees) for (const s of furniture.squares) expect(toSpot(s, t.x, t.z)).toBeGreaterThan(1.5);
    const lamps = yardLamps(furniture.squares);
    for (const l of lamps) expect(furniture.lamps).toContainEqual(expect.objectContaining({ x: l.x, z: l.z }));
  });
});
