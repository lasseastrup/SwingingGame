import { describe, expect, it } from 'vitest';
import type { AudioListenerState, AudioScene } from '../../src/contracts/systems';
import { ACTIVE_SPEED, Intensity, SWING_MEMORY, desiredLayers } from '../../src/audio/intensity';
import { STEMS, type Stem } from '../../src/audio/mix';

const state = (over: Partial<AudioListenerState> = {}): AudioListenerState => ({
  speed: 5,
  altitude: 5,
  flow: 0,
  flowLevel: 0,
  swinging: false,
  falling: false,
  diving: false,
  wallProximity: 0,
  daylight: 0.5,
  surroundings: 'street',
  grounded: false,
  throttle: 0,
  drift: 0,
  driftLevel: 0,
  boost: 0,
  ...over,
});

function on(scene: AudioScene, s: AudioListenerState, swingingRecently = s.swinging): Set<Stem> {
  const out = new Float32Array(STEMS.length);
  desiredLayers(scene, s, swingingRecently, out);
  return new Set(STEMS.filter((_, i) => out[i] > 0));
}

describe('soundtrack layers (DESIGN §13.2)', () => {
  it('plays pads and a soft arpeggio in the menu; the band may add to it', () => {
    expect(on('menu', state())).toEqual(new Set(['pads', 'arp', 'horns', 'crowd']));
  });

  it('brings the guitars in with the drums', () => {
    expect(on('play', state()).has('guitars')).toBe(false);
    expect(on('play', state({ swinging: true, speed: 25 })).has('guitars')).toBe(true);
    expect(on('challenge', state()).has('guitars')).toBe(true);
  });

  it('plays pads and bass when running about slowly', () => {
    const l = on('play', state());
    expect(l.has('pads') && l.has('bass')).toBe(true);
    for (const s of ['drumsCore', 'drumsFull', 'arp', 'lead'] as Stem[]) expect(l.has(s)).toBe(false);
  });

  it('adds drums when swinging, full drums and arpeggio at flow 2, the lead at flow 3', () => {
    const swing = on('play', state({ swinging: true, speed: 25 }));
    expect(swing.has('drumsCore')).toBe(true);
    expect(swing.has('drumsFull') || swing.has('arp') || swing.has('lead')).toBe(false);
    const flow2 = on('play', state({ swinging: true, speed: 30, flowLevel: 2 }));
    expect(flow2.has('drumsFull') && flow2.has('arp')).toBe(true);
    expect(flow2.has('lead')).toBe(false);
    const flow3 = on('play', state({ swinging: true, speed: 35, flowLevel: 3 }));
    expect(flow3.has('lead')).toBe(true);
    expect(flow3.size).toBe(STEMS.length);
  });

  it('brings the drums in when the car is driven near its top speed or boosts, not when cruising', () => {
    expect(on('play', state({ grounded: true, throttle: 0.6, speed: 12 })).has('drumsCore')).toBe(false);
    expect(on('play', state({ grounded: true, throttle: 1, speed: 20 })).has('drumsCore')).toBe(true);
    expect(on('play', state({ grounded: true, throttle: 1, speed: 14, boost: 0.4 })).has('drumsCore')).toBe(true);
    // Under the car's top speed (21 m/s), so flat out never hovers at the threshold.
    expect(ACTIVE_SPEED).toBeLessThan(20);
  });

  it('drives the challenge with drums from the start', () => {
    const l = on('challenge', state());
    expect(l.has('drumsCore') && l.has('arp')).toBe(true);
  });

  it('rises in energy with the situation', () => {
    const out = new Float32Array(STEMS.length);
    const e = (scene: AudioScene, s: AudioListenerState) => desiredLayers(scene, s, s.swinging, out);
    expect(e('menu', state())).toBe(0);
    expect(e('play', state())).toBe(1);
    expect(e('play', state({ swinging: true }))).toBe(2);
    expect(e('play', state({ swinging: true, flowLevel: 2 }))).toBe(3);
    expect(e('play', state({ swinging: true, flowLevel: 3 }))).toBe(4);
  });
});

describe('layer hold', () => {
  const idx = (s: Stem) => STEMS.indexOf(s);

  it('brings layers in at once and keeps the drums over the gaps between swings', () => {
    const it = new Intensity();
    let t = 0;
    it.update('play', state(), t);
    expect(it.targets[idx('drumsCore')]).toBe(0);
    it.update('play', state({ swinging: true, speed: 25 }), (t += 0.1));
    expect(it.targets[idx('drumsCore')]).toBe(1);
    // Let go: still "swinging" for SWING_MEMORY, then held a few seconds more before leaving.
    for (; t < SWING_MEMORY; t += 0.1) {
      it.update('play', state({ speed: 12 }), t);
      expect(it.targets[idx('drumsCore')]).toBe(1);
    }
    for (; t < SWING_MEMORY + 2.5; t += 0.1) it.update('play', state({ speed: 12 }), t);
    expect(it.targets[idx('drumsCore')]).toBe(1);
    for (; t < SWING_MEMORY + 4; t += 0.1) it.update('play', state({ speed: 12 }), t);
    expect(it.targets[idx('drumsCore')]).toBe(0);
  });

  it('does not flicker when flow hovers at a threshold', () => {
    const it = new Intensity();
    let changes = 0;
    for (let i = 0; i < 300; i++) {
      const level = i % 4 < 2 ? 3 : 2;
      if (it.update('play', state({ swinging: true, speed: 30, flowLevel: level as 2 | 3 }), i * 0.1)) changes++;
    }
    expect(changes).toBeLessThanOrEqual(2);
    expect(it.targets[idx('lead')]).toBe(1);
  });

  it('switches at once on a scene change', () => {
    const it = new Intensity();
    it.update('play', state({ swinging: true, flowLevel: 3 }), 0);
    expect(it.targets[idx('lead')]).toBe(1);
    it.update('menu', state(), 0.1);
    expect(it.targets[idx('lead')]).toBe(0);
    expect(it.targets[idx('drumsCore')]).toBe(0);
    expect(it.targets[idx('arp')]).toBe(1);
  });
});
