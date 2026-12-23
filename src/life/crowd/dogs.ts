/**
 * Dogs, on leads, going more or less where their people go. A dog is a row of the same textures as a
 * person, on the same nodes: legs where hands and feet would be, the tail on a free one.
 */
import { Rng } from '../../core/rng';
import { stride } from '../cast/puppet/acting';
import { baseLook, writeLook } from '../cast/puppet/look';
import { rowPoint, setNode, toBody, writeNode, writeRoot } from '../cast/puppet/rig';
import { NODE } from '../cast/puppet/layout';
import { DOGS, styleId } from '../cast/puppet/wardrobe';
import { standAt, wrap, stand, DO, type Citizen } from './citizen';
import type { Crowd } from './Crowd';
import type { CrowdRenderer } from './render';
import { hypot } from '../cast/puppet/hypot';

const { sin, cos, min, max, abs, exp, PI } = Math;

const COATS: [number, number][] = [
  [0xc98f56, 0xf3e6cf], [0x4b3630, 0xc98a55], [0xf2ede2, 0x5d463c], [0xa9a39b, 0xece7dd], [0x3a3336, 0xf2ede2], [0xb5613f, 0xf3e6cf], [0xe8d3ac, 0xb98a5c],
];
const COLLARS = [0xcf3f3a, 0x3b66bf, 0x1f978a, 0xc23f69, 0x77487a];

type Kind = keyof typeof DOGS;

interface Dog {
  row: number;
  owner: Citizen | null;
  kind: Kind;
  variant: number;
  size: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  v: number;
  phase: number;
  /** Sitting, 0–1; excitement, 0–1; the head's turn. */
  sit: number;
  glee: number;
  look: number;
  k: number;
  /** Where it would rather be, relative to its person: along and across (m). */
  along: number;
  across: number;
  sniff: number;
}

export class DogPack {
  private readonly dogs: Dog[] = [];
  private readonly p = { x: 0, y: 0, z: 0 };
  private readonly q = { x: 0, y: 0, z: 0 };

  constructor(count: number, firstRow: number, look: Float32Array, private readonly rng: Rng) {
    const kinds = Object.keys(DOGS) as Kind[];
    for (let i = 0; i < count; i++) {
      const kind = kinds[i % kinds.length];
      const l = baseLook();
      const coat = COATS[(i * 3 + 1) % COATS.length];
      l.ink = { skin: coat[0], top: coat[1], prop: COLLARS[i % COLLARS.length], prop2: COLLARS[i % COLLARS.length], line: 0x241a1c };
      writeLook(look, firstRow + i, l);
      this.dogs.push({
        row: firstRow + i, owner: null, kind, variant: styleId('extra', kind), size: rng.range(0.95, 1.12), x: 0, y: 0, z: 0, heading: 0, v: 0,
        phase: 0, sit: 0, glee: 0, look: 0, k: rng.next(), along: 0.9, across: 0.45, sniff: 0,
      });
    }
  }

  /** A dog for somebody, or −1 when they are all out. */
  give(c: Citizen): number {
    const i = this.dogs.findIndex((d) => d.owner === null);
    if (i >= 0) this.dogs[i].owner = c;
    return i;
  }

  free(i: number): void {
    if (this.dogs[i]) this.dogs[i].owner = null;
  }

  /** Beside its person, who has just been put down somewhere. */
  bring(c: Citizen): void {
    const d = this.dogs[c.dog];
    if (!d) return;
    d.x = c.x + sin(c.heading) * 0.9;
    d.z = c.z + cos(c.heading) * 0.9;
    d.y = c.y;
    d.heading = c.heading;
    d.v = 0;
  }

  update(dt: number, crowd: Crowd, data: Float32Array, render: CrowdRenderer): void {
    const h = crowd.hero;
    for (const d of this.dogs) {
      const c = d.owner;
      if (!c) continue;
      if (!c.on || c.dog < 0 || this.dogs[c.dog] !== d) {
        d.owner = null;
        continue;
      }
      // Ahead and to the right of its person, unless something smells interesting.
      d.sniff -= dt;
      if (d.sniff < 0) {
        d.sniff = this.rng.range(1.5, 4);
        d.along = this.rng.range(0.4, 1.35);
        d.across = this.rng.range(-0.75, 0.75);
      }
      const fx = sin(c.heading), fz = cos(c.heading);
      const tx = c.x + fx * d.along - fz * d.across;
      const tz = c.z + fz * d.along + fx * d.across;
      const dx = tx - d.x, dz = tz - d.z;
      const far = hypot(dx, dz);
      const near = hypot(h.x - d.x, h.z - d.z) < 13 && h.altitude < 10;
      d.glee += ((near ? 1 : 0) - d.glee) * (1 - exp(-dt * 4));
      const still = c.v < 0.2 && far < 0.7;
      const want = still ? 0 : min(4, far * 2.6);
      d.v += (want - d.v) * (1 - exp(-dt * 8));
      if (far > 0.05) {
        d.x += (dx / far) * d.v * dt;
        d.z += (dz / far) * d.v * dt;
      }
      const to = d.v > 0.25 ? Math.atan2(dx, dz) : near ? Math.atan2(h.x - d.x, h.z - d.z) : d.heading;
      d.heading = wrap(d.heading + wrap(to - d.heading) * (1 - exp(-dt * 7)));
      d.y += (c.goalY - (c.big === 'crate' ? 0.44 : 0) - d.y) * (1 - exp(-dt * 12));
      d.sit += ((still && !near && c.do !== DO.walk ? 1 : 0) - d.sit) * (1 - exp(-dt * 5));
      const look = near ? wrap(Math.atan2(h.x - d.x, h.z - d.z) - d.heading) : 0.5 * sin(crowd.time * 0.7 + d.k * 20);
      d.look += (max(-1.1, min(1.1, look)) - d.look) * (1 - exp(-dt * 7));
      const gait = d.v / 0.62;
      d.phase += (gait / stride(gait)) * dt;
      if (!c.seen && c.distance > 14) continue;
      this.pose(d, c, crowd.time, data);
      render.extra(d.row, d.variant);
      if (c.distance < 60) {
        standAt(d.x, d.y + 0.02, d.z, 0, 1);
        render.blob(stand.x, stand.y, stand.z, DOGS[d.kind].long * 1.15, 0.42);
      }
    }
  }

  private pose(d: Dog, c: Citizen, time: number, data: Float32Array): void {
    const m = DOGS[d.kind];
    const w = d.phase * PI * 2;
    const run = min(1, d.v / 0.5);
    const hop = d.glee * (1 - run) * max(0, sin(time * 11 + d.k * 9)) * 0.07;
    // The hand first: it is in the owner's row, written this frame or a few ago.
    rowPoint(data, c.row, NODE.handR, 0, 0.09, 0.03, this.p);
    standAt(d.x, d.y, d.z, d.heading, max(0.02, c.pop));
    writeRoot(data, d.row, stand, d.size, 0, 0, 0, hop + 0.015 * abs(sin(w * 2)) * run);
    const s = d.sit;
    const back = -0.62 * s;
    // Sitting: the hind end goes down, the front stays up.
    setNode(NODE.hips, 0, m.high * (1 - cos(back)) - m.long * 0.45 * s * 0.5, -m.long * 0.16 * s, 0.06 * sin(w) * run, back, 0.04 * sin(w) * run);
    const front = sin(-back) * m.long * 0.5 * 0.8;
    const lx = m.fat * 0.55, lz = m.long * 0.62;
    const swing = 0.58 * run;
    setNode(NODE.handL, lx, m.high + front * 0.25, lz, 0, -swing * sin(w), 0);
    setNode(NODE.handR, -lx, m.high + front * 0.25, lz, 0, swing * sin(w), 0);
    setNode(NODE.footL, lx, m.high - 0.4 * m.high * s, -lz, 0, swing * sin(w) - 1.15 * s, 0);
    setNode(NODE.footR, -lx, m.high - 0.4 * m.high * s, -lz, 0, -swing * sin(w) - 1.15 * s, 0);
    const nod = 0.12 * sin(w * 2) * run - 0.2 * d.glee;
    setNode(NODE.head, 0, m.high + m.fat * 0.72 + front, m.long * 0.86 * (1 - 0.16 * s), d.look, nod, 0.1 * sin(time * 1.3 + d.k * 7));
    const wag = (0.3 + 0.55 * d.glee) * sin(time * (9 + 12 * d.glee) + d.k * 5);
    setNode(NODE.a, 0, m.high + m.fat * 0.45 - m.long * 0.4 * s, -m.long * 0.92, 0, -0.1 + 0.4 * s, wag);
    // The lead: from the hand, down in a curve, to the collar.
    toBody(this.p.x, this.p.y, this.p.z, this.q);
    const q = this.q;
    const cx = 0, cy = m.high + m.fat * 0.95 + front * 0.8, cz = m.long * 0.78;
    setNode(NODE.e, q.x, q.y, q.z);
    setNode(NODE.f, cx, cy, cz);
    const slack = max(0, 1.15 - hypot(q.x - cx, q.y - cy, q.z - cz)) * 0.4;
    setNode(NODE.g, (q.x + cx) / 2, (q.y + cy) / 2 - 0.06 - slack, (q.z + cz) / 2);
    for (const n of USED) writeNode(data, d.row, n);
  }
}

const USED = [NODE.hips, NODE.head, NODE.handL, NODE.handR, NODE.footL, NODE.footR, NODE.a, NODE.e, NODE.f, NODE.g];

