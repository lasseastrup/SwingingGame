/**
 * The car's continuous layers (DESIGN §3.10, §13.1), driven every frame by the listener state:
 *
 * - **Engine**: a small, buzzy kart engine. Two loops (a putt-putt and a buzz, `synth/motor.ts`)
 *   play at the same firing frequency and cross-fade by revs, through a low-pass that opens with
 *   revs and load. On the ground the revs follow the speed and the throttle; in the air the engine
 *   revs freely (quicker, lighter, a little quieter) on the throttle it left the ground with, which
 *   fades, so a long swing settles into a calm whine. Held flat out it sinks a few dB over some
 *   seconds, the way the ear tunes out a drone, and comes back the moment anything changes.
 * - **Roar**: the mini-turbo's flame while a boost lasts, and the engine spun past its redline.
 * - **Tyres**: a scrub and a squeal while the car slides, panned to the outside of the turn.
 * - **Sparks**: a crackle while a drift has charge, denser and brighter blue → orange → purple.
 *
 * Another engine from the catalogue (`setEngine`: a kazoo, a purr) is one loop that takes the petrol
 * pair's place under the same revs.
 *
 * `CarModel` works out every level, rate and cutoff from the listener (pure, allocation-free,
 * tested in Node); `CarLayers` owns the nodes and moves their parameters through `SmoothParam`,
 * so a frame costs a few comparisons and at most a handful of automation events. Everything is
 * scaled by the scene's level: silent in the menu, paused or on the results.
 */
import type { EngineId } from '../contracts/cosmetics';
import type { AudioListenerState } from '../contracts/systems';
import { Rng } from '../core/rng';
import { CAR_MIX, ENGINE_LOOPS, dbToGain, smoothstep } from './mix';
import { SmoothParam } from './params';
import type { SoundBank } from './synth/bank';
import { kRate } from './synth/kit';

/** Firing frequency (Hz) at idle and at the redline; a boost spins the engine 15% of the way past. */
export const IDLE_HZ = 32;
export const REDLINE_HZ = 170;
/** The cross-fade from the putt-putt loop to the buzz loop runs between these firing frequencies. */
const BLEND_FROM = 52;
const BLEND_TO = 95;
/** Ground speed the engine reaches its redline at (m/s): the car's top speed with the stick. */
export const TOP_SPEED = 21;

/** Spark crackle per drift level (none, blue, orange, purple): level, playback rate, low-pass. */
const SPARK_GAIN = [0, 0.6, 0.8, 1];
const SPARK_RATE = [1, 1, 1.12, 1.25];
const SPARK_CUTOFF = [3800, 3800, 6000, 10000];

function approach(x: number, target: number, dt: number, tc: number): number {
  return x + (target - x) * (1 - Math.exp(-dt / tc));
}

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

export type CarLayer = keyof typeof CAR_MIX;

/** What the car's layers should do this frame, from the listener. Pure state and arithmetic. */
export class CarModel {
  /** Each layer's gain at its loudest (from `CAR_MIX`; the studio zeroes some to solo the others). */
  readonly levels: Record<CarLayer, number> = {
    engine: dbToGain(CAR_MIX.engine),
    roar: dbToGain(CAR_MIX.roar),
    scrub: dbToGain(CAR_MIX.scrub),
    squeal: dbToGain(CAR_MIX.squeal),
    sparks: dbToGain(CAR_MIX.sparks),
  };

  // State, smoothed over frames.
  /** 0 idle … 1 redline; a boost takes it to 1.15. */
  rpm = 0;
  /** How hard the engine works: the throttle against the road. */
  load = 0;
  /** Wheels on the road, smoothed (0 airborne … 1 grounded). */
  ground = 0;
  /** The throttle while on the ground; off it, what is left of it as the engine free-revs. */
  held = 0;
  /** The boost's roar, 0–1. */
  boost = 0;
  /** |drift| on the ground, smoothed. */
  slide = 0;
  /** 0–1: how long the engine has droned flat out (it sinks a little). */
  cruise = 0;
  /** The spark shower, 0–1, and the last charged level (its colour stays as it fades). */
  spark = 0;
  sparkLevel = 1;

  // Outputs.
  /** Firing frequency (Hz): the engine's pitch. */
  engineHz = IDLE_HZ;
  /** Share of the buzz loop against the putt-putt loop, 0–1 (an equal-power fade). */
  blend = 0;
  engineGain = 0;
  engineCutoff = 600;
  roarGain = 0;
  roarRate = 1;
  scrubGain = 0;
  scrubRate = 1;
  squealGain = 0;
  squealRate = 1;
  /** −1…1: the tyres' side (the outside of the turn). */
  tyrePan = 0;
  sparkGain = 0;
  sparkRate = 1;
  sparkCutoff = SPARK_CUTOFF[1];

  /**
   * Advance by `dt` seconds with the listener `s`. `level` is the scene's: 1 in play, 0 in the
   * menu, paused and on the results (every gain follows it).
   */
  step(dt: number, s: AudioListenerState, level: number): void {
    if (!(dt > 0)) dt = 0;
    const speed = s.speed > 0 ? s.speed : 0;
    const throttle = clamp(s.throttle || 0, 0, 1);
    const drift = clamp(s.drift || 0, -1, 1);
    const grounded = s.grounded ? 1 : 0;

    this.ground = approach(this.ground, grounded, dt, 0.06);
    const g = this.ground;
    // On the ground the held throttle is the throttle; in the air it eases down to a calm level.
    if (grounded) this.held = approach(this.held, throttle, dt, 0.08);
    else if (this.held > 0.3) this.held = approach(this.held, 0.3, dt, 2.5);
    // The boost's roar holds while it lasts and fades over its last 0.3 s.
    const boostWant = clamp((s.boost || 0) / 0.3, 0, 1);
    this.boost = approach(this.boost, boostWant, dt, boostWant > this.boost ? 0.03 : 0.12);
    const slideWant = grounded ? Math.abs(drift) : 0;
    this.slide = approach(this.slide, slideWant, dt, slideWant > this.slide ? 0.03 : 0.09);

    // Revs: tied to the wheels on the ground (a kart has no gears), plus what the throttle adds,
    // most of it at a standstill; free in the air.
    const v = Math.min(speed / TOP_SPEED, 1.45);
    const onGround = 0.05 + 0.78 * Math.pow(v, 0.9) + 0.2 * throttle * (1 - 0.6 * Math.min(v, 1)) + 0.05 * this.slide;
    const inAir = 0.15 + 0.6 * this.held;
    const rpmWant = Math.min(1, inAir + (onGround - inAir) * g) + 0.15 * this.boost;
    const rising = rpmWant > this.rpm;
    const tc = rising ? 0.12 + 0.13 * g : 0.5 - 0.15 * g;
    this.rpm = approach(this.rpm, rpmWant, dt, tc);
    this.load = approach(this.load, g * (0.25 + 0.75 * throttle) + 0.5 * this.boost, dt, 0.1);
    const steady = this.rpm > 0.55 && this.boost < 0.1 && this.slide < 0.1 && g > 0.5;
    this.cruise = approach(this.cruise, steady ? 1 : 0, dt, steady ? 6 : 0.6);

    const rpm = this.rpm;
    this.engineHz = IDLE_HZ * Math.pow(REDLINE_HZ / IDLE_HZ, rpm);
    this.blend = clamp(Math.log(this.engineHz / BLEND_FROM) / Math.log(BLEND_TO / BLEND_FROM), 0, 1);
    const bright = clamp(0.3 + 0.35 * rpm + 0.3 * this.load * Math.min(rpm, 1) + 0.25 * this.boost - 0.15 * this.cruise, 0, 1.15);
    this.engineCutoff = 380 * Math.pow(12, bright);
    const lv = this.levels;
    this.engineGain =
      lv.engine *
      (0.55 + 0.3 * Math.min(this.load, 1) + 0.15 * Math.min(rpm, 1)) *
      (0.7 + 0.3 * g) *
      (1 - 0.3 * this.cruise) *
      (1 + 0.3 * this.boost) *
      level;

    this.roarGain = lv.roar * this.boost * (0.75 + 0.25 * Math.min(rpm, 1)) * level;
    this.roarRate = 0.8 + 0.3 * rpm;

    // The tyres: a scrub from the first moment of a slide, the squeal swelling as it deepens.
    const along = smoothstep(4, 11, speed);
    const sl = this.slide;
    const vs = Math.min(speed / TOP_SPEED, 1.4);
    this.scrubGain = lv.scrub * smoothstep(0, 0.3, sl) * (0.7 + 0.3 * sl) * along * level;
    this.scrubRate = 0.8 + 0.3 * vs;
    this.squealGain = lv.squeal * smoothstep(0.05, 0.3, sl) * (0.4 + 0.6 * smoothstep(0.3, 0.95, sl)) * along * level;
    this.squealRate = 0.94 + 0.1 * sl + 0.05 * vs;
    // A drift round a left turn (drift > 0) swings the tail out to the right: the tyres sing there.
    this.tyrePan = 0.25 * drift;

    const lvl = s.driftLevel > 0 ? Math.min(3, Math.round(s.driftLevel)) : 0;
    if (lvl > 0) this.sparkLevel = lvl;
    const sparkWant = lvl > 0 && sl > 0.05 ? 1 : 0;
    this.spark = approach(this.spark, sparkWant, dt, sparkWant > this.spark ? 0.02 : 0.1);
    this.sparkGain = lv.sparks * this.spark * SPARK_GAIN[this.sparkLevel] * level;
    this.sparkRate = SPARK_RATE[this.sparkLevel];
    this.sparkCutoff = SPARK_CUTOFF[this.sparkLevel];
  }
}

interface Graph {
  lowRate: SmoothParam;
  highRate: SmoothParam;
  lowGain: SmoothParam;
  highGain: SmoothParam;
  engineGain: SmoothParam;
  engineCutoff: SmoothParam;
  roarGain: SmoothParam;
  roarRate: SmoothParam;
  scrubGain: SmoothParam;
  scrubRate: SmoothParam;
  squealGain: SmoothParam;
  squealRate: SmoothParam;
  tyrePan: SmoothParam | null;
  sparkGain: SmoothParam;
  sparkRate: SmoothParam;
  sparkCutoff: SmoothParam;
  lowHz: number;
  highHz: number;
}

/** An engine that is not petrol. */
interface Novelty {
  src: AudioBufferSourceNode;
  out: GainNode;
  gain: SmoothParam;
  rate: SmoothParam;
  cutoff: SmoothParam;
  kind: Exclude<EngineId, 'petrol'>;
}

/** The car's nodes: six looping sources, three filters, a panner and their gains, made once. */
export class CarLayers {
  readonly model = new CarModel();
  private graph: Graph | null = null;
  private novelty: Novelty | null = null;
  private readonly rng: Rng;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly dest: AudioNode,
    private readonly bank: SoundBank,
    seed: number,
  ) {
    this.rng = new Rng(seed ^ 0xca7);
    this.attach();
  }

  /** Build the layers once the bank's car loops exist. Cheap when there is nothing new. */
  attach(): void {
    const c = this.bank.car;
    if (this.graph || !c) return;
    const ctx = this.ctx;
    const gain = (dest: AudioNode): GainNode => {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(dest);
      return g;
    };
    const filter = (type: BiquadFilterType, freq: number, q: number, dest: AudioNode): BiquadFilterNode => {
      const f = kRate(ctx.createBiquadFilter());
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      f.connect(dest);
      return f;
    };
    // Gains and rates glide over a few tens of milliseconds between frames; new targets only when
    // they moved enough to hear (a rate's 0.3% is 5 cents).
    const level = (p: AudioParam): SmoothParam => new SmoothParam(p, 0.05, 0.03, 0.01, 0.0002);
    const rate = (p: AudioParam): SmoothParam => new SmoothParam(p, 0.05, 0.03, 0.003, 0.0005);
    // The engine's two loops must keep exactly the same firing frequency (a difference would beat):
    // relative steps only, and the buzz loop moves whenever the putt-putt loop does.
    const engineRate = (p: AudioParam): SmoothParam => new SmoothParam(p, 0.05, 0.03, 0.003, 0);
    const cutoff = (p: AudioParam): SmoothParam => new SmoothParam(p, 0.06, 0.04, 0.02, 1);

    const engineOut = gain(this.dest);
    const engineLp = filter('lowpass', 600, 0.75, engineOut);
    const lowOut = gain(engineLp);
    const highOut = gain(engineLp);
    const lowSrc = this.source(c.engineLow, lowOut);
    const highSrc = this.source(c.engineHigh, highOut);

    const roarOut = gain(this.dest);
    const roarSrc = this.source(c.roar, roarOut);

    let tyreBus: AudioNode = this.dest;
    let pan: StereoPannerNode | null = null;
    if (typeof ctx.createStereoPanner === 'function') {
      pan = ctx.createStereoPanner();
      pan.connect(this.dest);
      tyreBus = pan;
    }
    const scrubOut = gain(tyreBus);
    const scrubSrc = this.source(c.scrub, scrubOut);
    const squealOut = gain(tyreBus);
    const squealSrc = this.source(c.squeal, squealOut);

    const sparkOut = gain(this.dest);
    const sparkLp = filter('lowpass', SPARK_CUTOFF[1], 0.6, sparkOut);
    const sparkSrc = this.source(c.sparks, sparkLp);

    this.graph = {
      lowRate: engineRate(lowSrc.playbackRate),
      highRate: engineRate(highSrc.playbackRate),
      lowGain: level(lowOut.gain),
      highGain: level(highOut.gain),
      engineGain: level(engineOut.gain),
      engineCutoff: cutoff(engineLp.frequency),
      roarGain: level(roarOut.gain),
      roarRate: rate(roarSrc.playbackRate),
      scrubGain: new SmoothParam(scrubOut.gain, 0.03, 0.02, 0.01, 0.0002),
      scrubRate: rate(scrubSrc.playbackRate),
      squealGain: new SmoothParam(squealOut.gain, 0.03, 0.02, 0.01, 0.0002),
      squealRate: rate(squealSrc.playbackRate),
      tyrePan: pan ? new SmoothParam(pan.pan, 0.1, 0.05, 0, 0.02) : null,
      sparkGain: new SmoothParam(sparkOut.gain, 0.03, 0.02, 0.01, 0.0002),
      sparkRate: rate(sparkSrc.playbackRate),
      sparkCutoff: cutoff(sparkLp.frequency),
      lowHz: c.engineLowHz,
      highHz: c.engineHighHz,
    };
  }

  /** Which engine it has: null (or no loop yet) is petrol. */
  setEngine(kind: EngineId, loop: AudioBuffer | null, now: number): void {
    if ((this.novelty?.kind ?? 'petrol') === kind) return;
    const old = this.novelty;
    if (old) {
      old.out.gain.cancelScheduledValues(now);
      old.out.gain.setTargetAtTime(0, now, 0.05);
      old.src.stop(now + 0.4);
      this.novelty = null;
    }
    if (kind !== 'petrol' && loop) {
      const ctx = this.ctx;
      const out = ctx.createGain();
      out.gain.value = 0;
      out.connect(this.dest);
      const lp = kRate(ctx.createBiquadFilter());
      lp.type = 'lowpass';
      lp.frequency.value = 2000;
      lp.Q.value = 0.5;
      lp.connect(out);
      const src = this.source(loop, lp);
      this.novelty = {
        src,
        out,
        kind,
        gain: new SmoothParam(out.gain, 0.05, 0.03, 0.01, 0.0002),
        rate: new SmoothParam(src.playbackRate, 0.05, 0.03, 0.003, 0.0005),
        cutoff: new SmoothParam(lp.frequency, 0.06, 0.04, 0.02, 1),
      };
    }
  }

  /**
   * @param level the scene's car level: 1 in play, 0 elsewhere
   * @param clock the system's own clock (s)
   */
  update(dt: number, s: AudioListenerState, now: number, clock: number, level: number): void {
    const m = this.model;
    m.step(dt, s, level);
    const g = this.graph;
    if (!g) return;
    if (g.lowRate.set(m.engineHz / g.lowHz, now, clock)) g.highRate.set(m.engineHz / g.highHz, now, clock, true);
    const a = m.blend * Math.PI * 0.5;
    g.lowGain.set(Math.cos(a), now, clock);
    g.highGain.set(Math.sin(a), now, clock);
    // The petrol pair keeps turning under another engine, unheard: it may be wanted back.
    g.engineGain.set(this.novelty ? 0 : m.engineGain, now, clock);
    g.engineCutoff.set(m.engineCutoff, now, clock);
    const other = this.novelty;
    if (other) {
      const e = ENGINE_LOOPS[other.kind];
      other.rate.set(e.from * Math.pow(e.to / e.from, m.rpm), now, clock);
      other.gain.set(m.engineGain * dbToGain(e.gainDb), now, clock);
      other.cutoff.set(Math.min(16000, m.engineCutoff * e.open), now, clock);
    }
    g.roarGain.set(m.roarGain, now, clock);
    g.roarRate.set(m.roarRate, now, clock);
    g.scrubGain.set(m.scrubGain, now, clock);
    g.scrubRate.set(m.scrubRate, now, clock);
    g.squealGain.set(m.squealGain, now, clock);
    g.squealRate.set(m.squealRate, now, clock);
    g.tyrePan?.set(m.tyrePan, now, clock);
    g.sparkGain.set(m.sparkGain, now, clock);
    g.sparkRate.set(m.sparkRate, now, clock);
    g.sparkCutoff.set(m.sparkCutoff, now, clock);
  }

  private source(buf: AudioBuffer, dest: AudioNode): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(dest);
    src.start(this.ctx.currentTime, this.rng.range(0, buf.duration));
    return src;
  }
}
