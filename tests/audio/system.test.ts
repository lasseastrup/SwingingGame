import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type GameEvent } from '../../src/contracts/game';
import type { AudioListenerState } from '../../src/contracts/systems';
import { createAudioSystem, type GameAudio } from '../../src/audio/index';
import { PAUSE, SFX_MIX, dbToGain } from '../../src/audio/mix';
import { pieceOf } from '../../src/audio/score/pieces';
import type { AudioContextClass } from '../../src/audio/system';
import type { OfflineContextClass } from '../../src/audio/synth/render';
import { CHORDS, isAvoid } from '../../src/audio/theory';
import { DEFAULT_LOADOUT } from '../../src/contracts/cosmetics';
import { FOLEY_PACKS } from '../../src/audio/foley';
import { FakeAudioContext, FakeBuffer, FakeOfflineContext, type FakeParam } from './fakeaudio';
import { bankWith, rackWith } from './fakesprites';

const v0 = { x: 0, y: 0, z: 0 };
const systems: GameAudio[] = [];
afterEach(() => {
  for (const s of systems.splice(0)) s.dispose();
});

function listener(over: Partial<AudioListenerState> = {}): AudioListenerState {
  return { speed: 25, altitude: 10, flow: 50, flowLevel: 1, swinging: true, falling: false, diving: false, wallProximity: 0, daylight: 0.5, surroundings: 'street', grounded: false, throttle: 0, drift: 0, driftLevel: 0, boost: 0, ...over };
}

/** With the workshop's packs already there when asked for them by name. */
async function running(seed = 1, packs: string[] = []): Promise<{ audio: GameAudio; ctx: FakeAudioContext }> {
  const audio = createAudioSystem({
    seed,
    sprites: (await bankWith(packs)).bank,
    contextClass: FakeAudioContext as unknown as AudioContextClass,
    offlineClass: FakeOfflineContext as unknown as OfflineContextClass,
    autoUnlock: false,
  });
  systems.push(audio);
  await audio.ready;
  await audio.unlock();
  return { audio, ctx: audio.context as unknown as FakeAudioContext };
}

describe('what is fetched while the menu is up', () => {
  it('is all the story’s first minute needs, before anybody has touched the screen', async () => {
    const { rack } = rackWith();
    const { bank } = await bankWith([]);
    const audio = createAudioSystem({
      rack,
      sprites: bank,
      stockUp: true,
      contextClass: FakeAudioContext as unknown as AudioContextClass,
      offlineClass: FakeOfflineContext as unknown as OfflineContextClass,
      autoUnlock: false,
    });
    systems.push(audio);
    expect(audio.state).toBe('locked');
    await vi.waitFor(() => expect(['titleWord', 'advert', 'spill', 'limp', 'dialogue'].filter((n) => !rack.ready(pieceOf(n)))).toEqual([]), 5000);
    expect(audio.state).toBe('locked');
    expect(FOLEY_PACKS.filter((p) => !bank.held.includes(p))).toEqual([]);
  });
});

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

  it('drives the engine from the listener: its pitch follows the speed, the drift adds the tyres', async () => {
    const { audio, ctx } = await running();
    audio.setScene('play');
    const car = audio.bank.car!;
    expect(car).toBeTruthy();
    const sourceOf = (buf: AudioBuffer) => ctx.nodes.find((n) => (n as unknown as { buffer?: unknown }).buffer === buf) as unknown as { playbackRate: FakeParam; outputs: { gain: FakeParam }[]; loop: boolean };
    const low = sourceOf(car.engineLow);
    const high = sourceOf(car.engineHigh);
    const squeal = sourceOf(car.squeal);
    expect(low.loop && high.loop && squeal.loop).toBe(true);
    // The engine's firing frequency, as the two loops play it.
    const firing = (): number => low.playbackRate.last * car.engineLowHz;
    const drive = (over: Partial<AudioListenerState>, seconds: number): void => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        ctx.currentTime += 1 / 60;
        audio.update(1 / 60, listener({ swinging: false, grounded: true, ...over }));
      }
    };
    drive({ speed: 0, throttle: 0 }, 2);
    const idle = firing();
    expect(high.playbackRate.last * car.engineHighHz).toBeCloseTo(idle, 6);
    drive({ speed: 10, throttle: 1 }, 2);
    const mid = firing();
    drive({ speed: 21, throttle: 1 }, 2);
    const top = firing();
    expect(mid).toBeGreaterThan(idle * 1.5);
    expect(top).toBeGreaterThan(mid * 1.3);
    expect(audio.info().engine.hz).toBeCloseTo(top, 0);
    // Gripping, the squeal is silent; sliding, it sings.
    expect(squeal.outputs[0].gain.last).toBe(0);
    drive({ speed: 18, throttle: 1, drift: 0.8, driftLevel: 1 }, 0.5);
    expect(squeal.outputs[0].gain.last).toBeGreaterThan(0);
  });

  it('silences the car in pause and in the menu, and brings it back in play', async () => {
    const { audio, ctx } = await running();
    audio.setScene('play');
    const car = audio.bank.car!;
    // Each loop's last gain before the effects bus: its level in the mix.
    const world = audio.graph!.world as unknown;
    type Node = { outputs: unknown[]; gain?: FakeParam; frequency?: unknown };
    const levelOf = (buf: AudioBuffer): FakeParam => {
      let n = ctx.nodes.find((x) => (x as unknown as { buffer?: unknown }).buffer === buf) as unknown as Node | undefined;
      let g: FakeParam | null = null;
      for (let i = 0; i < 6 && n; i++) {
        if (n.gain && !n.frequency) g = n.gain;
        if (n.outputs.includes(world)) break;
        n = n.outputs[0] as Node;
      }
      return g!;
    };
    const gains = [car.engineLow, car.roar, car.scrub, car.squeal, car.sparks].map(levelOf);
    const loud = { swinging: false, grounded: true, speed: 20, throttle: 1, drift: 0.9, driftLevel: 3 as const, boost: 0.8 };
    const run = (seconds: number): void => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        ctx.currentTime += 1 / 60;
        audio.update(1 / 60, listener(loud));
      }
    };
    run(0.3);
    for (const g of gains) expect(g.last).toBeGreaterThan(0);
    audio.setScene('pause');
    run(0.5);
    for (const g of gains) expect(g.last).toBe(0);
    audio.setScene('play');
    run(0.3);
    expect(gains[0].last).toBeGreaterThan(0);
    audio.setScene('menu');
    run(0.5);
    for (const g of gains) expect(g.last).toBe(0);
  });

  it('creates no nodes in update() while driving, drifting and boosting', async () => {
    const { audio, ctx } = await running();
    audio.setScene('play');
    audio.update(1 / 60, listener({ daylight: -1 }));
    const before = ctx.nodes.length;
    for (let i = 0; i < 3000; i++) {
      audio.update(
        1 / 60,
        listener({ daylight: -1, grounded: i % 400 < 300, speed: (i % 600) / 30, throttle: (i % 90) / 90, drift: i % 200 < 80 ? 0.6 : 0, driftLevel: ((i >> 5) % 4) as 0 | 1 | 2 | 3, boost: i % 500 < 40 ? 1 : 0 }),
      );
    }
    expect(ctx.nodes.length).toBe(before);
  });

  it('honks at a near miss, but not again within its gap', async () => {
    const { audio, ctx } = await running();
    audio.setScene('play');
    const horns = new Set<unknown>(audio.bank.sfx.get('horn'));
    const count = (): number => ctx.nodes.filter((n) => horns.has((n as unknown as { buffer?: unknown }).buffer)).length;
    audio.onEvent({ type: 'nearMiss', distance: 0.5, speed: 30 });
    expect(count()).toBe(1);
    for (let i = 0; i < 5; i++) {
      ctx.currentTime += 1.5;
      audio.onEvent({ type: 'nearMiss', distance: 0.5, speed: 30 });
    }
    expect(count()).toBe(1);
    ctx.currentTime += SFX_MIX.horn.minGap;
    audio.onEvent({ type: 'nearMiss', distance: 0.5, speed: 30 });
    expect(count()).toBe(2);
  });

  const last = (p: AudioParam): number => (p as unknown as FakeParam).last;
  const buffers = (ctx: FakeAudioContext, from: number): FakeBuffer[] => ctx.nodes.slice(from).flatMap((n) => (n as unknown as { buffer?: FakeBuffer | null }).buffer ?? []);
  const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 30));

  it('sounds the horn it was given, and the old one until that has arrived', async () => {
    const { audio, ctx } = await running();
    audio.applyLoadout({ ...DEFAULT_LOADOUT, horn: 'moo' });
    let from = ctx.nodes.length;
    audio.horn();
    expect(audio.bank.sfx.get('horn')).toContain(buffers(ctx, from)[0]);
    await settle();
    expect(audio.sprites.has('horn-moo')).toBe(true);
    ctx.currentTime += 1;
    from = ctx.nodes.length;
    audio.horn();
    expect(buffers(ctx, from)[0]).toBe(audio.sprites.buffer(audio.context!, 'horn-moo', 0));
    // A near miss leans on it too, but only now and then.
    ctx.currentTime += 1;
    from = ctx.nodes.length;
    for (let i = 0; i < 5; i++) {
      audio.onEvent({ type: 'nearMiss', distance: 0.5, speed: 40 });
      ctx.currentTime += 1;
    }
    expect(buffers(ctx, from).filter((b) => b === (audio.sprites.buffer(audio.context!, 'horn-moo', 0) as unknown)).length).toBe(1);
  });

  /** Tells what of the workshop's has been started while `act` ran, five seconds after the last time. */
  const listening = (audio: GameAudio, ctx: FakeAudioContext): ((act: () => void, after?: number) => string[]) => {
    const names = new Map<unknown, string>();
    const buffer = audio.sprites.buffer.bind(audio.sprites);
    audio.sprites.buffer = (c, id, take) => {
      const b = buffer(c, id, take);
      if (b) names.set(b, id);
      return b;
    };
    return (act, after = 5) => {
      ctx.currentTime += after;
      const from = ctx.nodes.length;
      act();
      return ctx.nodes.slice(from).flatMap((n) => names.get((n as unknown as { buffer?: unknown }).buffer ?? null) ?? []);
    };
  };

  it('hears two or three people where it is only two or three, and the street when the story wants the street', async () => {
    const { audio, ctx } = await running(1, ['people', 'crowd', 'hands']);
    const at = { x: 3, y: 0, z: 0 };
    const listen = listening(audio, ctx);
    const heard = (...events: GameEvent[]): string[] => listen(() => events.forEach((e) => audio.onEvent(e)));
    // Somebody on the pavement looks up. Everybody does.
    expect(heard({ type: 'cue', cue: 'crowdGasp', position: at, strength: 0.45 })).toEqual(['ooh']);
    expect(heard({ type: 'cue', cue: 'crowdGasp', position: at })).toEqual(['gasp']);
    // The one whose hand it was is glad about it, however fast that was; a high street can still be won over.
    const five: GameEvent = { type: 'highFive', hand: 'left', position: at, quality: 0.5, chain: 1 };
    expect(heard(five, { type: 'cue', cue: 'crowdCheer', position: at, strength: 0.9 })).toContain('woo');
    expect(heard({ type: 'cue', cue: 'crowdCheer', position: at, strength: 0.9 })).toEqual(['cheer', 'clap']);
    expect(heard(five, { type: 'cue', cue: 'crowdCheer', position: at })).toContain('cheer');
  });

  it('hears nobody of the city while there is no city, on a set', async () => {
    const { audio, ctx } = await running(1, ['people', 'crowd', 'things', 'story']);
    const at = { x: 3, y: 0, z: 0 };
    const listen = listening(audio, ctx);
    const play = (): string[] =>
      listen(() => {
        audio.onEvent({ type: 'cue', cue: 'crowdGasp', position: at, strength: 0.45 });
        audio.onEvent({ type: 'cue', cue: 'honk', position: at });
        audio.onEvent({ type: 'cue', cue: 'armPop' });
      });
    audio.setScene('advert');
    audio.update(1 / 60, listener(), null);
    expect(play()).toEqual(['armPop']);
    audio.setScene('play');
    audio.update(1 / 60, listener(), { position: v0, right: { x: 1, y: 0, z: 0 } });
    expect(new Set(play())).toEqual(new Set(['ooh', 'hornCar', 'armPop']));
    // Whoever says nothing about ears has not said that there is no city.
    audio.update(1 / 60, listener());
    expect(new Set(play())).toEqual(new Set(['ooh', 'hornCar', 'armPop']));
  });

  it('rings for something new to do, not for every hand that is counted', async () => {
    const { audio, ctx } = await running(1, ['story']);
    const listen = listening(audio, ctx);
    const next = (): void => audio.onEvent({ type: 'objective' });
    expect(listen(next)).toEqual(['objective']);
    for (let i = 0; i < 12; i++) expect(listen(next, 1.5)).toEqual([]);
    expect(listen(next, 6)).toEqual(['objective']);
  });

  it('swaps the engine for the one it was given, and back', async () => {
    const { audio, ctx } = await running();
    audio.setScene('play');
    const drive = (seconds: number): void => {
      for (let t = 0; t < seconds; t += 1 / 60) {
        ctx.currentTime += 1 / 60;
        audio.update(1 / 60, listener({ swinging: false, grounded: true, speed: 21, throttle: 1 }));
      }
    };
    const loop = (buffer: unknown) =>
      ctx.nodes.find((n) => (n as unknown as { buffer?: unknown }).buffer === buffer) as unknown as { playbackRate: FakeParam; stopped: number; outputs: { outputs: { gain: FakeParam }[] }[] };
    const petrol = (): number => (loop(audio.bank.car!.engineLow).outputs[0].outputs[0] as unknown as { outputs: { gain: FakeParam }[] }).outputs[0].gain.last;
    drive(1);
    expect(petrol()).toBeGreaterThan(0.05);
    audio.applyLoadout({ ...DEFAULT_LOADOUT, engine: 'kazoo' });
    await settle();
    drive(1);
    const kazoo = loop(audio.sprites.buffer(audio.context!, 'engine-kazoo', 0));
    expect(petrol()).toBe(0);
    expect(kazoo.outputs[0].outputs[0].gain.last).toBeGreaterThan(0.02);
    // Flat out it plays well above its own pitch.
    expect(kazoo.playbackRate.last).toBeGreaterThan(1.6);
    audio.setScene('pause');
    drive(0.5);
    expect(kazoo.outputs[0].outputs[0].gain.last).toBe(0);
    audio.setScene('play');
    audio.applyLoadout(DEFAULT_LOADOUT);
    drive(1);
    expect(kazoo.stopped).toBeGreaterThan(0);
    expect(petrol()).toBeGreaterThan(0.05);
  });

  it('fills the street with people, and hollows it out when the Moon pulls', async () => {
    const { audio, ctx } = await running(1, [...FOLEY_PACKS]);
    audio.setScene('play');
    const street = (over: Partial<AudioListenerState>): void => {
      for (let i = 0; i < 60; i++) {
        ctx.currentTime += 1 / 60;
        audio.update(1 / 60, listener({ altitude: 1, ...over }));
      }
    };
    const murmur = ctx.nodes.find((n) => (n as unknown as { buffer?: FakeBuffer | null }).buffer?.duration === 9) as unknown as { outputs: { outputs: { gain: FakeParam }[] }[] };
    const level = (): number => murmur.outputs[0].outputs[0].gain.last;
    street({ crowd: 0 });
    expect(level()).toBeLessThan(0.001);
    street({ crowd: 1 });
    const crowded = level();
    expect(crowded).toBeGreaterThan(0.05);
    street({ crowd: 1, altitude: 90 });
    expect(level()).toBeLessThan(0.001);
    expect(last(audio.graph!.worldLift.frequency)).toBeCloseTo(20000, 0);
    street({ crowd: 1, lift: 1 });
    expect(level()).toBeLessThan(crowded * 0.4);
    expect(last(audio.graph!.worldLift.frequency)).toBeCloseTo(2000, 0);
  });

  it('empties the world after the giant high five, and lets it come back', async () => {
    const { audio, ctx } = await running(1, ['big']);
    audio.setScene('play');
    const from = ctx.nodes.length;
    const before = (audio.graph!.worldHush.gain as unknown as FakeParam).events;
    audio.onEvent({ type: 'cue', cue: 'giantFive' });
    const played = ctx.nodes.slice(from).filter((n) => 'started' in n && (n as unknown as { buffer: FakeBuffer | null }).buffer?.sampleRate === 32000) as unknown as { started: number }[];
    expect(played.map((s) => s.started - ctx.currentTime)).toEqual([0, 1.15]);
    expect((audio.graph!.worldHush.gain as unknown as FakeParam).events).toBeGreaterThan(before);
    // The last thing scheduled is its return.
    expect(last(audio.graph!.worldHush.gain)).toBe(1);
    expect(last(audio.graph!.musicDuck.gain)).toBe(1);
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
      { type: 'highFive', hand: 'left', position: v0, quality: 1, chain: 10 },
      { type: 'vehicleHit', vehicle: 'icecream', position: v0, speed: 20, how: 'slap' },
      { type: 'cue', cue: 'armPop' },
      { type: 'cue', cue: 'recordScratch' },
      { type: 'cue', cue: 'giantFive' },
      { type: 'missionEnd', id: 'x', success: true },
    ];
    expect(() => events.forEach((e) => audio.onEvent(e))).not.toThrow();
    await audio.ready;
    expect(() => events.forEach((e) => audio.onEvent(e))).not.toThrow();
  });
});
