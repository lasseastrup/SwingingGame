/**
 * What is standing around on the set of a car commercial: lamps, a boom, a wind machine, a hill made
 * of canvas and pines made of cardboard, a sandwich table, and a chair for somebody who is at lunch.
 * Each builder adds its prop to a `Kit`, standing on the floor where the kit's `at` says.
 */
import * as THREE from 'three';
import { KIND, type Look } from '../character/hero/mesh';
import { type Kit, STUFF, glow, glowOf } from './kit';

const { steel, black, matt, rubber, timber, ply, white } = STUFF;
const cloth = (color: number, weave = 0): Look => ({ kind: KIND.cloth, color, param: weave });
const paint = (color: number, gloss = 0.25): Look => ({ color, gloss });

/** A stand on three legs, `h` high, a knob where its two tubes meet. */
export function stand(k: Kit, h: number, spread = 0.62): void {
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    k.rod([Math.sin(a) * spread, 0.03, Math.cos(a) * spread], [0, 0.52, 0], 0.014, steel, 6);
    k.rod([Math.sin(a) * spread * 0.5, 0.275, Math.cos(a) * spread * 0.5], [0, 0.2, 0], 0.009, steel, 5);
  }
  k.rod([0, 0.18, 0], [0, h * 0.62, 0], 0.022, steel, 8);
  k.rod([0, h * 0.6, 0], [0, h, 0], 0.014, steel, 8);
  k.box(0.07, 0.05, 0.05, 0.02, h * 0.62, 0, black);
  // A sandbag over one leg, as the insurance asks.
  k.turned([[0, 0], [0.13, 0.02], [0.17, 0.07], [0.12, 0.13], [0, 0.15]], Math.sin(0.4) * spread * 0.66, 0.12, Math.cos(0.4) * spread * 0.66, cloth(0xd9622b), 12);
}

/** A spotlight with a lens and barn doors, its middle at the origin of `m`, shining along +z; `lamp` lights it. */
export function spot(k: Kit, lamp: number, x: number, y: number, z: number, rx: number, ry: number, s = 1): void {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, 0, 'YXZ')), new THREE.Vector3(s, s, s));
  const put = (f: THREE.Matrix4) => m.clone().multiply(f);
  const at = (px: number, py: number, pz: number, ex = 0, ey = 0, ez = 0) => put(new THREE.Matrix4().compose(new THREE.Vector3(px, py, pz), new THREE.Quaternion().setFromEuler(new THREE.Euler(ex, ey, ez)), new THREE.Vector3(1, 1, 1)));
  const b = k.bone;
  const own = (matrix: THREE.Matrix4) => k.placedAt(matrix);
  k.m.lathe([[0, -0.3], [0.1, -0.3], [0.13, -0.27], [0.15, -0.12], [0.19, -0.1], [0.2, 0.2], [0.215, 0.2], [0.215, 0.24], [0.18, 0.24]], 18, b, black, own(at(0, 0, 0, Math.PI / 2)));
  for (let i = 0; i < 4; i++) k.m.lathe([[0.15, 0], [0.205, 0.004], [0.205, 0.012], [0.15, 0.016]], 16, b, steel, own(at(0, 0, -0.26 + i * 0.045, Math.PI / 2)));
  k.m.lathe([[0.18, 0], [0.14, 0.035], [0.07, 0.055], [0, 0.06]], 18, b, glowOf(lamp), own(at(0, 0, 0.225, Math.PI / 2)));
  for (let i = 0; i < 4; i++) {
    const wide = i % 2 ? 0.26 : 0.36;
    const door = at(0, 0, 0.24).multiply(new THREE.Matrix4().makeRotationZ((i * Math.PI) / 2)).multiply(new THREE.Matrix4().makeTranslation(0, 0.2, 0)).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2 - 0.5 - 0.12 * i));
    k.m.sheet((u, v, o) => o.set((u - 0.5) * (wide + v * 0.12), v * 0.24, 0), 1, 1, b, matt, { both: true, matrix: own(door.multiply(new THREE.Matrix4())) });
  }
  // The yoke it hangs in.
  const yoke: THREE.Vector3[] = [];
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * Math.PI;
    yoke.push(new THREE.Vector3(Math.cos(a) * 0.24, -Math.sin(a) * 0.3, 0));
  }
  k.m.tube(yoke, 0.014, 6, b, steel, { matrix: own(m) });
}

/** A softbox: a pyramid of black cloth with a glowing face, shining along +z from the origin of `m`. */
export function softbox(k: Kit, lamp: number, w: number, h: number, m: THREE.Matrix4, deep = 0.42): void {
  const own = k.placedAt(m);
  const b = k.bone;
  const x = w / 2;
  const y = h / 2;
  const s = 0.16;
  // Face, rim, and four sloping sides to where the lamp is.
  k.m.sheet((u, v, o) => o.set((u - 0.5) * w * 0.985, (v - 0.5) * h * 0.985, -0.012 - 0.03 * (1 - (2 * u - 1) ** 2) * (1 - (2 * v - 1) ** 2)), 6, 6, b, glowOf(lamp), { matrix: own });
  const ring = [[-x, -y], [x, -y], [x, y], [-x, y]].map(([px, py]) => new THREE.Vector3(px, py, 0));
  k.m.tube([ring[0], ring[1], ring[2], ring[3], ring[0]], 0.022, 5, b, matt, { matrix: own, caps: false });
  for (let i = 0; i < 4; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % 4];
    k.m.sheet((u, v, o) => {
      const c = 1 - v;
      o.set((p.x + (q.x - p.x) * u) * (s + (1 - s) * c), (p.y + (q.y - p.y) * u) * (s + (1 - s) * c), -deep * v + 0.05 * Math.sin(Math.PI * v) * Math.sin(Math.PI * u));
    }, 5, 4, b, cloth(0x121317), { flip: true, matrix: own });
    k.m.tube([p, new THREE.Vector3(p.x * s, p.y * s, -deep)], 0.008, 4, b, steel, { matrix: own, caps: false });
  }
  k.m.stock(new THREE.CylinderGeometry(0.11, 0.11, 0.24, 14).rotateX(Math.PI / 2), b, black, own.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0, -deep - 0.1)));
}

/** A pine for a mountain road: cardboard, painted on the side the camera sees. */
export function pine(k: Kit, h: number, tint: number): void {
  const w = h * 0.27;
  const right: [number, number][] = [[0.05, 0], [0.05, 0.16], [w / h * 1.02, 0.19], [w / h * 0.42, 0.42], [w / h * 0.8, 0.44], [w / h * 0.3, 0.66], [w / h * 0.56, 0.68], [0.0, 1.0]];
  const outline = [...right.map(([x, y]) => [x * h, y * h] as [number, number]), ...right.slice(0, -1).reverse().map(([x, y]) => [-x * h, y * h] as [number, number])];
  k.cut(outline, 0.03, 0, 0, 0, (x, y, _z, _nx, _ny, _nz, o) => {
    const t = y / h;
    o.kind = KIND.plain;
    o.gloss = 0.1;
    o.color = t < 0.165 ? 0x6b4527 : x > 0 ? tint : shade(tint, 0.74);
  }, ply);
  // Brush marks: a lighter fringe on each tier.
  for (const [y, half] of [[0.2, 0.86], [0.45, 0.66], [0.69, 0.44]] as const) {
    for (let i = -3; i <= 3; i++) {
      const x = (i / 3.4) * half * w;
      k.box(0.02 * h ** 0.5, 0.07 * h, 0.004, x, (y + 0.045 + 0.02 * Math.cos(i * 2.1)) * h, 0.0175, paint(shade(tint, 1.35)), 0, 0, -i * 0.12);
    }
  }
  // What holds it up, and what holds that down.
  k.rod([0, h * 0.52, -0.02], [0, 0.03, -0.42], 0.018, timber, 4);
  k.box(0.05, 0.03, 0.5, 0, 0.015, -0.2, timber);
  k.turned([[0, 0], [0.1, 0.01], [0.13, 0.05], [0.09, 0.1], [0, 0.11]], 0, 0.03, -0.36, cloth(0x8f8872), 10);
}

/** A flat: canvas on a timber frame, painted on one side only. `w` × `h`, standing at the origin, painted side to +z. */
export function flat(k: Kit, w: number, h: number, color: number, back: string): void {
  k.box(w, h, 0.02, 0, h / 2, 0.02, (_x, _y, _z, _nx, _ny, nz, o) => {
    o.kind = KIND.cloth;
    o.color = nz > 0.5 ? color : 0xb9a27c;
    o.param = 0;
  });
  for (const x of [-w / 2 + 0.04, 0, w / 2 - 0.04]) k.box(0.08, h, 0.05, x, h / 2, -0.02, timber);
  for (const y of [0.04, h * 0.36, h * 0.68, h - 0.04]) k.box(w, 0.08, 0.05, 0, y, -0.021, timber);
  k.rod([-w * 0.25, h * 0.68, -0.05], [-w * 0.25, 0.04, -1.3], 0.022, timber, 4);
  k.rod([w * 0.25, h * 0.68, -0.05], [w * 0.25, 0.04, -1.3], 0.022, timber, 4);
  k.box(w * 0.66, 0.05, 0.08, 0, 0.03, -1.3, timber);
  k.text(back, 0.2, 0.035, 0, h * 0.52, -0.012, paint(0x1c1a18), 0, Math.PI, 0);
}

/** The wind: a fan in a cage, on wheels. The head turns on `head`, the blades on `blades` about z at (0, 1.35). */
export function windMachine(k: Kit, base: number, head: number, blades: number, x: number, z: number, ry: number): void {
  const yellow = paint(0xf0b429, 0.5);
  k.at(base, x, 0, z, ry);
  k.box(0.95, 0.07, 0.7, 0, 0.2, 0, yellow);
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.turned([[0, -0.035], [0.085, -0.035], [0.1, -0.02], [0.1, 0.02], [0.085, 0.035], [0, 0.035]], sx * 0.42, 0.1, sz * 0.3, rubber, 14, 0, 0, Math.PI / 2);
  k.rod([-0.5, 0.2, 0], [-0.86, 1.35, 0], 0.03, yellow, 8);
  k.rod([0.5, 0.2, 0], [0.86, 1.35, 0], 0.03, yellow, 8);
  k.at(head, 0, 0, 0);
  const R = 0.8;
  for (const d of [-0.16, 0.16]) {
    const ring = Array.from({ length: 28 }, (_, i) => [Math.cos((i / 28) * 2 * Math.PI) * R, Math.sin((i / 28) * 2 * Math.PI) * R, d] as const);
    k.tube(ring, 0.02, yellow, 6, { closed: true });
    for (const r of [0.28, 0.54]) k.tube(Array.from({ length: 22 }, (_, i) => [Math.cos((i / 22) * 2 * Math.PI) * r, Math.sin((i / 22) * 2 * Math.PI) * r, d * 1.35] as const), 0.006, steel, 4, { closed: true });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * 2 * Math.PI;
      k.tube([[Math.cos(a) * 0.1, Math.sin(a) * 0.1, d * 1.5], [Math.cos(a) * 0.5, Math.sin(a) * 0.5, d * 1.35], [Math.cos(a) * R, Math.sin(a) * R, d]], 0.006, steel, 4, { caps: false });
    }
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 2 * Math.PI;
    k.rod([Math.cos(a) * R, Math.sin(a) * R, -0.16], [Math.cos(a) * R, Math.sin(a) * R, 0.16], 0.012, yellow, 5);
  }
  k.turned([[0, 0], [0.12, 0], [0.15, 0.03], [0.15, 0.24], [0.1, 0.28], [0, 0.29]], 0, 0, -0.18, black, 16, -Math.PI / 2);
  // Ribbons on the cage, so that people can see the wind they paid for.
  for (const [a, c] of [[0.3, 0xff6b57], [1.1, 0xfff3dc], [2.4, 0xff6b57]] as const) {
    const x0 = Math.cos(a) * 0.62;
    const y0 = Math.sin(a) * 0.62;
    k.m.sheet((u, v, o) => o.set(x0 + 0.05 * Math.sin(u * 9 + a), y0 + (v - 0.5) * 0.05 + 0.08 * Math.sin(u * 7 + a * 3) * u - 0.25 * u * u, 0.24 + u * 0.95), 12, 1, head, cloth(c), { both: true });
  }
  k.at(blades);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * 2 * Math.PI;
    const m = new THREE.Matrix4().makeRotationZ(a);
    k.m.sheet((u, v, o) => {
      const r = 0.1 + u * 0.62;
      const w = 0.09 + 0.13 * Math.sin(Math.PI * (0.15 + 0.75 * u));
      const t = 0.75 - 0.4 * u;
      o.set(r, (v - 0.5) * w * Math.cos(t), (v - 0.5) * w * Math.sin(t));
    }, 6, 2, blades, paint(0xd8dce2, 0.6), { both: true, matrix: m });
  }
  k.turned([[0, -0.06], [0.09, -0.05], [0.1, 0], [0.07, 0.06], [0, 0.08]], 0, 0, 0, paint(0xd33a2c, 0.6), 14, Math.PI / 2);
}

/** A folding chair with a name on its back, facing +z; its sitter is at lunch. */
export function directorsChair(k: Kit): void {
  const w = 0.62;
  const wood = paint(0x2b1c12, 0.5);
  const canvas = cloth(0x1f2a3d);
  for (const z of [-0.24, 0.24]) {
    k.box(0.045, 0.84, 0.028, 0, 0.42, z, wood, 0, 0, 0.62);
    k.box(0.045, 0.84, 0.028, 0, 0.42, z * 0.86, wood, 0, 0, -0.62);
  }
  for (const x of [-w / 2, w / 2]) {
    k.box(0.045, 0.035, 0.6, x, 0.035, 0, wood);
    k.box(0.045, 0.035, 0.56, x, 0.75, 0, wood);
    k.box(0.04, 0.66, 0.04, x, 1.06, -0.25, wood);
    k.box(0.04, 0.27, 0.04, x, 0.88, 0.23, wood);
    k.box(0.07, 0.03, 0.6, x, 1.02, 0.02, wood);
    k.turned([[0, 0], [0.026, 0.004], [0.03, 0.02], [0.018, 0.045], [0, 0.05]], x, 1.39, -0.25, STUFF.brass, 10);
  }
  k.m.sheet((u, v, o) => o.set((u - 0.5) * w, 0.755 - 0.07 * Math.sin(Math.PI * u), (v - 0.5) * 0.5), 8, 2, k.bone, canvas, { both: true, flip: true, matrix: k.placedAt(new THREE.Matrix4()) });
  k.m.sheet((u, v, o) => o.set((u - 0.5) * (w + 0.05), 1.13 + v * 0.23, -0.25 - 0.035 * Math.sin(Math.PI * u)), 8, 2, k.bone, canvas, { both: true, matrix: k.placedAt(new THREE.Matrix4()) });
  const ink = { kind: KIND.plain, color: 0xfff3dc, gloss: 0.1 };
  k.text('DIRECTOR', 0.082, 0.018, 0, 1.285, -0.292, ink, 0, Math.PI, 0);
  k.text('(AT LUNCH)', 0.058, 0.0125, 0, 1.183, -0.292, ink, 0, Math.PI, 0);
  // What was left on the seat: a megaphone, and a script with a ring of coffee on it.
  k.turned([[0.03, 0], [0.036, 0.0], [0.06, 0.16], [0.14, 0.34], [0.15, 0.345], [0.055, 0.16], [0.03, 0.02]], -0.08, 0.78, 0.02, paint(0xff6b57, 0.6), 18, 1.25, 0.5, 0);
  k.box(0.2, 0.02, 0.28, 0.16, 0.735, 0.05, white, 0.03, 0.3, 0.1);
}

/** Trestles, a cloth, and what everybody is really here for. */
export function sandwichTable(k: Kit): void {
  const L = 1.9;
  const D = 0.72;
  const H = 0.78;
  for (const x of [-0.7, 0.7]) for (const z of [-0.24, 0.24]) k.rod([x - 0.12, 0.02, z * 1.35], [x, H, z], 0.02, timber, 4), k.rod([x + 0.12, 0.02, z * 1.35], [x, H, z], 0.02, timber, 4);
  k.box(L, 0.04, D, 0, H, 0, ply);
  // A checked cloth that hangs over in folds.
  const own = k.placedAt(new THREE.Matrix4());
  k.m.sheet((u, v, o) => {
    const across = (v - 0.5) * (D + 0.62);
    const over = Math.max(0, Math.abs(across) - D / 2 - 0.02);
    const x = (u - 0.5) * (L + 0.06);
    o.set(x, H + 0.03 - over, Math.sign(across) * (Math.min(Math.abs(across), D / 2 + 0.02) + 0.03 * Math.sin(x * 17) * Math.min(1, over * 6)));
  }, 40, 14, k.bone, (x, y, z, _nx, _ny, _nz, o) => {
    const c = (Math.floor(x * 7 + 20) + Math.floor((Math.abs(y - H) > 0.04 ? y : z) * 7 + 20)) & 1;
    o.kind = KIND.cloth;
    o.color = c ? 0xfff3dc : 0xd9402f;
  }, { both: true, flip: true, matrix: own });
  const top = H + 0.035;
  // The sandwiches: a hill of them (the only one that was delivered).
  k.turned([[0, 0], [0.3, 0], [0.36, 0.03], [0.35, 0.035], [0.29, 0.012], [0, 0.012]], -0.42, top, 0, steel, 24);
  const tri: [number, number][] = [[-0.09, -0.05], [0.09, -0.05], [0, 0.09]];
  let n = 0;
  for (const [ring, count, y] of [[0.2, 8, 0], [0.12, 6, 0.085], [0.05, 3, 0.17], [0, 1, 0.255]] as const) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * 2 * Math.PI + n;
      const x = -0.42 + Math.sin(a) * ring;
      const z = Math.cos(a) * ring;
      k.cut(tri, 0.022, x, top + y + 0.06, z, paint(0xf3dfb2, 0.05), paint(0xc58a45, 0.05), 0, a, 0);
      k.cut(tri.map(([px, py]) => [px * 1.06, py * 1.06 - 0.002] as [number, number]), 0.012, x - Math.sin(a) * 0.018, top + y + 0.06, z - Math.cos(a) * 0.018, paint([0x8ccf4d, 0xffc23d, 0xff8d7a][n % 3], 0.3), paint([0x8ccf4d, 0xffc23d, 0xff8d7a][n % 3], 0.3), 0, a, 0);
      k.cut(tri, 0.022, x - Math.sin(a) * 0.036, top + y + 0.06, z - Math.cos(a) * 0.036, paint(0xf3dfb2, 0.05), paint(0xc58a45, 0.05), 0, a, 0);
      n++;
    }
  }
  // An urn and a tower of paper cups; a card that says how many.
  k.turned([[0, 0], [0.13, 0], [0.14, 0.03], [0.13, 0.34], [0.1, 0.38], [0.03, 0.4], [0.03, 0.43], [0, 0.44]], 0.55, top, -0.12, steel, 20);
  k.rod([0.55, top + 0.07, 0.0], [0.55, top + 0.07, 0.07], 0.014, black, 6);
  for (let i = 0; i < 7; i++) k.turned([[0.03, 0], [0.042, 0.09], [0.045, 0.092], [0.045, 0.098]], 0.78, top + 0.022 * i, 0.12, white, 12);
  k.box(0.42, 0.22, 0.012, 0.12, top + 0.12, 0.2, white, -0.25);
  k.text('ONE EACH', 0.06, 0.012, 0.12, top + 0.145, 0.213, paint(0x1c1a18), -0.25);
  k.text('WE COUNTED', 0.036, 0.007, 0.12, top + 0.07, 0.232, paint(0xb5382a), -0.25);
}

/** A flight case: black panels, alloy edges, a stencil. */
export function flightCase(k: Kit, w: number, h: number, d: number, y: number, words: string): void {
  k.box(w - 0.02, h - 0.02, d - 0.02, 0, y + h / 2, 0, paint(0x1d1f26, 0.3));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) k.box(0.03, h, 0.03, (sx * (w - 0.03)) / 2, y + h / 2, (sz * (d - 0.03)) / 2, steel);
    for (const e of [0, h]) k.box(0.03, 0.03, d, (sx * (w - 0.03)) / 2, y + e * 0.97 + 0.012, 0, steel);
  }
  for (const sz of [-1, 1]) for (const e of [0, h]) k.box(w, 0.03, 0.03, 0, y + e * 0.97 + 0.012, (sz * (d - 0.03)) / 2, steel);
  k.box(0.09, 0.06, 0.02, -w * 0.3, y + h * 0.72, d / 2, steel);
  k.box(0.09, 0.06, 0.02, w * 0.3, y + h * 0.72, d / 2, steel);
  k.text(words, Math.min(0.13, (w * 0.8) / words.length), 0.022, 0, y + h * 0.4, d / 2 + 0.001, paint(0xfff3dc));
}

/** Steps, for reaching the sky (which is painted on). */
export function ladder(k: Kit, h: number): void {
  const alu = paint(0xd5423a, 0.4);
  const lean = 0.2;
  for (const [s, steps] of [[1, true], [-1, false]] as const) {
    for (const x of [-1, 1]) k.rod([x * 0.27, 0.01, s * h * lean], [x * 0.17, h, s * 0.04], 0.02, alu, 4);
    if (steps) for (let i = 1; i < h / 0.29; i++) {
      const t = (i * 0.29) / h;
      if (t < 0.97) k.box(2 * (0.27 - 0.1 * t), 0.025, 0.09, 0, t * h, s * h * lean * (1 - t) + 0.02, steel);
    }
  }
  k.box(0.4, 0.05, 0.22, 0, h, 0, alu);
  // Somebody's paint: sky blue, dripping.
  k.turned([[0, 0], [0.085, 0], [0.09, 0.01], [0.09, 0.17], [0.095, 0.175], [0.08, 0.175], [0.08, 0.15], [0, 0.15]], 0.02, h + 0.025, 0, steel, 16);
  k.turned([[0, 0], [0.078, 0]], 0.02, h + 0.18, 0, paint(0x6cc5ff, 0.7), 16);
}

/** A lattice girder along x from −L to L about the origin: three tubes and a zigzag. */
export function truss(k: Kit, L: number, deep = 0.3): void {
  const alu = { ...steel, gloss: 0.6 };
  const a = deep * 0.58;
  const corners = [[0, a], [-a * 0.9, -a * 0.55], [a * 0.9, -a * 0.55]] as const;
  for (const [z, y] of corners) k.rod([-L, y, z], [L, y, z], 0.024, alu, 6);
  const n = Math.round((2 * L) / 0.42);
  for (let i = 0; i < n; i++) {
    const x0 = -L + (i * 2 * L) / n;
    const x1 = -L + ((i + 1) * 2 * L) / n;
    const [z0, y0] = corners[i % 3];
    const [z1, y1] = corners[(i + 1) % 3];
    k.rod([x0, y0, z0], [x1, y1, z1], 0.011, alu, 4);
    const [z2, y2] = corners[(i + 2) % 3];
    k.rod([x0, y2, z2], [x1, y0, z0], 0.011, alu, 4);
  }
}

/** Not on the call sheet. Sits on something at the origin, faces +z; bones: body, head (turns about y at the neck), tail. */
export function cat(k: Kit, body: number, head: number, tail: number): void {
  const fur = { kind: KIND.cloth, color: 0x101116, param: 2 };
  k.at(body);
  k.turned([[0, 0], [0.13, 0.01], [0.155, 0.07], [0.14, 0.17], [0.09, 0.29], [0.05, 0.36], [0, 0.38]], 0, 0, 0, fur, 16);
  for (const x of [-0.05, 0.05]) k.rod([x, 0.2, 0.08], [x * 1.1, 0.02, 0.13], 0.032, fur, 8);
  k.at(head);
  k.turned([[0, -0.1], [0.07, -0.085], [0.115, -0.02], [0.115, 0.03], [0.07, 0.085], [0, 0.1]], 0, 0, 0, fur, 16);
  for (const x of [-1, 1]) k.turned([[0, 0.12], [0.022, 0.07], [0.045, 0]], x * 0.068, 0.055, 0, fur, 8, 0, 0, -x * 0.3);
  for (const x of [-1, 1]) k.turned([[0.024, 0], [0.016, 0.012], [0, 0.016]], x * 0.045, 0.015, 0.093, glow(0xc8ff5a, 0.55), 10, Math.PI / 2 - 0.1);
  k.at(tail);
  k.tube([[0, 0, 0], [0.03, -0.12, -0.02], [0.05, -0.28, 0], [0.02, -0.42, 0.03], [-0.05, -0.5, 0.05], [-0.1, -0.47, 0.05]], [0.03, 0.03, 0.028, 0.026, 0.024, 0.016], fur, 8);
}

const shade = (c: number, k: number): number => {
  const f = (v: number) => Math.min(255, Math.round(v * k));
  return (f((c >> 16) & 255) << 16) | (f((c >> 8) & 255) << 8) | f(c & 255);
};
