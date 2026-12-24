import { describe, expect, it } from 'vitest';
import { type InstancedBufferGeometry, PerspectiveCamera, Vector3, type Vector4 } from 'three';
import { DEFAULT_LOADOUT, type TrailId } from '../../src/contracts/cosmetics';
import { type GameEvent, copyPlayerSnapshot, newPlayerSnapshot } from '../../src/contracts/game';
import type { PropKind } from '../../src/contracts/life';
import { CarView } from '../../src/character/carView';
import { BURSTS } from '../../src/fx/bursts';
import { LOOK } from '../../src/fx/looks';
import { MAX_PARTICLES } from '../../src/fx/particles';
import { TRAILS } from '../../src/fx/trails';
import { FxView } from '../../src/fx/view';
import { CATALOGUE } from '../../src/meta/catalogue';

/** A car on the ground at the north pole, and its effects: `go` drives it along at `speed` for a while. */
function set() {
  const car = new CarView();
  const fx = new FxView({ hero: car, seed: 3 });
  const camera = new PerspectiveCamera(60, 2, 0.1, 5000);
  const R = 700 + car.standHeight;
  const a = newPlayerSnapshot();
  const b = newPlayerSnapshot();
  let angle = 0;
  const pose = (speed: number, change?: (s: typeof b) => void) => {
    b.mode = 'running';
    b.supported = true;
    b.surface = 'ground';
    b.position = { x: 0, y: Math.cos(angle) * R, z: Math.sin(angle) * R };
    b.up = { x: 0, y: Math.cos(angle), z: Math.sin(angle) };
    b.contactNormal = { ...b.up };
    b.heading = { x: 0, y: -Math.sin(angle), z: Math.cos(angle) };
    b.velocity = { x: 0, y: -Math.sin(angle) * speed, z: Math.cos(angle) * speed };
    b.throttle = speed > 0 ? 1 : 0;
    b.altitude = car.standHeight;
    b.drift = 0;
    b.driftLevel = 0;
    change?.(b);
  };
  pose(0);
  copyPlayerSnapshot(b, a);
  const go = (seconds: number, speed = 0, change?: (s: typeof b) => void, each?: () => void) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      copyPlayerSnapshot(b, a);
      angle += speed / 60 / R;
      pose(speed, change);
      b.time += 1 / 60;
      car.update(a, b, 1, 1 / 60);
      camera.position.set(b.position.x, b.position.y + 2, b.position.z - 6);
      camera.updateMatrixWorld();
      fx.update(a, b, 1, 1 / 60, camera);
      each?.();
    }
  };
  go(0.2);
  return { car, fx, go, at: () => new Vector3(b.position.x, b.position.y + 0.5, b.position.z + 1), up: new Vector3(0, 1, 0) };
}

/** How many of each look there are in the air (or are about to be). */
const looks = (fx: FxView): Map<number, number> => {
  const { numbers, stride, material, mesh } = fx.particles;
  const now = material.uniforms.uNow.value as number;
  const seen = new Map<number, number>();
  for (let i = 0; i < (mesh.geometry as InstancedBufferGeometry).instanceCount; i++) {
    const k = i * stride;
    if (now - numbers[k + 3] >= numbers[k + 7]) continue;
    const look = numbers[k + 16] % 64;
    seen.set(look, (seen.get(look) ?? 0) + 1);
  }
  return seen;
};

const sound = (fx: FxView): boolean => {
  const n = fx.particles.numbers;
  for (let i = 0; i < n.length; i++) if (!Number.isFinite(n[i])) return false;
  return true;
};

describe('bursts', () => {
  it('every kind throws something at every size, and all of it is gone in the end', () => {
    for (const kind of Object.keys(BURSTS) as (keyof typeof BURSTS)[]) {
      for (const scale of [0.1, 1, 6]) {
        const { fx, go, at, up } = set();
        fx.burst(kind, at(), up, scale);
        go(1 / 60);
        const n = fx.particles.count;
        expect(n, `${kind} at ${scale}`).toBeGreaterThan(0);
        // One burst must leave room for the rest of the world's.
        expect(n, `${kind} at ${scale}`).toBeLessThan(MAX_PARTICLES * 0.4);
        expect(sound(fx), `${kind} at ${scale}`).toBe(true);
        go(7);
        expect([...looks(fx).entries()].filter(([look]) => look !== LOOK.puff), `${kind} at ${scale}: what is left`).toEqual([]);
      }
    }
  });

  it('bad places, directions and sizes throw nothing that is not a number', () => {
    const { fx, go } = set();
    for (const kind of Object.keys(BURSTS) as (keyof typeof BURSTS)[]) {
      fx.burst(kind, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, 0);
      fx.burst(kind, { x: 1, y: 2, z: 3 }, { x: 0, y: 1, z: 0 }, Number.NaN);
    }
    go(0.1);
    expect(sound(fx)).toBe(true);
  });

  it('more than fits takes the place of the oldest', () => {
    const { fx, go, at, up } = set();
    for (let i = 0; i < 60; i++) fx.burst('confetti', at(), up, 1);
    fx.burst('hearts', at(), up, 1);
    go(1 / 60);
    expect(fx.particles.count).toBeLessThanOrEqual(MAX_PARTICLES);
    expect(fx.particles.count).toBeGreaterThan(MAX_PARTICLES * 0.8);
    expect(looks(fx).get(LOOK.heart) ?? 0).toBeGreaterThan(5);
    // Whole again after hours of it, too.
    for (let i = 0; i < 30; i++) {
      fx.burst('paper', at(), up, 2);
      go(0.5);
    }
    expect(sound(fx)).toBe(true);
    expect(fx.particles.count).toBeLessThanOrEqual(MAX_PARTICLES);
  });
});

describe('events', () => {
  const p = { x: 0, y: 702, z: 1 };
  const props = 'bin cone hydrant mailbox newsbox bench cafeChair cafeTable parasol planter melon crate cardboardBox barrier sign parkingMeter barrel binBag gnome flamingo lamp pizzaBox hat mattress football duck drum letter clamp glove balloon teddy'.split(' ') as PropKind[];
  const events: GameEvent[] = [
    { type: 'highFive', hand: 'left', position: p, quality: 1, chain: 1 },
    { type: 'highFive', hand: 'right', position: p, quality: 0.2, chain: 9 },
    ...(['air', 'hand', 'person', 'prop', 'vehicle', 'wall', 'clamp', 'sign'] as const).map((hit) => ({ type: 'slap', hand: 'left', hit, position: p }) as const),
    ...props.map((prop) => ({ type: 'propHit', prop, position: p, speed: 14, slapped: false }) as const),
    ...(['bump', 'crash', 'slap', 'land', 'grab'] as const).map((how) => ({ type: 'vehicleHit', vehicle: 'sedan', position: p, speed: 12, how }) as const),
    { type: 'vehicleDown', vehicle: 'bus', position: p, speed: 7 },
    { type: 'trickStart', trick: 'frontflip' },
    ...(['frontflip', 'rollLeft', 'spinRight', 'jazz'] as const).map((trick) => ({ type: 'trickTurn', trick, turns: 2 }) as const),
    { type: 'trickEnd', trick: 'backflip', turns: 3 },
    { type: 'trickBail', trick: 'backflip' },
    { type: 'pickup', item: 'pizza', position: p },
    { type: 'throw', item: 'pizza', position: p },
    { type: 'caught', item: 'pizza', position: p, good: true },
    { type: 'chainBanked', fans: 900, links: 7, multiplier: 8 },
    { type: 'chainLost' },
    { type: 'fame', level: 3, previous: 2 },
    { type: 'unlock', item: 'hat:cat' },
    { type: 'sticker', id: 'x' },
    { type: 'challengeEnd', id: 'x', time: 30, medal: 'gold', best: true },
    { type: 'collect', kind: 'bolt', id: 1, count: 1, total: 9 },
    { type: 'ringPassed', index: 1, total: 9 },
    { type: 'stumble' },
    { type: 'landed', impact: 24, surface: 'ground', roll: false },
    { type: 'landed', impact: 24, surface: 'water', roll: false },
    { type: 'boost', level: 3, duration: 1 },
    { type: 'driftLevel', level: 2 },
    { type: 'lineReleased', hand: 'left', quality: 1, perfect: true, boost: 1, streak: 3 },
    ...(['armPop', 'giantFive', 'camera', 'cash', 'hug', 'gust'] as const).map((cue) => ({ type: 'cue', cue, position: p }) as GameEvent),
  ];

  it('each has something to show for itself, and none of them breaks anything', () => {
    // What is somebody else's to show, or a ribbon's.
    const quiet = (e: GameEvent) => e.type === 'trickStart' || (e.type === 'slap' && (e.hit === 'air' || e.hit === 'hand')) || (e.type === 'vehicleHit' && e.how === 'slap');
    const { fx, go } = set();
    for (const e of events) {
      fx.particles.clear();
      fx.onEvent(e);
      const thrown = fx.particles.count;
      if (!quiet(e)) expect(thrown, JSON.stringify(e)).toBeGreaterThan(0);
      expect(thrown, JSON.stringify(e)).toBeLessThan(MAX_PARTICLES);
      go(1 / 30, 9);
      expect(sound(fx), JSON.stringify(e)).toBe(true);
    }
  });

  it('a square high five is a bigger one, and a long row a bigger one still', () => {
    const count = (quality: number, chain: number) => {
      const { fx } = set();
      fx.particles.clear();
      fx.onEvent({ type: 'highFive', hand: 'left', position: p, quality, chain });
      return fx.particles.count;
    };
    expect(count(0.9, 1)).toBeGreaterThan(count(0.4, 1));
    expect(count(0.9, 7)).toBeGreaterThan(count(0.9, 1) + 30);
  });

  it('is calmer with reduce motion on, but the star of a high five is not up for discussion', () => {
    const { fx, go } = set();
    const all = () => {
      fx.particles.clear();
      fx.onEvent({ type: 'highFive', hand: 'left', position: p, quality: 1, chain: 1 });
      const n = fx.particles.count;
      go(1 / 60);
      return { n, star: looks(fx).get(LOOK.burst) ?? 0 };
    };
    const lively = all();
    fx.applySettings({ ...fx.settings, reduceMotion: true });
    go(0.1);
    const calm = all();
    expect(calm.star).toBe(1);
    expect(calm.n).toBeLessThan(lively.n * 0.8);
  });
});

describe('trails', () => {
  it('every trail in the shop leaves something behind a car that drives, and nothing behind one that is parked', () => {
    for (const { id } of CATALOGUE.filter((i) => i.slot === 'trail')) {
      const { fx, go } = set();
      fx.applyLoadout({ ...DEFAULT_LOADOUT, trail: id as TrailId });
      go(1);
      const parked = [...looks(fx)].filter(([look]) => look !== LOOK.puff).length;
      expect(parked, `${id}, parked`).toBe(0);
      let ribbon = 0;
      go(2, 14, undefined, () => (ribbon = Math.max(ribbon, fx.glow.batch.vertexCount)));
      const left = looks(fx);
      left.delete(LOOK.puff);
      if (id === 'none') expect(left.size, 'none').toBe(0);
      else expect(TRAILS[id as TrailId], id).not.toBeNull();
      if (id === 'rainbow') expect(ribbon).toBeGreaterThan(12 * 20);
      if (id !== 'none' && id !== 'moondust') expect(left.size, id).toBeGreaterThan(0);
    }
  });
});

describe('marks on the ground', () => {
  it('are left by a drift, lie on the ground, and are gone again after a while', () => {
    const { fx, go } = set();
    go(0.5, 14);
    expect(fx.marks.mesh.geometry.drawRange.count).toBeLessThanOrEqual(6);
    go(1.5, 14, (s) => {
      s.drift = 0.9;
      s.driftLevel = 1;
    });
    const pieces = fx.marks.mesh.geometry.drawRange.count / 6;
    expect(pieces).toBeGreaterThan(40);
    const pos = fx.marks.mesh.geometry.getAttribute('position').array as Float32Array;
    for (let i = 0; i < pieces * 4; i++) {
      const r = Math.hypot(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
      expect(Math.abs(r - 700), `corner ${i} is ${r - 700} m off the ground`).toBeLessThan(0.12);
    }
    go(17);
    // (Never drawn yet, it keeps one empty piece to be drawn with.)
    expect(fx.marks.mesh.geometry.drawRange.count).toBeLessThanOrEqual(6);
  });

  it('are the shade under the car as well, for as long as it stands on something', () => {
    const { fx, go } = set();
    const { mesh, material } = fx.marks;
    const shade = material.uniforms.uShade.value as Vector4;
    const pos = mesh.geometry.getAttribute('position').array as Float32Array;
    const middle = () => {
      const m = new Vector3();
      for (let i = 0; i < 4; i++) m.add(new Vector3().fromArray(pos, i * 3));
      return m.divideScalar(4);
    };
    go(0.5, 10);
    expect(shade.x).toBeGreaterThan(0.95);
    expect(shade.y).toBeLessThan(0.03);
    // Four corners on the ground, and the car over the middle of them.
    for (let i = 0; i < 4; i++) expect(Math.abs(Math.hypot(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]) - 700), `corner ${i}`).toBeLessThan(0.05);
    expect(new Vector3().fromArray(pos, 0).distanceTo(new Vector3().fromArray(pos, 9)) / 2).toBeCloseTo(Math.hypot(1.15, 1.85), 2);
    expect(middle().distanceTo(fx.frame.position)).toBeLessThan(1);
    // In the air there is none, and nothing is drawn for it.
    go(0.4, 10, (s) => {
      s.mode = 'airborne';
      s.supported = false;
      s.contactNormal = { x: 0, y: 0, z: 0 };
    });
    expect(shade.x).toBe(0);
    expect(mesh.geometry.drawRange.count).toBeLessThanOrEqual(6);
  });

  it('never run out of road', () => {
    const { fx, go } = set();
    go(40, 16, (s) => {
      s.drift = -1;
      s.driftLevel = 3;
    });
    const n = fx.marks.mesh.geometry.drawRange.count / 6;
    expect(n).toBeLessThanOrEqual(420);
    expect(sound(fx)).toBe(true);
  });
});
