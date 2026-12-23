/**
 * How a voice reaches the player's ears: one input per channel, each with its treatment, made once
 * and shared by every line.
 *
 *   announcer   close to the microphone: a little chest, a little air, held level, a breath of hall
 *   radio       the car's loudspeaker: no bottom, no top, driven, squeezed; hiss and crackle while the
 *               line is open, and a click at either end
 *   world       as it is; distance and side are done per voice (voice.ts), the street answers
 *   off         the far end of a television studio: mostly room
 *
 * The bus has a volume of its own. While somebody with something to say is speaking, `speaking()`
 * pulls the music and the ambience down and takes a dip out of the music where words live, so the
 * soundtrack steps back instead of just getting quieter.
 */
import type { VoiceChannel } from '../contracts/story';
import { mulberry32 } from '../core/rng';
import type { MixGraph } from './graph';
import { SPEECH_DUCK, dbToGain, type SpeechDuck } from './mix';
import { kRate, softClipCurve } from './synth/kit';
import { makeBuffer } from './synth/render';
import { generateImpulse } from './synth/reverb';

export interface VoiceBus {
  readonly inputs: Record<VoiceChannel, AudioNode>;
  /** Reverb send for voices in the street. */
  readonly street: AudioNode;
  readonly volume: GainNode;
  /** The radio's hiss opens at `from` and shuts at `to` (audio time), with a click at both. */
  radio(from: number, to: number): void;
  radioOff(now: number): void;
  /** The soundtrack makes room from `from` until `to` (audio time): this much of it. */
  speaking(from: number, to: number, duck: SpeechDuck): void;
  /** Nobody is speaking after all. */
  silent(now: number): void;
}

/** Hiss with the odd crackle, for a loudspeaker with a loose wire. */
function crackle(sampleRate: number): Float32Array {
  const n = Math.round(2.3 * sampleRate);
  const x = new Float32Array(n);
  const rand = mulberry32(0xc4ac);
  for (let i = 0; i < n; i++) x[i] = (rand() * 2 - 1) * 0.16;
  for (let k = 0; k < 26; k++) {
    const at = Math.floor(rand() * (n - 400));
    const size = 0.25 + 0.75 * rand() ** 3;
    const decay = 0.965 - 0.05 * rand();
    let v = size * (rand() < 0.5 ? -1 : 1);
    for (let i = 0; i < 300 && at + i < n; i++, v *= -decay) x[at + i] += v;
  }
  return x;
}

export function buildVoiceBus(ctx: BaseAudioContext, graph: MixGraph, volume: number): VoiceBus {
  const gain = (v: number, to: AudioNode): GainNode => {
    const g = ctx.createGain();
    g.gain.value = v;
    g.connect(to);
    return g;
  };
  const filter = (type: BiquadFilterType, hz: number, q: number, db: number, to: AudioNode): BiquadFilterNode => {
    const f = kRate(ctx.createBiquadFilter());
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    f.gain.value = db;
    f.connect(to);
    return f;
  };
  const squeeze = (threshold: number, ratio: number, attack: number, release: number, to: AudioNode): DynamicsCompressorNode => {
    const c = ctx.createDynamicsCompressor();
    c.threshold.value = threshold;
    c.knee.value = 8;
    c.ratio.value = ratio;
    c.attack.value = attack;
    c.release.value = release;
    c.connect(to);
    return c;
  };

  const out = gain(volume, graph.voices);

  // Built backwards, like everything here: the last node first.
  const announcer = gain(1, filter('lowshelf', 160, 0.7, 2, filter('peaking', 3600, 0.8, 1.5, squeeze(-20, 2.5, 0.004, 0.18, gain(1.1, out)))));
  announcer.connect(gain(0.05, graph.voiceHall));

  const drive = ctx.createWaveShaper();
  drive.curve = softClipCurve(2.2);
  const speaker = squeeze(-26, 6, 0.003, 0.09, gain(0.72, out));
  drive.connect(filter('lowpass', 3300, 0.8, 0, filter('lowpass', 3900, 0.6, 0, speaker)));
  const radio = gain(1.1, filter('highpass', 420, 0.8, 0, filter('highpass', 330, 0.6, 0, filter('peaking', 1650, 0.9, 5, drive))));
  // The hiss goes round the squeeze: it must not pump, and it stays when nobody talks.
  const gate = gain(0, out);
  const hiss = ctx.createBufferSource();
  hiss.buffer = makeBuffer([crackle(24000)], 24000, ctx);
  hiss.loop = true;
  hiss.connect(filter('bandpass', 1900, 0.7, 0, gate));
  hiss.start();

  const world = gain(1, out);

  const roomRate = ctx.sampleRate;
  const studio = generateImpulse({
    sampleRate: roomRate,
    seconds: 1,
    rt60: 0.95,
    preDelay: 0.012,
    brightStart: 5200,
    brightEnd: 1300,
    early: [
      [0.019, 0.7],
      [0.034, 0.5],
      [0.051, 0.45],
      [0.078, 0.3],
    ],
    seed: 0x57d0,
  });
  const room = ctx.createConvolver();
  room.normalize = false;
  room.buffer = makeBuffer(studio, roomRate, ctx);
  room.connect(gain(0.8, out));
  const off = gain(0.78, filter('highpass', 230, 0.6, 0, room));
  let far: AudioNode = gain(0.42, out);
  if (typeof ctx.createStereoPanner === 'function') {
    const p = ctx.createStereoPanner();
    p.pan.value = -0.35;
    p.connect(out);
    far = gain(0.42, p);
  }
  off.connect(filter('lowpass', 5200, 0.6, 0, far));

  const CLICK = 0.11;
  const HISS = 0.03;
  return {
    inputs: { announcer, radio, world, off },
    street: graph.voiceStreet,
    volume: out,
    radio(from, to) {
      const g = gate.gain;
      g.cancelScheduledValues(from);
      g.setTargetAtTime(CLICK, from, 0.002);
      g.setTargetAtTime(HISS, from + 0.045, 0.012);
      g.setTargetAtTime(CLICK, to + 0.03, 0.003);
      g.setTargetAtTime(0, to + 0.085, 0.006);
    },
    radioOff(now) {
      gate.gain.cancelScheduledValues(now);
      gate.gain.setTargetAtTime(0, now, 0.01);
    },
    speaking(from, to, duck) {
      const make = (p: AudioParam, held: number, rest: number): void => {
        p.cancelScheduledValues(from);
        p.setTargetAtTime(held, from, duck.attack);
        p.setTargetAtTime(rest, to + duck.hold, duck.release);
      };
      make(graph.musicSpeech.gain, dbToGain(duck.musicDb), 1);
      make(graph.musicWords.gain, duck.wordsDb, 0);
      make(graph.ambienceSpeech.gain, dbToGain(duck.ambienceDb), 1);
      make(graph.worldSpeech.gain, dbToGain(duck.worldDb), 1);
    },
    silent(now) {
      const rest = (p: AudioParam, v: number): void => {
        p.cancelScheduledValues(now);
        p.setTargetAtTime(v, now + 0.1, SPEECH_DUCK.release);
      };
      rest(graph.musicSpeech.gain, 1);
      rest(graph.musicWords.gain, 0);
      rest(graph.ambienceSpeech.gain, 1);
      rest(graph.worldSpeech.gain, 1);
    },
  };
}
