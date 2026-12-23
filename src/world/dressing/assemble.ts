/**
 * The whole city dressed, as plain typed arrays: run in the buildings worker once the plans are made (and the yards
 * known), or here a building at a time where there is no worker. One merged piece per 128 m cell for what is drawn
 * close by; one per sector of the city for what makes its skyline.
 */
import { Rng, mixSeed } from '../../core/rng';
import type { StreetLine } from '../../contracts/city';
import type { LotPlan } from '../buildings/lot';
import { CELL_SIZE, apply, cellKeyOf, placementOf, rotate3 } from '../buildings/massing';
import { normalise } from '../buildings/mesh';
import { chartToLocal, localToChart, placementMatrix } from '../chart';
import { YARD_Y } from '../roads/yards';
import { SignDecks, shuffled } from '../signs/deck';
import type { Panel, SignsData } from '../signs/index';
import { signStreet } from '../signs/place';
import { buildMural, buildScreen, placeMurals, placeScreens, type WallPanel } from '../signs/walls';
import { Dresser, type DressArrays, type V3 } from './builder';
import { dressWalls } from './facades';
import { dressGround, dressTerraces } from './gardens';
import { dressNeedle } from './needle';
import { Ground } from './ground';
import { buildRoof, type RoofPlan } from './roofs';
import { outlinesOf, siteOf, type Site } from './site';
import { LAMP_ROOM, PLINTH, buildSquare, standOn, statueAfter, statueBefore } from './squares';
import { storeysOf } from './walls';
import type { YardSpot } from './yards';

/** Sectors of the skyline pieces, chart metres: they hold few triangles, so few draws matter more than culling. */
const SECTOR = 480;
/** Lights higher than this over the street are for the roofs they hang over, m. */
const OVER_ROOFS = 14;

export interface DressingData {
  near: { key: string; arrays: DressArrays }[];
  far: DressArrays[];
  signs: SignsData;
  /** What stands on the statue's plinth before the car has earned a statue, and after; the middle of its top, up, and the way it faces (planet-local). */
  statue: { before: DressArrays; after: DressArrays; at: V3; up: V3; front: V3 } | null;
  /** The lighthouse's lamp, planet-local metres, and up from there. */
  beam: { at: V3; up: V3 } | null;
  /**
   * What lights the city besides its street lamps (shop windows, neon, screens, strings of bulbs), seven numbers each:
   * chart x and z, how high it hangs over what it lights, the light on the ground under it (linear), and how high that
   * ground is: 0 for the streets, or a roof.
   */
  glows: Float32Array;
  /** Triangles drawn close by, how many of them are of small things, and those always drawn. */
  stats: { nearTris: number; smallTris: number; farTris: number; bytes: number; ms: number };
}

export interface DressingInput {
  plans: readonly LotPlan[];
  /** What stands on each plan's roof (roofs.ts), as its colliders were made from. */
  roofs: readonly (RoofPlan | null)[];
  /** What stands in the squares, courts and quays (yards.ts), as its colliders were made from. */
  squares?: readonly YardSpot[];
  /** The streets, for what lies between the houses and the pavement (gardens.ts); without them there is none of it. */
  streets?: readonly StreetLine[];
}

const originAt = (x: number, z: number): V3 => {
  const p = chartToLocal(x, 0, z, { x: 0, y: 0, z: 0 });
  return [p.x, p.y, p.z];
};
const vec = (p: readonly number[]) => ({ x: p[0], y: p[1], z: p[2] });

export function* dressCity(input: DressingInput): Generator<void, DressingData> {
  const t0 = performance.now();
  const { plans, roofs } = input;
  const seed = plans[0]?.lot.seed ?? 1;
  const ground = new Ground(outlinesOf(plans), input.streets);
  for (const q of input.squares ?? []) ground.addSquare(q);
  const decks = new SignDecks(mixSeed(seed, 0x5195));
  const rng = new Rng(mixSeed(seed, 0x5196));
  const near = new Map<string, Dresser>();
  const far = new Map<string, Dresser>();
  const dresser = (map: Map<string, Dresser>, key: string, x: number, z: number): Dresser => {
    let d = map.get(key);
    if (!d) map.set(key, (d = new Dresser(originAt(x, z))));
    return d;
  };
  const places = plans.map((p) => placementOf(p).matrix);
  const sites: Site[] = [];
  /** Everything placed next is in this building's metres. */
  const at = (s: Site, i: number): Site => {
    s.near.place(places[i]);
    s.far.place(places[i]);
    return s;
  };
  /** The two pieces things at a chart point go into. */
  const dressers = (cx: number, cz: number): [Dresser, Dresser] => {
    const kx = Math.floor(cx / CELL_SIZE), kz = Math.floor(cz / CELL_SIZE), sx = Math.floor(cx / SECTOR + 0.5), sz = Math.floor(cz / SECTOR + 0.5);
    return [dresser(near, cellKeyOf(cx, cz), (kx + 0.5) * CELL_SIZE, (kz + 0.5) * CELL_SIZE), dresser(far, `${sx},${sz}`, sx * SECTOR, sz * SECTOR)];
  };
  plans.forEach((plan, i) => {
    if (!plan.building) return;
    const s = (sites[i] = siteOf(plan, i, ground, ...dressers(plan.frame.cx, plan.frame.cz)));
    for (const w of s.walls) {
      if (w.k0 || storeysOf(s.b, w)[0].window?.kind !== 'storefront') continue;
      const [ax, az] = s.chart(w.at[0], w.at[2]), [bx, bz] = s.chart(w.at[0] + w.right[0] * w.length, w.at[2] + w.right[1] * w.length);
      ground.addShops({ ax, az, bx, bz });
    }
  });
  yield;

  const billboards: Panel[] = [];
  const spans: { d: Dresser; from: number; to: number }[] = [];
  const panelAt = (i: number, id: number, p: V3, right: readonly [number, number], out: readonly [number, number], w: number, h: number, advert: number, fame: number): Panel => ({
    id,
    position: vec(apply(places[i], p)),
    normal: vec(normalise(rotate3(places[i], [out[0], 0, out[1]]))),
    up: vec(normalise(rotate3(places[i], [0, 1, 0]))),
    right: vec(normalise(rotate3(places[i], [right[0], 0, right[1]]))),
    width: w,
    height: h,
    advert,
    fame,
  });

  // Screens and murals first: other things keep off the walls they take.
  const list = sites.filter((s) => !!s);
  const indexOf = new Map(list.map((s) => [s, plans.indexOf(s.plan)]));
  const facing = (p: WallPanel): V3 => [p.wall.at[0] + p.wall.right[0] * p.x + p.wall.out[0] * p.z, p.y, p.wall.at[2] + p.wall.right[1] * p.x + p.wall.out[1] * p.z];
  const screens = placeScreens(list, rng).map((p, id) => {
    const i = indexOf.get(p.site)!;
    buildScreen(at(p.site, i).far, p, (id * 0.37) % 0.94);
    p.site.taken.push({ wall: p.wall, x0: p.x - p.w / 2 - 0.6, x1: p.x + p.w / 2 + 0.6, y0: p.y - p.h / 2 - 1.8, y1: p.y + p.h / 2 + 0.6 });
    return panelAt(i, id, facing(p), p.wall.right, p.wall.out, p.w, p.h, -1, 0);
  });
  const murals = placeMurals(list).map((p, id) => {
    const i = indexOf.get(p.site)!, fame = 0.25 + 0.6 * ((id * 0.618) % 1);
    buildMural(at(p.site, i).far, p, fame);
    p.site.taken.push({ wall: p.wall, x0: p.x - p.w / 2, x1: p.x + p.w / 2, y0: p.y - p.h / 2, y1: p.y + p.h / 2 });
    return panelAt(i, id, facing(p), p.wall.right, p.wall.out, p.w, p.h, p.mural, fame);
  });
  yield;

  // Each billboard's own moment to turn, and its rank among those that show photographs.
  const boards = roofs.reduce((n, r) => n + (r?.spots.filter((s) => s.kind === 'billboard').length ?? 0), 0);
  const turns = shuffled(boards, rng), shows = shuffled(boards, rng);
  let nth = 0;
  for (let i = 0; i < plans.length; i++) {
    const s = sites[i];
    if (!s) continue;
    at(s, i);
    dressWalls(s);
    signStreet(s, decks);
    dressTerraces(s);
    if (input.streets) dressGround(s, sites);
    const mark = plans[i].landmark, roof = roofs[i];
    if (mark?.kind === 'spire') dressNeedle(s, mark);
    if (roof) {
      let fame = 0;
      buildRoof(plans[i], roof, s.near, s.far, null, (spot) => {
        if (spot.kind !== 'billboard') return { fame: 2, photo: 1 };
        const k = nth++;
        fame = 0.08 + (0.86 * (turns[k] + 0.5)) / boards;
        return { fame, photo: (shows[k] + 0.5) / boards };
      }, (p) => {
        billboards.push(panelAt(i, billboards.length, p.frame([p.x, p.y, p.z]), roof.right, roof.out, p.w, p.h, p.which, fame));
        spans.push({ d: s.far, from: p.from, to: p.to });
      });
    }
    yield;
  }

  let statue: DressingData['statue'] = null, beam: DressingData['beam'] = null;
  for (const q of input.squares ?? []) {
    buildSquare(q, ...dressers(q.x, q.z));
    if (q.kind === 'statue') {
      const on = (build: (d: Dresser) => void): DressArrays => {
        const d = new Dresser(originAt(q.x, q.z));
        build(standOn(d, q));
        return d.finish()!;
      };
      const m = placementMatrix(q.x, q.z, 0);
      statue = {
        before: on(statueBefore),
        after: on(statueAfter),
        at: apply(m, [0, YARD_Y + PLINTH, 0]) as V3,
        up: normalise(rotate3(m, [0, 1, 0])) as V3,
        front: normalise(rotate3(m, [q.dx, 0, q.dz])) as V3,
      };
    } else if (q.kind === 'lighthouse') {
      const m = placementMatrix(q.x, q.z, 0);
      beam = { at: apply(m, [0, LAMP_ROOM, 0]) as V3, up: normalise(rotate3(m, [0, 1, 0])) as V3 };
    }
    yield;
  }

  const glows: number[] = [], spot = { x: 0, y: 0, z: 0 };
  for (const { glows: g } of [...near.values(), ...far.values()]) {
    for (let i = 0; i < g.length; i += 7) {
      localToChart(g[i], g[i + 1], g[i + 2], spot);
      const over = g[i + 6];
      if (over >= 0) glows.push(spot.x, spot.z, over, g[i + 3], g[i + 4], g[i + 5], spot.y - over);
      else if (spot.y < OVER_ROOFS) glows.push(spot.x, spot.z, spot.y, g[i + 3], g[i + 4], g[i + 5], 0);
    }
  }

  const out: DressingData = { near: [], far: [], signs: { billboards, spans: [], screens, murals }, statue, beam, glows: Float32Array.from(glows), stats: { nearTris: 0, smallTris: 0, farTris: 0, bytes: 0, ms: 0 } };
  for (const [key, d] of near) {
    const arrays = d.finish();
    if (!arrays) continue;
    out.near.push({ key, arrays });
    out.stats.nearTris += arrays.index.length / 3;
    out.stats.smallTris += (arrays.index.length - arrays.big) / 3;
    yield;
  }
  const meshes = new Map<Dresser, number>();
  for (const d of far.values()) {
    const arrays = d.finish();
    if (!arrays) continue;
    meshes.set(d, out.far.length);
    out.far.push(arrays);
    out.stats.farTris += arrays.index.length / 3;
    yield;
  }
  out.signs.spans = spans.map((s) => ({ mesh: meshes.get(s.d)!, from: s.from, to: s.to }));
  for (const b of dressTransfers(out)) out.stats.bytes += b.byteLength;
  out.stats.ms = performance.now() - t0;
  return out;
}

/** Run to the end at once. */
export function dressCityNow(input: DressingInput): DressingData {
  const work = dressCity(input);
  for (;;) {
    const r = work.next();
    if (r.done) return r.value;
  }
}

/** The typed arrays behind it, to hand over without copying. */
export function dressTransfers(d: DressingData): ArrayBuffer[] {
  const out: ArrayBuffer[] = [d.glows.buffer as ArrayBuffer];
  for (const a of [...d.near.map((n) => n.arrays), ...d.far, ...(d.statue ? [d.statue.before, d.statue.after] : [])]) for (const k of ['position', 'normal', 'color', 'uv', 'fold', 'index', 'blocks'] as const) out.push(a[k].buffer as ArrayBuffer);
  return out;
}
