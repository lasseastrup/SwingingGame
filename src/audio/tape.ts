/**
 * The sound of a film. The game is filmed a frame at a time, far slower than it plays, so there is
 * nothing to record while it runs. Instead everything the game asks of its audio system is written down
 * with the film's time beside it (`src/app/soundLog.ts`, `tools/film.mjs`), and played here to an audio
 * system that renders ahead of any clock (`bounce.ts`, `tools/audio/bounce.mjs`).
 *
 *   { "rate": 48000, "seconds": 12.4, "calls": [[t, "method", [arguments]], …] }
 *
 * `t` is in film seconds, ascending, and the voice's methods are written "voice.play" and so on. A
 * `voice.play` has a fourth entry, the line's number; whatever is done to that line later names it as
 * `{ "handle": n }`.
 *
 * A film begins in the middle of things. What was going on before its first frame can be on the tape
 * in two ways, and `runIn` makes the same of both: with times below zero, or as calls at zero from
 * before the first `update` (which scene it is, the settings, the car's horn).
 */
import type { AudioListenerState } from '../contracts/systems';
import type { VoiceHandle, VoicePlayer } from '../contracts/story';
import type { GameAudio } from './system';

export type TapeCall = readonly [at: number, method: string, args: readonly unknown[], line?: number];

export interface Tape {
  /** Sample rate of the film's sound (Hz). */
  rate: number;
  /** Length of the film (s). */
  seconds: number;
  calls: readonly TapeCall[];
}

/** On a tape without harm: a film never sleeps, its lines are all there before it starts, and questions make no sound. */
const IDLE: ReadonlySet<string> = new Set(['unlock', 'resume', 'suspend', 'dispose', 'info', 'voice.preload', 'voice.follow', 'voice.duration', 'voice.words', 'voice.level']);
/** How things stand, as opposed to what happens. */
const STANDS: ReadonlySet<string> = new Set(['applySettings', 'applyLoadout', 'setScene']);

/** A game nobody is playing: the car stands in the street. For tapes that say nothing about it. */
export const STANDING: Readonly<AudioListenerState> = {
  speed: 0,
  altitude: 0,
  flow: 0,
  flowLevel: 0,
  swinging: false,
  falling: false,
  diving: false,
  wallProximity: 0,
  daylight: 0.6,
  surroundings: 'street',
  grounded: true,
  throttle: 0,
  drift: 0,
  driftLevel: 0,
  boost: 0,
};

/** Every line a tape has somebody say. */
export function linesOf(tape: Tape): string[] {
  return [...new Set(tape.calls.filter(([, m]) => m === 'voice.play').map(([, , a]) => String(a[0])))];
}

export interface RunIn {
  calls: TapeCall[];
  /** Film time at which to begin (s, below zero), and at which the music may. */
  start: number;
  music: number;
}

const FRAME = 1 / 60;

/**
 * What to play before the first frame, so that the engine runs, the wind blows and everybody is in the
 * middle of their sentence when it comes.
 *
 * @param settle at least this long (s): compressors and engines begin with a start
 * @param lead how long the score has been playing when the film begins (s). A tape with times below
 *   zero knows by itself; what is older than `lead` is then only how things stand.
 * @param duration how long a line is (s)
 */
export function runIn(tape: Tape, settle: number, lead: number, duration: (id: string) => number): RunIn {
  const calls = tape.calls;
  const begins = calls.findIndex(([t]) => t >= 0);
  const past = begins < 0 ? calls.length : begins;
  if (past > 0) {
    // A line that is still being said when the film begins has to begin before it.
    const stopped = new Set(calls.slice(0, past).flatMap(([, m, a]) => (m === 'voice.stop' ? [(a[0] as { handle?: number } | null)?.handle] : [])));
    let start = -Math.max(settle, lead);
    for (const [t, m, a, n] of calls.slice(0, past)) if (m === 'voice.play' && !stopped.has(n) && t + duration(String(a[0])) > 0) start = Math.min(start, t);
    const old = calls.slice(0, past).filter(([t]) => t < start);
    // Of what is older, the last word on everything; and a title or a pause lies over the scene it interrupted.
    const state = new Map<string, TapeCall>();
    for (const c of old) {
      if (c[1] === 'update') state.set('update', c);
      if (!STANDS.has(c[1])) continue;
      const over = c[1] === 'setScene' && (c[2][0] === 'title' || c[2][0] === 'pause');
      if (c[1] === 'setScene' && !over) state.delete('over');
      state.set(over ? 'over' : c[1], c);
    }
    const stood: TapeCall[] = [];
    for (const k of ['applySettings', 'applyLoadout', 'setScene', 'over', 'update']) {
      const c = state.get(k);
      if (c) stood.push([start, c[1], c[2]]);
    }
    return { calls: [...stood, ...calls.slice(old.length)], start, music: start };
  }
  const first = calls.findIndex(([, m]) => m === 'update');
  const start = -Math.max(settle, lead);
  const stands = (c: TapeCall, i: number): boolean => c[0] <= 0 && STANDS.has(c[1]) && (first < 0 || i < first);
  const state = first < 0 ? STANDING : (calls[first][2] as readonly unknown[])[1];
  const out: TapeCall[] = calls.filter(stands).map(([, m, a]) => [start, m, a]);
  for (let t = start; t < -FRAME / 2; t += FRAME) out.push([t, 'update', [FRAME, state]]);
  out.push(...calls.filter((c, i) => !stands(c, i)));
  return { calls: out, start, music: -lead };
}

/** Says everything on a tape again, in time. */
export class TapePlayer {
  private next = 0;
  private readonly lines = new Map<number, VoiceHandle>();
  private listener: AudioListenerState = { ...STANDING };
  /** When the audio system last heard how the driving goes; null: never. */
  private updated: number | null = null;
  /** What could not be made sense of, and how often. */
  readonly odd = new Map<string, number>();

  constructor(
    private readonly calls: readonly TapeCall[],
    private readonly audio: GameAudio,
  ) {}

  /** Film time of the next thing there is to do (s). The music wants to hear from the game at least every `idle` seconds. */
  due(idle: number): number {
    const call = this.calls[this.next];
    return Math.min(call ? call[0] : Infinity, this.updated === null ? 0 : this.updated + idle);
  }

  /** Do everything that is due by film time `t`; `clock` is told the time of each call before it is made. */
  play(t: number, idle: number, clock: (at: number) => void): void {
    const { calls } = this;
    for (; this.next < calls.length && calls[this.next][0] <= t; this.next++) {
      const [at, method, args, line] = calls[this.next];
      clock(at);
      this.say(at, method, args ?? [], line);
    }
    if (this.updated === null || t - this.updated >= idle - 1e-9) {
      // A film may hold a frame, and a hand-made tape need not mention the driving at all: no time passes
      // for the car, but whoever plays the music goes on.
      clock(t);
      this.audio.update(0, this.listener);
      this.updated = t;
    }
  }

  private say(at: number, method: string, args: readonly unknown[], line: number | undefined): void {
    const { audio } = this;
    const { voice } = audio;
    switch (method) {
      case 'update': {
        const [dt, state, ears] = args as Parameters<GameAudio['update']>;
        this.listener = { ...STANDING, ...state };
        audio.update(dt, this.listener, ears ?? undefined);
        this.updated = at;
        return;
      }
      case 'onEvent':
        audio.onEvent(args[0] as Parameters<GameAudio['onEvent']>[0]);
        return;
      case 'setScene':
        audio.setScene(args[0] as Parameters<GameAudio['setScene']>[0]);
        return;
      case 'applySettings':
        audio.applySettings(args[0] as Parameters<GameAudio['applySettings']>[0]);
        return;
      case 'applyLoadout':
        audio.applyLoadout(args[0] as Parameters<GameAudio['applyLoadout']>[0]);
        return;
      case 'horn':
        audio.horn();
        return;
      case 'voice.play': {
        const h = voice.play(String(args[0]), (args[1] as Parameters<VoicePlayer['play']>[1] | null) ?? undefined);
        if (line !== undefined) this.lines.set(line, h);
        return;
      }
      case 'voice.place': {
        const h = this.line(method, args[0]);
        if (h) voice.place(h, Number(args[1]) || 0, Number(args[2]) || 0);
        return;
      }
      case 'voice.stop': {
        const fade = Number(args[1]);
        this.line(method, args[0])?.stop(...((fade > 0 ? [fade] : []) as []));
        return;
      }
      case 'voice.stopAll':
        voice.stopAll();
        return;
      case 'voice.pause':
        voice.pause(args[0] === true);
        return;
      default:
        if (!IDLE.has(method)) this.wonder(method);
    }
  }

  private line(method: string, ref: unknown): VoiceHandle | undefined {
    const h = this.lines.get((ref as { handle?: number } | null)?.handle ?? -1);
    if (!h) this.wonder(method);
    return h;
  }

  private wonder(method: string): void {
    this.odd.set(method, (this.odd.get(method) ?? 0) + 1);
  }
}
