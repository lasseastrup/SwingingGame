/**
 * The landmarks' own geometry (DESIGN §9.4, §9.6): the Needle's spire, rooftop water towers and the harbour's
 * lattice cranes. Each is drawn into the massing (always shown, whatever LOD its building shows), gets a simpler
 * collider of boxes and prisms, and exposes its anchor features. Everything is in the building's own metres.
 */
import type { AnchorKind } from '../../contracts/world';
import type { CraneSpec, LandmarkSpec, SpireSpec, WaterTowerSpec } from './lot';
import { KIND_ROOF, KIND_TRIM, KIND_WALL, MassingBuilder, add, normalise, scale, type V3 } from './mesh';

/** An anchor in the building's own metres. */
export interface LocalAnchor {
  p: V3;
  n: V3;
  kind: AnchorKind;
}

/** Colours a landmark asks for (sRGB hex): wall (kind 4), trim (kind 3), roof (kind 2). */
export interface LandmarkColours {
  wall: string;
  trim: string;
  roof: string;
}

export const LANDMARK_COLOURS: Record<LandmarkSpec['kind'], LandmarkColours> = {
  spire: { wall: '#C9D2D8', trim: '#3A444C', roof: '#E8ECEE' },
  waterTower: { wall: '#7A5A3C', trim: '#3F4447', roof: '#4C5650' },
  crane: { wall: '#E2AE2A', trim: '#3A3F44', roof: '#9C9A93' },
};

export interface LandmarkGeometry {
  /** Drawn geometry, in the massing's vertex format (slot 0 throughout: the caller rewrites it). */
  draw: MassingBuilder;
  /** Collider geometry (closed, outward-facing). */
  collide: MassingBuilder;
  anchors: LocalAnchor[];
  /** Highest point above the building's ground. */
  top: number;
}

export function landmarkGeometry(spec: LandmarkSpec, ground = 0): LandmarkGeometry {
  switch (spec.kind) {
    case 'spire':
      return spire(spec);
    case 'waterTower':
      return waterTower(spec);
    case 'crane':
      return crane(spec, ground);
  }
}

function spire(s: SpireSpec): LandmarkGeometry {
  const draw = new MassingBuilder();
  const collide = new MassingBuilder();
  const mastFoot = s.top - 14;
  // A square, tapering steel spire on a short plinth, then a thin mast with a lamp at the tip.
  draw.use(0, KIND_TRIM).prism(s.x, s.z, s.base, s.base + 1.2, s.radius + 0.8, s.radius + 0.8, 4, true, false, Math.PI / 4);
  draw.use(0, KIND_WALL).prism(s.x, s.z, s.base + 1.2, mastFoot, s.radius, 0.45, 4, true, false, Math.PI / 4);
  draw.use(0, KIND_ROOF).prism(s.x, s.z, mastFoot, s.top - 0.5, 0.2, 0.12, 6, true);
  draw.use(0, KIND_TRIM).prism(s.x, s.z, s.top - 0.5, s.top, 0.3, 0.3, 6, true);
  collide.prism(s.x, s.z, s.base, s.base + 1.2, s.radius + 0.8, s.radius + 0.8, 4, true, false, Math.PI / 4);
  collide.prism(s.x, s.z, s.base + 1.2, mastFoot, s.radius, 0.45, 4, true, false, Math.PI / 4);
  collide.prism(s.x, s.z, mastFoot, s.top, 0.3, 0.3, 6, true);
  return { draw, collide, anchors: [{ p: [s.x, s.top, s.z], n: [0, 1, 0], kind: 'spire' }], top: s.top };
}

function waterTower(s: WaterTowerSpec): LandmarkGeometry {
  const draw = new MassingBuilder();
  const collide = new MassingBuilder();
  const R = s.radius;
  const y0 = s.base;
  const y1 = y0 + s.legs;
  const y2 = y1 + s.tank;
  const leg = (a: number, b: number, k: number): V3 => [s.x + a * R * k, 0, s.z + b * R * k];
  const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]] as const;
  // Four splayed legs with X bracing between them, a ring beam under the tank.
  draw.use(0, KIND_TRIM);
  const feet = corners.map(([a, b]) => leg(a, b, 0.62));
  const heads = corners.map(([a, b]) => leg(a, b, 0.52));
  for (let i = 0; i < 4; i++) {
    const f: V3 = [feet[i][0], y0, feet[i][2]];
    const h: V3 = [heads[i][0], y1, heads[i][2]];
    draw.beam(f, h, 0.24);
    collide.beam(f, h, 0.24);
    const j = (i + 1) % 4;
    const fj: V3 = [feet[j][0], y0 + 0.4, feet[j][2]];
    const hj: V3 = [heads[j][0], y1 - 0.3, heads[j][2]];
    draw.beam([f[0], y0 + 0.4, f[2]], hj, 0.08);
    draw.beam(fj, [h[0], y1 - 0.3, h[2]], 0.08);
  }
  // The tank: wooden staves, three steel hoops, a conical roof with a finial.
  draw.use(0, KIND_WALL).prism(s.x, s.z, y1, y2, R, R, 12, false, true);
  draw.use(0, KIND_TRIM);
  for (const f of [0.18, 0.5, 0.82]) draw.prism(s.x, s.z, y1 + s.tank * f - 0.06, y1 + s.tank * f + 0.06, R + 0.04, R + 0.04, 12, true, true);
  draw.use(0, KIND_ROOF).prism(s.x, s.z, y2, y2 + s.cone, R + 0.18, 0, 12, false, true);
  draw.use(0, KIND_TRIM).prism(s.x, s.z, y2 + s.cone - 0.1, y2 + s.cone + 0.5, 0.08, 0.04, 6, true);
  collide.prism(s.x, s.z, y1, y2, R, R, 12, false, true);
  collide.prism(s.x, s.z, y2, y2 + s.cone, R + 0.18, 0, 12, false, true);
  // The rim where the roof meets the staves: a ring of anchors round it.
  const anchors: LocalAnchor[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const c = Math.cos(a), d = Math.sin(a);
    anchors.push({ p: [s.x + c * (R + 0.18), y2, s.z + d * (R + 0.18)], n: normalise([c, 0.8, d]), kind: 'other' });
  }
  return { draw, collide, anchors, top: y2 + s.cone + 0.5 };
}

function crane(s: CraneSpec, ground: number): LandmarkGeometry {
  const draw = new MassingBuilder();
  const collide = new MassingBuilder();
  const H = s.height;
  const h = 1.0; // half the mast's side
  const dir: V3 = [Math.cos(s.heading), 0, Math.sin(s.heading)];
  const side: V3 = [-dir[2], 0, dir[0]];
  const at = (along: number, y: number, lat: number): V3 => [s.x + dir[0] * along + side[0] * lat, y, s.z + dir[2] * along + side[2] * lat];
  const padTop = 0.6;
  // Concrete pad, reaching down below the curved ground like a skirt.
  draw.use(0, KIND_ROOF).box(s.x - 2.8, s.x + 2.8, ground, padTop, s.z - 2.8, s.z + 2.8);
  collide.box(s.x - 2.8, s.x + 2.8, ground, padTop, s.z - 2.8, s.z + 2.8);

  // The mast: four corner posts with horizontal struts and alternating diagonals on every face.
  draw.use(0, KIND_WALL);
  const post = [[h, h], [-h, h], [-h, -h], [h, -h]] as const;
  for (const [a, b] of post) draw.beam([s.x + a, padTop, s.z + b], [s.x + a, H, s.z + b], 0.22);
  const step = 2.4;
  const levels = Math.max(1, Math.floor((H - padTop) / step));
  for (let l = 0; l < levels; l++) {
    const ya = padTop + ((H - padTop) * l) / levels;
    const yb = padTop + ((H - padTop) * (l + 1)) / levels;
    for (let i = 0; i < 4; i++) {
      const [a0, b0] = post[i];
      const [a1, b1] = post[(i + 1) % 4];
      const flip = (l + i) % 2 === 0;
      draw.beam([s.x + a0, flip ? ya : yb, s.z + b0], [s.x + a1, flip ? yb : ya, s.z + b1], 0.09);
      draw.beam([s.x + a0, yb, s.z + b0], [s.x + a1, yb, s.z + b1], 0.09, false);
    }
  }
  collide.box(s.x - h - 0.1, s.x + h + 0.1, padTop, H, s.z - h - 0.1, s.z + h + 0.1);

  // Slewing unit, cab and the tower head (four legs up to an apex).
  const y0 = H;
  const y1 = H + 1.3;
  draw.use(0, KIND_TRIM).box(s.x - 1.4, s.x + 1.4, y0, y1, s.z - 1.4, s.z + 1.4);
  collide.box(s.x - 1.4, s.x + 1.4, y0, y1, s.z - 1.4, s.z + 1.4);
  const cab = at(1.6, y0 - 0.4, 1.7);
  draw.use(0, KIND_WALL).box(cab[0] - 0.9, cab[0] + 0.9, y0 - 0.9, y1 + 0.6, cab[2] - 0.9, cab[2] + 0.9);
  const apex: V3 = [s.x, y1 + 6.5, s.z];
  draw.use(0, KIND_WALL);
  for (const [a, b] of post) draw.beam([s.x + a * 0.8, y1, s.z + b * 0.8], apex, 0.16);
  collide.box(s.x - 0.4, s.x + 0.4, y1, apex[1], s.z - 0.4, s.z + 0.4);

  // The jib: a triangular lattice, two bottom chords and a top chord, out to its tip.
  const J = s.jib;
  const jb = y1;
  const jt = y1 + 1.5;
  const chords: [number, number][] = [
    [jb, 0.65],
    [jb, -0.65],
    [jt, 0],
  ];
  for (const [y, lat] of chords) draw.beam(at(1.4, y, lat), at(J, y, lat * (y === jt ? 1 : 0.6)), 0.16);
  const jsteps = Math.max(2, Math.round((J - 1.4) / 2.2));
  for (let i = 0; i < jsteps; i++) {
    const a0 = 1.4 + ((J - 1.4) * i) / jsteps;
    const a1 = 1.4 + ((J - 1.4) * (i + 1)) / jsteps;
    const w0 = 0.65 * (1 - (0.4 * i) / jsteps);
    const w1 = 0.65 * (1 - (0.4 * (i + 1)) / jsteps);
    draw.beam(at(a0, jb, w0), at(a1, jt, 0), 0.07);
    draw.beam(at(a0, jb, -w0), at(a1, jt, 0), 0.07);
    draw.beam(at(a1, jb, w1), at(a1, jb, -w1), 0.07, false);
  }
  collide.use(0, KIND_WALL);
  boxAlong(collide, at(1.4, 0, 0), dir, side, J - 1.4, -0.75, 0.75, jb - 0.1, jt + 0.1);

  // The counter-jib: a flat lattice back the other way, its counterweights at the end.
  const C = s.counterJib;
  draw.use(0, KIND_WALL);
  draw.beam(at(-1.4, jb, 0.8), at(-C, jb, 0.8), 0.16);
  draw.beam(at(-1.4, jb, -0.8), at(-C, jb, -0.8), 0.16);
  for (let i = 0; i <= 4; i++) {
    const a = -1.4 - ((C - 1.4) * i) / 4;
    draw.beam(at(a, jb, 0.8), at(a, jb, -0.8), 0.08, false);
  }
  draw.use(0, KIND_ROOF);
  boxAlong(draw, at(-C + 0.2, 0, 0), dir, side, 2.2, -1.1, 1.1, jb - 2.2, jb + 0.2);
  collide.use(0, KIND_WALL);
  boxAlong(collide, at(-C, 0, 0), dir, side, C - 1.4, -1.1, 1.1, jb - 2.2, jb + 0.3);

  // Tie bars from the apex to the jib and the counter-jib.
  draw.use(0, KIND_TRIM);
  draw.beam(apex, at(J * 0.62, jt, 0), 0.07);
  draw.beam(apex, at(-C + 0.5, jb, 0), 0.07);

  const tip = at(J, jt, 0);
  const tail = at(-C, jb + 0.2, 0);
  const anchors: LocalAnchor[] = [
    { p: tip, n: normalise(add(dir, [0, 1, 0])), kind: 'crane' },
    { p: apex, n: [0, 1, 0], kind: 'crane' },
    { p: tail, n: normalise(add(scale(dir, -1), [0, 1, 0])), kind: 'crane' },
  ];
  return { draw, collide, anchors, top: apex[1] };
}

/** A box along a horizontal direction: `along` metres from `o`, lateral and vertical extents given. */
function boxAlong(m: MassingBuilder, o: V3, dir: V3, side: V3, along: number, l0: number, l1: number, y0: number, y1: number): void {
  const P = (a: number, l: number, y: number): V3 => [o[0] + dir[0] * a + side[0] * l, y, o[2] + dir[2] * a + side[2] * l];
  const c: V3 = [o[0] + dir[0] * along * 0.5 + side[0] * (l0 + l1) * 0.5, (y0 + y1) / 2, o[2] + dir[2] * along * 0.5 + side[2] * (l0 + l1) * 0.5];
  const q = (a: V3, b: V3, d: V3, e: V3) => m.quadOut([a, b, d, e], c);
  q(P(0, l0, y0), P(along, l0, y0), P(along, l0, y1), P(0, l0, y1));
  q(P(0, l1, y0), P(along, l1, y0), P(along, l1, y1), P(0, l1, y1));
  q(P(0, l0, y0), P(0, l1, y0), P(0, l1, y1), P(0, l0, y1));
  q(P(along, l0, y0), P(along, l1, y0), P(along, l1, y1), P(along, l0, y1));
  q(P(0, l0, y1), P(along, l0, y1), P(along, l1, y1), P(0, l1, y1));
  q(P(0, l0, y0), P(along, l0, y0), P(along, l1, y0), P(0, l1, y0));
}
