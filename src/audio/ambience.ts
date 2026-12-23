/**
 * The continuous layers (DESIGN §13.1), driven every frame by the listener state:
 *
 * - **Wind**: stereo noise, louder and brighter with speed, brighter still in a dive, with a
 *   whistle and gusts near walls (`wallProximity`), a slow turbulence, and a burst on near misses.
 * - **High wind** above the rooftops: two resonant bands that wander, by altitude.
 * - **City**: hum and distant traffic in the streets, fading with altitude, quieter at night; people
 *   talking, as many as are about (`crowd`; the loop is the cast's own pavement lines, all at once).
 * - **The Moon's pull** (`lift`): the wind starts to sing, on the notes of the music's tonic.
 * - **Nature**: birds by day near the ground, crickets at night.
 *
 * Loops start as soon as their buffers exist; update() only moves gains and filters (through
 * `SmoothParam`, so it allocates nothing) and occasionally starts a bird.
 */
import type { AudioListenerState } from '../contracts/systems';
import { Rng } from '../core/rng';
import { AMBIENCE_MIX, dbToGain, smoothstep } from './mix';
import { SmoothParam } from './params';
import { SfxPlayer } from './sfxplayer';
import type { SoundBank } from './synth/bank';
import { kRate } from './synth/kit';

interface Wind {
  gain: SmoothParam;
  lp: SmoothParam;
  whistle: SmoothParam;
  whistleFreq: SmoothParam;
  gust: GainNode;
}

export class AmbienceLayers {
  private wind: Wind | null = null;
  private high: SmoothParam | null = null;
  private hum: SmoothParam | null = null;
  private traffic: SmoothParam | null = null;
  private crickets: SmoothParam | null = null;
  private murmur: SmoothParam | null = null;
  private hollow: SmoothParam | null = null;
  private readonly birds: SfxPlayer;
  private birdTimer = 2;
  private readonly rng: Rng;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly dest: AudioNode,
    private readonly bank: SoundBank,
    seed: number,
  ) {
    this.rng = new Rng(seed);
    this.birds = new SfxPlayer(ctx, dest, null, 4, 3);
    this.attach();
  }

  /** Start any loop whose buffer has appeared since the last call. Cheap when nothing is new. */
  attach(): void {
    const b = this.bank;
    if (!this.wind && b.windL && b.windR) this.buildWind(b.windL, b.windR);
    if (!this.hum && b.cityHum) this.hum = this.loop(b.cityHum, 1, 0.6);
    if (!this.traffic && b.traffic) this.traffic = this.loop(b.traffic, 1, 0.6);
    if (!this.crickets && b.crickets) this.crickets = this.loop(b.crickets, 1, 0.8);
  }

  /** The street's voices: one loop heard twice, at two speeds, so that it never lines up with itself. */
  setMurmur(buf: AudioBuffer): void {
    if (this.murmur) return;
    const ctx = this.ctx;
    const g = ctx.createGain();
    g.gain.value = 0;
    g.connect(this.dest);
    for (const [rate, offset, side] of [
      [1, 0, -0.6],
      [0.957, buf.duration / 2, 0.6],
    ] as const) {
      const src = this.source(buf, rate, offset);
      if (typeof ctx.createStereoPanner === 'function') {
        const p = ctx.createStereoPanner();
        p.pan.value = side;
        src.connect(p);
        p.connect(g);
      } else src.connect(g);
    }
    this.murmur = new SmoothParam(g.gain, 0.5, 0.1, 0.03, 0.0002);
  }

  /**
   * @param level the scene's ambience level, 0 (menu) … 1 (play)
   * @param clock the system's own clock (s)
   */
  update(dt: number, s: AudioListenerState, now: number, clock: number, level: number): void {
    const speed = s.speed > 0 ? Math.min(s.speed, 70) : 0;
    const alt = s.altitude > 0 ? s.altitude : 0;
    const prox = s.wallProximity > 0 ? Math.min(1, s.wallProximity) : 0;
    const day = smoothstep(-0.25, 0.35, s.daylight);
    const street = 1 - smoothstep(20, 120, alt);
    const w = this.wind;
    if (w) {
      // Rises steeply with speed (quiet when jogging, a roar at top speed), capped past 58 m/s.
      let g = Math.pow(Math.min(speed / 45, 1.3), 1.4);
      if (s.diving) g *= 1.2;
      g *= 1 + 0.6 * prox;
      w.gain.set(g * dbToGain(AMBIENCE_MIX.wind) * level, now, clock);
      w.lp.set(320 + speed * 62 * (s.diving ? 1.15 : 1), now, clock);
      w.whistle.set(10 * prox, now, clock);
      w.whistleFreq.set(1500 + speed * 18, now, clock);
    }
    this.high?.set(smoothstep(35, 140, alt) * (0.55 + 0.45 * Math.min(1, speed / 30)) * dbToGain(AMBIENCE_MIX.highWind) * level, now, clock);
    this.hum?.set((0.35 + 0.65 * street) * (0.6 + 0.4 * day) * dbToGain(AMBIENCE_MIX.cityHum) * level, now, clock);
    // Without a report of who is about, the street is as busy as it always was.
    const cars = s.traffic === undefined ? 1 : 0.35 + 1.1 * Math.min(1, Math.max(0, s.traffic));
    const people = Math.min(1, Math.max(0, s.crowd ?? 0));
    const lift = Math.min(1, Math.max(0, s.lift ?? 0));
    const here = 1 - 0.75 * lift;
    this.traffic?.set(street * (0.3 + 0.7 * day) * cars * here * dbToGain(AMBIENCE_MIX.traffic) * level, now, clock);
    this.murmur?.set(Math.pow(people, 0.7) * (1 - smoothstep(6, 60, alt)) * here * dbToGain(AMBIENCE_MIX.murmur) * level, now, clock);
    this.hollow?.set(lift * dbToGain(AMBIENCE_MIX.hollow) * level, now, clock);
    this.crickets?.set((1 - day) * (1 - smoothstep(8, 40, alt)) * dbToGain(AMBIENCE_MIX.crickets) * level, now, clock);

    // Birds by day near the ground: a random call every few seconds.
    this.birdTimer -= dt;
    if (this.birdTimer <= 0) {
      const rate = 0.32 * day * (1 - smoothstep(10, 50, alt)) * level;
      if (rate > 0.01 && this.bank.birds.length > 0) {
        const b = this.bank.birds[Math.floor(this.rng.next() * this.bank.birds.length)];
        const gain = dbToGain(AMBIENCE_MIX.birds) * (0.45 + 0.55 * this.rng.next()) * day;
        this.birds.play(0, b, now, now + 0.01, gain, this.rng.range(-0.8, 0.8), this.rng.range(0.94, 1.06), 0, 1, 3);
      }
      this.birdTimer = rate > 0.01 ? Math.min(12, Math.max(0.7, -Math.log(1 - this.rng.next()) / rate)) : 1;
    }
  }

  /** A gust in the wind: a near miss, a slingshot. `strength` 0–1. */
  gust(strength: number, now: number): void {
    const g = this.wind?.gust.gain;
    if (!g) return;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(1 + 1.4 * strength, now, 0.03);
    g.setTargetAtTime(1, now + 0.22, 0.25);
  }

  private buildWind(l: AudioBuffer, r: AudioBuffer): void {
    const ctx = this.ctx;
    const merger = ctx.createChannelMerger(2);
    // Slightly different rates, so the two loops never line up into an audible repeat.
    this.source(l, 1, 0).connect(merger, 0, 0);
    this.source(r, 0.97, 1.3).connect(merger, 0, 1);
    const hp = kRate(ctx.createBiquadFilter());
    hp.type = 'highpass';
    hp.frequency.value = 140;
    hp.Q.value = 0.5;
    const lp = kRate(ctx.createBiquadFilter());
    lp.type = 'lowpass';
    lp.frequency.value = 400;
    lp.Q.value = 0.7;
    const whistle = kRate(ctx.createBiquadFilter());
    whistle.type = 'peaking';
    whistle.frequency.value = 1700;
    whistle.Q.value = 2.2;
    whistle.gain.value = 0;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const gust = ctx.createGain();
    const turb = ctx.createGain();
    merger.connect(hp);
    hp.connect(lp);
    lp.connect(whistle);
    whistle.connect(gain);
    gain.connect(gust);
    gust.connect(turb);
    turb.connect(this.dest);
    // Turbulence: two slow, unrelated wobbles on the level.
    this.lfo(0.17, 0.12, turb.gain);
    this.lfo(0.43, 0.08, turb.gain);

    // High wind: the same noise, slower, through two narrow wandering bands, one each side.
    const highGain = ctx.createGain();
    highGain.gain.value = 0;
    highGain.connect(this.dest);
    this.band(l, 0.75, 520, 5, 0.07, 160, -0.4, highGain);
    this.band(r, 0.81, 1150, 7, 0.11, 250, 0.4, highGain);

    this.wind = {
      gain: new SmoothParam(gain.gain, 0.08, 0.04, 0.03, 0.0005),
      lp: new SmoothParam(lp.frequency, 0.08, 0.04, 0.03, 1),
      whistle: new SmoothParam(whistle.gain, 0.1, 0.05, 0, 0.2),
      whistleFreq: new SmoothParam(whistle.frequency, 0.1, 0.05, 0.03, 1),
      gust,
    };
    this.high = new SmoothParam(highGain.gain, 0.5, 0.1, 0.03, 0.0005);

    // The same wind again through very narrow bands on D, A and D: it has a pitch, just.
    const hollow = ctx.createGain();
    hollow.gain.value = 0;
    hollow.connect(this.dest);
    this.band(l, 1, 146.83, 45, 0.05, 0.6, -0.5, hollow);
    this.band(r, 0.93, 220, 50, 0.083, 0.8, 0.5, hollow);
    this.band(l, 0.87, 293.66, 60, 0.061, 1, 0.25, hollow);
    this.band(r, 1.05, 440, 70, 0.097, 1.5, -0.25, hollow);
    this.hollow = new SmoothParam(hollow.gain, 0.8, 0.1, 0.03, 0.0005);
  }

  private band(buf: AudioBuffer, rate: number, freq: number, q: number, lfoRate: number, depth: number, pan: number, dest: AudioNode): void {
    const ctx = this.ctx;
    const bp = kRate(ctx.createBiquadFilter());
    bp.type = 'bandpass';
    bp.frequency.value = freq;
    bp.Q.value = q;
    this.source(buf, rate, 0.7).connect(bp);
    this.lfo(lfoRate, depth, bp.frequency);
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      bp.connect(p);
      p.connect(dest);
    } else bp.connect(dest);
  }

  private loop(buf: AudioBuffer, rate: number, tc: number): SmoothParam {
    const g = this.ctx.createGain();
    g.gain.value = 0;
    g.connect(this.dest);
    this.source(buf, rate, this.rng.range(0, buf.duration)).connect(g);
    return new SmoothParam(g.gain, tc, 0.1, 0.03, 0.0002);
  }

  private source(buf: AudioBuffer, rate: number, offset: number): AudioBufferSourceNode {
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.playbackRate.value = rate;
    src.start(this.ctx.currentTime, offset % buf.duration);
    return src;
  }

  private lfo(rate: number, depth: number, param: AudioParam): void {
    const o = this.ctx.createOscillator();
    o.frequency.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = depth;
    o.connect(g);
    g.connect(param);
    o.start(this.ctx.currentTime);
  }
}
