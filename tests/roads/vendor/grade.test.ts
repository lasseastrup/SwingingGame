import { describe, expect, it, vi } from 'vitest';

// SWING: these run beside every other workstream's tests on a shared machine, where the long
// simulations here can take several times their unloaded 1–4 s; the default 5 s timeout made them flaky.
vi.setConfig({ testTimeout: 60_000 });
import { NetworkGraph } from '../../../src/vendor/roads/graph/NetworkGraph';
import { ProfileEvaluator } from '../../../src/vendor/roads/mesh/ProfileEvaluator';
import { buildRoadSegment } from '../../../src/vendor/roads/mesh/RoadSegmentBuilder';
import { newBuckets } from '../../../src/vendor/roads/mesh/GeoBuilder';
import { RoadNetwork } from '../../../src/vendor/roads/model/RoadNetwork';
import { bakeOf, lanesOf, networkWith, v } from './helpers';

/**
 * A road climbing into a flat junction.
 *
 * A junction surface is flat, at the average height of its arms, so a spline
 * whose height differs from that average would step at the junction edge. The
 * mesh has always eased the segment's ends toward the junction plane — that is
 * what a real road does approaching an intersection — and the lane layer took
 * the spline's own height and knew nothing about it.
 *
 * What that looked like: on a road climbing into a junction the cars drove
 * through the tarmac on the way in and hung above it on the way out, by the
 * whole difference between the spline and the junction plane. Metres, on any
 * gradient worth having.
 *
 * The assertion is not that the lanes are eased. It is that they are eased *the
 * same way the mesh is* — same blend distance, same curve, same measure of
 * distance along the spline — which is why both now go through `graph/grade.ts`
 * and why this compares one against the other rather than against a number.
 */
describe('lanes on a road that meets a junction at a different height', () => {
  /** A road climbing steeply west to east, crossed by a level one at the top. */
  const climb = (): RoadNetwork =>
    networkWith(
      [v(-60, 0, 0), v(0, 30, 0), v(60, 60, 0)],
      [v(0, 30, -60), v(0, 30, 60)],
    );

  /**
   * The height of the road surface along the spine, as the mesh builds it.
   *
   * Read off the real segment frames rather than recomputed, because the point of
   * the comparison is that the two are not computed twice. Interpolated between
   * frames when asked about a point between them: the mesh puts frames where its
   * resolution budget wants them and the lane samples every 2.5 m, so the two
   * never land on the same place, and on a road climbing at one in two a snap to
   * the nearest frame carries the best part of a metre of gradient with it.
   */
  const tarmacAlongX = (network: RoadNetwork, graph: NetworkGraph, splineId: string) => {
    const evaluator = new ProfileEvaluator(network, graph);
    const runs: { x: number; y: number }[][] = [];
    for (const edge of graph.edges) {
      if (edge.splineId !== splineId) continue;
      const segment = buildRoadSegment(edge, network, graph, evaluator, newBuckets());
      if (!segment) continue;
      runs.push(
        segment.frames
          .map((f) => ({ x: f.position.x, y: f.position.y }))
          .sort((a, b) => a.x - b.x),
      );
    }

    return (x: number): number | null => {
      for (const run of runs) {
        if (x < run[0].x - 1e-6 || x > run[run.length - 1].x + 1e-6) continue;
        for (let i = 1; i < run.length; i++) {
          if (run[i].x < x) continue;
          const a = run[i - 1];
          const b = run[i];
          const span = b.x - a.x;
          return span < 1e-9 ? a.y : a.y + ((b.y - a.y) * (x - a.x)) / span;
        }
        return run[run.length - 1].y;
      }
      return null;
    };
  };

  it('has no step where a lane meets a link across the junction', () => {
    const network = climb();
    const { graph } = lanesOf(network);
    const baked = bakeOf(network);

    const junction = graph.junctions.find((j) => j.arms.length >= 3);
    expect(junction).toBeTruthy();

    const byId = new Map(baked.lanes.map((l) => [l.id, l]));
    expect(baked.links.length).toBeGreaterThan(0);

    // The seam is the whole bug. A link across a junction is flat at the node's
    // height; the lane feeding it used to arrive at the spline's, so there was a
    // vertical jump at the stop line of however much the road had climbed.
    for (const link of baked.links) {
      const from = byId.get(link.from);
      const to = byId.get(link.to);
      expect(from && to).toBeTruthy();

      const arriving = from!.points[from!.points.length - 1];
      const leaving = to!.points[0];
      expect(Math.abs(arriving.y - link.points[0].y)).toBeLessThan(0.02);
      expect(Math.abs(leaving.y - link.points[link.points.length - 1].y)).toBeLessThan(0.02);
      // And the link is where the junction is, which is what makes the two above
      // a statement about the lanes rather than about the link.
      expect(Math.abs(link.points[0].y - junction!.y)).toBeLessThan(1e-9);
    }

    // Worth stating outright, since the whole point is that this is *not* the
    // spline's height: the road has climbed a long way by the time it gets here.
    const spline = network.splines.get([...network.splines.keys()][0])!;
    expect(Math.abs(spline.pointAt(0.392).y - junction!.y)).toBeGreaterThan(3);
  });

  it('eases exactly as the mesh does', () => {
    const network = climb();
    const { graph } = lanesOf(network);
    const baked = bakeOf(network);
    const spline = [...network.splines.keys()][0];
    const surfaceAt = tarmacAlongX(network, graph, spline);

    // Lanes on the climbing road, point by point against the road surface under
    // them. Matched by x, because the spine runs along x and a lane is the
    // centreline pushed sideways — which on this road moves z and leaves x alone.
    let compared = 0;
    let worst = 0;
    for (const lane of baked.lanes) {
      if (lane.points.length < 2) continue;
      for (const p of lane.points) {
        // Only the spine. The level road across the top has nothing to ease.
        if (Math.abs(p.z) > 12) continue;
        const surface = surfaceAt(p.x);
        if (surface === null) continue;
        worst = Math.max(worst, Math.abs(surface - p.y));
        compared++;
      }
    }

    expect(compared, 'nothing was compared').toBeGreaterThan(20);
    // Five centimetres, on a road climbing at one in two. What is left is not a
    // difference of opinion about the grade — the two agree exactly at any given
    // `u` — but the tarmac being a polyline: the mesh chords the S-curve between
    // its frames and the lane samples the curve itself. `gradeSamples` is what
    // holds that down; before it, the same measurement was a third of a metre.
    expect(worst).toBeLessThan(0.05);
  });

  it('leaves a level road alone', () => {
    // The guard against the cure. A junction whose arms are all at one height
    // has nothing to grade, and the lanes must come out where the spline is.
    const network = networkWith([v(-60, 4, 0), v(60, 4, 0)], [v(0, 4, -60), v(0, 4, 60)]);
    const baked = bakeOf(network);

    for (const lane of baked.lanes) {
      for (const p of lane.points) expect(p.y).toBeCloseTo(4, 6);
    }
  });
});
