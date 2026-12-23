/** What stands on the city's walls and roofs and round its houses: the rules of its plan, and of its geometry. */
import { describe, expect, it, vi } from 'vitest';
import type { Vec3 } from '../../src/contracts/world';
import { ROOF_MAP_HEIGHT } from '../../src/render/shaders/light';
import { GROUND_RADIUS, localToChart } from '../../src/world/chart';
import { planLot, type SpireSpec } from '../../src/world/buildings/lot';
import { apply, placementOf } from '../../src/world/buildings/massing';
import { dressCityNow, dressTransfers, type DressingData } from '../../src/world/dressing/assemble';
import { Dresser, KIND, SMALL, blend, tone, type DressArrays, type V3 } from '../../src/world/dressing/builder';
import { Ground, PAVEMENT_REACH } from '../../src/world/dressing/ground';
import { EDGE, clear, planRoofs, roofSolids, type RoofKind } from '../../src/world/dressing/roofs';
import { outlinesOf, siteOf } from '../../src/world/dressing/site';
import { LAMP_ROOM, PLINTH } from '../../src/world/dressing/squares';
import { GIANTS } from '../../src/world/dressing/things';
import { shopsOf, storeysOf, wallsOf } from '../../src/world/dressing/walls';
import { PavingIndex } from '../../src/world/layout/clearance';
import { generateCityPlan } from '../../src/world/layout/index';
import { cityOutlineFor } from '../../src/world/planet/config';
import { buildCityRoads } from '../../src/world/roads/index';
import { ADVERTS } from '../../src/world/signs/jokes';
import { BOARD_H, BOARD_W } from '../../src/world/signs/stand';

vi.setConfig({ testTimeout: 120_000 });

const city = generateCityPlan(5150, cityOutlineFor(5150));
const layout = city.layout;
const plans = layout.lots.map((l) => planLot(l));
const roofs = planRoofs(plans);

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;

/** Triangles whose face looks the other way than the normals of its corners say. */
function turned(a: DressArrays): number {
  let bad = 0;
  const p = a.position, n = a.normal;
  for (let i = 0; i < a.index.length; i += 3) {
    const [q, r, s] = [a.index[i], a.index[i + 1], a.index[i + 2]];
    const ux = p[r * 3] - p[q * 3], uy = p[r * 3 + 1] - p[q * 3 + 1], uz = p[r * 3 + 2] - p[q * 3 + 2];
    const vx = p[s * 3] - p[q * 3], vy = p[s * 3 + 1] - p[q * 3 + 1], vz = p[s * 3 + 2] - p[q * 3 + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx, l = Math.hypot(x, y, z);
    if (l < 1e-6) continue;
    const mx = n[q * 4] + n[r * 4] + n[s * 4], my = n[q * 4 + 1] + n[r * 4 + 1] + n[s * 4 + 1], mz = n[q * 4 + 2] + n[r * 4 + 2] + n[s * 4 + 2];
    if ((x * mx + y * my + z * mz) / (l * 381) < -0.02) bad++;
  }
  return bad;
}

describe('the builder', () => {
  const made = (build: (d: Dresser) => void): DressArrays => {
    const d = new Dresser([0, 0, 0]);
    build(d);
    return d.finish()!;
  };

  it('turns every face of every shape outwards', () => {
    const shapes: Record<string, (d: Dresser) => void> = {
      box: (d) => d.box(-1, 1, 0, 1, -1, 1, 0),
      rod: (d) => d.rod([0, 0, 0], [1, 2, 3], 0.2, 6, 0.1, true),
      drum: (d) => d.drum(0, 0, 0, 1, 1, 0.5, 9),
      'flat drum': (d) => d.drum(0, 0, 0, 1, 1, 1.2, 8, true, false),
      ball: (d) => d.ball(0, 1, 0, 1, 0.6, 0.8, 8, 4),
      dome: (d) => d.ball(0, 1, 0, 1, 0.6, 0.8, 8, 3, true),
      bulb: (d) => d.bulb(0, 1, 0, 0.1),
      bead: (d) => d.bead(0, 1, 0, 0.1),
      rim: (d) => d.rim(0, 0, 0, 1, 2, 12),
      sheet: (d) => d.sheet([0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]),
      skin: (d) => d.skin([0, 1, 2].map((z) => Array.from({ length: 8 }, (_, j): V3 => [Math.cos((j / 8) * 2 * Math.PI), Math.sin((j / 8) * 2 * Math.PI), z])), 3),
    };
    for (const [name, build] of Object.entries(shapes)) {
      const a = made(build);
      expect(turned(a), name).toBe(0);
      expect(a.index.every((i) => i < a.position.length / 3), name).toBe(true);
    }
    // The skin closed at both ends encloses its volume, about 2 m of a unit cylinder of eight sides.
    const s = made(shapes.skin);
    let volume = 0;
    const p = s.position;
    for (let i = 0; i < s.index.length; i += 3) {
      const [a, b, c] = [s.index[i] * 3, s.index[i + 1] * 3, s.index[i + 2] * 3];
      volume += (p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) + p[a + 1] * (p[b + 2] * p[c] - p[b] * p[c + 2]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c])) / 6;
    }
    expect(volume).toBeCloseTo(2 * 4 * Math.sin(Math.PI / 4), 4);
  });

  it('keeps small things apart, last in the index', () => {
    const a = made((d) => {
      d.frame([0, 0, 0], [1, 0], [0, 1]).small();
      d.box(0, 0.1, 0, 0.1, 0, 0.1, 0);
      d.frame([1, 0, 0], [1, 0], [0, 1]);
      d.box(0, 1, 0, 1, 0, 1, 0);
    });
    expect(a.big).toBe(36);
    expect(a.index.length).toBe(72);
    for (let i = 0; i < a.index.length; i++) expect(a.fold[a.index[i] * 4 + 3] >= SMALL).toBe(i >= a.big);
  });

  it('knows the way home: down to the floor, back to the wall, or nowhere', () => {
    const box = (way: 'none' | 'wall' | 'floor') => made((d) => {
      d.frame([0, 0, 0], [1, 0], [0, 1]).fold(way);
      d.quad([0, 1, 2], [1, 1, 2], [1, 2, 2], [0, 2, 2]);
    });
    const home = (a: DressArrays, i: number) => [0, 1, 2].map((k) => a.position[i * 3 + k] + (a.fold[i * 4 + k] / 127) * 4);
    for (let i = 0; i < 4; i++) {
      expect(home(box('floor'), i)[1]).toBeCloseTo(-0.06, 1);
      expect(home(box('wall'), i)[2]).toBeCloseTo(-0.06, 1);
      expect(home(box('none'), i)[2]).toBe(2);
    }
  });

  it('mixes its paints', () => {
    expect(tone('#808080', 0.5)).toBe(0x404040);
    expect(tone(0x808080, 2)).toBe(0xffffff);
    expect(blend(0x000000, 0xffffff, 0.5)).toBe(0x808080);
  });
});

describe('the roofs’ plan', () => {
  const spots = roofs.flatMap((r, i) => r?.spots.map((s) => ({ ...s, i })) ?? []);
  const of = (k: RoofKind) => spots.filter((s) => s.kind === k);

  it('is the same every time', () => {
    const said = (list: typeof roofs) => JSON.stringify(list.map((r) => r && [r.at, r.right, r.outline, r.spots, r.chimneys]));
    expect(said(planRoofs(layout.lots.map((l) => planLot(l))))).toBe(said(roofs));
  });

  it('spreads the big things over the city', () => {
    expect(of('billboard').length).toBeGreaterThanOrEqual(18);
    expect(of('letters').length).toBeGreaterThanOrEqual(5);
    expect(new Set(of('giant').map((s) => s.which % GIANTS.length)).size).toBe(of('giant').length);
    expect(of('giant').length).toBeGreaterThanOrEqual(5);
    for (const k of ['helipad', 'tank', 'garden', 'pool', 'chess', 'pigeons', 'tent', 'solar', 'skylight', 'coolers', 'band', 'washing'] as const) expect(of(k).length, k).toBeGreaterThan(0);
    // Every advert is up before any is up twice.
    const adverts = of('billboard').map((s) => s.which);
    expect(new Set(adverts).size).toBe(Math.min(ADVERTS.length, adverts.length));
  });

  it('leaves the edges the swing uses alone, and a way between things', () => {
    const wrong: string[] = [];
    const hard = (k: RoofKind) => !['helipad', 'court', 'skylight', 'vents', 'pool', 'washing', 'letters', 'billboard'].includes(k);
    roofs.forEach((r, i) => {
      if (!r) return;
      r.spots.forEach((s, j) => {
        const [hw, hd] = s.turn % 2 ? [s.d / 2, s.w / 2] : [s.w / 2, s.d / 2];
        if (hard(s.kind) && !clear(r.outline, s.x, s.z, hw, hd, EDGE - 0.75)) wrong.push(`${s.kind} by the edge of roof ${i}`);
        for (const o of r.spots.slice(j + 1)) {
          const [ow, od] = o.turn % 2 ? [o.d / 2, o.w / 2] : [o.w / 2, o.d / 2];
          if (Math.abs(o.x - s.x) < hw + ow + 1.4 && Math.abs(o.z - s.z) < hd + od + 1.4) wrong.push(`${s.kind} and ${o.kind} on roof ${i}`);
        }
      });
    });
    expect(wrong).toEqual([]);
  });

  it('gives what is solid a closed shape', () => {
    let n = 0;
    plans.forEach((p, i) => {
      const r = roofs[i];
      if (!r) return;
      for (const s of roofSolids(p, r)) {
        n++;
        let volume = 0;
        const [ox, oy, oz] = s.pos;
        for (let k = 0; k < s.idx.length; k += 3) {
          const q = [0, 1, 2].map((c) => [s.pos[s.idx[k + c] * 3] - ox, s.pos[s.idx[k + c] * 3 + 1] - oy, s.pos[s.idx[k + c] * 3 + 2] - oz]);
          volume += (q[0][0] * (q[1][1] * q[2][2] - q[1][2] * q[2][1]) + q[0][1] * (q[1][2] * q[2][0] - q[1][0] * q[2][2]) + q[0][2] * (q[1][0] * q[2][1] - q[1][1] * q[2][0])) / 6;
        }
        expect(volume, `roof ${i}`).toBeGreaterThan(0.001);
      }
    });
    expect(n).toBeGreaterThan(300);
  });
});

describe('the ground between the houses', () => {
  const ground = new Ground(outlinesOf(plans), layout.streets);

  it('knows who stands where, and how far it is to the pavement', () => {
    plans.slice(0, 80).forEach((p, i) => {
      if (!p.building) return;
      expect(ground.building(p.frame.cx, p.frame.cz) === i || p.building.footprint.length > 4).toBe(true);
    });
    for (const s of layout.streets.slice(0, 20)) expect(ground.behind(s.points[0][0], s.points[0][1])).toBeLessThan(0);
    expect(ground.building(9999, 9999)).toBe(-1);
    expect(ground.behind(9999, 9999)).toBe(PAVEMENT_REACH);
  });

  it('tells a house how much room there is before it', () => {
    let fronts = 0;
    plans.forEach((p, i) => {
      if (!p.building || p.lot.landmark) return;
      const d = new Dresser([0, 0, 0]), s = siteOf(p, i, ground, d, d);
      const w = s.walls.find((v) => v.k0 === 0 && v.edge === 0);
      if (!w) return;
      const strip = s.strip(w, w.length / 2);
      if (strip < 12) fronts++;
      const across = s.across(w, w.length / 2);
      if (across) expect(across.who).not.toBe(i);
      if (across && across.far > 1.7) expect(s.reach(w, w.length / 2)).toBeLessThan(across.far);
    });
    expect(fronts).toBeGreaterThan(plans.length * 0.9);
  });

  it('keeps everything a step off what stands in the squares', () => {
    const g = new Ground(outlinesOf(plans), layout.streets);
    g.addSquare({ kind: 'fountain', x: 40, z: 60, dx: 1, dz: 0, w: 8, d: 4, which: 0, seed: 1 });
    expect(g.taken(40, 60)).toBe(true);
    // Its front looks east: eight metres from north to south, four from east to west.
    expect(g.taken(40, 64.6)).toBe(true);
    expect(g.taken(44.6, 60)).toBe(false);
  });

  it('knows whose shop window it is standing before', () => {
    const g = new Ground([], []);
    // The wall runs east; whoever faces it looks north, so it looks south.
    g.addShops({ ax: 0, az: 0, bx: 10, bz: 0 });
    expect(g.trading(5, 2)).toBe(true);
    expect(g.trading(5, -2)).toBe(false);
    expect(g.trading(5, 9)).toBe(false);
    expect(g.trading(14, 2)).toBe(false);
  });
});

describe('the shops', () => {
  it('stand side by side along their wall, each with its door in it', () => {
    let shops = 0;
    plans.forEach((p, i) => {
      if (!p.building) return;
      for (const w of wallsOf(p.building)) {
        expect(w.right[0] * w.out[1] - w.right[1] * w.out[0]).toBeCloseTo(-1 * Math.sign(w.right[1] * w.out[0] - w.right[0] * w.out[1]), 6);
        if (w.k0 || storeysOf(p.building, w)[0]?.window?.kind !== 'storefront') continue;
        const list = shopsOf(w, i);
        shops += list.length;
        list.forEach((s, k) => {
          expect(s.x1).toBeGreaterThan(s.x0);
          expect(s.x0).toBeGreaterThanOrEqual(-0.01);
          expect(s.x1).toBeLessThanOrEqual(w.length + 0.01);
          expect(s.door).toBeGreaterThan(s.x0);
          expect(s.door).toBeLessThan(s.x1);
          if (k) expect(s.x0).toBeCloseTo(list[k - 1].x1, 6);
        });
      }
    });
    expect(shops).toBeGreaterThan(250);
  });
});

describe('the city dressed', () => {
  const { furniture } = buildCityRoads(city);
  const input = { plans, roofs, streets: layout.streets, squares: furniture.squares };
  const data: DressingData = dressCityNow(input);
  const pieces = [...data.near.map((n) => n.arrays), ...data.far, data.statue!.before, data.statue!.after];

  it('has no triangle inside out, and no loose index', () => {
    let bad = 0, all = 0;
    for (const a of pieces) {
      bad += turned(a);
      all += a.index.length / 3;
      const n = a.position.length / 3;
      expect(a.index.every((i) => i < n)).toBe(true);
      expect(a.position.every(Number.isFinite)).toBe(true);
      expect(a.big).toBeLessThanOrEqual(a.index.length);
    }
    expect(all).toBeGreaterThan(500_000);
    expect(bad / all).toBeLessThan(0.0005);
  });

  it('stays within what a phone can hold', () => {
    expect(data.stats.farTris).toBeLessThan(80_000);
    expect(data.stats.nearTris).toBeLessThan(1_400_000);
    expect(data.stats.bytes).toBeLessThan(70e6);
    expect(new Set(dressTransfers(data)).size).toBe(dressTransfers(data).length);
  });

  it('is the same every time', () => {
    const again = dressCityNow(input);
    expect(again.near.map((n) => n.key)).toEqual(data.near.map((n) => n.key));
    again.near.forEach((n, i) => expect(Buffer.compare(Buffer.from(n.arrays.position.buffer), Buffer.from(data.near[i].arrays.position.buffer))).toBe(0));
    expect(again.signs).toEqual(data.signs);
  });

  it('puts nothing at the height of a car on a road, and hardly anything on a pavement', () => {
    const asphalt = new PavingIndex(city.flat.pieces, ['asphalt']), footway = new PavingIndex(city.flat.pieces, ['concrete']);
    const c = { x: 0, y: 0, z: 0 };
    const onRoad: string[] = [], inTheWay: string[] = [];
    let low = 0;
    for (const { arrays: a } of data.near) {
      for (let v = 0; v < a.position.length / 3; v += 5) {
        localToChart(a.position[v * 3] + a.origin[0], a.position[v * 3 + 1] + a.origin[1], a.position[v * 3 + 2] + a.origin[2], c);
        // The footways are fifteen centimetres up; what lies on them (a mat, chalk) is in nobody's way.
        if (c.y < 0.35 || c.y > 1.9) continue;
        low++;
        const at = `${c.x.toFixed(1)},${c.y.toFixed(1)},${c.z.toFixed(1)}`;
        if (asphalt.pointClearance(c.x, c.z, 0.5) < 0.5) onRoad.push(at);
        else if (footway.pointClearance(c.x, c.z, 0.05) === 0) inTheWay.push(at);
      }
    }
    expect(low).toBeGreaterThan(20_000);
    expect(onRoad, onRoad.slice(0, 5).join(' ')).toEqual([]);
    // Hedges end a little way onto the pavement where it widens round a corner; anything more would be in the way.
    expect(inTheWay.length / low, inTheWay.slice(0, 8).join(' ')).toBeLessThan(0.008);
  });

  it('lights its streets: shop windows, neon in its colours, strings of bulbs, and a lamp for ships', () => {
    const g = data.glows, n = g.length / 7;
    // One a shop window, door, string of bulbs, neon and screen: the light map takes each once (a hundred texels).
    expect(n).toBeGreaterThan(1000);
    expect(n).toBeLessThan(6000);
    let coloured = 0, onRoofs = 0;
    for (let i = 0; i < n; i++) {
      const [x, z, h, r, gr, b, floor] = g.slice(i * 7, i * 7 + 7);
      expect(Math.hypot(x, z)).toBeLessThan(620);
      expect(h).toBeGreaterThan(0.5);
      expect(h).toBeLessThan(14);
      if (floor) {
        // Over a roof, not over the street.
        expect(floor).toBeGreaterThan(2.5);
        expect(floor).toBeLessThan(ROOF_MAP_HEIGHT);
        expect(h).toBeLessThan(5);
        onRoofs++;
      }
      for (const c of [r, gr, b]) {
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThan(1);
      }
      expect(Math.max(r, gr, b)).toBeGreaterThan(0.03);
      if (b > r || gr > r || r > 6 * gr) coloured++;
    }
    // Neon and screens are why a street at night is not all one colour.
    expect(coloured).toBeGreaterThan(20);
    expect(onRoofs).toBeGreaterThan(300);
    const house = furniture.squares.find((q) => q.kind === 'lighthouse')!;
    const p = localToChart(data.beam!.at[0], data.beam!.at[1], data.beam!.at[2], { x: 0, y: 0, z: 0 });
    expect(Math.hypot(p.x - house.x, p.z - house.z)).toBeLessThan(0.01);
    expect(p.y).toBeCloseTo(LAMP_ROOM, 1);
  });

  it('hangs its billboards, screens and murals square, facing out, the right way up', () => {
    const { billboards, screens, murals, spans } = data.signs;
    expect(billboards.length).toBeGreaterThanOrEqual(18);
    expect(screens.length).toBeGreaterThanOrEqual(6);
    expect(murals.length).toBeGreaterThanOrEqual(6);
    for (const list of [billboards, screens, murals]) {
      list.forEach((b, i) => {
        expect(b.id).toBe(i);
        for (const v of [b.normal, b.up, b.right]) expect(Math.hypot(v.x, v.y, v.z)).toBeCloseTo(1, 5);
        for (const [v, w] of [[b.normal, b.up], [b.up, b.right], [b.right, b.normal]]) expect(dot(v, w)).toBeCloseTo(0, 5);
        const r = Math.hypot(b.position.x, b.position.y, b.position.z);
        expect(dot(b.up, b.position) / r).toBeGreaterThan(0.995);
        expect(r).toBeGreaterThan(GROUND_RADIUS + 1);
        // right × up looks out of the face.
        const c = { x: b.right.y * b.up.z - b.right.z * b.up.y, y: b.right.z * b.up.x - b.right.x * b.up.z, z: b.right.x * b.up.y - b.right.y * b.up.x };
        expect(dot(c, b.normal)).toBeCloseTo(1, 4);
      });
    }
    billboards.forEach((b, i) => {
      expect([b.width, b.height]).toEqual([BOARD_W, BOARD_H]);
      expect(b.fame).toBeGreaterThan(0);
      expect(b.fame).toBeLessThan(1);
      // Its span in the mesh is its face: every corner of it within the panel.
      const s = spans[i], a = data.far[s.mesh];
      expect(s.to - s.from).toBeGreaterThanOrEqual(4);
      for (let v = s.from; v < s.to; v++) {
        const d = { x: a.position[v * 3] + a.origin[0] - b.position.x, y: a.position[v * 3 + 1] + a.origin[1] - b.position.y, z: a.position[v * 3 + 2] + a.origin[2] - b.position.z };
        expect(Math.abs(dot(d, b.right))).toBeLessThan(b.width / 2 + 0.05);
        expect(Math.abs(dot(d, b.up))).toBeLessThan(b.height / 2 + 0.05);
        expect(Math.abs(dot(d, b.normal))).toBeLessThan(0.15);
        // Its paper first, then the boards behind it.
        expect(a.fold[v * 4 + 3] & 31).toBe(v < s.from + 4 ? KIND.board : KIND.picture);
      }
    });
  });

  it('lights the Needle from its ledges to its tip, and has a word with whoever gets there', () => {
    const plan = plans.find((p) => p.landmark?.kind === 'spire')!, spire = plan.landmark as SpireSpec;
    const { matrix } = placementOf(plan);
    const tip = apply(matrix, [spire.x, spire.top, spire.z]), foot = apply(matrix, [spire.x, spire.base, spire.z]);
    const near = (list: readonly DressArrays[], p: readonly number[], r: number) => {
      const found = new Map<number, number>();
      for (const a of list) for (let v = 0; v < a.position.length / 3; v++) {
        if (Math.hypot(a.position[v * 3] + a.origin[0] - p[0], a.position[v * 3 + 1] + a.origin[1] - p[1], a.position[v * 3 + 2] + a.origin[2] - p[2]) < r) {
          const kind = a.fold[v * 4 + 3] & 31;
          found.set(kind, (found.get(kind) ?? 0) + 1);
        }
      }
      return found;
    };
    expect(near(data.far, tip, 1).get(KIND.bulb)).toBeGreaterThan(10);
    // Strings of lamps end at the roof's corners: some forty of them hang within reach of the middle.
    expect(near(data.far, tip, 40).get(KIND.bulb)).toBeGreaterThan(600);
    expect(near(data.near.map((n) => n.arrays), foot, 5).get(KIND.plain)).toBeGreaterThan(500);
  });

  it('puts the statue on its plinth, and something for the time being before that', () => {
    const { before, after } = data.statue!;
    const s = furniture.squares.find((q) => q.kind === 'statue')!;
    const top = localToChart(...data.statue!.at, { x: 0, y: 0, z: 0 });
    expect(Math.hypot(top.x - s.x, top.z - s.z)).toBeLessThan(0.01);
    expect(top.y).toBeCloseTo(PLINTH, 1);
    expect(s).toBeDefined();
    const lowest = (a: DressArrays) => {
      let r = Infinity;
      for (let i = 0; i < a.position.length; i += 3) r = Math.min(r, Math.hypot(a.position[i] + a.origin[0], a.position[i + 1] + a.origin[1], a.position[i + 2] + a.origin[2]));
      return r - GROUND_RADIUS;
    };
    expect(lowest(before)).toBeGreaterThan(1);
    expect(lowest(after)).toBeGreaterThan(1);
    expect(after.index.length).toBeGreaterThan(before.index.length);
  });

});
