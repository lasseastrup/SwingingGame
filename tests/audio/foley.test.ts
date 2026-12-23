import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FOLEY, FOLEY_IDS, FOLEY_LOOPS, FOLEY_PACKS, RING_ROOTS, foleyGainDb, ladderNote, ringTake, type FoleyId } from '../../src/audio/foley';
import { FoleyPlayer } from '../../src/audio/foleyplayer';
import { ENGINE_LOOPS, SFX_IDS } from '../../src/audio/mix';
import { SfxPlayer } from '../../src/audio/sfxplayer';
import { SPRITES, SpriteBank, findClick } from '../../src/audio/sprites';
import { TONIC, inKey, isChordTone } from '../../src/audio/theory';
import { CATALOGUE } from '../../src/meta/catalogue';
import { FakeBaseContext, type FakeBuffer, type FakeParam } from './fakeaudio';
import { bankWith } from './fakesprites';

const takes = (id: string): number => SPRITES.sounds[id][1].length;
/** The band's instruments (src/audio/score) come out of the same workshop, in packs of their own. */
const isBand = (pack: string): boolean => pack.startsWith('band-');

describe('the packs', () => {
  it('hold every sound the mix names, and nothing it does not', () => {
    const effects = Object.keys(SPRITES.sounds).filter((id) => !isBand(SPRITES.sounds[id][0]));
    expect([...FOLEY_IDS, ...FOLEY_LOOPS].sort()).toEqual(effects.sort());
    // The two kinds of effect share the players: an id must mean one thing.
    for (const id of FOLEY_IDS) expect((SFX_IDS as readonly string[]).includes(id), id).toBe(false);
  });

  it('are the files the manifest describes', () => {
    const dir = new URL('../../public/sfx/', import.meta.url);
    expect(readdirSync(dir).filter((f) => f.endsWith('.mp3')).sort()).toEqual(Object.keys(SPRITES.packs).map((n) => `${n}.mp3`).sort());
    for (const [name, [hash]] of Object.entries(SPRITES.packs)) {
      const file = readFileSync(new URL(`${name}.mp3`, dir));
      expect(createHash('sha256').update(file).digest('hex').slice(0, 8), name).toBe(hash);
    }
  });

  it('keep their sounds inside them, apart from each other', () => {
    const places = new Map<string, [number, number, string][]>();
    for (const [id, [pack, list]] of Object.entries(SPRITES.sounds)) {
      expect(SPRITES.packs[pack], id).toBeTruthy();
      expect(list.length, id).toBeLessThan(16);
      for (const [start, length, loud] of list) {
        expect(length / SPRITES.rate, id).toBeGreaterThan(0.02);
        expect(loud, id).toBeLessThan(0);
        expect(loud, id).toBeGreaterThan(-45);
        places.set(pack, [...(places.get(pack) ?? []), [start, start + length, id]]);
      }
    }
    for (const [pack, list] of places) {
      list.sort((a, b) => a[0] - b[0]);
      expect(list[0][0]).toBeGreaterThan(SPRITES.packs[pack][3]);
      expect(list.at(-1)![1]).toBeLessThanOrEqual(SPRITES.packs[pack][1] * SPRITES.rate);
      for (let i = 1; i < list.length; i++) expect(list[i][0], `${list[i - 1][2]} then ${list[i][2]}`).toBeGreaterThanOrEqual(list[i - 1][1]);
    }
  });

  it('are all fetched: with the game, or with the horn and the engine', () => {
    const packs = new Set(Object.keys(SPRITES.packs).filter((p) => !isBand(p)));
    for (const p of FOLEY_PACKS) expect(packs.delete(p), p).toBe(true);
    for (const item of CATALOGUE) {
      if (item.slot === 'horn') expect(packs.delete(`horn-${item.id}`), item.id).toBe(true);
      if (item.slot === 'engine' && item.id !== 'petrol') {
        expect(packs.delete(`engine-${item.id}`), item.id).toBe(true);
        expect(ENGINE_LOOPS[item.id as keyof typeof ENGINE_LOOPS], item.id).toBeTruthy();
      }
    }
    expect([...packs]).toEqual([]);
  });
});

describe('the mix of the workshop', () => {
  it('asks for no more gain than the limiter can swallow', () => {
    for (const id of FOLEY_IDS)
      for (let t = 0; t < takes(id); t++) {
        const g = foleyGainDb(id, SPRITES.sounds[id][1][t][2]);
        expect(g, id).toBeLessThan(5);
        expect(g, id).toBeGreaterThan(-32);
      }
  });

  it('puts the high five above everything that is not the story’s', () => {
    for (const id of FOLEY_IDS) if (FOLEY[id].group === 'world' && !/^five|^splat|^clamp/.test(id)) expect(FOLEY[id].lufs, id).toBeLessThan(FOLEY.five.lufs);
    expect(FOLEY.fivePerfect.lufs).toBeGreaterThan(FOLEY.five.lufs);
    expect(FOLEY.giantFive.lufs).toBe(Math.max(...FOLEY_IDS.map((id) => FOLEY[id].lufs)));
  });

  it('climbs a ladder that stays in the music’s key', () => {
    for (let i = 0; i < 60; i++) expect(inKey(ladderNote(i))).toBe(true);
    for (const root of RING_ROOTS) expect(inKey(root)).toBe(true);
    expect(ringTake(74)).toBe(0);
    expect(ringTake(83)).toBe(1);
    expect(ringTake(98)).toBe(2);
  });
});

describe('the sprite bank', () => {
  it('finds a sound at the same place whatever run-in the decoder kept', async () => {
    const ctx = new FakeBaseContext() as unknown as BaseAudioContext;
    for (const extra of [0, 529, 1105]) {
      const { bank, log } = await bankWith(['hands'], extra);
      expect(log.urls[0]).toBe(`/game/sfx/hands.mp3?v=${SPRITES.packs.hands[0]}`);
      const [start, length] = SPRITES.sounds.five[1][2];
      const buf = bank.buffer(ctx, 'five', 2)!;
      expect(buf.length).toBe(length);
      expect(buf.sampleRate).toBe(SPRITES.rate);
      expect(buf.getChannelData(0)[0]).toBeCloseTo((start % 1000) / 2000, 3);
      expect(buf.getChannelData(0)[length - 1]).toBeCloseTo(((start + length - 1) % 1000) / 2000, 3);
    }
  });

  it('fetches a pack once, however often it is asked for', async () => {
    const { bank, log } = await bankWith([]);
    await Promise.all([bank.load('horn-moo'), bank.load('horn-moo'), bank.load('horn-moo')]);
    await bank.load('horn-moo');
    expect(log.urls.length).toBe(1);
    expect(bank.has('horn-moo')).toBe(true);
    expect(bank.has('five')).toBe(false);
  });

  it('hands out the same buffer again, and forgets the ones nobody asks for', async () => {
    const ctx = new FakeBaseContext() as unknown as BaseAudioContext;
    const { bank } = await bankWith(['hands', 'big', 'crowd', 'story']);
    const first = bank.buffer(ctx, 'five', 0);
    expect(bank.buffer(ctx, 'five', 0)).toBe(first);
    const packs = bank.memory;
    for (const id of FOLEY_IDS) if (bank.has(id)) for (let t = 0; t < takes(id); t++) bank.buffer(ctx, id, t);
    // Four megabytes of buffers at most, and whatever the last one was.
    expect(bank.memory - packs).toBeLessThan(4.5e6);
    expect(bank.buffer(ctx, 'five', 0)).not.toBe(first);
    const before = bank.memory;
    bank.drop('big');
    expect(bank.memory).toBeLessThan(before);
    expect(bank.buffer(ctx, 'giantFive', 0)).toBeNull();
  });

  it('is quietly empty without a network or without Web Audio', async () => {
    const none = new SpriteBank({ fetch: null });
    expect(await none.load('hands')).toBe(false);
    expect(none.buffer(new FakeBaseContext() as unknown as BaseAudioContext, 'five', 0)).toBeNull();
    const { bank } = await bankWith([]);
    expect(await bank.load('no-such-pack')).toBe(false);
  });

  it('finds the click by its turn', () => {
    const x = new Float32Array(4000);
    for (let i = 0; i < 30; i++) x[1600 + i] = Math.sin((Math.PI * i) / 15) * 0.7;
    expect(Math.abs(findClick(x) - 1615)).toBeLessThanOrEqual(1);
  });
});

interface Voice {
  gain: number;
  pan: number;
  rate: number;
  at: number;
  buffer: FakeBuffer;
}

async function stage(): Promise<{ foley: FoleyPlayer; ctx: FakeBaseContext; heard: () => Voice[] }> {
  const ctx = new FakeBaseContext();
  const real = ctx as unknown as BaseAudioContext;
  const { bank } = await bankWith([...FOLEY_PACKS]);
  const world = new SfxPlayer(real, real.createGain(), real.createGain(), 40, 28);
  const ui = new SfxPlayer(real, real.createGain(), null, 12, 9);
  const foley = new FoleyPlayer(real, world, ui, bank, 5);
  let from = ctx.nodes.length;
  const heard = (): Voice[] => {
    const out = ctx.nodes.slice(from).map((n) => {
      const s = n as unknown as { buffer: FakeBuffer; started: number; playbackRate: FakeParam; outputs: { gain: FakeParam; outputs: { pan: FakeParam }[] }[] };
      return { buffer: s.buffer, at: s.started, rate: s.playbackRate.last === 1 ? s.playbackRate.value : s.playbackRate.last, gain: s.outputs[0].gain.last, pan: s.outputs[0].outputs[0].pan.last };
    });
    from = ctx.nodes.length;
    return out;
  };
  return { foley, ctx, heard };
}

describe('the foley player', () => {
  const right = { x: 1, y: 0, z: 0 };
  const origin = { x: 0, y: 0, z: 0 };

  it('plays in the middle until it knows where the listener is, then from where things are', async () => {
    const { foley, heard } = await stage();
    foley.play('bin', 0, 0, 0, { x: 40, y: 0, z: 0 });
    const flat = heard()[0];
    expect(flat.pan).toBe(0);
    foley.hear({ position: origin, right });
    foley.play('bin', 10, 0, 0, { x: 8, y: 0, z: 0 });
    const near = heard()[0];
    foley.play('bin', 20, 0, 0, { x: -40, y: 0, z: 0 });
    const far = heard()[0];
    foley.play('bin', 30, 0, 0, { x: 0, y: 0, z: 90 });
    const ahead = heard()[0];
    expect(near.pan).toBeGreaterThan(0.5);
    expect(far.pan).toBeLessThan(-0.5);
    expect(Math.abs(ahead.pan)).toBeLessThan(0.01);
    expect(far.gain).toBeLessThan(near.gain * 0.5);
    expect(ahead.gain).toBeLessThan(far.gain);
  });

  it('does not spend a voice on what is out of earshot, unless the story needs it heard', async () => {
    const { foley, heard } = await stage();
    foley.hear({ position: origin, right });
    expect(foley.play('cone', 0, 0, 0, { x: 0, y: 0, z: 900 })).toBe(false);
    expect(foley.play('clampLock', 0, 0, 0, { x: 0, y: 0, z: 120 })).toBe(true);
    expect(heard().length).toBe(1);
  });

  it('hears the Moon blink from wherever it is, and a story’s crowd from wherever its camera is', async () => {
    const { foley, heard } = await stage();
    foley.hear({ position: origin, right });
    foley.play('moonBlink', 0, 0, 0, { x: 5, y: 0, z: 0 }, 1, 0, 0);
    const near = heard()[0];
    foley.play('moonBlink', 10, 0, 0, { x: 4000, y: 0, z: 0 }, 1, 0, 0);
    const far = heard()[0];
    expect(far.gain).toBeCloseTo(near.gain, 5);
    expect(far.pan).toBeCloseTo(near.pan, 5);
    expect(far.pan).toBeGreaterThan(0.5);
    foley.play('cheer', 20, 0, 0, { x: 0, y: 0, z: 5 }, 1, 0, 0);
    const here = heard()[0];
    foley.play('cheer', 30, 0, 0, { x: 0, y: 0, z: 600 }, 1, 0, 0);
    expect(heard()[0].gain / here.gain).toBeCloseTo(10 ** (-10 / 20), 2);
  });

  it('lets one of two reports of the same slap through', async () => {
    const { foley, heard } = await stage();
    expect(foley.play('slapCar', 1)).toBe(true);
    expect(foley.play('slapCar', 1)).toBe(false);
    expect(foley.play('slapCar', 1.3)).toBe(true);
    expect(heard().length).toBe(2);
  });

  it('never repeats a take twice running', async () => {
    const { foley, heard } = await stage();
    for (let i = 0; i < 40; i++) foley.play('five', i);
    const list = heard().map((v) => v.buffer);
    for (let i = 1; i < list.length; i++) expect(list[i]).not.toBe(list[i - 1]);
    expect(new Set(list.map((b) => b.length)).size).toBeGreaterThan(1);
  });

  it('queues fanfares that arrive together', async () => {
    const { foley, heard } = await stage();
    foley.play('success', 5);
    foley.play('fameTwo', 5);
    foley.play('unlocked', 5);
    const at = heard().map((v) => v.at);
    expect(at[0]).toBe(5);
    expect(at[1]).toBeGreaterThan(at[0] + 0.9);
    expect(at[2]).toBeGreaterThan(at[1] + 0.9);
  });

  it('honks on the chord the music is on', async () => {
    const { foley, heard } = await stage();
    const roots: Record<string, number> = { hornCar: 69, hornTiny: 74, hornBig: 50, hornBoat: 38 };
    for (let whose = 0; whose < 4; whose++) {
      for (let i = 0; i < 6; i++) foley.honk(whose, TONIC, whose * 100 + i * 4);
      const root = Object.values(roots)[whose];
      const notes = heard().map((v) => root + 12 * Math.log2(v.rate));
      expect(notes.length).toBeGreaterThanOrEqual(6);
      for (const n of notes) {
        expect(Math.abs(n - Math.round(n))).toBeLessThan(1e-6);
        expect(isChordTone(TONIC, Math.round(n))).toBe(true);
      }
    }
    // The ice-cream van plays its tune instead, and not over itself.
    foley.honk(4, TONIC, 1000);
    foley.honk(4, TONIC, 1000.5);
    expect(heard().length).toBe(6);
  });

  it('has what bounces quickly bounce higher and higher', async () => {
    const { foley, heard } = await stage();
    for (let i = 0; i < 4; i++) foley.play('boingBig', i * 0.4);
    foley.play('boingBig', 10);
    const step = heard().map((v) => 12 * Math.log2(v.rate));
    // Each a little out of tune with the last, never by as much as a step.
    [0, 2, 4, 7, 0].forEach((s, i) => expect(Math.abs(step[i] - s)).toBeLessThan(0.7));
  });

  it('keeps some things out of the world, which may be hushed', async () => {
    const { foley, ctx } = await stage();
    const out = (clear: boolean): unknown => {
      const from = ctx.nodes.length;
      foley.play('fiveRing', clear ? 0 : 5, 0, 0, null, 1, 0, 2, clear);
      let node = ctx.nodes[from] as unknown as { outputs: { outputs: unknown[] }[] };
      while (node.outputs.length) node = node.outputs[0] as typeof node;
      return node;
    };
    const [world, clear] = [out(false), out(true)];
    expect(clear).not.toBe(world);
  });

  it('plays sounds that are in tune exactly in tune', async () => {
    const { foley, heard } = await stage();
    for (const id of ['chainLink', 'fiveRing', 'success', 'fameOne'] as FoleyId[]) {
      for (let i = 0; i < 5; i++) foley.play(id, 50 * i, 0, 0, null, 1);
      for (const v of heard()) expect(v.rate, id).toBe(1);
    }
  });
});

describe('the horns and the engines', () => {
  it('have a file for every one the catalogue sells', () => {
    for (const item of CATALOGUE) {
      if (item.slot !== 'horn' && item.slot !== 'engine') continue;
      if (item.id === 'petrol') continue;
      expect(existsSync(new URL(`../../public/sfx/${item.slot}-${item.id}.mp3`, import.meta.url)), item.id).toBe(true);
    }
  });
});
