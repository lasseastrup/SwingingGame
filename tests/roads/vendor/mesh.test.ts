import { describe, expect, it, vi } from 'vitest';

// SWING: these run beside every other workstream's tests on a shared machine, where the long
// simulations here can take several times their unloaded 1–4 s; the default 5 s timeout made them flaky.
vi.setConfig({ testTimeout: 60_000 });
import { Vector3 } from 'three';
import { RoadNetwork } from '../../../src/vendor/roads/model/RoadNetwork';
import { NetworkGraph } from '../../../src/vendor/roads/graph/NetworkGraph';
import { newBuckets, type GeoBuckets } from '../../../src/vendor/roads/mesh/GeoBuilder';
import { RoadSpline } from '../../../src/vendor/roads/model/RoadSpline';
import { ControlPoint } from '../../../src/vendor/roads/model/ControlPoint';
import { buildCrossSection } from '../../../src/vendor/roads/model/Profile';
import { sampleSpline } from '../../../src/vendor/roads/mesh/sampling';
import { framesFor } from '../../../src/vendor/roads/mesh/frames';
import { sweep } from '../../../src/vendor/roads/mesh/sweep';
import { ProfileEvaluator, type PocketSource } from '../../../src/vendor/roads/mesh/ProfileEvaluator';
import type { ArmPocket } from '../../../src/vendor/roads/graph/NetworkGraph';
import { buildRoadSegment } from '../../../src/vendor/roads/mesh/RoadSegmentBuilder';
import { RoadMeshBuilder } from '../../../src/vendor/roads/mesh/MeshCache';
import { buildEdgeMarkings } from '../../../src/vendor/roads/mesh/Markings';
import { buildJunction } from '../../../src/vendor/roads/mesh/JunctionBuilder';
import { buildDemoScene } from '../../../src/vendor/roads/demo/scene';
import { makeProfile } from '../../../src/vendor/roads/model/Profile';
import { graphOf, networkWith, realJunctions, v } from './helpers';

/** Twice the signed area of a triangle in plan, which is also the side test. */
const cross = (a: number[], b: number[], c: number[]): number =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

/**
 * Plan area two triangles share.
 *
 * Sutherland–Hodgman: clip one by the other's three half-planes, which is exact for two convex
 * polygons and needs no library. Triangles that merely touch — every pair sharing an edge in a
 * swept strip — clip to a segment and contribute nothing.
 */
function sharedArea(a: number[][], b: number[][]): number {
  const wind = cross(b[0], b[1], b[2]) >= 0 ? 1 : -1;
  let poly = a;
  for (let e = 0; e < 3 && poly.length; e++) {
    const from = b[e];
    const to = b[(e + 1) % 3];
    const inside = (p: number[]) => cross(from, to, p) * wind >= -1e-12;
    const cut = (p: number[], q: number[]) => {
      const dp = cross(from, to, p);
      const dq = cross(from, to, q);
      const t = dp / (dp - dq);
      return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    };
    const next: number[][] = [];
    for (let i = 0; i < poly.length; i++) {
      const here = poly[i];
      const prev = poly[(i + poly.length - 1) % poly.length];
      if (inside(here)) {
        if (!inside(prev)) next.push(cut(prev, here));
        next.push(here);
      } else if (inside(prev)) {
        next.push(cut(prev, here));
      }
    }
    poly = next;
  }
  let twice = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i];
    const [x2, z2] = poly[(i + 1) % poly.length];
    twice += x1 * z2 - x2 * z1;
  }
  return Math.abs(twice) / 2;
}

function buildAll(network: RoadNetwork, markings = true): { buckets: GeoBuckets; graph: NetworkGraph } {
  const graph = new NetworkGraph();
  graph.build(network, { clusterRadius: 4 });

  const buckets = newBuckets();
  const evaluator = new ProfileEvaluator(network, graph);
  for (const edge of graph.edges) {
    const segment = buildRoadSegment(edge, network, graph, evaluator, buckets);
    if (segment && markings) buildEdgeMarkings(edge, segment, network, evaluator, buckets);
  }
  for (const junction of graph.junctions) {
    buildJunction(junction, network, buckets, { markings });
  }
  return { buckets, graph };
}

const yValues = (buckets: GeoBuckets, key: Parameters<GeoBuckets['get']>[0]): number[] => {
  const gb = buckets.get(key);
  if (!gb) return [];
  const out: number[] = [];
  for (let i = 1; i < gb.positions.length; i += 3) out.push(gb.positions[i]);
  return out;
};

describe('road segment meshing', () => {
  it('produces geometry for every material a profile uses', () => {
    const network = networkWith([v(-60, 0, 0), v(0, 0, 10), v(60, 0, 0)]);
    const { buckets } = buildAll(network);

    for (const key of ['asphalt', 'concrete', 'grass', 'paintWhite'] as const) {
      expect(buckets.get(key)?.isEmpty ?? true).toBe(false);
    }
  });

  it('omits kerb and sidewalk geometry when the profile has none', () => {
    const network = new RoadNetwork();
    const rural = makeProfile('rural', { sidewalkLeft: false, sidewalkRight: false });
    network.addProfile(rural);
    const spline = network.addSpline([v(-60, 0, 0), v(60, 0, 0)]);
    network.sectionList(spline.id).spans[0].profileId = rural.id;

    const withWalks = buildAll(networkWith([v(-60, 0, 0), v(60, 0, 0)])).buckets;
    const without = buildAll(network).buckets;

    const concreteWith = withWalks.get('concrete')?.vertexCount ?? 0;
    const concreteWithout = without.get('concrete')?.vertexCount ?? 0;
    // Collapsed slots must cost nothing, not emit zero-area slivers.
    expect(concreteWithout).toBe(0);
    expect(concreteWith).toBeGreaterThan(0);
  });

  it('drops the verge to ground level, forming an embankment under a raised road', () => {
    const height = 8;
    const network = networkWith([v(-80, height, 0), v(0, height, 0), v(80, height, 0)]);
    const { buckets } = buildAll(network);

    const grassY = yValues(buckets, 'grass');
    expect(grassY.length).toBeGreaterThan(0);

    // The verge strip spans from the road edge down to grade, which is what
    // makes an elevated road grow its own embankment.
    expect(Math.min(...grassY)).toBeLessThan(0.5);
    expect(Math.max(...grassY)).toBeGreaterThan(height - 1);

    // And the carriageway itself stays up at the spline's height.
    const asphaltY = yValues(buckets, 'asphalt');
    expect(Math.min(...asphaltY)).toBeGreaterThan(height - 1);
  });

  it('keeps a road at grade flat', () => {
    const network = networkWith([v(-80, 0, 0), v(80, 0, 0)]);
    const asphaltY = yValues(buildAll(network).buckets, 'asphalt');
    for (const y of asphaltY) expect(Math.abs(y)).toBeLessThan(0.5);
  });

  it('eases a road into its junction height rather than stepping', () => {
    // One road raised slightly, one at grade: the junction sits between them
    // and both approaches must ramp to meet it.
    const network = networkWith(
      [v(-90, 1.5, 0), v(0, 1.5, 0), v(90, 1.5, 0)],
      [v(0, 0, -90), v(0, 0, 0), v(0, 0, 90)],
    );
    const graph = graphOf(network);
    const junction = realJunctions(graph)[0];
    expect(junction.y).toBeGreaterThan(0.5);
    expect(junction.y).toBeLessThan(1.0);

    const buckets = newBuckets();
    const evaluator = new ProfileEvaluator(network, graph);
    const edge = graph.edges.find((e) => e.startJunctionId || e.endJunctionId)!;
    const segment = buildRoadSegment(edge, network, graph, evaluator, buckets)!;

    const atJunctionEnd = edge.startJunctionId ? segment.frames[0] : segment.frames.at(-1)!;
    expect(Math.abs(atJunctionEnd.position.y - junction.y)).toBeLessThan(0.05);
  });
});

describe('markings', () => {
  it('paints a yellow centre line on an undivided two-way road', () => {
    const network = networkWith([v(-80, 0, 0), v(80, 0, 0)]);
    const { buckets } = buildAll(network);
    expect(buckets.get('paintYellow')?.isEmpty ?? true).toBe(false);
  });

  it('uses white lines either side of a median instead of a centre line', () => {
    const network = new RoadNetwork();
    const divided = makeProfile('divided', { medianWidth: 4, lanesLeft: 2, lanesRight: 2 });
    network.addProfile(divided);
    const spline = network.addSpline([v(-80, 0, 0), v(80, 0, 0)]);
    network.sectionList(spline.id).spans[0].profileId = divided.id;

    const { buckets } = buildAll(network);
    expect(buckets.get('paintYellow')?.isEmpty ?? true).toBe(true);
    expect(buckets.get('paintWhite')?.isEmpty ?? true).toBe(false);
  });

  it('skips markings entirely in a draft build', () => {
    const network = networkWith([v(-80, 0, 0), v(80, 0, 0)]);
    const { buckets } = buildAll(network, false);
    expect(buckets.get('paintWhite')?.isEmpty ?? true).toBe(true);
    expect(buckets.get('paintYellow')?.isEmpty ?? true).toBe(true);
    // The road surface is still there — only the detail passes are skipped.
    expect(buckets.get('asphalt')?.isEmpty ?? true).toBe(false);
  });
});

describe('a road that turns sharply', () => {
  /** A right-angle turn whose radius falls as `leg` shortens. */
  const cornerAt = (leg: number) => {
    const network = networkWith([v(-leg, 0, 0), v(0, 0, 0), v(0, 0, leg)]);
    const graph = graphOf(network);
    const evaluator = new ProfileEvaluator(network, graph);
    const edge = graph.edges[0];
    const segment = buildRoadSegment(edge, network, graph, evaluator, newBuckets())!;
    return segment;
  };

  it('keeps the paint inside the tarmac it is painted on, however tight the turn', () => {
    // The sweep pulls the carriageway in on a tight bend — see `capSection` — while the paint's
    // offsets come from the profile, so the edge line hung 1.04 m past the narrowed kerb at a 3.3 m
    // radius and 2.16 m past it at 1.7 m. Paint cannot be wider than the road it is painted on.
    //
    // Asserted in section space rather than by asking whether there is tarmac under the paint,
    // because on a bend this tight the road wraps around its own apex: measured, every paint vertex
    // lands on asphalt in plan even with the clamp removed, tarmac belonging to a station a second
    // earlier. Plan coverage cannot see this defect at all — and does not fail even with the cap
    // removed entirely, which the fold test above catches instead. What is wrong is the paint
    // leaving the carriageway *at its own station*, so that is what is measured.
    //
    // A vertex's station is the frame it has no distance along: `lateralAt` places every stripe
    // corner on a frame, so the frame minimising |along| is the one that emitted it, exactly. The
    // corners of a dash that falls between two frames are interpolated and belong to no station;
    // they are skipped, and counted so this cannot quietly become a test of nothing.
    for (const leg of [120, 40, 20, 15, 12, 10, 6]) {
      const network = networkWith([v(-leg, 0, 0), v(0, 0, 0), v(0, 0, leg)]);
      const graph = graphOf(network);
      const evaluator = new ProfileEvaluator(network, graph);
      const buckets = newBuckets();
      const edge = graph.edges[0];
      const segment = buildRoadSegment(edge, network, graph, evaluator, buckets)!;
      buildEdgeMarkings(edge, segment, network, evaluator, buckets);
      const { frames, sections } = segment;

      let onStation = 0;
      let worst = -Infinity;
      let where = '';
      for (const paint of ['paintWhite', 'paintYellow'] as const) {
        const gb = buckets.get(paint);
        if (!gb || gb.isEmpty) continue;
        const p = gb.positions;
        for (let k = 0; k < p.length; k += 3) {
          let at = -1;
          let along = Infinity;
          for (let i = 0; i < frames.length; i++) {
            const f = frames[i];
            const d = Math.abs(
              (p[k] - f.position.x) * f.tangent.x + (p[k + 2] - f.position.z) * f.tangent.z,
            );
            if (d < along) { along = d; at = i; }
          }
          if (along > 1e-6) continue;
          onStation++;

          const f = frames[at];
          const lateral =
            (p[k] - f.position.x) * f.right.x + (p[k + 2] - f.position.z) * f.right.z;
          const section = sections[at];
          const over =
            lateral > 0 ? lateral - section.carriagewayRight : section.carriagewayLeft - lateral;
          if (over > worst) {
            worst = over;
            where = `${paint} at frame ${at}: ${lateral.toFixed(3)} of [${section.carriagewayLeft.toFixed(3)}, ${section.carriagewayRight.toFixed(3)}]`;
          }
        }
      }

      expect(onStation, `leg ${leg} m tested no paint at all`).toBeGreaterThan(20);
      expect(worst, `leg ${leg} m paints outside the carriageway — ${where}`).toBeLessThan(0.001);
    }
  });

  it('leaves the straights straight, however tight the bend they run into', () => {
    // The complaint this construction exists to answer. Pulling the offsets in until they fitted
    // meant the limit had to relax gradually or the surface creased, so the pavement was visibly
    // narrowing for fifteen metres of otherwise dead straight road either side of a corner. Trimming
    // touches the stations inside the fold and nothing else, so a straight leg is untouched.
    //
    // Asserted on the swept surface rather than on the sections, because the trim no longer shows up
    // in a section at all: the widest offset is measured from the crown at every station on the
    // straight approach, and has to be the profile's own 10.3 m at every one of them.
    const network = networkWith([v(-60, 0, 0), v(-8, 0, 0), v(0, 0, 0), v(0, 0, 8), v(0, 0, 60)]);
    const graph = graphOf(network);
    const evaluator = new ProfileEvaluator(network, graph);
    const buckets = newBuckets();
    const segment = buildRoadSegment(graph.edges[0], network, graph, evaluator, buckets)!;
    const { frames } = segment;

    const grass = buckets.get('grass')!;
    let straightStations = 0;
    for (let i = 0; i < frames.length; i++) {
      // A station is on the straight approach when the road has not started turning yet.
      const turn =
        i === 0
          ? 0
          : Math.abs(
              Math.atan2(frames[i].tangent.z, frames[i].tangent.x) -
                Math.atan2(frames[i - 1].tangent.z, frames[i - 1].tangent.x),
            );
      if (turn > 1e-6) continue;
      straightStations++;

      // How far out the grass reaches along this station's own normal line, which on the straight
      // is the verge's outer edge at its full width. Read off where the surface's edges cross that
      // line rather than off a vertex at the station, because a straight stretch no longer has a
      // row of vertices at every station — see `straightStations`.
      let widest = 0;
      const p = grass.positions;
      const t = grass.triangles;
      const local = (k: number) => {
        const dx = p[k * 3] - frames[i].position.x;
        const dz = p[k * 3 + 2] - frames[i].position.z;
        return {
          along: dx * frames[i].tangent.x + dz * frames[i].tangent.z,
          across: dx * frames[i].right.x + dz * frames[i].right.z,
        };
      };
      for (let k = 0; k < t.length; k += 3) {
        for (const [a, b] of [[t[k], t[k + 1]], [t[k + 1], t[k + 2]], [t[k + 2], t[k]]]) {
          const pa = local(a);
          const pb = local(b);
          if (Math.abs(pa.along) <= 0.05) widest = Math.max(widest, Math.abs(pa.across));
          if ((pa.along < 0) === (pb.along < 0) || Math.abs(pb.along - pa.along) < 1e-9) continue;
          const at = pa.along / (pa.along - pb.along);
          widest = Math.max(widest, Math.abs(pa.across + (pb.across - pa.across) * at));
        }
      }
      expect(widest, `frame ${i} is on the straight and only reaches ${widest.toFixed(2)} m`)
        .toBeCloseTo(10.3, 1);
    }
    expect(straightStations, 'no straight stations to check').toBeGreaterThan(8);
  });

  it('leaves no overlapping surface at a sharp corner', () => {
    /**
     * The complaint itself, measured: plan area where two triangles of one material cover the same
     * ground. Everything else in this block is a proxy for it — a reversal is one way to overlap, a
     * crease is a shape that tends to — and a proxy is what let a mesh through that passed every test
     * in here and was reported as wonky by eye on the first look.
     *
     * Before any of this the same corners carried 64 m² of overlap, most of it verge thrown across
     * the road. The number is per material because two materials sharing ground is ordinary: paint
     * lies on tarmac, and a kerb face is vertical so its plan projection is a line.
     *
     * TypeScript only. This is a claim about the geometry, not about either engine's arithmetic, and
     * the differential corpus already pins that the two produce the same vertices — four of its
     * cases are corners this tight. A second implementation of a plan-sweep would test the sweep
     * line, not the roads.
     */
    const overlapOf = (
      points: Vector3[],
      material: 'grass' | 'concrete' | 'asphalt',
      roundness = 1,
    ): number => {
      const network = networkWith(points);
      network.settings.bendRoundness = roundness;
      const graph = graphOf(network);
      const evaluator = new ProfileEvaluator(network, graph);
      const buckets = newBuckets();
      for (const edge of graph.edges) {
        const segment = buildRoadSegment(edge, network, graph, evaluator, buckets);
        if (segment) buildEdgeMarkings(edge, segment, network, evaluator, buckets);
      }

      const gb = buckets.get(material);
      if (!gb || gb.isEmpty) return 0;
      const p = gb.positions;
      const idx = gb.triangles;
      const tris: number[][][] = [];
      for (let t = 0; t < idx.length; t += 3) {
        const tri = [0, 1, 2].map((n) => [p[idx[t + n] * 3], p[idx[t + n] * 3 + 2]]);
        if (Math.abs(cross(tri[0], tri[1], tri[2])) > 1e-9) tris.push(tri);
      }
      let total = 0;
      for (let i = 0; i < tris.length; i++) {
        for (let j = i + 1; j < tris.length; j++) total += sharedArea(tris[i], tris[j]);
      }
      return total;
    };

    // A right-angle corner reached several ways: straight legs into a tight bend, continuous curves
    // of falling radius, and an S-bend where the two sides constrain opposite edges.
    const corners: [string, Vector3[]][] = [
      ['straight legs, 8 m knots', [v(-60, 0, 0), v(-8, 0, 0), v(0, 0, 0), v(0, 0, 8), v(0, 0, 60)]],
      ['straight legs, 4 m knots', [v(-60, 0, 0), v(-4, 0, 0), v(0, 0, 0), v(0, 0, 4), v(0, 0, 60)]],
      ['S-bend', [v(-40, 0, 0), v(-12, 0, 0), v(0, 0, 14), v(12, 0, 0), v(40, 0, 0)]],
      ...[120, 60, 40, 30, 20, 15, 12, 10, 6].map(
        (leg) => [`${leg} m legs`, [v(-leg, 0, 0), v(0, 0, 0), v(0, 0, leg)]] as [string, Vector3[]],
      ),
    ];

    // Nothing may cover its own ground twice, with two exceptions that are written down rather than
    // waved at, because both are properties of the shape and not of the mesh:
    //
    //   grass on a 10 m-legged right angle — 1.98 m². The verge reaches 10.3 m either side of the
    //   crown, so on that 21 m quarter circle of 3.3 m radius the road's inner verge at the start of
    //   the turn and its inner verge at the end are the same patch of ground. One road covering one
    //   patch twice is what that shape is; no construction of it is overlap-free.
    //
    //   concrete on the 6 m hairpin — 0.12 m², a square 35 cm on a side. Three of the pavement's
    //   slots — kerb top, footway inner, footway outer — are trimmed to mitre points a few
    //   centimetres apart on a 1.7 m bend, and the two filled corners between them interleave. A
    //   3 m footway cannot wrap a 1.7 m bend at all, so there is no arrangement of it that is right;
    //   an overlap keeps the surface closed where a hole would show the ground through it. Chased as
    //   far as merging adjacent fills and rejecting self-touching rings, neither of which moved it.
    const allowed = (what: string, material: string): number => {
      if (what === '10 m legs' && material === 'grass') return 2.5;
      if (what === '6 m legs' && material === 'concrete') return 0.2;
      return 0.01;
    };

    for (const material of ['asphalt', 'concrete', 'grass'] as const) {
      for (const [what, points] of corners) {
        expect(overlapOf(points, material), `${what}: ${material} over ${material}`)
          .toBeLessThan(allowed(what, material));
      }
    }

    // And squared off, which moves every outer station of every corner. Both ends of the roundness
    // range are clean; a setting in the middle can leave a couple of hundred square centimetres on
    // these two corners, where a filled inner mitre grazes a squared outer one.
    for (const material of ['asphalt', 'concrete', 'grass'] as const) {
      for (const [what, points] of corners) {
        expect(overlapOf(points, material, 0), `${what} squared: ${material} over ${material}`)
          .toBeLessThan(allowed(what, material));
      }
    }
    // Twelve corners against three materials, twice, each an all-pairs sweep of a few thousand
    // triangles — it takes about six and a half seconds and there is no cheaper way to ask the
    // question. Said out loud rather than left on the five-second default, where it passed or
    // failed depending on what else the machine was doing.
  }, 30_000);

  it('squares the outside of a corner off, and rounds it back', () => {
    /**
     * The knob, asked for as "zero is fully square and turning it up makes it rounder".
     *
     * Measured as how far the outer boundary reaches from the corner along the bisector, which has
     * exact ends to check against: at zero it is the mitre of the two legs, 10.3 m of verge offset
     * over sin 45°, so 14.57 m. At one it is the swept curve, which on a bend this tight hugs the
     * corner at the offset itself, 10.30 m. Both are the profile's own numbers rather than anything
     * this construction chose, which is what makes them worth asserting.
     */
    const reachOf = (roundness: number): number => {
      const network = networkWith([
        v(-60, 0, 0), v(-8, 0, 0), v(0, 0, 0), v(0, 0, 8), v(0, 0, 60),
      ]);
      network.settings.bendRoundness = roundness;
      const graph = graphOf(network);
      const evaluator = new ProfileEvaluator(network, graph);
      const buckets = newBuckets();
      buildRoadSegment(graph.edges[0], network, graph, evaluator, buckets);

      // The corner is at the origin and the road leaves along +Z, so the outside is (+x, −z).
      const gb = buckets.get('grass')!;
      let reach = 0;
      for (let i = 0; i < gb.positions.length; i += 3) {
        const x = gb.positions[i];
        const z = gb.positions[i + 2];
        if (x <= 0 || z >= 0) continue;
        reach = Math.max(reach, (x - z) / Math.SQRT2);
      }
      return reach;
    };

    expect(reachOf(1), 'fully round follows the curve').toBeCloseTo(10.3, 1);
    expect(reachOf(0), 'fully square reaches the mitre').toBeCloseTo(10.3 * Math.SQRT2, 1);

    // And monotone in between, so the slider does what dragging it looks like it should.
    const steps = [0, 0.25, 0.5, 0.75, 1].map(reachOf);
    for (let i = 1; i < steps.length; i++) {
      expect(steps[i], `roundness ${i / 4} against ${(i - 1) / 4}`).toBeLessThan(steps[i - 1] - 0.5);
    }
  });

  it('leaves a bend with no straight either side of it alone', () => {
    // A mitre is the intersection of two straight parts, and a road that is bend from end to end has
    // none: the 20 m-legged right angle is one continuous curve. Squaring it off would have to invent
    // the legs, so the setting is a no-op there rather than a guess — and this says so, because the
    // first version of the span walk stopped at the fold instead and the corner came out 5.6 m
    // further from the crossing than the two legs actually meet.
    const reachOf = (roundness: number): number => {
      const network = networkWith([v(-20, 0, 0), v(0, 0, 0), v(0, 0, 20)]);
      network.settings.bendRoundness = roundness;
      const graph = graphOf(network);
      const buckets = newBuckets();
      buildRoadSegment(
        graph.edges[0], network, graph, new ProfileEvaluator(network, graph), buckets,
      );
      const gb = buckets.get('grass')!;
      let reach = 0;
      for (let i = 0; i < gb.positions.length; i += 3) {
        const x = gb.positions[i];
        const z = gb.positions[i + 2];
        if (x <= 0 || z >= 0) continue;
        reach = Math.max(reach, (x - z) / Math.SQRT2);
      }
      return reach;
    };
    expect(reachOf(0)).toBeCloseTo(reachOf(1), 2);
  });

  it('reports a bend the cross-section cannot follow', () => {
    // The geometry is right either way, but the road is built as a corner rather than as a curve —
    // mitred kerb, no pavement round the inside — and that is worth saying about a road somebody
    // drew as a curve. Reported as metres of offset past the radius of the bend, and where.
    expect(cornerAt(120).tight, 'a gentle curve').toBeNull();

    const tight = cornerAt(6).tight;
    expect(tight).not.toBeNull();
    expect(tight!.metres, 'a 1.7 m radius cannot carry a 10.3 m verge').toBeGreaterThan(3);

    // Where it points is the tightest step. On a road with approaches that is the bend, which is
    // the case a message is worth showing for.
    const withApproaches = networkWith([
      v(-60, 0, 0), v(-8, 0, 0), v(0, 0, 0), v(0, 0, 8), v(0, 0, 60),
    ]);
    const graph = graphOf(withApproaches);
    const segment = buildRoadSegment(
      graph.edges[0],
      withApproaches,
      graph,
      new ProfileEvaluator(withApproaches, graph),
      newBuckets(),
    )!;
    expect(segment.tight).not.toBeNull();
    expect(segment.tight!.u, 'points at the bend').toBeGreaterThan(0.4);
    expect(segment.tight!.u).toBeLessThan(0.7);
  });

  it('carries the tightest bend in the network up to the read-out', () => {
    // Per network rather than per edge, because that is what a read-out has room for: whichever
    // road bends hardest, named, so the message points somewhere.
    const builder = new RoadMeshBuilder({} as never);

    const gentle = networkWith([v(-200, 0, 0), v(0, 0, 40), v(200, 0, 0)]);
    expect(builder.rebuild(gentle).tight).toBeNull();

    const network = new RoadNetwork();
    network.addSpline([v(-200, 0, -60), v(-100, 0, -60), v(100, 0, -60)]);
    const bend = network.addSpline([v(-6, 0, 0), v(0, 0, 0), v(0, 0, 6)]);
    const stats = builder.rebuild(network);
    expect(stats.tight).not.toBeNull();
    expect(stats.tight!.splineId, 'names the road that bends').toBe(bend.id);
    expect(stats.tight!.metres).toBeGreaterThan(3);
  });

  it('still turns sharply while not folding', () => {
    // Guarding the test above against passing because the fixture is not actually sharp.
    const segment = cornerAt(15);
    let tightest = Infinity;
    for (let i = 1; i < segment.frames.length; i++) {
      const a = segment.frames[i - 1];
      const b = segment.frames[i];
      let turn = Math.abs(
        Math.atan2(b.tangent.z, b.tangent.x) - Math.atan2(a.tangent.z, a.tangent.x),
      );
      turn = Math.min(turn, Math.PI * 2 - turn);
      const ds = b.distance - a.distance;
      if (turn > 1e-6 && ds > 1e-6) tightest = Math.min(tightest, ds / turn);
    }
    expect(tightest).toBeLessThan(6);
  });
});

describe('a road with an underside', () => {
  /**
   * Closing the road off underneath, which is what a road that is not lying on the ground needs:
   * a bridge deck, a flyover, a road over a void in a level built around it. Without it the sweep
   * emits a surface with no thickness, and from below that is either invisible or inside out.
   */
  const slabbed = (depth: number, roundness = 1, points?: Vector3[]) => {
    const network = new RoadNetwork();
    const profile = makeProfile('deck', {
      underside: depth > 0,
      undersideDepth: depth,
      verge: false,
    });
    network.addProfile(profile);
    network.settings.bendRoundness = roundness;
    const spline = network.addSpline(
      points ?? [v(-60, 0, 0), v(-8, 0, 0), v(0, 0, 0), v(0, 0, 8), v(0, 0, 60)],
    );
    network.sectionList(spline.id).spans[0].profileId = profile.id;

    const graph = graphOf(network);
    const buckets = newBuckets();
    const segment = buildRoadSegment(
      graph.edges[0], network, graph, new ProfileEvaluator(network, graph), buckets,
    )!;
    return { segment, buckets };
  };

  /** Every concrete triangle, as three world points. */
  const concrete = (buckets: GeoBuckets): Vector3[][] => {
    const gb = buckets.get('concrete');
    if (!gb || gb.isEmpty) return [];
    const p = gb.positions;
    const idx = gb.triangles;
    const out: Vector3[][] = [];
    for (let t = 0; t < idx.length; t += 3) {
      out.push(
        [0, 1, 2].map((n) => new Vector3(p[idx[t + n] * 3], p[idx[t + n] * 3 + 1], p[idx[t + n] * 3 + 2])),
      );
    }
    return out;
  };

  it('faces every slab surface outward', () => {
    // Wound deliberately rather than by copying the loop that emits a road, because these three
    // ribbons face down and out where every other one faces up. Getting one backwards is invisible
    // from above and obvious from underneath, which is the worst way round for a mistake to be.
    const { segment, buckets } = slabbed(0.5);
    const { frames } = segment;

    let soffit = 0;
    let sides = 0;
    for (const tri of concrete(buckets)) {
      const normal = new Vector3()
        .subVectors(tri[1], tri[0])
        .cross(new Vector3().subVectors(tri[2], tri[0]));
      if (normal.lengthSq() < 1e-12) continue;
      normal.normalize();
      const at = new Vector3()
        .add(tri[0]).add(tri[1]).add(tri[2])
        .multiplyScalar(1 / 3);

      // The slab is the only concrete below the road: the footway and the kerb faces are all within
      // a few centimetres of zero, and the soffit is half a metre down.
      if (at.y > -0.2) continue;

      if (normal.y < -0.9) {
        soffit++;
        continue;
      }

      // A side, then: near vertical, and pointing away from the road rather than into it.
      expect(Math.abs(normal.y), `a slab side at ${at.x.toFixed(1)}, ${at.z.toFixed(1)} is not vertical`)
        .toBeLessThan(0.2);

      let nearest = frames[0];
      let best = Infinity;
      for (const frame of frames) {
        const d = Math.hypot(at.x - frame.position.x, at.z - frame.position.z);
        if (d < best) {
          best = d;
          nearest = frame;
        }
      }
      const lateral = (at.x - nearest.position.x) * nearest.right.x
        + (at.z - nearest.position.z) * nearest.right.z;
      const outward = normal.x * nearest.right.x + normal.z * nearest.right.z;
      expect(Math.sign(outward), `a slab side at lateral ${lateral.toFixed(1)} faces inward`)
        .toBe(Math.sign(lateral));
      sides++;
    }

    expect(soffit, 'no soffit was emitted').toBeGreaterThan(20);
    expect(sides, 'no slab sides were emitted').toBeGreaterThan(20);
  });

  it('is exactly as deep as it was asked to be', () => {
    // Constant thickness measured straight down from the edge it hangs from, so the number means the
    // one thing somebody setting it expects and the sides come out that tall.
    //
    // The edge is the outer edge of the footway, which on this profile is the *highest* concrete
    // there is: a footway falls toward the road, so its outer edge sits above the kerb top it meets.
    // Which is worth spelling out, because the first version of this test compared against the
    // lowest point instead and disagreed with the mesh by exactly that fall.
    for (const depth of [0.2, 0.5, 1.5]) {
      const plain = concrete(slabbed(0).buckets).flat();
      const slab = concrete(slabbed(depth).buckets).flat();
      const edge = Math.max(...plain.map((q) => q.y));
      const lowest = Math.min(...slab.map((q) => q.y));
      expect(lowest, `a ${depth} m slab`).toBeCloseTo(edge - depth, 6);

      // And the top of it is still exactly where it was: a slab is added under the road, not a road
      // rebuilt to make room for one.
      expect(Math.max(...slab.map((q) => q.y))).toBeCloseTo(edge, 6);
    }
  });

  it('emits nothing when it is switched off', () => {
    const plain = concrete(slabbed(0).buckets);
    expect(plain.every((tri) => tri.every((q) => q.y > -0.2))).toBe(true);
  });

  it('follows the corner the surface above it has', () => {
    // Hung from where the outermost paved slots ended up rather than from the section, so a slab
    // inherits a trimmed corner and a squared one. Measured on the squared corner, which moves the
    // outer edge 4.3 m: a soffit built from the profile instead would stay where the curve was.
    const reachOf = (roundness: number, below: boolean) => {
      const { buckets } = slabbed(0.5, roundness);
      let reach = 0;
      for (const tri of concrete(buckets)) {
        for (const q of tri) {
          if (below !== q.y < -0.2) continue;
          if (q.x <= 0 || q.z >= 0) continue;
          reach = Math.max(reach, (q.x - q.z) / Math.SQRT2);
        }
      }
      return reach;
    };

    // The top and the soffit agree, round and square, and the two differ from each other — or the
    // squaring did nothing and the agreement would be worth nothing.
    expect(reachOf(1, true)).toBeCloseTo(reachOf(1, false), 3);
    expect(reachOf(0, true)).toBeCloseTo(reachOf(0, false), 3);
    expect(reachOf(0, true)).toBeGreaterThan(reachOf(1, true) + 1);
  });
});

describe('a feature that stops halfway along a road', () => {
  /**
   * Splitting a road, giving one half its own cross-section and turning its verge off. What
   * happened instead was grass down the whole road — "it adds the verge mesh for both road
   * segments" — and, with the halves the other way round, no grass anywhere.
   *
   * An absent feature is normally a *collapsed* strip: the vertices coincide, the sweep notices
   * and emits nothing, and blending two sections stays a per-vertex lerp. The verge cannot be
   * expressed that way, because its outer vertex sits on the ground rather than at a height above
   * the road — narrowing it to nothing stands the skirt up as a vertical curtain instead of
   * removing it. So turning a verge off drops its strips, two sections of one road can disagree
   * about which strips exist, and the sweep was reading that list once from the first frame.
   */
  const sweepHalves = (first: boolean, second: boolean, pick?: (i: number, n: number) => boolean) => {
    const spline = new RoadSpline('road0', 'road0');
    spline.points = [v(-70, 0, 0), v(0, 0, 0), v(70, 0, 0)].map((p) => new ControlPoint(p));
    spline.rebuild();

    const res = { maxSegmentLength: 4, maxAngleDeg: 4 };
    const samples = sampleSpline(spline, res, { uStart: 0, uEnd: 1 });
    const frames = framesFor(spline, samples, 0);

    const a = buildCrossSection(makeProfile('first', { verge: first }));
    const b = buildCrossSection(makeProfile('second', { verge: second }));
    const sections = samples.map((u, i) =>
      (pick ? pick(i, samples.length) : u < 0.5) ? a : b,
    );

    const buckets = newBuckets();
    sweep(frames, sections, buckets, { groundY: 0 });
    return buckets;
  };

  /** How far along x the grass reaches, either way from the boundary at x = 0. */
  const grassSpan = (buckets: GeoBuckets) => {
    const gb = buckets.get('grass');
    if (!gb || gb.vertexCount === 0) return null;
    let low = Infinity;
    let high = -Infinity;
    for (let i = 0; i < gb.positions.length; i += 3) {
      low = Math.min(low, gb.positions[i]);
      high = Math.max(high, gb.positions[i]);
    }
    return { low, high };
  };

  it('does not grass the half that refused a verge', () => {
    const span = grassSpan(sweepHalves(true, false));
    expect(span).not.toBeNull();
    expect(span!.low).toBeLessThan(-63);
    expect(span!.high).toBeLessThan(1);
  });

  it('builds a verge that starts halfway rather than skipping it', () => {
    // The same bug the other way round, and the half of it nobody reports because a missing
    // thing is quieter than an extra one.
    const span = grassSpan(sweepHalves(false, true));
    expect(span).not.toBeNull();
    expect(span!.high).toBeGreaterThan(63);
    expect(span!.low).toBeGreaterThan(-1);
  });

  it('leaves no grass at all when neither half wants a verge', () => {
    expect(grassSpan(sweepHalves(false, false))).toBeNull();
  });

  it('emits nothing for a stretch only one frame long', () => {
    // Reachable with a section short enough to hold a single sample. One frame is a line: it
    // makes no quads, so emitting it would leave a pair of vertices belonging to no triangle,
    // carried through every bake from then on.
    expect(grassSpan(sweepHalves(true, false, (i, n) => i === Math.floor(n / 2)))).toBeNull();
  });
});

describe('paint through a section transition', () => {
  /**
   * Splitting a road and widening one half, which is what somebody does the first afternoon
   * they use this and is how the bug arrived: "some of the white lines at the edge of the road
   * stopped following the road and continues straight".
   *
   * They were right, and the reason is that a run of paint used to take its lateral offsets from
   * the profile the run *starts* in. A run only splits where the profile id changes, and inside a
   * transition the id has already changed while the surface is still lerping across — so the edge
   * line stepped straight out to the wide offset on the first frame and then held that offset for
   * the whole taper, while the kerb it is supposed to trace curved out to meet it.
   *
   * The differential corpus cannot see this on its own. It pins that the two ports agree, and they
   * agreed all the way through being wrong. What is asserted here is the relation the corpus has no
   * opinion about: how far the paint sits from the kerb, measured the length of the taper.
   */
  const widened = (laneWidth: number) => {
    const network = new RoadNetwork();
    const wide = makeProfile('wide', { laneWidth });
    network.addProfile(wide);

    const spline = network.addSpline([v(-70, 0, 0), v(70, 0, 0)]);
    const list = network.sectionList(spline.id);
    const created = list.splitAt(0.5);
    expect(created).not.toBeNull();
    created!.profileId = wide.id;
    created!.transition = 30;

    return { evaluator: new ProfileEvaluator(network, graphOf(network)), id: spline.id };
  };

  /** The outermost painted offset at u, and the carriageway edge it is meant to follow. */
  const at = (evaluator: ProfileEvaluator, id: string, u: number) => ({
    paint: Math.max(...evaluator.markingsAt(id, u).map((m) => m.lateral)),
    edge: evaluator.crossSectionAt(id, u).carriagewayRight,
  });

  it('keeps the edge line the same distance from the kerb all the way through a widening', () => {
    const { evaluator, id } = widened(7);
    const start = at(evaluator, id, 0.5);
    const inset = start.edge - start.paint;
    expect(inset).toBeGreaterThan(0);

    for (let u = 0.5; u <= 0.65; u += 0.005) {
      const here = at(evaluator, id, u);
      expect(here.edge - here.paint).toBeCloseTo(inset, 2);
    }
  });

  it('really is widening while it does so', () => {
    // Guarding the test above against passing for the wrong reason: an edge that never moved
    // would hold any inset perfectly.
    const { evaluator, id } = widened(7);
    expect(at(evaluator, id, 0.65).edge - at(evaluator, id, 0.5).edge).toBeGreaterThan(2.5);
  });

  it('does not step at the boundary', () => {
    // Stated on its own because a step is what somebody sees. These two samples, a hair either
    // side of the split, used to differ by three and a half metres.
    const { evaluator, id } = widened(7);
    expect(at(evaluator, id, 0.5001).paint - at(evaluator, id, 0.4999).paint).toBeCloseTo(0, 2);
  });

  it('tapers the other way on a narrowing', () => {
    // The same boundary run backwards, so a blend reading its ends the wrong way round shows up
    // here and nowhere else — it would hold the inset on the widening by symmetry.
    const { evaluator, id } = widened(1.8);
    const start = at(evaluator, id, 0.5);
    const inset = start.edge - start.paint;
    expect(at(evaluator, id, 0.65).edge).toBeLessThan(start.edge - 0.5);

    for (let u = 0.5; u <= 0.65; u += 0.005) {
      const here = at(evaluator, id, u);
      expect(here.edge - here.paint).toBeCloseTo(inset, 2);
    }
  });

  it('still steps when the lane count changes', () => {
    // The case with no continuous answer, asserted so the blend is not quietly widened to cover
    // it later. Two lines cannot be lerped into four: the count changes, so the paint changes
    // with it, and `buildEdgeMarkings` splits its runs there precisely so the arrays line up.
    const network = new RoadNetwork();
    const three = makeProfile('three each way', { lanesLeft: 3, lanesRight: 3 });
    network.addProfile(three);
    const spline = network.addSpline([v(-70, 0, 0), v(70, 0, 0)]);
    const created = network.sectionList(spline.id).splitAt(0.5)!;
    created.profileId = three.id;
    created.transition = 30;

    const evaluator = new ProfileEvaluator(network, graphOf(network));
    expect(evaluator.markingsAt(spline.id, 0.4999).length)
      .not.toBe(evaluator.markingsAt(spline.id, 0.5001).length);

    // And what it gives inside the transition is the new profile's own answer, unblended — the
    // only length that fits the run starting there.
    expect(evaluator.markingsAt(spline.id, 0.55).length)
      .toBe(evaluator.markingsFor(three.id).length);
  });
});

describe('overlapping turn pockets', () => {
  /**
   * Two junctions closer together than a pocket is long. Both of their pockets in
   * the same direction of travel land on the same stretch of the same road, on the
   * same side — the case `flaresAt` used to assume could not happen.
   */
  const closeJunctions = (): RoadNetwork =>
    networkWith(
      [v(-60, 1.5, 0), v(60, 1.5, 0)],
      [v(-14, 0, -40), v(-14, 0, 40)],
      [v(14, 3, -40), v(14, 3, 40)],
    );

  /**
   * Two pockets on one side of one stretch, handed to the evaluator directly.
   *
   * Built rather than derived from a graph, and that is the point. The only
   * network that ever produced this was two junctions whose trims overlapped so
   * hard that the edge between them was dropped, leaving `clampPockets` with no
   * edge to clamp into and both pockets at full length over the same metres —
   * which was a bug, and `shareCrowdedRoad` has since fixed it. The rule under
   * test is not about that bug: it says what two flares on one side of one place
   * *mean*, which is one lane wanted by two nodes rather than two lanes. Asserted
   * against a pocket source so it stays asserted whether or not any network can
   * currently build one.
   */
  const twoOnTheLeft = (): PocketSource => {
    const pocket = (gateU: number, farU: number): ArmPocket => ({
      side: 'left',
      gateU,
      fullU: gateU + (farU - gateU) * 0.55,
      farU,
    });
    return { pocketsOn: (id) => (id === 'spine' ? [pocket(0.6, 0.2), pocket(0.4, 0.8)] : []) };
  };

  const spineOnly = (): RoadNetwork => {
    const network = new RoadNetwork();
    network.addSpline([v(-100, 0, 0), v(100, 0, 0)]);
    return network;
  };

  it('never reports two flares on one side, however many pockets reach a point', () => {
    const network = spineOnly();
    const spine = [...network.splines.keys()][0];
    const pockets = twoOnTheLeft();
    const evaluator = new ProfileEvaluator(network, {
      pocketsOn: (id) => pockets.pocketsOn(id === spine ? 'spine' : id),
    });

    let sawOverlap = false;
    for (let i = 0; i <= 400; i++) {
      const u = i / 400;
      const flares = evaluator.flaresAt(spine, u);
      const sides = flares.map((f) => f.side);
      expect(new Set(sides).size).toBe(sides.length);

      // And the point really is inside two pockets, or this test proves nothing.
      const reaching = pockets
        .pocketsOn('spine')
        .filter((p) => u >= Math.min(p.gateU, p.farU) && u <= Math.max(p.gateU, p.farU));
      if (reaching.length > 1) sawOverlap = true;
    }
    expect(sawOverlap).toBe(true);
  });

  it('widens by the greater demand rather than by the sum', () => {
    const network = spineOnly();
    const spine = [...network.splines.keys()][0];
    const pockets = twoOnTheLeft();
    const evaluator = new ProfileEvaluator(network, {
      pocketsOn: (id) => pockets.pocketsOn(id === spine ? 'spine' : id),
    });

    const inside = [...Array(401).keys()]
      .map((i) => i / 400)
      .filter(
        (u) =>
          pockets
            .pocketsOn('spine')
            .filter((p) => u >= Math.min(p.gateU, p.farU) && u <= Math.max(p.gateU, p.farU))
            .length > 1,
      );
    expect(inside.length).toBeGreaterThan(0);

    for (const u of inside) {
      const flares = evaluator.flaresAt(spine, u);
      expect(flares).toHaveLength(1);
      expect(flares[0].amount).toBeLessThanOrEqual(1);
    }
  });

  it('paints the overlap instead of throwing on it', () => {
    // The marking count is a function of the whole-lane count, so a summed flare
    // could cross an integer part way along a run whose key said it could not —
    // and `stripeRun` then indexed past the end of a marking list.
    const { buckets } = buildAll(closeJunctions());
    expect(buckets.get('paintWhite')?.isEmpty ?? true).toBe(false);
  });
});

describe('the demo network', () => {
  it('produces the junction mix it is designed to demonstrate', () => {
    const network = new RoadNetwork();
    buildDemoScene(network);
    const styles = realJunctions(graphOf(network))
      .map((j) => j.style)
      .sort();

    // Three crossroads: the signalised one at the origin, the node the demo
    // asks to be built as a roundabout — an ordinary cross until that setting
    // is applied — and the pair of single-lane streets in the north-west.
    expect(styles).toEqual(['cross', 'cross', 'cross', 'tee', 'tee', 'wye']);
  });

  it('names a node for the roundabout that the graph actually produces', () => {
    const network = new RoadNetwork();
    const { roundabouts } = buildDemoScene(network);
    expect(roundabouts).toHaveLength(1);

    const graph = graphOf(network);
    const keys = graph.junctions.map((j) => graph.keyFor(j.id));
    // A stale key would silently leave the demo without its roundabout.
    expect(keys).toContain(roundabouts[0]);
  });

  it('keeps the overpass free of junctions', () => {
    const network = new RoadNetwork();
    buildDemoScene(network);
    const graph = graphOf(network);

    const bridge = [...network.splines.values()].find((s) => s.name === 'Overpass')!;
    const onBridge = realJunctions(graph).filter((j) =>
      j.arms.some((a) => a.splineId === bridge.id),
    );
    expect(onBridge).toHaveLength(0);
  });

  it('picks a different control for each kind of junction the demo has', () => {
    // One of each, which is the whole reason the demo is shaped the way it is:
    // a wide crossroads gets signals, two single-lane streets crossing get an
    // all-way stop, and a minor three-way gives way.
    //
    // Ranked rather than thresholded, because by the time anyone can read it
    // `arm.lanes` counts the turn pocket the junction flared onto the approach,
    // so even the narrowest crossroads here reports three lanes an arm. The
    // control was decided before that, off the roads themselves.
    const network = new RoadNetwork();
    buildDemoScene(network);
    const junctions = realJunctions(graphOf(network));
    const widest = (j: (typeof junctions)[number]) => Math.max(...j.arms.map((a) => a.lanes));

    const crosses = junctions.filter((j) => j.style === 'cross').sort((a, b) => widest(a) - widest(b));
    expect(crosses.length).toBeGreaterThan(1);
    const wye = junctions.find((j) => j.style === 'wye')!;

    expect(crosses[crosses.length - 1].control, 'widest crossroads').toBe('signals');
    expect(crosses[0].control, 'narrowest crossroads').toBe('stop');
    expect(wye.control).toBe('yield');
  });

  it('generates every edge with a forward range', () => {
    const network = new RoadNetwork();
    buildDemoScene(network);
    const graph = graphOf(network);
    expect(graph.edges.length).toBeGreaterThan(8);
    for (const edge of graph.edges) {
      expect(edge.meshUEnd).toBeGreaterThan(edge.meshUStart);
    }
  });

  it('round-trips through JSON unchanged', () => {
    const network = new RoadNetwork();
    buildDemoScene(network);
    const before = JSON.stringify(network.toJSON());

    const restored = new RoadNetwork();
    restored.loadJSON(JSON.parse(before));

    expect(JSON.stringify(restored.toJSON())).toBe(before);
    // And the reloaded document must still derive the same graph.
    expect(realJunctions(graphOf(restored)).map((j) => j.style).sort()).toEqual(
      realJunctions(graphOf(network)).map((j) => j.style).sort(),
    );
  });
});

describe('junction footways', () => {
  /**
   * Is there surface of this material at this ground position?
   *
   * Coverage, not vertex proximity, is the right question here: the reported
   * bug was a *hole* in the pavement, and a straight kerb bridge has vertices
   * only at its two ends, so counting nearby vertices would miss it entirely.
   */
  const covers = (
    network: RoadNetwork,
    material: 'concrete' | 'grass' | 'asphalt',
    x: number,
    z: number,
  ): boolean => {
    const gb = buildAll(network).buckets.get(material);
    if (!gb) return false;
    const idx = gb.triangles;
    const p = gb.positions;
    const at = (i: number) => ({ x: p[i * 3], z: p[i * 3 + 2] });

    for (let t = 0; t < idx.length; t += 3) {
      const a = at(idx[t]);
      const b = at(idx[t + 1]);
      const c = at(idx[t + 2]);
      const d1 = (x - b.x) * (a.z - b.z) - (a.x - b.x) * (z - b.z);
      const d2 = (x - c.x) * (b.z - c.z) - (b.x - c.x) * (z - c.z);
      const d3 = (x - a.x) * (c.z - a.z) - (c.x - a.x) * (z - a.z);
      const neg = d1 < 0 || d2 < 0 || d3 < 0;
      const pos = d1 > 0 || d2 > 0 || d3 > 0;
      if (!(neg && pos)) return true;
    }
    return false;
  };

  /** Through road east-west at z=0, side road arriving from +Z. */
  const teeNetwork = () =>
    networkWith(
      [v(-90, 0, 0), v(0, 0, 0), v(90, 0, 0)],
      [v(0, 0, 90), v(0, 0, 45), v(0, 0, 0)],
    );

  it('carries the footway across the through side of a tee', () => {
    const network = teeNetwork();
    const junction = realJunctions(graphOf(network))[0];
    expect(junction.style).toBe('tee');

    // The far side from the side road has no corner — the two through arms face
    // each other with parallel edges — so it is exactly the side that came out
    // bare when the footway was driven off the corner list alone.
    // Probe midway along the span itself rather than at a fixed offset from the
    // node. Each approach now flares its own half of the road, so the two gates
    // on this side sit at different widths and the kerb runs diagonally between
    // them — a probe measured off one arm's half-width misses it.
    const east = junction.arms.find((a) => a.heading.x > 0.5)!;
    const west = junction.arms.find((a) => a.heading.x < -0.5)!;
    const mid = {
      x: (east.gateLeft.x + west.gateRight.x) / 2,
      z: (east.gateLeft.z + west.gateRight.z) / 2,
    };
    expect(covers(network, 'concrete', mid.x, mid.z - 1.15)).toBe(true);
  });

  it('leaves the through side bare when that road has no footway', () => {
    const network = new RoadNetwork();
    const rural = makeProfile('rural', { sidewalkLeft: false, sidewalkRight: false });
    network.addProfile(rural);
    const through = network.addSpline([v(-90, 0, 0), v(0, 0, 0), v(90, 0, 0)]);
    network.sectionList(through.id).spans[0].profileId = rural.id;
    network.addSpline([v(0, 0, 90), v(0, 0, 45), v(0, 0, 0)]);

    const junction = realJunctions(graphOf(network))[0];
    const arm = junction.arms.find((a) => a.heading.x > 0.5)!;
    expect(covers(network, 'concrete', 0, -(arm.carRight + 1.2))).toBe(false);
  });

  it('tapers footway width between roads instead of clamping to the narrower', () => {
    // A wide boulevard meeting a narrow street. At the boulevard's own gate the
    // corner must still be its full 3.5 m, not shrink to the street's 1.5 m.
    const network = new RoadNetwork();
    const wide = makeProfile('wide', { lanesLeft: 2, lanesRight: 2, sidewalkWidth: 3.5 });
    const narrow = makeProfile('narrow', { sidewalkWidth: 1.5 });
    network.addProfile(wide);
    network.addProfile(narrow);

    const main = network.addSpline([v(-90, 0, 0), v(0, 0, 0), v(90, 0, 0)]);
    network.sectionList(main.id).spans[0].profileId = wide.id;
    const side = network.addSpline([v(0, 0, 90), v(0, 0, 45), v(0, 0, 0)]);
    network.sectionList(side.id).spans[0].profileId = narrow.id;

    const junction = realJunctions(graphOf(network))[0];
    const arm = junction.arms.find((a) => a.splineId === main.id && a.heading.x > 0.5)!;

    // Just inside the boulevard's gate, on the side road's side of the junction.
    const x = arm.trim - 0.3;
    const nearKerb = arm.carRight + 0.4;
    const nearOuter = arm.carRight + 0.3 + 3.0;
    expect(covers(network, 'concrete', x, nearKerb)).toBe(true);
    // Clamping to min() would have stopped the pavement ~2 m short of this.
    expect(covers(network, 'concrete', x, nearOuter)).toBe(true);
  });

  it('joins the corner footway to the straight road without a step', () => {
    // Footway must be continuous across the gate: covered by the road sweep
    // just outside it and by the corner return just inside.
    const network = networkWith(
      [v(-80, 0, 0), v(0, 0, 0), v(80, 0, 0)],
      [v(0, 0, -80), v(0, 0, 0), v(0, 0, 80)],
    );
    const junction = realJunctions(graphOf(network))[0];
    const arm = junction.arms.find((a) => a.heading.x > 0.9)!;
    const profile = network.profileAt(arm.splineId, arm.u);

    // Just inside the footway's outer edge. This arm's right-hand side is +Z.
    const outer = arm.carRight + profile.curbWidth + profile.sidewalkWidth - 0.05;

    // Covered on the straight road just outside the gate...
    expect(covers(network, 'concrete', arm.trim + 0.6, outer)).toBe(true);
    // ...and still covered just inside it, by the corner return.
    expect(covers(network, 'concrete', arm.trim - 0.6, outer)).toBe(true);
  });

  it('never lets a corner verge fold across the carriageway', () => {
    // Offsetting a kerb inward is only safe while the distance stays under the
    // local radius. A 6 m corner with a 0.3 m kerb, 3 m footway and 4 m verge
    // asks for 7.3 m, and past the radius the ring inverts — the grass turns
    // inside out and spikes straight over the road and its crossings.
    const network = new RoadNetwork();
    const wide = makeProfile('wide verge', {
      lanesLeft: 2,
      lanesRight: 2,
      sidewalkWidth: 3,
      vergeWidth: 4,
    });
    network.addProfile(wide);
    for (const points of [
      [v(-90, 0, 0), v(0, 0, 0), v(90, 0, 0)],
      [v(0, 0, -90), v(0, 0, 0), v(0, 0, 90)],
    ]) {
      const s = network.addSpline(points);
      network.sectionList(s.id).spans[0].profileId = wide.id;
    }

    const junction = realJunctions(graphOf(network))[0];
    expect(junction.arms).toHaveLength(4);

    // Sample a grid across the whole paved area. No grass may reach any of it.
    const reach = Math.max(...junction.arms.map((a) => a.trim));
    for (let x = -reach; x <= reach; x += reach / 6) {
      for (let z = -reach; z <= reach; z += reach / 6) {
        const arm = junction.arms.find((a) => a.heading.x > 0.9)!;
        // Only test points genuinely on the carriageway, not out in the block.
        if (Math.abs(x) > arm.carRight && Math.abs(z) > arm.carRight) continue;
        expect(covers(network, 'grass', x, z)).toBe(false);
      }
    }
  });

  it('brings the road surface flat into the junction so the footway does not step', () => {
    const network = teeNetwork();
    const graph = graphOf(network);
    const junction = realJunctions(graph)[0];

    const buckets = newBuckets();
    const evaluator = new ProfileEvaluator(network, graph);
    const edge = graph.edges.find((e) => e.startJunctionId || e.endJunctionId)!;
    const segment = buildRoadSegment(edge, network, graph, evaluator, buckets)!;

    const atJunction = edge.startJunctionId ? segment.sections[0] : segment.sections.at(-1)!;
    const midway = segment.sections[Math.floor(segment.sections.length / 2)];

    // Flat where it meets the apron...
    expect(Math.abs(Math.min(...atJunction.verts.map((x) => x.h)))).toBeLessThan(0.01);
    // ...but still cambered out on the open road.
    expect(Math.abs(Math.min(...midway.verts.map((x) => x.h)))).toBeGreaterThan(0.02);
    expect(junction.y).toBeCloseTo(0, 5);
  });
});
