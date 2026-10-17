import { describe, expect, it, vi } from 'vitest';

// SWING: these run beside every other workstream's tests on a shared machine, where the long
// simulations here can take several times their unloaded 1–4 s; the default 5 s timeout made them flaky.
vi.setConfig({ testTimeout: 60_000 });
import { Vector3 } from 'three';
import { RoadNetwork } from '../../../src/vendor/roads/model/RoadNetwork';
import {
  makeProfile,
  ROAD_SLOT_COUNT,
  ROAD_SLOT_START,
  type Profile,
} from '../../../src/vendor/roads/model/Profile';
import { buildDemoScene } from '../../../src/vendor/roads/demo/scene';
import {
  auditPaving,
  buildNetworkMesh,
  clearance,
  describeFindings,
  PavingIndex,
  SAMPLE,
  WIDEST_SEAM,
} from './audit';
import { bakeOf, lanesOf, networkWith, realJunctions, v } from './helpers';
import { NetworkGraph } from '../../../src/vendor/roads/graph/NetworkGraph';
import { ProfileEvaluator } from '../../../src/vendor/roads/mesh/ProfileEvaluator';
import { buildRoadSegment, type SegmentResult } from '../../../src/vendor/roads/mesh/RoadSegmentBuilder';
import { buildJunction } from '../../../src/vendor/roads/mesh/JunctionBuilder';
import { buildLinks } from '../../../src/vendor/roads/mesh/LinkBuilder';
import { newBuckets, type GeoBuckets } from '../../../src/vendor/roads/mesh/GeoBuilder';
import { pathLength, samplePath } from '../../../src/vendor/roads/lanenet/LaneNetwork';

/**
 * A matrix of layouts chosen to stress the places seams have actually failed.
 *
 * The bugs that reached a screenshot all survived the unit tests because those
 * tests used straight splines through the origin — the one case where a
 * straight-line approximation of a curved road happens to be exact. Every
 * layout here is therefore off-axis, curved, asymmetric, or mismatched in width.
 */

function withProfiles(
  splines: { points: Vector3[]; profile?: Partial<Profile> }[],
): RoadNetwork {
  const network = new RoadNetwork();
  for (const entry of splines) {
    const spline = network.addSpline(entry.points);
    if (entry.profile) {
      const profile = makeProfile(`p${spline.id}`, entry.profile);
      network.addProfile(profile);
      network.sectionList(spline.id).spans[0].profileId = profile.id;
    }
  }
  return network;
}

const CASES: { name: string; build: () => RoadNetwork }[] = [
  {
    name: 'straight crossroads',
    build: () =>
      withProfiles([
        { points: [v(-90, 0, 0), v(0, 0, 0), v(90, 0, 0)] },
        { points: [v(0, 0, -90), v(0, 0, 0), v(0, 0, 90)] },
      ]),
  },
  {
    name: 'crossroads on a bend',
    build: () =>
      withProfiles([
        { points: [v(-120, 0, 26), v(-55, 0, 4), v(0, 0, 0), v(60, 0, -10), v(125, 0, -6)] },
        { points: [v(0, 0, -110), v(0, 0, -45), v(0, 0, 0), v(4, 0, 50), v(14, 0, 110)] },
      ]),
  },
  {
    name: 'tee with mismatched footway widths',
    build: () =>
      withProfiles([
        {
          points: [v(-90, 0, 3), v(0, 0, 0), v(90, 0, -4)],
          profile: { lanesLeft: 2, lanesRight: 2, sidewalkWidth: 3.5 },
        },
        { points: [v(2, 0, 88), v(0, 0, 44), v(0, 0, 0)], profile: { sidewalkWidth: 1.5 } },
      ]),
  },
  {
    name: 'tee onto a road with no footway',
    build: () =>
      withProfiles([
        {
          points: [v(-90, 0, 5), v(0, 0, 0), v(90, 0, -5)],
          profile: { sidewalkLeft: false, sidewalkRight: false },
        },
        { points: [v(0, 0, 88), v(0, 0, 44), v(0, 0, 0)] },
      ]),
  },
  {
    name: 'acute wye',
    build: () =>
      withProfiles([
        { points: [v(0, 0, 0), v(-3, 0, -42), v(-8, 0, -85)] },
        { points: [v(0, 0, 0), v(-16, 0, 44), v(-34, 0, 90)] },
        { points: [v(0, 0, 0), v(15, 0, 45), v(32, 0, 92)] },
      ]),
  },
  {
    name: 'skewed five-way',
    build: () =>
      withProfiles([
        { points: [v(-90, 0, 0), v(0, 0, 0), v(88, 0, 6)] },
        { points: [v(0, 0, -92), v(0, 0, 0), v(6, 0, 90)] },
        { points: [v(0, 0, 0), v(56, 0, -58), v(96, 0, -96)] },
      ]),
  },
  {
    name: 'tight corner with a wide verge',
    build: () =>
      withProfiles([
        {
          points: [v(-90, 0, 4), v(0, 0, 0), v(90, 0, -4)],
          profile: { lanesLeft: 2, lanesRight: 2, sidewalkWidth: 3, vergeWidth: 9 },
        },
        {
          points: [v(-4, 0, -90), v(0, 0, 0), v(4, 0, 90)],
          profile: { lanesLeft: 2, lanesRight: 2, sidewalkWidth: 3, vergeWidth: 9 },
        },
      ]),
  },
  {
    name: 'divided boulevard meeting a lane',
    build: () =>
      withProfiles([
        {
          points: [v(-95, 0, 8), v(0, 0, 0), v(95, 0, -8)],
          profile: { lanesLeft: 2, lanesRight: 2, medianWidth: 4, sidewalkWidth: 3 },
        },
        {
          points: [v(0, 0, 92), v(-2, 0, 44), v(0, 0, 0)],
          profile: { laneWidth: 3, shoulderWidth: 1, sidewalkWidth: 1.6 },
        },
      ]),
  },
  {
    name: 'two junctions close together',
    build: () =>
      withProfiles([
        { points: [v(-120, 0, 6), v(0, 0, 0), v(120, 0, -6)] },
        { points: [v(-45, 0, 80), v(-44, 0, 40), v(-44, 0, 1)] },
        { points: [v(46, 0, 80), v(45, 0, 40), v(44, 0, -2)] },
      ]),
  },
  {
    name: 'self-crossing loop',
    build: () =>
      withProfiles([
        {
          points: [
            v(0, 0, 0),
            v(70, 0, 12),
            v(84, 0, 70),
            v(24, 0, 84),
            v(16, 0, 24),
            v(70, 0, -8),
          ],
        },
      ]),
  },
];

describe('paving has no seams', () => {
  for (const testCase of CASES) {
    it(testCase.name, () => {
      const findings = auditPaving(testCase.build());
      expect(findings, `\n  ${describeFindings(findings)}\n`).toEqual([]);
    });
  }

  // Every one of these layouts again, but with each node built as a roundabout.
  // A roundabout has the most seams of any node — two per approach where the
  // entry kerbs meet the ring, plus the island — so running the whole matrix
  // through it costs little and covers the case that has broken most often.
  for (const testCase of CASES) {
    it(`${testCase.name}, as roundabouts`, () => {
      const findings = auditPaving(testCase.build(), {
        roundabout: (j) => j.arms.length >= 3,
      });
      expect(findings, `\n  ${describeFindings(findings)}\n`).toEqual([]);
    });
  }

  it('the demo network', () => {
    const network = new RoadNetwork();
    buildDemoScene(network);
    const findings = auditPaving(network);
    expect(findings, `\n  ${describeFindings(findings)}\n`).toEqual([]);
  });

  it('the demo network with the crossroads as a roundabout', () => {
    const network = new RoadNetwork();
    buildDemoScene(network);
    const findings = auditPaving(network, {
      roundabout: (j) => j.arms.length === 4,
    });
    expect(findings, `\n  ${describeFindings(findings)}\n`).toEqual([]);
  });

  it('survives a roundabout radius sweep', () => {
    // The island is a hole cut from the apron and the outer edge sets where
    // every entry kerb lands, so pushing either to its limit is a different
    // geometric regime from the sizes the automatic rule ever picks.
    const sizes = [
      { island: 1.5 },
      { island: 40 },
      { outer: 45 },
      { outer: 45, island: 4 },
      { outer: 8, island: 30 },
    ];
    for (const roundaboutSize of sizes) {
      const network = new RoadNetwork();
      buildDemoScene(network);
      const findings = auditPaving(network, {
        roundabout: (j) => j.arms.length >= 3,
        roundaboutSize,
      });
      expect(
        findings,
        `at ${JSON.stringify(roundaboutSize)}:\n  ${describeFindings(findings)}\n`,
      ).toEqual([]);
    }
  });

  it('survives a resolution sweep', () => {
    // Junction seams are computed independently of the sampling rate, so
    // changing resolution must not open one.
    for (const maxSegmentLength of [1, 4, 12]) {
      const network = new RoadNetwork();
      buildDemoScene(network);
      network.updateSettings({
        resolution: { maxSegmentLength, maxAngleDeg: 4 },
      });
      const findings = auditPaving(network);
      expect(findings, `at ${maxSegmentLength} m:\n  ${describeFindings(findings)}\n`).toEqual([]);
    }
  });

  it('survives a corner-radius sweep', () => {
    for (const cornerRadius of [2, 6, 14]) {
      const network = new RoadNetwork();
      buildDemoScene(network);
      network.updateSettings({
        junction: { ...network.settings.junction, cornerRadius },
      });
      const findings = auditPaving(network);
      expect(findings, `at r=${cornerRadius} m:\n  ${describeFindings(findings)}\n`).toEqual([]);
    }
  });
});

// ---------------------------------------------------------------------------

/**
 * Two roads that meet end to end.
 *
 * Not a junction — both roads stop there, so there is nothing to cross and no
 * apron to pave. What there is instead is a short stretch of road between the
 * two ends, and the whole point of it is that you cannot tell it is there: the
 * carriageway, the kerbs and the footways carry straight across.
 *
 * The graph has joined ends this close since intersection detection was
 * written; the tarmac had not. A pair of ends a metre apart formed a node,
 * linked their lanes and ran their pavements past each other while leaving a
 * metre of grass between them for the traffic to drive over.
 */
function meeting(gap: number, angle = 0, drawn: Drawn = 'both outward'): RoadNetwork {
  const a = (angle * Math.PI) / 180;
  const first = [v(-120, 0, 0), v(-60, 0, 0), v(-gap / 2, 0, 0)];
  const second = [
    v(gap / 2, 0, 0),
    v(gap / 2 + 60 * Math.cos(a), 0, 60 * Math.sin(a)),
    v(gap / 2 + 120 * Math.cos(a), 0, 120 * Math.sin(a)),
  ];
  return networkWith(
    drawn === 'first reversed' || drawn === 'both reversed' ? first.reverse() : first,
    drawn === 'second reversed' || drawn === 'both reversed' ? second.reverse() : second,
  );
}

/**
 * The same physical road either side of the join, one lane one way and three the other.
 *
 * Each road drawn backwards gets its profile swapped to match, so all four combinations describe
 * one road rather than a three-lane side meeting a one-lane one.
 */
function lopsided(drawn: Drawn): RoadNetwork {
  const network = meeting(1.2, 0, drawn);
  const wide = makeProfile('wide-right', { lanesLeft: 1, lanesRight: 3 });
  const flipped = makeProfile('wide-left', { lanesLeft: 3, lanesRight: 1 });
  network.addProfile(wide);
  network.addProfile(flipped);
  const splines = [...network.splines.values()];
  const back = [
    drawn === 'first reversed' || drawn === 'both reversed',
    drawn === 'second reversed' || drawn === 'both reversed',
  ];
  splines.forEach((spline, i) => {
    network.sectionList(spline.id).spans[0].profileId = back[i] ? flipped.id : wide.id;
  });
  return network;
}

/**
 * Which way each road was drawn.
 *
 * It decides both of the things the link has to read off the geometry rather
 * than assume — which end of each ring meets which, and which way round the
 * quads wind — so every case has to be covered or half the code is never run.
 */
type Drawn = 'both outward' | 'first reversed' | 'second reversed' | 'both reversed';
const DRAWN: Drawn[] = ['both outward', 'first reversed', 'second reversed', 'both reversed'];

/** Bare ground inside a box across the join, in square metres. */
function bareAcross(network: RoadNetwork, gap: number, halfWidth: number): number {
  const { buckets } = buildNetworkMesh(network, {});
  const index = new PavingIndex(buckets);
  const STEP = 0.05;
  let bare = 0;
  for (let x = -gap / 2; x <= gap / 2; x += STEP) {
    for (let z = -halfWidth; z <= halfWidth; z += STEP) {
      if (!index.covered(x, z)) bare += STEP * STEP;
    }
  }
  return bare;
}

/** Surface area whose plan-view winding is inverted, near the join. */
function invertedArea(network: RoadNetwork): number {
  const { buckets } = buildNetworkMesh(network, {});
  let area = 0;
  for (const key of ['asphalt', 'concrete', 'grass'] as const) {
    const gb = buckets.get(key);
    if (!gb) continue;
    const idx = gb.triangles;
    const p = gb.positions;
    for (let t = 0; t < idx.length; t += 3) {
      const a = idx[t] * 3;
      const b = idx[t + 1] * 3;
      const c = idx[t + 2] * 3;
      if (Math.hypot((p[a] + p[b] + p[c]) / 3, (p[a + 2] + p[b + 2] + p[c + 2]) / 3) > 16) continue;
      // The whole network is wound one way; anything the other way is a face
      // looking into the ground.
      const cross = (p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[c] - p[a]) * (p[b + 2] - p[a + 2]);
      if (cross > 1e-9) area += cross / 2;
    }
  }
  return area;
}

/**
 * The laterals of the unbroken lines on a road, well back from any join.
 *
 * Solid only: a dashed line is absent from most of its length by design, so it
 * is found by *not* being at every sample over more than one dash period.
 */
function solidLines(index: PavingIndex): number[] {
  const at = (x: number): number[] => {
    const found: number[] = [];
    for (let z = -14; z <= 14; z += 0.05) {
      if (index.covered(x, z) && (found.length === 0 || z - found[found.length - 1] > 0.2)) {
        found.push(Math.round(z * 100) / 100);
      }
    }
    return found;
  };
  const samples = [-20, -23, -26, -29, -32].map(at);
  return samples[0].filter((z) => samples.every((row) => row.some((o) => Math.abs(o - z) < 0.2)));
}

describe('two roads that meet end to end', () => {
  it('is a node with two arms and no junction surface', () => {
    const { graph } = lanesOf(meeting(1));
    expect(graph.junctions).toHaveLength(1);
    expect(graph.junctions[0].arms).toHaveLength(2);
    expect(graph.junctions[0].style).toBe('link');
  });

  it('paves the ground between them', () => {
    // Every gap the graph will join over, and both ways round: a road drawn
    // toward the join has its cross-section the other way about, and pairing
    // the rings index for index would tie each side to the far kerb.
    for (const gap of [0.2, 0.5, 1, 1.4]) {
      for (const drawn of DRAWN) {
        expect(bareAcross(meeting(gap, 0, drawn), gap, 6), `gap ${gap}, ${drawn}`).toBeCloseTo(0, 3);
      }
    }
  });

  it('carries the carriageway across a bend as well as a straight', () => {
    for (const angle of [5, 10, 20, 30]) {
      for (const drawn of DRAWN) {
        expect(bareAcross(meeting(1.4, angle, drawn), 1.4, 3.5), `${angle} deg, ${drawn}`).toBeCloseTo(
          0,
          3,
        );
      }
    }
  });

  it('leaves nothing facing the wrong way', () => {
    // Ends turned relative to each other carry their outer kerb and verge past
    // each other, and a band lofted between those is inside out. Left in, the
    // demo's worst case was 15 m2 of back-facing surface.
    for (const angle of [0, 5, 10, 20, 30, 45]) {
      for (const drawn of DRAWN) {
        expect(invertedArea(meeting(1.4, angle, drawn)), `${angle} deg, ${drawn}`).toBeLessThan(0.2);
      }
    }
  });

  it('keeps road under the traffic the whole way across', () => {
    // The symptom, rather than the geometry: the lanes have joined these two
    // roads since long before anything paved between them, so cars drove the
    // gap over grass. Every point a vehicle is put at has to have tarmac under
    // it.
    for (const gap of [0.5, 1, 1.4]) {
      const network = meeting(gap, 0, 'first reversed');
      const { buckets } = buildNetworkMesh(network, {});
      const index = new PavingIndex(buckets);
      const net = bakeOf(network);
      expect(net.links.length, `gap ${gap}`).toBeGreaterThan(0);

      for (const link of net.links) {
        for (let d = 0; d <= pathLength(link); d += 0.25) {
          const p = samplePath(link, d).position;
          expect(index.covered(p.x, p.z), `gap ${gap}, ${link.id} at ${d.toFixed(2)} m`).toBe(true);
        }
      }
    }
  });

  it('runs the solid lines straight through', () => {
    // The surface is only half of it. A dashed centre line hides a break under
    // a metre and a half, but the edge lines are solid, and measured on ends
    // 1.2 m apart they broke by exactly that on both sides — the thing you see
    // at eye level once the tarmac itself is seamless.
    for (const gap of [0.5, 1.2]) {
      for (const drawn of DRAWN) {
        const { buckets } = buildNetworkMesh(meeting(gap, 0, drawn), { markings: true });
        const white = new PavingIndex(buckets, ['paintWhite']);

        const lines = solidLines(white);
        expect(lines.length, `gap ${gap}, ${drawn}`).toBe(2);

        for (const z of lines) {
          for (let x = -gap / 2 - 0.2; x <= gap / 2 + 0.2; x += 0.05) {
            expect(white.covered(x, z), `gap ${gap}, ${drawn}: edge line at z ${z} broken at x ${x.toFixed(2)}`).toBe(true);
          }
        }
      }
    }
  });

  it('keeps the lines on the side of the road they belong to', () => {
    // The test above passes on a symmetric profile whichever way the markings
    // are read, because its two edge lines mirror onto each other. A road with
    // one lane one way and three the other does not: get the mirror wrong and
    // every line lands on the far side of the carriageway.
    //
    // Each road drawn backwards gets its profile swapped to match, so all four
    // combinations are the same physical road rather than a three-lane side
    // meeting a one-lane one. That matters because which end the link reads its
    // markings from is the arm at the smallest heading angle, and a road
    // running due west lands on ±180 by the sign of a zero — so the four cases
    // between them are what guarantee the mirror is exercised at all.
    for (const drawn of DRAWN) {
      const { buckets } = buildNetworkMesh(lopsided(drawn), { markings: true });
      const white = new PavingIndex(buckets, ['paintWhite']);
      const lines = solidLines(white);
      expect(lines.length, drawn).toBe(2);
      // Asymmetric, or the mirror could be wrong and still look right.
      expect(Math.abs(lines[0] + lines[1]), drawn).toBeGreaterThan(3);

      // Each line carries on into the middle of the link, where the near
      // road's markings are the ones in force.
      for (const z of lines) {
        for (let x = -2; x <= 0; x += 0.05) {
          expect(
            white.covered(x, z),
            `${drawn}: line at z ${z.toFixed(2)} broken at x ${x.toFixed(2)}`,
          ).toBe(true);
        }
      }
    }
  });

  it('hands back a gate whose bounds describe its own vertices', () => {
    // A gate turned round to face along the link mirrors its cross-section: every vertex reversed
    // and negated. Its named bounds have to make the same journey, and negating them was left out —
    // the pair was swapped only, so a gate on a road three lanes one way and one the other reported
    // its carriageway as [+11, -4] while its vertices ran from -11.3 to +4.3. Nothing read them on a
    // mirrored gate, so it stayed invisible until the paint clamp did.
    //
    // Asked of the vertices rather than of the un-mirrored road, because that is what the surface is
    // actually built from, and asymmetrically or the two sides mirror onto each other.
    for (const drawn of DRAWN) {
      const { links } = buildNetworkMesh(lopsided(drawn), { markings: true });
      expect(links, drawn).toHaveLength(1);

      for (const gate of [links[0].from, links[0].to]) {
        const first = gate.section.verts[ROAD_SLOT_START].l;
        const last = gate.section.verts[ROAD_SLOT_START + ROAD_SLOT_COUNT - 1].l;
        expect(gate.section.carriagewayLeft, `${drawn} ${gate.splineId} left`).toBeCloseTo(first, 6);
        expect(gate.section.carriagewayRight, `${drawn} ${gate.splineId} right`).toBeCloseTo(last, 6);
      }

      // And both ends of one road agree about it, which is the thing the paint depends on.
      expect(links[0].from.section.carriagewayLeft, drawn).toBeCloseTo(
        links[0].to.section.carriagewayLeft,
        6,
      );
    }
  });

  it('walks the edge line onto a narrower road without leaving the tarmac', () => {
    // A four-lane road meeting a two-lane one: the tarmac itself slews 1.5 m sideways across the
    // join, because the link lofts one ring onto the other. The paint is carried across from the
    // near end's markings, so before it was held inside each end's own carriageway it ran straight
    // on at the wide road's offset and finished the link 1.48 m out over the narrow road's footway.
    //
    // What it must not do instead is come apart. Sampled along the road rather than across it: at
    // every station from inside the wide road to inside the narrow one there has to be white paint
    // somewhere near the kerb, even though which offset that is changes along the way.
    const network = new RoadNetwork();
    const wide = makeProfile('four lanes', { lanesLeft: 2, lanesRight: 2 });
    const narrow = makeProfile('two lanes', { lanesLeft: 1, lanesRight: 1 });
    network.addProfile(wide);
    network.addProfile(narrow);
    const west = network.addSpline([v(-80, 0, 0), v(-40, 0, 0), v(-0.7, 0, 0)]);
    const east = network.addSpline([v(80, 0, 0), v(40, 0, 0), v(0.7, 0, 0)]);
    network.sectionList(west.id).spans[0].profileId = wide.id;
    network.sectionList(east.id).spans[0].profileId = narrow.id;

    const { buckets } = buildNetworkMesh(network, { markings: true });
    const white = new PavingIndex(buckets, ['paintWhite']);
    const asphalt = new PavingIndex(buckets, ['asphalt']);

    for (let x = -3; x <= 3; x += 0.1) {
      // Somewhere in the northern half there is an edge line, and it is on the road.
      let found = 0;
      for (let z = 0.5; z <= 8; z += 0.02) {
        if (white.covered(x, z)) {
          expect(asphalt.covered(x, z), `paint off the tarmac at (${x.toFixed(1)}, ${z.toFixed(2)})`).toBe(true);
          found++;
        }
      }
      expect(found, `no edge line at x ${x.toFixed(1)}`).toBeGreaterThan(0);
    }
  });

  it('does not disturb a junction, which still gets its apron', () => {
    const network = networkWith(
      [v(-120, 0, 0), v(0, 0, 0), v(120, 0, 0)],
      [v(0, 0, 0), v(0, 0, 60), v(0, 0, 120)],
    );
    const { graph } = lanesOf(network);
    expect(realJunctions(graph)).toHaveLength(1);
    expect(auditPaving(network)).toEqual([]);
  });
});

describe('telling a seam from a block', () => {
  /**
   * The audit reports bare ground ringed by hard surface, and past a certain width that is a block
   * rather than a seam — see `WIDEST_SEAM`. This pins the measurement that decides which, because
   * every other test in this file asserts that there is *nothing* to report: a discriminator that
   * quietly started swallowing everything would turn the whole audit green and say nothing.
   */

  /** A `w` by `h` rectangle of gap cells, in the middle of an `n` by `n` window. */
  const block = (n: number, w: number, h: number) => {
    const cells: number[] = [];
    const x0 = Math.floor((n - w) / 2);
    const z0 = Math.floor((n - h) / 2);
    for (let z = z0; z < z0 + h; z++) {
      for (let x = x0; x < x0 + w; x++) cells.push(z * n + x);
    }
    return cells;
  };

  /** What the peel gives for a rectangle `w` cells across: half its width, less half a cell. */
  const across = (w: number) => (Math.floor((w - 1) / 2) + 0.5) * SAMPLE;

  it('measures how far into a gap you can get', () => {
    const n = 96;

    // A crack: one cell wide, so half a cell of clearance whichever way it runs.
    expect(clearance(block(n, 1, 40), n)).toBeCloseTo(0.5 * SAMPLE, 9);
    expect(clearance(block(n, 40, 1), n)).toBeCloseTo(0.5 * SAMPLE, 9);

    // A strip is measured across, not along: its length cannot make it a block.
    expect(clearance(block(n, 7, 60), n)).toBeCloseTo(across(7), 9);
    expect(clearance(block(n, 7, 20), n)).toBeCloseTo(across(7), 9);

    // And a blob by its inscribed circle.
    expect(clearance(block(n, 20, 20), n)).toBeCloseTo(across(20), 9);
  });

  it('puts the two sides of the line either side of it', () => {
    // The two measurements that made this necessary: a 7 m gap between an apron edge and the road
    // edge it should have met, against the 14.5 m grass island a properly wrapped corner footway
    // encloses on a 45 m roundabout. The rule has to keep the first and drop the second.
    const n = 256;
    const cells = (metres: number) => Math.round(metres / SAMPLE);

    const seam = clearance(block(n, cells(7), cells(40)), n);
    const island = clearance(block(n, cells(14.5), cells(14.5)), n);

    expect(seam, `a 7 m seam measured ${seam.toFixed(2)} m`).toBeLessThan(WIDEST_SEAM);
    expect(island, `a 14.5 m island measured ${island.toFixed(2)} m`).toBeGreaterThan(WIDEST_SEAM);
  });
});

describe('no two footways occupy the same ground', () => {
  /**
   * <b>Reported twice, from a screenshot: pavement visible underneath other pavement.</b>
   *
   * Nothing in this file could see it. The paving audit hunts bare ground ringed by hard surface,
   * which is the opposite failure — two surfaces in the same place leave no gap at all — and every
   * other claim about a corner is about where one edge of it lands, not about whether the whole
   * thing is somewhere it should not be. So a footway lofted across another is invisible to the
   * suite and obvious to anyone standing on it.
   *
   * The three builders that emit a footway are tested against each other rather than each against
   * itself, because a surface at odds with itself is a fold and `faces every corner surface upward`
   * already catches those. What is not covered is a corner over a road, a link over a road, or a
   * link over a corner — three pairs, and the seam between two builders is exactly where nobody
   * has to agree with anybody.
   *
   * Vertical faces are excluded, and that is not a loophole: a kerb face and a skirt riser are
   * *meant* to stand up, and a point-in-plan test against one reports both of its heights, so
   * counting them would fail every case for the one shape that is right. Twenty millimetres of
   * tolerance, because the footway falls 30 mm across its own width toward the kerb — see
   * `WALK_SLOPE` — and two surfaces meeting along that fall are level to within a sample of it.
   *
   * <b>What it does not see, stated because the mutation check found it.</b> This measures a step,
   * so it catches a footway laid over another at a different height and not one laid over another
   * at the same height. Reintroducing the two mistakes: putting the corner's footway 80 mm proud
   * fails four of the five layouts, naming the point and both heights; extending the corner 1.5 m
   * along each road, so it covers the road's own pavement exactly, passes untouched. The second is
   * a real defect and it is invisible here — it would show as z-fighting rather than as one surface
   * under another, which is a different report and wants a different measurement.
   */
  interface Tri {
    ax: number; ay: number; az: number;
    bx: number; by: number; bz: number;
    cx: number; cy: number; cz: number;
  }

  const trisOf = (gb: GeoBuckets, material: 'concrete') => {
    const b = gb.get(material);
    if (!b) return [];
    const p = b.positions;
    const out: Tri[] = [];
    for (let t = 0; t < b.triangles.length; t += 3) {
      const [i, j, k] = [b.triangles[t], b.triangles[t + 1], b.triangles[t + 2]];
      out.push({
        ax: p[i * 3], ay: p[i * 3 + 1], az: p[i * 3 + 2],
        bx: p[j * 3], by: p[j * 3 + 1], bz: p[j * 3 + 2],
        cx: p[k * 3], cy: p[k * 3 + 1], cz: p[k * 3 + 2],
      });
    }
    return out;
  };

  /** Plan area over true area: one for a face you can walk on, nought for one you cannot. */
  const flatness = (t: Tri) => {
    const plan = Math.abs((t.bx - t.ax) * (t.cz - t.az) - (t.bz - t.az) * (t.cx - t.ax)) * 0.5;
    const ux = t.bx - t.ax, uy = t.by - t.ay, uz = t.bz - t.az;
    const vx = t.cx - t.ax, vy = t.cy - t.ay, vz = t.cz - t.az;
    const full = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) * 0.5;
    return full < 1e-12 ? 0 : plan / full;
  };

  const heightIn = (t: Tri, x: number, z: number) => {
    const area = (t.bx - t.ax) * (t.cz - t.az) - (t.bz - t.az) * (t.cx - t.ax);
    if (Math.abs(area) < 1e-12) return null;
    const u = ((x - t.ax) * (t.cz - t.az) - (z - t.az) * (t.cx - t.ax)) / area;
    const w = ((t.bx - t.ax) * (z - t.az) - (t.bz - t.az) * (x - t.ax)) / area;
    if (u < -1e-4 || w < -1e-4 || u + w > 1 + 1e-4) return null;
    return t.ay + (t.by - t.ay) * u + (t.cy - t.ay) * w;
  };

  /**
   * The worst height difference where one set's footway covers a point of the other's.
   *
   * Sampled at points pulled in toward each triangle's own centre rather than at its corners,
   * which is what tells an overlap from a join. Two surfaces that meet along a seam share an edge,
   * and two that meet at the corner of a junction share a single point — and at that point they are
   * allowed to differ, because one of them is following the verge of the road it arrives at while
   * the other is a pavement. Testing the corners themselves reports every such join as a fault; a
   * tenth of the way in, only ground genuinely covered twice registers.
   */
  const SHRINK = 0.1;
  const overlap = (over: GeoBuckets, under: GeoBuckets) => {
    const a = trisOf(over, 'concrete').filter((t) => flatness(t) > 0.5);
    const b = trisOf(under, 'concrete').filter((t) => flatness(t) > 0.5);
    let worst = 0;
    let where = '';
    for (const t of a) {
      const mx = (t.ax + t.bx + t.cx) / 3;
      const my = (t.ay + t.by + t.cy) / 3;
      const mz = (t.az + t.bz + t.cz) / 3;
      const inward = (x: number, y: number, z: number): [number, number, number] => [
        x + (mx - x) * SHRINK, y + (my - y) * SHRINK, z + (mz - z) * SHRINK,
      ];
      const pts: [number, number, number][] = [
        inward(t.ax, t.ay, t.az), inward(t.bx, t.by, t.bz), inward(t.cx, t.cy, t.cz),
        [mx, my, mz],
      ];
      for (const o of b) {
        for (const [x, y, z] of pts) {
          const h = heightIn(o, x, z);
          if (h === null) continue;
          const d = Math.abs(h - y);
          if (d <= worst) continue;
          worst = d;
          where = `(${x.toFixed(2)}, ${z.toFixed(2)}): ${y.toFixed(3)} against ${h.toFixed(3)}`;
        }
      }
    }
    return { worst, where };
  };

  /**
   * The layouts, chosen for the seams rather than for variety: a road that has no pavement to meet
   * (the corner borrows one), two wide ones (the widest assembly against the corner radius), a
   * roundabout with six arms crowding each other, a curved tee up in the air, and two road ends
   * lofted together across a step in both section and height.
   */
  const LAYOUTS: {
    name: string;
    build: () => RoadNetwork;
    roundabout?: boolean;
    /** Pinned where the claim needs a corner tighter than the pavement is wide. */
    radius?: number;
  }[] = [
    { name: 'a street teeing into a lane', build: () => withProfiles([
        { points: [v(-120, 0, 0), v(0, 0, 0), v(120, 0, 0)] },
        { points: [v(0, 0, 120), v(0, 0, 60), v(0, 0, 0)],
          profile: { sidewalkLeft: false, sidewalkRight: false, vergeWidth: 6 } }]) },
    { name: 'two boulevards', build: () => withProfiles([
        { points: [v(-120, 0, 0), v(0, 0, 0), v(120, 0, 0)], profile: { sidewalkWidth: 3, medianWidth: 3 } },
        { points: [v(0, 0, 120), v(0, 0, 60), v(0, 0, 0)], profile: { sidewalkWidth: 3, medianWidth: 3 } }]) },
    { name: 'a six-arm roundabout', roundabout: true, build: () => withProfiles([
        { points: [v(-120, 0, 0), v(0, 0, 0), v(120, 0, 0)] },
        { points: [v(0, 0, -120), v(0, 0, 0), v(0, 0, 120)] },
        { points: [v(-90, 0, -90), v(0, 0, 0), v(90, 0, 90)] }]) },
    { name: 'a curved tee eight metres up', build: () => withProfiles([
        { points: [v(-120, 8, 26), v(-55, 8, 4), v(0, 8, 0), v(60, 8, -10), v(125, 8, -6)] },
        { points: [v(-14, 8, 95), v(-4, 8, 30), v(0, 8, 0)] }]) },
    { name: 'two ends lofted across a step', build: () => withProfiles([
        { points: [v(-120, 0, 0), v(-40, 0, 0), v(-0.6, 0, 0)] },
        { points: [v(0.6, 3, 0), v(40, 6, 0), v(120, 9, 0)],
          profile: { sidewalkWidth: 3, laneWidth: 3.75 } }]) },
    /**
     * <b>The one that was reported, and it took a sweep to find.</b> A 4 m footway teeing into a
     * lane that has none, with a 3 m corner radius — no unusual shape, just a pavement wider than
     * the corner is deep.
     *
     * The corner borrows the street's footway so the pavement reaches the lane at full width, which
     * is what `reaches the lane at full width` asks for; borrowed, it runs out along the lane's own
     * gate line, and 4.3 m of it passes the *next* arm's gate line, where the ground belongs to
     * that arm's own sweep. Measured before the cap in `borrowed`: 0.31 m² of corner footway lying
     * over road footway with a 0.35 m step, rising to 2.31 m² at a 5 m footway and a 2 m radius.
     * Every layout above passes with the cap missing, because every one of them has a pavement
     * narrower than its corner.
     */
    /**
     * <b>The reported scene's own settings.</b> A 2 m kerb top plus a 2 m footway — 4 m of assembly
     * — teeing into a harbour road with no pavement, on a 1 m corner radius.
     *
     * A corner can only offset its footway 0.85 of the radius before the ring folds through the
     * centre of the arc, so this one carried 0.84 m of the 4 m the road arrives with, and the
     * collapsed ring left the corner's surface a kerb-height — 0.147 m — under the road's own
     * pavement. That is what was reported, four times, and what `skirtEdge` on the footway answers:
     * 2.40 m carried instead of 0.84 m, and no step.
     */
    { name: "a four metre assembly on a one metre corner", radius: 1, build: () => withProfiles([
        { points: [v(-120, 0, 0), v(0, 0, 0), v(120, 0, 0)],
          profile: { curbWidth: 2, sidewalkWidth: 2, vergeWidth: 3, verge: false,
                     lanesLeft: 1, lanesRight: 1, laneWidth: 4, shoulderWidth: 0.5 } },
        { points: [v(0, 0, 120), v(0, 0, 60), v(0, 0, 0)],
          profile: { curbWidth: 2, sidewalkWidth: 2, sidewalkLeft: false, sidewalkRight: false,
                     vergeWidth: 24.69, verge: false,
                     lanesLeft: 1, lanesRight: 1, laneWidth: 3, shoulderWidth: 0.5 } }]) },
    { name: 'a wide footway teeing into a lane, tight corner', radius: 3, build: () => withProfiles([
        { points: [v(-120, 0, 0), v(0, 0, 0), v(120, 0, 0)],
          profile: { sidewalkWidth: 4, vergeWidth: 6 } },
        { points: [v(0, 0, 120), v(0, 0, 60), v(0, 0, 0)],
          profile: { sidewalkLeft: false, sidewalkRight: false, sidewalkWidth: 4, vergeWidth: 6 } }]) },
  ];

  it.each(LAYOUTS.map((l) => [l.name, l] as const))('%s', (_name, layout) => {
    const network = layout.build();
    if (layout.radius !== undefined) {
      network.updateSettings({
        junction: { ...network.settings.junction, cornerRadius: layout.radius },
      });
    }
    const graph = new NetworkGraph();
    graph.build(network, { clusterRadius: 4 });
    if (layout.roundabout) {
      const keys = new Set(
        graph.junctions.filter((j) => j.arms.length >= 3).map((j) => graph.keyFor(j.id)));
      if (keys.size > 0) graph.build(network, { clusterRadius: 4, roundabouts: keys });
    }
    const evaluator = new ProfileEvaluator(network, graph);

    // One bucket set per builder, which is the whole point: the three of them write into the same
    // mesh in the real thing, and a surface over another surface is invisible once they are mixed.
    const road = newBuckets();
    const segments = new Map<string, SegmentResult>();
    for (const edge of graph.edges) {
      const segment = buildRoadSegment(edge, network, graph, evaluator, road);
      if (segment) segments.set(edge.id, segment);
    }
    const link = newBuckets();
    buildLinks(graph, segments, link, { groundY: network.settings.groundY });
    const corner = newBuckets();
    for (const junction of graph.junctions) {
      buildJunction(junction, network, corner, { markings: false });
    }

    for (const [what, over, under] of [
      ['a corner', corner, road],
      ['a link', link, road],
      ['a link', link, corner],
    ] as [string, GeoBuckets, GeoBuckets][]) {
      const { worst, where } = overlap(over, under);
      expect(
        worst,
        `${what} lays footway ${worst.toFixed(3)} m clear of footway already there, at ${where}`,
      ).toBeLessThan(0.02);
    }
  });
});
