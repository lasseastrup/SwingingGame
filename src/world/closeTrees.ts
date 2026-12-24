/**
 * The few trees the car is in, has just been in, or is seen past. A crown is driven through
 * (`crowns.ts`), so a tree one is close to has more to do than one across the street:
 *
 * - it is pushed over the way the car went and rocks itself to rest, its leaves shivering;
 * - it opens round the car, which is a car's width and not a sieve;
 * - and between the camera and the car, and right before the lens, its leaves thin out to nothing, so
 *   that one never loses sight of what one is driving.
 *
 * Trees are drawn by the hundred, and it would be a pity if all of them paid for this: a shader that may
 * leave a pixel out costs a phone more than one that never does. So those few are taken out of their
 * hundred and drawn beside them with a shader that can do more and otherwise draws the same tree to the
 * last leaf. Here they are chosen and rocked; how they are drawn is their grove's business: the city's
 * (`roads/cityGrove.ts`) or the countryside's (`planet/propLod.ts`). Their shadows are not touched: those
 * are cast from lists of their own.
 */
import * as THREE from 'three';
import type { Vec3 } from '../contracts/world';
import type { Crowns } from './crowns';

/** Somewhere trees grow that are drawn by the hundred. */
export interface Grove {
  /** How many it has: the crowns' numbers run through one grove after another, and each counts its own from 0. */
  readonly trees: number;
  /** Where a tree stands, in whatever unit it is drawn in: its own x and z are what it is pushed over in. */
  matrixOf(tree: number): THREE.Matrix4;
  /** Draws these `n` up close from now on (at most `CLOSE`), and no others. */
  draw(trees: Int32Array, n: number): void;
  /** How the `i`th of those is just now: how far it leans along its own x and z, 1 as far as a tree goes; how much its leaves shiver, 0…1. */
  bend(i: number, x: number, z: number, shiver: number): void;
}

/** Drawn up close at once: with more in reach, the nearest to the line from the lens to the car. */
export const CLOSE = 10;
/** Taken in when that line passes a crown this close (m), and given back when it is so much further off. */
const REACH = 2.2;
const SLACK = 1.5;
/** From further off than this (m) the car is a dot, and nobody asks what is in front of it. */
const FAR = 45;

/** How a tree rocks: how often (rad/s), how soon it is still again (1/s). Its leaves shiver for so long (s). */
const ROCK = 6.6;
const CALM = 0.95;
const SHIVERS = 0.55;

/** Where the lens and the car are, in planet-local metres: for the shaders of all that opens for them. */
export const SIGHT: Record<'uLens' | 'uHero', THREE.IUniform<THREE.Vector3>> = { uLens: { value: new THREE.Vector3() }, uHero: { value: new THREE.Vector3() } };

/**
 * How open a tree is at `at` (planet-local metres): 0 as ever, 1 there is nothing. Through its leaves a way from
 * the lens to the car, as wide as the car where the car is; behind it they stay, for it is seen against them.
 * And nothing right before the lens, whichever way it looks: that is all there is to `bark` (1), for a trunk is
 * no wider than a car's door and gone again before anybody misses the car.
 */
export const OPEN_GLSL = /* glsl */ `
uniform vec3 uLens;
uniform vec3 uHero;
float openAt(vec3 at, float bark) {
  vec3 way = uHero - uLens, to = at - uLens;
  float far = max(length(way), 0.01), along = dot(to, way) / far;
  float wide = mix(0.9, 1.5, clamp(along / far, 0.0, 1.0));
  float open = (1.0 - smoothstep(0.45 * wide, 1.35 * wide, length(to - way * (along / far)))) * (1.0 - smoothstep(far + 0.3, far + 1.6, along));
  return max(open * (1.0 - bark), 1.0 - smoothstep(0.9 - 0.4 * bark, 3.0 - 1.5 * bark, length(to)));
}
`;

interface Rocking {
  tree: number;
  /** How far it leans along its own x and z, a share of how far a tree goes, and how fast that changes. */
  x: number;
  z: number;
  vx: number;
  vz: number;
  shiver: number;
}

export class CloseTrees {
  /** The trees drawn up close just now, and how many. */
  private readonly now = new Int32Array(CLOSE).fill(-1);
  private count = 0;
  private readonly found = new Int32Array(48);
  private readonly best = new Int32Array(CLOSE);
  private readonly off = new Float32Array(CLOSE);
  private readonly rocking: Rocking[] = Array.from({ length: CLOSE - 2 }, () => ({ tree: -1, x: 0, z: 0, vx: 0, vz: 0, shiver: 0 }));
  private readonly v = new THREE.Vector3();
  private readonly mid = new THREE.Vector3();
  private readonly way = new THREE.Vector3();
  /** Of each grove: its first tree's number among the crowns, and those of its trees that are drawn up close. */
  private readonly groves: { grove: Grove; first: number; trees: Int32Array; count: number }[] = [];
  private readonly total: number;

  /** `groves` in the order their crowns are counted in. */
  constructor(
    private readonly crowns: Crowns,
    groves: readonly Grove[],
  ) {
    let first = 0;
    for (const grove of groves) {
      this.groves.push({ grove, first, trees: new Int32Array(CLOSE), count: 0 });
      first += grove.trees;
    }
    this.total = Math.min(first, crowns.count);
  }

  /** Whether a tree is drawn up close just now. */
  has(tree: number): boolean {
    return includes(this.now, this.count, tree);
  }

  /** How far a tree leans just now, a share of how far one goes. */
  leaning(tree: number): number {
    const r = this.rockingOf(tree);
    return r ? Math.hypot(r.x, r.z) : 0;
  }

  /** Something went through a crown this way, or against its trunk; `strength` 0…1. */
  stir(tree: number, way: Readonly<Vec3>, strength: number): void {
    if (tree < 0 || tree >= this.total) return;
    let r = this.rockingOf(tree);
    if (!r) {
      // The one that has all but come to rest makes room.
      r = this.rocking.reduce((a, b) => (energy(b) < energy(a) ? b : a));
      r.tree = tree;
      r.x = r.z = r.vx = r.vz = r.shiver = 0;
    }
    // The way across the ground, in the tree's own frame.
    const e = this.matrixOf(tree).elements;
    const along = Math.hypot(way.x, way.y, way.z) || 1;
    const s = Math.hypot(e[0], e[1], e[2]) || 1;
    r.vx += ((way.x * e[0] + way.y * e[1] + way.z * e[2]) / (s * along)) * strength * ROCK;
    r.vz += ((way.x * e[8] + way.y * e[9] + way.z * e[10]) / (s * along)) * strength * ROCK;
    // However many times: further than this no tree goes.
    const fast = Math.hypot(r.vx, r.vz) / ROCK;
    if (fast > 1) {
      r.vx /= fast;
      r.vz /= fast;
    }
    r.shiver = Math.min(1, Math.max(r.shiver, strength));
  }

  /** `lens` and `hero` in planet-local metres, after everything of this frame has moved. */
  update(dt: number, lens: Readonly<Vec3>, hero: Readonly<Vec3> | null): void {
    this.rock(dt);
    SIGHT.uLens.value.set(lens.x, lens.y, lens.z);
    // Without a car there is nothing to be seen past a tree: the line ends where it begins.
    if (hero) SIGHT.uHero.value.set(hero.x, hero.y, hero.z);
    else SIGHT.uHero.value.copy(SIGHT.uLens.value);
    this.choose();
    for (const { grove, first, trees, count } of this.groves) {
      for (let i = 0; i < count; i++) {
        const r = this.rockingOf(trees[i] + first);
        grove.bend(i, r?.x ?? 0, r?.z ?? 0, r?.shiver ?? 0);
      }
    }
  }

  private rock(dt: number): void {
    const step = Math.min(dt, 0.1);
    for (const r of this.rocking) {
      if (r.tree < 0) continue;
      // A damped swing, solved and not stepped: the same whatever a frame lasts.
      const w = Math.sqrt(ROCK * ROCK - CALM * CALM), c = Math.cos(w * step), s = Math.sin(w * step), k = Math.exp(-CALM * step);
      const bx = (r.vx + CALM * r.x) / w, bz = (r.vz + CALM * r.z) / w;
      const x = k * (r.x * c + bx * s), z = k * (r.z * c + bz * s);
      r.vx = k * (r.vx * c - ((ROCK * ROCK) / w) * r.x * s - (CALM / w) * r.vx * s);
      r.vz = k * (r.vz * c - ((ROCK * ROCK) / w) * r.z * s - (CALM / w) * r.vz * s);
      r.x = x;
      r.z = z;
      r.shiver *= Math.exp(-step / SHIVERS);
      if (energy(r) < 0.004) r.tree = -1;
    }
  }

  /** Which trees are drawn up close: those that move, and those beside the line from the lens to the car. */
  private choose(): void {
    const { crowns, found, best, now, mid, way } = this;
    const lens = SIGHT.uLens.value, hero = SIGHT.uHero.value;
    way.subVectors(hero, lens);
    const far = way.length();
    let k = 0;
    for (const r of this.rocking) if (r.tree >= 0) k = this.take(r.tree, -1, k);
    if (far < FAR) {
      const n = crowns.near(mid.addVectors(lens, hero).multiplyScalar(0.5), far / 2 + REACH + SLACK, found);
      for (let i = 0; i < n; i++) {
        const tree = found[i];
        if (tree >= this.total || this.rockingOf(tree)) continue;
        // How far its crown is off the line, from its edge.
        crowns.middle(tree, this.v);
        this.v.sub(lens);
        const t = far > 0 ? Math.min(1, Math.max(0, this.v.dot(way) / (far * far))) : 0;
        const d = this.v.addScaledVector(way, -t).length() - Math.max(crowns.wide(tree), crowns.tall(tree));
        if (d < REACH + (this.has(tree) ? SLACK : 0)) k = this.take(tree, Math.max(0, d), k);
      }
    }
    // The same ones as before, in whatever order: nothing to do.
    let same = k === this.count;
    for (let i = 0; same && i < k; i++) same = this.has(best[i]);
    if (same) return;
    now.set(best);
    this.count = k;
    for (const g of this.groves) {
      const before = g.count;
      g.count = 0;
      for (let i = 0; i < k; i++) if (now[i] >= g.first && now[i] < g.first + g.grove.trees) g.trees[g.count++] = now[i] - g.first;
      if (before || g.count) g.grove.draw(g.trees, g.count);
    }
  }

  /** Into the list of the `k` nearest so far, at its place in it. Returns how many there are now. */
  private take(tree: number, d: number, k: number): number {
    const { best, off } = this;
    let at = k;
    while (at > 0 && off[at - 1] > d) at--;
    if (at >= CLOSE) return k;
    const n = Math.min(CLOSE, k + 1);
    for (let j = n - 1; j > at; j--) {
      off[j] = off[j - 1];
      best[j] = best[j - 1];
    }
    off[at] = d;
    best[at] = tree;
    return n;
  }

  private rockingOf(tree: number): Rocking | null {
    for (const r of this.rocking) if (r.tree === tree) return r;
    return null;
  }

  private matrixOf(tree: number): THREE.Matrix4 {
    const { groves } = this;
    let i = groves.length - 1;
    while (i > 0 && tree < groves[i].first) i--;
    return groves[i].grove.matrixOf(tree - groves[i].first);
  }
}

/** How far from rest: how far out, how much further it is still going, and the shiver. */
function energy(r: Rocking): number {
  return r.tree < 0 ? -1 : Math.hypot(r.x, r.z) + Math.hypot(r.vx, r.vz) / ROCK + 0.2 * r.shiver;
}

function includes(list: Int32Array, n: number, x: number): boolean {
  for (let i = 0; i < n; i++) if (list[i] === x) return true;
  return false;
}
