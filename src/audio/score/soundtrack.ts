/**
 * The musical director: which music plays in which scene, and how one gives way to another. The game
 * says `setScene`; the story's sounds say `slam`, `pop`, `cut`; what comes of it is decided here.
 *
 * There are two sources. The adaptive music (`music.ts`) plays whenever the player is simply playing:
 * it follows the driving. The band (`band.ts`) plays the written pieces, one for every scene of the
 * story. If the band's instruments cannot be fetched, the adaptive music stands in for it.
 *
 * A change waits for the next beat or bar of what is playing, except where the picture cuts: the
 * advert, a title, the drive home, the hug, the credits. A piece that comes back goes on with the
 * section after the one it was left in, so a mission with ten conversations hears ten bits of tune.
 *
 * Everything is told the audio time it happens at, and nothing here reads a clock: the same code
 * renders a film ahead of time.
 */
import type { AudioScene } from '../../contracts/systems';
import { Rng } from '../../core/rng';
import type { MusicStyle } from '../composer';
import type { MusicPlayer } from '../music';
import { TONIC, type Chord } from '../theory';
import { Performance, close } from './band';
import { PIECES, pieceOf, type PieceName } from './pieces';
import type { Rack } from './rack';
import { secondsAt, type Compiled } from './types';

export type SceneName = Exclude<AudioScene, 'pause'>;

interface Entry {
  /** The written piece; without one it is the adaptive music. */
  piece?: PieceName;
  /** The adaptive music's style: of the scene, or for when the band cannot come. */
  style: MusicStyle;
  when: 'now' | 'beat' | 'bar';
  /** How long what was playing takes to leave (s); under 0.15 it is cut off on the beat. */
  out: number;
  /** Nothing at all for so long before the first note (s). */
  air?: number;
  /** How busy the band is when nothing is going on, 0–1. Without one it always plays everything. */
  floor?: number;
  /** Always from the top. */
  fresh?: boolean;
  /** Written to the picture: if its instruments are late it comes in where it would have been. */
  synced?: boolean;
  /** A title over it does not lead back to it. */
  final?: boolean;
}

export const PLAN: Readonly<Record<SceneName, Entry>> = {
  menu: { style: 'menu', when: 'now', out: 0.8 },
  play: { style: 'play', when: 'bar', out: 0.06 },
  challenge: { style: 'challenge', when: 'bar', out: 0.06 },
  results: { style: 'results', when: 'beat', out: 0.4 },
  garage: { piece: 'garage', style: 'menu', when: 'beat', out: 0.4 },
  advert: { piece: 'advert', style: 'menu', when: 'now', out: 0.3, fresh: true, synced: true, final: true },
  // Its music comes with the words, not with the scene.
  title: { style: 'menu', when: 'now', out: 0.16 },
  dialogue: { piece: 'dialogue', style: 'menu', when: 'beat', out: 0.35 },
  errand: { piece: 'errand', style: 'play', when: 'bar', out: 0.08, floor: 0.2 },
  chase: { piece: 'chase', style: 'challenge', when: 'beat', out: 0.06, floor: 0.45 },
  sneak: { piece: 'sneak', style: 'menu', when: 'beat', out: 0.3 },
  boss: { piece: 'boss', style: 'challenge', when: 'beat', out: 0.3, floor: 0.4 },
  float: { piece: 'float', style: 'menu', when: 'bar', out: 1.2, floor: 0.2 },
  moon: { piece: 'moon', style: 'menu', when: 'beat', out: 1.6 },
  sad: { piece: 'sad', style: 'menu', when: 'now', out: 0.8, air: 0.7 },
  finale: { piece: 'finale', style: 'challenge', when: 'now', out: 0.8, air: 0.3, fresh: true },
  credits: { piece: 'credits', style: 'play', when: 'now', out: 0.12, fresh: true, final: true },
};

/** The scenes each mission goes through, so that their instruments are out before they are wanted. */
const MISSIONS: Readonly<Record<string, readonly SceneName[]>> = {
  arms: ['dialogue', 'errand'],
  pizza: ['dialogue', 'errand'],
  hat: ['dialogue', 'chase', 'errand'],
  legs: ['dialogue', 'chase'],
  ticket: ['dialogue', 'sneak', 'chase', 'boss'],
  cow: ['dialogue', 'float'],
  disguise: ['dialogue', 'sneak', 'chase'],
  friends: ['dialogue', 'float', 'sad', 'moon'],
  moon: ['moon', 'sad', 'chase'],
  nana: ['moon', 'dialogue', 'sad', 'finale'],
  credits: ['credits', 'advert'],
};

/**
 * The band's level against the adaptive music's (dB), over the pieces' own. Measured in the game, with
 * whatever else is to be heard in each scene: `node tools/audio/levels.mjs scenes`.
 */
export const BAND_DB = 5;
/** Waiting for a bar longer than this (s) would be waiting for nothing: the next beat will do. */
const LONGEST_WAIT = 2.3;
/** … and one sooner than this (s) is left out, so that the story has the time to change its mind (`still`). */
const SECOND_THOUGHTS = 0.2;
/** Instruments later than this (s) are not coming in time: the adaptive music stands in. */
const PATIENCE = 6;
/** However long the game stands still while a level loads, no more than this of it counts (s): nor could anything be unpacked. */
const BREATH = 0.25;
/** A piece left longer ago than this (s) begins again from the top. */
const REMEMBERED = 150;
/** The advert goes on with its tune if it was cut off less than this long ago (s). */
const SAME_ADVERT = 60;
/** After the needle has been torn off, a conversation is held in silence for up to this long (s). */
const DEAD_AIR = 25;
/** The answer comes this long after the question mark has hit the ground: its last note is there when the title stands up. */
const ANSWER_AFTER = 0.33;
/** A title that nobody follows up gives way to what was before it, this long after it has left (s). */
const TITLE_REST = 1.1;
/** … or this long after it began, if it never leaves. */
const TITLE_LONGEST = 11;
/** A line of the Announcer's this old (s) is not the one on the card. */
const LINE_AGE = 7;
/** Where the finale has everybody in it, and how long it waits for them (s). */
const EVERYBODY = 2;
const HEDGE = 9;
/** A cheer sooner after the high five than this (s) is only somebody on the pavement. */
const HOLD_BREATH = 1.6;

export interface NowPlaying {
  /** 'adaptive', the piece, or '' for silence. */
  music: string;
  /** Section of the piece, bar in it. */
  section: number;
  bar: number;
}

/** Every piece whose instruments a scene may need: its own and what may become of it. */
export function piecesOf(scene: SceneName): readonly string[] {
  const name = PLAN[scene].piece;
  if (!name) return [];
  const { pop } = pieceOf(name).piece;
  return pop ? [name, pop.spill, pop.then] : [name];
}

/** Get everything a scene may play out of its packs. Resolves to whether it is all there. */
export async function prepareScene(rack: Rack, scene: SceneName): Promise<boolean> {
  let whole = true;
  for (const name of piecesOf(scene)) whole = (await rack.prepare(pieceOf(name))) && whole;
  return whole;
}

/** The stings that have no time to wait for their instruments: these are always out. */
export const STOCK: readonly string[] = ['titleLead', 'titleWord', 'last.any'];

export class Soundtrack {
  private scene: SceneName;
  /** The band's piece in the foreground, or null: the adaptive music, or silence. */
  private band: Performance | null = null;
  private bandName: PieceName | null = null;
  /** Who was last asked to make way, and may still be playing until the bar is over. */
  private parting: { band: Performance; name: PieceName } | null = null;
  private funkOn = false;
  /** The adaptive music has been told to stop, and plays on until then. */
  private funkUntil = -Infinity;
  /** Everything of the band's that still sounds: the foreground, what is leaving, one-shots. */
  private readonly live: Performance[] = [];
  /** A scene that has been asked for and has not begun. `back`: it was interrupted by a title; `waited`: seconds in which it could have come. */
  private wish: { scene: SceneName; since: number; asked: boolean; back: boolean; waited: number } | null = null;
  private pumped = -Infinity;
  /** The show goes on with this piece, at this time. */
  private then: { piece: PieceName; at: number; step: number } | null = null;
  private readonly left = new Map<PieceName, { step: number; at: number }>();
  /** Pieces whose instruments could not be had last time. */
  private readonly hopeless = new Set<PieceName>();
  private cutAt = -Infinity;
  /** Nobody plays since the needle came off; the scene it happened in. */
  private silenced: SceneName | null = null;
  private busy = 1;
  // The title on the screen.
  private before: SceneName = 'menu';
  private titleSince = 0;
  private titleOver = Infinity;
  private lead: Performance | null = null;
  private line = '';
  private lineAt = -Infinity;
  private readonly rng: Rng;
  /**
   * How far ahead of its time a note has to be written down to be heard on time (s): the audio thread is
   * always a little further than its clock says. Nothing at all when a film is being rendered.
   */
  ahead = 0.03;
  /** Nobody plays before this (audio time): a film's score begins with the film. */
  from = -Infinity;

  /**
   * @param out the music bus, `send` its hall
   * @param needle the whole music bus's gain: what a record scratch closes, hall and all
   * @param funk the adaptive music, and the faders it goes through
   */
  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly out: AudioNode,
    private readonly send: AudioNode,
    private readonly needle: AudioParam,
    readonly funk: MusicPlayer,
    private readonly funkFaders: readonly AudioParam[],
    private readonly rack: Rack,
    seed: number,
    scene: SceneName = 'menu',
  ) {
    this.scene = scene;
    this.rng = new Rng(seed ^ 0xba4d);
    for (const f of funkFaders) f.value = 0;
  }

  /** The scene the music is in: a title that nobody followed up has gone back to the one before. */
  get current(): SceneName {
    return this.silenced ?? this.scene;
  }

  /** The scene that is on, or will be when the title on the screen has gone. */
  get lasting(): SceneName {
    return this.scene === 'title' ? this.before : this.scene;
  }

  /** What the adaptive music is to be driven as: its own style, or as in play while the band is on. */
  get style(): MusicStyle {
    return this.funkOn || !PLAN[this.scene].piece ? PLAN[this.scene].style : 'play';
  }

  get running(): boolean {
    return this.funkOn || !!this.band || !!this.wish || !!this.then || !!this.silenced || this.scene === 'title';
  }

  /** The first sound of all: whatever the scene is by now. */
  begin(now: number): void {
    if (this.running || now < this.from) return;
    this.want(this.scene, now);
  }

  setScene(scene: SceneName, now: number): void {
    if (now < this.from && scene !== 'title') {
      // `begin` will see what the scene is by then.
      this.scene = scene;
      return;
    }
    if (scene === 'title') {
      if (this.scene !== 'title') this.before = this.scene;
      this.scene = scene;
      this.titleSince = now;
      this.titleOver = Infinity;
      this.silenced = null;
      this.wish = null;
      this.then = null;
      this.clear(now, PLAN.title.out);
      // What it may need besides the slams, which are always there.
      if (this.before === 'sad') void this.rack.prepare(pieceOf('titleCar'));
      if (this.before === 'credits') void this.rack.prepare(pieceOf('titleEnd'));
      return;
    }
    if (scene === this.scene) return;
    this.scene = scene;
    this.then = null;
    this.lead?.leave(now, 0.2);
    this.lead = null;
    // Nobody says anything: the record has just been stopped, and then people start to talk.
    if (this.silenced && scene === 'dialogue' && now - this.cutAt < DEAD_AIR) return;
    this.silenced = null;
    this.want(scene, now);
  }

  /** A mission begins: the music it will ask for is got ready while nobody is waiting for it. */
  mission(id: string): void {
    for (const scene of MISSIONS[id] ?? []) void this.expect(scene);
  }

  /** Have a scene's instruments ready before it is asked for. */
  expect(scene: SceneName): Promise<boolean> {
    return prepareScene(this.rack, scene);
  }

  /** How busy the driving is, 0–1. */
  drive(x: number, now: number): void {
    this.busy = x;
    this.band?.drive(this.level(), now);
  }

  /** Schedule what is due; make the changes that are due. */
  pump(now: number): void {
    if (this.wish) {
      this.wish.waited += Math.min(BREATH, Math.max(0, now - Math.max(this.pumped, this.wish.since)));
      this.settle(now);
    }
    this.pumped = now;
    const t = this.then;
    if (t && now > t.at - 0.25) {
      this.then = null;
      this.play(t.piece, Math.max(now + Math.min(0.02, this.ahead), t.at), t.step);
    }
    if (this.scene === 'title' && !PLAN[this.before].final && now > Math.min(this.titleOver + TITLE_REST, this.titleSince + TITLE_LONGEST)) {
      this.scene = this.before;
      this.want(this.scene, now, true);
    }
    if (this.silenced && now - this.cutAt > DEAD_AIR) {
      this.silenced = null;
      this.want(this.scene, now);
    }
    if (this.funkOn) this.funk.pump(now);
    else if (now < this.funkUntil) this.funk.pump(now, this.funkUntil);
    else this.funk.transport.stop();
    for (let i = this.live.length - 1; i >= 0; i--) {
      const p = this.live[i];
      p.pump(now);
      if (p.over(now)) this.live.splice(i, 1);
    }
  }

  // -------------------------------------------------------------------------------------------
  // What the story does to it

  /** An arm has popped out of the car. The band may never have seen one. */
  pop(now: number): void {
    const pop = this.band?.c.piece.pop;
    if (!this.band || !pop || now >= this.band.endsAt) return;
    const place = this.band.place(now);
    this.band.sag(now);
    this.remember(now);
    this.band = null;
    this.once(pop.spill, now + this.ahead, now);
    // Whoever is coming back to the same tune has lost the place, and begins the phrase again.
    const step = pop.then === this.bandName ? sectionStart(pieceOf(pop.then), place) : 0;
    this.then = { piece: pop.then as PieceName, at: now + pop.after, step };
  }

  /** The needle is off the record. */
  cut(now: number): void {
    this.remember(now);
    for (const p of this.live) p.leave(now, 0.02);
    this.band = null;
    this.then = null;
    this.wish = null;
    this.stopFunk(now, 0.02);
    this.needle.cancelScheduledValues(now);
    this.needle.setTargetAtTime(0, now, 0.004);
    // The hall behind it is empty by the time anybody plays again, or in a while anyway.
    this.needle.setTargetAtTime(1, now + 2.6, 0.02);
    this.silenced = this.current;
    this.cutAt = now;
  }

  /** Somebody has begun to say this. The Announcer may start on a title before its card is there. */
  speaking(line: string, now: number): void {
    if (!line.startsWith('title.')) return;
    this.line = line;
    this.lineAt = now;
    const last = pieceOf(this.lastWord(now));
    if (!this.rack.ready(last)) void this.rack.prepare(last);
  }

  /** Something of a title has landed: `strength` is how hard. */
  slam(strength: number, now: number): void {
    if (this.scene !== 'title') return;
    const at = now + Math.min(0.004, this.ahead);
    if (strength <= 0.3) {
      // “A car.” Or: “The end.”
      this.once(this.before === 'credits' ? 'titleEnd' : 'titleCar', at, now);
    } else if (strength < 0.59) {
      this.lead = this.once('titleLead', at, now);
    } else {
      this.lead?.leave(at, 0.03);
      this.lead = null;
      this.once('titleWord', at, now);
      // “Car with arms.” has its answer coming.
      if (this.before === 'finale') void this.rack.prepare(pieceOf('titleResolve'));
      else this.once(this.lastWord(now), at, now);
    }
  }

  /** The question mark has hit the ground. */
  answer(now: number): void {
    if (this.scene === 'title') this.once('titleResolve', now + ANSWER_AFTER, now);
  }

  /** The title is being taken away. */
  titleOut(now: number): void {
    if (this.scene === 'title') this.titleOver = Math.min(this.titleOver, now);
  }

  /** The biggest high five there is. In the finale nobody dares to play after it, until everybody does. */
  giantFive(now: number): void {
    if (this.bandName !== 'finale' || !this.band) return;
    this.band.leave(now, 0.05);
    this.band = null;
    this.then = { piece: 'finale', at: now + HEDGE, step: pieceOf('finale').starts[EVERYBODY] };
  }

  /** They have all jumped up from behind the hedge. */
  cheer(now: number): void {
    if (this.then?.piece === 'finale' && this.then.at - now < HEDGE - HOLD_BREATH) this.then.at = now + Math.min(0.02, this.ahead);
  }

  // -------------------------------------------------------------------------------------------
  // For whatever has to be in tune with it

  chordAt(t: number): Chord {
    if (this.band) return this.band.chordAt(t);
    return this.funkOn ? this.funk.chordAt(t) : TONIC;
  }

  playing(now: number): NowPlaying {
    if (this.band) {
      const place = this.band.place(now);
      const { starts } = this.band.c;
      let section = 0;
      while (section + 1 < starts.length && starts[section + 1] <= place) section++;
      return { music: this.bandName ?? '', section, bar: Math.floor((place - starts[section]) / 16) };
    }
    return { music: this.funkOn ? 'adaptive' : '', section: 0, bar: this.funkOn ? this.funk.position(now).bar : 0 };
  }

  // -------------------------------------------------------------------------------------------

  private level(): number {
    const { floor } = PLAN[this.scene];
    return floor === undefined ? 1 : floor + (1 - floor) * this.busy;
  }

  private want(scene: SceneName, now: number, back = false): void {
    this.wish = { scene, since: now, asked: false, back, waited: 0 };
    this.settle(now);
  }

  /** Try to begin the scene that has been asked for. */
  private settle(now: number): void {
    const wish = this.wish;
    if (!wish) return;
    const plan = PLAN[wish.scene];
    let name = plan.piece;
    if (name && !plan.fresh && this.still(name, now)) {
      this.wish = null;
      return;
    }
    if (name && !this.rack.ready(pieceOf(name))) {
      if (!wish.asked) {
        wish.asked = true;
        const asked = name;
        void this.expect(wish.scene).then((ok) => (ok ? this.hopeless.delete(asked) : this.hopeless.add(asked)));
        // The picture has cut: what was playing does not wait for what is not there yet.
        if (plan.when === 'now') this.clear(now, plan.out);
      }
      if (wish.waited < PATIENCE && !this.hopeless.has(name)) return;
      name = undefined;
    }
    if (!name && this.funkOn) {
      // It knows how to change by itself, at the next bar.
      this.wish = null;
      this.funk.setStyle(plan.style);
      return;
    }
    this.wish = null;
    const at = this.moment(plan, wish.since, now);
    const step = name ? this.entrance(name, plan, at - wish.since, now, wish.back) : 0;
    this.clear(at, plan.out);
    if (name) this.play(name, at, step);
    else this.startFunk(plan.style, at);
  }

  /**
   * Whether this piece is on. If it has been told to go and has not left yet, it stays: one scene of the
   * story often follows another with a word about something else between them, and nobody is to hear that.
   */
  private still(name: PieceName, now: number): boolean {
    if (this.band && this.bandName === name && this.band.endsAt === Infinity) return true;
    const old = this.parting;
    if (old?.name !== name || !old.band.stay(now)) return false;
    // Whoever was to come in for it has not played a note.
    this.parting = null;
    this.band?.leave(now, 0);
    this.stopFunk(now, 0);
    this.band = old.band;
    this.bandName = name;
    return true;
  }

  /** When a scene may begin: at once, or with the next beat or bar of what is playing. */
  private moment(plan: Entry, since: number, now: number): number {
    const old = this.band && now < this.band.endsAt ? this.band : null;
    if (!old && !this.funkOn) return Math.max(now + 2 * this.ahead, since + Math.min(0.3, plan.air ?? 0));
    if (plan.when === 'now') return Math.max(now + this.ahead, since + (plan.air ?? 0));
    const soon = now + SECOND_THOUGHTS;
    const beat = old ? old.nextTime(soon, 4) : this.funk.transport.nextBeatTime(soon);
    if (plan.when === 'beat') return beat;
    const bar = old ? old.nextTime(soon, 16) : this.funk.nextBarTime(soon);
    return bar - now > LONGEST_WAIT ? beat : bar;
  }

  /** The step a piece comes in at. */
  private entrance(name: PieceName, plan: Entry, late: number, now: number, back: boolean): number {
    const c = pieceOf(name);
    const was = this.left.get(name);
    if (plan.synced) {
      if (was && now - was.at < SAME_ADVERT) return c.starts[1];
      // Late: from the beat after where it would have been by now.
      if (late < 0.4) return 0;
      let step = 0;
      while (secondsAt(c.piece, step) < late) step += 4;
      return step;
    }
    if (!was || (plan.fresh && !back) || now - was.at > REMEMBERED) return 0;
    return c.starts.find((s) => s > was.step) ?? Math.max(0, c.loopStep);
  }

  private play(name: PieceName, at: number, step: number): void {
    const p = this.perform(name);
    p.begin(this.level());
    p.start(at, step);
    this.band = p;
    this.bandName = name;
    this.open(at);
  }

  /** A sting: over whatever is or is not playing, and gone when it is done. */
  private once(name: string, at: number, now: number): Performance {
    const p = this.perform(name);
    p.start(at);
    p.pump(now);
    this.open(at);
    return p;
  }

  private perform(name: string): Performance {
    const p = new Performance(this.ctx, this.out, this.send, this.rack, this.rng, pieceOf(name), BAND_DB);
    this.live.push(p);
    return p;
  }

  /** Whatever is playing leaves at `at`. */
  private clear(at: number, seconds: number): void {
    this.remember(at);
    // Whoever was on the way out already is not there any longer than that either.
    this.parting?.band.leave(at, seconds);
    this.parting = this.band && this.bandName ? { band: this.band, name: this.bandName } : null;
    this.band?.leave(at, seconds);
    this.band = null;
    this.stopFunk(at, seconds);
  }

  private remember(at: number): void {
    if (this.band && this.bandName) this.left.set(this.bandName, { step: this.band.place(at), at });
  }

  private startFunk(style: MusicStyle, at: number): void {
    this.funk.setStyle(style);
    for (const f of this.funkFaders) {
      f.cancelScheduledValues(at);
      f.setValueAtTime(1, at);
    }
    this.funk.start(at);
    this.funkOn = true;
    this.open(at);
  }

  private stopFunk(at: number, seconds: number): void {
    if (!this.funkOn && at >= this.funkUntil) return;
    this.funkOn = false;
    this.funkUntil = at;
    this.funk.releasePads(at);
    for (const f of this.funkFaders) close(f, at, seconds);
  }

  /** The needle is back on the record, if it was off. */
  private open(at: number): void {
    if (at - this.cutAt > 4) return;
    this.needle.cancelScheduledValues(at);
    this.needle.setValueAtTime(1, at);
  }

  /** Who has the last word on the title that is on the screen. */
  private lastWord(now: number): string {
    if (this.scene === 'title' && this.before === 'advert') return 'last.sun';
    const name = `last.${this.line}`;
    return now - this.lineAt < LINE_AGE && PIECES[name] ? name : 'last.any';
  }
}

function sectionStart(c: Compiled, step: number): number {
  let start = 0;
  for (const s of c.starts) if (s <= step) start = s;
  return start;
}
