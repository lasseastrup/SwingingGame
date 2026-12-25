/**
 * Who is speaking: plays lines one at a time, writes them along the bottom, moves the speaker's mouth
 * and puts the voice where they stand. Lines said at the same time as others (a crowd talking over
 * itself) and barks from the pavement go round the queue.
 */
import type { Actor, SpeakerId, StoryUI, VoiceChannel, VoiceHandle, VoicePlayer } from '../contracts/story';
import type { Vec3 } from '../contracts/world';
import { cross, dist, dot, normalize, sub, v3 } from '../sim/vec';
import type { Flow } from './flow';
import { SPEAKER_NAMES, findLine } from './script';

/** How long a line takes to read when there is no recording (s). */
export function readingTime(text: string): number {
  return 0.7 + 0.058 * text.length;
}

/** A voice for when there is none: lines last as long as reading them does. */
export class SilentVoice implements VoicePlayer {
  private readonly lines: { left: number; time: number }[] = [];

  duration(id: string): number {
    return readingTime(findLine(id)?.text ?? '');
  }
  preload(): void {}
  play(id: string): VoiceHandle {
    const l = { left: this.duration(id), time: 0 };
    this.lines.push(l);
    return {
      id,
      get playing() {
        return l.left > 0;
      },
      get time() {
        return l.time;
      },
      level: () => (l.left > 0 ? 0.35 + 0.35 * Math.sin(l.time * 21) * Math.sin(l.time * 7.3) : 0),
      stop: () => void (l.left = 0),
    };
  }
  place(): void {}
  stopAll(): void {
    for (const l of this.lines) l.left = 0;
  }
  /** Time passes for it only when it is told to. */
  update(dt: number): void {
    for (const l of this.lines) {
      l.time += dt;
      l.left -= dt;
    }
    for (let i = this.lines.length - 1; i >= 0; i--) if (this.lines[i].left <= 0) this.lines.splice(i, 1);
  }
}

export interface SayOptions {
  /** Where it comes from, when the speaker has no body of their own (one of the crowd). */
  at?: Vec3 | (() => Vec3);
  channel?: VoiceChannel;
  volume?: number;
  /** No subtitle: it is on the screen in letters a storey high already. */
  unwritten?: boolean;
  /** Say it only if the floor is free within this long (s): news gets old. */
  patience?: number;
  /** The pause after it (s). */
  gap?: number;
}

interface Spoken {
  handle: VoiceHandle;
  speaker: SpeakerId;
  channel: VoiceChannel;
  at: SayOptions['at'];
}

export class Speech {
  /** Bodies for the voices: the actor of that name moves its mouth. */
  readonly bodies = new Map<SpeakerId, Actor>();
  /** The ears: where the camera is and which way is right. */
  readonly ears = { position: v3(), forward: v3(1, 0, 0), up: v3(0, 1, 0) };
  private readonly spoken: Spoken[] = [];
  private current: Spoken | null = null;
  private quiet = 0;
  private clock = 0;
  private readonly p = v3();
  private readonly right = v3();
  private readonly d = v3();

  constructor(
    private readonly voice: VoicePlayer,
    private readonly ui: Pick<StoryUI, 'subtitle' | 'voiceLevel'>,
  ) {}

  /** How often everybody has been told to be quiet. */
  private hushed = 0;

  /** Somebody has the floor. */
  get busy(): boolean {
    return this.current !== null;
  }

  /** Seconds since anybody last said anything. */
  get silence(): number {
    return this.current ? 0 : this.quiet;
  }

  preload(ids: readonly string[]): void {
    this.voice.preload(ids);
  }

  /** Say a line and wait until it is said. A line already under way is waited for first. */
  *say(id: string, o: SayOptions = {}): Flow {
    const asked = this.clock;
    const { hushed } = this;
    while (this.current) {
      yield;
      if (this.hushed !== hushed) return;
      if (o.patience !== undefined && this.clock - asked > o.patience) return;
    }
    const s = this.start(id, o, !o.unwritten);
    if (!s) return;
    this.current = s;
    try {
      while (s.handle.playing) yield;
    } finally {
      if (this.current === s) {
        this.current = null;
        this.quiet = 0;
        s.handle.stop();
        this.ui.subtitle(null);
        this.ui.voiceLevel(0);
      }
    }
  }

  /** Say something without taking the floor or a subtitle: a shout from the pavement. */
  bark(id: string, o: SayOptions = {}): void {
    if (this.spoken.length < 4) this.start(id, o, false);
  }

  private start(id: string, o: SayOptions, subtitled = true): Spoken | null {
    const line = findLine(id);
    if (!line) {
      console.warn(`No such line: ${id}`);
      return null;
    }
    const channel = o.channel ?? line.channel ?? 'world';
    const handle = this.voice.play(id, { channel, volume: o.volume });
    const s: Spoken = { handle, speaker: line.speaker, channel, at: o.at };
    this.spoken.push(s);
    this.locate(s);
    if (subtitled) this.ui.subtitle({ speaker: line.speaker, name: SPEAKER_NAMES[line.speaker], text: line.text, channel });
    return s;
  }

  /** Once a frame, `dt` in the seconds the voices run on. */
  update(dt: number): void {
    this.clock += dt;
    if (!this.current) this.quiet += dt;
    for (let i = this.spoken.length - 1; i >= 0; i--) {
      const s = this.spoken[i];
      const body = this.bodies.get(s.speaker);
      if (!s.handle.playing) {
        body?.mouth(0);
        this.spoken.splice(i, 1);
        continue;
      }
      const level = s.handle.level();
      body?.mouth(level);
      if (s === this.current) this.ui.voiceLevel(level);
      this.locate(s);
    }
  }

  /** Where the voice is, from the ears. */
  private locate(s: Spoken): void {
    if (s.channel !== 'world') return;
    const at = typeof s.at === 'function' ? s.at() : s.at;
    const body = this.bodies.get(s.speaker);
    const p = at ?? body?.head(this.p);
    if (!p) return;
    const far = dist(p, this.ears.position);
    cross(this.right, this.ears.forward, this.ears.up);
    normalize(this.right, this.right);
    normalize(this.d, sub(this.d, p, this.ears.position));
    this.voice.place(s.handle, dot(this.d, this.right), far);
  }

  /** Everybody be quiet, and whoever was waiting for a chance to speak too: a scene that is skipped has nobody to wait for. */
  hush(): void {
    this.hushed++;
    this.voice.stopAll();
    for (const s of this.spoken) this.bodies.get(s.speaker)?.mouth(0);
    this.spoken.length = 0;
    if (this.current) {
      this.current = null;
      this.ui.subtitle(null);
      this.ui.voiceLevel(0);
    }
    this.quiet = 0;
  }
}
