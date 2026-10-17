/**
 * The lines (DESIGN §10): a thin glowing ribbon from the gripping hand to the rope's tip in the
 * hand's colour. It shoots out with the tip (the simulation moves the tip; the ribbon follows it),
 * sags and wobbles when slack, pulls straight when taut, and leaves a small glowing splat where it
 * lands. One draw call for both lines and both splats.
 *
 * The sag is the parabola of a line of the rope's length hung across the hand–tip span; the wobble
 * is a damped oscillation across the line, kicked when a line lands or goes slack and damped hard
 * once it is taut.
 */
import { Vector3 } from 'three';
import type { GameEvent, Hand } from '../contracts/game';
import { RibbonBatch, linearRgb } from '../fx/ribbon';
import type { FrameState, RopeFrame } from './frame';
import { HERO_COLORS } from './model';

const POINTS = 22;
const WIDTH = 0.032;

interface LineState {
  /** Wobble oscillator: amplitude (m) and phase. */
  amp: number;
  phase: number;
  wasActive: boolean;
  wasAttached: boolean;
  lastTension: number;
  /** Normal of the anchor's surface, read from the aim target when the line fired. */
  readonly normal: Vector3;
  wantNormal: boolean;
  /** Time since the line was fired, for the travelling ripple. */
  flying: number;
}

interface Splat {
  active: boolean;
  hand: Hand;
  readonly point: Vector3;
  readonly normal: Vector3;
  /** Seconds since it landed. */
  age: number;
  /** Seconds since its line let go (−1 while attached). */
  released: number;
  seed: number;
}

const handRgb = {
  left: linearRgb(HERO_COLORS.left),
  right: linearRgb(HERO_COLORS.right),
};

const a = new Vector3();
const b = new Vector3();
const dir = new Vector3();
const sag = new Vector3();
const lat = new Vector3();
const p = new Vector3();
const u = new Vector3();
const w = new Vector3();

export class HeroLines {
  readonly batch = new RibbonBatch({ name: 'hero-lines', core: 0.75, minPixels: 2.2, maxVertices: 512, renderOrder: 6 });
  private readonly lines: Record<Hand, LineState> = { left: newLine(), right: newLine() };
  private readonly splats: Splat[] = [];
  private time = 0;

  constructor() {
    for (let i = 0; i < 4; i++) {
      this.splats.push({ active: false, hand: 'left', point: new Vector3(), normal: new Vector3(0, 1, 0), age: 0, released: -1, seed: i });
    }
  }

  onEvent(e: GameEvent): void {
    if (e.type === 'lineFired') {
      const l = this.lines[e.hand];
      l.wantNormal = true;
      l.flying = 0;
    } else if (e.type === 'lineAttached') {
      const l = this.lines[e.hand];
      l.amp = 0.35; // the twang of a line landing
      l.phase = 0;
      this.splat(e.hand, e.point, l.normal);
    } else if (e.type === 'lineReleased') {
      for (const s of this.splats) if (s.active && s.hand === e.hand && s.released < 0) s.released = 0;
    }
  }

  /** Rebuild the ribbons. `gripL`/`gripR` are where each line leaves the hand (root frame). */
  update(f: FrameState, gripL: Vector3, gripR: Vector3, dt: number): void {
    this.time += dt;
    const batch = this.batch;
    batch.begin();
    this.line('left', f.left, f, gripL, dt);
    this.line('right', f.right, f, gripR, dt);
    for (const s of this.splats) this.drawSplat(s, f, dt);
    batch.end();
  }

  /** Forget everything (teleports). */
  reset(): void {
    for (const s of this.splats) s.active = false;
    for (const h of ['left', 'right'] as const) {
      const l = this.lines[h];
      l.amp = 0;
      l.wasActive = false;
      l.wasAttached = false;
    }
  }

  dispose(): void {
    this.batch.dispose();
  }

  private line(hand: Hand, rope: RopeFrame, f: FrameState, grip: Vector3, dt: number): void {
    const l = this.lines[hand];
    if (l.wantNormal) {
      const t = hand === 'left' ? f.targetLeft : f.targetRight;
      if (t.valid && t.normal.lengthSq() > 0.25) l.normal.copy(t.normal).normalize();
      else l.normal.copy(f.position).sub(rope.anchor).normalize();
      l.wantNormal = false;
    }
    if (!rope.active) {
      l.wasActive = false;
      l.wasAttached = false;
      l.amp = 0;
      return;
    }
    const attached = rope.phase === 'attached';
    if (!l.wasActive) {
      l.flying = 0;
      l.amp = 0;
    }
    l.flying += dt;
    // Going slack kicks a lazy wobble; a taut line damps it fast.
    if (attached && l.lastTension > 0.3 && rope.tension < 0.05) l.amp = Math.max(l.amp, 0.2);
    l.lastTension = rope.tension;
    const taut = attached ? Math.min(1, rope.tension * 3) : 0;
    l.amp *= Math.exp(-(2.5 + 9 * taut) * dt);
    l.phase += dt * 2 * Math.PI * 6.5;
    l.wasActive = true;
    l.wasAttached = attached;

    a.copy(grip);
    b.copy(rope.tip);
    dir.subVectors(b, a);
    const span = dir.length();
    if (span < 1e-4) return;
    dir.divideScalar(span);
    // Sag: a parabola whose arc length matches the rope's, hanging along the planet's down.
    let depth = 0;
    if (attached) {
      const dist = rope.anchor.distanceTo(f.position);
      const slack = Math.max(0, rope.length - dist);
      depth = Math.min(0.35 * span, Math.sqrt((3 / 8) * span * slack)) * (1 - taut);
    }
    sag.copy(f.up).negate().addScaledVector(dir, f.up.dot(dir));
    if (sag.lengthSq() < 1e-8) sag.set(1, 0, 0).addScaledVector(dir, -dir.x);
    sag.normalize();
    lat.crossVectors(dir, sag).normalize();
    const rgb = handRgb[hand];
    // A flying line ripples along its length as it travels.
    const ripple = attached ? 0 : 0.06 * Math.exp(-l.flying * 8);
    const elastic = rope.elastic ? 1 : 0;
    const width = WIDTH * (1 - 0.35 * elastic * Math.min(1, rope.tension));
    const batch = this.batch;
    batch.beginStrip();
    for (let i = 0; i < POINTS; i++) {
      const t = i / (POINTS - 1);
      const env = Math.sin(Math.PI * t);
      p.copy(a).addScaledVector(dir, span * t);
      p.addScaledVector(sag, depth * 4 * t * (1 - t));
      const wob = l.amp * (env * Math.sin(l.phase) + 0.5 * Math.sin(2 * Math.PI * t) * Math.sin(1.7 * l.phase + 1));
      p.addScaledVector(lat, wob);
      if (ripple > 0) p.addScaledVector(lat, ripple * env * Math.sin(t * 18 - l.flying * 60));
      // Brightest at the hand, a touch of fade toward the far end.
      const alpha = 0.95 - 0.25 * t;
      batch.point(p.x, p.y, p.z, width, rgb[0], rgb[1], rgb[2], alpha);
    }
    batch.endStrip();
  }

  private splat(hand: Hand, point: { x: number; y: number; z: number }, normal: Vector3): void {
    // Reuse the oldest splat slot.
    let s = this.splats[0];
    for (const c of this.splats) {
      if (!c.active) {
        s = c;
        break;
      }
      if (c.age > s.age) s = c;
    }
    s.active = true;
    s.hand = hand;
    s.point.set(point.x, point.y, point.z);
    s.normal.copy(normal);
    s.age = 0;
    s.released = -1;
    s.seed = (s.seed * 7 + 3) % 17;
  }

  private drawSplat(s: Splat, f: FrameState, dt: number): void {
    if (!s.active) return;
    s.age += dt;
    if (s.released >= 0) s.released += dt;
    // Still attached? A splat whose line vanished without a release event fades too.
    const rope = s.hand === 'left' ? f.left : f.right;
    if (s.released < 0 && (!rope.active || rope.anchor.distanceToSquared(s.point) > 0.25)) s.released = 0;
    const fade = s.released < 0 ? 1 : Math.max(0, 1 - s.released / 0.5);
    if (fade <= 0) {
      s.active = false;
      return;
    }
    // Pop in with a little overshoot.
    const k = Math.min(1, s.age / 0.08);
    const grow = k < 1 ? k * k * (3 - 2 * k) * 1.15 : 1 + 0.15 * Math.exp(-(s.age - 0.08) * 18);
    // Big enough to read from a swing's distance (lines land 20–45 m away).
    const r = 0.55 * grow;
    // A frame in the surface's plane.
    u.set(1, 0, 0).addScaledVector(s.normal, -s.normal.x);
    if (u.lengthSq() < 1e-6) u.set(0, 0, 1).addScaledVector(s.normal, -s.normal.z);
    u.normalize();
    w.crossVectors(s.normal, u);
    const batch = this.batch;
    const spikes = 7;
    if (!batch.fits(spikes * 2 + 1)) return;
    const rgb = handRgb[s.hand];
    // Lift it off the wall a little so it does not fight the wall's depth.
    const cx = s.point.x + s.normal.x * 0.03;
    const cy = s.point.y + s.normal.y * 0.03;
    const cz = s.point.z + s.normal.z * 0.03;
    const centre = batch.vertex(cx, cy, cz, 0, 0, 0, 0, 0, rgb[0], rgb[1], rgb[2], 0.95 * fade);
    const first = centre + 1;
    for (let i = 0; i < spikes * 2; i++) {
      const ang = (i / (spikes * 2)) * Math.PI * 2 + s.seed;
      const long = i % 2 === 0;
      const rr = long ? r * (0.8 + 0.25 * Math.sin(s.seed * 3 + i)) : r * 0.3;
      const x = cx + (u.x * Math.cos(ang) + w.x * Math.sin(ang)) * rr;
      const y = cy + (u.y * Math.cos(ang) + w.y * Math.sin(ang)) * rr;
      const z = cz + (u.z * Math.cos(ang) + w.z * Math.sin(ang)) * rr;
      batch.vertex(x, y, z, 0, 0, 0, long ? 0.9 : 0.6, 0, rgb[0], rgb[1], rgb[2], 0.9 * fade);
    }
    for (let i = 0; i < spikes * 2; i++) batch.tri(centre, first + i, first + ((i + 1) % (spikes * 2)));
  }
}

function newLine(): LineState {
  return { amp: 0, phase: 0, wasActive: false, wasAttached: false, lastTension: 0, normal: new Vector3(0, 1, 0), wantNormal: false, flying: 0 };
}
