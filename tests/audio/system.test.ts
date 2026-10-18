import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type GameEvent } from '../../src/contracts/game';
import type { AudioListenerState } from '../../src/contracts/systems';
import { createAudioSystem, type GameAudio } from '../../src/audio/index';
import { PAUSE, SFX_MIX, dbToGain } from '../../src/audio/mix';
import type { AudioContextClass } from '../../src/audio/system';
import type { OfflineContextClass } from '../../src/audio/synth/render';
import { CHORDS, isAvoid } from '../../src/audio/theory';
import { FakeAudioContext, FakeBuffer, FakeOfflineContext, type FakeParam } from './fakeaudio';

const v0 = { x: 0, y: 0, z: 0 };
const systems: GameAudio[] = [];
afterEach(() => {
  for (const s of systems.splice(0)) s.dispose();
});

function listener(over: Partial<AudioListenerState> = {}): AudioListenerState {
  return { speed: 25, altitude: 10, flow: 50, flowLevel: 1, swinging: true, falling: false, diving: false, wallProximity: 0, daylight: 0.5, surroundings: 'street', grounded: false, throttle: 0, drift: 0, driftLevel: 0, boost: 0, ...over };
}

async function running(seed = 1): Promise<{ audio: GameAudio; ctx: FakeAudioContext }> {
  const audio = createAudioSystem({
    seed,
    contextClass: FakeAudioContext as unknown as AudioContextClass,
    offlineClass: FakeOfflineContext as unknown as OfflineContextClass,
    autoUnlock: false,
  });
  systems.push(audio);
  await audio.ready;
  await audio.unlock();
  return { audio, ctx: audio.context as unknown as FakeAudioContext };
}

describe('audio system without Web Audio', () => {
  it('turns every call into a safe no-op', async () => {
    const audio = createAudioSystem({ contextClass: null, offlineClass: null });
    systems.push(audio);
    expect(audio.state).toBe('unavailable');
    await expect(audio.unlock()).resolves.toBeUndefined();
    await audio.ready;
    expect(audio.bank.stats.error).toBeTruthy();
    expect(() => {
      audio.applySettings(DEFAULT_SETTINGS);
      audio.setScene('play');
      audio.onEvent({ type: 'lineFired', hand: 'left', target: v0 });
      for (let i = 0; i < 100; i++) audio.update(1 / 60, listener());
      audio.suspend();
      audio.resume();
      audio.info();
    }).not.toThrow();
  });

  it('survives a context that cannot be created', async () => {
    class Broken {
      constructor() {
        throw new Error('no audio device');
      }
    }
    const audio = createAudioSystem({ contextClass: Broken as unknown as AudioContextClass, offlineClass: null, autoUnlock: false });
    systems.push(audio);
    expect(audio.state).toBe('locked');
    await audio.unlock();
    expect(audio.state).toBe('unavailable');
    expect(() => audio.update(1 / 60, listener())).not.toThrow();
  });
});

describe('audio system', () => {
  it('stays locked until unlock, which plays a silent buffer first and starts the context', async () => {
    const audio = createAudioSystem({
      contextClass: FakeAudioContext as unknown as AudioContextClass,
      offlineClass: FakeOfflineContext as unknown as OfflineContextClass,
      autoUnlock: false,
    });
    systems.push(audio);
    expect(audio.state).toBe('locked');
    expect(audio.context).toBeNull();
    await audio.unlock();
    expect(audio.state).toBe('running');
    const ctx = audio.context as unknown as FakeAudioContext;
    // The iOS kick: a one-sample buffer on the destination, started immediately.
    const kick = ctx.nodes.find((n) => 'buffer' in n && (n as unknown as { buffer: FakeBuffer | null }).buffer?.length === 1) as unknown as {
      started: number;
      outputs: unknown[];
    };
    expect(kick).toBeTruthy();
    expect(kick.started).toBe(0);
    expect(kick.outputs).toContain(ctx.destination);
  });

  it('creates no nodes in update() while the audio clock stands still', async () => {
    const { audio, ctx } = await running();
    audio.setScene('play');
    // At night: no birds, whose calls are the one timer-driven one-shot update() starts.
    audio.update(1 / 60, listener({ daylight: -1 }));
    const before = ctx.nodes.length;
    for (let i = 0; i < 2000; i++) audio.update(1 / 60, listener({ daylight: -1, speed: 20 + (i % 30), wallProximity: (i % 7) / 7 }));
    expect(ctx.nodes.length).toBe(before);
  });

  it('starts a bird now and then by day near the ground, one source each', async () => {
    const { audio, ctx } = await running();
    audio.setScene('play');
    audio.update(1 / 60, listener({ daylight: 1, altitude: 2 }));
    const before = ctx.nodes.length;
    for (let i = 0; i < 60 * 60; i++) {
      ctx.currentTime += 1 / 60;
      audio.update(1 / 60, listener({ daylight: 1, altitude: 2, speed: 0, swinging: false }));
    }
    // Count only the birds' sources (the music schedules its own notes as the clock runs).
    const bird = new Set<unknown>(audio.bank.birds);
    const birds = ctx.nodes.slice(before).filter((n) => bird.has((n as unknown as { buffer?: unknown }).buffer)).length;
    expect(birds).toBeGreaterThan(5);
    expect(birds).toBeLessThan(60);
  });

  it('schedules music by audio time, whatever the frame rate', async () => {
    const counts: number[] = [];
    for (const fps of [30, 60, 144]) {
      const { audio, ctx } = await running(7);
      audio.setScene('play');
      const before = ctx.nodes.length;
      const frames = fps * 10;
      for (let f = 0; f < frames; f++) {
        ctx.currentTime = f / fps;
        audio.update(1 / fps, listener({ flowLevel: 3, flow: 95, daylight: -1, altitude: 200 }));
      }
      counts.push(ctx.nodes.length - before);
    }
    expect(counts[0]).toBeGreaterThan(200);
    for (const c of counts) expect(Math.abs(c - counts[0])).toBeLessThanOrEqual(counts[0] * 0.03);
  });

  it('keeps time through a hitch: no burst of late notes', async () => {
    const { audio, ctx } = await running(3);
    audio.setScene('play');
    for (let f = 0; f < 120; f++) {
      ctx.currentTime = f / 60;
      audio.update(1 / 60, listener({ flowLevel: 3 }));
    }
    const before = ctx.nodes.length;
    // Two seconds pass without a frame.
    ctx.currentTime += 2;
    audio.update(2, listener({ flowLevel: 3 }));
    const sources = ctx.nodes.slice(before).filter((n) => 'started' in n) as unknown as { started: number }[];
    // Only what is due in the lookahead window is scheduled, and nothing in the past.
    for (const s of sources) expect(s.started).toBeGreaterThanOrEqual(ctx.currentTime - 0.051);
    expect(sources.length).toBeLessThan(120);
  });

  it('limits voices: a storm of one effect never sounds more than its cap', async () => {
    const { audio } = await running();
    for (let i = 0; i < 100; i++) audio.onEvent({ type: 'lineFired', hand: i % 2 ? 'left' : 'right', target: v0 });
    expect(audio.info().voices).toBeLessThanOrEqual(SFX_MIX.thwip.maxVoices);
    for (let i = 0; i < 60; i++) audio.onEvent({ type: 'footstep', foot: 'left', surface: 'ground', speed: 10 });
    for (let i = 0; i < 60; i++) audio.onEvent({ type: 'landed', impact: 20, surface: 'roof', roll: false });
    expect(audio.info().voices).toBeLessThanOrEqual(SFX_MIX.thwip.maxVoices + SFX_MIX.stepGround.maxVoices + SFX_MIX.landHeavy.maxVoices);
  });

  it('ducks and muffles the music in pause, and restores it', async () => {
    const { audio } = await running();
    audio.setScene('play');
    const g = audio.graph!;
    const p = (x: AudioParam) => x as unknown as FakeParam;
    audio.setScene('pause');
    expect(p(g.musicScene.gain).last).toBeCloseTo(dbToGain(PAUSE.musicDb), 6);
    expect(p(g.musicPause.frequency).last).toBe(PAUSE.musicCutoff);
    expect(p(g.worldPause.frequency).last).toBe(PAUSE.worldCutoff);
    const uiEvents = p(g.uiVolume.gain).events;
    audio.setScene('play');
    expect(p(g.musicScene.gain).last).toBe(1);
    expect(p(g.musicPause.frequency).last).toBe(20000);
    expect(p(g.uiVolume.gain).events).toBe(uiEvents);
  });

  it('maps the volume settings onto the buses with the dB curve', async () => {
    const { audio } = await running();
    audio.applySettings({ ...DEFAULT_SETTINGS, musicVolume: 0.5, sfxVolume: 0 });
    const g = audio.graph!;
    expect((g.musicVolume.gain as unknown as FakeParam).last).toBeCloseTo(0.25, 9);
    expect((g.sfxVolume.gain as unknown as FakeParam).last).toBe(0);
    expect((g.uiVolume.gain as unknown as FakeParam).last).toBe(0);
  });

  it('suspends and resumes the context with the app', async () => {
    const { audio, ctx } = await running();
    audio.suspend();
    await Promise.resolve();
    expect(ctx.state).toBe('suspended');
    expect(audio.state).toBe('suspended');
    audio.resume();
    await Promise.resolve();
    expect(audio.state).toBe('running');
  });

  it('chimes on the current chord, one step higher per perfect in a row', async () => {
    const { audio, ctx } = await running(11);
    audio.setScene('play');
    const midiOf = new Map<unknown, number>();
    audio.bank.notes.bell.forEach((b, m) => b && midiOf.set(b, m));
    let last = -1;
    for (let streak = 1; streak <= 6; streak++) {
      for (let f = 0; f < 30; f++) {
        ctx.currentTime += 1 / 60;
        audio.update(1 / 60, listener());
      }
      const before = ctx.nodes.length;
      const event: GameEvent = { type: 'lineReleased', hand: 'left', quality: 1, perfect: true, boost: 6, streak };
      audio.onEvent(event);
      const bells = ctx.nodes
        .slice(before)
        .map((n) => midiOf.get((n as unknown as { buffer?: unknown }).buffer))
        .filter((m): m is number => m !== undefined);
      expect(bells.length).toBeGreaterThanOrEqual(2);
      const main = bells[0];
      const chord = audio.music!.chordAt(ctx.currentTime);
      expect(chord.ladder).toContain(main);
      expect(isAvoid(chord, bells[1])).toBe(false);
      if (last >= 0) expect(main).toBeGreaterThan(last);
      last = main;
    }
    expect(Object.values(CHORDS)).toContain(audio.music!.chordAt(ctx.currentTime));
  });

  it('never throws from onEvent for any event, even before the bank is ready', async () => {
    const audio = createAudioSystem({
      contextClass: FakeAudioContext as unknown as AudioContextClass,
      offlineClass: FakeOfflineContext as unknown as OfflineContextClass,
      autoUnlock: false,
    });
    systems.push(audio);
    await audio.unlock();
    const events: GameEvent[] = [
      { type: 'challengeEnd', id: 'x', time: 1, medal: 'gold', best: true },
      { type: 'ringPassed', index: 3, total: 4 },
      { type: 'collect', kind: 'spark', id: 1, count: 9, total: 9 },
      { type: 'nearMiss', distance: 0.5, speed: 40 },
      { type: 'ui', action: 'toggle' },
    ];
    expect(() => events.forEach((e) => audio.onEvent(e))).not.toThrow();
    await audio.ready;
    expect(() => events.forEach((e) => audio.onEvent(e))).not.toThrow();
  });
});
