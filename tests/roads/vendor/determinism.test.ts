import { describe, expect, it, vi } from 'vitest';

// SWING: these run beside every other workstream's tests on a shared machine, where the long
// simulations here can take several times their unloaded 1–4 s; the default 5 s timeout made them flaky.
vi.setConfig({ testTimeout: 60_000 });
import { RoadNetwork } from '../../../src/vendor/roads/model/RoadNetwork';
import { makeProfile } from '../../../src/vendor/roads/model/Profile';
import { buildDemoScene } from '../../../src/vendor/roads/demo/scene';
import { Traffic, TICK } from '../../../src/vendor/roads/traffic/Traffic';
import { Pedestrians } from '../../../src/vendor/roads/pedestrians/Pedestrians';
import { createOccupancy } from '../../../src/vendor/roads/conflict/Occupancy';
import {
  SIGNAL_STAGE_TICKS,
  signalAspect,
  evenStages,
  type LaneNetwork,
} from '../../../src/vendor/roads/lanenet/LaneNetwork';
import { bakeOf, networkWith, v, walkOf } from './helpers';

/**
 * The simulation has to produce the same world on every machine.
 *
 * Not approximately: a client that ends up a centimetre out is a client whose
 * next junction resolves the other way round, and from there the two worlds
 * have nothing in common. What makes that tractable is a measured asymmetry —
 * the driving model is dissipative, so a perturbation in the continuous state
 * decays, but a *comparison* decided differently never recovers.
 *
 * Measured on a signalised crossroads before the clock became a tick count: one
 * frame a microsecond longer put two otherwise identical runs 180 m apart
 * inside two minutes, and 400 m on the demo. With the signals taken off the
 * same junction the identical perturbation decayed to exactly zero within
 * thirty seconds. The clock was the amplifier, so the clock is an integer.
 */

const crossroads = (): RoadNetwork => {
  const network = networkWith(
    [v(-120, 0, 0), v(0, 0, 0), v(120, 0, 0)],
    [v(0, 0, -120), v(0, 0, 0), v(0, 0, 120)],
  );
  const wide = makeProfile('wide', { lanesLeft: 2, lanesRight: 2 });
  network.addProfile(wide);
  for (const s of network.splines.values()) network.sectionList(s.id).spans[0].profileId = wide.id;
  return network;
};

const demo = (): RoadNetwork => {
  const network = new RoadNetwork();
  buildDemoScene(network);
  return network;
};

function started(net: LaneNetwork, seed = 7): Traffic {
  const traffic = new Traffic({ density: 45, seed });
  traffic.setNetwork(net);
  traffic.seedNetwork();
  return traffic;
}

/** Every field a decision reads, for the cases where a hash is not enough. */
const state = (t: Traffic): string =>
  t.vehicles
    .map((v) => `${v.id}|${v.pathId}|${v.distance}|${v.speed}|${v.offset}|${v.onLink}|${v.since}`)
    .join('\n');

describe('the same world on every machine', () => {
  it('is the same run twice from one seed', () => {
    const net = bakeOf(demo(), { turnPockets: true });
    const a = started(net);
    const b = started(net);
    for (let i = 0; i < 2400; i++) {
      a.advance();
      b.advance();
    }
    expect(a.vehicles.length).toBeGreaterThan(40);
    expect(a.checksum()).toBe(b.checksum());
    expect(state(a)).toBe(state(b));
  });

  it('is the same run at 60 frames a second and at 144', () => {
    // The case this whole arrangement exists for. Each client is handed its own
    // frame times and runs its own number of them; what they agree on is the
    // tick, and on the same tick they are identical to the bit.
    for (const network of [crossroads(), demo()]) {
      const net = bakeOf(network, { turnPockets: true });
      const slow = started(net);
      const fast = started(net);
      while (slow.tick < 3000) slow.update(1 / 60);
      while (fast.tick < 3000) fast.update(1 / 144);

      expect(slow.tick).toBe(fast.tick);
      expect(slow.checksum()).toBe(fast.checksum());
      expect(state(slow)).toBe(state(fast));
    }
  });

  it('is unmoved by a frame that runs long', () => {
    // A stutter, a garbage collection, a tab coming back to the foreground. The
    // accumulator turns real time into whole ticks, so a frame of an odd length
    // changes when a tick happens and never what is in one.
    const net = bakeOf(crossroads(), { turnPockets: true });
    const steady = started(net);
    const stuttering = started(net);

    while (steady.tick < 3000) steady.update(1 / 60);
    let frame = 0;
    while (stuttering.tick < 3000) {
      frame += 1;
      stuttering.update(frame % 37 === 0 ? 0.21 : 1 / 60);
    }
    while (stuttering.tick > steady.tick) steady.advance();
    while (steady.tick > stuttering.tick) stuttering.advance();

    expect(steady.checksum()).toBe(stuttering.checksum());
  });

  it('gives different seeds different worlds', () => {
    // The guard on all of the above: a checksum that never changed would pass
    // every one of them.
    const net = bakeOf(crossroads(), { turnPockets: true });
    const a = started(net, 7);
    const b = started(net, 19);
    for (let i = 0; i < 600; i++) {
      a.advance();
      b.advance();
    }
    expect(a.checksum()).not.toBe(b.checksum());
  });

  it('notices any one field of any one vehicle changing', () => {
    // A checksum is only worth having if it covers everything a decision reads.
    // Each field it claims is nudged by the smallest amount that field can
    // hold, one at a time, and the hash has to move every time.
    const net = bakeOf(crossroads(), { turnPockets: true });

    const nudges: [string, (t: Traffic) => void][] = [
      ['distance', (t) => (t.vehicles[0].distance = nextUp(t.vehicles[0].distance))],
      ['speed', (t) => (t.vehicles[0].speed = nextUp(t.vehicles[0].speed))],
      ['offset', (t) => (t.vehicles[0].offset = nextUp(t.vehicles[0].offset))],
      ['onLink', (t) => (t.vehicles[0].onLink = !t.vehicles[0].onLink)],
      ['since', (t) => (t.vehicles[0].since += 1)],
      ['pathId', (t) => (t.vehicles[0].pathId += 'x')],
      ['tick', (t) => (t.tick += 1)],
    ];

    for (const [field, nudge] of nudges) {
      const traffic = started(net);
      for (let i = 0; i < 200; i++) traffic.advance();
      const before = traffic.checksum();
      nudge(traffic);
      expect(traffic.checksum(), `${field} did not reach the checksum`).not.toBe(before);
    }
  });
});

describe('the clock', () => {
  it('runs in whole ticks, so a phase boundary is never a near miss', () => {
    // The amplifier, disarmed at the root. Every node's stage is a whole number
    // of ticks, so `signalAspect` compares integers and there is no instant
    // between two ticks for two machines to land either side of.
    for (const network of [crossroads(), demo()]) {
      const net = bakeOf(network, { turnPockets: true });
      const signalised = net.nodes.filter((n) => n.groups > 0);
      expect(signalised.length).toBeGreaterThan(0);
      for (const node of signalised) {
        for (const stage of node.stages) {
          expect(Number.isInteger(stage), node.id).toBe(true);
          expect(stage).toBeGreaterThanOrEqual(SIGNAL_STAGE_TICKS);
        }
        expect(node.stages, node.id).toHaveLength(node.groups);
      }
    }
  });

  it('is derived from the tick, never accumulated', () => {
    const traffic = started(bakeOf(crossroads(), { turnPockets: true }));
    for (let i = 0; i < 1000; i++) traffic.advance();
    expect(traffic.tick).toBe(1000);
    // Exactly, not approximately: an accumulated `+= dt` is out by ~1e-13 here.
    expect(traffic.time).toBe(1000 * TICK);
  });

  it('shows every group a green in turn, and only one at a time', () => {
    for (let tick = 0; tick < SIGNAL_STAGE_TICKS * 3; tick++) {
      const showing = [0, 1, 2].map((g) => signalAspect(tick, g, evenStages(3)));
      expect(showing.filter((a) => a !== 'red').length, `tick ${tick}`).toBeLessThanOrEqual(1);
    }
    const greens = new Set<number>();
    for (let tick = 0; tick < SIGNAL_STAGE_TICKS * 3; tick++) {
      for (const g of [0, 1, 2]) {
        if (signalAspect(tick, g, evenStages(3)) === 'green') greens.add(g);
      }
    }
    expect([...greens].sort()).toEqual([0, 1, 2]);
  });
});

describe('the two simulations together', () => {
  it('stay on one tick and repeat exactly', () => {
    // They arbitrate crossings between them, so a clock apart is a driver and a
    // walker disagreeing about who is standing on the road.
    const run = () => {
      const network = demo();
      const shared = createOccupancy();
      const traffic = new Traffic({ density: 45, seed: 7, occupancy: shared });
      traffic.setNetwork(bakeOf(network, { turnPockets: true }));
      traffic.seedNetwork();
      const crowd = new Pedestrians({ density: 40, seed: 7, occupancy: shared });
      crowd.setNetwork(walkOf(network, { turnPockets: true }));
      crowd.populate();
      for (let i = 0; i < 1800; i++) {
        traffic.advance();
        crowd.advance();
      }
      return { traffic, crowd };
    };

    const a = run();
    const b = run();
    expect(a.traffic.tick).toBe(a.crowd.tick);
    expect(a.traffic.checksum()).toBe(b.traffic.checksum());
    expect(a.crowd.people.map((p) => `${p.id}|${p.pathId}|${p.distance}`).join('\n')).toBe(
      b.crowd.people.map((p) => `${p.id}|${p.pathId}|${p.distance}`).join('\n'),
    );
  });
});

/** The next double up, for nudging a value by one unit in the last place. */
function nextUp(x: number): number {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, x);
  const lo = view.getUint32(4);
  if (lo === 0xffffffff) {
    view.setUint32(0, view.getUint32(0) + 1);
    view.setUint32(4, 0);
  } else {
    view.setUint32(4, lo + 1);
  }
  return view.getFloat64(0);
}

describe('the golden run', () => {
  /**
   * One fixed scenario, ten thousand ticks, and the answer written down.
   *
   * Everything else in this file compares two runs to each other, which proves
   * the simulation is a function of its inputs and proves nothing about *which*
   * function. That is the half that matters when the arithmetic moves: a change
   * to the following model, an engine that rounds a multiply differently, a
   * re-bake that shifts a lane's length by a last bit — all of them keep two
   * runs in this process agreeing with each other while agreeing with nothing
   * anybody else computes.
   *
   * So the value is committed. If this fails and you did not mean to change
   * behaviour, something has changed the arithmetic and it is worth knowing
   * what. If you did mean to, update it in the same commit as the change and say
   * so in the message: it is a protocol bump, and the number is the protocol.
   *
   * The scenario is the signalised crossroads rather than the demo, so that
   * editing the demo scene — which is a thing anybody may do for any reason —
   * does not rewrite this. Signalised because a phase boundary is the one
   * comparison here that never forgives being decided a tick early.
   */
  const TICKS = 10_000;

  function golden(): { traffic: Traffic; crowd: Pedestrians } {
    const network = crossroads();
    const occupancy = createOccupancy();
    const traffic = new Traffic({ density: 45, seed: 7, occupancy });
    traffic.setNetwork(bakeOf(network));
    traffic.seedNetwork();
    const crowd = new Pedestrians({ density: 45, seed: 7, occupancy });
    crowd.setNetwork(walkOf(network));
    crowd.populate();
    for (let i = 0; i < TICKS; i++) {
      traffic.advance();
      crowd.advance();
    }
    return { traffic, crowd };
  }

  it('drives to a state whose checksum is written down', () => {
    const { traffic, crowd } = golden();

    expect(traffic.tick).toBe(TICKS);
    expect(crowd.tick).toBe(TICKS);
    // Counts as well as hashes: a checksum that changed says only that
    // something did, and these say which side of the seam to look at first.
    expect({
      vehicles: traffic.vehicles.length,
      people: crowd.people.length,
      traffic: traffic.checksum(),
      crowd: crowd.checksum(),
    }).toEqual({
      vehicles: 74,
      people: 37,
      // Bumped for the round of stand-off fixes surveyed by `tools/survey-stuck.ts`:
      // a turn pocket no longer carries the through movement, a `none` movement no
      // longer runs the give-way check, a driver standing at a line no longer counts
      // as arriving, and a driver part-way out of a lane is seen from the arc behind.
      // And once more for turns clearing on the amber and patience restarting at a
      // red, which change who goes first at every signal on the demo. Then for the
      // protected left: this crossroads has pockets, so its lefts get a lead and the
      // throughs they cross wait out the start of a green a left is standing at. And
      // again for the fleet accelerating at its own rate rather than the model's one
      // figure, which moves every gap behind every car that pulls away. And once more
      // for a driver reading the gap opening in front of them rather than the one
      // there now, which is every queue that has ever set off. Last, for the room a
      // driver asks for before moving across: enough to finish the manoeuvre in rather
      // than a bare gap, and a leader on the brakes credited with the road their
      // deceleration leaves them rather than the road their speed suggests. Seven more
      // cars on the crossroads at the end of the run, which is what not standing across
      // a lane and a turn pocket is worth here. And last for a bend: it is no longer a
      // virtual vehicle to keep a headway behind but a speed to be down to by the time
      // it arrives, which moves every car that ever takes a corner on this map.
      traffic: 736389158,
      // Bumped twice, both deliberately.
      //
      // Once for the flare a station is widened by being rounded to the thousandth
      // its cross-section cache is keyed on, rather than the cache keeping whichever
      // unrounded value arrived first. That moved the footways by up to 1.7 mm where
      // a turn pocket opens, and the crowd walks on the footways; the traffic number
      // did not move, which is the right shape for that change, since the lane
      // centres are not where a footway edge is.
      //
      // And once for drivers slowing to the curvature of the road. Both numbers
      // moved this time, which is also the right shape: the cars take the bends
      // slower, and the people crossing in front of them are held differently as a
      // result. `corneringAccel: 0` reproduces the previous values exactly.
      //
      // And a third time, for the room a driver asks for before changing lane. The two
      // simulations share an occupancy, so a crossing held for a car that is somewhere
      // else is a pedestrian who steps off at a different tick.
      // SWING: re-pinned (was 417601004) for level footways (WALK_SLOPE = 0 in model/Profile.ts),
      // which moves every walker's height; the traffic checksum is untouched.
      crowd: 1278009754,
    });
  });

  it('gets there the same way however the ticks are spread across frames', () => {
    // The same run again, driven through the accumulator at an awkward frame
    // rate instead of tick by tick. A tick may span frames and a frame may span
    // ticks; neither may change what a tick contains.
    const network = crossroads();
    const occupancy = createOccupancy();
    const traffic = new Traffic({ density: 45, seed: 7, occupancy });
    traffic.setNetwork(bakeOf(network));
    traffic.seedNetwork();
    const crowd = new Pedestrians({ density: 45, seed: 7, occupancy });
    crowd.setNetwork(walkOf(network));
    crowd.populate();

    // 137 Hz, which divides into the tick no whole number of times.
    while (traffic.tick < TICKS) {
      traffic.update(1 / 137);
      crowd.update(1 / 137);
    }

    expect(traffic.tick).toBe(TICKS);
    expect(traffic.checksum()).toBe(736389158);
    expect(crowd.checksum()).toBe(1278009754); // SWING: was 417601004, see above
  });
});
