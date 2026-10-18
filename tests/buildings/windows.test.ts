/**
 * Lit windows (src/world/buildings/windows.ts): the hash is pinned, and every window of a shell carries the
 * light the massing's facade shader computes for the same spot, so the LOD switch never relights a window.
 */
import { describe, expect, it } from 'vitest';
import { ParamTable, buildLOD2, host, lod0Steps, lod1Steps, runJob, type GB, type StoreyBuilding } from '../../src/vendor/storey/storey.js';
import { planLot } from '../../src/world/buildings/lot';
import { standInWithLandmarks } from '../../src/world/buildings/sandbox';
import { hash32, installWindowHooks, runBase, windowHash, windowOccupancy, windowSeed, windowTag, windowValue } from '../../src/world/buildings/windows';

const layout = standInWithLandmarks(1);

describe('window hash', () => {
  it('is lowbias32, pinned: the GLSL copy in WINDOW_GLSL must give these too', () => {
    // An independent 64-bit reference of the same hash.
    const ref = (x: number) => {
      let v = BigInt(x) & 0xffffffffn;
      v ^= v >> 16n;
      v = (v * 0x7feb352dn) & 0xffffffffn;
      v ^= v >> 15n;
      v = (v * 0x846ca68bn) & 0xffffffffn;
      v ^= v >> 16n;
      return Number(v);
    };
    for (const x of [0, 1, 0xdeadbeef, 123456789, 0xffffffff, 0x80000000]) expect(hash32(x)).toBe(ref(x));
    expect([hash32(1), hash32(0xdeadbeef), hash32(123456789)]).toEqual([1753845952, 3861431939, 2834422664]);
    // If these change, every window relights: the shader's copy must change with them.
    expect([windowSeed(12, 3, 1), windowSeed(1234, 0, 0)]).toEqual([33095, 59723]);
    expect([Math.round(windowHash(4321, 2, 7) * 16777216), Math.round(windowHash(65535, 255, 255) * 16777216)]).toEqual([5611350, 6776962]);
  });

  it('spreads windows evenly over [0, 1)', () => {
    const bins = new Array(10).fill(0);
    for (let s = 0; s < 40; s++) for (let k = 0; k < 20; k++) for (let j = 0; j < 12; j++) bins[Math.floor(windowHash(windowSeed(s, k % 4, k), k, j) * 10)]++;
    const n = 40 * 20 * 12;
    for (const b of bins) expect(Math.abs(b / n - 0.1)).toBeLessThan(0.015);
  });

  it('finds the facade run the massing splits a tier into', () => {
    const b = planLot(layout.lots.find((l) => l.district === 'downtown')!).building!;
    expect(runBase(b, 0)).toBe(0);
    for (let k = 1; k < b.floors.length; k++) {
      const r = runBase(b, k);
      expect(r).toBeGreaterThanOrEqual(1);
      expect(r).toBeLessThanOrEqual(k);
    }
  });
});

/** Window panes of a shell: runs of four vertices carrying the same non-zero tag. */
function panes(op: GB): { centre: number[]; tag: number }[] {
  const out = [];
  for (let v = 0; v + 3 < op.wl.length; ) {
    const t = op.wl[v];
    if (t > 0 && op.wl[v + 1] === t && op.wl[v + 2] === t && op.wl[v + 3] === t) {
      const c = [0, 0, 0];
      for (let q = 0; q < 4; q++) for (let a = 0; a < 3; a++) c[a] += op.p[(v + q) * 3 + a] / 4;
      out.push({ centre: c, tag: t });
      v += 4;
    } else v++;
  }
  return out;
}

/**
 * What the massing's facade shader (vendor/storey/shader.js plus material.ts) computes at a point on a facade:
 * the window's light tag (1 + its hash), or null when no facade quad holds the point.
 */
function massingTag(L: ReturnType<typeof buildLOD2>, params: ParamTable, p: number[]): number | null {
  const pos = L.posD;
  const f = L.fac;
  for (let v = 0; v + 3 < L.count; v++) {
    // A facade quad: four facade vertices, (s, 0), (e, 0), (e, H), (s, H) in (u, height above the run).
    if (L.fac2[v * 2 + 1] !== 1 || L.fac2[(v + 3) * 2 + 1] !== 1) continue;
    if (f[v * 4 + 1] !== 0 || f[(v + 1) * 4 + 1] !== 0 || f[v * 4] !== f[(v + 3) * 4] || f[(v + 1) * 4] !== f[(v + 2) * 4]) continue;
    const p0 = [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];
    const p1 = [pos[(v + 1) * 3], pos[(v + 1) * 3 + 1], pos[(v + 1) * 3 + 2]];
    const len = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
    if (len < 1e-6) continue;
    const d = [(p1[0] - p0[0]) / len, (p1[2] - p0[2]) / len];
    const off = (p[0] - p0[0]) * -d[1] + (p[2] - p0[2]) * d[0];
    if (Math.abs(off) > 0.2) continue; // a flat pane stands 3 cm proud of the wall the quad draws, a full-detail one 16 cm in
    const u = L.fac[v * 4] + (p[0] - p0[0]) * d[0] + (p[2] - p0[2]) * d[1];
    const height = p[1] - p0[1];
    const H = L.fac[(v + 3) * 4 + 1];
    if (u < L.fac[v * 4] || u > L.fac[(v + 1) * 4] || height < 0 || height > H) continue;
    const uS = L.fac[v * 4 + 2];
    const bay = L.fac2[v * 2];
    const h = params.row(L.slot[v])[20];
    const fl = Math.floor(height / h);
    const j = Math.max(Math.floor((u - uS) / bay), 0);
    const occ = Math.fround(0.55 + Math.fround(0.9 * windowHash(L.win[v], fl, 255)));
    return 1 + Math.fround(windowHash(L.win[v], fl, j) / occ);
  }
  return null;
}

function shellOf(b: StoreyBuilding, idx: number, lod: 0 | 1): GB {
  const was = host.flatShell;
  host.flatShell = true;
  try {
    return lod === 1 ? runJob(lod1Steps(b, idx)).op : runJob(lod0Steps(b, idx)).op;
  } finally {
    host.flatShell = was;
  }
}

describe('windows across LODs', () => {
  it('lights every shell and full-detail window as the massing lights the same spot', () => {
    installWindowHooks();
    const params = new ParamTable(256);
    host.params = params;
    const lots = layout.lots.filter((l, i) => i % 9 === 0 && l.landmark !== 'crane').slice(0, 48);
    let checked = 0;
    let missed = 0;
    const districts = new Set<string>();
    for (const [n, lot] of lots.entries()) {
      const b = planLot(lot).building;
      if (!b) continue;
      const idx = 100 + n;
      const L = buildLOD2(b, idx, {});
      for (const lod of [1, 0] as const) {
        if (lod === 0 && n % 4 !== 0) continue; // full detail is slow: a few buildings are enough
        for (const pane of panes(shellOf(b, idx, lod))) {
          const t = massingTag(L, params, pane.centre);
          if (t === null) {
            missed++;
            continue;
          }
          // The shell's tag is a float32 copy of the same light value the shader works out in float32.
          expect(Math.abs(t - pane.tag), `lot ${lot.id} LOD${lod} at ${pane.centre.map((x) => x.toFixed(2))}`).toBeLessThan(1e-6);
          checked++;
          districts.add(lot.district);
        }
      }
    }
    expect(checked).toBeGreaterThan(2000);
    expect(districts.size).toBeGreaterThanOrEqual(4);
    // Every pane stands on a facade quad of the massing (none on a cap, a roof or nowhere).
    expect({ checked, missed }).toEqual({ checked, missed: 0 });
  });

  it('gives storeys an occupancy round 1, and windows a light value that is their hash over it', () => {
    let sum = 0;
    for (let s = 0; s < 200; s++) for (let k = 0; k < 10; k++) {
      const o = windowOccupancy(s, k);
      expect(o).toBeGreaterThanOrEqual(0.55);
      expect(o).toBeLessThan(1.45);
      sum += o;
      expect(windowValue(s, k, 3)).toBeCloseTo(windowHash(s, k, 3) / o, 12);
    }
    expect(Math.abs(sum / 2000 - 1)).toBeLessThan(0.03);
  });

  it('tags a window the same whichever way it is asked for', () => {
    const b = planLot(layout.lots[5]).building!;
    expect(windowTag(b, 7, 3, 1, 2)).toBe(windowTag(b, 7, 3, 1, 2));
    expect(windowTag(b, 7, 3, 1, 2)).not.toBe(windowTag(b, 8, 3, 1, 2));
    expect(windowTag(b, 7, 3, 1, 2)).toBeGreaterThanOrEqual(1);
    expect(windowTag(b, 7, 3, 1, 2)).toBeLessThan(2);
  });
});
