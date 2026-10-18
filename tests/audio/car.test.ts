import { describe, expect, it } from 'vitest';
import type { AudioListenerState } from '../../src/contracts/systems';
import { CarModel, IDLE_HZ, REDLINE_HZ } from '../../src/audio/car';
import { CAR_MIX, dbToGain } from '../../src/audio/mix';

function state(over: Partial<AudioListenerState> = {}): AudioListenerState {
  return {
    speed: 0,
    altitude: 0,
    flow: 0,
    flowLevel: 0,
    swinging: false,
    falling: false,
    diving: false,
    wallProximity: 0,
    daylight: 0.5,
    surroundings: 'street',
    grounded: true,
    throttle: 0,
    drift: 0,
    driftLevel: 0,
    boost: 0,
    ...over,
  };
}

/** A model settled in a state: `seconds` of frames at 60 Hz. */
function settled(over: Partial<AudioListenerState>, seconds = 3, level = 1, m = new CarModel()): CarModel {
  const s = state(over);
  for (let t = 0; t < seconds; t += 1 / 60) m.step(1 / 60, s, level);
  return m;
}

const outputs = (m: CarModel): number[] => [
  m.engineHz,
  m.blend,
  m.engineGain,
  m.engineCutoff,
  m.roarGain,
  m.roarRate,
  m.scrubGain,
  m.scrubRate,
  m.squealGain,
  m.squealRate,
  m.tyrePan,
  m.sparkGain,
  m.sparkRate,
  m.sparkCutoff,
];

describe('the engine', () => {
  it('idles at its idle pitch, quietly, with a dark tone', () => {
    const m = settled({});
    expect(m.engineHz).toBeGreaterThan(IDLE_HZ * 0.98);
    expect(m.engineHz).toBeLessThan(IDLE_HZ * 1.25);
    expect(m.blend).toBe(0);
    expect(m.engineGain).toBeGreaterThan(0);
    expect(m.engineGain).toBeLessThan(dbToGain(CAR_MIX.engine) * 0.75);
    expect(m.engineCutoff).toBeLessThan(900);
  });

  it('rises in pitch with the speed on the ground, from the putt-putt to the buzz', () => {
    let prev = 0;
    let prevBlend = -1;
    for (const speed of [0, 3, 6, 9, 12, 15, 18, 21]) {
      const m = settled({ speed, throttle: 1 });
      expect(m.engineHz, `${speed} m/s`).toBeGreaterThan(prev);
      expect(m.blend).toBeGreaterThanOrEqual(prevBlend);
      prev = m.engineHz;
      prevBlend = m.blend;
    }
    // Flat out at top speed: near the redline, all buzz.
    const top = settled({ speed: 21, throttle: 1 });
    expect(top.engineHz).toBeGreaterThan(REDLINE_HZ * 0.8);
    expect(top.engineHz).toBeLessThanOrEqual(REDLINE_HZ * 1.001);
    expect(top.blend).toBe(1);
  });

  it('revs, brightens and works harder with the throttle at the same speed', () => {
    const coast = settled({ speed: 10, throttle: 0 }, 1);
    const push = settled({ speed: 10, throttle: 1 }, 1);
    expect(push.engineHz).toBeGreaterThan(coast.engineHz);
    expect(push.engineCutoff).toBeGreaterThan(coast.engineCutoff);
    expect(push.engineGain).toBeGreaterThan(coast.engineGain);
    // Revving at a standstill: up off idle.
    expect(settled({ speed: 0, throttle: 1 }).engineHz).toBeGreaterThan(settled({ speed: 0 }).engineHz * 1.3);
  });

  it('revs freely in the air, lighter and quieter, and calms down over a long swing', () => {
    const ground = settled({ speed: 8, throttle: 1 });
    const air = new CarModel();
    settled({ speed: 8, throttle: 1 }, 2, 1, air);
    // A moment after leaving the ground the revs are up (no load) and the level is down.
    settled({ speed: 8, throttle: 0, grounded: false, swinging: true }, 0.25, 1, air);
    expect(air.engineHz).toBeGreaterThan(ground.engineHz);
    expect(air.engineGain).toBeLessThan(ground.engineGain);
    const early = air.engineHz;
    // Seconds into a swing, at swinging speed: the revs have settled lower, not followed the speed.
    settled({ speed: 35, throttle: 0, grounded: false, swinging: true }, 8, 1, air);
    expect(air.engineHz).toBeLessThan(early * 0.85);
    expect(air.engineHz).toBeGreaterThan(IDLE_HZ * 1.5);
  });

  it('roars past the redline while a boost lasts, and lets go after it', () => {
    const m = settled({ speed: 21, throttle: 1 });
    const before = m.engineHz;
    expect(m.roarGain).toBe(0);
    settled({ speed: 26, throttle: 1, boost: 0.6 }, 0.25, 1, m);
    expect(m.engineHz).toBeGreaterThan(before * 1.1);
    expect(m.engineHz).toBeGreaterThan(REDLINE_HZ);
    expect(m.roarGain).toBeGreaterThan(dbToGain(CAR_MIX.roar) * 0.7);
    settled({ speed: 23, throttle: 1, boost: 0 }, 1.5, 1, m);
    expect(m.roarGain).toBeLessThan(1e-3);
    expect(m.engineHz).toBeLessThanOrEqual(REDLINE_HZ * 1.001);
  });

  it('sinks a little when held flat out for a long time, and comes back when anything happens', () => {
    const m = settled({ speed: 21, throttle: 1 }, 1);
    const fresh = m.engineGain;
    settled({ speed: 21, throttle: 1 }, 25, 1, m);
    const droned = m.engineGain;
    expect(droned).toBeLessThan(fresh * 0.85);
    expect(droned).toBeGreaterThan(fresh * 0.6);
    settled({ speed: 20, throttle: 1, drift: 0.7, driftLevel: 1 }, 1.5, 1, m);
    settled({ speed: 20, throttle: 1 }, 0.3, 1, m);
    expect(m.engineGain).toBeGreaterThan(droned * 1.1);
  });
});

describe('the tyres and the sparks', () => {
  it('stay silent while the tyres grip', () => {
    const m = settled({ speed: 21, throttle: 1 });
    expect(m.scrubGain).toBe(0);
    expect(m.squealGain).toBe(0);
    expect(m.sparkGain).toBe(0);
  });

  it('scrub from the first moment of a slide and squeal harder as it deepens', () => {
    const light = settled({ speed: 18, throttle: 1, drift: 0.3 }, 0.5);
    const deep = settled({ speed: 18, throttle: 1, drift: 0.95 }, 0.5);
    expect(light.scrubGain).toBeGreaterThan(dbToGain(CAR_MIX.scrub) * 0.5);
    expect(light.squealGain).toBeGreaterThan(0);
    expect(deep.squealGain).toBeGreaterThan(light.squealGain * 1.8);
    expect(deep.squealRate).toBeGreaterThan(light.squealRate);
    // Respond within a few frames: a drift is short.
    const quick = settled({ speed: 18, throttle: 1, drift: 0.6 }, 0.1);
    expect(quick.squealGain).toBeGreaterThan(deep.squealGain * 0.3);
  });

  it('pan the tyres to the outside of the turn', () => {
    expect(settled({ speed: 15, drift: 0.8 }, 0.5).tyrePan).toBeGreaterThan(0.1);
    expect(settled({ speed: 15, drift: -0.8 }, 0.5).tyrePan).toBeLessThan(-0.1);
  });

  it('only sing on the ground, and only when moving', () => {
    expect(settled({ speed: 18, drift: 0.8, grounded: false }, 0.5).squealGain).toBeLessThan(1e-4);
    expect(settled({ speed: 1, drift: 0.8 }, 0.5).squealGain).toBe(0);
  });

  it('crackle louder, denser and brighter with each charge level', () => {
    const lv = [1, 2, 3].map((driftLevel) => settled({ speed: 18, throttle: 1, drift: 0.7, driftLevel }, 0.5));
    expect(settled({ speed: 18, throttle: 1, drift: 0.7, driftLevel: 0 }, 0.5).sparkGain).toBe(0);
    for (let i = 1; i < 3; i++) {
      expect(lv[i].sparkGain).toBeGreaterThan(lv[i - 1].sparkGain);
      expect(lv[i].sparkCutoff).toBeGreaterThan(lv[i - 1].sparkCutoff);
      expect(lv[i].sparkRate).toBeGreaterThanOrEqual(lv[i - 1].sparkRate);
    }
    expect(lv[2].sparkGain).toBeCloseTo(dbToGain(CAR_MIX.sparks), 3);
    // When the drift ends the shower fades in its own colour.
    const m = lv[2];
    settled({ speed: 18, throttle: 1, drift: 0, driftLevel: 0 }, 0.05, 1, m);
    expect(m.sparkCutoff).toBe(lv[2].sparkCutoff);
    settled({ speed: 18, throttle: 1 }, 1, 1, m);
    expect(m.sparkGain).toBeLessThan(1e-4);
  });
});

describe('the car model', () => {
  it('is silent at scene level 0 (menu, pause, results) whatever the car does', () => {
    const m = settled({ speed: 21, throttle: 1, drift: 0.9, driftLevel: 3, boost: 1 }, 1, 0);
    expect(m.engineGain).toBe(0);
    expect(m.roarGain).toBe(0);
    expect(m.scrubGain).toBe(0);
    expect(m.squealGain).toBe(0);
    expect(m.sparkGain).toBe(0);
  });

  it('never produces NaN or runaway values, whatever it is fed', () => {
    const m = new CarModel();
    const junk: Partial<AudioListenerState>[] = [
      { speed: NaN, throttle: NaN, drift: NaN, boost: NaN },
      { speed: -5, throttle: -1, drift: -7, boost: -1, driftLevel: 9 as 3 },
      { speed: 500, throttle: 9, drift: 4, boost: 60, driftLevel: 3 },
      { speed: Infinity, throttle: 1, grounded: false },
    ];
    for (const j of junk) {
      for (const dt of [0, 1 / 60, 0.25, -1, NaN]) {
        m.step(dt, state(j), 1);
        for (const v of outputs(m)) expect(Number.isFinite(v)).toBe(true);
        expect(m.engineHz).toBeLessThan(REDLINE_HZ * 1.5);
        expect(m.engineHz).toBeGreaterThanOrEqual(IDLE_HZ * 0.99);
        expect(m.engineGain).toBeLessThan(dbToGain(CAR_MIX.engine) * 1.5);
      }
    }
  });

  it('follows the same path at any frame rate', () => {
    const run = (fps: number): number[] => {
      const m = new CarModel();
      const script = (t: number): AudioListenerState => state({ speed: Math.min(21, t * 6), throttle: 1, drift: t > 2 && t < 3 ? 0.7 : 0, driftLevel: t > 2.5 && t < 3 ? 1 : 0, boost: t > 3 && t < 3.5 ? 3.5 - t : 0 });
      for (let f = 0; f < fps * 4; f++) m.step(1 / fps, script(f / fps), 1);
      return [m.engineHz, m.engineGain, m.roarGain, m.squealGain];
    };
    const a = run(30);
    const b = run(144);
    for (let i = 0; i < a.length; i++) expect(Math.abs(a[i] - b[i])).toBeLessThanOrEqual(Math.abs(b[i]) * 0.08 + 1e-4);
  });
});
