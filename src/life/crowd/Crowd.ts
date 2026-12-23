/**
 * The people of Handover (contracts/life.ts, VISION §6): a town's worth of pedestrians that only
 * exists round the hero.
 *
 * A fixed cast of citizens, as many as the quality tier affords, lives within a hundred metres of
 * the car: whoever falls behind is put down again somewhere ahead, out of sight. They walk the
 * network of footways (network.ts), stop to chat, look into windows, push prams and play the
 * guitar; they notice the car by how famous it is; and they put their hands up for it (director.ts).
 *
 * The simulation is a few hundred additions per person; what costs is posing, and only people who
 * can be seen are posed, the nearer the more often. Nothing here allocates once it is running.
 */
import type { Group } from 'three';
import type { CrowdGroup, CrowdMood, CrowdSystem, DynamicBody, HandTarget, LifeContext, LifeFocus } from '../../contracts/life';
import type { CueId, GameEvent } from '../../contracts/game';
import type { Vec3, WorldQuery } from '../../contracts/world';
import { newRayHit, newSphereContact } from '../../contracts/world';
import { Rng, mixSeed } from '../../core/rng';
import type { GameQuality, QualityTier } from '../../render/quality';
import { chartToLocal, frameAt, localToChart, newFrame, scaleAt } from '../../world/chart';
import { stride, type GestureName } from '../cast/puppet/acting';
import { heldBy } from '../cast/puppet/held';
import { POSE_SIZE, restPose } from '../cast/puppet/rig';
import { writeLook } from '../cast/puppet/look';
import { styleId } from '../cast/puppet/wardrobe';
import { Clear } from '../kit/clear';
import { CRATE, DO, Citizen, newHero, perform, stand, standAt, wear, wrap, type Big, type Hero, type Rows } from './citizen';
import { HandDirector } from './director';
import { DogPack } from './dogs';
import { Gathering } from './gathering';
import { PATH, inPolygon, networkSteps, pathPoint, plantedStrips, type PathPoint, type WalkNetwork } from './network';
import { makePerson } from './people';
import { CrowdRenderer } from './render';
import { signAtlas } from './signs';
import { hypot } from '../cast/puppet/hypot';

const { min, max, abs, sin, cos, exp, floor, PI } = Math;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

interface Tier {
  people: number;
  /** Kept back for gatherings. */
  reserve: number;
  /** At most so many in full detail, and in the middle one before the rest are figures. */
  near: number;
  far: number;
  extras: number;
  dogs: number;
  /** Sight lines checked a frame. */
  rays: number;
  /** How many cast a shadow at most, the nearest first. */
  casters: number;
}

const TIERS: Record<QualityTier, Tier> = {
  low: { people: 64, reserve: 24, near: 6, far: 30, extras: 12, dogs: 3, rays: 3, casters: 36 },
  medium: { people: 84, reserve: 28, near: 8, far: 40, extras: 16, dogs: 4, rays: 4, casters: 48 },
  high: { people: 160, reserve: 40, near: 10, far: 56, extras: 28, dogs: 7, rays: 6, casters: 80 },
  ultra: { people: 320, reserve: 48, near: 20, far: 110, extras: 48, dogs: 12, rays: 9, casters: 150 },
};

/** Beyond this from the hero nobody exists (m). */
const RIM = 112;
/** Toy gravity: people come down a little sooner than they should. */
const GRAVITY = 13;
/** Full detail this near the camera at most; from here on a figure will do; and this near they cast a shadow (m). */
const NEAR = 17;
const FIGURE = 42;
const SHADOW = 46;
/** So many people right here (those further off count for less) are as many as a murmur is made of. */
const PAVEMENT_FULL = 20;

/** The radius of a circle that holds as many as there is room for: a little smaller while there are more, a little wider while there are fewer. */
const breathe = (r: number, n: number, room: number, least: number, most: number): number =>
  n > room ? max(least, r * 0.94) : n < 0.88 * room ? min(most, r * 1.02) : r;

/** What people do when the car goes by: how likely, when nobody knows it, when some do, when everybody does; and how long (s). */
interface Reaction {
  play: GestureName;
  weight: [number, number, number];
  for: [number, number];
  /** Goes with walking on. */
  walking?: boolean;
}
const REACTIONS: Reaction[] = [
  { play: 'none', weight: [3, 1, 0.1], for: [1.6, 3] },
  { play: 'shrug', weight: [0.5, 0.05, 0], for: [1.4, 1.6] },
  { play: 'think', weight: [0.5, 0.1, 0], for: [2, 3] },
  { play: 'point', weight: [0.8, 1.5, 0.6], for: [1.6, 2.6] },
  { play: 'wave', weight: [0.4, 2.4, 1.5], for: [1.8, 3.2], walking: true },
  { play: 'film', weight: [0.4, 1.5, 1.0], for: [3, 5] },
  { play: 'clap', weight: [0, 0.7, 1.1], for: [2, 3.2] },
  { play: 'cheer', weight: [0, 0.6, 2.6], for: [2.4, 4.4] },
  { play: 'jump', weight: [0, 0.3, 1.5], for: [1.84, 3.68] },
  { play: 'holdSign', weight: [0, 0.8, 3.2], for: [3.5, 6] },
  { play: 'dance', weight: [0, 0.06, 0.4], for: [3, 5] },
  { play: 'faint', weight: [0, 0, 0.05], for: [4.6, 5.4] },
];

/** What a mood looks like. */
const MOODS: Record<CrowdMood, GestureName[]> = {
  watch: ['idle', 'idle', 'idle', 'think', 'point', 'idle', 'clap', 'handsOnHips'],
  cheer: ['cheer', 'jump', 'clap', 'cheer', 'wave', 'holdSign', 'cheer'],
  handsUp: ['highFive'],
  panic: ['panic', 'panic', 'panic', 'faint'],
  dance: ['dance'],
  queue: ['idle', 'phone', 'idle', 'handsOnHips', 'idle', 'talk'],
  film: ['film'],
  shy: ['shy'],
  float: ['float'],
};

type Role = 'solo' | 'pair' | 'chat' | 'phone' | 'browse' | 'dog' | 'pram' | 'picnic' | 'busker' | 'jogger';

export class Crowd implements CrowdSystem {
  readonly root: Group;
  people: Citizen[] = [];
  net!: WalkNetwork;
  readonly hero: Hero = newHero();
  readonly rng: Rng;
  readonly director: HandDirector;
  time = 0;
  private tier: Tier;
  private render: CrowdRenderer;
  private readonly signs = signAtlas();
  private rows!: Rows;
  private dogs!: DogPack;
  private density = 1;
  /** The work of setting up, done a little a frame. */
  private setup: Generator<void, void> | null;
  private filled = false;
  private lookDirty = false;
  /** Lines from a camera to what it films, and who has made way for them. */
  private readonly lines = new Set<{ zone: Clear; out: Citizen[] }>();
  private readonly groups = new Set<Gathering>();
  private nearR = NEAR;
  private figureR = FIGURE;
  private shadowR = SHADOW;
  private turn = 0;
  private rayTurn = 0;
  private circles = 0;
  private lastX = 0;
  private lastZ = 0;
  private quality: GameQuality;
  /** Metres of sphere to a metre of chart, where the hero is. */
  private scale = 1;
  private readonly voices = new Map<CueId, number>();

  // Scratch.
  private readonly hit = newRayHit();
  private readonly contact = [newSphereContact()];
  private readonly frame = newFrame();
  private readonly a = { x: 0, y: 0, z: 0 };
  private readonly b = { x: 0, y: 0, z: 0 };
  private readonly at: PathPoint = { x: 0, z: 0, dx: 0, dz: 0 };
  private readonly spot = { x: 0, z: 0, path: -1, s: 0 };
  private readonly ahead = { x: 0, z: 0 };
  private readonly bodies: DynamicBody[] = new Array<DynamicBody>(8);

  constructor(private readonly ctx: LifeContext) {
    this.quality = ctx.quality;
    this.tier = TIERS[ctx.quality.tier];
    this.rng = new Rng(mixSeed(ctx.seed, 0xc12d));
    this.render = this.makeRenderer();
    this.root = this.render.root;
    this.director = new HandDirector(this);
    this.setup = this.steps(true);
  }

  private makeRenderer(old?: CrowdRenderer): CrowdRenderer {
    const t = this.tier;
    return new CrowdRenderer(t.people + t.reserve + t.dogs, t.near, t.extras, t.casters, this.signs, old);
  }

  private *steps(network: boolean): Generator<void, void> {
    if (network) {
      const net = (this.net = yield* networkSteps(this.ctx.layout));
      yield;
      this.director.strips = net.streets.lines.map((l, i) => (l.kind === 'boulevard' ? plantedStrips(net.streets, i, this.ctx.query, this.hit) : []));
      yield;
    }
    const n = this.tier.people + this.tier.reserve;
    const rows = n + this.tier.dogs;
    this.rows = { data: this.render.pose.data, pose: new Float32Array(POSE_SIZE * rows), vel: new Float32Array(POSE_SIZE * rows) };
    this.people = [];
    for (let i = 0; i < n; i++) {
      const c = new Citizen(i, makePerson(mixSeed(this.ctx.seed, 17) % 5000 + i));
      writeLook(this.render.look.data, i, c.person.look);
      restPose(this.rows.pose, i * POSE_SIZE, c.build);
      this.people.push(c);
      if (i % 6 === 5) yield;
    }
    this.dogs = new DogPack(this.tier.dogs, n, this.render.look.data, new Rng(mixSeed(this.ctx.seed, 0xd06)));
    this.lookDirty = true;
  }

  // -------------------------------------------------------------------------------------------
  // The frame

  /** Everybody is made and placed. */
  get ready(): boolean {
    return this.setup === null;
  }

  update(dt: number, focus: LifeFocus): void {
    if (this.setup) {
      const until = performance.now() + 3;
      do {
        if (this.setup.next().done) this.setup = null;
      } while (this.setup && performance.now() < until);
      if (this.setup) return;
    }
    dt = min(dt, 0.1);
    this.time += dt;
    this.follow(focus);
    const h = this.hero;
    // Put somewhere else altogether: so is everybody round it.
    if (hypot(h.x - this.lastX, h.z - this.lastZ) > 45 + h.run * dt * 2) {
      this.filled = false;
      this.director.reset();
    }
    this.lastX = h.x;
    this.lastZ = h.z;
    this.populate();
    this.director.update(dt);
    this.notice();
    for (const g of this.groups) g.update(dt);
    for (const c of this.people) if (c.on) this.step(c, dt);
    this.sight();
    this.draw(dt);
  }

  private follow(f: LifeFocus): void {
    const h = this.hero;
    localToChart(f.position.x, f.position.y, f.position.z, this.a);
    h.x = this.a.x;
    h.y = this.a.y;
    h.z = this.a.z;
    const fr = frameAt(h.x, h.z, this.frame);
    const k = 1 / scaleAt(h.x, h.z);
    this.scale = 1 / k;
    const v = f.velocity;
    h.vx = (v.x * fr.east.x + v.y * fr.east.y + v.z * fr.east.z) * k;
    h.vy = v.x * fr.up.x + v.y * fr.up.y + v.z * fr.up.z;
    h.vz = (v.x * fr.south.x + v.y * fr.south.y + v.z * fr.south.z) * k;
    h.run = hypot(h.vx, h.vz);
    h.speed = f.speed;
    const d = f.heading;
    h.hx = d.x * fr.east.x + d.y * fr.east.y + d.z * fr.east.z;
    h.hz = d.x * fr.south.x + d.y * fr.south.y + d.z * fr.south.z;
    h.altitude = f.altitude;
    h.supported = f.supported;
    h.swinging = f.swinging;
    h.fame = min(1, max(0, f.fame));
    h.night = f.night;
    h.lift = f.lift;
    localToChart(f.camera.x, f.camera.y, f.camera.z, this.a);
    h.camX = this.a.x;
    h.camY = this.a.y;
    h.camZ = this.a.z;
    const c = f.cameraForward;
    h.lookX = c.x * fr.east.x + c.y * fr.east.y + c.z * fr.east.z;
    h.lookY = c.x * fr.up.x + c.y * fr.up.y + c.z * fr.up.z;
    h.lookZ = c.x * fr.south.x + c.y * fr.south.y + c.z * fr.south.z;
    // Shade in a street is darkest at night: the fill that keeps faces readable grows with it.
    const studio = this.render.materials.uniforms.uStudio.value;
    studio.x = lerp(0.55, 1.25, h.night);
    studio.y = lerp(0.85, 1.3, h.night);
  }

  // -------------------------------------------------------------------------------------------
  // Asking about places

  get query(): WorldQuery {
    return this.ctx.query;
  }

  /** Something solid stands at a chart point (a lamp, a tree, a wall). */
  blocked(x: number, z: number, radius: number): boolean {
    return this.ctx.query.collideSphere(chartToLocal(x, 0.95, z, this.a), radius, this.contact) > 0;
  }

  /** The height of the pavement, the road or the grass at a chart point (m above the ground sphere). */
  ground(x: number, z: number): number {
    const c = this.net.streets.clearance(x, z);
    if (c < 0.12) return 0;
    for (const p of this.ctx.layout.parks) if (inPolygon(p, x, z)) return 0.03;
    return 0.15;
  }

  /** The camera is looking that way, and nothing is in between. */
  inSight(x: number, z: number): boolean {
    const h = this.hero;
    const dx = x - h.camX, dy = 1 - h.camY, dz = z - h.camZ;
    const d = hypot(dx, dy, dz);
    if (d > 130) return false;
    if (dx * h.lookX + dy * h.lookY + dz * h.lookZ < 0.42 * d) return false;
    return !this.covered(h.camX, h.camY, h.camZ, x, 1.1, z);
  }

  private covered(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): boolean {
    const a = chartToLocal(x0, y0, z0, this.a);
    const b = chartToLocal(x1, y1, z1, this.b);
    let dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const d = hypot(dx, dy, dz);
    if (d < 1.5) return false;
    b.x = dx / d;
    b.y = dy / d;
    b.z = dz / d;
    return this.ctx.query.raycast(a, b, d - 0.7, this.hit);
  }

  /** Somebody (other than `but`) stands within `r` of a chart point. */
  crowded(x: number, z: number, r: number, but: Citizen | null = null): boolean {
    for (const c of this.people) if (c.on && c !== but && abs(c.x - x) < r && abs(c.z - z) < r) return true;
    return false;
  }

  // -------------------------------------------------------------------------------------------
  // Asking about people

  /** Free to do something else: going about their day. */
  idle(c: Citizen): boolean {
    return (c.do === DO.walk || c.do === DO.stand) && c.group === null && c.big !== 'guitar' && c.gesture !== 'picnic';
  }

  /** Excited, but not too excited to put a hand up instead. */
  keen(c: Citizen): boolean {
    return c.do === DO.react && c.group === null && c.t > 0.5 && c.air <= 0 && c.gesture !== 'faint' && c.gesture !== 'float';
  }

  /** Something other than the hero is driving at a chart point, and will be there within a second or two. */
  oncoming(x: number, z: number): boolean {
    const at = chartToLocal(x, 0.8, z, this.a);
    const n = this.ctx.bodies.near(at, 22, this.bodies);
    for (let i = 0; i < n; i++) {
      const b = this.bodies[i];
      const v = b.velocity;
      const speed = hypot(v.x, v.y, v.z);
      if (speed < 1.5) continue;
      const dx = at.x - b.position.x, dy = at.y - b.position.y, dz = at.z - b.position.z;
      const ahead = (dx * v.x + dy * v.y + dz * v.z) / speed;
      if (ahead < -1 || ahead > speed * 1.8 + b.half.z) continue;
      const d2 = dx * dx + dy * dy + dz * dz - ahead * ahead;
      if (d2 < (b.half.x + 0.8) ** 2) return true;
    }
    return false;
  }

  busyHands(c: Citizen): boolean {
    return heldBy(c.carry) === 'both';
  }

  /** `right`, unless that hand is full and the other is not. */
  freeHand(c: Citizen, right: boolean): boolean {
    const held = heldBy(c.carry);
    return held === 'right' ? false : held === 'left' ? true : right;
  }

  /** Whoever they walked or talked with carries on without them. */
  leaveCompany(c: Citizen): void {
    c.leader = -1;
    c.circle = -1;
    c.mate = -1;
    if (c.big === 'blanket') c.big = null;
  }

  // -------------------------------------------------------------------------------------------
  // Who is where

  private populate(): void {
    const { people } = this;
    const want = Math.round(this.tier.people * this.density);
    if (!this.filled) {
      this.filled = true;
      this.pending.left = 0;
      for (const c of people) if (c.group === null) c.on = false;
      for (let i = 0; i < want; i++) if (people[i].group === null) this.settle(people[i], true);
      return;
    }
    // A quarter of the town a frame.
    this.turn = (this.turn + 1) & 3;
    const h = this.hero;
    let moved = 0;
    for (let i = this.turn; i < people.length; i += 4) {
      const c = people[i];
      if (c.group !== null) continue;
      if (i >= want) {
        // More than there should be: they go home when nobody is looking.
        if (c.on && !c.seen && c.do !== DO.offer) c.on = false;
        continue;
      }
      if (c.on && !this.adrift(c, h)) continue;
      if (moved++ < 5) this.settle(c, false);
    }
  }

  /** Too far away, or well behind a hero in a hurry. */
  private adrift(c: Citizen, h: Hero): boolean {
    if (c.do === DO.offer || c.do === DO.five) return false;
    const dx = c.x - h.x, dz = c.z - h.z;
    const d = hypot(dx, dz);
    if (d > RIM + h.run * 0.4) return true;
    if (h.run < 7 || c.seen) return false;
    return dx * h.vx + dz * h.vz < -34 * h.run;
  }

  private readonly pending = { role: 'solo' as Role, left: 0, of: 0, x: 0, z: 0, path: -1, s: 0, first: -1, circle: 0, facing: 0 };

  /** Give somebody a new place to be, and something to do there. */
  private settle(c: Citizen, first: boolean): void {
    const p = this.pending;
    if (p.left > 0) {
      this.join(c, first);
      return;
    }
    if (!this.findSpot(first)) {
      c.on = first && c.on;
      return;
    }
    const { rng, spot } = this;
    const path = this.net.paths[spot.path];
    const park = path.kind === PATH.park;
    const roll = rng.next();
    p.role = c.person.aid || c.carry === 'whiteCane' ? 'solo'
      : park ? (roll < 0.34 ? 'picnic' : roll < 0.5 ? 'pair' : roll < 0.6 ? 'dog' : roll < 0.7 ? 'jogger' : 'solo')
      : roll < 0.16 ? 'chat' : roll < 0.29 ? 'pair' : roll < 0.35 ? 'phone' : roll < 0.42 ? 'browse' : roll < 0.475 ? 'dog'
      : roll < 0.505 ? 'pram' : roll < 0.525 ? 'jogger' : roll < 0.54 ? 'busker' : 'solo';
    if (p.role === 'busker' && this.anybody('strum', 90)) p.role = 'chat';
    p.of = p.role === 'pair' ? 2 : p.role === 'chat' ? rng.int(2, 3) : p.role === 'picnic' ? rng.int(2, 4) : p.role === 'busker' ? rng.int(4, 6) : 1;
    p.left = p.of;
    p.path = spot.path;
    p.s = spot.s;
    p.x = spot.x;
    p.z = spot.z;
    p.first = c.row;
    p.circle = ++this.circles;
    p.facing = rng.range(-PI, PI);
    this.join(c, first);
  }

  private anybody(gesture: GestureName, within: number): boolean {
    for (const c of this.people) if (c.on && c.gesture === gesture && hypot(c.x - this.spot.x, c.z - this.spot.z) < within) return true;
    return false;
  }

  /** The next member of the little scene being set up. */
  private join(c: Citizen, first: boolean): void {
    const { rng } = this;
    const p = this.pending;
    const i = p.of - p.left;
    p.left--;
    const path = this.net.paths[p.path];
    this.fresh(c);
    pathPoint(path, p.s, this.at);
    const { x, z, dx, dz } = this.at;
    // Left of the path; a footway's buildings are on its street's own side.
    const lx = dz, lz = -dx;
    const inward = path.side || (rng.chance(0.5) ? 1 : -1);
    const back = path.half + 0.45;
    c.path = p.path;
    c.s = p.s;
    let px = x, pz = z, facing = c.heading, y = this.level(path);
    const seat = (off: number, along = 0) => {
      px = x + lx * off + dx * along;
      pz = z + lz * off + dz * along;
    };
    switch (p.role) {
      case 'chat':
      case 'busker': {
        // Round a point near the walls, out of everybody's way.
        const r = p.role === 'chat' ? 0.52 + 0.06 * p.of : i === 0 ? 0 : 2.1;
        const wall = Math.atan2(lx * inward, lz * inward);
        const a = p.role === 'chat' ? p.facing + (i / p.of) * PI * 2 : wall + PI + (i === 0 ? 0 : (i - (p.of) / 2) * 0.62);
        seat(inward * (back - (p.role === 'chat' ? 0.35 : 0.1)));
        px += sin(a) * r;
        pz += cos(a) * r;
        facing = p.role === 'busker' && i === 0 ? wall + PI : a + PI;
        c.circle = p.circle;
        if (p.role === 'busker') {
          if (i === 0) {
            c.big = 'guitar';
            wear(c, this.render.look.data, null);
            this.lookDirty = true;
            c.begin(DO.stand, 'strum', rng.range(60, 90));
          } else c.begin(DO.stand, rng.chance(0.6) ? 'dance' : 'clap', rng.range(14, 40));
        } else c.begin(DO.stand, 'idle', rng.range(12, 40));
        break;
      }
      case 'picnic': {
        // On the grass beside the path.
        const side = p.facing > 0 ? 1 : -1;
        seat(side * (4.4 + abs(p.facing)), 0);
        const a = p.facing + (i / p.of) * PI * 2;
        px += sin(a) * 0.95;
        pz += cos(a) * 0.95;
        facing = a + PI;
        c.circle = p.circle;
        if (i === 0) c.big = 'blanket';
        c.begin(DO.stand, 'picnic', rng.range(60, 200));
        break;
      }
      case 'phone':
      case 'browse': {
        const browse = p.role === 'browse' && path.side !== 0;
        seat(inward * back);
        facing = Math.atan2(lx * inward, lz * inward) + (browse ? 0 : PI + rng.range(-0.8, 0.8));
        if (!browse && !this.busyHands(c)) {
          wear(c, this.render.look.data, 'phone');
          this.lookDirty = true;
        }
        c.begin(DO.stand, browse ? 'browse' : 'phone', rng.range(8, 26));
        break;
      }
      default: {
        c.dir = rng.chance(0.5) ? 1 : -1;
        // Keep to the right; two abreast take the middle.
        const right = -c.dir;
        const kerb = path.side !== 0 && right !== path.side;
        const l = rng.range(0.1, kerb ? max(0.12, path.half - 0.4) : path.half + 0.35);
        c.lane = right * l;
        if (p.role === 'pair') {
          c.lane = right * 0.1 + (i === 0 ? 0.36 : -0.36);
          if (i === 1) {
            const lead = this.people[p.first];
            if (lead.on && lead.do === DO.walk) {
              c.leader = lead.row;
              c.dir = lead.dir;
            }
          }
        }
        if (p.role === 'pram') {
          c.big = 'pram';
          c.lane = right * min(l, path.half - 0.25);
          if (heldBy(c.carry)) {
            wear(c, this.render.look.data, null);
            this.lookDirty = true;
          }
        }
        if (p.role === 'dog') c.dog = this.dogs.give(c);
        seat(c.lane);
        facing = Math.atan2(dx * c.dir, dz * c.dir);
        c.begin(DO.walk, 'idle');
        c.hurry = p.role === 'jogger' ? 3.1 : 0;
        break;
      }
    }
    if (path.kind === PATH.park && p.role !== 'picnic') y = 0.03;
    this.put(c, px, pz, facing, y, !first && this.inSight(px, pz));
    if (c.do === DO.stand && this.blocked(px, pz, 0.22)) {
      // Somebody left a lamp here: move on.
      c.begin(DO.walk, 'idle');
      c.circle = -1;
      c.big = c.person.aid;
    }
  }

  private level(path: { kind: number }): number {
    return path.kind === PATH.park ? 0.03 : 0.15;
  }

  /** As if they had just left the house. */
  private fresh(c: Citizen): void {
    c.leader = c.circle = c.slot = c.mate = -1;
    c.group = null;
    c.big = c.person.aid;
    c.soon = c.air = c.rise = c.spin = c.spinT = c.spinFor = c.leapT = c.joy = c.calm = 0;
    c.heed = c.wantHeed = 0;
    c.vx = c.vz = c.v = 0;
    c.hurry = 0;
    c.raised = false;
    if (c.dog >= 0) this.dogs.free(c.dog);
    c.dog = -1;
    if (c.carry !== c.person.carries) {
      wear(c, this.render.look.data, c.person.carries);
      this.lookDirty = true;
    }
  }

  /** Somebody nobody is looking at, for something that needs doing now. */
  draft(child: boolean): Citizen | null {
    const { people, hero: h } = this;
    const n = Math.round(this.tier.people * this.density);
    if (n < 1) return null;
    const start = this.rng.int(0, n - 1);
    let best: Citizen | null = null;
    let score = -Infinity;
    for (let k = 0; k < n; k++) {
      const c = people[(start + k) % n];
      if (c.group !== null || c.person.aid === 'rollator' || heldBy(c.person.carries) === 'both') continue;
      const dx = c.x - h.x, dz = c.z - h.z;
      const behind = h.run > 3 ? -(dx * h.vx + dz * h.vz) / h.run : hypot(dx, dz) - 40;
      // What they were in the middle of does not matter once nobody can see it.
      if (c.on && (c.seen || c.do === DO.offer || !(this.idle(c) || behind > 22))) continue;
      const s = (c.on ? min(60, behind) : 60) + (child === (c.person.age === 'kid') ? 30 : 0);
      if (c.on && behind < 8 && hypot(dx, dz) < 70) continue;
      if (s > score) {
        score = s;
        best = c;
      }
    }
    if (best) this.fresh(best);
    return best;
  }

  /** Put somebody down at a chart point; `pop` lets them grow out of nothing, for when somebody might be looking. */
  put(c: Citizen, x: number, z: number, heading: number, y: number, pop: boolean): void {
    c.on = true;
    c.x = c.goalX = x;
    c.z = c.goalZ = z;
    c.y = c.goalY = y;
    c.heading = c.facing = wrap(heading);
    c.vx = c.vz = c.v = 0;
    c.pop = pop ? 0 : 1;
    c.popV = 0;
    c.hidden = c.offstage = false;
    c.seen = false;
    c.stale = -1;
    if (c.dog >= 0) this.dogs.bring(c);
  }

  /** A place on a footway or a path in the ring round the hero, mostly the way it is going, and never where one would be seen to appear. */
  private findSpot(first: boolean): boolean {
    const { hero: h, rng, net, spot } = this;
    const inner = first ? 5 : 46;
    for (let i = 0; i < 9; i++) {
      let x: number, z: number;
      const side = rng.chance(0.5) ? 1 : -1;
      // Half of them on the hero's own street; that is where they are seen.
      if (i < 6 && rng.chance(0.55) && this.director.ahead(rng.range(first ? -40 : 46, RIM - 6) * (!first && rng.chance(0.15) ? -1 : 1), side, this.ahead)) {
        x = this.ahead.x;
        z = this.ahead.z;
      } else {
        const way = h.run > 3 ? Math.atan2(h.vx, h.vz) : Math.atan2(h.lookX, h.lookZ);
        // A triangular distribution round the way ahead.
        const a = way + (rng.next() + rng.next() - 1) * PI * (first ? 1 : 0.95);
        const r = Math.sqrt(rng.range(inner * inner, RIM * RIM * 0.9));
        x = h.x + sin(a) * r;
        z = h.z + cos(a) * r;
      }
      const list = net.spots.at(x, z);
      if (!list || list.length === 0) continue;
      const id = list[rng.int(0, list.length - 1)];
      spot.path = net.spots.path[id];
      spot.s = net.spots.s[id];
      const p = pathPoint(net.paths[spot.path], spot.s, this.at);
      const d = hypot(p.x - h.x, p.z - h.z);
      if (d > RIM || d < inner * 0.8) continue;
      if (!first && d < 84 && this.inSight(p.x, p.z)) continue;
      if (this.crowded(p.x, p.z, 2.2)) continue;
      spot.x = p.x;
      spot.z = p.z;
      return true;
    }
    return false;
  }

  // -------------------------------------------------------------------------------------------
  // What people do next

  /** Back to their day, or to the gathering they are part of. */
  carryOn(c: Citizen): void {
    if (c.group !== null) {
      // Back to their place in the gathering, which will find them something to do.
      c.begin(DO.group, 'idle', 0.2);
      return;
    }
    c.wantHeed = 0;
    c.slot = -1;
    c.mate = -1;
    c.raised = false;
    if (c.big === 'crate') c.big = null;
    if (c.carry !== c.person.carries && c.carry !== null) {
      wear(c, this.render.look.data, c.person.carries);
      this.lookDirty = true;
    }
    if (c.circle >= 0 && this.company(c)) {
      c.begin(DO.stand, 'idle', this.rng.range(6, 20));
      return;
    }
    c.circle = -1;
    // The nearest path, from where they stand.
    const list = this.net.spots.at(c.x, c.z);
    let best = -1;
    let d = 144;
    if (list) {
      for (let i = 0; i < list.length; i++) {
        pathPoint(this.net.paths[this.net.spots.path[list[i]]], this.net.spots.s[list[i]], this.at);
        const e = (this.at.x - c.x) ** 2 + (this.at.z - c.z) ** 2;
        if (e < d) {
          d = e;
          best = list[i];
        }
      }
    }
    if (best < 0) {
      if (c.path < 0) {
        c.begin(DO.stand, 'idle', 20);
        return;
      }
    } else {
      c.path = this.net.spots.path[best];
      c.s = this.net.spots.s[best];
      pathPoint(this.net.paths[c.path], c.s, this.at);
      c.dir = sin(c.heading) * this.at.dx + cos(c.heading) * this.at.dz >= 0 ? 1 : -1;
      c.lane = -c.dir * this.rng.range(0.1, max(0.15, this.net.paths[c.path].half - 0.3));
    }
    c.hurry = 0;
    c.begin(DO.walk, 'idle');
  }

  /** Somebody else of their circle is still there. */
  private company(c: Citizen): boolean {
    for (const o of this.people) if (o !== c && o.on && o.circle === c.circle && o.do === DO.stand && hypot(o.x - c.x, o.z - c.z) < 5) return true;
    return false;
  }

  /** (Whoever is near counts for more: a murmur comes from round the corner, not from the end of the street.) */
  busy(center: Vec3, radius: number): number {
    if (this.setup) return 0;
    localToChart(center.x, center.y, center.z, this.a);
    const { x, z } = this.a;
    let n = 0;
    for (const c of this.people) if (c.on) n += max(0, 1 - hypot(c.x - x, c.z - z) / radius);
    return min(1, n / PAVEMENT_FULL);
  }

  react(center: Vec3, radius: number, mood: CrowdMood, seconds: number): void {
    if (this.setup) return;
    localToChart(center.x, center.y, center.z, this.a);
    const { x, y, z } = this.a;
    const list = MOODS[mood];
    // Most often the point is the car itself; then they keep looking at it.
    const car = hypot(x - this.hero.x, z - this.hero.z) < 4;
    for (const c of this.people) {
      if (!c.on || !(this.idle(c) || (c.group === null && (c.do === DO.react || c.do === DO.missed)))) continue;
      const d = hypot(c.x - x, c.z - z);
      if (d > radius) continue;
      // It spreads outwards.
      c.soon = 0.05 + d * 0.018 + this.rng.next() * 0.3;
      c.soonPlay = this.pick(c, list);
      c.soonFor = seconds * this.rng.range(0.75, 1.15);
      if (car) c.watch(1);
      else c.lookTo(x, y + 1, z, 1);
    }
    if (mood === 'cheer') this.say('crowdCheer', center, min(1, radius / 45));
    else if (mood === 'panic') this.say('crowdGasp', center, 1);
  }

  /** One of a mood's gestures: signs only for people who have made one. */
  pick(c: Citizen, list: readonly GestureName[]): GestureName {
    const g = this.rng.pick(list);
    if (c.person.aid && (g === 'jump' || g === 'faint' || g === 'panic')) return 'cheer';
    if (g !== 'holdSign') return g;
    return c.person.sign >= 0 && !c.person.aid ? g : 'cheer';
  }

  /** Turn to what they are looking at and do something about it. */
  private excite(c: Citizen, play: GestureName, seconds: number): void {
    if (play === 'holdSign') {
      wear(c, this.render.look.data, c.k < 0.7 ? 'sign' : 'card');
      this.lookDirty = true;
    } else if (play === 'film') {
      wear(c, this.render.look.data, 'phone');
      this.lookDirty = true;
    }
    c.goalX = c.x;
    c.goalZ = c.z;
    if (!c.fixed) this.eye(c);
    c.facing = c.toward(c.lookX, c.lookZ);
    c.begin(DO.react, play, seconds);
    c.calm = seconds + this.rng.range(6, 13);
    c.wantHeed = 1;
  }

  /** Where the car is, for somebody watching it. */
  private eye(c: Citizen): void {
    c.lookX = this.hero.x;
    c.lookY = this.hero.y + 0.4;
    c.lookZ = this.hero.z;
  }

  /** People see the car coming, and do what people do. A few are asked each frame. */
  private notice(): void {
    const { people, hero: h, rng } = this;
    // Nobody can tell from down here what that dot is.
    if (h.altitude > 90) return;
    const n = people.length;
    const asked = max(6, n >> 4);
    const range = 24 + min(30, h.speed) * 0.7 + (h.altitude > 6 ? 14 : 0);
    for (let k = 0; k < asked; k++) {
      this.asked = (this.asked + 1) % n;
      const c = people[this.asked];
      if (!c.on || c.calm > 0 || c.soon > 0) continue;
      if (!this.idle(c)) {
        // Musicians and picnickers stay where they are, but they do look.
        if (c.do === DO.stand) c.watch(hypot(c.x - h.x, c.z - h.z) < 18 ? 0.8 : 0);
        continue;
      }
      const dx = c.x - h.x, dz = c.z - h.z;
      const d = hypot(dx, dz);
      if (d > range) continue;
      // Once it is well past, the moment is gone.
      if (h.run > 4 && dx * h.vx + dz * h.vz < -6 * h.run) continue;
      c.calm = rng.range(2.5, 5);
      if (rng.next() > lerp(0.5, 0.95, h.fame) * (0.7 + 0.5 * c.person.bold)) continue;
      const up = h.altitude > 8;
      const r = this.choose(c);
      let play = r.play;
      const seconds = rng.range(r.for[0], r.for[1]);
      if (up && (play === 'none' || play === 'shrug' || play === 'think')) play = 'lookUp';
      if (c.person.aid && (play === 'jump' || play === 'faint' || play === 'dance' || play === 'holdSign')) play = 'cheer';
      if (play === 'holdSign' && c.person.sign < 0) play = 'cheer';
      if (play === 'film' && this.busyHands(c)) play = 'wave';
      c.watch(1);
      // An unknown car with arms is worth a bagel.
      if (h.fame < 0.45 && play === 'none' && (c.carry === 'bagel' || c.carry === 'icecream' || c.carry === 'coffee') && d < 20) {
        this.drop(c);
        this.voice('crowdLaugh', c, 0.4);
      }
      if (r.walking && c.do === DO.walk && c.big === null && rng.chance(0.5)) {
        // Waves without breaking step.
        c.play(play);
        c.soon = seconds;
        c.soonPlay = 'idle';
        c.soonFor = 0;
        c.calm = seconds + rng.range(6, 12);
        continue;
      }
      this.excite(c, play, seconds);
      if (play === 'cheer' || play === 'jump') this.voice('crowdCheer', c, 0.35 + 0.4 * h.fame);
      else if (play === 'clap') this.voice('crowdClap', c, 0.5);
      else if (play === 'lookUp' || play === 'faint' || (play === 'none' && h.speed > 12)) this.voice('crowdGasp', c, play === 'faint' ? 0.9 : 0.45);
    }
  }
  private asked = 0;

  private choose(c: Citizen): Reaction {
    const f = this.hero.fame;
    const w = (r: Reaction) => (f < 0.5 ? lerp(r.weight[0], r.weight[1], f * 2) : lerp(r.weight[1], r.weight[2], f * 2 - 1)) * (r.play === 'jump' && c.person.age === 'elder' ? 0.3 : 1);
    let sum = 0;
    for (const r of REACTIONS) sum += w(r);
    let x = this.rng.next() * sum;
    for (const r of REACTIONS) if ((x -= w(r)) <= 0) return r;
    return REACTIONS[0];
  }

  /** What they were holding falls out of their hand. */
  private drop(c: Citizen): void {
    wear(c, this.render.look.data, null);
    this.lookDirty = true;
  }

  // The hands ----------------------------------------------------------------------------------

  /** Nobody took it. */
  missed(c: Citizen): void {
    const { rng } = this;
    c.slot = -1;
    // Somebody near has a hand free as well: they give each other the one the car did not take.
    if (rng.chance(0.5) && c.y < 0.3 && c.big === null) {
      let mate: Citizen | null = null;
      let near = 6;
      for (const o of this.people) {
        if (o === c || !o.on || o.mate >= 0 || o.y > 0.3 || o.big !== null || o.dog >= 0) continue;
        if (!(this.idle(o) || this.keen(o) || (o.do === DO.missed && o.t < 1.6)) || this.busyHands(o)) continue;
        const d = hypot(o.x - c.x, o.z - c.z);
        if (d < near) {
          near = d;
          mate = o;
        }
      }
      if (mate) {
        const o = mate;
        const d = max(0.01, near);
        const ux = (o.x - c.x) / d, uz = (o.z - c.z) / d;
        const mx = (o.x + c.x) / 2, mz = (o.z + c.z) / 2;
        this.leaveCompany(o);
        for (let i = 0; i < 2; i++) {
          const who = i === 0 ? c : o;
          const k = i === 0 ? -1 : 1;
          who.goalX = mx + ux * k * 0.42;
          who.goalZ = mz + uz * k * 0.42;
          who.facing = Math.atan2(-ux * k, -uz * k);
          who.hurry = 2.6;
          who.begin(DO.missed, 'idle', 5);
        }
        c.mate = o.row;
        o.mate = c.row;
        return;
      }
    }
    c.begin(DO.missed, rng.chance(0.62) ? 'leftHanging' : 'hairStroke', 2.7);
    c.goalX = c.x;
    c.goalZ = c.z;
    c.facing = c.heading;
    c.watch(0);
    this.voice('crowdAww', c, 0.5);
  }

  /** The car went another way: a hand up becomes a wave. */
  letDown(c: Citizen): void {
    c.begin(DO.react, this.rng.chance(0.6) ? 'wave' : 'shrug', 1.6);
    c.watch(1);
    c.calm = 5;
  }

  /** It went over their heads. */
  marvel(c: Citizen): void {
    c.slot = -1;
    c.watch(1);
    c.begin(DO.react, this.hero.fame > 0.4 ? 'cheer' : 'lookUp', 2.2);
    c.calm = 6;
  }

  hands(center: Vec3, radius: number, out: HandTarget[]): number {
    let n = 0;
    for (const c of this.people) {
      if (!c.on || !c.raised) continue;
      const dx = c.palm.x - center.x, dy = c.palm.y - center.y, dz = c.palm.z - center.z;
      const d = dx * dx + dy * dy + dz * dz;
      if (d > radius * radius) continue;
      // Insertion into the caller's list, nearest first.
      let i = min(n, out.length - 1);
      if (n >= out.length && dist2(out[i].position, center) <= d) continue;
      while (i > 0 && dist2(out[i - 1].position, center) > d) {
        const a = out[i - 1], b = out[i];
        b.id = a.id;
        b.position.x = a.position.x;
        b.position.y = a.position.y;
        b.position.z = a.position.z;
        i--;
      }
      const o = out[i];
      o.id = c.row + 1;
      o.position.x = c.palm.x;
      o.position.y = c.palm.y;
      o.position.z = c.palm.z;
      if (n < out.length) n++;
    }
    for (let i = 0; i < n; i++) out[i].who = null;
    return n;
  }

  highFive(id: number, dir: Vec3, speed: number): void {
    const c = this.people[id - 1];
    if (!c || !c.on || c.do === DO.five) return;
    const f = frameAt(c.x, c.z, this.frame);
    const dx = dir.x * f.east.x + dir.y * f.east.y + dir.z * f.east.z;
    const dz = dir.x * f.south.x + dir.y * f.south.y + dir.z * f.south.z;
    // Which way the hand takes them round.
    localToChart(c.palm.x, c.palm.y, c.palm.z, this.a);
    const rx = this.a.x - c.x, rz = this.a.z - c.z;
    const torque = rz * dx - rx * dz;
    const way = abs(torque) < 0.02 ? (c.cue.right ? -1 : 1) : Math.sign(torque);
    const turns = speed < 4 ? 0 : speed < 9 ? 1 : speed < 16 ? 2 : speed < 22 ? 3 : 4;
    // They come to rest looking after the car.
    let turn = wrap(Math.atan2(dx, dz) + this.rng.range(-0.3, 0.3) - c.heading);
    if (turn * way < 0) turn += way * PI * 2;
    c.slot = -1;
    c.vx = c.vz = 0;
    c.goalX = c.x;
    c.goalZ = c.z;
    c.leader = -1;
    if (c.big === 'crate') {
      // Off the box, with style.
      c.big = null;
      c.air += CRATE;
      c.y -= CRATE;
      c.goalY = c.y;
    }
    const right = c.cue.right;
    c.begin(DO.five, speed < 4 ? 'jump' : 'whirl', Infinity);
    c.cue.right = right;
    c.spinT = 0;
    c.spinFor = turns === 0 ? 0.7 : 0.55 + turns * 0.27;
    c.spinTurn = turn + way * PI * 2 * turns;
    c.spin = 0;
    c.rise = max(c.rise, min(3.6, 1.7 + speed * 0.085)) * (c.big === 'wheelchair' ? 0.45 : 1);
    c.air = max(c.air, 0.01);
    c.watch(0);
    c.joy = 1;
    this.voice('crowdCheer', c, min(1, 0.45 + speed / 40));
    // News travels down the pavement.
    for (const o of this.people) {
      if (o === c || !o.on || !(this.idle(o) || o.do === DO.react || o.do === DO.missed)) continue;
      const d = hypot(o.x - c.x, o.z - c.z);
      if (d > 10) continue;
      o.soon = 0.12 + d * 0.05 + this.rng.next() * 0.2;
      o.soonPlay = d < 5 && this.rng.chance(0.5) ? 'jump' : this.rng.chance(0.6) ? 'clap' : 'cheer';
      o.soonFor = this.rng.range(1.8, 3);
      o.lookTo(c.x, 1.2, c.z, 1);
    }
  }

  dodge(center: Vec3, velocity: Vec3, radius: number): number {
    if (this.setup) return 0;
    const speed = hypot(velocity.x, velocity.y, velocity.z);
    if (speed < 0.5) return 0;
    localToChart(center.x, center.y, center.z, this.a);
    const cx = this.a.x, cy = this.a.y, cz = this.a.z;
    const f = frameAt(cx, cz, this.frame);
    let vx = velocity.x * f.east.x + velocity.y * f.east.y + velocity.z * f.east.z;
    let vz = velocity.x * f.south.x + velocity.y * f.south.y + velocity.z * f.south.z;
    const v = hypot(vx, vz) || 1;
    vx /= v;
    vz /= v;
    // Called every frame; people further off only look up when it is fast.
    const look = radius + min(4.5, v * 0.26);
    let n = 0;
    for (const c of this.people) {
      if (!c.on || c.do === DO.dodge || c.do === DO.five || c.do === DO.perch) continue;
      const dx = c.x - cx, dz = c.z - cz;
      if (abs(dx) > look || abs(dz) > look || abs(c.y - cy) > 3.2) continue;
      const ahead = dx * vx + dz * vz;
      const aside = dx * vz - dz * vx;
      if (ahead < -0.7 || ahead > look || abs(aside) > (c.do === DO.offer ? 1.0 : 1.5)) continue;
      this.leap(c, vx, vz, ahead / v, aside);
      n++;
    }
    return n;
  }

  /** Out of the way: sideways if there is room and time, straight up if not. */
  private leap(c: Citizen, vx: number, vz: number, inTime: number, aside: number): void {
    const { rng } = this;
    // "aside" grows to the left of the way the car goes, which on the chart is (vz, −vx).
    let side = aside === 0 ? (rng.chance(0.5) ? 1 : -1) : Math.sign(aside);
    const reach = rng.range(1.75, 2.35);
    let go = false;
    if (inTime > 0.1 || abs(aside) > 0.7) {
      for (let i = 0; i < 2 && !go; i++) {
        const x = c.x + vz * side * reach, z = c.z - vx * side * reach;
        if (!this.blocked(x, z, 0.32)) go = true;
        else side = -side;
        if (i === 0 && !go && abs(aside) > 0.5) break;
      }
    }
    if (c.slot >= 0) c.slot = -1;
    this.leaveCompany(c);
    c.begin(DO.dodge, 'leap');
    c.watch(1);
    if (c.big === 'crate') {
      c.big = null;
      c.air += CRATE;
      c.y -= CRATE;
      c.goalY = c.y;
    }
    if (go) {
      c.leapFor = rng.range(0.36, 0.48);
      c.leapX = (vz * side * reach) / c.leapFor;
      c.leapZ = (-vx * side * reach) / c.leapFor;
      c.rise = GRAVITY * c.leapFor * 0.5;
      c.facing = Math.atan2(-vz * side, vx * side);
    } else {
      // Nowhere to go but up: the car goes underneath.
      c.leapFor = 0;
      c.leapX = c.leapZ = 0;
      c.rise = rng.range(6.4, 7.2);
      c.facing = Math.atan2(-vx, -vz);
    }
    c.air = max(c.air, 0.01);
    c.leapT = c.leapFor;
    this.voice('crowdGasp', c, 0.7);
  }

  // -------------------------------------------------------------------------------------------
  // One person, one frame

  private step(c: Citizen, dt: number): void {
    const { hero: h, rng } = this;
    c.t += dt;
    c.cue.t += dt;
    c.cue.clock += dt;
    c.calm -= dt;
    if (c.joy > 0) c.joy -= dt * 0.08;
    if (c.pop < 1 || c.popV !== 0) {
      // Popping up like toast. (In small steps: at one of 86 ms and more the spring throws them further past
      // their size every time, and the street is full of giants in every second frame.)
      const n = max(1, Math.ceil(dt / 0.02));
      const s = dt / n;
      for (let i = 0; i < n; i++) {
        c.popV += ((1 - c.pop) * 190 - c.popV * 15) * s;
        c.pop += c.popV * s;
      }
      if (abs(1 - c.pop) < 0.004 && abs(c.popV) < 0.05) {
        c.pop = 1;
        c.popV = 0;
      }
    }
    if (c.soon > 0 && (c.soon -= dt) <= 0) {
      // The end of a wave in passing, unless they have been called to the kerb since: that hand stays up.
      if (c.soonFor <= 0) {
        if (c.do === DO.walk) c.play('idle');
      } else if (this.idle(c) || c.do === DO.react || c.do === DO.missed) this.excite(c, c.soonPlay, c.soonFor);
    }
    if (c.wantHeed > 0 && !c.fixed) this.eye(c);
    let hurry = c.hurry;
    switch (c.do) {
      case DO.walk:
        hurry = this.stroll(c, dt);
        break;
      case DO.stand:
        this.loiter(c);
        break;
      case DO.offer:
        this.offer(c, dt);
        break;
      case DO.five:
        this.spin(c, dt);
        break;
      case DO.missed:
        if (c.mate >= 0) this.pat(c);
        else if (c.t > c.until) this.carryOn(c);
        break;
      case DO.react: {
        const to = c.toward(c.lookX, c.lookZ);
        if (hypot(c.lookX - c.x, c.lookZ - c.z) > 1.2) c.facing = to;
        if (c.t > c.until && c.air <= 0) this.carryOn(c);
        break;
      }
      case DO.dodge:
        if (c.leapT > 0) {
          const s = min(dt, c.leapT);
          c.x += c.leapX * s;
          c.z += c.leapZ * s;
          c.leapT -= dt;
        }
        c.goalX = c.x;
        c.goalZ = c.z;
        c.cue.k = c.rise > 0 ? 0.5 * (1 - c.rise / 7) : 0.5 + 0.3 * min(1, -c.rise / 3);
        if (c.air <= 0 && c.t > 0.2) {
          c.goalY = this.ground(c.x, c.z);
          this.excite(c, h.fame > 0.5 && rng.chance(0.5) ? 'cheer' : rng.chance(0.65) ? 'phew' : 'dizzy', rng.range(1.3, 2));
          c.facing = c.toward(h.x, h.z);
          if (rng.chance(0.3)) this.voice('crowdLaugh', c, 0.5);
        }
        break;
      case DO.group:
      case DO.perch:
        break;
    }
    c.heed += (c.wantHeed - c.heed) * (1 - exp(-dt * 7));
    this.move(c, hurry, dt);
    this.fly(c, dt);
  }

  /** Off the ground and back: hops, leaps, and the Moon. */
  private fly(c: Citizen, dt: number): void {
    const lift = this.hero.lift;
    // The pull has let go of the world: so does it of everybody who was not asked to float.
    if (lift < 0.1 && c.gesture === 'float' && c.do !== DO.group && c.do !== DO.react) c.play('idle');
    if (lift > 0.02 || c.gesture === 'float') {
      // The Moon's pull, or a dream of it: up to a few metres, bobbing.
      const k = max(lift, c.gesture === 'float' ? 0.75 : 0);
      const want = k * k * (0.5 + 2.6 * c.k) * (1 + 0.25 * sin(this.time * 0.9 + c.k * 20)) + (k > 0.15 ? 0.12 : 0) * abs(sin(this.time * 2.2 + c.k * 9)) * k;
      c.rise += ((want - c.air) * 3.2 - c.rise * 2.4) * dt;
      c.air = max(0, c.air + c.rise * dt);
      if (lift > 0.3 && (this.idle(c) || c.do === DO.react) && c.gesture !== 'float') c.play('float');
      return;
    }
    if (c.air > 0 || c.rise > 0) {
      c.rise -= GRAVITY * dt;
      c.air += c.rise * dt;
      if (c.air <= 0) {
        c.air = 0;
        c.rise = 0;
      }
    }
  }

  /** Along the network. Returns the speed they are going at. */
  private stroll(c: Citizen, dt: number): number {
    const { net, rng, hero: h } = this;
    let pace = c.hurry > 0 ? c.hurry : c.person.pace * (1 + 0.25 * max(0, c.joy));
    if (c.big === 'pram' || c.person.aid) pace = min(pace, 1.15);
    const lead = c.leader >= 0 ? this.people[c.leader] : null;
    if (lead) {
      if (!lead.on || lead.do !== DO.walk || hypot(lead.x - c.x, lead.z - c.z) > 6) {
        c.leader = -1;
        // One stopped, so does the other.
        if (lead.on && lead.do !== DO.walk) {
          this.stop(c, 'idle', rng.range(2, 5));
          return 0;
        }
      } else {
        c.path = lead.path;
        c.s = lead.s;
        c.dir = lead.dir;
        pace = lead.person.pace;
        // They talk as they go, in turns.
        const mine = (floor(this.time * 0.33 + lead.k * 5) & 1) === 0;
        c.play(mine ? 'gab' : 'idle');
        if (heldBy(lead.carry) !== 'both') lead.play(mine ? 'idle' : 'gab');
        c.lookTo(lead.x, 1.2, lead.z, 0.55);
        lead.lookTo(c.x, 1.2, c.z, 0.55);
      }
    }
    let p = net.paths[c.path];
    if (!p) {
      this.carryOn(c);
      return 0;
    }
    if (c.leader < 0) {
      const before = c.s;
      c.s += (c.dir * pace * dt) / this.scale;
      // Over the road, now and then.
      if (p.portals.length > 0 && c.big !== 'blanket') {
        for (const q of p.portals) {
          if ((q.s - before) * (q.s - c.s) > 0 || q.s === before) continue;
          if (rng.next() > 0.36) continue;
          const cross = net.paths[q.path];
          if (cross.kind === PATH.crossing && this.unsafe(cross.x[0], cross.z[0], cross.x[1], cross.z[1])) {
            if (rng.chance(0.5)) continue;
            c.s = before;
            this.stop(c, 'idle', rng.range(1.5, 3));
            c.facing = Math.atan2(cross.x[1] - cross.x[0], cross.z[1] - cross.z[0]) + (q.end === 1 ? PI : 0);
            return 0;
          }
          c.path = q.path;
          c.dir = q.end === 0 ? 1 : -1;
          c.s = q.end === 0 ? 0 : cross.length;
          c.lane = -c.dir * rng.range(0, min(0.7, cross.half));
          p = cross;
          break;
        }
      }
      if (c.s < 0 || c.s > p.length) {
        const end = c.s < 0 ? 0 : 1;
        const links = p.links[end];
        if (links.length === 0) {
          c.dir = -c.dir;
          c.s = max(0, min(p.length, c.s));
        } else {
          const l = links.length === 1 ? links[0] : rng.pick(links);
          const next = net.paths[l.path];
          const side = abs(c.lane);
          c.path = l.path;
          c.s = l.end === 2 ? l.s : l.end === 0 ? 0 : next.length;
          c.dir = l.end === 2 ? (rng.chance(0.5) ? 1 : -1) : l.end === 0 ? 1 : -1;
          c.lane = -c.dir * min(p.kind === PATH.crossing ? rng.range(0.1, 0.9) : side, next.half);
          p = next;
        }
      }
      // A reason to stop: a phone, a window, a thought.
      if (c.hurry === 0 && c.big === null && c.gesture === 'idle' && p.kind === PATH.footway && rng.next() < dt * 0.018) {
        this.stop(c, rng.chance(0.5) && !heldBy(c.carry) ? 'phone' : rng.chance(0.4) ? 'think' : 'idle', rng.range(3, 9));
        return 0;
      }
    }
    pathPoint(p, c.s, this.at);
    c.goalX = this.at.x + this.at.dz * c.lane;
    c.goalZ = this.at.z - this.at.dx * c.lane;
    c.facing = Math.atan2(this.at.dx * c.dir, this.at.dz * c.dir);
    if (p.kind === PATH.crossing) {
      // Down one kerb and up the other.
      const in_ = min(c.s, p.length - c.s);
      const street = net.streets.walk[p.street] / 2;
      c.goalY = 0.15 * (1 - min(1, max(0, (in_ - street) / 0.45)));
      if (this.unsafe(c.x, c.z, this.at.x, this.at.z)) pace = max(pace, 3);
    } else c.goalY = this.level(p);
    // Do not walk into the car.
    if (h.altitude < 2 && h.run < 3) {
      const dx = h.x - c.x, dz = h.z - c.z;
      const d = hypot(dx, dz);
      if (d < 2.6 && dx * (c.goalX - c.x) + dz * (c.goalZ - c.z) > 0) {
        c.lane += (dx * this.at.dz - dz * this.at.dx > 0 ? -1 : 1) * dt * 2.5;
      }
    }
    return pace * 1.5;
  }

  /** Stop and do something for a while. */
  private stop(c: Citizen, play: GestureName, seconds: number): void {
    c.goalX = c.x;
    c.goalZ = c.z;
    c.facing = c.heading;
    if (play === 'phone' && c.carry !== 'phone') {
      wear(c, this.render.look.data, 'phone');
      this.lookDirty = true;
    }
    c.begin(DO.stand, play, seconds);
  }

  /** Something is coming along the road between two points. */
  private unsafe(x0: number, z0: number, x1: number, z1: number): boolean {
    const h = this.hero;
    if (h.run < 3 || h.altitude > 6) return false;
    const dx = (x0 + x1) / 2 - h.x, dz = (z0 + z1) / 2 - h.z;
    const d = hypot(dx, dz);
    return d < h.run * 2.2 && dx * h.vx + dz * h.vz > 0.8 * d * h.run;
  }

  /** Standing about: whose turn it is to talk, when it is time to go. */
  private loiter(c: Citizen): void {
    if (c.circle >= 0 && c.gesture !== 'strum' && c.gesture !== 'dance' && c.gesture !== 'clap' && c.gesture !== 'picnic') {
      const turn = floor(this.time * 0.36 + c.circle * 1.7) % 3;
      const mine = (c.row + c.circle) % 3 === turn;
      const other = ((c.row + c.circle) % 3) + 1 === turn;
      c.play(mine ? 'talk' : other && c.k > 0.7 ? 'cheer' : c.k > 0.45 ? 'idle' : 'handsOnHips');
    }
    if (c.t > c.until && c.calm < 100) {
      if (c.big === 'guitar' || c.gesture === 'picnic') {
        c.until += 30;
        return;
      }
      c.circle = -1;
      this.carryOn(c);
    }
  }

  /** At the kerb, hand up, following the car with their whole body. */
  private offer(c: Citizen, dt: number): void {
    const h = this.hero;
    const dx = h.x - c.x, dz = h.z - c.z;
    const d = hypot(dx, dz);
    c.wantHeed = 1;
    // Turned to the car as it comes, but never so far round that the hand is not over the road.
    const to = Math.atan2(dx, dz);
    if (c.slot >= 0) {
      const road = this.director.roadOf(c.slot);
      c.facing = road + max(-0.7, min(0.7, wrap(to - road)));
    } else c.facing = to;
    // Leaning out as it comes.
    const lean = d < 15 ? 1 - d / 15 : 0;
    c.cue.k += (lean - c.cue.k) * min(1, dt * 6);
    c.raised = c.t > 0.34 && hypot(c.goalX - c.x, c.goalZ - c.z) < 1.4 && c.pop > 0.9;
    if (c.t > c.until) {
      c.raised = false;
      this.letDown(c);
    }
  }

  /** Met. Round and round, then wonder, then somebody has to be told. */
  private spin(c: Citizen, dt: number): void {
    const { rng } = this;
    if (c.spinFor > 0) {
      c.spinT += dt;
      const u = min(1, c.spinT / c.spinFor);
      const left = 1 - u;
      c.spin = c.spinTurn * (1 - left ** 2.1);
      c.cue.k = left ** 0.7;
      if (u >= 1) {
        c.heading = c.facing = wrap(c.heading + c.spinTurn);
        const dizzy = abs(c.spinTurn) > 15;
        c.spin = 0;
        c.spinFor = 0;
        c.t = 0;
        const right = c.cue.right;
        c.play(dizzy ? 'dizzy' : 'awe');
        c.cue.right = right;
        c.until = dizzy ? 1 : 2.4;
      }
      return;
    }
    if (c.t < c.until) return;
    const right = c.cue.right;
    if (c.gesture === 'dizzy') {
      c.play('awe');
      c.cue.right = right;
      c.t = 0;
      c.until = 2.3;
    } else if (c.gesture === 'awe') {
      // "Did you see that? Did you SEE that?"
      let mate: Citizen | null = null;
      let near = 5.5;
      for (const o of this.people) {
        const d = hypot(o.x - c.x, o.z - c.z);
        if (o !== c && o.on && d < near && (this.idle(o) || o.do === DO.react || o.do === DO.missed)) {
          near = d;
          mate = o;
        }
      }
      c.t = 0;
      c.until = 2.2;
      if (mate) {
        c.lookTo(mate.x, 1.2, mate.z, 1);
        c.facing = c.toward(mate.x, mate.z);
        c.play('tell');
        c.cue.right = right;
        mate.lookTo(c.x, 1.2, c.z, 1);
        this.excite(mate, rng.chance(0.5) ? 'clap' : 'cheer', 2.4);
      } else {
        c.watch(1);
        c.play(rng.chance(0.5) ? 'jump' : 'cheer');
      }
    } else {
      c.calm = rng.range(8, 14);
      this.carryOn(c);
    }
  }

  /** Two people whose hands nobody took find each other's. */
  private pat(c: Citizen): void {
    const o = this.people[c.mate];
    if (!o || !o.on || o.do !== DO.missed || o.mate !== c.row || c.t > c.until) {
      this.carryOn(c);
      return;
    }
    c.lookTo(o.x, 1.2, o.z, 1);
    const here = hypot(c.goalX - c.x, c.goalZ - c.z) < 0.16;
    const there = hypot(o.goalX - o.x, o.goalZ - o.z) < 0.16;
    if (c.gesture === 'idle') {
      if (here && there) {
        c.play('patFive');
        c.cue.right = this.freeHand(c, true);
        c.until = c.t + 1.5;
        if (c.row < o.row) this.voice('crowdClap', c, 0.3);
      }
    } else if (c.t > c.until - 0.1) this.carryOn(c);
  }

  /** Towards the goal, as fast as they are willing, turning the way they go. */
  private move(c: Citizen, hurry: number, dt: number): void {
    const gx = c.goalX - c.x, gz = c.goalZ - c.z;
    const d = hypot(gx, gz);
    const want = d < 0.02 ? 0 : min(hurry || 1.2, d * 3.4) / d;
    const k = 1 - exp(-dt * 9);
    c.vx += (gx * want - c.vx) * k;
    c.vz += (gz * want - c.vz) * k;
    if (c.do === DO.five || c.do === DO.dodge) c.vx = c.vz = 0;
    c.x += c.vx * dt;
    c.z += c.vz * dt;
    c.v = hypot(c.vx, c.vz) * this.scale;
    if (c.v < 0.04) c.v = 0;
    const b = c.v / c.build.scale;
    c.phase += (b / stride(b)) * dt;
    if (c.phase > 1000) c.phase -= 1000;
    c.y += (c.goalY - c.y) * (1 - exp(-dt * 13));
    if (c.do !== DO.five) {
      const to = c.v > 0.45 && c.do !== DO.dodge ? Math.atan2(c.vx, c.vz) : c.facing;
      c.heading = wrap(c.heading + wrap(to - c.heading) * (1 - exp(-dt * (c.v > 0.45 ? 8 : 6.5))));
    }
    // Nobody stands in the car: it nudges them along.
    const h = this.hero;
    if (h.altitude < 2.5 && c.air < 0.6 && c.do !== DO.dodge && c.do !== DO.five) {
      const dx = c.x - h.x, dz = c.z - h.z;
      const e = hypot(dx, dz);
      if (e < 1.35 && e > 1e-3) {
        const push = min(1.35 - e, 3 * dt);
        c.x += (dx / e) * push;
        c.z += (dz / e) * push;
      }
    }
  }

  // -------------------------------------------------------------------------------------------
  // Scenes

  setDensity(density: number): void {
    this.density = min(1, max(0, density));
  }

  gather(o: { center: Vec3; count: number; radius: number; inner?: number; along?: Vec3; focus: Vec3; mood: CrowdMood }): CrowdGroup {
    const g = new Gathering(this, o);
    this.groups.add(g);
    return g;
  }

  /** Whoever stands there is not in the picture until it is a different one. */
  vacate(a: Vec3, b: Vec3, radius: number): () => void {
    // They live on the map, so the line is laid on it too.
    const from = localToChart(a.x, a.y, a.z, { x: 0, y: 0, z: 0 });
    const zone = new Clear(from, localToChart(b.x, b.y, b.z, { x: 0, y: 0, z: 0 }), radius / scaleAt(from.x, from.z));
    const line = { zone, out: [] as Citizen[] };
    this.lines.add(line);
    this.standAside(this.people);
    return () => {
      this.lines.delete(line);
      for (const c of line.out.splice(0)) c.held--;
    };
  }

  /** Out of every line that is kept clear, whoever of these stands in one: also those who have only just come. */
  standAside(people: readonly Citizen[]): void {
    const chest = { x: 0, y: 0, z: 0 };
    for (const { zone, out } of this.lines) {
      for (const c of people) {
        if (!c.on || out.includes(c)) continue;
        chest.x = c.x;
        chest.y = c.y + c.air + 1.1 * c.build.scale;
        chest.z = c.z;
        if (!zone.holds(chest)) continue;
        c.held++;
        c.offstage = true;
        out.push(c);
      }
    }
  }

  /** The gathering has gone home. */
  dissolve(g: Gathering): void {
    this.groups.delete(g);
  }

  /** People for a gathering: the reserve first, then whoever is least missed. */
  enlist(n: number, x: number, z: number, out: Citizen[]): void {
    const { people } = this;
    const from = this.tier.people;
    for (let i = from; i < people.length && out.length < n; i++) {
      const c = people[i];
      if (c.group !== null || c.on) continue;
      this.fresh(c);
      out.push(c);
    }
    if (out.length >= n) return;
    const rest: Citizen[] = [];
    for (let i = 0; i < from; i++) if (people[i].group === null && (!people[i].on || this.idle(people[i])) && people[i].big === people[i].person.aid) rest.push(people[i]);
    const cost = (c: Citizen) => (c.on && c.seen ? 1000 : 0) - hypot(c.x - x, c.z - z);
    rest.sort((a, b) => cost(a) - cost(b));
    for (let i = 0; i < rest.length && out.length < n; i++) {
      this.fresh(rest[i]);
      out.push(rest[i]);
    }
  }

  /** The gestures of a mood, for gatherings. */
  moods(m: CrowdMood): readonly GestureName[] {
    return MOODS[m];
  }

  /** Give somebody in a gathering the thing their gesture needs. */
  equip(c: Citizen, play: GestureName): void {
    const thing = play === 'holdSign' ? (c.k < 0.7 ? 'sign' : 'card') : play === 'film' || play === 'phone' ? 'phone' : c.carry === 'sign' || c.carry === 'card' || c.carry === 'phone' ? (heldBy(c.person.carries) ? null : c.person.carries) : c.carry;
    if (thing === c.carry) return;
    wear(c, this.render.look.data, thing);
    this.lookDirty = true;
  }

  // -------------------------------------------------------------------------------------------
  // Voices

  private say(cue: CueId, position: Vec3, strength: number): void {
    const last = this.voices.get(cue) ?? -99;
    const gap = cue === 'crowdCheer' ? 1.1 : cue === 'crowdGasp' ? 1.4 : cue === 'crowdClap' ? 2 : 3.5;
    if (this.time - last < gap) return;
    this.voices.set(cue, this.time);
    this.ctx.emit({ type: 'cue', cue, position: { x: position.x, y: position.y, z: position.z }, strength });
  }

  voice(cue: CueId, c: Citizen, strength: number): void {
    this.say(cue, chartToLocal(c.x, 1.3, c.z, this.b), strength);
  }

  onEvent(e: GameEvent): void {
    if (this.setup) return;
    const h = this.hero;
    if (e.type === 'respawned') this.director.reset();
    else if (e.type === 'fame') this.cheerAll(40, 3);
    else if ((e.type === 'trickTurn' && e.turns >= 2) || (e.type === 'landed' && e.impact > 16)) {
      chartToLocal(h.x, h.y, h.z, this.b);
      this.say(e.type === 'landed' ? 'crowdGasp' : 'crowdCheer', this.b, 0.6);
    } else if (e.type === 'waterEnter' || e.type === 'stumble') {
      chartToLocal(h.x, h.y, h.z, this.b);
      this.say('crowdLaugh', this.b, 0.5);
    } else if (e.type === 'lineReleased' && e.perfect && h.altitude > 5) this.cheerAll(26, 1.8);
  }

  private cheerAll(radius: number, seconds: number): void {
    const h = this.hero;
    const at = chartToLocal(h.x, 0, h.z, { x: 0, y: 0, z: 0 });
    this.react(at, radius, 'cheer', seconds);
  }

  // -------------------------------------------------------------------------------------------
  // Drawing

  /** Who is behind a wall: a few sight lines a frame, from where the camera is and from where it will be. */
  private sight(): void {
    const { people, hero: h } = this;
    const n = people.length;
    let rays = this.tier.rays;
    for (let k = 0; k < n && rays > 0; k++) {
      this.rayTurn = (this.rayTurn + 1) % n;
      const c = people[this.rayTurn];
      if (!c.on || !c.inView) continue;
      rays--;
      const lead = c.blockedFor > 0 ? 0.45 : 0;
      const cov = this.covered(h.camX + h.vx * lead, h.camY + h.vy * lead, h.camZ + h.vz * lead, c.x, c.y + c.air + 1.05, c.z);
      if (!cov) c.blockedFor = 0;
      else if (c.blockedFor < 3) c.blockedFor++;
      c.hidden = c.blockedFor >= 2;
    }
  }

  private draw(dt: number): void {
    const { people, hero: h, render } = this;
    const { zoom } = render.materials;
    render.begin();
    let near = 0, far = 0, casters = 0;
    for (const c of people) {
      if (!c.on) continue;
      const dx = c.x - h.camX, dy = c.y + c.air + 0.8 - h.camY, dz = c.z - h.camZ;
      const d = hypot(dx, dy, dz);
      c.distance = d;
      // As far away as they look: the story and the photographs are taken with longer lenses than one drives with.
      const looks = d / zoom;
      c.inView = d < 5 || (dx * h.lookX + dy * h.lookY + dz * h.lookZ > 0.4 * d && looks < 135);
      // Behind a wall one is not drawn; behind the camera one may still cast a shadow into the picture.
      const seen = c.inView && !c.hidden;
      c.seen = seen;
      if (c.offstage) {
        if (c.held > 0 || c.inView) {
          c.stale = -1;
          continue;
        }
        c.offstage = false;
      }
      const wait = c.stale;
      c.stale = wait < 0 ? -1 : wait + dt;
      if (!seen && d > 13 && !(c.raised || c.do === DO.offer)) {
        continue;
      }
      // The nearer, the more often; whoever is being met, always.
      const busy = c.do === DO.offer || c.do === DO.five || c.do === DO.dodge;
      const every = looks < 24 || (busy && looks < 60) ? 0 : looks < 55 ? 0.03 : 0.048;
      if (wait < 0 || c.stale > every) {
        const lamp = c.do === DO.offer ? h.night : 0;
        c.lamp = wait < 0 ? lamp : c.lamp + (lamp - c.lamp) * min(1, c.stale * (lamp > c.lamp ? 5 : 1.6));
        perform(c, wait < 0 ? 0 : min(0.12, c.stale), this.rows, wait < 0);
        c.stale = 0;
      }
      if (seen) {
        const lod = looks < this.nearR ? 0 : looks < this.figureR ? 1 : 2;
        if (lod === 0) near++;
        else if (lod === 1) far++;
        render.person(c.row, lod);
        if (c.big && c.pop > 0.1) render.extra(c.row, BIG[c.big]);
      }
      if ((seen ? looks : d) < this.shadowR) {
        casters++;
        render.cast(c.row);
      }
      if (looks < 70 && seen) {
        // A soft patch under the feet, smaller and fainter the higher they are.
        standAt(c.x, c.y + 0.02, c.z, 0, 1);
        const up = min(1, c.air * 0.6);
        const base = c.big === 'crate' ? 0.02 : 0;
        render.blob(stand.x - stand.ux * base, stand.y - stand.uy * base, stand.z - stand.uz * base, (0.33 + 0.12 * up) * c.build.scale * c.pop * (c.big === 'wheelchair' || c.big === 'pram' ? 1.4 : 1), 0.5 * (1 - 0.8 * up) * (1 - looks / 74));
      }
    }
    this.nearR = breathe(this.nearR, near, this.tier.near, 3, NEAR);
    this.figureR = breathe(this.figureR, far, this.tier.far, 12, FIGURE);
    this.shadowR = breathe(this.shadowR, casters, this.tier.casters, 12, SHADOW);
    this.dogs.update(dt, this, this.rows.data, render);
    render.end();
    if (this.lookDirty) {
      this.lookDirty = false;
      render.look.texture.needsUpdate = true;
    }
  }

  // -------------------------------------------------------------------------------------------

  setQuality(q: GameQuality): void {
    if (q.tier === this.quality.tier) return;
    this.quality = q;
    this.tier = TIERS[q.tier];
    // Another size of town: everybody anew, on the same programs, over the next few frames.
    for (const g of [...this.groups]) g.lost();
    this.render = this.makeRenderer(this.render);
    this.director.reset();
    this.people = [];
    this.filled = false;
    this.setup = this.steps(!this.net);
  }

  /** What the crowd costs now, for the budget. */
  stats(): { on: number; seen: number; triangles: number; hands: number } {
    let on = 0, seen = 0, hands = 0;
    for (const c of this.people) {
      if (!c.on) continue;
      on++;
      if (c.seen) seen++;
      if (c.raised) hands++;
    }
    return { on, seen, triangles: this.render.triangles, hands };
  }

  dispose(): void {
    this.render.dispose();
    this.signs.dispose();
    this.root.removeFromParent();
  }
}

const BIG: Record<Big, number> = {
  pram: styleId('extra', 'pram'), wheelchair: styleId('extra', 'wheelchair'), rollator: styleId('extra', 'rollator'),
  crate: styleId('extra', 'crate'), guitar: styleId('extra', 'guitar'), blanket: styleId('extra', 'blanket'),
};

function dist2(a: Vec3, b: Vec3): number {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
}
