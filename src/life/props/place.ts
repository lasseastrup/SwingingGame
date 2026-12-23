/**
 * Where the loose things stand: the same bin at the same crossing every time. Laid out street by
 * street from the layout alone, as little scenes rather than single things: a terrace, a greengrocer,
 * a heap for the dustmen, a meeting of gnomes.
 *
 * They keep to two strips, along the kerb and in the yards before the houses, and leave the footway
 * between them to the people. Where cars are parked half on the pavement the kerb strip is theirs.
 */
import type { CityLayout, DistrictId, Point2 } from '../../contracts/city';
import type { PropKind } from '../../contracts/life';
import type { RayHit, SphereContact, WorldQuery } from '../../contracts/world';
import { mixSeed, mulberry32 } from '../../core/rng';
import { chartToLocal, frameAt, newFrame } from '../../world/chart';
import { CURB_WIDTH, ROAD_CLASSES, halfCarriageway } from '../../world/layout/params';
import { districtAt, within, type Town } from '../town';
import { lineAt, type RoadEdge } from '../traffic/roads';
import { PROP } from './specs';

/** One loose thing's place. */
export interface Spot {
  kind: number;
  version: number;
  /** A number to dress it by; neighbours have others. */
  turn: number;
  /** Stands by a hole in the road. */
  works: boolean;
  /** Its foot, planet-local; unit forward, up and right. */
  x: number;
  y: number;
  z: number;
  fx: number;
  fy: number;
  fz: number;
  ux: number;
  uy: number;
  uz: number;
  rx: number;
  ry: number;
  rz: number;
  /** Things piled up together share a number: take one away and the others know about it. −1: stands alone. */
  pile: number;
}

type Random = () => number;

/** Scenes by district with how often each comes up. */
const STREET_LIFE: Record<DistrictId, readonly (readonly [Scene, number])[]> = {
  downtown: [['bench', 4], ['planters', 4], ['newsboxes', 3], ['mailbox', 1.4], ['meters', 3], ['sign', 1.2], ['terrace', 1], ['hydrant', 2]],
  midtown: [['rubbish', 2.4], ['newsboxes', 2.4], ['drums', 0.7], ['free', 1], ['boxes', 1.6], ['bench', 1.6], ['meters', 2], ['hydrant', 2.2], ['mailbox', 1.2], ['sign', 1.3], ['terrace', 1.4], ['grocer', 0.7]],
  oldtown: [['terrace', 5], ['grocer', 2.2], ['planters', 2.4], ['barrels', 1.6], ['slate', 1.6], ['bench', 1], ['hats', 0.5], ['hydrant', 1]],
  harbour: [['crates', 4], ['barrels', 3], ['ducks', 1.2], ['cones', 1.4], ['drums', 0.4], ['boxes', 1.4], ['sign', 1], ['hydrant', 1.2]],
  residential: [['mailbox', 2], ['moving', 1.4], ['free', 1.2], ['rubbish', 1.4], ['hydrant', 1.8], ['bench', 1], ['sign', 1.3], ['toys', 1.4], ['planters', 1.2]],
  park: [['bench', 4], ['balloons', 1.6], ['planters', 2], ['newsboxes', 1], ['sign', 1.4], ['slate', 0.8], ['terrace', 1.4], ['hydrant', 1]],
};
type Scene =
  | 'bench' | 'planters' | 'newsboxes' | 'mailbox' | 'meters' | 'sign' | 'terrace' | 'hydrant' | 'rubbish' | 'drums' | 'free' | 'boxes'
  | 'grocer' | 'barrels' | 'slate' | 'hats' | 'crates' | 'ducks' | 'cones' | 'moving' | 'toys' | 'balloons';

/** What another scene has within this distance (m) is in the way. */
const APART = 0.7;

const contacts: SphereContact[] = [{ point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, depth: 0, surface: 'wall', objectId: -1 }];
const f = newFrame();
const P = { x: 0, y: 0, z: 0 };
const Q = { x: 0, y: 0, z: 0 };
const ray: RayHit = { point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, distance: 0, surface: 'wall', objectId: -1 };

class Layer {
  private piles = 0;
  private turns = 0;
  /** What stands where, by cells of 2 m, with the scene it belongs to: two scenes never share a place. */
  private readonly cells = new Map<number, number[]>();
  private act = 0;

  constructor(
    private readonly town: Town,
    readonly query: WorldQuery,
    readonly out: Spot[],
  ) {}

  /** A new pile's number. */
  pile(): number {
    return this.piles++;
  }

  /** What is put from here on belongs together. */
  begin(): void {
    this.act++;
  }

  /** How far the houses are from the kerb along a scene, or as much of it as a yard would have. */
  deep(s: Strip, half: number): number {
    const most = s.wide + YARD;
    let deep = most;
    for (const along of [-half, 0, half]) {
      const x = s.x + s.dx * along, z = s.z + s.dz * along;
      chartToLocal(x, 0.8, z, P);
      chartToLocal(x + s.nx * RAY, 0.8, z + s.nz * RAY, Q);
      const l = Math.hypot(Q.x - P.x, Q.y - P.y, Q.z - P.z);
      Q.x = (Q.x - P.x) / l;
      Q.y = (Q.y - P.y) / l;
      Q.z = (Q.z - P.z) / l;
      // What stands on the footway itself is a tree or a lamp: things are kept off those one by one.
      if (this.query.raycast(P, Q, most, ray) && ray.distance > s.wide + 0.3) deep = Math.min(deep, ray.distance);
    }
    return deep;
  }

  private free(x: number, z: number): boolean {
    const i = Math.floor(x / 2), k = Math.floor(z / 2);
    for (let a = i - 1; a <= i + 1; a++) {
      for (let b = k - 1; b <= k + 1; b++) {
        const cell = this.cells.get(a * 4096 + b);
        if (!cell) continue;
        for (let n = 0; n < cell.length; n += 3) if (cell[n] !== this.act && Math.hypot(cell[n + 1] - x, cell[n + 2] - z) < APART) return false;
      }
    }
    return true;
  }

  /**
   * One thing at a chart point, facing along (dx, dz), `h` over whatever is there; `face` turns it on
   * (radians, to its left). Nothing is put inside a wall or a tree. True when it stands.
   */
  put(kind: PropKind, x: number, z: number, dx: number, dz: number, o: { h?: number; face?: number; version?: number; pile?: number; works?: boolean; tilt?: number; clear?: number } = {}): boolean {
    if (!this.free(x, z)) return false;
    const over = this.town.ground.over(x, z) + (o.h ?? 0);
    chartToLocal(x, over + 0.55, z, P);
    if (this.query.collideSphere(P, o.clear ?? 0.3, contacts) > 0) return false;
    if (kind === 'parasol') {
      // Room to be open in: awnings and trees are up there as well.
      chartToLocal(x, over + 2.1, z, P);
      if (this.query.collideSphere(P, 1, contacts) > 0) return false;
    }
    chartToLocal(x, over, z, P);
    frameAt(x, z, f);
    const l = Math.hypot(dx, dz) || 1;
    const c = Math.cos(o.face ?? 0), s = Math.sin(o.face ?? 0);
    // To the left of (dx, dz) is (dz, −dx).
    const gx = (dx * c + dz * s) / l, gz = (dz * c - dx * s) / l;
    let fx = f.east.x * gx + f.south.x * gz, fy = f.east.y * gx + f.south.y * gz, fz = f.east.z * gx + f.south.z * gz;
    const u = f.up;
    const rx = fy * u.z - fz * u.y, ry = fz * u.x - fx * u.z, rz = fx * u.y - fy * u.x;
    let ux = u.x, uy = u.y, uz = u.z;
    if (o.tilt) {
      // Leaning back.
      const ct = Math.cos(o.tilt), st = Math.sin(o.tilt);
      const ax = fx * ct + ux * st, ay = fy * ct + uy * st, az = fz * ct + uz * st;
      ux = ux * ct - fx * st;
      uy = uy * ct - fy * st;
      uz = uz * ct - fz * st;
      fx = ax;
      fy = ay;
      fz = az;
    }
    const turn = this.turns++;
    const key = Math.floor(x / 2) * 4096 + Math.floor(z / 2);
    const cell = this.cells.get(key);
    if (cell) cell.push(this.act, x, z);
    else this.cells.set(key, [this.act, x, z]);
    this.out.push({ kind: PROP[kind], version: o.version ?? 0, turn, works: o.works ?? false, x: P.x, y: P.y, z: P.z, fx, fy, fz, ux, uy, uz, rx, ry, rz, pile: o.pile ?? -1 });
    return true;
  }
}

/** A stretch of footway to put a scene on: along (dx, dz), out from the road (nx, nz). */
interface Strip {
  x: number;
  z: number;
  dx: number;
  dz: number;
  /** Towards the houses. */
  nx: number;
  nz: number;
  /** From the kerb to the back of the footway and to the houses (m), and whether cars stand on its edge. */
  wide: number;
  deep: number;
  parked: boolean;
}

/** How deep a yard is ever used (m), and how far to look for the houses. */
const YARD = 2.3;
const RAY = 14;

/** How long each scene is along the street (m). */
const LONG: Record<Scene, number> = {
  bench: 2.4, planters: 6, newsboxes: 1.6, mailbox: 1, meters: 13, sign: 1, terrace: 7.5, hydrant: 1, rubbish: 2.6, drums: 2.4, free: 3.4, boxes: 2.2,
  grocer: 4, barrels: 2.2, slate: 1.4, hats: 1.6, crates: 3, ducks: 4.4, cones: 4, moving: 3.6, toys: 2, balloons: 2.4,
};

function scene(y: Layer, name: Scene, s: Strip, r: Random): void {
  // (along, out): metres from the middle of the scene along the street, and from the kerb.
  const at = (along: number, out: number): [number, number] => [s.x + s.dx * along + s.nx * out, s.z + s.dz * along + s.nz * out];
  // The yard, where there is one worth the name; the back of the footway where there is none.
  const yard = s.deep - s.wide;
  const wall = yard > 1 ? s.deep - 0.55 : s.wide - 0.4;
  const kerb = s.parked ? (yard > 1 ? s.wide + 0.4 : wall) : 0.45;
  /** What people put out: by the kerb, unless there are cars. */
  const outside = s.parked || r() < 0.4 ? wall : 0.42;
  /** Facing the road, the houses, or along. */
  const road: [number, number] = [-s.nx, -s.nz];
  const put = (kind: PropKind, along: number, out: number, dir: [number, number], o: Parameters<Layer['put']>[5] = {}): boolean => {
    const [x, z] = at(along, out);
    return y.put(kind, x, z, dir[0], dir[1], o);
  };
  const a = (k: number): number => (r() - 0.5) * k;
  switch (name) {
    case 'bench':
      put('bench', 0, s.parked ? wall : kerb + 0.1, s.parked ? road : [s.nx, s.nz]);
      if (r() < 0.5) put('bin', 1.35, kerb, road);
      if (r() < 0.12) put('teddy', 0.3, (s.parked ? wall : kerb + 0.1) + (s.parked ? -0.02 : 0.02), s.parked ? road : [s.nx, s.nz], { h: 0.46 });
      return;
    case 'planters': {
      const row = r() < 0.7 ? wall : kerb;
      for (let i = 0; i < 3; i++) put('planter', (i - 1) * 2.3, row, road, { face: r() * 6 });
      return;
    }
    case 'newsboxes': {
      const n = 1 + Math.floor(r() * 2.6);
      for (let i = 0; i < n; i++) put('newsbox', (i - (n - 1) / 2) * 0.62, kerb, [s.nx, s.nz], { version: r() < 0.6 ? 0 : 1, face: a(0.08) });
      return;
    }
    case 'mailbox':
      put('mailbox', 0, kerb, [s.nx, s.nz]);
      return;
    case 'meters':
      for (let i = 0; i < 3; i++) put('parkingMeter', (i - 1) * 6, s.parked ? kerb : 0.35, road);
      return;
    case 'sign':
      put('sign', 0, s.parked ? kerb : 0.42, [-s.dx, -s.dz]);
      return;
    case 'hydrant':
      put('hydrant', 0, s.parked ? kerb : 0.5, [s.nx, s.nz]);
      return;
    case 'terrace': {
      // Far enough from the shop to open a parasol, and out of the way of those who only look.
      const n = s.wide > 2.4 ? 3 : 2;
      const out = yard > 1 ? s.wide + Math.max(0.95, yard / 2) : wall - 0.3;
      for (let i = 0; i < n; i++) {
        const c = (i - (n - 1) / 2) * 2.5;
        if (!put('cafeTable', c, out, road)) continue;
        put('cafeChair', c - 0.72, out + a(0.1), [s.dx, s.dz], { face: a(0.5) });
        put('cafeChair', c + 0.72, out + a(0.1), [-s.dx, -s.dz], { face: a(0.5) });
        if (r() < 0.5) put('parasol', c + 1.22, out + 0.1, road, { face: r() });
        else if (r() < 0.2) put('hat', c + 0.72, out, road, { h: 0.47 });
      }
      put('sign', -LONG.terrace / 2 + 0.1, out - 0.4, [-s.dx, -s.dz], { version: 1, face: a(0.3) });
      return;
    }
    case 'slate':
      put('sign', 0, wall - 0.2, [s.dx, s.dz], { version: 1, face: a(0.4) });
      return;
    case 'rubbish': {
      put('bin', -0.9, outside, road);
      const n = 2 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) put('binBag', -0.2 + i * 0.52, outside + a(0.16), road, { face: r() * 6 });
      if (r() < 0.6) put('cardboardBox', -1.65, outside, road, { face: a(1) });
      if (r() < 0.3) put('pizzaBox', -0.9, outside, road, { h: 0.99, face: a(2) });
      return;
    }
    case 'drums': {
      const p = y.pile();
      for (let i = 0; i < 3; i++) put('drum', (i - 1) * 0.72, wall - 0.05, road, { face: r() * 6, pile: p });
      put('drum', -0.36, wall - 0.05, road, { h: 0.355, pile: p, face: r() * 6 });
      return;
    }
    case 'free':
      put('mattress', 0, wall - 0.25, [s.dx, s.dz], { face: a(0.15) });
      put('lamp', 1.35, wall - 0.1, road);
      if (r() < 0.6) put('cardboardBox', -1.4, wall - 0.05, road, { face: a(0.8) });
      return;
    case 'boxes': {
      const p = y.pile();
      put('cardboardBox', -0.3, outside, road, { face: a(0.3), pile: p });
      put('cardboardBox', 0.33, outside - 0.03, road, { face: a(0.3), pile: p });
      put('cardboardBox', 0.02, outside - 0.01, road, { h: 0.405, face: a(0.6), pile: p });
      if (r() < 0.3) put('teddy', 0.02, outside - 0.01, road, { h: 0.81, pile: p, face: a(0.6) });
      return;
    }
    case 'moving': {
      const p = y.pile();
      put('lamp', -1.5, wall - 0.05, road);
      put('cardboardBox', -0.85, wall, road, { face: a(0.4), pile: p });
      put('cardboardBox', -0.25, wall, road, { face: a(0.4), pile: p });
      put('cardboardBox', -0.55, wall, road, { h: 0.405, face: a(0.7), pile: p });
      put('cafeChair', 0.45, wall - 0.05, road, { face: a(0.6) });
      put('drum', 1.1, wall, road);
      return;
    }
    case 'grocer': {
      // Three crates of melons, and a slate that commits itself to very little.
      for (let i = 0; i < 3; i++) {
        const c = (i - 1) * 0.78;
        const p = y.pile();
        put('crate', c, wall - 0.1, road, { pile: p, face: a(0.06) });
        const balls: [number, number, number][] = [[-0.14, 0.13, 0], [0.16, 0.12, 0], [0.01, -0.16, 0], [0.01, 0.03, 0.3]];
        for (const [u, v, h] of balls) put('melon', c + u * 1.5, wall - 0.1 + v * 1.4, road, { h: 0.585 + h, pile: p, face: r() * 6, tilt: a(1.6) });
      }
      put('sign', 1.75, wall - 0.35, [s.dx, s.dz], { version: 1, face: a(0.3) });
      return;
    }
    case 'barrels': {
      const p = y.pile();
      put('barrel', -0.33, wall - 0.05, road, { pile: p, face: a(0.8) });
      put('barrel', 0.33, wall - 0.05, road, { pile: p, face: a(0.8) });
      if (r() < 0.55) put('barrel', 0, wall - 0.05, road, { h: 0.885, pile: p, face: a(0.8) });
      return;
    }
    case 'hats':
      // A hat shop that is only a stack of hats on a barrel.
      put('barrel', 0, wall - 0.05, road);
      put('hat', 0, wall - 0.05, road, { h: 0.885, pile: y.pile() });
      return;
    case 'crates': {
      const p = y.pile();
      const n = 2 + Math.floor(r() * 2);
      for (let i = 0; i < n; i++) put('crate', (i - (n - 1) / 2) * 0.68, wall - 0.05, road, { face: a(0.16), pile: p });
      for (let i = 0; i < n - 1; i++) put('crate', (i - (n - 2) / 2) * 0.68 + a(0.1), wall - 0.05, road, { h: 0.585, face: a(0.3), pile: p });
      if (r() < 0.4) put('duck', a(0.3), wall - 0.05, road, { h: n > 2 ? 1.17 : 1.17, pile: p, face: a(1) });
      return;
    }
    case 'ducks':
      // One behind the other, on their way to something.
      for (let i = 0; i < 6; i++) put('duck', (i - 2.5) * 0.66, wall - 0.3 + Math.sin(i * 1.3) * 0.12, [s.dx, s.dz], { face: a(0.2) });
      return;
    case 'cones':
      for (let i = 0; i < 4; i++) put('cone', (i - 1.5) * 0.95, wall - 0.35, road, { face: a(0.5) });
      return;
    case 'toys':
      put(r() < 0.6 ? 'football' : 'duck', -0.4, wall - 0.2, road, { face: r() * 6 });
      if (r() < 0.6) put('teddy', 0.5, wall, road, { face: a(0.5) });
      return;
    case 'balloons': {
      put('bench', 0, s.parked ? wall : kerb + 0.1, s.parked ? road : [s.nx, s.nz]);
      const b = s.parked ? wall : kerb + 0.1;
      for (let i = 0; i < 4; i++) put('balloon', 0.95 + a(0.5), b + a(0.5), road, { h: 0.1 + r() * 0.5, face: r() * 6 });
    }
  }
}

function pick(list: readonly (readonly [Scene, number])[], r: Random, not: Scene | null): Scene {
  let total = 0;
  for (const [name, w] of list) if (name !== not) total += w;
  let q = r() * total;
  for (const [name, w] of list) {
    if (name === not) continue;
    q -= w;
    if (q <= 0) return name;
  }
  return list[0][0];
}

/** Every loose thing in town. */
export function* layProps(town: Town, layout: CityLayout, query: WorldQuery, seed: number, out: Spot[]): Generator<void> {
  const y = new Layer(town, query, out);
  // The gardens first: the street makes do with what is left between them.
  for (const w of town.works) roadworks(y, town.roads.edges[w.edge], w.side, w.from, w.to);
  yield* gardens(y, layout, seed);
  yield* parks(y, layout, seed);
  yield* streets(y, town, layout, seed);
}

function* streets(y: Layer, town: Town, layout: CityLayout, seed: number): Generator<void> {
  const c = { x: 0, z: 0 }, d = { x: 0, z: 0 };
  for (const e of town.roads.edges) {
    const k = ROAD_CLASSES[e.cls];
    const half = halfCarriageway(k);
    for (const side of [1, -1] as const) {
      const r = mulberry32(mixSeed(seed, 0x9409 + e.id * 2 + (side > 0 ? 1 : 0)));
      const parked = (side > 0 ? e.parkRight : e.parkLeft) && e.cls === 'street';
      const strip = (s: number): Strip => {
        lineAt(e, s - 0.8, c);
        lineAt(e, s + 0.8, d);
        const l = Math.hypot(d.x - c.x, d.z - c.z) || 1;
        const dx = (d.x - c.x) / l, dz = (d.z - c.z) / l;
        lineAt(e, s, c);
        // The right of the way along is (−dz, dx).
        const nx = -dz * side, nz = dx * side;
        const o = half + CURB_WIDTH;
        return { x: c.x + nx * o, z: c.z + nz * o, dx, dz, nx, nz, wide: k.sidewalkWidth, deep: k.sidewalkWidth + 0.6, parked };
      };
      const mid = strip((e.from + e.to) / 2);
      const where = districtAt(layout, mid.x + mid.nx * 9, mid.z + mid.nz * 9) ?? 'residential';
      const list = STREET_LIFE[where];
      // Bins by the crossings, as it should be.
      for (const s of [e.from + 3.6, e.to - 3.6]) {
        const q = strip(s);
        const o = q.parked ? q.wide - 0.42 : 0.42;
        y.begin();
        if (r() < 0.78) y.put('bin', q.x + q.nx * o, q.z + q.nz * o, q.nx, q.nz);
      }
      let s = e.from + 6.5 + r() * 4;
      let last: Scene | null = null;
      for (;;) {
        const name = pick(list, r, last);
        const long = LONG[name];
        if (s + long > e.to - 5.5) break;
        const place = strip(s + long / 2);
        place.deep = y.deep(place, long / 2);
        y.begin();
        scene(y, name, place, r);
        last = name;
        s += long + 2.2 + r() * 7;
      }
      yield;
    }
  }
}

/** The strip of grass before the houses, where people show who they are. */
function* gardens(y: Layer, layout: CityLayout, seed: number): Generator<void> {
  let n = 0;
  for (const lot of layout.lots) {
    if (lot.district !== 'residential') continue;
    const r = mulberry32(mixSeed(seed, 0x6a4d + lot.id));
    if (r() < 0.36) continue;
    const a = lot.outline[lot.frontEdge], b = lot.outline[(lot.frontEdge + 1) % lot.outline.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 6) continue;
    const dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len;
    // Inwards: the outline runs with its inside on the left of (dx, dz) turned: (−dz, dx).
    const nx = -dz, nz = dx;
    const m = len * (0.25 + r() * 0.5);
    const put = (kind: PropKind, along: number, out: number, face = 0, version = 0, h = 0, pile = -1): void => {
      const q = m + along;
      if (q < 0.8 || q > len - 0.8) return;
      y.put(kind, a[0] + dx * q + nx * out, a[1] + dz * q + nz * out, -nx, -nz, { face, version, h, pile, clear: 0.18 });
    };
    y.begin();
    const theme = r();
    if (theme < 0.16) {
      // The meeting: one of them on a box, the rest listening.
      const p = y.pile();
      put('crate', 0, 0.62, Math.PI / 2, 0, 0, p);
      put('gnome', 0, 0.62, Math.PI / 2, 1, 0.585, p);
      for (let i = 0; i < 5; i++) put('gnome', 1 + (i >> 1) * 0.55, 0.38 + (i % 2) * 0.5, -Math.PI / 2);
    } else if (theme < 0.34) for (let i = 0; i < 5; i++) put('flamingo', (i - 2) * 0.85 + r() * 0.3, 0.35 + r() * 0.45, (r() - 0.5) * 2.4);
    else if (theme < 0.44) {
      // Queueing, politely, behind a flamingo.
      put('flamingo', -1.4, 0.55, Math.PI / 2);
      for (let i = 0; i < 4; i++) put('gnome', -0.75 + i * 0.5, 0.55, Math.PI / 2);
    } else if (theme < 0.6) {
      put('gnome', -0.3, 0.5, (r() - 0.5) * 0.8);
      if (r() < 0.5) put('flamingo', 0.5, 0.6, (r() - 0.5) * 2);
    } else if (theme < 0.72) {
      put('football', 0, 0.45);
      put('gnome', 1.6, 0.5, Math.PI / 2, 1);
      put('gnome', 1.6, 0.95, Math.PI / 2);
    } else if (theme < 0.82) {
      put('lamp', 0, 0.7);
      put('cafeChair', 0.75, 0.6);
    } else if (theme < 0.9) {
      put('duck', 0, 0.5);
      put('duck', 0.5, 0.55, 0.3);
      put('gnome', 1.2, 0.5, Math.PI / 2, 1);
    } else {
      put('teddy', 0, 0.6);
      put('teddy', 0.55, 0.55, 0.2);
      put('drum', 1.1, 0.6);
    }
    put('planter', -m + 1.1, 0.5);
    if (r() < 0.6) put('planter', len - m - 1.1, 0.5);
    if (++n % 10 === 0) yield;
  }
}

function* parks(y: Layer, layout: CityLayout, seed: number): Generator<void> {
  let id = 0;
  for (const park of layout.parks) {
    const r = mulberry32(mixSeed(seed, 0x9a4c + id++));
    let cx = 0, cz = 0;
    for (const p of park) {
      cx += p[0] / park.length;
      cz += p[1] / park.length;
    }
    const inside = (x: number, z: number): boolean => within(park, x, z);
    // Benches along the edges, looking in; a bin between every other two.
    for (let i = 0; i < park.length; i++) {
      const a = park[i], b = park[(i + 1) % park.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len;
      const s0 = Math.sign((cx - a[0]) * -dz + (cz - a[1]) * dx) || 1;
      const nx = -dz * s0, nz = dx * s0;
      for (let q = 14; q < len - 14; q += 13 + r() * 5) {
        const at = (along: number, out: number): Point2 => [a[0] + dx * (q + along) + nx * out, a[1] + dz * (q + along) + nz * out];
        const p = at(0, 8.5);
        if (!inside(p[0], p[1])) continue;
        y.begin();
        y.put('bench', p[0], p[1], nx, nz);
        const w = at(1.5, 8.4);
        if (r() < 0.5) y.put('bin', w[0], w[1], nx, nz);
        if (r() < 0.25) for (let k = 0; k < 5; k++) y.put('balloon', ...at(-1.1 + r() * 0.5, 8.3 + r() * 0.5), nx, nz, { h: 0.1 + r() * 0.6, face: r() * 6 });
      }
    }
    yield;
    const spot = (tries = 12): Point2 | null => {
      y.begin();
      for (let t = 0; t < tries; t++) {
        const a = r() * 6.283, d = Math.sqrt(r()) * 85;
        const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
        chartToLocal(x, 0.9, z, P);
        if (inside(x, z) && y.query.collideSphere(P, 3, contacts) === 0) return [x, z];
      }
      return null;
    };
    // The teddies' tea; a match with gnomes for goalposts; ducks, following the wrong one; flamingos.
    for (let i = 0; i < 3; i++) {
      const p = spot();
      if (!p) continue;
      y.put('cafeTable', p[0], p[1], 1, 0);
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * 6.283 + 0.4;
        const x = p[0] + Math.cos(a) * 0.85, z = p[1] + Math.sin(a) * 0.85;
        y.put('cafeChair', x, z, p[0] - x, p[1] - z);
        y.put(k === 3 ? 'gnome' : 'teddy', x, z, p[0] - x, p[1] - z, { h: 0.47, pile: y.pile() });
      }
    }
    for (let i = 0; i < 2; i++) {
      const p = spot();
      if (!p) continue;
      y.put('football', p[0], p[1], 1, 0);
      for (const w of [-1, 1]) for (const k of [-1, 1]) y.put('gnome', p[0] + w * 7, p[1] + k * 1.2, -w, 0, { version: 1 });
    }
    for (let i = 0; i < 2; i++) {
      const p = spot();
      if (!p) continue;
      for (let k = 0; k < 7; k++) y.put('duck', p[0] + k * 0.62, p[1] + Math.sin(k * 0.9) * 0.35, -1, 0, { face: (r() - 0.5) * 0.4 });
    }
    for (let i = 0; i < 3; i++) {
      const p = spot();
      if (!p) continue;
      for (let k = 0; k < 6; k++) y.put('flamingo', p[0] + (r() - 0.5) * 4, p[1] + (r() - 0.5) * 4, r() - 0.5, r() - 0.5);
    }
    yield;
  }
}

/** A hole nobody has ever seen anybody in, properly fenced off. */
function roadworks(y: Layer, e: RoadEdge, side: 1 | -1, from: number, to: number): void {
  const half = halfCarriageway(ROAD_CLASSES[e.cls]);
  const c = { x: 0, z: 0 }, d = { x: 0, z: 0 };
  const at = (s: number, off: number): { x: number; z: number; dx: number; dz: number } => {
    lineAt(e, s - 0.5, c);
    lineAt(e, s + 0.5, d);
    const l = Math.hypot(d.x - c.x, d.z - c.z) || 1;
    const dx = (d.x - c.x) / l, dz = (d.z - c.z) / l;
    lineAt(e, s, c);
    return { x: c.x - dz * off * side, z: c.z + dx * off * side, dx, dz };
  };
  // On the narrow streets half of it is on the pavement, like everything else there.
  const middle = e.cls === 'street' ? half + 0.05 : half - 1;
  const put = (kind: PropKind, s: number, off: number, way: 1 | -1, o: Parameters<Layer['put']>[5] = {}): void => {
    const q = at(s, off);
    y.put(kind, q.x, q.z, q.dx * way, q.dz * way, { ...o, works: true });
  };
  put('barrier', from, middle, -1);
  put('barrier', to, middle, 1);
  for (let s = from + 1.6; s < to - 1; s += 1.9) put('cone', s, middle - 0.95, 1, { face: s * 3 });
  put('sign', from + 0.6, half + CURB_WIDTH + 0.4, -1);
  const p = y.pile();
  put('barrel', to - 1.3, middle + 0.25, 1, { pile: p });
  put('crate', to - 2.1, middle + 0.2, 1, { pile: p, face: 0.2 });
  put('sign', to - 0.6, half + CURB_WIDTH + 0.4, 1);
}
