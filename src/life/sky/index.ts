/**
 * The sky's traffic (contracts/life.ts, VISION §6): the blimp, which is polite and always turning
 * left, four hot-air balloons, pigeons and gulls.
 *
 * Who does what:
 * - `flight.ts` how the blimp and the balloons fly and give, and the solids the simulation stands on
 *   and swings from; `birds.ts` everything with feathers.
 * - `ticker.ts` the running text on the blimp's sides and who gets to speak, `lines.ts` its material,
 *   `reporter.ts` what it says about the news, `font.ts` how that is spelt in bulbs.
 * - `models.ts` and `art.ts` what they look like.
 *
 * All of it is two draw calls: the toys, and the text. Building it is spread over the frames after its
 * creation; the first update finishes what is left.
 */
import { Color, Group, type BufferGeometry } from 'three';
import type { DynamicBody, LifeContext, LifeFocus, SkyLifeSystem } from '../../contracts/life';
import type { GameEvent } from '../../contracts/game';
import type { Vec3 } from '../../contracts/world';
import { mixSeed, mulberry32 } from '../../core/rng';
import type { GameQuality } from '../../render/quality';
import { GROUND_RADIUS } from '../../world/chart';
import { Atlas } from '../kit/atlas';
import { Later } from '../kit/slices';
import { LOOK, ToyBatch } from '../kit/toyBatch';
import { toyShared } from '../kit/toyMaterial';
import { townOf } from '../town';
import { armsGeometry } from '../traffic/models/index';
import { paintSkyAtlas } from './art';
import { BIRD_SLOTS, Birds } from './birds';
import { Balloon, Blimp, insideOf, layCourse, moor, type Touch } from './flight';
import { BALLOON, BLIMP, balloonGeometry, birdGeometry, buildBlimp, flameGeometry } from './models';
import { Reporter } from './reporter';
import { Speaker, Ticker } from './ticker';

/** Batch slots: the blimp, its arms, whoever lives on its lawn, the balloons and their flames, the birds. */
const BLIMP_AT = 0;
const ARMS_AT = 1;
const LODGER_AT = 2;
const BALLOONS_AT = 3;
const FLAMES_AT = BALLOONS_AT + BALLOON.kinds;
const BIRDS_AT = FLAMES_AT + BALLOON.kinds;
const INSTANCES = BIRDS_AT + BIRD_SLOTS;

/** From this fame on the blimp has arms too. */
const FAMOUS = 0.85;
/** The gnome's coat. */
const COAT = 0x35577d;
/** Where the lodger stands on the lawn: left, up, forward (m). */
const LODGER: Readonly<Vec3> = { x: 1.9, y: BLIMP.deck.top, z: 5.4 };

const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);

export class CitySky implements SkyLifeSystem {
  readonly root = new Group();
  readonly batch: ToyBatch;
  readonly later = new Later();
  readonly ship: Blimp;
  readonly balloons: Balloon[] = [];
  readonly birds: Birds;
  readonly ticker = new Ticker();
  readonly speaker: Speaker;
  private readonly reporter: Reporter;
  private readonly atlas: Atlas;
  private shapes = { blimp: -1, arms: -1, flame: -1, pigeon: -1 };
  private built = false;
  private time = 0;
  /** The blimp's arms: how far out they are, and how fast they are coming. */
  private arms = 0;
  private armsV = 0;
  /** Which way the lodger looks (rad, from the nose towards the left). */
  private gaze = 2;
  /** The hero, as of the last frame: some news does not say where it happened. */
  private readonly hero = { x: 0, y: 0, z: 0 };

  constructor(private readonly ctx: LifeContext) {
    this.root.name = 'sky';
    // The blimp is there from the start for whoever asks for it; where it flies is worked out below.
    this.ship = new Blimp(ctx.bodies, { x: 0, z: 0, r: 130, y: 172 }, ctx.seed, (how, speed, at) => this.touched('blimp', how, speed, at));
    this.atlas = new Atlas(1024, 'sky');
    this.batch = new ToyBatch('sky', { instances: INSTANCES, vertices: 47000, indices: 173000, atlas: this.atlas.texture, mid: 16, far: 45, shadow: 60, smallest: 0.0032, ground: GROUND_RADIUS - 2 });
    this.birds = new Birds(ctx, this.batch, BIRDS_AT);
    this.speaker = new Speaker(this.ticker, mulberry32(mixSeed(ctx.seed, 0x5a71)));
    this.reporter = new Reporter(this.speaker);
    this.root.add(this.batch, this.ticker.mesh);
    this.setQuality(ctx.quality);
    this.later.add(this.build());
  }

  get blimp(): DynamicBody {
    return this.ship.body;
  }

  /** Everything that takes time, a few milliseconds at a time. */
  private *build(): Generator<void> {
    const { layout, seed, query, bodies } = this.ctx;
    const { batch } = this;
    this.ship.course = yield* layCourse(query);
    const homes = yield* moor(layout, query, seed);
    homes.forEach((home, kind) => this.balloons.push(new Balloon(bodies, home, kind, seed, (how, speed, at) => this.touched('balloon', how, speed, at))));
    const shape = function* (make: (detail: number) => BufferGeometry, reach = 1): Generator<void, number> {
      const versions = [];
      for (const d of [0, 1, 2]) {
        versions.push(make(d));
        yield;
      }
      return batch.addShape(versions, reach);
    };
    const hulls = [];
    for (const d of [0, 1, 2]) hulls.push(yield* buildBlimp(d));
    this.shapes.blimp = batch.addShape(hulls, 6);
    yield;
    this.shapes.arms = yield* shape(armsGeometry, 6);
    this.shapes.flame = yield* shape(flameGeometry, 3.5);
    const silks: number[] = [];
    for (let kind = 0; kind < homes.length; kind++) silks.push(yield* shape((d) => balloonGeometry(d, kind), 3.5));
    const birds = {
      sitting: yield* shape((d) => birdGeometry('pigeon', d)),
      flying: yield* shape((d) => birdGeometry('pigeonFlying', d)),
      gull: yield* shape((d) => birdGeometry('gull', d), 1.6),
      feather: yield* shape((d) => birdGeometry('feather', d)),
    };
    this.shapes.pigeon = birds.sitting;
    const town = yield* townOf(layout, seed);
    this.birds.dress(birds, town.ground);

    batch.show(BLIMP_AT, this.shapes.blimp);
    batch.show(LODGER_AT, birds.sitting);
    this.paint(BLIMP_AT, COAT);
    this.paint(ARMS_AT, 0xffffff);
    this.paint(LODGER_AT, 0x8d9aa9);
    for (let i = 0; i < homes.length; i++) {
      this.paint(BALLOONS_AT + i, 0xffffff);
      this.paint(FLAMES_AT + i, 0xffffff);
      batch.show(BALLOONS_AT + i, silks[i]);
    }
    yield* paintSkyAtlas(this.atlas);
    this.atlas.done();
    this.built = true;
  }

  private paint(slot: number, hex: number): void {
    const k = slot * LOOK.size;
    new Color(hex).toArray(this.batch.look, k);
    this.batch.look[k + LOOK.livery] = this.batch.look[k + LOOK.plate] = -1;
  }

  // -------------------------------------------------------------------------------------------
  // The frame

  update(dt: number, focus: LifeFocus): void {
    if (!this.built) this.later.finish();
    dt = Math.min(dt, 0.1);
    this.time += dt;
    toyShared.night.value = focus.night;
    const { batch, ship, hero } = this;
    hero.x = focus.position.x;
    hero.y = focus.position.y;
    hero.z = focus.position.z;

    ship.update(dt, focus);
    ship.draw(batch, BLIMP_AT, focus.night);
    ship.matrix(this.ticker.mesh.matrix);
    this.ticker.mesh.matrixWorldNeedsUpdate = true;
    this.reporter.update(dt);
    if (this.reporter.amazed) {
      this.reporter.amazed = false;
      ship.startle(2.4);
    }
    this.speaker.update(dt, focus.night);
    this.wave(dt, focus);
    this.lodge(dt, focus);

    for (let i = 0; i < this.balloons.length; i++) {
      this.balloons[i].update(dt, focus);
      this.balloons[i].draw(batch, BALLOONS_AT + i, FLAMES_AT + i, this.shapes.flame);
    }
    this.birds.update(dt, focus);
    batch.commit();
  }

  /** When everybody has arms, so has the blimp: foam ones, off its shoulders. */
  private wave(dt: number, focus: LifeFocus): void {
    const out = focus.fame > FAMOUS ? 1 : 0;
    // They pop.
    this.armsV += ((out - this.arms) * 90 - this.armsV * 9) * dt;
    this.arms = Math.max(0, this.arms + this.armsV * dt);
    if (out === 0 && this.arms < 0.02) {
      this.batch.show(ARMS_AT, -1);
      return;
    }
    this.batch.show(ARMS_AT, this.shapes.arms);
    const { p, l, u, f } = this.ship.pose;
    const s = 6.6 * this.arms;
    // The sleeves start at (±0.74, 1.08) of the model: inside the hull, between the eyes and the lawn.
    const y = 3.2 - 1.08 * s, z = 11.5;
    this.batch.place(ARMS_AT, p.x + u.x * y + f.x * z, p.y + u.y * y + f.y * z, p.z + u.z * y + f.z * z, l.x, l.y, l.z, u.x, u.y, u.z, f.x, f.y, f.z, s);
    const k = ARMS_AT * LOOK.size;
    this.batch.look[k + LOOK.limb] = (this.time * 3.1) % (Math.PI * 200);
    this.batch.look[k + LOOK.wave] = 0.85;
  }

  /** A pigeon lives on the lawn. It has seen cars before. */
  private lodge(dt: number, focus: LifeFocus): void {
    const { p, l, u, f } = this.ship.pose;
    const at = insideOf(this.ship, focus.position);
    const x = at.x - LODGER.x, z = at.z - LODGER.z;
    const seen = x * x + z * z + (at.y - LODGER.y) ** 2 < 20 * 20;
    const to = seen ? Math.atan2(x, z) : 0.6 + 1.9 * Math.sin(Math.floor(this.time * 0.4) * 2.4);
    let by = (to - this.gaze) % (Math.PI * 2);
    if (by > Math.PI) by -= Math.PI * 2;
    if (by < -Math.PI) by += Math.PI * 2;
    this.gaze += by * Math.min(1, dt * 12);
    const c = Math.cos(this.gaze), s = Math.sin(this.gaze);
    const { x: ax, y: ay, z: az } = LODGER;
    this.batch.place(
      LODGER_AT,
      p.x + l.x * ax + u.x * ay + f.x * az, p.y + l.y * ax + u.y * ay + f.y * az, p.z + l.z * ax + u.z * ay + f.z * az,
      l.x * c - f.x * s, l.y * c - f.y * s, l.z * c - f.z * s,
      u.x, u.y, u.z,
      f.x * c + l.x * s, f.y * c + l.y * s, f.z * c + l.z * s,
      1.35,
    );
    const t = this.time % 5.3;
    this.batch.look[LODGER_AT * LOOK.size + LOOK.lid] = !seen && t < 0.9 ? 0.21 * (1 - Math.cos((t / 0.3) * Math.PI * 2)) : 0;
  }

  // -------------------------------------------------------------------------------------------
  // What happens to it

  private touched(vehicle: 'blimp' | 'balloon', how: Touch, speed: number, at: Readonly<Vec3>): void {
    const position = { x: at.x, y: at.y, z: at.z };
    this.ctx.emit({ type: 'vehicleHit', vehicle, position, speed, how });
    // What it lands on is mostly air.
    if (how === 'land' && speed > 3) this.ctx.emit({ type: 'cue', cue: 'boing', position: { ...position }, strength: clamp(speed / 22, 0.25, 1) });
    this.reporter.touched(vehicle, how);
  }

  onEvent(e: GameEvent): void {
    this.reporter.onEvent(e);
    switch (e.type) {
      case 'propHit':
        this.birds.alarm(e.position, 7, e.speed);
        break;
      case 'vehicleHit':
        if (e.vehicle !== 'blimp' && e.vehicle !== 'balloon') this.birds.alarm(e.position, 11, e.speed);
        break;
      case 'slap':
        this.birds.alarm(e.position, 9, 8);
        break;
      case 'landed':
        if (e.impact > 9) this.birds.alarm(this.hero, 8 + e.impact * 0.6, e.impact);
        break;
      case 'cue':
        if (e.cue === 'honk' && e.position) this.birds.alarm(e.position, 10, 6);
        break;
      default:
    }
  }

  blimpText(text: string, seconds?: number): void {
    this.speaker.tell(text, seconds);
  }

  setQuality(q: GameQuality): void {
    const small = q.tier === 'low' || q.tier === 'medium';
    this.batch.mid = small ? 10 : q.tier === 'ultra' ? 20 : 16;
    this.batch.far = small ? 30 : q.tier === 'ultra' ? 56 : 45;
    this.batch.shadow = small ? 34 : 60;
    this.birds.setTier(q.tier);
  }

  dispose(): void {
    this.later.cancel();
    this.root.removeFromParent();
    this.ship.dispose();
    for (const b of this.balloons) b.dispose();
    this.batch.dispose();
    this.ticker.dispose();
    this.atlas.dispose();
  }
}

export function createSkyLife(ctx: LifeContext): SkyLifeSystem {
  return new CitySky(ctx);
}
