import { afterEach, describe, expect, it } from 'vitest';
import { createAudioSystem, type GameAudio } from '../../src/audio/index';
import { ROLL_CALL } from '../../src/audio/guests';
import { pieceOf } from '../../src/audio/score/pieces';
import { takesOf } from '../../src/audio/score/rack';
import { PLAN, STOCK, piecesOf, type SceneName } from '../../src/audio/score/soundtrack';
import { secondsAt } from '../../src/audio/score/types';
import { SPRITES } from '../../src/audio/sprites';
import type { OfflineContextClass } from '../../src/audio/synth/render';
import type { AudioContextClass } from '../../src/audio/system';
import type { CueId } from '../../src/contracts/game';
import type { AudioListenerState } from '../../src/contracts/systems';
import { FakeAudioContext, FakeOfflineContext, type FakeParam } from './fakeaudio';
import { bankWith, rackWith } from './fakesprites';

const systems: GameAudio[] = [];
afterEach(() => {
  for (const s of systems.splice(0)) s.dispose();
});

const BAND = Object.entries(SPRITES.sounds).filter(([, s]) => s[0].startsWith('band-'));

interface Heard {
  what: string;
  at: number;
}

class Desk {
  constructor(
    readonly audio: GameAudio,
    readonly ctx: FakeAudioContext,
  ) {}

  /** A player who drives about; the audio clock and the game's go together. */
  run(seconds: number, state: Partial<AudioListenerState> = {}): void {
    const to = this.ctx.currentTime + seconds;
    while (this.ctx.currentTime < to - 1e-9) {
      this.ctx.currentTime = Math.min(to, this.ctx.currentTime + 1 / 60);
      this.audio.update(1 / 60, {
        speed: 8, altitude: 1, flow: 0, flowLevel: 0, swinging: false, falling: false, diving: false, wallProximity: 0, daylight: -1,
        surroundings: 'street', grounded: true, throttle: 0.5, drift: 0, driftLevel: 0, boost: 0, ...state,
      });
    }
  }
  /** Let whatever is being fetched arrive. */
  async arrive(): Promise<void> {
    for (let i = 0; i < 40; i++) await new Promise((r) => setTimeout(r, 0));
  }
  async scene(name: SceneName): Promise<void> {
    await this.audio.soundtrack!.expect(name);
    this.audio.setScene(name);
  }
  cue(cue: CueId, strength?: number): void {
    this.audio.onEvent({ type: 'cue', cue, strength });
  }
  get now(): number {
    return this.ctx.currentTime;
  }
  get playing(): string {
    return this.audio.soundtrack!.playing(this.now).music;
  }
  get mark(): number {
    return this.ctx.nodes.length;
  }
  /** The band's notes scheduled since `mark`, by when they sound; not those of its players who sit in with the funk. */
  band(mark = 0): Heard[] {
    const names = this.instruments();
    return this.sources(mark, (b, sitsIn) => (sitsIn ? null : (names.get(b) ?? null)));
  }
  /** The adaptive music's. */
  funk(mark = 0): Heard[] {
    const { notes, drums } = this.audio.bank;
    const names = new Map<unknown, string>();
    const guests = this.instruments();
    for (const [family, list] of Object.entries(notes)) (list as (AudioBuffer | null)[]).forEach((b) => b && names.set(b, family));
    drums.forEach((list, k) => list.forEach((b) => names.set(b, k)));
    return this.sources(mark, (b, sitsIn) => names.get(b) ?? (sitsIn ? (guests.get(b) ?? null) : null));
  }
  private instruments(): Map<unknown, string> {
    const names = new Map<unknown, string>();
    for (const [i, s] of BAND) s[1].forEach((_, v) => names.set(this.audio.rack.take(i as never, v), i));
    names.delete(null);
    return names;
  }
  private sources(mark: number, name: (b: unknown, sitsIn: boolean) => string | null): Heard[] {
    const out: Heard[] = [];
    // Whoever sits in goes through a strip of the adaptive music's.
    const strips = new Set(Object.values((this.audio.music as unknown as { guests: Record<string, { input: unknown }> }).guests).map((g) => g.input));
    for (const n of this.ctx.nodes.slice(mark) as unknown as { buffer?: unknown; started?: number; outputs: { outputs: unknown[] }[] }[]) {
      if (n.buffer === undefined || n.started === undefined || n.started < 0) continue;
      const what = name(n.buffer, strips.has(n.outputs[0]?.outputs[0]));
      if (what) out.push({ what, at: n.started });
    }
    return out.sort((a, b) => a.at - b.at);
  }
}

async function desk(o: { up?: { ok: boolean }; stocked?: boolean } = {}): Promise<Desk> {
  const { rack } = rackWith(0, o.up);
  const audio = createAudioSystem({
    seed: 5,
    sprites: (await bankWith(['big', 'story'])).bank,
    rack,
    contextClass: FakeAudioContext as unknown as AudioContextClass,
    offlineClass: FakeOfflineContext as unknown as OfflineContextClass,
    autoUnlock: false,
  });
  systems.push(audio);
  await audio.ready;
  await audio.unlock();
  if (o.stocked !== false) for (const n of STOCK) await rack.prepare(pieceOf(n), true);
  return new Desk(audio, audio.context as unknown as FakeAudioContext);
}
const param = (p: AudioParam): FakeParam => p as unknown as FakeParam;
const near = (a: number, b: number, by = 0.03): boolean => Math.abs(a - b) <= by;

describe('the soundtrack', () => {
  it('has the band play the story and the adaptive music the game, from one bar line to the next', async () => {
    const d = await desk();
    const going = { speed: 30, swinging: true, flowLevel: 2 as const, flow: 70 };
    d.audio.setScene('play');
    d.run(5.3, going);
    expect(d.playing).toBe('adaptive');
    const mark = d.mark;
    const bar = d.audio.music!.nextBarTime(d.now + 0.03);
    await d.scene('errand');
    d.run(4, going);
    expect(d.playing).toBe('errand');
    // The first note is on the bar line the adaptive music was heading for, and nothing of that is left there.
    expect(near(d.band(mark)[0].at, bar)).toBe(true);
    for (const n of d.funk(mark)) expect(n.at).toBeLessThan(bar);
    // It did play on until then.
    expect(d.funk().at(-1)!.at).toBeGreaterThan(bar - 0.4);
    // And back again.
    d.audio.setScene('play');
    const again = d.mark;
    d.run(3);
    expect(d.playing).toBe('adaptive');
    const first = d.funk(again)[0].at;
    for (const n of d.band(again)) expect(n.at).toBeLessThan(first + 0.02);
  });

  it('has some of the band sit in with the adaptive music, once they have arrived', async () => {
    const d = await desk();
    const going = { speed: 30, swinging: true, flowLevel: 4 as const, flow: 90 };
    const synth = (list: Heard[]): Set<string> => new Set(list.map((n) => n.what));
    d.audio.setScene('play');
    d.run(3, going);
    // Not all of them are among the instruments everybody waits for at the start.
    expect(synth(d.funk()).has('clav')).toBe(false);
    await d.audio.rack.prepare(ROLL_CALL, true);
    const mark = d.mark;
    d.run(6, going);
    const heard = synth(d.funk(mark));
    for (const who of ['slap', 'clav', 'wah', 'snare', 'bongo', 'claps']) expect(heard, who).toContain(who);
    expect(d.band(mark)).toEqual([]);
    // They leave with it.
    await d.scene('sneak');
    d.run(3, going);
    const gone = d.mark;
    d.run(3, going);
    expect(d.funk(gone)).toEqual([]);
  });

  it('cuts with the picture', async () => {
    for (const scene of ['advert', 'credits'] as const) {
      const d = await desk();
      d.run(4);
      const mark = d.mark;
      const t = d.now;
      await d.scene(scene);
      d.run(3);
      expect(d.band(mark)[0].at - t, scene).toBeLessThan(0.1);
      expect(d.playing).toBe(scene);
    }
    // The drive home begins with nothing at all.
    const d = await desk();
    await d.scene('dialogue');
    d.run(4);
    const mark = d.mark;
    const t = d.now;
    await d.scene('sad');
    d.run(4);
    expect(d.band(mark).find((n) => n.what === 'toyPiano')!.at - t).toBeGreaterThan(0.6);
  });

  it('goes on with the next bit of a piece that comes back, and starts again after a long time', async () => {
    const d = await desk();
    await d.scene('dialogue');
    d.run(5);
    expect(d.audio.soundtrack!.playing(d.now).section).toBe(0);
    await d.scene('errand');
    d.run(6);
    d.audio.setScene('dialogue');
    d.run(3);
    expect(d.audio.soundtrack!.playing(d.now)).toMatchObject({ music: 'dialogue', section: 1 });
    d.audio.setScene('errand');
    d.run(170);
    d.audio.setScene('dialogue');
    d.run(3);
    expect(d.audio.soundtrack!.playing(d.now).section).toBe(0);
  });

  it('plays the band’s layers with the driving', async () => {
    const d = await desk();
    await d.scene('errand');
    d.run(12);
    expect(new Set(d.band().map((n) => n.what))).not.toContain('brass');
    // The brass has something to say in some of its sections: once round the piece finds them.
    const mark = d.mark;
    d.run(secondsAt(pieceOf('errand').piece, pieceOf('errand').steps), { speed: 30, swinging: true, flowLevel: 3, flow: 95 });
    expect(new Set(d.band(mark).map((n) => n.what))).toContain('brass');
    const calm = d.mark;
    d.run(secondsAt(pieceOf('errand').piece, pieceOf('errand').steps) + 8);
    const late = d.band(calm).filter((n) => n.at > d.now - 50);
    expect(new Set(late.map((n) => n.what))).not.toContain('brass');
  });

  it('comes in where the picture is when the advert’s instruments are late', async () => {
    const d = await desk({ stocked: false });
    d.run(1);
    const t = d.now;
    d.audio.setScene('advert');
    // Two seconds of the picture go by while the packs are on their way.
    d.run(2);
    expect(d.playing).toBe('');
    await d.arrive();
    d.run(1.5);
    expect(d.playing).toBe('advert');
    const p = pieceOf('advert').piece;
    const place = d.audio.soundtrack!.playing(d.now);
    const step = pieceOf('advert').starts[place.section] + place.bar * 16;
    expect(Math.abs(secondsAt(p, step) - (d.now - t))).toBeLessThan(secondsAt(p, 16) + 0.5);
  });

  it('plays on when the story asks for something else and thinks better of it', async () => {
    // One scene of the story ends, which gives the street its music back, and the next begins with people talking.
    const talking = async (between: SceneName | null): Promise<{ d: Desk; mark: number }> => {
      const d = await desk();
      if (between) await d.audio.soundtrack!.expect(between);
      await d.scene('dialogue');
      d.run(6);
      const mark = d.mark;
      if (between) d.audio.setScene(between);
      d.run(0.05);
      d.audio.setScene('dialogue');
      d.run(5);
      return { d, mark };
    };
    const quiet = await talking(null);
    const tune = quiet.d.band(quiet.mark);
    expect(tune.length).toBeGreaterThan(5);
    for (const between of ['play', 'errand', 'moon'] as const) {
      const { d, mark } = await talking(between);
      expect(d.playing).toBe('dialogue');
      expect(d.audio.soundtrack!.playing(d.now), between).toEqual(quiet.d.audio.soundtrack!.playing(quiet.d.now));
      // Every note is where it would have been,
      const heard = d.band(mark);
      for (const n of tune) expect(heard.some((h) => h.what === n.what && near(h.at, n.at)), `${between}: ${n.what} at ${n.at}`).toBe(true);
      // and whoever was to come in has gone home without having been heard.
      const { live, funkFaders } = d.audio.soundtrack as unknown as { live: { endsAt: number }[]; funkFaders: AudioParam[] };
      expect(live.map((p) => p.endsAt)).toEqual([Infinity]);
      for (const f of funkFaders) expect(param(f).last).toBe(0);
    }
  });

  it('cuts to black for a title even if somebody was on the way out already', async () => {
    for (const [on, next] of [['dialogue', 'play'], ['play', 'errand'], ['errand', 'float']] as const) {
      const d = await desk();
      await d.audio.soundtrack!.expect(next);
      await d.scene(on);
      d.run(5);
      d.audio.setScene(next);
      d.run(0.05);
      const mark = d.mark;
      d.audio.setScene('title');
      d.run(2.5);
      expect([...d.band(mark), ...d.funk(mark)], `${on}, ${next}`).toEqual([]);
    }
  });

  it('does not lose patience while the game stands still, when nothing could have been unpacked', async () => {
    const d = await desk({ stocked: false });
    d.run(1);
    d.audio.setScene('advert');
    // The level is being built: the audio clock runs on, and nobody gets a turn.
    d.ctx.currentTime += 14;
    d.run(1);
    expect(d.playing).toBe('');
    await d.arrive();
    d.run(0.5);
    expect(d.playing).toBe('advert');
  });

  it('has the adaptive music stand in when the band cannot come', async () => {
    const d = await desk({ up: { ok: false }, stocked: false });
    d.audio.setScene('play');
    d.run(3);
    d.audio.setScene('chase');
    d.run(3);
    expect(d.playing).toBe('adaptive');
    d.run(5);
    expect(d.playing).toBe('adaptive');
    expect(d.audio.music!.composer.currentStyle).toBe('challenge');
    expect(d.band()).toEqual([]);
  });

  it('goes on after a pause in the story, which says nothing about the scene', async () => {
    const d = await desk();
    await d.scene('dialogue');
    d.run(3);
    d.audio.voice.pause(true);
    d.audio.setScene('pause');
    const g = d.audio.graph!;
    expect(param(g.musicPause.frequency).last).toBeLessThan(1000);
    d.run(2);
    expect(d.playing).toBe('dialogue');
    d.audio.voice.pause(false);
    expect(d.audio.info().scene).toBe('dialogue');
    expect(param(g.musicPause.frequency).last).toBe(20000);
  });

  it('comes back from a look into the garage to the pause, and to what the pause is laid over', async () => {
    const d = await desk();
    const g = d.audio.graph!;
    await d.scene('errand');
    d.run(3);
    d.audio.voice.pause(true);
    d.audio.setScene('pause');
    d.run(1);
    await d.scene('garage');
    d.run(3);
    expect(d.playing).toBe('garage');
    expect(param(g.musicPause.frequency).last, 'nothing between the player and the radio').toBe(20000);
    d.audio.setScene('pause');
    d.run(3);
    expect(d.playing).toBe('errand');
    expect(param(g.musicPause.frequency).last).toBeLessThan(1000);
    // … or straight back into the street.
    await d.scene('garage');
    d.run(3);
    d.audio.voice.pause(false);
    expect(d.audio.info().scene).toBe('errand');
    d.run(3);
    expect(d.playing).toBe('errand');
    expect(param(g.musicPause.frequency).last).toBe(20000);
    // From the menu it is a scene like any other.
    d.audio.setScene('menu');
    d.run(1);
    await d.scene('garage');
    d.run(3);
    d.audio.setScene('menu');
    d.run(1);
    expect(d.playing).toBe('adaptive');
    d.audio.setScene('pause');
    d.audio.voice.pause(true);
    d.audio.voice.pause(false);
    expect(d.audio.info().scene).toBe('menu');
  });

  it('is in tune with whatever plays', async () => {
    const d = await desk();
    await d.scene('chase');
    d.run(3);
    const c = pieceOf('chase');
    const { bar, section } = d.audio.soundtrack!.playing(d.now);
    const at = (c.starts[section] / 16 + bar) * 2;
    expect([c.chords[at].name, c.chords[at + 1].name]).toContain(d.audio.soundtrack!.chordAt(d.now).name);
  });
});

describe('a title', () => {
  it('cuts to black, slams with the card, and goes back if nobody says what comes next', async () => {
    const d = await desk();
    await d.scene('dialogue');
    d.run(5);
    // The Announcer begins before the card does.
    d.audio.voice.play('title.cow', { channel: 'announcer' });
    await d.arrive();
    d.run(0.4);
    let mark = d.mark;
    const t = d.now;
    d.audio.setScene('title');
    d.run(0.3);
    expect(d.band(mark).filter((n) => n.at > t + 0.02)).toEqual([]);
    d.cue('titleSlam', 0.55);
    const lead = d.band(mark);
    expect(near(lead[0].at, d.now, 0.02)).toBe(true);
    expect(lead.map((n) => n.what)).toContain('timpani');
    d.run(0.9);
    mark = d.mark;
    d.cue('titleSlam', 1);
    const word = d.band(mark).map((n) => n.what);
    expect(word).toContain('brass');
    const slam = d.now;
    d.run(1.3);
    // The cow has the last word: a slide on the low brass, after the chord.
    expect(d.band(mark).filter((n) => n.what === 'lowBrass').at(-1)!.at).toBeGreaterThan(slam + 1.2);
    d.run(0.7);
    d.cue('titleOut', 1);
    d.run(0.8);
    expect(d.playing).toBe('');
    d.run(1.2);
    expect(d.playing).toBe('dialogue');
    // And that is no news to the mission when it says so itself.
    mark = d.audio.soundtrack!.playing(d.now).bar;
    d.audio.setScene('dialogue');
    d.run(0.1);
    expect(d.audio.soundtrack!.playing(d.now).bar - mark).toBeLessThanOrEqual(1);
  });

  it('is followed by whatever the mission wants', async () => {
    const d = await desk();
    await d.scene('dialogue');
    d.run(3);
    d.audio.setScene('title');
    d.run(3.4);
    d.cue('titleOut', 1);
    d.run(0.4);
    await d.scene('errand');
    d.run(1);
    expect(d.playing).toBe('errand');
  });

  it('gives its answer only when the question mark has come down', async () => {
    const d = await desk();
    await d.scene('finale');
    d.run(8);
    d.audio.setScene('title');
    d.run(1.2);
    d.cue('titleSlam', 1);
    await d.arrive();
    d.run(3.8);
    const mark = d.mark;
    d.cue('questionBounce', 1);
    d.run(1.4);
    const toy = d.band(mark).filter((n) => n.what === 'toyPiano');
    expect(toy.length).toBe(3);
    // Back to everybody, not to the beginning.
    d.run(2);
    d.cue('titleOut', 1);
    d.run(2);
    expect(d.playing).toBe('finale');
    expect(d.audio.soundtrack!.playing(d.now).section).toBeGreaterThan(0);
  });

  it('is the end, after the credits', async () => {
    const d = await desk();
    await d.scene('credits');
    d.run(6);
    d.audio.setScene('title');
    await d.arrive();
    d.run(1.2);
    const mark = d.mark;
    d.cue('titleSlam', 0.2);
    d.run(1.5);
    expect(d.band(mark).map((n) => n.what)).toContain('celesta');
    d.cue('titleOut', 1);
    d.run(12);
    expect(d.playing).toBe('');
  });
});

describe('what the story does to the band', () => {
  it('stops it dead with the needle, and has people talk in silence after that', async () => {
    const d = await desk();
    await d.scene('advert');
    d.run(23);
    const needle = param(d.audio.graph!.music.gain);
    expect(needle.at(d.now)).toBe(1);
    const mark = d.mark;
    d.cue('recordScratch');
    await d.scene('dialogue');
    expect(needle.at(d.now + 0.03)).toBeLessThan(0.01);
    d.run(15);
    expect(d.band(mark)).toEqual([]);
    expect(d.playing).toBe('');
    // The first arm meets no band. The advert goes on where the drums come in.
    d.cue('armPop');
    d.run(2);
    expect(d.band(mark)).toEqual([]);
    d.audio.setScene('advert');
    d.run(1);
    expect(d.audio.soundtrack!.playing(d.now)).toMatchObject({ music: 'advert', section: 1 });
    expect(needle.at(d.now)).toBe(1);
  });

  it('has it fall over when an arm pops, and limp back in', async () => {
    const d = await desk();
    await d.scene('advert');
    d.run(12);
    const mark = d.mark;
    const t = d.now;
    d.cue('armPop');
    d.run(4.5);
    const spill = d.band(mark);
    // One vibraphone has its eyes closed.
    const last = spill.filter((n) => n.what === 'vibes');
    expect(last.length).toBe(3);
    expect(last.at(-1)!.at - t).toBeGreaterThan(1.8);
    expect(spill.filter((n) => n.at > t + 2.5).length).toBeLessThan(3);
    expect(d.playing).toBe('');
    d.run(2);
    expect(d.playing).toBe('limp');
    // Until the set comes down.
    await d.scene('chase');
    d.run(1.5);
    expect(d.playing).toBe('chase');
  });

  it('only squeaks when it is sneaking, and does not notice while people talk', async () => {
    const d = await desk();
    await d.scene('sneak');
    d.run(6);
    const mark = d.mark;
    d.cue('armPop');
    d.run(1);
    expect(d.band(mark).map((n) => n.what)).toContain('squeak');
    d.run(4);
    expect(d.playing).toBe('sneak');
    for (const scene of ['dialogue', 'moon', 'sad'] as const) {
      const e = await desk();
      await e.scene(scene);
      e.run(5);
      e.cue('armPop');
      e.run(0.5);
      expect(e.playing).toBe(scene);
    }
  });

  it('holds its breath after the last high five until everybody jumps up', async () => {
    const d = await desk();
    await d.scene('finale');
    d.run(10);
    const mark = d.mark;
    const t = d.now;
    d.cue('giantFive', 0.8);
    d.cue('crowdCheer', 0.4);
    d.run(4);
    expect(d.band(mark).filter((n) => n.at > t + 0.05)).toEqual([]);
    d.cue('crowdCheer');
    const cheer = d.now;
    d.run(0.5);
    expect(d.audio.soundtrack!.playing(d.now)).toMatchObject({ music: 'finale', section: 2 });
    expect(d.band(mark)[0].at - cheer).toBeLessThan(0.06);
  });
});

describe('the rack', () => {
  it('holds what is played, the titles always, and not much else', async () => {
    const { rack } = rackWith();
    for (const n of STOCK) await rack.prepare(pieceOf(n), true);
    const scenes = (Object.keys(PLAN) as SceneName[]).filter((s) => PLAN[s].piece);
    const finale = pieceOf('finale');
    await rack.prepare(finale);
    rack.hold(finale);
    let files = 0;
    for (const s of scenes)
      for (const n of piecesOf(s)) {
        expect(await rack.prepare(pieceOf(n)), n).toBe(true);
        expect(rack.ready(finale), `the finale during ${n}`).toBe(true);
        for (const t of STOCK) expect(rack.ready(pieceOf(t))).toBe(true);
      }
    rack.release(finale);
    await rack.prepare(pieceOf('dialogue'));
    await rack.prepare(pieceOf('credits'));
    files = Object.entries(SPRITES.packs).filter(([p]) => p.startsWith('band-')).length;
    // Twelve megabytes of takes or what one piece and the titles need; the compressed packs on top.
    expect(rack.memory).toBeLessThan(18e6);
    expect(files).toBeGreaterThan(5);
  });

  it('cuts a take at the same place whatever run-in the decoder kept', async () => {
    for (const extra of [0, 529, 1105]) {
      const { rack } = rackWith(extra);
      await rack.prepare(pieceOf('dialogue'));
      const [id, v] = [...takesOf(pieceOf('dialogue'))][0].split('/');
      const [start, length] = SPRITES.sounds[id][1][Number(v)];
      const b = rack.take(id as never, Number(v))!;
      expect(b.length).toBe(length);
      expect(b.getChannelData(0)[7]).toBeCloseTo(((start + 7) % 1000) / 2000, 6);
    }
  });

  it('fetches a pack once, however many pieces want it', async () => {
    const { rack, log } = rackWith();
    await Promise.all([rack.prepare(pieceOf('advert')), rack.prepare(pieceOf('dialogue')), rack.prepare(pieceOf('advert'))]);
    expect(new Set(log.urls).size).toBe(log.urls.length);
    expect(log.urls[0]).toMatch(/^\/game\/sfx\/band-\w+\.mp3\?v=\w+$/);
  });
});
