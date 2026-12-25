/**
 * The stick's swing (DESIGN §3.2, src/sim/swing.ts), its aim (src/sim/reach.ts), and what one thumb can do
 * with it: that it is a pendulum and not a ride on rails, that holding on is enough to get about, that
 * letting go in time is rewarded, that a tap is a pull and a wall is a road.
 *
 * The stand-in's avenues run east along z = 0, ±150 …, from x = −650 to 650, 32 m from front to front; its
 * streets run south along x = ±50, ±150 …, 20 m from front to front.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import type { GameEvent, Hand } from '../../src/contracts/game';
import { newSphereContact, type Vec3 } from '../../src/contracts/world';
import { crossRing } from '../../src/modes/crossing';
import { Simulation } from '../../src/sim/simulation';
import type { Tuning } from '../../src/sim/tuning';
import { localToChart } from '../../src/world/chart';
import { DT, at, axes, energy, makePlayer, openWorld, setVelocity, standIn, type Rig } from './helpers';

const DEG = Math.PI / 180;
/** Nothing but the line and the car: no working oneself up, no arm drawing in, no air. */
const BARE: Partial<Tuning> = { pumpFast: 0, pumpSlow: 0, tug: 0, tugSlow: 0, flySpeed: 1e5 };

/** The planet-local direction `angle` (rad from east, + toward north) at chart (x, z). */
function toward(x: number, z: number, angle: number): THREE.Vector3 {
  const { east, south } = axes(x, z);
  return east.clone().multiplyScalar(Math.cos(angle)).addScaledVector(south, -Math.sin(angle));
}

const speedOf = (v: Vec3): number => Math.hypot(v.x, v.y, v.z);
const climbOf = ({ snapshot: { velocity: v, up } }: Simulation): number => v.x * up.x + v.y * up.y + v.z * up.z;
const heightOf = (p: Vec3): number => Math.hypot(p.x, p.y, p.z) - 700;

/** A car in the open at chart (0, h, 0), going east at `along` and up at `climb` (m/s), the stick held east; an anchor to hold on to. */
function inTheOpen(h: number, along: number, climb: number, anchor: [number, number, number], tune: Partial<Tuning> = {}): Rig {
  const rig = makePlayer(openWorld(), tune);
  const { east, up } = axes(0, 0);
  rig.player.spawn(at(0, h, 0), east);
  rig.player.setStickMode(true);
  rig.player.setStick(east, 1);
  rig.player.standing = false;
  setVelocity(rig.player, east.clone().multiplyScalar(along).addScaledVector(up, climb));
  rig.targets.set('left', at(...anchor));
  rig.targets.set('right', at(...anchor));
  return rig;
}

/** A car in the stand-in city under the stick, at chart (x, h, z) going `angle` at `speed`, climbing at `climb`. */
function inTheCity(x: number, h: number, z: number, angle: number, speed: number, stick: number | null = angle, climb = 0): Simulation {
  const heading = toward(x, z, angle);
  const { up } = axes(x, z);
  const sim = new Simulation(standIn().query, { spawn: { position: at(x, h, z), heading } });
  sim.setControls('stick');
  sim.player.standing = false;
  sim.player.v.x = heading.x * speed + up.x * climb;
  sim.player.v.y = heading.y * speed + up.y * climb;
  sim.player.v.z = heading.z * speed + up.z * climb;
  if (stick !== null) sim.setStick(toward(x, z, stick), 1);
  return sim;
}

const press = (sim: Simulation) => sim.pushAction({ kind: 'press', time: sim.inputClockNow() });
const release = (sim: Simulation) => sim.pushAction({ kind: 'release', time: sim.inputClockNow() });

type Told = GameEvent & { at: number };

/** Step for `seconds`, or until `done` says so; every event with its time. */
function run(sim: Simulation, seconds: number, told: Told[] = [], done?: (sim: Simulation, now: readonly GameEvent[]) => boolean): Told[] {
  const end = sim.time + seconds;
  while (sim.time < end) {
    sim.step();
    for (const e of sim.events) told.push({ ...e, at: sim.time } as Told);
    const over = done?.(sim, sim.events) ?? false;
    sim.clearEvents();
    if (over) break;
  }
  return told;
}

const count = (told: readonly Told[], type: GameEvent['type']): number => told.filter((e) => e.type === type).length;

describe('the swing is a pendulum (DESIGN §3.2)', () => {
  it('trades height for speed and speed for height, and loses nothing on the way', () => {
    // From 45 m up, onto an anchor 60 m up and 35 m ahead: down, through the bottom and up the other side.
    const { player, tuning } = inTheOpen(45, 12, -2, [35, 60, 0], { ...BARE, holdEnd: 200 });
    player.actionPress(0);
    let before = NaN;
    let lowest = Infinity;
    let fastest = 0;
    let worst = 0;
    for (let i = 0; i < 4 / DT && !(player.swingAngle() > 35 * DEG); i++) {
      player.step(DT);
      if (!player.left.taut && !player.right.taut) continue;
      const e = energy(player.p, player.v, tuning.gravity);
      if (Number.isNaN(before)) before = e;
      worst = Math.max(worst, Math.abs(e - before));
      if (heightOf(player.p) < lowest) {
        lowest = heightOf(player.p);
        fastest = speedOf(player.v);
      }
    }
    // It went a long way down and up again …
    expect(45 - lowest).toBeGreaterThan(10);
    expect(heightOf(player.p)).toBeGreaterThan(lowest + 4);
    // … and what it had at the top it had at the bottom: 1 J/kg is 5 cm of height.
    expect(worst).toBeLessThan(3);
    expect(fastest).toBeGreaterThan(20);
  });

  it('a line only pulls: hanging slack it does nothing at all', () => {
    // Thrown up at the anchor: until the line is taut the car flies as if it held nothing.
    const held = inTheOpen(30, 14, 12, [30, 62, 0], BARE);
    const free = inTheOpen(30, 14, 12, [30, 62, 0], BARE);
    held.player.actionPress(0);
    let slack = 0;
    for (let i = 0; i < 2 / DT; i++) {
      held.player.step(DT);
      free.player.step(DT);
      const rope = held.player.left.active ? held.player.left : held.player.right;
      if (!rope.attached) continue;
      if (rope.taut) break;
      slack++;
      expect(Math.hypot(held.player.p.x - free.player.p.x, held.player.p.y - free.player.p.y, held.player.p.z - free.player.p.z)).toBeLessThan(0.02);
    }
    expect(slack * DT).toBeGreaterThan(0.3);
  });

  it('the pull turns the car’s speed along the arc and does not eat it', () => {
    // Falling straight past an anchor: the hardest thing to ask of a line.
    const { player, tuning } = inTheOpen(60, 9, -22, [12, 72, 0], { ...BARE, holdEnd: 200 });
    player.actionPress(0);
    let before = NaN;
    for (let i = 0; i < 1.2 / DT; i++) {
      player.step(DT);
      const rope = player.left.active ? player.left : player.right;
      if (rope.taut && Number.isNaN(before)) before = energy(player.p, player.v, tuning.gravity);
    }
    const after = energy(player.p, player.v, tuning.gravity);
    expect(Number.isNaN(before)).toBe(false);
    // Within the energy of a metre of height, though the line caught 22 m/s of it across.
    expect(Math.abs(after - before)).toBeLessThan(1.5 * tuning.gravity);
  });

  it('never wrenches: no step changes the car’s speed by more than an arm can pull', () => {
    for (const [h, along, climb] of [
      [40, 20, -5],
      [18, 26, -24],
      [12, 14, -30],
      [30, 34, 4],
      [55, 6, -34],
    ]) {
      const { player, tuning } = inTheOpen(h, along, climb, [24, h + 22, 6]);
      player.actionPress(0);
      const was = new THREE.Vector3();
      let hardest = 0;
      for (let i = 0; i < 2.5 / DT && !player.supported; i++) {
        was.set(player.v.x, player.v.y, player.v.z);
        player.step(DT);
        if (player.supported) break;
        const rope = player.left.active ? player.left : player.right;
        if (!rope.attached) continue;
        hardest = Math.max(hardest, was.sub(new THREE.Vector3(player.v.x, player.v.y, player.v.z)).length() / DT);
      }
      expect(hardest, `${h} m up, ${along} along, ${climb} up`).toBeLessThan(2 * tuning.pullHard);
    }
  });

  it('winds in, no harder than it must, when the arc would end in the road', () => {
    // An anchor low enough for a line of its own length to put the car through the street.
    const { player, tuning } = inTheOpen(26, 20, -6, [26, 30, 5]);
    player.actionPress(0);
    let lowest = Infinity;
    let fastest = 0;
    let landed = false;
    for (let i = 0; i < 3 / DT && player.swingAngle() < 40 * DEG; i++) {
      player.step(DT);
      landed ||= player.supported;
      lowest = Math.min(lowest, heightOf(player.p));
      fastest = Math.max(fastest, speedOf(player.v));
    }
    expect(landed).toBe(false);
    expect(lowest).toBeGreaterThan(tuning.standHeight);
    // Winding in is there to clear the road, not to launch the car.
    expect(fastest).toBeLessThan(Math.sqrt(20 * 20 + 6 * 6 + 2 * tuning.gravity * 26) + 1);
  });

  it('goes to the side its anchor is on only a little when the stick says straight on, and round it when the stick says so', () => {
    const swing = (stick: number): number => {
      const { player } = inTheOpen(40, 22, -4, [26, 62, -16], { holdEnd: 200 });
      player.setStick(toward(0, 0, stick), 1);
      player.actionPress(0);
      for (let i = 0; i < 1.4 / DT; i++) player.step(DT);
      const a = localToChart(player.p.x, player.p.y, player.p.z, new THREE.Vector3());
      const b = localToChart(player.p.x + player.v.x * 0.01, player.p.y + player.v.y * 0.01, player.p.z + player.v.z * 0.01, new THREE.Vector3());
      return Math.atan2(-(b.z - a.z), b.x - a.x) / DEG;
    };
    const straight = swing(0);
    const round = swing(80 * DEG);
    expect(straight).toBeGreaterThan(-3);
    expect(straight).toBeLessThan(14);
    expect(round).toBeGreaterThan(40);
    // Leaning the other way holds it off the anchor's side.
    expect(swing(-30 * DEG)).toBeLessThan(-5);
  });
});

describe('holding on is enough (DESIGN §2.4)', () => {
  it('with the button held and the stick up the street it goes on, hand over hand, off the ground and off the walls', () => {
    for (const x of [-640, -420, 120]) {
      const sim = inTheCity(x, 26, 0, 0, 20);
      press(sim);
      let lowest = Infinity;
      let furthest = 0;
      let gone = 0;
      const told = run(sim, 9, [], (s) => {
        lowest = Math.min(lowest, s.snapshot.altitude);
        const p = localToChart(s.player.p.x, s.player.p.y, s.player.p.z, new THREE.Vector3());
        furthest = Math.max(furthest, Math.abs(p.z));
        gone = p.x - x;
        return false;
      });
      const hands = told.flatMap((e) => (e.type === 'lineAttached' ? [e.hand] : []));
      expect(hands.length, `from ${x}`).toBeGreaterThanOrEqual(3);
      expect(new Set(hands).size).toBe(2);
      expect(count(told, 'landed') + count(told, 'stumble')).toBe(0);
      expect(lowest).toBeGreaterThan(1);
      expect(furthest).toBeLessThan(15);
      expect(gone / 9).toBeGreaterThan(16);
    }
  });

  it('gets going from a standstill, wherever that is: the arm reaches down the street, and a second later it swings', () => {
    for (const x of [-640, -560, -480, -330, -120, 20, 220, 420]) {
      const sim = inTheCity(x, 1, 0, 0, 0);
      run(sim, 0.5);
      press(sim);
      const from = sim.time;
      let ahead = 0;
      run(sim, 1.5, [], (s, now) => {
        for (const e of now) if (e.type === 'lineAttached') ahead = new THREE.Vector3().subVectors(e.point as THREE.Vector3, s.player.p as THREE.Vector3).dot(axes(x, 0).east);
        return s.snapshot.speed > 18;
      });
      expect(sim.snapshot.speed, `from ${x}: the first line went ${ahead.toFixed(0)} m ahead`).toBeGreaterThan(18);
      run(sim, 3 - (sim.time - from));
      expect(localToChart(sim.player.p.x, sim.player.p.y, sim.player.p.z, new THREE.Vector3()).x - x, `from ${x}, after 3 s`).toBeGreaterThan(55);
    }
  });

  it('gets going from full driving speed as well: the first swing is faster than driving on would be', () => {
    let far = 0;
    const places = [-640, -560, -480, -330, -120, 20, 220, 420];
    for (const x of places) {
      const sim = inTheCity(x, 1, 0, 0, 21);
      run(sim, 0.3);
      const place = () => localToChart(sim.player.p.x, sim.player.p.y, sim.player.p.z, new THREE.Vector3()).x;
      const from = place();
      press(sim);
      run(sim, 3);
      expect(place() - from, `from ${x}`).toBeGreaterThan(55);
      far += place() - from;
    }
    expect(far / places.length).toBeGreaterThan(3 * 21);
  });

  it('starts from the road as well: hold, and it is off', () => {
    const sim = inTheCity(-640, 1, 0, 0, 0);
    run(sim, 0.5);
    expect(sim.player.supported).toBe(true);
    press(sim);
    let highest = 0;
    let landed = false;
    const from = localToChart(sim.player.p.x, sim.player.p.y, sim.player.p.z, new THREE.Vector3()).x;
    run(sim, 0.2);
    run(sim, 5.8, [], (s) => {
      highest = Math.max(highest, s.snapshot.altitude);
      landed ||= s.player.supported;
      return false;
    });
    expect(landed).toBe(false);
    expect(highest).toBeGreaterThan(12);
    expect(localToChart(sim.player.p.x, sim.player.p.y, sim.player.p.z, new THREE.Vector3()).x - from).toBeGreaterThan(65);
  });

  it('pressed where there is nothing to hold, it waits: the first thing in reach it takes, and hops up off the road for it', () => {
    // A hundred metres outside the city, on the road that leads in, and nothing but grass to either side.
    const sim = inTheCity(-770, 1, 0, 0, 18);
    run(sim, 0.4);
    expect(sim.player.supported).toBe(true);
    press(sim);
    const told = run(sim, 1.6);
    expect(count(told, 'lineFizzled')).toBe(1);
    expect(count(told, 'lineFired')).toBe(0);
    expect(count(told, 'landed')).toBe(1);
    // The thumb has not moved. No hopping about while there is nothing to hop for.
    const later = run(sim, 9);
    const first = later.find((e) => e.type === 'lineFired')!;
    expect(first).toBeDefined();
    expect(later.filter((e) => e.type === 'leap' && e.at < first.at).length).toBe(1);
    expect(count(later, 'lineAttached')).toBeGreaterThanOrEqual(3);
    // Letting go now is letting go of a swing, not a tap.
    release(sim);
    expect(count(run(sim, 0.3), 'zip')).toBe(0);
  });

  it('whatever took the last hold, a wall or the road, the next one follows', () => {
    // Into the front at z = −14 on a line, thumb held at it, then away along the street.
    const sim = inTheCity(-420, 14, 0, 60 * DEG, 22);
    press(sim);
    const told = run(sim, 6, [], (_, now) => now.some((e) => e.type === 'wallrunStart'));
    expect(count(told, 'wallrunStart')).toBe(1);
    sim.setStick(toward(-400, 0, 0), 1);
    const on = run(sim, 9);
    expect(count(on, 'lineAttached')).toBeGreaterThanOrEqual(3);
    // And down on the road between two holds: set there, thumb and all.
    const low = inTheCity(-300, 3, 0, 0, 16, 0, -12);
    run(low, 0.05);
    press(low);
    const after = run(low, 6);
    expect(count(after, 'lineAttached')).toBeGreaterThanOrEqual(2);
    expect(low.snapshot.altitude).toBeGreaterThan(3);
  });

  it('the stick let go, the car hangs on the one line and swings to and fro', () => {
    const sim = inTheCity(-640, 30, 0, 0, 14, null);
    press(sim);
    const told = run(sim, 8);
    expect(count(told, 'lineAttached')).toBe(1);
    expect(count(told, 'lineReleased')).toBe(0);
  });

  it('says of every line exactly once that it is let go, however that came about', () => {
    const sim = inTheCity(-640, 26, 0, 0, 20);
    const told: Told[] = [];
    for (let i = 0; i < 12; i++) {
      press(sim);
      run(sim, [0.5, 0.9, 1.4, 1.9, 2.6][i % 5], told);
      release(sim);
      run(sim, 0.35, told);
    }
    run(sim, 0.5, told);
    expect(count(told, 'lineAttached')).toBeGreaterThan(8);
    // (A line may be let go before it lands, too.)
    expect(count(told, 'zip')).toBe(0);
    expect(count(told, 'lineReleased')).toBe(count(told, 'lineFired'));
  });
});

describe('letting go in time (DESIGN §3.4)', () => {
  /** Down the avenue between the towers in the middle of town, falling into the first swing. */
  const aSwing = () => inTheCity(-100, 28, 0, 0, 20, 0, -6);

  /** Swing, and let go `late` seconds after the game says now (before it, if negative). */
  const letGo = (late: number) => {
    const sim = aSwing();
    press(sim);
    const told: Told[] = [];
    // How long until it says so, from a run of its own.
    const twin = aSwing();
    press(twin);
    const sweet = run(twin, 4, [], (_, now) => now.some((e) => e.type === 'swingSweet')).at(-1)!;
    expect(sweet.type).toBe('swingSweet');
    run(sim, sweet.at + late - sim.time, told);
    const before = sim.snapshot.speed;
    release(sim);
    run(sim, 0.3, told);
    const first = told.find((e) => e.type === 'lineReleased');
    return { told, before, after: sim.snapshot.speed, release: first?.type === 'lineReleased' ? first : null };
  };

  it('is told when: once a swing, before the arm lets go by itself', () => {
    const sim = aSwing();
    press(sim);
    const told = run(sim, 9);
    const swings = count(told, 'lineReleased');
    expect(swings).toBeGreaterThanOrEqual(2);
    expect(count(told, 'swingSweet')).toBeGreaterThanOrEqual(swings - 1);
    expect(count(told, 'swingSweet')).toBeLessThanOrEqual(count(told, 'lineAttached'));
    const sweet = told.find((e) => e.type === 'swingSweet')!;
    const over = told.find((e) => e.type === 'lineReleased')!;
    expect(over.at - sweet.at).toBeGreaterThan(0.12);
  });

  it('then it is a perfect one, and throws the car on; too early it is a plain one, and loses nothing', () => {
    const good = letGo(0.06);
    expect(good.release?.perfect).toBe(true);
    expect(good.release?.quality).toBe(1);
    expect(good.after).toBeGreaterThan(good.before + 2);
    const early = letGo(-0.5);
    expect(early.release?.perfect).toBe(false);
    expect(early.told.some((e) => e.type === 'swingSweet')).toBe(false);
  });

  it('a thumb that is a moment late is still in time, and one that holds on gets nothing', () => {
    const twin = aSwing();
    press(twin);
    // The arm has let go by itself.
    run(twin, 5, [], (s) => s.time > 0.4 && !s.player.left.active && !s.player.right.active);
    const told = run(twin, 0.08);
    release(twin);
    run(twin, 0.3, told);
    const releases = told.filter((e) => e.type === 'lineReleased');
    expect(releases.length).toBe(1);
    expect(releases[0].type === 'lineReleased' && releases[0].perfect).toBe(true);

    const held = aSwing();
    press(held);
    const all = run(held, 6);
    for (const e of all) if (e.type === 'lineReleased') expect(e.perfect).toBe(false);
  });

  /** Down the avenue, letting go `late` seconds after every light, or never, and holding on again as it falls. */
  const downTheAvenue = (late: number, seconds: number): Told[] => {
    const sim = inTheCity(-600, 26, 0, 0, 20, 0, -6);
    const told: Told[] = [];
    let due = Infinity;
    let since = 0;
    press(sim);
    run(sim, seconds, told, (s, now) => {
      const { v, up } = s.player;
      if (now.some((e) => e.type === 'swingSweet')) due = s.time + late;
      if (s.player.actionDown()) {
        if (s.time < due) return false;
        release(s);
        due = Infinity;
        since = s.time;
      } else if (s.time - since > 0.3 && (v.x * up.x + v.y * up.y + v.z * up.z < 0 || s.snapshot.supported)) press(s);
      return false;
    });
    return told;
  };

  it('the light is on for about a third of a second before the arm lets go by itself', () => {
    const told = downTheAvenue(Infinity, 24);
    const on: number[] = [];
    let lit = NaN;
    for (const e of told) {
      if (e.type === 'swingSweet') lit = e.at;
      else if (e.type === 'lineReleased' && !Number.isNaN(lit)) {
        on.push(e.at - lit);
        lit = NaN;
      }
    }
    on.sort((a, b) => a - b);
    expect(on.length).toBeGreaterThan(5);
    expect(on[on.length >> 1]).toBeGreaterThan(0.27);
    expect(on[on.length >> 1]).toBeLessThan(0.55);
  });

  it('low over the road and fast, too: long enough a light, and then a flight, not the next line at once', () => {
    for (const [h, speed, ahead, high] of [[3, 28, 10, 15], [3, 24, 10, 14], [4, 28, 14, 18], [2.5, 22, 8, 13]] as const) {
      const { player, targets, events } = inTheOpen(h, speed, 0, [ahead, high, 0]);
      player.actionPress(0);
      let lit = NaN;
      let free = NaN;
      let next = NaN;
      for (let t = 0; t < 5 && Number.isNaN(next); t += DT) {
        events.length = 0;
        player.step(DT);
        if (events.some((e) => e.type === 'swingSweet')) lit = t;
        if (Number.isNaN(lit)) continue;
        if (!Number.isNaN(free) && events.some((e) => e.type === 'lineFired')) next = t;
        if (!Number.isNaN(free) || player.left.active || player.right.active) continue;
        // The arm has let go by itself; from now on there is always something to hold on to.
        free = t;
        expect(heightOf(player.p)).toBeLessThan(8);
        for (const hand of ['left', 'right'] as const) targets.set(hand, at(120, 60, 0));
      }
      expect(free - lit, `${speed} m/s, ${h} m up: the light`).toBeGreaterThan(0.27);
      expect(next - free, `${speed} m/s, ${h} m up: the flight`).toBeGreaterThan(0.6);
    }
  });

  it('so whoever answers the light is in time, quick or slow', () => {
    for (const late of [0.05, 0.2, 0.33]) {
      const releases = downTheAvenue(late, 26).filter((e) => e.type === 'lineReleased');
      const perfect = releases.filter((e) => e.type === 'lineReleased' && e.perfect).length;
      expect(releases.length).toBeGreaterThan(6);
      expect(perfect / releases.length, `${late} s late`).toBeGreaterThan(0.6);
    }
  });

  it('says when a swing is about to go through its lowest point', () => {
    const sim = aSwing();
    press(sim);
    let lowest = Infinity;
    let at = 0;
    const told = run(sim, 4, [], (s, now) => {
      if (s.snapshot.altitude < lowest) {
        lowest = s.snapshot.altitude;
        at = s.time;
      }
      return now.some((e) => e.type === 'lineReleased');
    });
    const lows = told.filter((e) => e.type === 'swingLow');
    expect(lows.length).toBe(1);
    expect(Math.abs(at - lows[0].at)).toBeLessThan(0.4);
  });
});

describe('a tap is a pull (DESIGN §3.5)', () => {
  it('the way the stick points: faster, up out of a fall, and gone again', () => {
    const sim = inTheCity(-640, 30, 0, 0, 16);
    const up = new THREE.Vector3(sim.player.p.x, sim.player.p.y, sim.player.p.z).normalize();
    sim.player.v.x -= up.x * 9;
    sim.player.v.y -= up.y * 9;
    sim.player.v.z -= up.z * 9;
    const ahead = toward(-640, 0, 0);
    const along = () => sim.player.v.x * ahead.x + sim.player.v.y * ahead.y + sim.player.v.z * ahead.z;
    const climb = () => sim.player.v.x * up.x + sim.player.v.y * up.y + sim.player.v.z * up.z;
    const before = along();
    press(sim);
    const told = run(sim, 0.06);
    release(sim);
    run(sim, 0.5, told);
    expect(count(told, 'zip')).toBe(1);
    expect(along()).toBeGreaterThan(before + 2);
    expect(climb()).toBeGreaterThan(-6);
    expect(sim.player.left.active || sim.player.right.active).toBe(false);
  });

  it('tapped again and again it keeps a car up that would fall', () => {
    const stay = (taps: boolean): number => {
      const sim = inTheCity(-640, 26, 0, 0, 16);
      while (sim.time < 3.2) {
        if (taps) {
          press(sim);
          run(sim, 0.06);
          release(sim);
          run(sim, 0.74);
        } else run(sim, 0.8);
      }
      return sim.snapshot.altitude;
    };
    expect(stay(false)).toBeLessThan(2);
    expect(stay(true)).toBeGreaterThan(8);
  });

  it('tapped as fast as a thumb can it is no way to fly', () => {
    // Five taps a second for six seconds: slower and no higher than anyone who swings.
    const sim = inTheCity(-640, 26, 0, 0, 20);
    let highest = 0;
    let fastest = 0;
    for (let i = 0; i < 30; i++) {
      press(sim);
      run(sim, 0.06);
      release(sim);
      run(sim, 0.14, [], (s) => {
        highest = Math.max(highest, s.snapshot.altitude);
        fastest = Math.max(fastest, s.snapshot.speed);
        return false;
      });
    }
    expect(highest).toBeLessThan(40);
    expect(fastest).toBeLessThan(32);
  });
});

describe('round a corner (DESIGN §5.2)', () => {
  /** Down the avenue at z = 0 with HAND held, the thumb straight on until `before` m from the crossing at x = −50, then up the street to the north. */
  const turn = (from: number, speed: number, h: number, before: number): { sim: Simulation; told: Told[]; round: boolean } => {
    const sim = inTheCity(from, h, 0, 0, speed);
    press(sim);
    const told: Told[] = [];
    let round = false;
    run(sim, 9, told, (s) => {
      const { x, z } = localToChart(s.snapshot.position.x, s.snapshot.position.y, s.snapshot.position.z, new THREE.Vector3());
      if (x > -50 - before) s.setStick(toward(x, z, 90 * DEG), 1);
      round = z < -40 && Math.abs(x + 50) < 12;
      return round || x > 40;
    });
    return { sim, told, round };
  };

  it('a thumb pushed over a moment before it is enough, whatever the car was doing just then', () => {
    let taken = 0;
    let tried = 0;
    for (const speed of [20, 26, 31]) {
      for (let i = 0; i < 8; i++) {
        tried++;
        if (turn(-190 + 7 * i, speed, 10 + 2 * (i % 4), 22).round) taken++;
      }
    }
    expect(taken, `of ${tried}`).toBeGreaterThanOrEqual(0.85 * tried);
  });

  /** HAND held with one line to the side its hand is on; as soon as it has caught, there is something for the other hand too. How long it holds, and whether until the light. */
  const holds = ({ player, targets, events }: Rig, hand: Hand, mine: Vec3, other: Vec3): { seconds: number; lit: boolean } => {
    targets.set(hand === 'left' ? 'right' : 'left', null);
    targets.set(hand, mine);
    player.actionPress(0);
    let from = 0;
    for (let t = 0; t < 4; t += DT) {
      events.length = 0;
      player.step(DT);
      if (events.some((e) => e.type === 'swingSweet')) return { seconds: t - from, lit: true };
      if (events.some((e) => e.type === 'lineReleased')) return { seconds: t - from, lit: false };
      if (!events.some((e) => e.type === 'lineAttached')) continue;
      from = t;
      targets.set(hand === 'left' ? 'right' : 'left', other);
    }
    return { seconds: Infinity, lit: false };
  };

  it('a car that flies askew in its street wants back into the middle of it, and that is no turn; with the thumb over as well it is one', () => {
    for (const x of [-610, -370, 210]) {
      for (const askew of [30, 46, 52]) {
        // Across the avenue to the north, a line to the left; the thumb along the avenue, or a little to the right.
        const swing = (thumb: number) => {
          const rig = makePlayer(standIn().query);
          rig.player.spawn(at(x, 18, 10), toward(x, 10, 0));
          rig.player.setStickMode(true);
          rig.player.standing = false;
          setVelocity(rig.player, toward(x, 10, askew * DEG).multiplyScalar(26));
          rig.player.setStick(toward(x, 10, thumb), 1);
          return holds(rig, 'left', at(x + 20, 44, -6), at(x + 34, 40, 12));
        };
        const along = swing(0);
        expect(along.lit, `${askew}° at ${x}: let go after ${along.seconds.toFixed(2)} s`).toBe(true);
        const over = swing(-24 * DEG);
        expect(over.lit, `${askew}° at ${x}, the thumb over`).toBe(false);
        expect(over.seconds).toBeLessThan(0.5);
      }
    }
  });

  it('nor is it one when a line swings a car about that has only just left the road', () => {
    for (const [along, climb, ahead, side, high] of [[1.7, 7.7, 6.6, 14, 19.6], [1, 8, 5, 12, 16], [2, 7, 6, 18, 18], [2, 7, 12, 20, 18]] as const) {
      const rig = inTheOpen(3, along, climb, [ahead, 3 + high, side]);
      const first = holds(rig, 'right', at(ahead, 3 + high, side), at(ahead + 10, 3 + high, -side));
      expect(first.lit, `a line ${ahead} m ahead and ${side} m to the side: let go after ${first.seconds.toFixed(2)} s`).toBe(true);
      expect(first.seconds).toBeGreaterThan(1);
    }
  });

  it('in mid-flight as well: with the thumb over, the next arm reaches out at once and does not wait for the fall', () => {
    /** From the arm letting go by itself, the car going up, to the next line: the thumb straight on, or over to the side then. */
    const wait = (over: boolean): number[] => {
      const out: number[] = [];
      for (let i = 0; i < 6; i++) {
        const sim = inTheCity(-600 + 40 * i, 16, 0, 0, 25);
        press(sim);
        let free = -1;
        run(sim, 8, [], (s, now) => {
          if (free < 0 && now.some((e) => e.type === 'lineReleased') && climbOf(s) > 5) {
            free = s.time;
            if (over) {
              const { x, z } = localToChart(s.snapshot.position.x, s.snapshot.position.y, s.snapshot.position.z, new THREE.Vector3());
              s.setStick(toward(x, z, 60 * DEG), 1);
            }
          }
          if (free >= 0 && now.some((e) => e.type === 'lineFired')) {
            out.push(s.time - free);
            return true;
          }
          return free >= 0 && s.time - free > 3;
        });
      }
      return out.sort((a, b) => a - b);
    };
    const straight = wait(false);
    const over = wait(true);
    expect(straight.length).toBeGreaterThan(3);
    expect(over.length).toBeGreaterThan(3);
    expect(over[over.length >> 1]).toBeLessThan(0.15);
    expect(straight[straight.length >> 1]).toBeGreaterThan(0.35);
  });
});

describe('through the next ring of a course (DESIGN §5.2)', () => {
  it('the thumb about at it, the arm picks the lines that go there', () => {
    /** Of rings hung down the avenue, now to this side and now to that, how many the car goes through. */
    const through = (told: boolean): number => {
      let hit = 0;
      for (let i = 0; i < 10; i++) {
        const sim = inTheCity(-600 + 11 * i, 14, 0, 0, 24);
        press(sim);
        for (let k = 0; k < 4; k++) {
          const ring = { center: at(-480 + 60 * k, [10, 17, 12, 19][k], k % 2 ? 6 : -6), normal: toward(-480 + 60 * k, 0, 0), radius: 5 };
          sim.setThrough(told ? ring : null);
          const p0 = { ...sim.snapshot.position };
          run(sim, 8, [], (s) => {
            const p = s.snapshot.position;
            const { x, z } = localToChart(p.x, p.y, p.z, new THREE.Vector3());
            // A person looks at the ring, not at the end of the street.
            const c = localToChart(ring.center.x, ring.center.y, ring.center.z, new THREE.Vector3());
            s.setStick(toward(x, z, Math.atan2(z - c.z, Math.max(20, c.x - x))), 1);
            const r = crossRing(ring, p0, p);
            if (r === 'pass') hit++;
            Object.assign(p0, p);
            return r !== 'none';
          });
        }
      }
      return hit;
    };
    const blind = through(false);
    const seeing = through(true);
    expect(seeing, `without: ${blind}`).toBeGreaterThan(blind + 3);
    expect(seeing).toBeGreaterThanOrEqual(28);
  });
});

describe('a wall is a road (DESIGN §3.7)', () => {
  it('flown into with the stick held at it, the car goes up it; along it, it drives along', () => {
    // From the avenue at z = 0 north into the front at z = −14.
    const upIt = inTheCity(-600, 20, 0, 70 * DEG, 20, 90 * DEG);
    const told = run(upIt, 1.6);
    expect(count(told, 'wallrunStart')).toBeGreaterThan(0);
    expect(count(told, 'stumble')).toBe(0);
    expect(upIt.snapshot.altitude).toBeGreaterThan(20);

    const along = inTheCity(-640, 34, -8, 22 * DEG, 22, 10 * DEG);
    const told2 = run(along, 1.6);
    expect(count(told2, 'wallrunStart')).toBeGreaterThan(0);
    expect(along.snapshot.speed).toBeGreaterThan(14);
    expect(count(told2, 'stumble')).toBe(0);
  });

  it('is a banked curve: thrown at it with the thumb along it, the car comes round and goes that way', () => {
    // Out of a corner taken too fast, say: nearly square into the front, the thumb down the street.
    for (const [heading, stick] of [[70, 0], [60, 10], [110, 0]] as const) {
      const sim = inTheCity(-600, 14, 0, heading * DEG, 28, stick * DEG);
      let from = -1;
      let h = 0;
      run(sim, 4, [], (s, now) => {
        if (now.some((e) => e.type === 'wallrunStart')) {
          from = s.time;
          h = s.snapshot.altitude;
        }
        return from >= 0 && s.time - from > 0.6;
      });
      const { x, y, z } = sim.snapshot.velocity;
      const p = localToChart(sim.snapshot.position.x, sim.snapshot.position.y, sim.snapshot.position.z, new THREE.Vector3());
      const d = toward(p.x, p.z, 0);
      const what = `${heading}°, the thumb at ${stick}°`;
      expect(from, what).toBeGreaterThan(0);
      expect(x * d.x + y * d.y + z * d.z, what).toBeGreaterThan(14);
      expect(sim.snapshot.altitude - h, what).toBeLessThan(9);
    }
  });

  it('turns the car up as a ramp does and gives it nothing: whatever it had before, it has no more after', () => {
    let met = 0;
    for (const heading of [25, 45, 65, 90]) {
      for (const climb of [-18, -6, 0, 8, 20]) {
        for (const speed of [14, 24, 34]) {
          const sim = inTheCity(-600, 34, 0, heading * DEG, speed, 90 * DEG, climb);
          const { gravity } = sim.tuning;
          const has = () => energy(sim.player.p, sim.player.v, gravity);
          let before = has();
          run(sim, 2.5, [], (s, now) => {
            if (now.some((e) => e.type === 'wallrunStart')) {
              met++;
              // (The step it takes to say so may already have driven it on a little.)
              expect(has(), `${heading}°, ${speed} m/s, climbing at ${climb}`).toBeLessThan(before + 4);
              return true;
            }
            before = has();
            return s.player.supported;
          });
        }
      }
    }
    expect(met).toBeGreaterThan(40);
  });

  it('is no lift: up a tower on its wheels alone, the car climbs at a wall’s pace, and not for long', () => {
    // Downtown, in the avenue at z = 0, the towers' fronts at z = −16.
    const sim = inTheCity(-100, 20, 0, 90 * DEG, 24, 90 * DEG);
    let from = 0;
    let to = 0;
    let last = Infinity;
    run(sim, 6, [], (s, now) => {
      if (now.some((e) => e.type === 'wallrunStart')) from = s.time;
      // (Its first moments are the speed it came with.)
      if (s.player.mode === 'wallrun') last = s.snapshot.speed;
      if (now.some((e) => e.type === 'wallrunEnd')) to = s.time;
      return to > 0;
    });
    expect(from).toBeGreaterThan(0);
    expect(last).toBeLessThan(sim.tuning.wallSpeed + 3);
    expect(to - from).toBeLessThan(sim.tuning.wallRunTime + 0.5);
  });
});

describe('wheels follow a wall wherever it goes (DESIGN §3.7)', () => {
  /** A box in the chart: from (x0, z0) to (x1, z1), h0 to h1 metres up. */
  const box = (x0: number, x1: number, h0: number, h1: number, z0: number, z1: number): THREE.BufferGeometry => {
    const g = new THREE.BoxGeometry(1, 1, 1);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const c = at(p.getX(i) > 0 ? x1 : x0, p.getY(i) > 0 ? h1 : h0, p.getZ(i) > 0 ? z1 : z0);
      p.setXYZ(i, c.x, c.y, c.z);
    }
    // (Flat faces again, now that the corners have moved.)
    const out = g.toNonIndexed();
    out.computeVertexNormals();
    return out;
  };
  /** On the wheels on a wall that faces south at z = 0, going `along` (east) and `climb` (up), the stick held `stick` (rad from east). */
  const onTheWall = (colliders: THREE.BufferGeometry[], x: number, h: number, along: number, climb: number, stick: number) => {
    const { east, south, up } = axes(x, 0);
    const sim = new Simulation(openWorld(colliders), { spawn: { position: at(x, h, 0.46), heading: east } });
    sim.setControls('stick');
    sim.player.standing = false;
    setVelocity(sim.player, east.clone().multiplyScalar(along).addScaledVector(up, climb).addScaledVector(south, -3));
    sim.setStick(toward(x, 0, stick), 1);
    run(sim, 0.03);
    expect(sim.player.mode).toBe('wallrun');
    return sim;
  };
  /** The slowest it went, the furthest it moved in one step, and how far off the wall it got. */
  const ride = (sim: Simulation, seconds: number, done: () => boolean) => {
    const seen = { slowest: Infinity, jump: 0, off: 0, walls: true };
    let was = { ...sim.player.p };
    run(sim, seconds, [], (s) => {
      const { p } = s.player;
      seen.jump = Math.max(seen.jump, Math.hypot(p.x - was.x, p.y - was.y, p.z - was.z));
      seen.slowest = Math.min(seen.slowest, s.snapshot.speed);
      seen.walls &&= s.player.mode === 'wallrun';
      const c = localToChart(p.x, p.y, p.z, { x: 0, y: 0, z: 0 });
      seen.off = Math.max(seen.off, c.z);
      was = { ...p };
      return done();
    });
    return seen;
  };
  const wall = box(-60, 60, 0, 60, -20, 0);

  it('up it and over a ledge: out in time, round it, and back on the wall, without losing its climb', () => {
    for (const depth of [0.2, 0.6, 1.2, 1.9]) {
      const sim = onTheWall([wall, box(-60, 60, 18, 18.6, 0, depth)], 0, 8, 0, 16, 90 * DEG);
      const seen = ride(sim, 1.4, () => sim.snapshot.altitude > 24);
      expect(sim.snapshot.altitude, `${depth} m`).toBeGreaterThan(24);
      expect(seen.walls).toBe(true);
      expect(seen.slowest).toBeGreaterThan(11);
      expect(seen.off).toBeGreaterThan(depth + 0.3);
      // No jump: never more in a step than it goes at speed, and a bit for the way round.
      expect(seen.jump).toBeLessThan(0.25);
      const { p } = sim.player;
      run(sim, 0.15);
      expect(localToChart(p.x, p.y, p.z, { x: 0, y: 0, z: 0 }).z).toBeLessThan(depth + 0.6);
    }
  });

  it('along it and over what stands out of it, a pilaster or the house next door', () => {
    const pilaster = onTheWall([wall, box(10, 11, 0, 60, 0, 0.8)], 0, 12, 20, 6, 10 * DEG);
    const a = ride(pilaster, 1.2, () => false);
    expect(a.walls && a.slowest > 15).toBe(true);
    const next = onTheWall([box(-60, 10, 0, 60, -20, 0), box(10, 60, 0, 60, -20, 1.3)], 0, 12, 20, 6, 10 * DEG);
    const b = ride(next, 1.2, () => false);
    expect(b.walls && b.slowest > 15).toBe(true);
    // It drives on the other front now.
    expect(b.off).toBeGreaterThan(1.7);
    expect(Math.max(a.jump, b.jump)).toBeLessThan(0.3);
  });

  it('past where two fronts meet as if they were one', () => {
    for (let k = 0; k < 12; k++) {
      const seam = 8 + k * 0.013;
      const sim = onTheWall([box(-60, seam, 0, 60, -20, 0), box(seam, 60, 0, 60, -20, 0)], 0, 12, 20, 5, 0);
      const seen = ride(sim, 0.8, () => false);
      expect(seen.walls && seen.slowest > 18, `seam at ${seam}`).toBe(true);
      expect(seen.jump).toBeLessThan(0.2);
    }
  });

  it('down between two houses that lean apart it goes as far as there is room, and on along the crack', () => {
    // Narrower than the car at the street and wider than it thirty metres up: about ten metres up it fits.
    const leaning = (z0: number, z1: number, by: number): THREE.BufferGeometry => {
      const g = new THREE.BoxGeometry(1, 1, 1);
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const top = p.getY(i) > 0;
        const c = at(p.getX(i) > 0 ? 60 : -60, top ? 30 : 0, (p.getZ(i) > 0 ? z1 : z0) + (top ? by : 0));
        p.setXYZ(i, c.x, c.y, c.z);
      }
      const out = g.toNonIndexed();
      out.computeVertexNormals();
      return out;
    };
    const world = openWorld([leaning(-20, 0, -0.6), leaning(0.35, 20, 0.6)]);
    const contacts = [newSphereContact(), newSphereContact(), newSphereContact(), newSphereContact()];
    for (const fall of [4, 12, 20]) {
      const { east, up } = axes(0, 0);
      const sim = new Simulation(world, { spawn: { position: at(-20, 26, 0.17), heading: east } });
      sim.setControls('stick');
      sim.player.standing = false;
      setVelocity(sim.player, east.clone().multiplyScalar(9).addScaledVector(up, -fall));
      sim.setStick(toward(0, 0, 0), 1);
      let deepest = 0;
      let lowest = Infinity;
      run(sim, 2.5, [], (s) => {
        const n = world.collideSphere(s.player.p, s.tuning.bodyRadius, contacts);
        for (let i = 0; i < n; i++) deepest = Math.max(deepest, contacts[i].depth);
        lowest = Math.min(lowest, s.snapshot.altitude);
        return false;
      });
      const { x } = localToChart(sim.player.p.x, sim.player.p.y, sim.player.p.z, { x: 0, y: 0, z: 0 });
      expect(deepest, `falling at ${fall}`).toBeLessThan(0.05);
      expect(lowest, `falling at ${fall}`).toBeGreaterThan(8.5);
      expect(lowest, `falling at ${fall}`).toBeLessThan(11);
      expect(x, `falling at ${fall}`).toBeGreaterThan(-8);
    }
  });

  it('into a square corner: up the next wall it goes, with most of what it had', () => {
    const sim = onTheWall([wall, box(12, 40, 0, 60, 0, 30)], 0, 10, 20, 4, 5 * DEG);
    let highest = 0;
    const seen = ride(sim, 1.3, () => ((highest = Math.max(highest, sim.snapshot.altitude)), false));
    expect(seen.walls).toBe(true);
    expect(seen.slowest).toBeGreaterThan(12);
    expect(highest).toBeGreaterThan(20);
  });

  it('what stands out too far is no ledge: under a balcony of three metres the climb ends', () => {
    const sim = onTheWall([wall, box(-60, 60, 18, 18.6, 0, 3)], 0, 8, 0, 16, 90 * DEG);
    ride(sim, 1.2, () => false);
    expect(sim.snapshot.altitude).toBeLessThan(18.1);
  });

  // (What is no house has no roof to be hauled on to, haul.test.ts: there the arms help the wheels, as here.)
  it('with HAND held it goes hand over hand, all the way up and over the edge; the wheels alone soon let go', () => {
    const climber = onTheWall([wall], 0, 8, 0, 12, 90 * DEG);
    press(climber);
    const speeds: number[] = [];
    const told = run(climber, 9, [], (s) => {
      if (s.player.mode === 'wallrun') speeds.push(s.snapshot.speed);
      return s.snapshot.supported;
    });
    // On the roof, and it never let go of the wall on the way.
    expect(climber.snapshot.supported).toBe(true);
    expect(climber.snapshot.altitude).toBeGreaterThan(55);
    expect(count(told, 'wallrunEnd')).toBe(1);
    expect(count(told, 'wallJump')).toBe(0);
    // Every step of it is a hand's, left and right in turn.
    const hands = told.filter((e) => e.type === 'footstep' && e.climb).map((e) => (e as { foot: Hand }).foot);
    expect(hands.length).toBeGreaterThan(15);
    expect(hands.every((h, i) => i === 0 || h !== hands[i - 1])).toBe(true);
    // At a wall's pace, from the first storey to the last: arms do not get tired.
    const steady = speeds.slice(100);
    expect(Math.min(...steady)).toBeGreaterThan(climber.tuning.wallSpeed - 1.5);
    expect(Math.max(...steady)).toBeLessThan(climber.tuning.wallSpeed + 1.5);

    const driver = onTheWall([wall], 0, 8, 0, 12, 90 * DEG);
    const alone = run(driver, 9, [], (_, now) => now.some((e) => e.type === 'wallrunEnd'));
    expect(alone.at(-1)!.at).toBeLessThan(1.6);
    expect(driver.snapshot.altitude).toBeLessThan(35);
  });

  it('a press with the thumb at the wall takes hold of it, and a tap is one pull up; with the thumb elsewhere it jumps off', () => {
    const { up } = axes(0, 0);
    const climb = (s: Simulation) => s.player.v.x * up.x + s.player.v.y * up.y + s.player.v.z * up.z;
    const sim = onTheWall([wall], 0, 8, 0, 12, 90 * DEG);
    run(sim, 0.5);
    const before = climb(sim);
    press(sim);
    const told = run(sim, 0.06);
    release(sim);
    run(sim, 0.02, told);
    expect(count(told, 'zip')).toBe(1);
    expect(count(told, 'wallJump') + count(told, 'lineFired') + count(told, 'lineFizzled')).toBe(0);
    expect(climb(sim)).toBeGreaterThan(before + 3);
    expect(sim.player.mode).toBe('wallrun');
    // Tapping on gets it up as well, and no faster for ever.
    for (let i = 0; i < 6; i++) {
      press(sim);
      run(sim, 0.06);
      release(sim);
      run(sim, 0.34);
      expect(sim.player.mode).toBe('wallrun');
    }
    expect(climb(sim)).toBeLessThan(sim.tuning.wallSpeed + sim.tuning.wallHeave);

    for (const thumb of [0, null]) {
      const off = onTheWall([wall], 0, 8, 8, 8, 0);
      if (thumb === null) off.setStick(null, 0);
      press(off);
      expect(count(run(off, 0.05), 'wallJump')).toBe(1);
      expect(off.player.mode).not.toBe('wallrun');
    }
  });

  it('drives where the thumb points: what came along the wall goes up it, and hardly any of it is lost', () => {
    const sim = onTheWall([wall], -20, 10, 18, 2, 90 * DEG);
    const { east, up } = axes(0, 0);
    const before = energy(sim.player.p, sim.player.v, 0.5 * sim.tuning.gravity);
    run(sim, 0.75);
    expect(sim.player.mode).toBe('wallrun');
    const v = sim.player.v;
    const climb = v.x * up.x + v.y * up.y + v.z * up.z;
    expect(climb).toBeGreaterThan(11);
    expect(Math.abs(v.x * east.x + v.y * east.y + v.z * east.z)).toBeLessThan(3);
    // (Its own weight on a wall is half; the engine may have helped, a carve gives nothing.)
    expect(energy(sim.player.p, sim.player.v, 0.5 * sim.tuning.gravity)).toBeLessThan(before + 20 * 0.75 * 13);
  });

  it('holds on to a mast no thicker than itself, right to its tip', () => {
    const mast = box(-0.5, 0.5, 0, 45, -1, 0);
    const { east, south, up } = axes(0, 0);
    const sim = new Simulation(openWorld([mast]), { spawn: { position: at(0.2, 12, 1.2), heading: axes(0, 0).east } });
    sim.setControls('stick');
    sim.player.standing = false;
    setVelocity(sim.player, east.clone().multiplyScalar(4).addScaledVector(up, 6).addScaledVector(south, -8));
    press(sim);
    let highest = 0;
    run(sim, 7, [], (s) => {
      // The thumb at the mast, wherever the car has got to.
      const c = localToChart(s.player.p.x, s.player.p.y, s.player.p.z, { x: 0, y: 0, z: 0 });
      s.setStick(toward(c.x, c.z, Math.atan2(c.z + 0.5, -c.x)), 1);
      highest = Math.max(highest, s.snapshot.altitude, c.y);
      return highest > 45;
    });
    expect(highest).toBeGreaterThan(45);
  });
});

describe('back the way it came (DESIGN §5.2)', () => {
  /** Down the avenue in full swing for `seconds`, HAND held; then the thumb right back, HAND held or tapped: how soon the car is on its way back (s), and how much further it got until then (m). */
  const about = (from: number, speed: number, h: number, seconds: number, taps: boolean): { after: number; further: number } => {
    const sim = inTheCity(from, h, 0, 0, speed);
    press(sim);
    run(sim, seconds);
    const where = (s: Simulation) => localToChart(s.snapshot.position.x, s.snapshot.position.y, s.snapshot.position.z, new THREE.Vector3());
    const start = where(sim).x;
    const begun = sim.time;
    let further = 0;
    let after = Infinity;
    let down = true;
    let since = sim.time;
    run(sim, 6, [], (s) => {
      const { x, z } = where(s);
      s.setStick(toward(x, z, Math.PI), 1);
      if (taps && s.time - since > (down ? 0.4 : 0.25)) {
        if (down) release(s);
        else press(s);
        down = !down;
        since = s.time;
      }
      further = Math.max(further, x - start);
      const v = s.snapshot.velocity;
      const back = toward(x, z, Math.PI);
      if (v.x * back.x + v.y * back.y + v.z * back.z > 8) after = s.time - begun;
      return after < Infinity;
    });
    return { after, further };
  };

  it('pulled right back, the arm takes hold of something behind the car, and it is soon on its way there', () => {
    for (const taps of [false, true]) {
      const all = [];
      for (const speed of [18, 25, 31]) for (let i = 0; i < 6; i++) all.push(about(-560 + 47 * i, speed, 10 + 4 * (i % 4), 0.8 + 0.3 * i, taps));
      const after = all.map((a) => a.after).sort((a, b) => a - b);
      const further = all.map((a) => a.further).sort((a, b) => a - b);
      const name = taps ? 'tapped' : 'held';
      expect(after[after.length >> 1], name).toBeLessThan(1.7);
      expect(after[after.length - 2], name).toBeLessThan(3);
      expect(further[further.length >> 1], name).toBeLessThan(22);
    }
  });

  it('a car that is slow by then does not reach ahead for it, to be drawn on the wrong way', () => {
    for (const speed of [4, 5, 7, 9]) {
      // (Between two crossings: there are houses behind it.)
      for (const from of [-420, -389, -358, -215]) {
        const sim = inTheCity(from, 24, 0, 0, speed, Math.PI, -4);
        run(sim, 0.05);
        press(sim);
        let to: THREE.Vector3 | null = null;
        run(sim, 2, [], (s, now) => {
          const hand = now.flatMap((e): Hand[] => (e.type === 'lineFired' ? [e.hand] : []))[0];
          if (hand) to = new THREE.Vector3().copy(s.snapshot[hand].anchor).sub(s.player.p);
          return to !== null;
        });
        expect(to, `at ${from}, ${speed} m/s`).not.toBeNull();
        expect(to!.dot(toward(from, 0, Math.PI)), `at ${from}, ${speed} m/s`).toBeGreaterThan(8);
      }
    }
  });
});

describe('what the hand reaches for (DESIGN §5.2)', () => {
  it('has nothing to reach for in the open', () => {
    const sim = new Simulation(openWorld(), { spawn: { position: at(0, 30, 0), heading: axes(0, 0).east } });
    sim.setControls('stick');
    sim.setStick(axes(0, 0).east, 1);
    run(sim, 0.5);
    expect(sim.snapshot.targetLeft.valid || sim.snapshot.targetRight.valid).toBe(false);
    press(sim);
    expect(count(run(sim, 0.3), 'lineFired')).toBe(0);
  });

  it('is choosy until the thumb comes down, and then takes what there is', () => {
    let empty = 0;
    let poor = 0;
    for (let i = 0; i < 60; i++) {
      // All over the middle of town, in odd places, going odd ways.
      const angle = i * 2.4;
      const sim = inTheCity(-180 + 6 * i, 6 + (i % 7) * 4, (i % 3) * 5 - 5, angle, 12 + (i % 5) * 4, angle + ((i % 4) - 1.5) * 0.6, (i % 6) * 5 - 12);
      // (Long enough for both arms to have looked.)
      run(sim, 0.05);
      const { targetLeft, targetRight } = sim.snapshot;
      const marked = targetLeft.valid || targetRight.valid;
      press(sim);
      const told = run(sim, 0.1);
      const answered = count(told, 'lineFired') + count(told, 'leap') + count(told, 'wallJump') > 0;
      if (!answered) empty++;
      else if (!marked) poor++;
    }
    expect(poor).toBeGreaterThan(0);
    expect(empty).toBeLessThan(6);
  });

  it('shows the hand that is next, and that is the hand that goes', () => {
    let seen = 0;
    for (let k = 0; k < 12; k++) {
      const sim = inTheCity(-700 + 37 * k, 24 + (k % 3) * 6, 0, 0, 20, ((k % 5) - 2) * 25 * DEG);
      run(sim, 0.25);
      const next = sim.snapshot.nextHand;
      expect(next).not.toBeNull();
      const target = next === 'left' ? sim.snapshot.targetLeft : sim.snapshot.targetRight;
      if (!target.valid) continue;
      // Above the car, and in reach.
      const up = Math.hypot(target.point.x, target.point.y, target.point.z) - Math.hypot(sim.player.p.x, sim.player.p.y, sim.player.p.z);
      expect(up).toBeGreaterThan(2);
      expect(Math.hypot(target.point.x - sim.player.p.x, target.point.y - sim.player.p.y, target.point.z - sim.player.p.z)).toBeLessThan(sim.tuning.aimRange + 1);
      press(sim);
      const fired = run(sim, 0.2).flatMap((e): Hand[] => (e.type === 'lineFired' ? [e.hand] : []));
      expect(fired).toEqual([next]);
      seen++;
    }
    expect(seen).toBeGreaterThan(8);
  });

  it('whatever it picks can be swung on: a hundred first swings all over the city end neither in the road nor in a wall', () => {
    let swings = 0;
    const bad: string[] = [];
    for (let k = 0; k < 100; k++) {
      const avenue = (k % 5) * 150 - 300;
      const x = -560 + ((k * 137) % 1120);
      const east = k % 2 === 0;
      const h = 14 + ((k * 7) % 30);
      const speed = 12 + ((k * 5) % 16);
      const stick = (east ? 0 : Math.PI) + (((k * 11) % 5) - 2) * 9 * DEG;
      const sim = inTheCity(x, h, avenue, east ? 0 : Math.PI, speed, stick);
      run(sim, 0.1);
      if (sim.player.supported) continue;
      press(sim);
      const told = run(sim, 3, [], (_, now) => now.some((e) => e.type === 'lineReleased'));
      if (!count(told, 'lineAttached')) continue;
      swings++;
      if (count(told, 'stumble') || count(told, 'landed')) bad.push(`${k}: ${told.map((e) => e.type).join(' ')}`);
    }
    expect(swings).toBeGreaterThan(80);
    expect(bad.length, bad.join('\n')).toBeLessThan(3);
  }, 30_000);
});
