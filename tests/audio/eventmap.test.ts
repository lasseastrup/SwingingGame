import { describe, expect, it } from 'vitest';
import type { CueId, GameEvent, GameEventType, SlapHit } from '../../src/contracts/game';
import type { PropKind, VehicleKind } from '../../src/contracts/life';
import type { CarryId } from '../../src/contracts/story';
import { CHARGE_RATE, GIANT_SILENCE, HAND_SILENCE, HONK, MAX_CUES, SILENT_EVENTS, cuesForEvent, newCue, type Cue } from '../../src/audio/eventmap';
import { FOLEY_IDS, RING_ROOTS, type FoleyId } from '../../src/audio/foley';
import { SFX_IDS, SFX_MIX } from '../../src/audio/mix';
import { inKey } from '../../src/audio/theory';

const p = { x: 0, y: 0, z: 0 };

/** One example of every event type: the mapped type makes TypeScript insist on all of them. */
const SAMPLES: { [K in GameEventType]: Extract<GameEvent, { type: K }> } = {
  lineFired: { type: 'lineFired', hand: 'left', target: p },
  lineAttached: { type: 'lineAttached', hand: 'right', point: p, surface: 'wall' },
  lineFizzled: { type: 'lineFizzled', hand: 'left' },
  lineReleased: { type: 'lineReleased', hand: 'right', quality: 0.5, perfect: false, boost: 2, streak: 0 },
  swingLow: { type: 'swingLow', hand: 'left', speed: 28, altitude: 6 },
  swingSweet: { type: 'swingSweet', hand: 'left' },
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
  ringMissed: { type: 'ringMissed', index: 3, penalty: 3 },
  trickStart: { type: 'trickStart', trick: 'backflip' },
  trickTurn: { type: 'trickTurn', trick: 'backflip', turns: 1 },
  trickEnd: { type: 'trickEnd', trick: 'backflip', turns: 2 },
  trickBail: { type: 'trickBail', trick: 'rollLeft' },
  slap: { type: 'slap', hand: 'left', position: p, hit: 'air' },
  highFive: { type: 'highFive', hand: 'right', position: p, quality: 0.9, chain: 3 },
  propHit: { type: 'propHit', prop: 'bin', position: p, speed: 12, slapped: false },
  leaves: { type: 'leaves', what: 'in', tree: 4, sort: 'leaves', ink: [0.2, 0.5, 0.1], wide: 3, position: p, strength: 0.8 },
  vehicleHit: { type: 'vehicleHit', vehicle: 'taxi', position: p, speed: 8, how: 'bump' },
  vehicleDown: { type: 'vehicleDown', vehicle: 'taxi', position: p, speed: 6 },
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

// Every member of a union, which TypeScript checks: a new one fails to compile here until it is listed.
const all = <K extends string>(o: Record<K, 1>): K[] => Object.keys(o) as K[];
const PROPS = all<PropKind>({
  bin: 1, cone: 1, hydrant: 1, mailbox: 1, newsbox: 1, bench: 1, cafeChair: 1, cafeTable: 1, parasol: 1, planter: 1, melon: 1, crate: 1,
  cardboardBox: 1, barrier: 1, sign: 1, parkingMeter: 1, barrel: 1, binBag: 1, gnome: 1, flamingo: 1, lamp: 1, pizzaBox: 1, hat: 1, mattress: 1,
  football: 1, duck: 1, drum: 1, letter: 1, clamp: 1, glove: 1, balloon: 1, teddy: 1,
});
const VEHICLES = all<VehicleKind>({
  hatchback: 1, sedan: 1, taxi: 1, van: 1, pickup: 1, bus: 1, truck: 1, pizza: 1, icecream: 1, garbage: 1, limo: 1, hotdog: 1, tractor: 1,
  dnv: 1, scooter: 1, boat: 1, blimp: 1, balloon: 1,
});
const SLAPS = all<SlapHit>({ air: 1, hand: 1, person: 1, prop: 1, vehicle: 1, wall: 1, clamp: 1, sign: 1 });
const ITEMS = all<CarryId>({ pizza: 1, cat: 1, hat: 1, clamp: 1, person: 1, icecream: 1, balloon: 1, flag: 1, box: 1, sign: 1, knitting: 1, arm: 1, flowers: 1 });
const CUES = all<CueId>({
  armPop: 1, recordScratch: 1, paperShuffle: 1, lightsOn: 1, curtainFall: 1, setCrash: 1, titleSlam: 1, titleOut: 1, questionFall: 1,
  questionBounce: 1, questionAppear: 1, moonStir: 1, moonBlink: 1, moonWake: 1, giantFive: 1, hug: 1, gust: 1, float: 1, crowdGasp: 1,
  crowdCheer: 1, crowdAww: 1, crowdLaugh: 1, crowdClap: 1, crowdChant: 1, phoneRing: 1, phonePickUp: 1, phoneHangUp: 1, camera: 1,
  ticketPrint: 1, clampFly: 1, clampLock: 1, clampBreak: 1, moo: 1, meow: 1, purr: 1, honk: 1, splat: 1, boing: 1, bell: 1, doorbell: 1, firework: 1,
  timerTick: 1, timerWarn: 1, countdown: 1, go: 1, success: 1, fail: 1, cash: 1, equip: 1, stamp: 1,
});
/** Everything the play layer and the story can say, in all its variants. */
const NEW: GameEvent[] = [
  ...PROPS.flatMap((prop) => [true, false].map((slapped): GameEvent => ({ type: 'propHit', prop, position: p, speed: 9, slapped }))),
  ...VEHICLES.flatMap((vehicle) => (['bump', 'crash', 'slap', 'land', 'grab'] as const).map((how): GameEvent => ({ type: 'vehicleHit', vehicle, position: p, speed: 14, how }))),
  ...VEHICLES.map((vehicle): GameEvent => ({ type: 'vehicleDown', vehicle, position: p, speed: 6 })),
  ...SLAPS.map((hit): GameEvent => ({ type: 'slap', hand: 'left', position: p, hit })),
  ...ITEMS.flatMap((item): GameEvent[] => [
    { type: 'pickup', item, position: p },
    { type: 'throw', item, position: p },
    { type: 'caught', item, position: p, good: true },
    { type: 'caught', item, position: p, good: false },
  ]),
  ...CUES.map((cue): GameEvent => ({ type: 'cue', cue, position: p })),
  { type: 'cue', cue: 'titleSlam', strength: 0.55 },
  ...[0.1, 0.5, 0.95].flatMap((quality) => [1, 5, 10, 23].map((chain): GameEvent => ({ type: 'highFive', hand: 'left', position: p, quality, chain }))),
  ...[1, 5, 12].map((links): GameEvent => ({ type: 'chain', label: 'x', points: 10, links, multiplier: 2 })),
  ...[1, 5, 12].map((links): GameEvent => ({ type: 'chainBanked', fans: 10, links, multiplier: 2 })),
  ...[1, 3, 7].map((level): GameEvent => ({ type: 'fame', level, previous: level - 1 })),
  ...(['spark', 'glove', 'bolt', 'billboard'] as const).map((kind): GameEvent => ({ type: 'collect', kind, id: 1, count: 2, total: 9 })),
  { type: 'missionEnd', id: 'x', success: false },
];

const out: Cue[] = Array.from({ length: MAX_CUES }, newCue);
const cues = (e: GameEvent, few = false): Cue[] => out.slice(0, cuesForEvent(e, out, few)).map((c) => ({ ...c }));

describe('event → sound map', () => {
  it('gives every event type a sound unless it is documented as silent', () => {
    for (const [type, e] of Object.entries(SAMPLES) as [GameEventType, GameEvent][]) {
      const list = cues(e);
      expect(list.length, type).toBeLessThanOrEqual(MAX_CUES);
      if (SILENT_EVENTS[type]) expect(list.length, type).toBe(0);
      else expect(list.some((c) => c.kind !== 'gust' && c.kind !== 'hush'), type).toBe(true);
    }
  });

  it('scores every prop, vehicle, slap, thing carried and moment of the story', () => {
    for (const e of NEW) {
      const list = cues(e);
      const what = JSON.stringify(e);
      expect(list.length, what).toBeLessThanOrEqual(MAX_CUES);
      // A hand slapped is told again as a high five.
      if (e.type === 'slap' && e.hit === 'hand') expect(list.length).toBe(0);
      else expect(list.some((c) => c.kind === 'foley' || c.kind === 'music' || c.kind === 'honk' || c.kind === 'sfx'), what).toBe(true);
      for (const c of list) {
        expect(Number.isFinite(c.gainDb) && Number.isFinite(c.rate) && c.delay >= 0, what).toBe(true);
        expect(c.gainDb, what).toBeLessThanOrEqual(6);
        expect(c.rate, what).toBeGreaterThan(0.4);
        expect(c.rate, what).toBeLessThan(2.6);
      }
    }
  });

  it('has a small crowd for a small occasion', () => {
    const small: Partial<Record<CueId, FoleyId>> = { crowdCheer: 'woo', crowdGasp: 'ooh', crowdLaugh: 'haha', crowdAww: 'oww', crowdClap: 'patter' };
    for (const cue of CUES) {
      const all = cues({ type: 'cue', cue, position: p, strength: 0.5 });
      const few = cues({ type: 'cue', cue, position: p, strength: 0.5 }, true);
      if (!small[cue]) {
        expect(few).toEqual(all);
        continue;
      }
      // Two or three people, where they stand; and nobody takes them for the end of the story.
      expect(few.map((c) => c.foley)).toEqual([small[cue]]);
      expect(few[0].position).toEqual(p);
      expect(all.map((c) => c.foley)).not.toContain(small[cue]);
      expect(cues({ type: 'cue', cue, position: p, strength: 0.9 }, true)[0].gainDb).toBeGreaterThan(few[0].gainDb);
    }
  });

  it('uses every sound of the workshop somewhere (horns and engines come with the loadout)', () => {
    const used = new Set<FoleyId>();
    for (const e of [...Object.values(SAMPLES), ...NEW]) for (const few of [false, true]) for (const c of cues(e, few)) if (c.kind === 'foley') used.add(c.foley);
    const elsewhere = FOLEY_IDS.filter((id) => !used.has(id));
    expect(elsewhere.filter((id) => !/^horn/.test(id))).toEqual([]);
  });

  it('answers a high five with a clap as good as it was and a ring that climbs the key', () => {
    const five = (quality: number, chain: number): Cue[] => cues({ type: 'highFive', hand: 'right', position: p, quality, chain });
    expect(five(0.2, 1)[0].foley).toBe('fiveSoft');
    expect(five(0.6, 1)[0].foley).toBe('five');
    expect(five(0.9, 1)[0].foley).toBe('fivePerfect');
    const note = (c: Cue): number => RING_ROOTS[c.take] + 12 * Math.log2(c.rate);
    let last = 0;
    for (let chain = 1; chain <= 11; chain++) {
      const ring = five(0.6, chain).find((c) => c.foley === 'fiveRing')!;
      const midi = note(ring);
      expect(Math.abs(midi - Math.round(midi))).toBeLessThan(1e-9);
      expect(inKey(Math.round(midi)), String(chain)).toBe(true);
      expect(midi).toBeGreaterThan(last);
      last = midi;
    }
    // However long it gets, it stays where a phone can play it, and moves.
    expect(note(five(0.6, 40)[1])).not.toBe(note(five(0.6, 41)[1]));
    expect(note(five(0.95, 40)[2])).toBeLessThanOrEqual(98);
    expect(five(0.5, 5).some((c) => c.foley === 'shout')).toBe(true);
    expect(five(0.5, 10).some((c) => c.foley === 'cheer')).toBe(true);
  });

  it('rings a chain’s links on the same ladder', () => {
    const link = (links: number): number => {
      const [c] = cues({ type: 'chain', label: 'x', points: 1, links, multiplier: 1 });
      return RING_ROOTS[c.take] + 12 * Math.log2(c.rate);
    };
    for (let n = 1; n < 11; n++) {
      expect(inKey(Math.round(link(n)))).toBe(true);
      expect(link(n + 1)).toBeGreaterThan(link(n));
    }
  });

  it('makes each kind of vehicle honk in its own register, and a balloon not at all', () => {
    const slap = (vehicle: VehicleKind): Cue | undefined => cues({ type: 'vehicleHit', vehicle, position: p, speed: 3, how: 'slap' }).find((c) => c.kind === 'honk');
    expect(slap('taxi')?.value).toBe(HONK.car);
    expect(slap('scooter')?.value).toBe(HONK.tiny);
    expect(slap('bus')?.value).toBe(HONK.big);
    expect(slap('boat')?.value).toBe(HONK.boat);
    expect(slap('icecream')?.value).toBe(HONK.icecream);
    expect(slap('balloon')).toBeUndefined();
    // A nudge is let go; a knock is not.
    const bump = (speed: number): boolean => cues({ type: 'vehicleHit', vehicle: 'taxi', position: p, speed, how: 'bump' }).some((c) => c.kind === 'honk');
    expect(bump(3)).toBe(false);
    expect(bump(12)).toBe(true);
  });

  it('slams a title as hard as its card asks, and tells the music', () => {
    const slam = (strength: number): Cue[] => cues({ type: 'cue', cue: 'titleSlam', strength });
    const sound = (c: Cue[]): Cue => c.find((x) => x.kind === 'foley')!;
    // CAR WITH; the word; a card with nothing to prove.
    expect(sound(slam(0.55)).foley).toBe('titleOne');
    expect(sound(slam(1)).foley).toBe('titleTwo');
    expect(sound(slam(0.6)).foley).toBe('titleTwo');
    expect(sound(slam(0.2)).gainDb).toBeLessThan(sound(slam(0.55)).gainDb - 10);
    for (const s of [0.2, 0.55, 0.6, 1]) expect(slam(s).find((c) => c.action === 'slam')?.value).toBe(s);
    expect(cues({ type: 'cue', cue: 'questionBounce', strength: 1 }).map((c) => c.action)).toContain('answer');
    expect(cues({ type: 'cue', cue: 'titleOut', strength: 1 }).map((c) => c.action)).toContain('titleOut');
  });

  it('leaves a silence after the giant high five', () => {
    const giant = cues({ type: 'cue', cue: 'giantFive' });
    const hush = giant.find((c) => c.kind === 'hush')!;
    expect(hush.value).toBeLessThan(-50);
    expect(hush.hold).toBe(GIANT_SILENCE);
    expect(giant.find((c) => c.foley === 'giantWave')!.delay).toBe(GIANT_SILENCE);
    expect(giant.some((c) => c.clear)).toBe(false);
  });

  it('leaves the ring in it when the hand was somebody’s', () => {
    const giant = cues({ type: 'cue', cue: 'giantFive', strength: 0.8 });
    const hush = giant.find((c) => c.kind === 'hush')!;
    const sounds = giant.filter((c) => c.kind === 'foley');
    expect(hush.value).toBeGreaterThan(-40);
    expect(hush.value).toBeLessThan(-20);
    expect(hush.hold).toBe(HAND_SILENCE);
    expect(sounds.some((c) => c.foley === 'giantWave')).toBe(false);
    // D and A, past the hush; and the clap is smaller than the Moon's, but no smaller than Pip deserves.
    const ring = sounds.filter((c) => c.foley === 'fiveRing');
    expect(ring.map((c) => [Math.round(RING_ROOTS[c.take] + 12 * Math.log2(c.rate)), c.clear])).toEqual([[86, true], [93, true]]);
    const clap = (strength?: number): number => cues({ type: 'cue', cue: 'giantFive', strength }).find((c) => c.foley === 'giantFive')!.gainDb;
    expect(clap()).toBe(0);
    expect(clap(0.8)).toBeGreaterThan(clap(0.5));
    expect(clap(0.5)).toBeGreaterThan(-8);
  });

  it('takes the band down with the arm’s pop and stops it dead with the needle', () => {
    expect(cues({ type: 'cue', cue: 'armPop' }).map((c) => c.action)).toContain('derail');
    expect(cues({ type: 'cue', cue: 'recordScratch' }).map((c) => c.action)).toContain('cut');
  });

  it('puts what happens somewhere where it happened', () => {
    const at = { x: 3, y: 700, z: -8 };
    expect(cues({ type: 'propHit', prop: 'gnome', position: at, speed: 5, slapped: false })[0].position).toBe(at);
    expect(cues({ type: 'cue', cue: 'moo', position: at })[0].position).toBe(at);
    // And forgets it for the next thing that happens nowhere in particular.
    expect(cues({ type: 'chainLost' })[0].position).toBeNull();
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
      ...(['in', 'through', 'out', 'hold', 'knock'] as const).map((what): GameEvent => ({ ...SAMPLES.leaves, what })),
    ];
    for (const e of variants) for (const c of cues(e)) if (c.kind === 'sfx' || c.kind === 'horn') used.add(c.sfx);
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
    expect(cues({ type: 'nearMiss', distance: 0.6, speed: 30 }).some((c) => c.kind === 'horn')).toBe(true);
    expect(SFX_MIX.horn.minGap).toBeGreaterThanOrEqual(8);
    expect(SFX_MIX.horn.maxVoices).toBe(1);
  });

  it('turns footsteps into the tyres’ texture, under a light landing', () => {
    for (const surface of ['ground', 'roof', 'terrain', 'water', 'wall', 'tree'] as const) {
      const c = cues({ type: 'footstep', foot: 'left', surface, speed: 21 })[0];
      expect(SFX_MIX[c.sfx].gainDb + c.gainDb, surface).toBeLessThan(SFX_MIX.landLight.gainDb);
    }
  });

  it('pats a glove on the wall at every step up it, on the side of that hand and well under a grab', () => {
    const [step, pat] = cues({ type: 'footstep', foot: 'left', surface: 'wall', speed: 10, climb: true });
    expect(step.sfx).toBe('stepWall');
    expect(pat.sfx).toBe('attach');
    expect(pat.pan).toBeLessThan(-0.2);
    expect(pat.gainDb).toBeLessThan(-8);
    expect(cues({ type: 'footstep', foot: 'left', surface: 'wall', speed: 10, climb: false })).toHaveLength(1);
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
