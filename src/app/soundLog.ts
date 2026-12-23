/**
 * What the game asks of the sound, and when. A film of the game is made slower than it plays
 * (`tools/film.mjs`), so its sound cannot be recorded along with it: the calls are, and played to the
 * real audio engine afterwards (`tools/audio/bounce.mjs`). Only loaded with `?record=1`.
 */
import type { AudioSystem } from '../contracts/systems';
import type { VoiceHandle, VoicePlayer } from '../contracts/story';

/**
 * `[seconds, method, args]`: a method of the audio system by its name, one of its voice as
 * `voice.play`. A line spoken has a fourth entry, its number; later calls name it as `{ handle: n }`.
 */
export type SoundCall = [seconds: number, method: string, args: unknown[], handle?: number];

export class SoundLog {
  calls: SoundCall[] = [];
  private from = 0;
  private handles = 0;
  /** The numbers of the lines that are being spoken, and the real things behind them. */
  private readonly numbers = new WeakMap<object, number>();
  private readonly originals = new WeakMap<object, VoiceHandle>();

  constructor(private readonly now: () => number = () => performance.now()) {}

  /**
   * The film starts here. What was asked for before stays, at times below zero: the street is already
   * humming when the picture begins, and somebody may be in the middle of a word.
   */
  begin(): void {
    const now = this.now();
    const gone = (now - this.from) / 1000;
    for (const c of this.calls) c[0] = +(c[0] - gone).toFixed(4);
    this.from = now;
  }

  /** The same audio system, with somebody taking notes. */
  wrap(audio: AudioSystem): AudioSystem {
    const voice = audio.voice ? this.wrapVoice(audio.voice) : undefined;
    return this.listen(audio, '', { voice });
  }

  private wrapVoice(voice: VoicePlayer): VoicePlayer {
    const play: VoicePlayer['play'] = (id, o) => {
      const handle = voice.play(id, o);
      const n = ++this.handles;
      this.note('voice.play', [id, o ?? {}], n);
      const noted = this.listen(handle, '', {
        stop: () => {
          this.note('voice.stop', [{ handle: n }]);
          handle.stop();
        },
      });
      this.numbers.set(noted, n);
      this.originals.set(noted, handle);
      return noted;
    };
    return this.listen(voice, 'voice.', { play });
  }

  /** `target`, its methods noted under `prefix` and some of its members replaced. */
  private listen<T extends object>(target: T, prefix: string, own: Partial<Record<string, unknown>>): T {
    const made = new Map<PropertyKey, unknown>();
    return new Proxy(target, {
      get: (_t, key) => {
        if (typeof key === 'string' && own[key] !== undefined) return own[key];
        const value = Reflect.get(target, key, target) as unknown;
        if (typeof value !== 'function') return value;
        let f = made.get(key);
        if (!f) {
          f = (...args: unknown[]) => {
            if (typeof key === 'string' && !ASKS.has(key)) this.note(prefix + key, args);
            return (value as (...a: unknown[]) => unknown).apply(target, args.map((a) => this.original(a)));
          };
          made.set(key, f);
        }
        return f;
      },
    });
  }

  private original(a: unknown): unknown {
    return (typeof a === 'object' && a !== null && this.originals.get(a)) || a;
  }

  private note(method: string, args: unknown[], handle?: number): void {
    const plain = args.map((a) => {
      if (typeof a === 'function') return null;
      const n = typeof a === 'object' && a !== null ? this.numbers.get(a) : undefined;
      return n !== undefined ? { handle: n } : (JSON.parse(JSON.stringify(a ?? null, round)) as unknown);
    });
    const call: SoundCall = [+((this.now() - this.from) / 1000).toFixed(4), method, plain];
    if (handle !== undefined) call.push(handle);
    this.calls.push(call);
  }
}

/** Questions make no sound. */
const ASKS = new Set(['duration', 'words', 'follow', 'level']);

function round(_key: string, v: unknown): unknown {
  return typeof v === 'number' ? +v.toFixed(4) : v;
}
