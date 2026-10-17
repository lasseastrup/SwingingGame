import { describe, expect, it, vi } from 'vitest';

// SWING: these run beside every other workstream's tests on a shared machine, where the long
// simulations here can take several times their unloaded 1–4 s; the default 5 s timeout made them flaky.
vi.setConfig({ testTimeout: 60_000 });
import { Vector3 } from 'three';
import { RoadNetwork } from '../../../src/vendor/roads/model/RoadNetwork';
import { Traffic } from '../../../src/vendor/roads/traffic/Traffic';
import { Pedestrians } from '../../../src/vendor/roads/pedestrians/Pedestrians';
import { pathLength } from '../../../src/vendor/roads/lanenet/LaneNetwork';
import { auditPaving, describeFindings } from './audit';
import { bakeOf, lanesOf, v, walkOf } from './helpers';

/**
 * A road closed into a loop.
 *
 * The one place in the network where a road meets *itself*, and everything
 * downstream has to notice. The seam is a node with two arms like any other
 * end-to-end join, except that both arms are on the same spline and the same
 * edge — which is exactly the case the edge builder used to collapse, leaving
 * the loop attached to the seam at one end and open at the other. Traffic then
 * drove off the end of the ring and was fed back in at the same spot, which is
 * a road with a hole in it rather than a loop.
 */

function ring(points = 8, radius = 60, closed = true): RoadNetwork {
  const network = new RoadNetwork();
  const list: Vector3[] = [];
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2;
    list.push(v(Math.cos(a) * radius, 0, Math.sin(a) * radius));
  }
  const spline = network.addSpline(list);
  spline.closed = closed;
  network.touchSpline(spline.id, false);
  return network;
}

describe('the graph of a loop', () => {
  it('attaches the edge to the seam at both ends', () => {
    const { graph } = lanesOf(ring());
    expect(graph.junctions).toHaveLength(1);
    expect(graph.junctions[0].arms).toHaveLength(2);

    expect(graph.edges).toHaveLength(1);
    const [edge] = graph.edges;
    // Both ends the same node: that is what a loop is.
    expect(edge.startJunctionId).toBe(graph.junctions[0].id);
    expect(edge.endJunctionId).toBe(graph.junctions[0].id);
  });

  it('carries each lane round into itself, once', () => {
    const net = bakeOf(ring());
    expect(net.lanes).toHaveLength(2);

    const links = net.links.map((l) => `${l.from}>${l.to}`).sort();
    // One per lane, and each rejoins the lane it left. Walking the seam's two
    // arms produces the same pair twice over, so a duplicate here is the
    // dedupe in `record` having gone.
    expect(links).toEqual(['e0:l0>e0:l0', 'e0:l1>e0:l1']);
    for (const lane of net.lanes) expect(lane.exits).toHaveLength(1);
  });

  it('leaves an open road alone', () => {
    const { graph } = lanesOf(ring(8, 60, false));
    expect(graph.junctions).toHaveLength(0);
    expect(graph.edges).toHaveLength(1);
    expect(graph.edges[0].startJunctionId).toBeNull();
    expect(graph.edges[0].endJunctionId).toBeNull();
  });
});

describe('driving a loop', () => {
  it('circulates instead of draining off the end', () => {
    const network = ring();
    const net = bakeOf(network);
    const traffic = new Traffic({ density: 40, seed: 3 });
    traffic.setNetwork(net);
    traffic.seedNetwork();

    const seeded = traffic.vehicles.length;
    expect(seeded).toBeGreaterThan(10);

    const covered = new Map<string, number>();
    const was = new Map<string, number>();
    for (let i = 0; i < 3000; i++) {
      traffic.update(0.05);
      for (const car of traffic.vehicles) {
        const before = was.get(car.id);
        was.set(car.id, car.distance);
        // Only forward steps; the wrap at the seam resets the distance.
        if (before !== undefined && car.distance > before) {
          covered.set(car.id, (covered.get(car.id) ?? 0) + (car.distance - before));
        }
      }
    }

    // Nobody falls off: a loop has no edge of the map to leave by.
    expect(traffic.vehicles.length).toBe(seeded);
    // And somebody got round it more than once.
    const lap = pathLength(net.lanes[0]);
    expect(Math.max(...covered.values())).toBeGreaterThan(lap * 2);
    expect(traffic.stats().meanSpeed).toBeGreaterThan(4);
  });
});

describe('walking a loop', () => {
  it('keeps its footways, and everybody on them', () => {
    const network = ring();
    const walk = walkOf(network);
    expect(walk.paths.length).toBeGreaterThan(0);

    const crowd = new Pedestrians({ density: 60, seed: 3 });
    crowd.setNetwork(walk);
    crowd.populate();
    const started = crowd.people.length;
    expect(started).toBeGreaterThan(10);

    for (let i = 0; i < 1200; i++) crowd.update(0.05);
    expect(crowd.people.length).toBe(started);
    // Nobody wedged at the seam waiting for a way on that is not there.
    expect(crowd.people.filter((p) => p.waiting > 40)).toEqual([]);
  });
});

describe('paving a loop', () => {
  it('closes the ring with no gap at the seam', () => {
    for (const [points, radius] of [
      [8, 60],
      [6, 40],
      [12, 110],
    ] as const) {
      const findings = auditPaving(ring(points, radius));
      expect(findings, `${points} points, r${radius}: ${describeFindings(findings)}`).toEqual([]);
    }
  });
});

describe('closing and opening a road', () => {
  it('makes it longer, and shorter again, re-anchoring what was pinned to it', () => {
    const network = ring(8, 60, false);
    const spline = [...network.splines.values()][0];
    const open = spline.length;

    // Something pinned part-way along, to check it does not slide.
    network.crossingList(spline.id).add(0.5);
    const list = network.crossings.get(spline.id)!;
    const wasAt = list.crossings[0].u * open;

    spline.closed = true;
    network.touchSpline(spline.id, false);
    expect(spline.length).toBeGreaterThan(open);
    expect(list.crossings[0].u * spline.length).toBeCloseTo(wasAt, 1);

    spline.closed = false;
    network.touchSpline(spline.id, false);
    expect(spline.length).toBeCloseTo(open, 6);
    expect(lanesOf(network).graph.junctions).toHaveLength(0);
  });

  it('survives a save and a load', () => {
    const network = ring();
    const restored = new RoadNetwork();
    restored.loadJSON(JSON.parse(JSON.stringify(network.toJSON())));
    expect([...restored.splines.values()][0].closed).toBe(true);
    expect(lanesOf(restored).graph.edges[0].startJunctionId).not.toBeNull();
  });
});
