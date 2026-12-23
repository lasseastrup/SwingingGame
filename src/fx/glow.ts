/**
 * Ribbons left in the air (DESIGN §14), in one batch:
 *
 * - **Flow**: at flow level 2 and up, a tapering ribbon through where the hero's body was over the last
 *   third of a second, gold at level 2 and hotter at level 3.
 * - **Hands**: a thread of air off each glove, as off the wing tips of an aeroplane: at speed off the
 *   ground, after a slap, and in a trick, when the two threads wind round each other in the colours of
 *   the hands.
 * - **Rainbow**: the trail of that name, six bands lying flat behind the car for a second.
 *
 * Each fades in and out rather than popping.
 */
import * as THREE from 'three';
import { HERO_COLORS } from '../character/model';
import { RibbonBatch, linearRgb } from './ribbon';

/** Samples of a way, and the least time between two (so its shape does not depend on the frame rate). */
const SAMPLES = 80;
const EVERY = 1 / 75;
const FLOATS = 8;

const GOLD = linearRgb(0xffc94a);
const HOT = linearRgb(0xff7fd6);
const AIR = linearRgb(0xf2f8ff);
const HANDS = [linearRgb(HERO_COLORS.left), linearRgb(HERO_COLORS.right)] as const;
const BANDS = [0xff4238, 0xff9626, 0xffe03a, 0x4fd05a, 0x3a9cff, 0x9a5cf0].map((h) => linearRgb(h));

/** Where something was, lately: place, time, the way across (half its width) and how strongly it draws. */
class Way {
  private readonly s = new Float32Array(SAMPLES * FLOATS);
  private head = 0;
  count = 0;

  clear(): void {
    this.count = 0;
  }

  add(at: THREE.Vector3, across: THREE.Vector3 | null, strength: number, now: number): void {
    const newest = ((this.head - 1 + SAMPLES) % SAMPLES) * FLOATS;
    // Between samples the newest stays with whatever draws it.
    const k = this.count > 0 && now - this.s[newest + 7] < EVERY ? newest : this.head * FLOATS;
    if (k !== newest || this.count === 0) {
      this.head = (this.head + 1) % SAMPLES;
      this.count = Math.min(SAMPLES, this.count + 1);
      this.s[k + 7] = now;
    }
    this.s[k] = at.x;
    this.s[k + 1] = at.y;
    this.s[k + 2] = at.z;
    this.s[k + 3] = across ? across.x : 0;
    this.s[k + 4] = across ? across.y : 0;
    this.s[k + 5] = across ? across.z : 0;
    this.s[k + 6] = strength;
  }

  /** Where in `data` the `n`-th newest sample is. */
  index(n: number): number {
    return ((this.head - 1 - n + SAMPLES * 2) % SAMPLES) * FLOATS;
  }

  get data(): Float32Array {
    return this.s;
  }
}

/** What the ribbons need to know of a frame. */
export interface RibbonFrame {
  body: THREE.Vector3;
  /** The hero's left, unit, and straight up. */
  left: THREE.Vector3;
  up: THREE.Vector3;
  hands: readonly [THREE.Vector3, THREE.Vector3];
  /** How strongly each hand draws (0 … 1), and how far their own colours show (0 … 1). */
  handStrength: readonly [number, number];
  tint: number;
  flowLevel: number;
  /** 0 … 1: how strongly the rainbow shows. */
  rainbow: number;
  /** How bright a thing that glows should be at this hour, 1 by a low sun. */
  gain: number;
}

export class GlowEffects {
  readonly batch = new RibbonBatch({ name: 'fx-glow', core: 0.55, minPixels: 1.5, maxVertices: 2048, renderOrder: 5 });
  private readonly ways = { body: new Way(), hands: [new Way(), new Way()] as const };
  private time = 0;
  private strength = 0;
  private heat = 0;
  private bow = 0;
  private cold = true;
  /** Shorter ribbons (reduce motion). */
  calm = false;

  constructor() {
    this.batch.mesh.onAfterRender = () => {
      this.cold = false;
    };
  }

  reset(): void {
    this.ways.body.clear();
    this.ways.hands[0].clear();
    this.ways.hands[1].clear();
    this.strength = 0;
  }

  update(f: RibbonFrame, dt: number): void {
    this.time += dt;
    const ease = (from: number, to: number, rate: number) => from + (to - from) * Math.min(1, dt * rate);
    this.bow = ease(this.bow, f.rainbow, 5);
    this.strength = ease(this.strength, f.flowLevel >= 2 && this.bow < 0.3 ? 1 : 0, 4);
    this.heat = ease(this.heat, f.flowLevel >= 3 ? 1 : 0, 3);
    this.ways.body.add(f.body, f.left, 1, this.time);
    for (let i = 0; i < 2; i++) this.ways.hands[i].add(f.hands[i], null, f.handStrength[i], this.time);
    const b = this.batch;
    b.begin();
    if (this.bow > 0.01) this.rainbow(f);
    if (this.strength > 0.01) this.flow(f.gain);
    for (let i = 0; i < 2; i++) this.hand(i, f);
    // (Its program is made at its first drawing: let that be before anybody is looking.)
    if (this.cold && b.vertexCount === 0) b.speck(f.body);
    b.end();
  }

  dispose(): void {
    this.batch.dispose();
  }

  private flow(gain: number): void {
    const length = this.calm ? 0.18 : 0.34;
    const b = this.batch;
    const way = this.ways.body;
    const s = way.data;
    const r = (GOLD[0] + (HOT[0] - GOLD[0]) * this.heat) * gain;
    const g = (GOLD[1] + (HOT[1] - GOLD[1]) * this.heat) * gain;
    const bl = (GOLD[2] + (HOT[2] - GOLD[2]) * this.heat) * gain;
    b.beginStrip();
    for (let n = 0; n < way.count; n++) {
      const k = way.index(n);
      const t = (this.time - s[k + 7]) / length;
      if (t > 1) break;
      const width = (0.5 + 0.15 * this.heat) * (1 - t);
      b.point(s[k], s[k + 1], s[k + 2], width, r, g, bl, 0.55 * this.strength * (1 - t) * (1 - t));
    }
    b.endStrip();
  }

  private hand(i: number, f: RibbonFrame): void {
    const way = this.ways.hands[i];
    const s = way.data;
    const b = this.batch;
    const length = (this.calm ? 0.14 : 0.26) + 0.3 * f.tint * (this.calm ? 0.4 : 1);
    const own = HANDS[i];
    const r = (AIR[0] + (own[0] - AIR[0]) * f.tint) * f.gain;
    const g = (AIR[1] + (own[1] - AIR[1]) * f.tint) * f.gain;
    const bl = (AIR[2] + (own[2] - AIR[2]) * f.tint) * f.gain;
    b.beginStrip();
    let any = false;
    for (let n = 0; n < way.count; n++) {
      const k = way.index(n);
      const t = (this.time - s[k + 7]) / length;
      if (t > 1) break;
      const strong = s[k + 6];
      if (strong > 0.01) any = true;
      const width = (0.05 + 0.13 * f.tint) * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, t * 1.6 + 0.2))) * (1 - t * 0.6);
      b.point(s[k], s[k + 1], s[k + 2], width, r, g, bl, (0.34 + 0.4 * f.tint) * strong * (1 - t) * Math.min(1, t * 9));
    }
    if (any) b.endStrip();
    else b.dropStrip();
  }

  private rainbow(f: RibbonFrame): void {
    const length = this.calm ? 0.5 : 1.05;
    const way = this.ways.body;
    const s = way.data;
    const b = this.batch;
    let steps = 0;
    while (steps < way.count && this.time - s[way.index(steps) + 7] < length) steps++;
    if (steps < 3 || !b.fits(steps * 12)) return;
    for (let band = 0; band < 6; band++) {
      const [cr, cg, cb] = BANDS[band];
      const first = b.vertexCount;
      for (let n = 0; n < steps; n++) {
        const k = way.index(n);
        const t = (this.time - s[k + 7]) / length;
        const half = 0.4 + 0.24 * t;
        // It ripples as it is left behind.
        const lift = (0.05 + 0.13 * t) * Math.sin(t * 8.5 - this.time * 7) * t - 0.05;
        const a = 0.9 * this.bow * Math.min(1, t * 7) * (1 - t) ** 1.2;
        for (let e = 0; e < 2; e++) {
          const w = ((band + e) / 3 - 1) * half;
          // (Neither the core's white nor the edge's fading: bands of paint.)
          b.vertex(
            s[k] + s[k + 3] * w + f.up.x * lift, s[k + 1] + s[k + 4] * w + f.up.y * lift, s[k + 2] + s[k + 5] * w + f.up.z * lift,
            0, 0, 0, 0.35, 0, cr * f.gain, cg * f.gain, cb * f.gain, a,
          );
        }
      }
      for (let n = 0; n < steps - 1; n++) {
        const q = first + n * 2;
        b.tri(q, q + 1, q + 2);
        b.tri(q + 1, q + 3, q + 2);
      }
    }
  }
}
