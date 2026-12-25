/**
 * The way up (DESIGN §3.12, src/sim/haul.ts): HAND with the thumb at a house takes the car on to its roof, HAND near
 * a marked place takes it there, and neither gets in the way of whoever only wants to swing past.
 *
 * The houses here are plain boxes with their fronts along z = 0, facing south, where the car stands.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { GameEvent, Hand } from '../../src/contracts/game';
import type { Vec3 } from '../../src/contracts/world';
import { Simulation } from '../../src/sim/simulation';
import { arcFloor, newThrough } from '../../src/sim/swing';
import { tuningFor } from '../../src/sim/tuning';
import { localToChart } from '../../src/world/chart';
import { at, axes, chartBox as box, openWorld, setVelocity } from './helpers';

const DEG = Math.PI / 180;
const NORTH = 90 * DEG;

/** The planet-local direction `angle` (rad from east, + toward north) at chart (x, z). */
function toward(x: number, z: number, angle: number): THREE.Vector3 {
  const { east, south } = axes(x, z);
  return east.clone().multiplyScalar(Math.cos(angle)).addScaledVector(south, -Math.sin(angle));
}

const house = (high: number, deep = 24): THREE.BufferGeometry => box(-20, 20, 0, high, -deep, 0);
/** Houses in a row along the road, from z0 to z1: each short enough to stand upright on a planet this small. */
const row = (high: number, z0: number, z1: number, id: number) => [-100, -60, -20, 20, 60].map((x, i) => box(x, x + 40, 0, high, z0, z1, id + i));

/** On the road at chart (x, z), its nose and the thumb to the north, where the house is; at `speed` along `way`. */
function onTheRoad(colliders: THREE.BufferGeometry[], z: number, { x = 0, thumb = NORTH as number | null, way = NORTH, speed = 0 } = {}): Simulation {
  const sim = new Simulation(openWorld(colliders), { spawn: { position: at(x, 0.65, z), heading: toward(x, z, way) } });
  sim.setControls('stick');
  if (thumb !== null) sim.setStick(toward(x, z, thumb), 1);
  if (speed > 0) {
    sim.player.standing = false;
    setVelocity(sim.player, toward(x, z, way).multiplyScalar(speed));
  }
  return sim;
}

const press = (sim: Simulation) => sim.pushAction({ kind: 'press', time: sim.inputClockNow() });
const release = (sim: Simulation) => sim.pushAction({ kind: 'release', time: sim.inputClockNow() });
const where = (p: Vec3) => localToChart(p.x, p.y, p.z, { x: 0, y: 0, z: 0 });
const climbOf = ({ snapshot: { velocity: v, up } }: Simulation): number => v.x * up.x + v.y * up.y + v.z * up.z;

type Told = GameEvent & { at: number };
/** Run it, noting what it tells, until `done` or for so long. */
function run(sim: Simulation, seconds: number, done?: (sim: Simulation) => boolean, told: Told[] = []): Told[] {
  const end = sim.time + seconds;
  while (sim.time < end) {
    sim.step();
    for (const e of sim.events) told.push({ ...e, at: sim.time } as Told);
    sim.clearEvents();
    if (done?.(sim)) break;
  }
  return told;
}
const hauls = (told: readonly Told[]) => told.filter((e) => e.type === 'haul') as (Told & { type: 'haul'; hand: Hand; top: boolean })[];
const count = (told: readonly Told[], type: GameEvent['type']): number => told.filter((e) => e.type === type).length;
const onRoof = (high: number) => (s: Simulation) => s.snapshot.supported && Math.abs(where(s.player.p).y - high) < 1.2;

describe('HAND at a house is the way up it (DESIGN §3.12)', () => {
  it('a tap or a hold in front of it: one pull, over the edge, and down on its wheels on the roof', () => {
    for (const high of [6, 11, 18, 28, 40]) {
      for (const far of [2.5, 7, 14, 20]) {
        for (const held of [0.05, 9]) {
          const name = `${high} m high, from ${far} m, held ${held} s`;
          const sim = onTheRoad([house(high)], far);
          press(sim);
          const told = run(sim, held === 9 ? 3 : 0.05, onRoof(high));
          if (held < 9) {
            release(sim);
            run(sim, 3, onRoof(high), told);
          }
          expect(onRoof(high)(sim), name).toBe(true);
          expect(sim.time, name).toBeLessThan(2.7);
          // In over the edge, and on the roof for certain: not on the brink of it.
          expect(where(sim.player.p).z, name).toBeLessThan(-1);
          expect(hauls(told).map((e) => e.top), name).toEqual([true]);
          // Close along a wall is where it is meant to be.
          expect(count(told, 'nearMiss') + count(told, 'wallrunStart') + count(told, 'lineFizzled'), name).toBe(0);
        }
      }
    }
  });

  it('however fast the car was coming down in front of it, its wheels do not go through the street', () => {
    for (const down of [12, 25, 40]) {
      for (const y of [1.2, 1.7, 3, 6]) {
        for (const far of [4, 9, 14]) {
          const name = `from ${y} m up and ${far} m off, falling at ${down} m/s`;
          const sim = onTheRoad([house(18)], far);
          sim.player.spawn(at(0, y, far), toward(0, far, NORTH));
          sim.player.standing = false;
          setVelocity(sim.player, axes(0, far).up.multiplyScalar(-down));
          press(sim);
          let low = Infinity;
          const told = run(sim, 3, (s) => ((low = Math.min(low, where(s.player.p).y)), onRoof(18)(s)));
          expect(onRoof(18)(sim), name).toBe(true);
          expect(hauls(told).length, name).toBe(1);
          expect(low, name).toBeGreaterThan(0.9);
        }
      }
    }
  });

  it('offers it in good time, and says what the hand would take hold of', () => {
    const sim = onTheRoad([house(18)], 14);
    run(sim, 0.1);
    const { haul } = sim.snapshot;
    expect(haul.offered).toBe(true);
    expect(haul.top).toBe(true);
    const edge = where(haul.point);
    expect(Math.abs(edge.y - 18)).toBeLessThan(0.5);
    expect(Math.abs(edge.z)).toBeLessThan(0.5);
    expect(haul.normal.x * axes(0, 0).south.x + haul.normal.y * axes(0, 0).south.y + haul.normal.z * axes(0, 0).south.z).toBeGreaterThan(0.95);
    // Too far off for a car on its wheels to mean it, and with the thumb elsewhere, there is nothing of the kind.
    for (const [z, thumb] of [[34, NORTH], [14, 0], [14, -NORTH]] as const) {
      const other = onTheRoad([house(18)], z, { thumb });
      run(other, 0.1);
      expect(other.snapshot.haul.offered, `from ${z} m, the thumb at ${thumb / DEG}°`).toBe(false);
    }
  });

  it('a tower takes several, hand after hand, and no arm gets tired of it', () => {
    const sim = onTheRoad([house(130)], 14);
    press(sim);
    const told = run(sim, 9, onRoof(130));
    expect(onRoof(130)(sim)).toBe(true);
    const pulls = hauls(told);
    expect(pulls.length).toBeGreaterThanOrEqual(3);
    expect(pulls.map((e) => e.top)).toEqual(pulls.map((_, i) => i === pulls.length - 1));
    expect(pulls.every((e, i) => i === 0 || e.hand !== pulls[i - 1].hand)).toBe(true);
    // The whole way at one pace: 130 m in under seven seconds.
    expect(sim.time).toBeLessThan(7);
  });

  it('and one tap means the whole of it, for as long as the thumb is at it', () => {
    const tap = (seconds: number, done: (s: Simulation) => boolean) => {
      const sim = onTheRoad([house(130)], 14);
      press(sim);
      const told = run(sim, 0.05);
      release(sim);
      return { sim, told: run(sim, seconds, done, told) };
    };
    const { sim, told } = tap(9, onRoof(130));
    expect(onRoof(130)(sim)).toBe(true);
    expect(sim.time).toBeLessThan(7);
    expect(hauls(told).length).toBeGreaterThanOrEqual(3);
    // On the wall after the first pull, and the thumb goes elsewhere: that was that.
    const other = tap(4, (s) => s.snapshot.mode === 'wallrun');
    expect(other.sim.snapshot.mode).toBe('wallrun');
    other.sim.setStick(axes(0, 0).south, 1);
    const more = run(other.sim, 5, (s) => s.snapshot.supported);
    expect(hauls(more)).toHaveLength(0);
    expect(other.sim.snapshot.altitude).toBeLessThan(2);
  });

  it('a one-armed car gets up there as well', () => {
    for (const hand of ['left', 'right'] as const) {
      for (const high of [18, 90]) {
        const sim = onTheRoad([house(high)], 12);
        sim.player.setArms(hand === 'left', hand === 'right');
        press(sim);
        const told = run(sim, 7, onRoof(high));
        expect(onRoof(high)(sim), `${hand}, ${high} m`).toBe(true);
        expect(hauls(told).every((e) => e.hand === hand)).toBe(true);
      }
    }
  });

  it('round what stands out of the front, and on to roofs no deeper than a car is long', () => {
    // A ledge all along it, half-way up.
    const ledge = onTheRoad([house(24), box(-20, 20, 11, 11.5, 0, 1.4, 8)], 12);
    press(ledge);
    run(ledge, 4, onRoof(24));
    expect(onRoof(24)(ledge)).toBe(true);
    // A strip of roof, the thumb pushing all the while: it comes down on it and not behind it.
    for (const deep of [3, 4.5]) {
      const strip = onTheRoad([house(15, deep)], 12);
      press(strip);
      run(strip, 4, onRoof(15));
      expect(onRoof(15)(strip), `${deep} m deep`).toBe(true);
    }
  });

  it('drumming on the button gets there no less, and is one way up, not many', () => {
    const sim = onTheRoad([house(25)], 14);
    const told: Told[] = [];
    for (let i = 0; i < 12 && !onRoof(25)(sim); i++) {
      press(sim);
      run(sim, 0.08, onRoof(25), told);
      release(sim);
      run(sim, 0.1, onRoof(25), told);
    }
    expect(onRoof(25)(sim)).toBe(true);
    expect(hauls(told).length).toBe(1);
  });

  it('a press counts for what was on offer a moment ago', () => {
    for (const [late, goes] of [[0.05, true], [0.2, true], [0.4, false]] as const) {
      const sim = onTheRoad([house(18)], 14, { thumb: 60 * DEG });
      run(sim, 0.1);
      expect(sim.snapshot.haul.offered).toBe(true);
      // The view turns, or the thumb slips: just past what counts as at the house.
      sim.setStick(toward(0, 14, 25 * DEG), 1);
      run(sim, late);
      expect(sim.snapshot.haul.offered).toBe(false);
      press(sim);
      expect(hauls(run(sim, 0.3)).length, `${late} s late`).toBe(goes ? 1 : 0);
    }
  });

  it('the thumb pulled away lets go of it, and nobody is thrown off', () => {
    const sim = onTheRoad([house(40)], 10);
    press(sim);
    run(sim, 0.8);
    expect(sim.snapshot.haul.on).toBe(true);
    sim.setStick(toward(0, 5, -NORTH), 1);
    run(sim, 0.25);
    expect(sim.snapshot.haul.on).toBe(false);
    expect(climbOf(sim)).toBeLessThan(19);
    // A thumb that is only let go has not said anything of the kind.
    const still = onTheRoad([house(40)], 10);
    press(still);
    run(still, 0.8);
    still.setStick(null, 0);
    run(still, 3, onRoof(40));
    expect(onRoof(40)(still)).toBe(true);
  });
});

describe('up there (DESIGN §3.12)', () => {
  /** On the roof of an 18 m house, HAND and the thumb as they were for the way up. */
  const upThere = (colliders: THREE.BufferGeometry[]) => {
    const sim = onTheRoad(colliders, 12);
    press(sim);
    run(sim, 3, onRoof(18));
    expect(onRoof(18)(sim)).toBe(true);
    return sim;
  };

  it('sets out gently, for as long as the thumb pushes on as it did', () => {
    const sim = upThere([house(18, 80)]);
    let fastest = 0;
    run(sim, 2, (s) => ((fastest = Math.max(fastest, s.snapshot.speed)), false));
    expect(fastest).toBeGreaterThan(7);
    expect(fastest).toBeLessThan(sim.tuning.roofPace + 0.5);
    // Not for ever, though; and a thumb that comes down afresh means what it says at once.
    run(sim, 2);
    expect(sim.snapshot.speed).toBeGreaterThan(15);
    const other = upThere([house(18, 80)]);
    other.setStick(null, 0);
    run(other, 0.2);
    other.setStick(toward(0, -3, NORTH), 1);
    run(other, 1);
    expect(other.snapshot.speed).toBeGreaterThan(15);
  });

  it('with HAND held it stays there: no arm reaches out until it has left the roof', () => {
    // (A taller house across the way, for something to hold on to.)
    const sim = upThere([house(18), box(-20, 20, 0, 70, -70, -45, 8)]);
    sim.setStick(null, 0);
    const told = run(sim, 4);
    expect(count(told, 'lineFired') + count(told, 'leap')).toBe(0);
    expect(onRoof(18)(sim)).toBe(true);
  });

  it('but over a parapet in its way it hops, whether there is anything to hold on to or not', () => {
    const sim = upThere([house(18), box(-20, 20, 18, 19.1, -24, -23.7, 8)]);
    const told = run(sim, 6, (s) => where(s.player.p).z < -25);
    expect(where(sim.player.p).z).toBeLessThan(-24);
    expect(count(told, 'leap')).toBeGreaterThan(0);
  });
});

describe('SLAP on the way up (DESIGN §3.12)', () => {
  it('is a slap, all the way over the edge: a hop that short has no room for a trick, and somebody may be waiting up there', () => {
    // At the wall, over the edge, and just before the wheels touch.
    for (const when of [0.3, 0.9, 1.1, 1.3]) {
      const sim = onTheRoad([house(18)], 12);
      press(sim);
      const told = run(sim, when);
      const up = !sim.snapshot.supported;
      const was = sim.player.slaps;
      sim.player.slapPress();
      run(sim, 0.1, undefined, told);
      sim.player.slapRelease();
      run(sim, 2, onRoof(18), told);
      expect(up, `after ${when} s`).toBe(true);
      expect(sim.player.slaps - was, `after ${when} s`).toBe(1);
      expect(count(told, 'trickStart') + count(told, 'stumble'), `after ${when} s`).toBe(0);
      expect(onRoof(18)(sim), `after ${when} s`).toBe(true);
    }
  });
});

describe('who only wants past a house is not taken up it (DESIGN §3.12)', () => {
  /** What is on offer to a car in mid-air by an avenue of houses, 6 m from their fronts, going east at `speed`. */
  const passing = (speed: number, thumb: number, setUp?: (sim: Simulation) => void): boolean => {
    const sim = onTheRoad(row(30, -24, 0, 10), 6, { thumb, way: 0, speed });
    const { x, y, z } = at(0, 12, 6);
    Object.assign(sim.player.p, { x, y, z });
    setUp?.(sim);
    run(sim, 0.06);
    return sim.snapshot.haul.offered;
  };

  it('a fast car means the house it flies at, not the ones it passes', () => {
    expect(passing(24, NORTH)).toBe(false);
    expect(passing(24, 50 * DEG)).toBe(false);
    // Hardly moving it is another matter.
    expect(passing(3, NORTH)).toBe(true);
    // And flying at one, that is the one.
    const sim = onTheRoad([house(30)], 24, { speed: 24 });
    Object.assign(sim.player.p, { ...at(0, 8, 24) });
    run(sim, 0.06);
    expect(sim.snapshot.haul.offered).toBe(true);
  });

  it('on the way to a ring it swings, unless the ring is up there', () => {
    const ring = (x: number, y: number, z: number) => (sim: Simulation) => sim.setThrough({ center: at(x, y, z), normal: axes(x, z).east, radius: 7 });
    expect(passing(5, NORTH, ring(60, 14, 12))).toBe(false);
    expect(passing(5, NORTH, ring(60, 34, 12))).toBe(true);
    // About in line with the house behind it, the thumb means the ring.
    expect(passing(5, NORTH, ring(0, 34, -10))).toBe(false);
  });
});

describe('a marked place (DESIGN §3.12)', () => {
  const mark = (x: number, y: number, z: number) => at(x, y, z);

  it('within the arm’s reach HAND takes the car there, the thumb only about that way', () => {
    for (const thumb of [NORTH, 60 * DEG, 125 * DEG, null]) {
      // On the left end of a roof 20 m up, 4 m in from its edge, and the car 30 m down the road.
      const goal = mark(-14, 20.8, -4);
      const sim = onTheRoad([house(20)], 26, { thumb });
      sim.setGoals([goal], 1);
      press(sim);
      const told = run(sim, 4, onRoof(20));
      const name = thumb === null ? 'the thumb let go' : `the thumb at ${thumb / DEG}°`;
      expect(onRoof(20)(sim), name).toBe(true);
      expect(hauls(told).length, name).toBe(1);
      // Beside it, and short of it.
      expect(sim.player.p.x - goal.x, name).toBeLessThan(6);
      expect(Math.hypot(sim.player.p.x - goal.x, sim.player.p.y - goal.y, sim.player.p.z - goal.z), name).toBeLessThan(5);
    }
  });

  it('one that is only an offer has to be pointed at', () => {
    // The same roof. In the free city nobody has to go anywhere: about that way is the way to a lot of other things.
    for (const [thumb, there] of [[115 * DEG, true], [60 * DEG, false], [null, false]] as const) {
      const goal = mark(-14, 20.8, -4);
      const sim = onTheRoad([house(20)], 26, { thumb });
      sim.setGoals([goal], 1, true);
      press(sim);
      run(sim, 4, onRoof(20));
      const { x, y, z } = sim.player.p;
      expect(Math.hypot(x - goal.x, y - goal.y, z - goal.z) < 5, thumb === null ? 'the thumb let go' : `the thumb at ${Math.round(thumb / DEG)}°`).toBe(there);
    }
  });

  it('from right under a crane it is in reach, though no house is', () => {
    // A jib 52 m over the road, and nothing else for miles.
    const high = 52;
    const sim = onTheRoad([box(-3, 3, high - 1, high, -30, 10)], 12, {});
    run(sim, 0.1);
    expect(sim.snapshot.haul.offered).toBe(false);
    sim.setGoals([mark(0, high + 0.8, 0)], 1);
    press(sim);
    run(sim, 0.1);
    release(sim);
    const told = run(sim, 4, onRoof(high));
    expect(onRoof(high)(sim)).toBe(true);
    expect(hauls(told).length).toBe(1);
  });

  it('from a higher roof, or from the air, it is drawn down on to it', () => {
    const goal = mark(0, 12.8, -10);
    const sim = onTheRoad([house(12), box(-20, 20, 0, 30, 14, 34, 8)], 24, {});
    Object.assign(sim.player.p, { ...at(0, 30.7, 17) });
    run(sim, 0.3);
    expect(sim.snapshot.supported).toBe(true);
    sim.setGoals([goal], 1);
    press(sim);
    const told = run(sim, 4, onRoof(12));
    expect(onRoof(12)(sim)).toBe(true);
    expect(hauls(told).length).toBe(1);
    expect(Math.hypot(sim.player.p.x - goal.x, sim.player.p.y - goal.y, sim.player.p.z - goal.z)).toBeLessThan(8);
    // It is put down, not dropped.
    const landed = told.find((e) => e.type === 'landed') as { impact: number } | undefined;
    expect(landed?.impact ?? 0).toBeLessThan(9);
  });

  it('at the very edge of a roof it is put down beside it or a bit further in: neither over the street nor on whoever is there', () => {
    // From the road, and out of the air over it; somebody stands so far in from the edge.
    for (const deep of [0.7, 1.4, 2.5, 4]) {
      for (const [name, high, from] of [['from the road', 0.65, 24], ['out of the air', 26, 20], ['from right over it', 24, -deep]] as const) {
        const goal = mark(3, 12.8, -deep);
        const sim = onTheRoad([house(12)], from, { x: 3 });
        if (high > 1) {
          Object.assign(sim.player.p, { ...at(3, high, from) });
          sim.player.standing = sim.player.supported = false;
          setVelocity(sim.player, toward(3, from, NORTH).multiplyScalar(6));
        }
        sim.setGoals([goal], 1);
        press(sim);
        run(sim, 0.1);
        release(sim);
        run(sim, 4, onRoof(12));
        const what = `${name}, ${deep} m in`;
        expect(onRoof(12)(sim), what).toBe(true);
        const far = Math.hypot(sim.player.p.x - goal.x, sim.player.p.y - goal.y, sim.player.p.z - goal.z);
        expect(far, what).toBeGreaterThan(1.6);
        expect(far, what).toBeLessThan(5.5);
      }
    }
  });

  it('with a tower in front of it the arm goes round, over another edge of the same roof', () => {
    // What is marked is by the left end of the roof, and the tower is nearly as wide as the way there.
    const goal = mark(-15, 14.8, -8);
    for (const tower of [false, true]) {
      const sim = onTheRoad([house(14), ...(tower ? [box(-14, 2, 0, 70, 3, 13, 9)] : [])], 22, { x: -8, thumb: null });
      sim.setGoals([goal], 1);
      // (One way round is looked at at a time.)
      run(sim, 0.3);
      expect(sim.snapshot.haul.offered).toBe(true);
      press(sim);
      const told = run(sim, 5, onRoof(14));
      const name = tower ? 'a tower in front' : 'nothing in front';
      expect(onRoof(14)(sim), name).toBe(true);
      expect(hauls(told).length, name).toBe(1);
      expect(Math.hypot(sim.player.p.x - goal.x, sim.player.p.y - goal.y, sim.player.p.z - goal.z), name).toBeLessThan(7);
    }
  });

  it('on its roof the car drives to it', () => {
    const sim = onTheRoad([house(12, 60)], 24, {});
    Object.assign(sim.player.p, { ...at(0, 12.7, -4) });
    sim.setGoals([mark(0, 12.8, -40)], 1);
    run(sim, 0.4);
    expect(sim.snapshot.supported).toBe(true);
    expect(sim.snapshot.haul.offered).toBe(false);
  });

  it('and over what stands in its way there HAND takes it, a tank or the like; not over what it drives up on to', () => {
    // (A narrow house: on a planet this small a flat roof 60 m long hangs through by more than half a step.)
    for (const [high, over] of [[3, true], [0.8, false]] as const) {
      const sim = onTheRoad([box(-8, 8, 0, 12, -36, 0), box(-4, 4, 11, 11.75 + high, -20, -17, 8)], 24);
      sim.player.spawn(at(0, 12.9, -7), toward(0, -7, NORTH));
      sim.setGoals([mark(0, 12.8, -29)], 1);
      run(sim, 0.4);
      expect(sim.snapshot.supported).toBe(true);
      expect(sim.snapshot.haul.offered, `${high} m high`).toBe(over);
      if (!over) continue;
      press(sim);
      const told = run(sim, 3, (s) => s.time > 0.8 && s.snapshot.supported);
      expect(hauls(told).length).toBe(1);
      expect(onRoof(12)(sim)).toBe(true);
      expect(Math.abs(where(sim.player.p).z + 29)).toBeLessThan(5);
    }
  });

  it('down in the street it stays on its wheels by it, however long HAND is held', () => {
    // On the road between the houses with HAND down: a hop, and as it lands, 25 m on there is something in the road.
    const drive = (marked: boolean) => {
      const sim = onTheRoad([...row(40, -30, -10, 10), ...row(40, 10, 30, 20)], 0, { x: -60, thumb: 0, way: 0, speed: 12 });
      sim.player.setArms(false, false);
      press(sim);
      run(sim, 0.3);
      run(sim, 2, (s) => s.snapshot.supported);
      sim.player.setArms(true, true);
      const { x, z } = where(sim.player.p);
      const goal = at(x + 25, 1, z);
      if (marked) sim.setGoals([goal], 1);
      return count(run(sim, 3, (s) => where(s.player.p).x > x + 22), 'lineFired');
    };
    expect(drive(false)).toBeGreaterThan(0);
    expect(drive(true)).toBe(0);
  });

  it('down in the street in front of a house the thumb is at that, and at no house behind it', () => {
    // On its way down to the road, 18 m from the house: how high up is what HAND would take hold of?
    const offered = (z: number | null, high = 14): number | null => {
      const sim = onTheRoad([house(30)], 18, { speed: 6 });
      Object.assign(sim.player.p, { ...at(0, high, 18) });
      if (z !== null) sim.setGoals([mark(0, 1, z)], 1);
      run(sim, 0.1);
      expect(sim.snapshot.supported).toBe(false);
      return sim.snapshot.haul.offered ? where(sim.snapshot.haul.point).y : null;
    };
    expect(offered(null)).toBeCloseTo(30, 0);
    for (const z of [6, 1.5]) {
      // From up there it is the street itself; so low over it already it is nothing, for it is down in a moment.
      expect(offered(z)).toBeCloseTo(0, 0);
      expect(offered(z, 5)).toBe(null);
    }
    // Behind the house is another matter: over it is the way there.
    expect(offered(-30)).toBeCloseTo(30, 0);
  });

  it('down in the street HAND takes the car there out of the air, or off a roof, and puts it on its wheels', () => {
    const goal = mark(0, 1.4, 16);
    for (const [name, high, from] of [['in flight', 32, -8], ['low over the road', 9, 44], ['on a roof', 12.7, -4]] as const) {
      for (const held of [0.1, 9]) {
        const sim = onTheRoad([house(12)], 24, { thumb: name === 'low over the road' ? NORTH : -NORTH, way: -NORTH });
        Object.assign(sim.player.p, { ...at(0, high, from) });
        sim.player.standing = sim.player.supported = false;
        if (name === 'on a roof') run(sim, 0.3);
        else setVelocity(sim.player, toward(0, from, name === 'in flight' ? -NORTH : NORTH).multiplyScalar(12));
        sim.setGoals([goal], 1);
        press(sim);
        const far = () => Math.hypot(sim.player.p.x - goal.x, sim.player.p.y - goal.y, sim.player.p.z - goal.z);
        const told = run(sim, held, () => sim.snapshot.supported && where(sim.player.p).y < 1);
        if (held < 9) {
          release(sim);
          run(sim, 3, () => sim.snapshot.supported && where(sim.player.p).y < 1, told);
        }
        const what = `${name}, ${held < 9 ? 'tapped' : 'held'}`;
        expect(hauls(told).length, what).toBe(1);
        expect(far(), what).toBeLessThan(5);
        expect((told.find((e) => e.type === 'landed') as { impact: number } | undefined)?.impact ?? 0, what).toBeLessThan(9);
        // With the thumb still pushing, and HAND still held, it does not race away from there.
        run(sim, 0.8);
        expect(sim.snapshot.supported, what).toBe(true);
        expect(sim.snapshot.speed, what).toBeLessThan(12);
        expect(count(told, 'lineFired'), what).toBe(1);
      }
    }
  });
});

describe('low down a line lifts the car (DESIGN §3.2)', () => {
  const T = tuningFor('standard');

  it('higher from low over the road than from up among the houses, and never into the road', () => {
    const floors = [1, 4, 8, 12, 16, 22, 40].map((h) => arcFloor(h, 40, 20, 0, null, T));
    expect(floors[0]).toBeGreaterThan(7);
    expect(floors[1]).toBeGreaterThan(floors[0]);
    expect(Math.max(...floors)).toBeLessThanOrEqual(T.liftTo);
    // From up there it swoops down to the traffic, which is where the speed is.
    expect(floors.at(-2)).toBe(T.clearance);
    expect(floors.at(-1)).toBe(T.clearance);
    expect(Math.min(...floors)).toBe(T.clearance);
  });

  it('no more than the line has to spare, and not in a turn or on the way to a ring', () => {
    for (const high of [6, 10, 16, 25]) expect(arcFloor(3, high, 8, 0, null, T) - T.clearance).toBeLessThanOrEqual(T.liftShare * (high - T.clearance) + 1e-9);
    // A fast car keeps a line to swing on: a short one would whip it round.
    expect(arcFloor(3, 17, 28, 0, null, T)).toBeLessThan(arcFloor(3, 17, 8, 0, null, T));
    expect(arcFloor(3, 15, 28, 0, null, T)).toBe(T.clearance);
    expect(arcFloor(3, 40, 20, 1, null, T)).toBe(T.clearance);
    expect(arcFloor(3, 40, 20, 0.5, null, T)).toBeLessThan(arcFloor(3, 40, 20, 0, null, T));
    const ring = newThrough();
    expect(arcFloor(3, 40, 20, 0, ring, T)).toBeGreaterThan(T.clearance);
    ring.on = true;
    expect(arcFloor(3, 40, 20, 0, ring, T)).toBe(T.clearance);
  });
});
