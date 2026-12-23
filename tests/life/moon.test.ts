/** The Moon's ground: made to be driven on, and drawn where the wheels find it. */
import type { BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { CRATERS, NOSE_TIP, moonHeight, relief, reliefSeen } from '../../src/life/cast/moonShape';
import { moonDust, moonGround } from '../../src/life/cast/parts/moon/ground';
import { RoundWorld } from '../../src/world/roundWorld';

/** Metres in a radius of the Moon the story drives on. */
const R = 60;

/** Work something off, and how long each of its steps took (ms). */
function finish<T>(g: Generator<void, T>): { value: T; times: number[] } {
  const times: number[] = [];
  for (;;) {
    const t = performance.now();
    const r = g.next();
    times.push(performance.now() - t);
    if (r.done) return { value: r.value, times };
  }
}

/** Evenly spread directions. */
function* directions(n: number): Generator<[number, number, number]> {
  for (let i = 0; i < n; i++) {
    const z = 1 - (2 * (i + 0.5)) / n, a = i * 2.399963, s = Math.sqrt(1 - z * z);
    yield [s * Math.cos(a), s * Math.sin(a), z];
  }
}

/** Its outline from a point (degrees to the side and up, radii away): how far from the middle of the picture at each angle of that. */
function outline(yaw: number, pitch: number, far: number, n: number): [number, number][] {
  const a = (yaw * Math.PI) / 180, b = (pitch * Math.PI) / 180;
  const f = [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)];
  const r = [Math.cos(a), 0, -Math.sin(a)];
  const u = [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
  const mid = Math.acos(1 / far);
  return Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
    let best = 0;
    for (let q = mid - 0.4; q < mid + 0.45; q += 0.004) {
      const d = [0, 1, 2].map((k) => f[k] * Math.cos(q) + (r[k] * c + u[k] * s) * Math.sin(q));
      const h = relief(d[0], d[1], d[2]);
      best = Math.max(best, (h * Math.sin(q)) / (far - h * Math.cos(q)));
    }
    return [best * c, best * s];
  });
}

describe('the relief', () => {
  it('has a round outline from wherever the story looks at it', () => {
    // (To the side, up, how far away in radii: shots of mission nine in which no cheek sticks out.)
    for (const [yaw, pitch, far] of [[-6, 1, 2.6], [8, 1, 2.6], [10, -4, 3.3], [14, 0, 2.9]]) {
      const n = 360, w = 4;
      const p = outline(yaw, pitch, far, n);
      const way = (i: number, j: number) => Math.atan2(p[(j + n) % n][1] - p[(i + n) % n][1], p[(j + n) % n][0] - p[(i + n) % n][0]);
      // How much it turns within twelve degrees: twelve, for a circle.
      const turns = p.map((_, i) => (((way(i + w, i + 2 * w) - way(i - 2 * w, i - w) + 9.42478) % 6.283185) - 3.14159) * 57.3);
      expect(Math.min(...turns)).toBeGreaterThan(2);
      expect(Math.max(...turns)).toBeLessThan(19);
    }
  });

  it('is nowhere too steep for a car, and never far from round', () => {
    let worst = 0;
    const e = 1e-4;
    for (const [x, y, z] of directions(60_000)) {
      const h = relief(x, y, z);
      expect(Math.abs(h - 1)).toBeLessThan(0.05);
      const side = Math.abs(y) < 0.9;
      const u = side ? [z, 0, -x] : [0, -z, y];
      const l = Math.hypot(...u);
      const a = u.map((v) => v / l);
      const b = [y * a[2] - z * a[1], z * a[0] - x * a[2], x * a[1] - y * a[0]];
      const at = (d: number[], k: number) => {
        const p = [x + d[0] * k, y + d[1] * k, z + d[2] * k];
        const m = Math.hypot(...p);
        return relief(p[0] / m, p[1] / m, p[2] / m);
      };
      worst = Math.max(worst, Math.hypot(at(a, e) - at(a, -e), at(b, e) - at(b, -e)) / (2 * e * h));
    }
    expect((Math.atan(worst) * 180) / Math.PI).toBeLessThan(25);
  });

  it('has a nose to park on: straight ahead, flat enough, with room for a car', () => {
    const tip = moonHeight(NOSE_TIP.x, NOSE_TIP.y, NOSE_TIP.z);
    expect((tip - 1) * R).toBeGreaterThan(1.2);
    for (let a = 0; a < 6.28; a += 0.3) {
      const b = 5 / R;
      expect(Math.abs(moonHeight(Math.sin(b) * Math.cos(a), Math.sin(b) * Math.sin(a), Math.cos(b)) - tip) * R).toBeLessThan(0.05);
    }
  });

  it('has craters worth driving through', () => {
    expect(CRATERS.length).toBeGreaterThan(40);
    // On the far side, where the mission sets the car down: deep enough to come out of with a hop.
    expect(CRATERS.filter((c) => c.z < -0.35 && c.deep * R > 0.6).length).toBeGreaterThan(8);
    for (const c of CRATERS) {
      expect(c.deep * R).toBeLessThanOrEqual(1.5);
      expect(c.seen).toBeGreaterThanOrEqual(c.deep);
    }
  });
});

describe('the mesh', () => {
  const { value: g, times } = finish(moonGround());
  const p = g.getAttribute('position').array;
  const tone = g.getAttribute('aTone').array;
  const index = g.getIndex()!.array;

  /** Without the stones. */
  const ground: number[] = [];
  for (let i = 0; i < index.length; i += 3) if (tone[index[i] * 2 + 1] === 0) ground.push(index[i], index[i + 1], index[i + 2]);

  it('is where the wheels are', () => {
    const off: number[] = [];
    for (let i = 0; i < ground.length; i += 3) {
      for (const [a, b] of [[1 / 3, 1 / 3], [0.5, 0.5], [0.5, 0], [0, 0.5], [0.2, 0.2], [0.6, 0.2], [0.2, 0.6]]) {
        const c = 1 - a - b;
        const q = [0, 1, 2].map((k) => p[ground[i] * 3 + k] * a + p[ground[i + 1] * 3 + k] * b + p[ground[i + 2] * 3 + k] * c);
        const r = Math.hypot(...q);
        off.push(Math.abs(r - relief(q[0] / r, q[1] / r, q[2] / r)) * R);
      }
    }
    off.sort((a, b) => a - b);
    expect(off[Math.floor(off.length * 0.95)]).toBeLessThan(0.05);
    expect(off[off.length - 1]).toBeLessThan(0.1);
  });

  it('is lit as deep as it looks', () => {
    // On the rim of a crater that is hardly one to the wheels, the ground leans as the one that is seen does.
    const n = g.getAttribute('normal').array;
    const c = CRATERS.find((o) => o.seen > 2.5 * o.deep && o.z > 0)!;
    let lean = 0, by = 0, under = 0;
    for (let i = 0; i < p.length; i += 3) {
      const l = Math.hypot(p[i], p[i + 1], p[i + 2]);
      const [x, y, z] = [p[i] / l, p[i + 1] / l, p[i + 2] / l];
      const t = Math.hypot(x - c.x, y - c.y, z - c.z) / c.r;
      if (t < 0.7 || t > 0.9 || tone[(i / 3) * 2 + 1]) continue;
      lean += 1 - (n[i] * x + n[i + 1] * y + n[i + 2] * z);
      by++;
      under += relief(x, y, z) - reliefSeen(x, y, z);
    }
    expect(by).toBeGreaterThan(8);
    expect(under).toBeGreaterThan(0);
    // (1 − cos 3°)
    expect(lean / by).toBeGreaterThan(0.0014);
  });

  it('is closed, and looks outwards', () => {
    const edges = new Map<string, number>();
    for (let i = 0; i < ground.length; i += 3) {
      const t = [ground[i], ground[i + 1], ground[i + 2]];
      for (let k = 0; k < 3; k++) {
        const key = `${t[k]}>${t[(k + 1) % 3]}`;
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
      const [a, b, c] = t.map((v) => [p[v * 3], p[v * 3 + 1], p[v * 3 + 2]]);
      const u = b.map((v, k) => v - a[k]), w = c.map((v, k) => v - a[k]);
      const out = (u[1] * w[2] - u[2] * w[1]) * a[0] + (u[2] * w[0] - u[0] * w[2]) * a[1] + (u[0] * w[1] - u[1] * w[0]) * a[2];
      expect(out).toBeGreaterThan(0);
    }
    for (const [key, n] of edges) {
      expect(n).toBe(1);
      expect(edges.get(key.split('>').reverse().join('>'))).toBe(1);
    }
  });

  it('is within its budget, and made in small steps', () => {
    // (While it is there, nothing of the city is drawn: that has 250 000.)
    expect(index.length / 3).toBeLessThan(45_000);
    // Made three times over, and each step at its best: what it costs, and not what else the machine was doing.
    const best = times.slice();
    for (let k = 0; k < 2; k++) finish(moonGround()).times.forEach((t, i) => (best[i] = Math.min(best[i], t)));
    const longest = Math.max(...best);
    expect(longest).toBeLessThan(20);
    process.stdout.write(`moon: ${ground.length / 3} triangles of ground, ${(index.length - ground.length) / 3} of stones, ${p.length / 3} corners, ${best.length} steps, the longest ${longest.toFixed(1)} ms\n`);
  });

  it('is the same every time', () => {
    const again = finish(moonGround()).value as BufferGeometry;
    expect(again.getAttribute('position').array).toEqual(p);
  });
});

describe('the dust', () => {
  it('repeats without a seam', () => {
    const { value: t } = finish(moonDust());
    const n = t.image.width, d = t.image.data as Uint8Array;
    // Neighbours across the seam differ no more than neighbours anywhere.
    const jump = (i: number, j: number) => Math.abs(d[i * 4] - d[j * 4]) + Math.abs(d[i * 4 + 2] - d[j * 4 + 2]);
    let seam = 0, inside = 0;
    for (let y = 0; y < n; y++) {
      seam += jump(y * n, y * n + n - 1);
      inside += jump(y * n + 100, y * n + 101);
    }
    expect(seam).toBeLessThan(inside * 1.6);
  });
});

describe('as a world', () => {
  it('holds a car up where the mesh is', () => {
    const world = new RoundWorld(R, moonHeight, { right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, ahead: { x: 0, y: 0, z: 1 } });
    const hit = { distance: 0, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, surface: 'terrain' as const, objectId: 0 };
    for (const [x, y, z] of directions(300)) {
      expect(world.raycast({ x: x * 66, y: y * 66, z: z * 66 }, { x: -x, y: -y, z: -z }, 20, hit as never)).toBe(true);
      expect(66 - hit.distance).toBeCloseTo(moonHeight(x, y, z) * R, 1);
    }
  });
});
