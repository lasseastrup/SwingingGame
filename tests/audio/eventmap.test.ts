import { describe, expect, it } from 'vitest';
import type { GameEvent, GameEventType } from '../../src/contracts/game';
import { CHARGE_RATE, MAX_CUES, SILENT_EVENTS, cuesForEvent, newCue, type Cue } from '../../src/audio/eventmap';
import { SFX_IDS, SFX_MIX } from '../../src/audio/mix';
import { inKey } from '../../src/audio/theory';

const p = { x: 0, y: 0, z: 0 };

/** One example of every event type: the mapped type makes TypeScript insist on all of them. */
const SAMPLES: { [K in GameEventType]: Extract<GameEvent, { type: K }> } = {
  lineFired: { type: 'lineFired', hand: 'left', target: p },
  lineAttached: { type: 'lineAttached', hand: 'right', point: p, surface: 'wall' },
  lineFizzled: { type: 'lineFizzled', hand: 'left' },
  lineReleased: { type: 'lineReleased', hand: 'right', quality: 0.5, perfect: false, boost: 2, streak: 0 },
  zip: { type: 'zip', hand: 'left' },
  perched: { type: 'perched' },
  slingshotFired: { type: 'slingshotFired' },
  slingshotLaunched: { type: 'slingshotLaunched', speed: 30 },
  landed: { type: 'landed', impact: 12, surface: 'roof', roll: false },
  footstep: { type: 'footstep', foot: 'left', surface: 'ground', speed: 10 },
  wallrunStart: { type: 'wallrunStart', surface: 'wall' },
  wallrunEnd: { type: 'wallrunEnd' },
  wallJump: { type: 'wallJump', hand: 'right' },
  stumble: { type: 'stumble' },
  diveStart: { type: 'diveStart' },
  diveEnd: { type: 'diveEnd' },
  nearMiss: { type: 'nearMiss', distance: 0.8, speed: 32 },
  waterEnter: { type: 'waterEnter' },
  waterExit: { type: 'waterExit' },
  flowLevel: { type: 'flowLevel', level: 2, previous: 1 },
  collect: { type: 'collect', kind: 'spark', id: 3, count: 4, total: 150 },
  ringPassed: { type: 'ringPassed', index: 2, total: 8 },
  challengeStart: { type: 'challengeStart', id: 'ring-1' },
  challengeEnd: { type: 'challengeEnd', id: 'ring-1', time: 61.2, medal: 'gold', best: true },
  ui: { type: 'ui', action: 'tap' },
  leap: { type: 'leap' },
  driftStart: { type: 'driftStart', side: 'left' },
  driftLevel: { type: 'driftLevel', level: 2 },
  driftEnd: { type: 'driftEnd', level: 1 },
  boost: { type: 'boost', level: 1, duration: 0.6 },
  respawned: { type: 'respawned' },
  ringMissed: { type: 'ringMissed', index: 3 },
  trickStart: { type: 'trickStart', trick: 'backflip' },
  trickTurn: { type: 'trickTurn', trick: 'backflip', turns: 1 },
  trickEnd: { type: 'trickEnd', trick: 'backflip', turns: 2 },
  trickBail: { type: 'trickBail', trick: 'rollLeft' },
  slap: { type: 'slap', hand: 'left', position: p, hit: 'air' },
  highFive: { type: 'highFive', hand: 'right', position: p, quality: 0.9, chain: 3 },
  propHit: { type: 'propHit', prop: 'bin', position: p, speed: 12, slapped: false },
  vehicleHit: { type: 'vehicleHit', vehicle: 'taxi', position: p, speed: 8, how: 'bump' },
  pickup: { type: 'pickup', item: 'pizza', position: p },
  throw: { type: 'throw', item: 'pizza', position: p },
  caught: { type: 'caught', item: 'pizza', position: p, good: true },
  chain: { type: 'chain', label: 'HIGH FIVE', points: 50, links: 2, multiplier: 2 },
  chainBanked: { type: 'chainBanked', fans: 320, links: 6, multiplier: 3 },
  chainLost: { type: 'chainLost' },
  fame: { type: 'fame', level: 2, previous: 1 },
  sticker: { type: 'sticker', id: 'first-five' },
  unlock: { type: 'unlock', item: 'hat:mayor' },
  missionStart: { type: 'missionStart', id: 'arms' },
  missionEnd: { type: 'missionEnd', id: 'arms', success: true },
  objective: { type: 'objective' },
  cue: { type: 'cue', cue: 'armPop' },
};

const out: Cue[] = Array.from({ length: MAX_CUES }, newCue);
const cues = (e: GameEvent): Cue[] => out.slice(0, cuesForEvent(e, out)).map((c) => ({ ...c }));

describe('event → sound map', () => {
  it('gives every event type a sound unless it is documented as silent', () => {
    for (const [type, e] of Object.entries(SAMPLES) as [GameEventType, GameEvent][]) {
      const list = cues(e);
      expect(list.length, type).toBeLessThanOrEqual(MAX_CUES);
      if (SILENT_EVENTS[type]) expect(list.length, type).toBe(0);
      else expect(list.some((c) => c.kind === 'sfx' || c.kind === 'music' || c.kind === 'musicAction'), type).toBe(true);
    }
  });

  it('uses every rendered effect for some event', () => {
    const used = new Set<string>();
    const variants: GameEvent[] = [
      ...Object.values(SAMPLES),
      { type: 'lineAttached', hand: 'left', point: p, surface: 'tree' },
      { type: 'landed', impact: 4, surface: 'ground', roll: false },
      { type: 'landed', impact: 22, surface: 'roof', roll: true },
      ...(['ground', 'roof', 'wall', 'terrain', 'water', 'tree', 'prop'] as const).map(
        (surface): GameEvent => ({ type: 'footstep', foot: 'right', surface, speed: 9 }),
      ),
      ...(['silver', 'bronze', null] as const).map(
        (medal): GameEvent => ({ type: 'challengeEnd', id: 'x', time: 1, medal, best: false }),
      ),
      ...(['open', 'close', 'back', 'toggle'] as const).map((action): GameEvent => ({ type: 'ui', action })),
    ];
    for (const e of variants) for (const c of cues(e)) if (c.kind === 'sfx') used.add(c.sfx);
    for (const id of SFX_IDS) expect(used.has(id), id).toBe(true);
  });

  it('pans lines to their hand', () => {
    const l = cues({ type: 'lineFired', hand: 'left', target: p })[0];
    const r = cues({ type: 'lineFired', hand: 'right', target: p })[0];
    expect(l.pan).toBeLessThan(-0.3);
    expect(r.pan).toBeGreaterThan(0.3);
    expect(l.pan).toBeCloseTo(-r.pan, 9);
  });

  it('chimes on a perfect release with the streak', () => {
    const list = cues({ type: 'lineReleased', hand: 'left', quality: 1, perfect: true, boost: 6, streak: 3 });
    const chime = list.find((c) => c.kind === 'music');
    expect(chime?.music).toBe('chime');
    expect(chime?.value).toBe(3);
    expect(list.some((c) => c.kind === 'sfx' && c.sfx === 'release')).toBe(true);
  });

  it('scales landings by impact and footsteps by speed', () => {
    const soft = cues({ type: 'landed', impact: 3, surface: 'ground', roll: false })[0];
    const firm = cues({ type: 'landed', impact: 8, surface: 'ground', roll: false })[0];
    const hard = cues({ type: 'landed', impact: 15, surface: 'ground', roll: false })[0];
    const huge = cues({ type: 'landed', impact: 30, surface: 'ground', roll: false })[0];
    expect(soft.sfx).toBe('landLight');
    expect(soft.gainDb).toBeLessThan(firm.gainDb);
    expect(hard.sfx).toBe('landHeavy');
    expect(hard.gainDb).toBeLessThan(huge.gainDb);
    expect(huge.gainDb).toBeLessThanOrEqual(0);
    const slow = cues({ type: 'footstep', foot: 'left', surface: 'roof', speed: 3 })[0];
    const fast = cues({ type: 'footstep', foot: 'left', surface: 'roof', speed: 12 })[0];
    expect(slow.gainDb).toBeLessThan(fast.gainDb);
    expect(fast.sfx).toBe('stepRoof');
  });

  it('voices the car: a hop, a drift’s chirp, its charge, the grip, the mini-turbo', () => {
    expect(cues({ type: 'leap' })[0].sfx).toBe('hop');
    // The chirp comes from the tail, swung out to the outside of the turn.
    expect(cues({ type: 'driftStart', side: 'left' })[0].pan).toBeGreaterThan(0.1);
    expect(cues({ type: 'driftStart', side: 'right' })[0].pan).toBeLessThan(-0.1);
    const charge = ([1, 2, 3] as const).map((level) => cues({ type: 'driftLevel', level })[0]);
    for (const c of charge) expect(c.sfx).toBe('driftCharge');
    expect(charge[1].rate).toBeGreaterThan(charge[0].rate);
    expect(charge[2].rate).toBeGreaterThan(charge[1].rate);
    expect(charge[2].gainDb).toBeGreaterThan(charge[0].gainDb);
    expect(cues({ type: 'driftLevel', level: 0 }).length).toBe(0);
    expect(cues({ type: 'driftEnd', level: 0 })[0].gainDb).toBeLessThan(cues({ type: 'driftEnd', level: 2 })[0].gainDb);
    const blue = cues({ type: 'boost', level: 1, duration: 0.5 });
    const purple = cues({ type: 'boost', level: 3, duration: 1.4 });
    expect(blue[0].sfx).toBe('boostFire');
    expect(purple[0].gainDb).toBeGreaterThan(blue[0].gainDb);
    expect(purple[0].rate).toBeLessThan(blue[0].rate);
    expect(purple.find((c) => c.kind === 'gust')!.value).toBeGreaterThan(blue.find((c) => c.kind === 'gust')!.value);
  });

  it('pings the drift’s charge on notes of the music’s key', () => {
    // The render is on A6 (MIDI 93) with E7 over it; each level moves both by whole semitones.
    for (const level of [1, 2, 3]) {
      const steps = 12 * Math.log2(CHARGE_RATE[level]);
      expect(Math.abs(steps - Math.round(steps))).toBeLessThan(1e-9);
      expect(inKey(93 + Math.round(steps)), `level ${level}`).toBe(true);
      expect(inKey(100 + Math.round(steps)), `level ${level}`).toBe(true);
    }
  });

  it('honks at a near miss, with a gap so it never nags', () => {
    expect(cues({ type: 'nearMiss', distance: 0.6, speed: 30 }).some((c) => c.kind === 'sfx' && c.sfx === 'horn')).toBe(true);
    expect(SFX_MIX.horn.minGap).toBeGreaterThanOrEqual(8);
    expect(SFX_MIX.horn.maxVoices).toBe(1);
  });

  it('turns footsteps into the tyres’ texture, under a light landing', () => {
    for (const surface of ['ground', 'roof', 'terrain', 'water', 'wall', 'tree'] as const) {
      const c = cues({ type: 'footstep', foot: 'left', surface, speed: 21 })[0];
      expect(SFX_MIX[c.sfx].gainDb + c.gainDb, surface).toBeLessThan(SFX_MIX.landLight.gainDb);
    }
  });

  it('splashes when landing on water', () => {
    expect(cues({ type: 'landed', impact: 12, surface: 'water', roll: false })[0].sfx).toBe('splashBig');
  });

  it('resolves the music on the last ring only', () => {
    const mid = cues({ type: 'ringPassed', index: 3, total: 8 });
    const last = cues({ type: 'ringPassed', index: 7, total: 8 });
    expect(mid.some((c) => c.kind === 'musicAction' && c.action === 'resolve')).toBe(false);
    expect(last.some((c) => c.kind === 'musicAction' && c.action === 'resolve')).toBe(true);
    expect(last.find((c) => c.kind === 'music')?.value).toBe(2);
  });

  it('plays the medal fanfare and ducks the music under it', () => {
    const gold = cues({ type: 'challengeEnd', id: 'a', time: 1, medal: 'gold', best: false });
    expect(gold[0].sfx).toBe('fanfareGold');
    const duck = gold.find((c) => c.kind === 'musicAction');
    expect(duck?.action).toBe('duck');
    expect(duck?.value).toBeLessThan(0);
    expect(duck?.hold).toBeGreaterThan(1);
    expect(cues({ type: 'challengeEnd', id: 'a', time: 1, medal: null, best: false })[0].sfx).toBe('fanfareDone');
  });

  it('accents the music only when the flow level rises', () => {
    expect(cues({ type: 'flowLevel', level: 3, previous: 2 })[0].action).toBe('accent');
    expect(cues({ type: 'flowLevel', level: 1, previous: 2 }).length).toBe(0);
  });

  it('only names sounds that are in the mix table', () => {
    for (const e of Object.values(SAMPLES)) {
      for (const c of cues(e)) {
        if (c.kind === 'sfx') expect(SFX_MIX[c.sfx]).toBeDefined();
        if (c.kind === 'music') expect(SFX_MIX[c.music]).toBeDefined();
        expect(c.gainDb).toBeLessThanOrEqual(2);
        expect(Math.abs(c.pan)).toBeLessThanOrEqual(1);
      }
    }
  });
});
