/**
 * The game's buildings: lots to buildings, placement on the curved ground, colliders, anchors and LOD.
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import type { Lot } from '../../src/contracts/city';
import { newRayHit } from '../../src/contracts/world';
import { GROUND_RADIUS, chartToLocal, frameAt, newFrame } from '../../src/world/chart';
import { StaticWorldQuery, sphereGround } from '../../src/world/physics/staticWorld';
import { T_EXT, area2, buildLOD1, fpAt, isPitched, styleAt, type XZ } from '../../src/vendor/storey/storey.js';
import { DISTRICT_PALETTES } from '../../src/world/buildings/districts';
import { ROOFINGS, WALLS, packHex } from '../../src/world/buildings/facade';
import { buildingForLot, lotFrame, planLot } from '../../src/world/buildings/lot';
import { buildCityData, unpackAnchors, type CityData } from '../../src/world/buildings/massing';
import { hiddenByHorizon } from '../../src/world/buildings/lod';
import { generateCityBuildingsSync } from '../../src/world/buildings/city';
import { asQuad, dropShortEdges, offsetPolygon, polygonInside } from '../../src/world/buildings/polygon';
import { generateCityLayout } from '../../src/world/layout/index';
import { standInWithLandmarks } from '../../src/world/buildings/sandbox';

const layout = standInWithLandmarks(1);

/** A handful of lots that are not rectangles: a cut corner, a trapezoid, a flatiron-like wedge, a pentagon. */
function oddLots(): Lot[] {
  const base: Omit<Lot, 'outline' | 'id' | 'seed'> = { district: 'midtown', frontEdge: 0, storeys: [6, 14] };
  const shapes: [number, number][][] = [
    [[1000, -80], [1040, -80], [1048, -72], [1048, -40], [1000, -40]],
    [[1100, -80], [1150, -80], [1140, -40], [1110, -40]],
    [[1200, -80], [1260, -80], [1250, -60], [1215, -48]],
    [[1300, -90], [1340, -95], [1360, -70], [1335, -45], [1302, -55]],
  ];
  return shapes.map((outline, i) => ({ ...base, id: 900 + i, seed: 77 + i, outline, district: (['midtown', 'oldtown', 'downtown', 'residential'] as const)[i] }));
}

describe('buildingForLot', () => {
  it('is deterministic per lot and varies with the seed', () => {
    for (const lot of layout.lots.slice(0, 60)) {
      expect(JSON.stringify(buildingForLot(lot))).toBe(JSON.stringify(buildingForLot({ ...lot })));
    }
    let differ = 0;
    for (const lot of layout.lots.slice(0, 60)) if (JSON.stringify(buildingForLot(lot)) !== JSON.stringify(buildingForLot({ ...lot, seed: lot.seed ^ 0x5555 }))) differ++;
    expect(differ).toBeGreaterThan(55);
  });

  it('builds every stand-in lot, within its storey range, the Needle about 150 m to its roof', () => {
    for (const lot of layout.lots) {
      const p = planLot(lot);
      if (lot.landmark === 'crane') {
        expect(p.building).toBeNull();
        expect(p.landmark?.kind).toBe('crane');
        continue;
      }
      expect(p.building, `lot ${lot.id}`).not.toBeNull();
      const n = p.building!.floors.length;
      if (lot.landmark === 'needle') {
        expect(p.landmark?.kind).toBe('spire');
        const roof = p.landmark!.kind === 'spire' ? p.landmark!.base : 0;
        expect(roof).toBeGreaterThan(140);
        expect(roof).toBeLessThan(160);
        expect(p.landmark!.kind === 'spire' && p.landmark!.top).toBeGreaterThanOrEqual(180);
      } else if (lot.landmark !== 'waterTower') {
        expect(n).toBeGreaterThanOrEqual(lot.storeys[0]);
        expect(n).toBeLessThanOrEqual(lot.storeys[1]);
      }
    }
  });

  it('keeps the building inside its lot: footprints after the wall offset, and every part of Storey’s own shell of it', () => {
    const lots = [...layout.lots.filter((_, i) => i % 7 === 0), ...oddLots()];
    for (const lot of lots) {
      const { building: b, frame } = planLot(lot);
      if (!b) continue;
      const outline = frame.outline;
      for (let k = 0; k <= b.floors.length; k++) {
        const wall = offsetPolygon(fpAt(b, k), T_EXT)!;
        expect(polygonInside(wall, outline), `lot ${lot.id} storey ${k}: wall line outside the lot`).toBe(true);
      }
      // Every vertex of the shell (walls, details, canopies, eaves) stands over the lot.
      const { op } = buildLOD1(b, 0);
      const pts: XZ[] = [];
      for (let i = 0; i < op.p.length; i += 3) pts.push({ x: op.p[i], z: op.p[i + 2] });
      const out = pts.filter((p) => !polygonInside([p, p, p], outline, 1e-3));
      expect(out.length, `lot ${lot.id} (${lot.district}): ${out.length} shell vertices outside the lot`).toBe(0);
    }
  }, 60_000);

  it('builds every lot of the real city, the Needle as a tower on a plaza', () => {
    // The real lots have corners cut back a metre or so where they come near a junction's paving:
    // the inset closes those up rather than leave a sliver of wall Storey refuses.
    for (const seed of [1, 2]) {
      for (const lot of generateCityLayout(seed).lots) {
        if (lot.landmark === 'crane') continue;
        const p = planLot(lot);
        expect(p.building, `seed ${seed} lot ${lot.id} (${lot.district})`).not.toBeNull();
        if (lot.landmark === 'needle') {
          expect(asQuad(p.building!.footprint), 'the Needle’s footprint').not.toBeNull();
          expect(p.landmark?.kind).toBe('spire');
        }
      }
    }
  }, 60_000);

  it('closes up short edges by dropping a convex corner, staying inside', () => {
    // A 40 × 30 rectangle with one corner cut 1.2 m across, inset as a building is.
    const lot: XZ[] = [
      { x: 0, z: 0 },
      { x: 40, z: 0 },
      { x: 40, z: 29.15 },
      { x: 39.15, z: 30 },
      { x: 0, z: 30 },
    ];
    const inset = offsetPolygon(lot, -1.45)!;
    expect(inset).toHaveLength(5);
    const closed = dropShortEdges(inset, 1);
    expect(closed).toHaveLength(4);
    expect(asQuad(closed)).not.toBeNull();
    expect(polygonInside(closed, inset)).toBe(true);
    // Nothing shorter than the limit: unchanged; and never fewer than three corners.
    expect(dropShortEdges(lot, 0.5)).toEqual(lot);
    expect(dropShortEdges(lot, 100)).toHaveLength(3);
  });

  it('builds non-rectangular lots on their whole outline', () => {
    for (const lot of oddLots()) {
      const b = buildingForLot(lot);
      expect(b, `lot ${lot.id}`).not.toBeNull();
      expect(b!.footprint.length).toBe(lot.outline.length);
    }
  });

  it('gives the districts their characters', () => {
    const by = new Map<string, { pitched: number; setbacks: number; n: number; storeys: number }>();
    for (const lot of layout.lots) {
      const b = buildingForLot(lot);
      if (!b || lot.landmark) continue;
      const e = by.get(lot.district) ?? { pitched: 0, setbacks: 0, n: 0, storeys: 0 };
      e.n++;
      e.storeys += b.floors.length;
      if (isPitched(b)) e.pitched++;
      if (b.floors.some((f) => f.shape)) e.setbacks++;
      by.set(lot.district, e);
    }
    expect(by.get('oldtown')!.pitched / by.get('oldtown')!.n).toBeGreaterThan(0.6);
    expect(by.get('harbour')!.pitched / by.get('harbour')!.n).toBeGreaterThan(0.6);
    expect(by.get('downtown')!.setbacks / by.get('downtown')!.n).toBeGreaterThan(0.5);
    expect(by.get('downtown')!.storeys / by.get('downtown')!.n).toBeGreaterThan(20);
    for (const lot of layout.lots.filter((l) => l.district === 'harbour').slice(0, 20)) {
      const b = buildingForLot(lot);
      if (b && !lot.landmark) expect(['warehouse', 'brick']).toContain(styleAt(b, 0).preset);
    }
  });
});

describe('city massing, colliders and anchors', () => {
  // A few blocks round one crossing in every district, landmarks included.
  const near = (l: Lot, [x, z]: [number, number]) => Math.abs(l.outline[0][0] - x) < 120 && Math.abs(l.outline[0][1] - z) < 150;
  const spots: [number, number][] = [[0, 0], [450, 75], [-200, -375], [100, -375], [-500, -375], [450, -375]];
  const lots = layout.lots.filter((l) => spots.some((p) => near(l, p)) || l.landmark);
  const { data } = buildCityData({ lots });
  const anchors = unpackAnchors(data.anchors);

  it('places every building standing on the curved ground, its skirt below the ground at every corner', () => {
    for (const r of data.records) {
      const lot = lots[r.index];
      const up = frameAt(r.cx, r.cz, newFrame()).up;
      // The column for local up is the ground's up at the lot.
      expect(r.matrix[4]).toBeCloseTo(up.x, 9);
      expect(r.matrix[5]).toBeCloseTo(up.y, 9);
      expect(r.matrix[6]).toBeCloseTo(up.z, 9);
      // The skirt's foot is below the ground under every corner of the lot.
      for (const p of lotFrame(lot).outline) {
        const foot = new THREE.Vector3(p.x, -r.skirt, p.z).applyMatrix4(new THREE.Matrix4().fromArray(r.matrix));
        expect(foot.length(), `building ${r.index}`).toBeLessThan(GROUND_RADIUS - 0.2);
      }
      // The ground floor is no more than a metre below the street at the lot's centre.
      expect(r.sink).toBeGreaterThanOrEqual(0);
      expect(r.sink).toBeLessThanOrEqual(1);
    }
  });

  it('tells the shader how thin the rims of the flat roofs are, and of nothing else', () => {
    const rimmed = new Set<number>();
    for (const c of data.cells) {
      for (let v = 0; v < c.slot.length; v++) {
        const kind = c.fac2[v * 2 + 1], thin = c.fac[v * 4];
        if (kind < 2 || thin === 0) continue;
        const r = data.records[c.tag[v]];
        expect(kind).toBeGreaterThan(2);
        const upright = Math.abs(c.nrm[v * 3] * r.matrix[4] + c.nrm[v * 3 + 1] * r.matrix[5] + c.nrm[v * 3 + 2] * r.matrix[6]) < 13;
        // A coping is as wide as the wall is thick; what it lies on stands 1.1 m over the roof, or a curb's 0.3.
        const off = upright ? Math.min(Math.abs(thin - 1.1), Math.abs(thin - 0.3)) : Math.abs(thin - T_EXT);
        expect(off, `building ${r.index}`).toBeLessThan(0.01);
        rimmed.add(r.index);
      }
    }
    const flat = data.records.filter((r) => { const b = planLot(lots[r.index]).building; return b && !isPitched(b); });
    expect(flat.length).toBeGreaterThan(30);
    expect(flat.filter((r) => !rimmed.has(r.index)).map((r) => r.index)).toEqual([]);
  });

  it('has closed, outward-facing colliders: rays from outside meet front faces first', () => {
    const g = colliderGeometry(data);
    const bvh = new MeshBVH(g);
    const ray = new THREE.Ray();
    const rnd = mulberry(7);
    let rays = 0;
    let back = 0;
    const bad: string[] = [];
    for (const r of data.records) {
      const M = new THREE.Matrix4().fromArray(r.matrix);
      const b = r.bounds;
      const c = new THREE.Vector3((b.x0 + b.x1) / 2, (Math.max(0, b.y0) + b.y1) / 2, (b.z0 + b.z1) / 2);
      const rad = Math.hypot(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0) / 2 + 4;
      for (let k = 0; k < 120; k++) {
        // An eye above the ground round the building, looking at a point inside its box.
        const a = rnd() * Math.PI * 2;
        const e = 0.05 + rnd() * 1.3;
        const eye = new THREE.Vector3(c.x + Math.cos(a) * Math.cos(e) * rad, Math.max(1.5, c.y + Math.sin(e) * rad), c.z + Math.sin(a) * Math.cos(e) * rad);
        const t = new THREE.Vector3(b.x0 + rnd() * (b.x1 - b.x0), 0.5 + rnd() * (b.y1 - 0.5), b.z0 + rnd() * (b.z1 - b.z0));
        eye.applyMatrix4(M);
        t.applyMatrix4(M);
        // Lots stand a few metres apart: an eye inside a neighbour would see its walls from within.
        if (insideAny(data, eye)) continue;
        ray.origin.copy(eye);
        ray.direction.subVectors(t, eye).normalize();
        const hit = bvh.raycastFirst(ray, THREE.DoubleSide);
        if (!hit || !hit.face) continue;
        // The city ground is a solid sphere (StaticWorldQuery hits it analytically): nothing beyond it counts.
        const g0 = ray.intersectSphere(new THREE.Sphere(new THREE.Vector3(), GROUND_RADIUS), new THREE.Vector3());
        if (g0 && g0.distanceTo(ray.origin) < hit.distance) continue;
        rays++;
        const n = new THREE.Vector3();
        new THREE.Triangle(
          new THREE.Vector3().fromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute, hit.face.a),
          new THREE.Vector3().fromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute, hit.face.b),
          new THREE.Vector3().fromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute, hit.face.c),
        ).getNormal(n);
        const dot = n.dot(ray.direction);
        // A back face first means a hole: allow only grazing slivers.
        if (dot > 0.1 && !within(bvh, eye)) {
          back++;
          const id = data.colliders.objectId[hit.face.a];
          const local = hit.point.clone().applyMatrix4(new THREE.Matrix4().fromArray(data.records[id].matrix).invert());
          const ln = n.clone().transformDirection(new THREE.Matrix4().fromArray(data.records[id].matrix).invert());
          if (bad.length < 8)
            bad.push(`aiming at ${r.index}, hit ${id} (${lots[id].district}${lots[id].landmark ? ' ' + lots[id].landmark : ''}) at local ${local.toArray().map((v) => v.toFixed(2))} n ${ln.toArray().map((v) => v.toFixed(2))}`);
        }
      }
    }
    expect(rays).toBeGreaterThan(data.records.length * 60);
    expect(back, `${back} of ${rays} rays met a back face first:\n${bad.join('\n')}`).toBe(0);
  }, 30_000);

  it('answers the static world query: roofs from above, walls from the street, each with its building', () => {
    const q = new StaticWorldQuery({ colliders: [colliderGeometry(data)], anchors: [], ground: sphereGround(GROUND_RADIUS), groundSphereRadius: GROUND_RADIUS });
    const hit = newRayHit();
    let roofs = 0;
    for (const r of data.records) {
      if (r.landmark === 'crane') continue;
      const M = new THREE.Matrix4().fromArray(r.matrix);
      const b = r.bounds;
      // Straight down onto a point of the top storey's outline (not a U's courtyard), from above everything.
      const plan = planLot(lots[r.index]).building!;
      const fp = fpAt(plan, plan.floors.length);
      // Just inside the middle of edge 0 (the street front, part of every footprint shape).
      const p0 = fp[0], p1 = fp[1];
      const L = Math.hypot(p1.x - p0.x, p1.z - p0.z);
      const sg = area2(fp) > 0 ? 1 : -1;
      const inner = { x: (p0.x + p1.x) / 2 - (sg * (p1.z - p0.z) / L) * 1.5, z: (p0.z + p1.z) / 2 + (sg * (p1.x - p0.x) / L) * 1.5 };
      const top = new THREE.Vector3(inner.x, b.y1 + 30, inner.z).applyMatrix4(M);
      const down = new THREE.Vector3().setFromMatrixColumn(M, 1).negate();
      expect(q.raycast(top, down, 400, hit), `building ${r.index}`).toBe(true);
      expect(hit.objectId).toBe(r.index);
      if (hit.surface === 'roof') roofs++;
      // Horizontally at the first storey from the street side (edge 0 faces it), toward the middle.
      const mid = new THREE.Vector3((b.x0 + b.x1) / 2, 2.5, (b.z0 + b.z1) / 2).applyMatrix4(M);
      const out = new THREE.Vector3(0, 0, -1).applyMatrix3(new THREE.Matrix3().setFromMatrix4(M));
      const eye = mid.clone().addScaledVector(out, 80);
      const dir = mid.clone().sub(eye).normalize();
      if (q.raycast(eye, dir, 200, hit) && hit.objectId === r.index) expect(hit.surface).toBe('wall');
    }
    expect(roofs).toBeGreaterThan(data.records.length * 0.8);
  });

  it('puts anchor features on the buildings: roof corners on every building, on the collider surface', () => {
    const g = colliderGeometry(data);
    const bvh = new MeshBVH(g);
    const target = { point: new THREE.Vector3(), distance: 0, faceIndex: 0 };
    const kinds = new Map<string, number>();
    for (const a of anchors) {
      kinds.set(a.kind, (kinds.get(a.kind) ?? 0) + 1);
      const p = new THREE.Vector3(...a.position);
      expect(p.length()).toBeGreaterThan(GROUND_RADIUS + 1);
      bvh.closestPointToPoint(p, target);
      expect(target.distance, `${a.kind} of building ${a.objectId}`).toBeLessThan(0.2);
      expect(Math.hypot(...a.normal)).toBeCloseTo(1, 3);
    }
    for (const r of data.records) {
      if (r.landmark === 'crane') continue;
      expect(anchors.some((a) => a.objectId === r.index && a.kind === 'roofCorner'), `building ${r.index}`).toBe(true);
    }
    expect(kinds.get('spire')).toBe(1);
    expect(kinds.get('crane')).toBeGreaterThanOrEqual(3);
    expect(kinds.get('ledge')).toBeGreaterThan(0);
  });

  it('keeps the massing small and every building in a cell', () => {
    for (const r of data.records) {
      expect(r.cell).toBeGreaterThanOrEqual(0);
      expect(data.cells[r.cell].members).toContain(r.index);
    }
    const storey = data.records.filter((r) => !r.landmark);
    const avg = storey.reduce((s, r) => s + r.tris, 0) / storey.length;
    expect(avg).toBeLessThan(200);
  });
});

describe('LOD', () => {
  it('hides what lies wholly behind the horizon', () => {
    const R = GROUND_RADIUS;
    const eye = chartToLocal(0, 2, 0, { x: 0, y: 0, z: 0 });
    const at = (x: number, h: number) => chartToLocal(x, h, 0, { x: 0, y: 0, z: 0 });
    const hidden = (x: number, h: number, r: number) => {
      const c = at(x, h);
      return hiddenByHorizon(eye.x, eye.y, eye.z, c.x, c.y, c.z, r, R);
    };
    expect(hidden(30, 10, 10)).toBe(false); // across the street
    expect(hidden(Math.PI * R, 10, 30)).toBe(true); // the far side of the planet
    expect(hidden(400, 10, 12)).toBe(true); // a low block well past the 53 m horizon
    expect(hidden(400, 90, 95)).toBe(false); // a tower whose top shows over it
  });

  it('draws the cells the camera sees, and a cell’s dressing only close by', () => {
    const lots = layout.lots.filter((l) => l.district === 'oldtown' && Math.abs(l.outline[0][0] + 200) < 120);
    const city = generateCityBuildingsSync({ lots });
    const near = new THREE.Mesh(new THREE.SphereGeometry(5));
    near.position.set(...city.records[0].sphere.slice(0, 3) as [number, number, number]);
    near.geometry.computeBoundingSphere();
    city.group.add(near);
    city.lod.addNear(near);
    const camera = new THREE.PerspectiveCamera(60, 844 / 390, 0.5, 5000);
    const r0 = city.records[0];
    const M = new THREE.Matrix4().fromArray(r0.matrix);
    camera.up.setFromMatrixColumn(M, 1);
    camera.position.set((r0.bounds.x0 + r0.bounds.x1) / 2, 2, r0.bounds.z0 - 12).applyMatrix4(M);
    camera.lookAt(new THREE.Vector3((r0.bounds.x0 + r0.bounds.x1) / 2, 10, (r0.bounds.z0 + r0.bounds.z1) / 2).applyMatrix4(M));
    city.lod.update(camera);
    expect(city.cells[r0.cell].visible).toBe(true);
    expect(near.visible).toBe(true);
    // From two kilometres up everything is in view and the dressing is not worth a draw.
    camera.position.addScaledVector(new THREE.Vector3().setFromMatrixColumn(M, 1), 2000);
    camera.lookAt(...(r0.sphere.slice(0, 3) as [number, number, number]));
    city.lod.update(camera);
    expect(city.lod.stats.cellsDrawn).toBe(city.cells.length);
    expect(near.visible).toBe(false);
    // Looking away, nothing is drawn.
    camera.lookAt(camera.position.clone().multiplyScalar(2));
    city.lod.update(camera);
    expect(city.lod.stats.cellsDrawn).toBe(0);
    city.dispose();
  });
});

describe('facade looks', () => {
  it('gives every parameter row a wall it is made of, and packs colours exactly', () => {
    const { data } = buildCityData({ lots: layout.lots.slice(0, 80) });
    const seen = new Set<number>();
    for (let slot = data.slotBase; slot < data.slotEnd; slot++) {
      const row = data.params.subarray(slot * 32, slot * 32 + 32);
      expect(row[24]).toBeLessThan(WALLS.length);
      seen.add(row[24]);
      expect(Number.isInteger(row[25])).toBe(true);
      expect(row[28]).toBeGreaterThanOrEqual(0);
      expect(row[30]).toBeLessThan(ROOFINGS.length);
    }
    expect(seen.size).toBeGreaterThanOrEqual(5);
    const f = new Float32Array([packHex('#fffffe')]);
    expect(f[0]).toBe(0xfffffe);
  });

  it('names a district by its colours: no wall is the hero’s orange-yellow, and no two districts share a palette', () => {
    const walls = new Map<string, Set<string>>();
    for (const [d, presets] of Object.entries(DISTRICT_PALETTES)) {
      const set = new Set<string>();
      for (const p of Object.values(presets)) for (const hex of p!.wall) {
        set.add(hex);
        const c = new THREE.Color(hex);
        const hsl = c.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
        const heroHue = hsl.h > 28 / 360 && hsl.h < 50 / 360 && hsl.s > 0.8 && hsl.l < 0.7;
        expect(heroHue, `${d} ${hex}`).toBe(false);
      }
      walls.set(d, set);
    }
    const all = [...walls.entries()];
    for (const [a, A] of all) for (const [b, B] of all) if (a < b) expect([...A].filter((x) => B.has(x)).length).toBeLessThan(2);
  });
});

function colliderGeometry(data: CityData): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(data.colliders.position.slice(), 3));
  g.setAttribute('objectId', new THREE.BufferAttribute(data.colliders.objectId.slice(), 1));
  g.setAttribute('surface', new THREE.BufferAttribute(data.colliders.surface.slice(), 1));
  g.setIndex(new THREE.BufferAttribute(data.colliders.index.slice(), 1));
  return g;
}

/**
 * Whether a point is inside something solid (a tank on a neighbour's roof, say): the ways out of it are back faces.
 * All but one or two of them, as one solid may stand on another; through a hole one sees a single one.
 */
function within(bvh: MeshBVH, p: THREE.Vector3): boolean {
  const ray = new THREE.Ray();
  let out = 0;
  for (const d of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
    ray.set(p, new THREE.Vector3(...d));
    const hit = bvh.raycastFirst(ray, THREE.DoubleSide);
    if (hit?.face && hit.face.normal.dot(ray.direction) > 0) out++;
  }
  return out >= 4;
}

/** Whether a planet-local point lies inside any building's box (above its ground floor). */
function insideAny(data: CityData, p: THREE.Vector3): boolean {
  const m = new THREE.Matrix4();
  const q = new THREE.Vector3();
  for (const r of data.records) {
    q.copy(p).applyMatrix4(m.fromArray(r.matrix).invert());
    const b = r.bounds;
    if (q.x > b.x0 - 0.5 && q.x < b.x1 + 0.5 && q.y > -1 && q.y < b.y1 + 0.5 && q.z > b.z0 - 0.5 && q.z < b.z1 + 0.5) return true;
  }
  return false;
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}


describe('several workers', () => {
  it('builds the same city in shares as whole', async () => {
    const { shares, mergeCityData } = await import('../../src/world/buildings/city');
    const lots = layout.lots.filter((_, i) => i % 3 === 0);
    const { data: whole, plans, roofs } = buildCityData({ lots });
    const groups = shares(lots, 3);
    expect(groups.flat().sort((a, b) => a - b)).toEqual(lots.map((_, i) => i));
    const limit = Math.floor(16384 / groups.length);
    // What goes on whose roof is decided for the whole city; the shares only build it.
    const share = <T>(all: readonly T[], g: readonly number[]) => g.map((i) => all[i]);
    const parts = groups.map((g, w) => buildCityData({ lots: share(lots, g) }, { plans: share(plans, g), roofs: share(roofs, g), indices: g, slotBase: w * limit, slotLimit: limit }).data);
    const merged = mergeCityData(parts, lots.length);
    expect(merged.records.length).toBe(whole.records.length);
    // Per building: the same massing vertices, each drawing from a parameter row with the same contents.
    const perBuilding = (d: CityData) => {
      const m = new Map<number, string[]>();
      for (const c of d.cells) {
        for (let v = 0; v < c.tag.length; v++) {
          const b = c.tag[v];
          const p = [0, 1, 2].map((k) => (c.pos[v * 3 + k] + c.origin[k]).toFixed(2)).join(',');
          const row = Array.from(d.params.subarray(c.slot[v] * 32, c.slot[v] * 32 + 32), (x) => x.toFixed(4)).join(',');
          (m.get(b) ?? m.set(b, []).get(b)!).push(`${p}|${row}`);
        }
      }
      for (const l of m.values()) l.sort();
      return m;
    };
    const A = perBuilding(whole);
    const B = perBuilding(merged);
    expect(B.size).toBe(A.size);
    for (const [b, list] of A) expect(B.get(b), `building ${b}`).toEqual(list);
    for (const r of whole.records) {
      const q = merged.records[r.index];
      expect(q.matrix).toEqual(r.matrix);
      expect(q.bounds).toEqual(r.bounds);
      expect(merged.cells[q.cell].members).toContain(r.index);
    }
    expect(merged.colliders.index.length).toBe(whole.colliders.index.length);
    expect(merged.anchors.length).toBe(whole.anchors.length);
    const key = (a: Float32Array) => {
      const out: string[] = [];
      for (let i = 0; i < a.length; i += 8) out.push(Array.from(a.subarray(i, i + 8), (x) => x.toFixed(3)).join(','));
      return out.sort();
    };
    expect(key(merged.anchors)).toEqual(key(whole.anchors));
  }, 60_000);
});
