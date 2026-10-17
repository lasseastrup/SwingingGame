/**
 * The mix graph (DESIGN §13.3), built once per context:
 *
 *   stems ─┬─────────────────────────── music ─ volume ─ scene ─ duck ─ fall LP ─ pause LP ─┐
 *          └─ sends ─ hall reverb ────┘                                                    │
 *   effects ─┬──────────────────── world ─┐                                                ├─ master ─ glue ─ limiter ─ out
 *            └─ sends ─ street reverb ─┘   ├─ scene ─ pause LP ─ effects volume ──────────┤
 *   wind, ambience ─────────────────────── ┘                                               │
 *   UI ─────────────────────────────────────────────── effects volume ─────────────────────┘
 *
 * Music volume and effects volume are the two settings. Pause ducks and muffles the music and the
 * world, never the UI. Works on any BaseAudioContext, so the sandbox renders the same mix offline.
 */
import { MASTER, dbToGain } from './mix';
import { kRate } from './synth/kit';

export interface MixGraph {
  readonly ctx: BaseAudioContext;
  /** Music stems in. */
  readonly music: GainNode;
  /** Music reverb send in. */
  readonly musicSend: GainNode;
  readonly musicVolume: GainNode;
  readonly musicScene: GainNode;
  readonly musicDuck: GainNode;
  readonly musicFall: BiquadFilterNode;
  readonly musicPause: BiquadFilterNode;
  /** World effects in (dry). */
  readonly world: GainNode;
  /** World effects reverb send in. */
  readonly worldSend: GainNode;
  /** Wind and ambience in. */
  readonly ambience: GainNode;
  readonly worldScene: GainNode;
  readonly worldPause: BiquadFilterNode;
  readonly sfxVolume: GainNode;
  /** UI effects in. */
  readonly ui: GainNode;
  readonly uiVolume: GainNode;
  readonly master: GainNode;
  readonly glue: DynamicsCompressorNode;
  readonly limiter: DynamicsCompressorNode;
  readonly output: GainNode;
}

export interface GraphOptions {
  musicIR: AudioBuffer | null;
  streetIR: AudioBuffer | null;
  musicVolume: number;
  sfxVolume: number;
  /** Master chain settings (default `MASTER`); for tuning. */
  master?: typeof MASTER;
}

export function buildMixGraph(ctx: BaseAudioContext, destination: AudioNode, o: GraphOptions): MixGraph {
  const gain = (v: number): GainNode => {
    const g = ctx.createGain();
    g.gain.value = v;
    return g;
  };
  const lowpass = (f: number): BiquadFilterNode => {
    const b = kRate(ctx.createBiquadFilter());
    b.type = 'lowpass';
    b.frequency.value = f;
    b.Q.value = 0.5;
    return b;
  };
  const compressor = (c: typeof MASTER.glue): DynamicsCompressorNode => {
    const d = ctx.createDynamicsCompressor();
    d.threshold.value = c.threshold;
    d.knee.value = c.knee;
    d.ratio.value = c.ratio;
    d.attack.value = c.attack;
    d.release.value = c.release;
    return d;
  };
  const reverb = (ir: AudioBuffer | null, input: AudioNode, output: AudioNode): void => {
    if (!ir) return;
    const conv = ctx.createConvolver();
    conv.normalize = false;
    conv.buffer = ir;
    input.connect(conv);
    conv.connect(output);
  };

  const m = o.master ?? MASTER;
  const master = gain(dbToGain(m.inputDb));
  const glue = compressor(m.glue);
  const limiter = compressor(m.limiter);
  const output = gain(dbToGain(m.outputDb));
  master.connect(glue);
  glue.connect(limiter);
  limiter.connect(output);
  output.connect(destination);

  const music = gain(1);
  const musicSend = gain(1);
  const musicVolume = gain(o.musicVolume);
  const musicScene = gain(1);
  const musicDuck = gain(1);
  const musicFall = lowpass(20000);
  const musicPause = lowpass(20000);
  reverb(o.musicIR, musicSend, music);
  music.connect(musicVolume);
  musicVolume.connect(musicScene);
  musicScene.connect(musicDuck);
  musicDuck.connect(musicFall);
  musicFall.connect(musicPause);
  musicPause.connect(master);

  const world = gain(1);
  const worldSend = gain(1);
  const ambience = gain(1);
  const worldScene = gain(1);
  const worldPause = lowpass(20000);
  const sfxVolume = gain(o.sfxVolume);
  reverb(o.streetIR, worldSend, world);
  world.connect(worldScene);
  ambience.connect(worldScene);
  worldScene.connect(worldPause);
  worldPause.connect(sfxVolume);
  sfxVolume.connect(master);

  const ui = gain(1);
  const uiVolume = gain(o.sfxVolume);
  ui.connect(uiVolume);
  uiVolume.connect(master);

  return {
    ctx,
    music,
    musicSend,
    musicVolume,
    musicScene,
    musicDuck,
    musicFall,
    musicPause,
    world,
    worldSend,
    ambience,
    worldScene,
    worldPause,
    sfxVolume,
    ui,
    uiVolume,
    master,
    glue,
    limiter,
    output,
  };
}
