import { describe, expect, it } from 'vitest';
import { buildMixGraph, type MixGraph } from '../../src/audio/graph';
import { SPEECH_DUCK, dbToGain } from '../../src/audio/mix';
import type { OfflineContextClass } from '../../src/audio/synth/render';
import { SpeechPlayer, readingTime } from '../../src/audio/voice';
import manifest from '../../src/audio/voiceManifest.json';
import { findLine } from '../../src/story/script';
import { FakeAudioContext, FakeOfflineContext, type FakeParam } from './fakeaudio';

const LINE = 'armsCall.beige';
const LONG = 'advert.zero';
const seconds = (id: string): number => (manifest.lines as unknown as Record<string, [number]>)[id][0];
type Source = { started: number; stopped: number; buffer: unknown };

/** A player with a wall clock the test turns, and nothing to hear. */
function mute() {
  const clock = { t: 100 };
  const player = new SpeechPlayer({ wall: () => clock.t, fetch: null, offlineClass: null });
  return { clock, player };
}

/** A player on a running fake context. Files are as long as the manifest says. */
function loud(o: { fetch?: (url: string) => Promise<Response> } = {}) {
  const clock = { t: 100 };
  const asked: string[] = [];
  const ctx = new FakeAudioContext();
  ctx.state = 'running';
  ctx.currentTime = 5;
  const graph = buildMixGraph(ctx as unknown as BaseAudioContext, ctx.destination as unknown as AudioNode, { musicIR: null, streetIR: null, musicVolume: 1, sfxVolume: 1 });
  const player = new SpeechPlayer({
    base: 'voice/',
    wall: () => clock.t,
    offlineClass: FakeOfflineContext as unknown as OfflineContextClass,
    fetch:
      o.fetch ??
      ((url) => {
        asked.push(url);
        const id = /voice\/(.*)\.mp3/.exec(url)![1];
        return Promise.resolve(new Response(new ArrayBuffer(Math.round(seconds(id) * 1000))));
      }),
  });
  player.attach(ctx as unknown as BaseAudioContext, graph, () => ctx.currentTime, () => ctx.state === 'running');
  const before = ctx.nodes.length;
  const sources = (): Source[] => ctx.nodes.slice(before).filter((n) => 'playbackRate' in n) as unknown as Source[];
  /** Both clocks run. */
  const pass = (s: number): void => {
    clock.t += s;
    ctx.currentTime += s;
    player.update();
  };
  return { clock, ctx, graph, player, asked, sources, pass };
}

const music = (g: MixGraph): number => (g.musicSpeech.gain as unknown as FakeParam).last;
const flush = async (p: SpeechPlayer): Promise<void> => {
  await p.settled();
  await Promise.resolve();
};

describe('the cast without sound', () => {
  it('takes as long as the recording does, on the wall clock', () => {
    const { clock, player } = mute();
    const h = player.play(LINE);
    expect(h.id).toBe(LINE);
    expect(h.playing).toBe(true);
    expect(h.time).toBe(0);
    clock.t += 1;
    expect(h.time).toBeCloseTo(1, 6);
    clock.t += seconds(LINE);
    expect(h.playing).toBe(false);
    expect(h.time).toBeCloseTo(seconds(LINE), 6);
    player.update();
    expect(player.active).toBe(0);
  });

  it('reads out a line nobody has recorded at reading speed', () => {
    const { clock, player } = mute();
    expect(player.duration('nobody.said')).toBeCloseTo(readingTime(''), 6);
    expect(readingTime('Four and a half billion years of nothing')).toBeGreaterThan(readingTime('Oh.'));
    const h = player.play('nobody.said');
    clock.t += 0.5;
    expect(h.playing).toBe(true);
    expect(h.level()).toBeGreaterThanOrEqual(0);
    clock.t += 5;
    expect(h.playing).toBe(false);
  });

  it('moves the mouth with the recording', () => {
    const { clock, player } = mute();
    const h = player.play(LONG);
    let top = 0;
    let low = 1;
    while (h.playing) {
      const v = h.level();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      top = Math.max(top, v);
      low = Math.min(low, v);
      clock.t += 1 / 60;
    }
    expect(top).toBeGreaterThan(0.8);
    expect(low).toBeLessThan(0.05);
    expect(h.level()).toBe(0);
  });

  it('stands still while paused, and a line played meanwhile waits', () => {
    const { clock, player } = mute();
    const h = player.play(LINE);
    clock.t += 0.8;
    player.pause(true);
    clock.t += 60;
    expect(h.time).toBeCloseTo(0.8, 6);
    expect(h.playing).toBe(true);
    expect(h.level()).toBe(0);
    const later = player.play(LONG);
    clock.t += 60;
    player.update();
    expect(later.time).toBe(0);
    expect(later.playing).toBe(true);
    player.pause(true);
    player.pause(false);
    clock.t += 0.5;
    expect(h.time).toBeCloseTo(1.3, 6);
    expect(later.time).toBeCloseTo(0.5, 6);
  });

  it('stops when told to', () => {
    const { player } = mute();
    const a = player.play(LINE);
    const b = player.play(LONG);
    a.stop();
    expect(a.playing).toBe(false);
    expect(b.playing).toBe(true);
    player.stopAll();
    expect(b.playing).toBe(false);
    expect(() => {
      a.stop();
      player.place(a, 0, 3);
      player.stopAll();
      player.preload([LINE, 'nobody.said']);
    }).not.toThrow();
  });
});

describe('the cast with sound', () => {
  it('fetches a line when it is played, waits for it, and starts it from its first sound', async () => {
    const { player, asked, sources, pass } = loud();
    const h = player.play(LINE);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatch(/^voice\/armsCall\.beige\.mp3\?v=[0-9a-f]{8}$/);
    expect(h.playing).toBe(true);
    pass(0.2);
    expect(h.time).toBe(0);
    await flush(player);
    expect(sources()).toHaveLength(1);
    expect(sources()[0].started).toBeCloseTo(5.2, 6);
    pass(0.5);
    expect(h.time).toBeCloseTo(0.5, 6);
  });

  it('plays at once what was preloaded, and does not fetch it twice', async () => {
    const { player, asked, sources, pass } = loud();
    player.preload([LINE, LONG, LINE, 'nobody.said']);
    await flush(player);
    expect(asked).toHaveLength(2);
    const h = player.play(LINE);
    expect(sources()).toHaveLength(1);
    pass(0.25);
    expect(h.time).toBeCloseTo(0.25, 6);
    await flush(player);
    expect(asked).toHaveLength(2);
  });

  it('goes on in silence when a recording is missing or late', async () => {
    const gone = loud({ fetch: () => Promise.resolve(new Response(null, { status: 404 })) });
    const h = gone.player.play(LINE);
    await flush(gone.player);
    gone.pass(1);
    expect(h.time).toBeCloseTo(1, 6);
    expect(gone.sources()).toHaveLength(0);

    const slow = loud({ fetch: () => new Promise(() => {}) });
    const s = slow.player.play(LINE);
    slow.pass(1);
    expect(s.time).toBe(0);
    slow.pass(0.5);
    slow.pass(0.5);
    expect(s.time).toBeCloseTo(0.5, 6);
    slow.pass(10);
    expect(s.playing).toBe(false);
  });

  it('holds the sound when paused and picks it up at the same syllable', async () => {
    const { player, sources, pass, graph } = loud();
    player.preload([LINE]);
    await flush(player);
    const h = player.play(LINE);
    pass(1);
    player.pause(true);
    expect(sources()[0].stopped).toBeGreaterThan(0);
    expect(music(graph)).toBe(1);
    pass(30);
    expect(h.time).toBeCloseTo(1, 6);
    player.pause(false);
    expect(sources()).toHaveLength(2);
    expect(music(graph)).not.toBe(dbToGain(SPEECH_DUCK.musicDb)); // the release after the line is already scheduled
    pass(0.5);
    expect(h.time).toBeCloseTo(1.5, 6);
  });

  it('starts a line played while paused only when the pause is over', async () => {
    const { player, sources, pass } = loud();
    player.preload([LINE]);
    await flush(player);
    player.pause(true);
    const h = player.play(LINE);
    pass(5);
    expect(sources()).toHaveLength(0);
    expect(h.time).toBe(0);
    player.pause(false);
    expect(sources()).toHaveLength(1);
    pass(0.3);
    expect(h.time).toBeCloseTo(0.3, 6);
  });

  it('becomes audible in the middle of a line when sound is unlocked', async () => {
    const { player, ctx, sources, pass, clock } = loud();
    player.preload([LONG]);
    await flush(player);
    ctx.state = 'suspended';
    const h = player.play(LONG);
    expect(sources()).toHaveLength(0);
    clock.t += 1;
    expect(h.time).toBeCloseTo(1, 6);
    ctx.state = 'running';
    pass(0);
    expect(sources()).toHaveLength(1);
    pass(1);
    expect(h.time).toBeCloseTo(2, 6);
  });

  it('makes the music step back for the story, not for a bark', async () => {
    const { player, graph } = loud();
    player.preload([LINE, 'bark.a1']);
    await flush(player);
    const g = graph.musicSpeech.gain as unknown as FakeParam;
    const asked: number[] = [];
    const real = g.setTargetAtTime.bind(g);
    g.setTargetAtTime = (v: number) => {
      asked.push(v);
      return real(v);
    };
    player.play('bark.a1', { channel: 'world' });
    expect(Math.min(1, ...asked)).toBe(1);
    player.play(LINE);
    expect(Math.min(...asked)).toBeCloseTo(dbToGain(SPEECH_DUCK.musicDb), 6);
  });

  it('lets four people shout at once, and keeps a bounded amount in memory', async () => {
    const { player, pass } = loud();
    const barks = Object.keys(manifest.lines).filter((id) => id.startsWith('bark.'));
    const h = barks.slice(0, 6).map((id) => player.play(id));
    expect(h.filter((x) => x.playing)).toHaveLength(4);
    player.stopAll();
    for (const id of Object.keys(manifest.lines).slice(0, 60)) {
      player.play(id);
      await flush(player);
      pass(12);
    }
    expect(player.memory.seconds).toBeLessThanOrEqual(61);
    expect(player.active).toBe(0);
  });

  it('preloads a long scene as room allows, then keeps up', async () => {
    const { player, asked, pass } = loud();
    const scene = Object.keys(manifest.lines).slice(0, 80);
    player.preload(scene);
    await flush(player);
    const first = asked.length;
    expect(first).toBeLessThan(40);
    expect(player.memory.seconds).toBeLessThan(70);
    for (const id of scene.slice(0, 12)) {
      player.play(id);
      pass(12);
      await flush(player);
    }
    expect(asked.length).toBeGreaterThan(first + 6);
  });

  it('follows a speaker around without a word to the garbage collector', async () => {
    const { player, ctx, pass } = loud();
    player.preload(['arms.cat']);
    await flush(player);
    const h = player.play('arms.cat', { channel: 'world' });
    const nodes = ctx.nodes.length;
    for (let i = 0; i < 60; i++) {
      player.place(h, Math.sin(i / 9), 4 + i);
      pass(1 / 60);
    }
    expect(ctx.nodes.length).toBe(nodes);
  });
});

describe('word timings', () => {
  it('has one time for every word, in order, within the line', () => {
    const { player } = mute();
    for (const id of Object.keys(manifest.lines)) {
      const w = player.words(id);
      const said = (findLine(id)!.read ?? findLine(id)!.text).replace(/\[[^\]]*\]/g, ' ').match(/[\p{L}\p{N}’'-]+/gu) ?? [];
      expect(w.length, id).toBe(said.length);
      for (let i = 1; i < w.length; i++) expect(w[i], id).toBeGreaterThan(w[i - 1]);
      expect(w[0], id).toBeGreaterThanOrEqual(0);
      expect(w.at(-1)!, id).toBeLessThan(seconds(id));
    }
  });
});
