/**
 * What the thumb means on the road (src/sim/road.ts, DESIGN §3.10): the middle is straight on wherever the
 * camera looks, to the side is a turn to that side and into the street that is there, back is about turn, once.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { newPlayerSnapshot } from '../../src/contracts/game';
import type { Point2, StreetLine } from '../../src/contracts/city';
import type { WorldQuery } from '../../src/contracts/world';
import { ROAD, RoadSteer } from '../../src/sim/road';
import { buildStandInLayout } from '../../src/world/placeholder';
import { StaticWorldQuery, sphereGround } from '../../src/world/physics/staticWorld';
import { GROUND_RADIUS } from '../../src/world/chart';
import { StreetIndex } from '../../src/world/streets';
import { at, axes, openWorld } from './helpers';

const DEG = Math.PI / 180;
const FRAME = 1 / 60;

/** The stand-in city's streets and no houses: an avenue 22 m wide along x at z = 0, streets 14 m wide along z at x = ±50. */
const lines = buildStandInLayout(1).streets;
const streets = city(lines);

function city(lines: readonly StreetLine[]): WorldQuery {
  return new StaticWorldQuery({
    colliders: [],
    anchors: [],
    ground: sphereGround(GROUND_RADIUS),
    groundSphereRadius: GROUND_RADIUS,
    streets: new StreetIndex(lines),
  });
}

/** A car standing at chart (x, z) with its nose `nose`, seen by a camera that looks `view` (deg from east, + toward north). */
function wheel(world: WorldQuery = openWorld(), x = 0, z = 0) {
  const { east, south, up } = axes(x, z);
  const way = (angle: number) => east.clone().multiplyScalar(Math.cos(angle * DEG)).addScaledVector(south, -Math.sin(angle * DEG));
  const s = newPlayerSnapshot();
  Object.assign(s.position, { ...at(x, 0.45, z) });
  Object.assign(s.up, { x: up.x, y: up.y, z: up.z });
  s.supported = true;
  s.mode = 'running';
  const road = new RoadSteer(world);
  const out = new THREE.Vector3();
  return {
    s,
    road,
    /** The thumb this far to the left of straight up (deg), for `seconds`. Returns where the car is told to go, or null: not its business. */
    thumb(left: number, nose: number, view: number, seconds = FRAME, keys = false): number | null {
      Object.assign(s.heading, { ...way(nose) });
      const f = way(view);
      let on = false;
      for (let t = 0; t < seconds - 1e-9; t += FRAME) on = road.steer({ x: -Math.sin(left * DEG), y: Math.cos(left * DEG), keys }, f, s, FRAME, out);
      return on ? Math.atan2(-out.dot(south), out.dot(east)) / DEG : null;
    },
  };
}

const apart = (a: number, b: number) => Math.abs(((((a - b) % 360) + 540) % 360) - 180);

describe('the thumb on the road', () => {
  it('straight up is straight on, wherever the camera looks just then', () => {
    for (const view of [-60, -20, 0, 35, 90]) {
      const w = wheel();
      expect(w.thumb(0, 10, view)).toBeCloseTo(10, 6);
      expect(w.road.pace).toBe(1);
    }
  });

  it('a little askew is hardly a turn, and further over is a turn to where it points', () => {
    const w = wheel();
    expect(w.thumb(4, 0, 0, 1)!).toBeLessThan(1.2);
    expect(w.thumb(8, 0, 0, 1)!).toBeLessThan(5.5);
    expect(w.thumb(30, 0, 0, 1)!).toBeCloseTo(30, 4);
    expect(w.thumb(-90, 0, 0, 1)!).toBeCloseTo(-90, 4);
  });

  it('to the left is never to the right because the camera is not there yet', () => {
    // The nose has come round 80° to the left, the camera still looks 50° behind it: the thumb, 20° over, points back.
    const w = wheel();
    const to = w.thumb(20, 80, 30, 1)!;
    expect(to).toBeGreaterThanOrEqual(80 - 1e-6);
    expect(w.thumb(-20, -80, -30, 1)!).toBeLessThanOrEqual(-80 + 1e-6);
  });

  it('goes by the view of a moment ago, for eyes and thumbs take that long', () => {
    const w = wheel();
    w.thumb(60, 0, 0, 1);
    // The camera has turned 40° at one go: the way changes with the seconds, not at once.
    expect(w.thumb(60, 0, 40)!).toBeLessThan(65);
    expect(w.thumb(60, 0, 40, 3)!).toBeCloseTo(100, 0);
  });

  it('further over drives slower', () => {
    const w = wheel();
    const pace = [0, 30, 60, 90].map((left) => (w.thumb(left, 0, 0), w.road.pace));
    expect(pace[0]).toBe(1);
    expect(pace[1]).toBe(1);
    expect(pace[2]).toBeLessThan(1);
    expect(pace[3]).toBeCloseTo(ROAD.ease, 6);
  });

  it('pulled back is one about turn, and not another when the camera has come round', () => {
    const w = wheel();
    expect(apart(w.thumb(180, 0, 0)!, 180)).toBeLessThan(1e-3);
    // Half round, and round, the camera after it: still the way it came from.
    expect(apart(w.thumb(175, 90, 40, 0.3)!, 180)).toBeLessThan(1e-3);
    expect(apart(w.thumb(-170, 180, 180, 2)!, 180)).toBeLessThan(1e-3);
    // Up again is straight on from there; and back once more is once more about.
    expect(apart(w.thumb(0, 180, 180)!, 180)).toBeLessThan(1e-3);
    expect(apart(w.thumb(180, 180, 180)!, 0)).toBeLessThan(1e-3);
    // So it is for a thumb that was only lifted in between, without ever having been up.
    expect(apart(w.thumb(178, 0, 0, 1)!, 0)).toBeLessThan(1e-3);
    w.road.rest();
    expect(apart(w.thumb(178, 0, 0)!, 180)).toBeLessThan(1e-3);
  });

  it('pulled back in the air it is one about turn as well, and the same one from the road into the air and down again', () => {
    const w = wheel();
    const meant = (left: number, view: number, seconds = FRAME) => {
      w.thumb(left, w.s.supported ? 0 : 90, view, seconds);
      const { east, south } = axes(0, 0);
      const m = new THREE.Vector3().copy(w.road.meant);
      return Math.atan2(-m.dot(south), m.dot(east)) / DEG;
    };
    w.s.supported = false;
    meant(0, 0, 0.5);
    // While the thumb is on its way there it is where it points; from then on that, wherever the camera has got to.
    expect(apart(meant(140, 0, 0.05), 140)).toBeLessThan(1e-3);
    expect(apart(meant(165, 0, 0.2), 165)).toBeLessThan(1e-3);
    expect(apart(meant(170, 60, 0.4), 165)).toBeLessThan(1e-3);
    // (No thumb lies still: it may wander.)
    expect(apart(meant(178, 120, 1), 165)).toBeLessThan(1e-3);
    expect(apart(meant(-172, 165, 2), 165)).toBeLessThan(1e-3);
    // It comes down on the road like that: there too.
    w.s.supported = true;
    expect(apart(w.thumb(180, 165, 165)!, 165)).toBeLessThan(1e-3);
    // To a side it is where it points again, by the picture as it is now; and back once more is once more about.
    w.s.supported = false;
    w.thumb(0, 165, 165, 0.5);
    expect(apart(meant(90, 165), 255)).toBeLessThan(1e-3);
    expect(apart(meant(180, 165), 345)).toBeLessThan(1e-3);
    // Askew in the street, and off again once the car is round: along the street, as it went.
    const s = wheel(streets, 0, 0);
    s.thumb(170, 5, 5, 0.3);
    expect(apart(s.thumb(170, 180, 100, 0.3)!, 180)).toBeLessThan(0.5);
    s.s.supported = false;
    s.thumb(170, 180, 180, 1);
    const { east } = axes(0, 0);
    expect(new THREE.Vector3().copy(s.road.meant).dot(east)).toBeLessThan(-0.9999);
  });

  it('pulled back in the air at something that moves on, or that is marked, it means that and not what it did at first', () => {
    const w = wheel();
    const { east, south } = axes(0, 0);
    const meant = (left: number, view: number, seconds = FRAME) => {
      w.thumb(left, view, view, seconds);
      const m = new THREE.Vector3().copy(w.road.meant);
      return Math.atan2(-m.dot(south), m.dot(east)) / DEG;
    };
    w.s.supported = false;
    meant(0, 0, 0.5);
    // Whatever it was after is on the other side of the car now, and the thumb has gone along.
    expect(apart(meant(170, 0, 1), 170)).toBeLessThan(1e-3);
    expect(apart(meant(-150, 90), 300)).toBeLessThan(1e-3);
    // Back at a place 40 m to the west. The car comes round, and by it, and the camera with it: the thumb has not moved.
    w.thumb(0, 0, 0, 0.5);
    const there = { ...at(-40, 0, 0) };
    w.road.setMarks([there], 1, false);
    expect(apart(meant(180, 0, 0.5), 180)).toBeLessThan(1e-3);
    expect(apart(meant(180, 90, 0.5), 180)).toBeLessThan(1e-3);
    Object.assign(w.s.position, { ...at(-60, 0.45, 0) });
    expect(apart(meant(180, 180), 0)).toBeLessThan(1);
    // Only an offer, and far off, it is nothing to turn round for a second time.
    w.thumb(0, 180, 180, 0.5);
    w.road.setMarks([there], 1, true);
    Object.assign(w.s.position, { ...at(80, 0.45, 0) });
    expect(apart(meant(180, 180, 0.5), 0)).toBeLessThan(1);
    expect(apart(meant(180, 0, 0.5), 0)).toBeLessThan(1);
  });

  it('a thumb that comes down anew goes by the picture as it is then, and by no corner it was in before', () => {
    const w = wheel();
    w.thumb(0, 0, 0, 2);
    w.road.rest();
    // The camera has come round 90° to the left meanwhile, the car with it: to the left is to the left of that.
    expect(w.thumb(90, 90, 90)!).toBeCloseTo(180, 4);
  });

  it('is nobody’s business in the air, on a line or on a wall; a hop is still the road', () => {
    const w = wheel();
    expect(w.thumb(0, 0, 0)).not.toBeNull();
    w.s.supported = false;
    expect(w.thumb(0, 0, 0, ROAD.hop * 0.8)).not.toBeNull();
    expect(w.thumb(0, 0, 0, ROAD.hop)).toBeNull();
    w.s.supported = true;
    expect(w.thumb(0, 0, 0)).not.toBeNull();
    w.s.mode = 'wallrun';
    expect(w.thumb(0, 0, 0)).toBeNull();
    w.s.mode = 'running';
    w.s.left.active = true;
    expect(w.thumb(0, 0, 0)).toBeNull();
  });
});

describe('in a street', () => {
  it('straight on comes round to the street, gently, and off the footway', () => {
    // 12° askew in the middle of the avenue at z = 0.
    const mid = wheel(streets, 0, 0).thumb(0, 12, 12)!;
    expect(mid).toBeLessThan(12 - 2);
    expect(mid).toBeGreaterThan(0);
    // Along it, but on its northern footway, 3 m from the kerb: a little to the right, back to the road.
    const north = wheel(streets, 0, -14).thumb(0, 0, 0)!;
    expect(north).toBeLessThan(-0.5);
    expect(north).toBeGreaterThan(-ROAD.lean);
    expect(wheel(streets, 0, 14).thumb(0, 0, 0)!).toBeGreaterThan(0.5);
    // Across it somebody wants to go across.
    expect(wheel(streets, 0, 0).thumb(0, 70, 70)!).toBeCloseTo(70, 6);
  });

  it('a corner is taken into the street that is there, however askew the thumb is', () => {
    for (const left of [55, 75, 90, 110]) {
      // Coming along the avenue, 6 m before the street at x = 50 that leads north.
      const w = wheel(streets, 44, 0);
      expect(w.thumb(left, 0, 0)!, `${left}`).toBeCloseTo(90, 0);
      // The nose is round and the camera is not, and then the camera is and the thumb is late: it is still that street.
      expect(w.thumb(left, 90, 20, 0.2)!, `${left}`).toBeCloseTo(90, 0);
      expect(w.thumb(left, 90, 80, 0.3)!, `${left}`).toBeCloseTo(90, 0);
      // Who still holds it there after that wants to go further round: into the next one to the left, the avenue back west.
      expect(apart(w.thumb(left, 90, 90, 1.5)!, 180), `${left}`).toBeLessThan(1);
    }
  });

  it('a corner is off again when the thumb goes the other way, or back in the middle before it is taken', () => {
    const other = wheel(streets, 44, 0);
    expect(other.thumb(90, 0, 0)!).toBeCloseTo(90, 0);
    expect(other.thumb(-30, 5, 0)!).toBeLessThan(0);
    const early = wheel(streets, 44, 0);
    expect(early.thumb(90, 0, 0)!).toBeCloseTo(90, 0);
    expect(Math.abs(early.thumb(0, 5, 0)!)).toBeLessThan(6);
  });

  it('keys, that are only half over, take it as well', () => {
    // W and A point as far to the street as along the avenue.
    expect(wheel(streets, 44, 0).thumb(45, 0, 0, FRAME, true)!).toBeCloseTo(90, 0);
    expect(wheel(streets, 44, 0).thumb(-45, 0, 0, FRAME, true)!).toBeCloseTo(-90, 0);
    // A thumb there can be any way over it likes, and half over is where it points.
    expect(wheel(streets, 44, 0).thumb(45, 0, 0)!).toBeCloseTo(45, 0);
  });

  it('a street that only comes from the other side is none', () => {
    // A T: the avenue, and one street from it to the south.
    const avenue = lines.find((l) => l.points.every(([, z]) => z === 0))!;
    const south = { ...lines.find((l) => l.points.every(([x]) => x === 50))!, points: [[50, 0], [50, 90]] as Point2[] };
    const t = city([avenue, south]);
    expect(wheel(t, 44, 0).thumb(-60, 0, 0)!).toBeCloseTo(-90, 0);
    expect(wheel(t, 44, 0).thumb(60, 0, 0)!).toBeCloseTo(60, 0);
  });

  it('up on a roof, and out on the water by the quay, the street beside it is no business of its', () => {
    // On the edge of a house by the avenue: along it is not down to it.
    const edge = wheel(streets, 0, -14);
    edge.s.altitude = 20;
    expect(edge.thumb(0, 0, 0)!).toBeCloseTo(0, 6);
    expect(edge.thumb(0, 12, 12)!).toBeCloseTo(12, 6);
    // Over the junction, where down on the road it would be the side street.
    const over = wheel(streets, 44, 0);
    over.s.altitude = 20;
    expect(over.thumb(60, 0, 0)!).toBeCloseTo(60, 4);
    const afloat = wheel(streets, 0, -14);
    afloat.s.over = 'water';
    expect(afloat.thumb(0, 0, 0)!).toBeCloseTo(0, 6);
  });

  it('where there is no street a turn goes to where the thumb points, over the square or into the field', () => {
    // Midway between two side streets: a car's length past the kerb there is only the block.
    expect(wheel(streets, 0, 0).thumb(75, 0, 0, 1)!).toBeCloseTo(75, 0);
    expect(wheel().thumb(75, 0, 0, 1)!).toBeCloseTo(75, 3);
  });
});
