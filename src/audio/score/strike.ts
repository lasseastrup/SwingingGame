/**
 * One note from a take, as a source of its own on the way to somebody's strip: how the band plays a
 * piece (`band.ts`) and how its players sit in with the adaptive music (`../music.ts`).
 */
import { SPRITES, SPRITE_RATE } from '../sprites';
import type { Rack } from './rack';
import { releaseOf } from './sampler';
import type { BandSound } from './types';

export interface Struck {
  src: AudioBufferSourceNode;
  /** When it has been let go and is gone (audio time); Infinity for a drum. */
  end: number;
}

/**
 * Start take `v` of `i` at audio time `at`, and let go of it at `off` (Infinity: it rings out, as a drum
 * does). Null when the take is not at hand: whoever has not arrived yet does not play.
 */
export function strike(ctx: BaseAudioContext, rack: Rack, out: AudioNode, i: BandSound, v: number, at: number, off: number, rate: number, gain: number): Struck | null {
  const buffer = rack.take(i, v);
  if (!buffer) return null;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  if (rate !== 1) src.playbackRate.value = rate;
  const g = ctx.createGain();
  g.gain.value = gain;
  src.connect(g);
  g.connect(out);
  if (off === Infinity) {
    src.start(at);
    return { src, end: Infinity };
  }
  const round = SPRITES.sounds[i][4]?.[v];
  if (round) {
    src.loop = true;
    src.loopStart = round[0] / SPRITE_RATE;
    src.loopEnd = round[1] / SPRITE_RATE;
  }
  const release = releaseOf(i);
  g.gain.setTargetAtTime(0, Math.max(at + 0.01, off), release / 2.6);
  src.start(at);
  src.stop(Math.max(at + 0.02, off) + release * 2.4);
  return { src, end: off };
}

/** Which of a drum's strokes comes next: any, but never the same one twice. `draw` is a chance, 0–1. */
export function otherStroke(i: BandSound, last: number, draw: number): number {
  const n = SPRITES.sounds[i][1].length;
  if (n < 2) return 0;
  let v = Math.floor(draw * (n - 1));
  if (v >= last) v++;
  return v >= n ? 0 : v;
}
