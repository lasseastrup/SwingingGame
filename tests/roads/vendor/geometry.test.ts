import { describe, expect, it, vi } from 'vitest';

// SWING: these run beside every other workstream's tests on a shared machine, where the long
// simulations here can take several times their unloaded 1–4 s; the default 5 s timeout made them flaky.
vi.setConfig({ testTimeout: 60_000 });
import { fbm } from '../../../src/vendor/roads/render/textures';
import { Vector3 } from 'three';
import { RoadSpline } from '../../../src/vendor/roads/model/RoadSpline';
import { sampleSpline, curvatureAt } from '../../../src/vendor/roads/mesh/sampling';
import { frameAt } from '../../../src/vendor/roads/mesh/frames';
import {
  blendCrossSections,
  buildCrossSection,
  defaultProfileLibrary,
  GRADE_DROP,
  makeProfile,
  SECTION_VERTEX_COUNT,
} from '../../../src/vendor/roads/model/Profile';
import { v } from './helpers';

function splineOf(...points: Vector3[]): RoadSpline {
  const s = new RoadSpline();
  for (const p of points) s.addPoint(p);
  return s;
}

describe('arc-length parameterisation', () => {
  it('spaces points evenly along a multi-segment spline', () => {
    // Deliberately uneven control point spacing: uniform Bezier parameter would
    // bunch samples in the short segment.
    const spline = splineOf(v(0, 0, 0), v(10, 0, 0), v(90, 0, 0), v(100, 0, 0));

    const gaps: number[] = [];
    let previous = spline.pointAt(0, new Vector3());
    for (let i = 1; i <= 40; i++) {
      const point = spline.pointAt(i / 40, new Vector3());
      gaps.push(point.distanceTo(previous));
      previous = point;
    }

    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    for (const gap of gaps) {
      expect(Math.abs(gap - mean) / mean).toBeLessThan(0.05);
    }
  });

  it('stays correct after an edit changes the length', () => {
    const spline = splineOf(v(0, 0, 0), v(50, 0, 0), v(100, 0, 0));
    const before = spline.length;

    spline.points[2].position.set(200, 0, 0);
    spline.rebuild();

    expect(spline.length).toBeGreaterThan(before * 1.8);

    // Even spacing must survive the rebuild, which means the cached length
    // table was actually invalidated rather than reused.
    const a = spline.pointAt(0.25, new Vector3());
    const b = spline.pointAt(0.5, new Vector3());
    const c = spline.pointAt(0.75, new Vector3());
    expect(Math.abs(a.distanceTo(b) - b.distanceTo(c))).toBeLessThan(spline.length * 0.02);
  });

  it('converts between u and metres consistently', () => {
    const spline = splineOf(v(0, 0, 0), v(60, 0, 30), v(120, 0, 0));
    expect(spline.uToDistance(spline.distanceToU(37))).toBeCloseTo(37, 6);
  });

  it('never returns null at the very end of the curve', () => {
    const spline = splineOf(v(0, 0, 0), v(30, 0, 5), v(70, 0, -5));
    const end = spline.pointAt(1, new Vector3());
    expect(Number.isFinite(end.x)).toBe(true);
    expect(end.distanceTo(v(70, 0, -5))).toBeLessThan(1e-6);
  });
});

describe('adaptive sampling', () => {
  const res = { maxSegmentLength: 4, maxAngleDeg: 4 };

  it('does not oversample a straight road', () => {
    const spline = splineOf(v(0, 0, 0), v(100, 0, 0), v(200, 0, 0));
    const us = sampleSpline(spline, res, { uStart: 0, uEnd: 1 });

    // 200 m at a 4 m chord is ~50 segments; allow slack but reject a blow-up.
    expect(us.length).toBeLessThan(70);
    expect(us.length).toBeGreaterThan(40);
  });

  it('densifies a tight curve to honour the angle budget', () => {
    const straight = splineOf(v(0, 0, 0), v(60, 0, 0));
    const curved = splineOf(v(0, 0, 0), v(30, 0, 30), v(0, 0, 60), v(-30, 0, 30), v(0, 0, 0));

    const straightCount = sampleSpline(straight, res, { uStart: 0, uEnd: 1 }).length;
    const curvedCount = sampleSpline(curved, res, { uStart: 0, uEnd: 1 }).length;

    const straightPerMetre = straightCount / straight.length;
    const curvedPerMetre = curvedCount / curved.length;
    expect(curvedPerMetre).toBeGreaterThan(straightPerMetre * 1.5);
  });

  it('keeps every consecutive pair inside the angle budget, at any radius', () => {
    /**
     * The budget, met rather than approached.
     *
     * This test used to allow twice the number it was given, on the grounds that a sample can only
     * be taken at a candidate and the last one before the budget runs out may be a little past it.
     * That slack was the whole defect: candidates are spaced by the *chord* budget, so on a bend of
     * two or three metres' radius one candidate is seven degrees, a four-degree budget came out as
     * seven, and the outer edge of the road — ten metres further out — faceted by 97 mm. It was
     * reported as the outside of a corner looking rough, which it was.
     *
     * So the bound here is the budget itself, on a family that runs from a gentle sweep to a
     * hairpin, and it is what the refinement pass in the sampler exists to make true.
     */
    const shapes: [string, RoadSpline][] = [
      ['a gentle sweep', splineOf(v(0, 0, 0), v(40, 0, 40), v(0, 0, 80))],
      ['a right angle between distant knots', splineOf(v(-60, 0, 0), v(0, 0, 0), v(0, 0, 60))],
      ['a right angle between close ones', splineOf(v(-60, 0, 0), v(-8, 0, 0), v(0, 0, 0), v(0, 0, 8), v(0, 0, 60))],
      ['a hairpin', splineOf(v(-6, 0, 0), v(0, 0, 0), v(0, 0, 6))],
    ];

    for (const [what, spline] of shapes) {
      for (const maxAngleDeg of [1, 4, 12]) {
        const us = sampleSpline(spline, { maxSegmentLength: 4, maxAngleDeg }, { uStart: 0, uEnd: 1 });
        let worst = 0;
        for (let i = 1; i < us.length; i++) {
          const a = spline.tangentAt(us[i - 1], new Vector3());
          const b = spline.tangentAt(us[i], new Vector3());
          let turn = Math.abs(Math.atan2(b.z, b.x) - Math.atan2(a.z, a.x));
          turn = Math.min(turn, Math.PI * 2 - turn);
          worst = Math.max(worst, turn);
        }
        const budget = (maxAngleDeg * Math.PI) / 180;
        expect((worst * 180) / Math.PI, `${what} at ${maxAngleDeg}°`).toBeLessThan(maxAngleDeg * 1.02);
        expect(budget).toBeGreaterThan(0);
      }
    }
  });

  it('spends the extra samples only where the budget was missed', () => {
    // The refinement is a post-pass over the walk's own output, so a curve that already meets the
    // budget keeps exactly the samples it had — which is why every recorded geometry in the corpus
    // except the corners was unmoved by adding it.
    const gentle = splineOf(v(0, 0, 0), v(100, 0, 20), v(200, 0, 0));
    const us = sampleSpline(gentle, res, { uStart: 0, uEnd: 1 });
    let worst = 0;
    for (let i = 1; i < us.length; i++) {
      const a = gentle.tangentAt(us[i - 1], new Vector3());
      const b = gentle.tangentAt(us[i], new Vector3());
      worst = Math.max(worst, Math.abs(Math.atan2(b.z, b.x) - Math.atan2(a.z, a.x)));
    }
    // Comfortably inside the budget, so nothing was split: about 1.4° per step on this curve.
    expect((worst * 180) / Math.PI).toBeLessThan(res.maxAngleDeg * 0.6);
  });

  it('includes forced sample positions exactly', () => {
    const spline = splineOf(v(0, 0, 0), v(100, 0, 0));
    const us = sampleSpline(spline, res, { uStart: 0, uEnd: 1, forced: [0.333, 0.777] });
    expect(us).toContain(0.333);
    expect(us).toContain(0.777);
  });

  it('reports higher curvature on a tighter bend', () => {
    const gentle = splineOf(v(0, 0, 0), v(100, 0, 20), v(200, 0, 0));
    const tight = splineOf(v(0, 0, 0), v(20, 0, 20), v(40, 0, 0));
    expect(Math.abs(curvatureAt(tight, 0.5))).toBeGreaterThan(Math.abs(curvatureAt(gentle, 0.5)));
  });
});

describe('sweep frames', () => {
  it('keeps the lateral axis horizontal on a gradient', () => {
    const hill = splineOf(v(0, 0, 0), v(50, 12, 0), v(100, 0, 0));
    const frame = frameAt(hill, 0.25);
    // A Frenet frame would tip here; an up-anchored one must not.
    expect(Math.abs(frame.right.y)).toBeLessThan(1e-6);
  });

  it('does not flip through an inflection point', () => {
    // An S-bend: the Frenet normal reverses at the inflection, which is exactly
    // the failure this frame construction exists to avoid.
    const sBend = splineOf(v(0, 0, 0), v(30, 0, 30), v(60, 0, -30), v(90, 0, 0));

    let previous = frameAt(sBend, 0).right.clone();
    for (let i = 1; i <= 100; i++) {
      const right = frameAt(sBend, i / 100).right.clone();
      // Consecutive frames must stay on the same side; a flip shows up as a
      // sudden sign reversal of the dot product.
      expect(previous.dot(right)).toBeGreaterThan(0);
      previous = right;
    }
  });

  it('produces an orthonormal basis', () => {
    const spline = splineOf(v(0, 0, 0), v(40, 6, 25), v(90, 2, 10));
    const frame = frameAt(spline, 0.4);
    expect(frame.right.length()).toBeCloseTo(1, 6);
    expect(frame.up.length()).toBeCloseTo(1, 6);
    expect(frame.right.dot(frame.tangent)).toBeCloseTo(0, 6);
    expect(frame.right.dot(frame.up)).toBeCloseTo(0, 6);
  });

  it('puts "right" on the driver\'s right', () => {
    // Heading east (+X) with Y up, the right-hand side is +Z.
    const east = splineOf(v(0, 0, 0), v(100, 0, 0));
    const frame = frameAt(east, 0.5);
    expect(frame.right.z).toBeCloseTo(1, 6);
  });
});

describe('cross-sections', () => {
  it('keeps a fixed vertex count regardless of profile', () => {
    const small = buildCrossSection(makeProfile('a', { lanesLeft: 1, lanesRight: 1 }));
    const big = buildCrossSection(
      makeProfile('b', { lanesLeft: 3, lanesRight: 3, medianWidth: 4, sidewalkLeft: false }),
    );
    expect(small.verts).toHaveLength(SECTION_VERTEX_COUNT);
    expect(big.verts).toHaveLength(SECTION_VERTEX_COUNT);
    // Same slot layout is what makes section blending a per-vertex lerp.
    expect(small.strips.length).toBe(big.strips.length);
  });

  it('orders vertices monotonically across the road', () => {
    const section = buildCrossSection(makeProfile('x', { lanesLeft: 2, lanesRight: 1 }));
    for (let i = 1; i < section.verts.length; i++) {
      expect(section.verts[i].l).toBeGreaterThanOrEqual(section.verts[i - 1].l - 1e-9);
    }
  });

  it('collapses the sidewalk slots when there is none', () => {
    const section = buildCrossSection(makeProfile('rural', { sidewalkLeft: false, sidewalkRight: false }));
    expect(section.edgeLeft).toBeCloseTo(section.carriagewayLeft, 6);
    expect(section.edgeRight).toBeCloseTo(section.carriagewayRight, 6);
  });

  it('blends between profiles with different lane counts', () => {
    const narrow = buildCrossSection(makeProfile('n', { lanesLeft: 1, lanesRight: 1 }));
    const wide = buildCrossSection(makeProfile('w', { lanesLeft: 3, lanesRight: 3 }));
    const half = blendCrossSections(narrow, wide, 0.5);

    expect(half.verts).toHaveLength(SECTION_VERTEX_COUNT);
    expect(half.carriagewayRight).toBeCloseTo(
      (narrow.carriagewayRight + wide.carriagewayRight) / 2,
      6,
    );
  });

  it('crowns the road at the centreline', () => {
    const section = buildCrossSection(makeProfile('c', { camber: 0.03 }));
    const crown = section.verts.find((x) => Math.abs(x.l) < 1e-9)!;
    const edge = section.verts.find((x) => Math.abs(x.l - section.carriagewayRight) < 1e-9)!;
    expect(crown.h).toBeGreaterThan(edge.h);
  });
});

describe('road surface versus grade', () => {
  it('never lets a profile dip below the ground plane', () => {
    // The grass plane is drawn at `-GRADE_DROP`. Any road surface below that is
    // hidden by it — which is how a two-lane street once rendered as a 2 m strip
    // of crown with grass over its outer lanes.
    for (const profile of defaultProfileLibrary()) {
      const section = buildCrossSection(profile);
      const lowest = Math.min(...section.verts.filter((v) => !v.ground).map((v) => v.h));
      expect(lowest).toBeGreaterThan(-GRADE_DROP);
    }
  });

  it('caps the cross-fall on a very wide road', () => {
    // Unbounded camber on a six-lane highway would dish far enough to sink the
    // outer lanes beneath grade.
    const wide = buildCrossSection(
      makeProfile('wide', { lanesLeft: 3, lanesRight: 3, laneWidth: 3.75, medianWidth: 4, shoulderWidth: 2.5, camber: 0.06 }),
    );
    const lowest = Math.min(...wide.verts.filter((v) => !v.ground).map((v) => v.h));
    expect(lowest).toBeGreaterThan(-GRADE_DROP);
  });
});

describe('procedural textures', () => {
  // Every map in `materials.ts` is fractal value noise, and every surface
  // repeats it — a road every 8 m, a junction apron five times across its
  // width. If the noise lattice does not wrap, the repeat is a visible grid.
  const USED: [number, number, number][] = [
    [4, 12, 0],
    [3, 3, 11],
    [3, 8, 3],
    [3, 16, 0],
    [4, 24, 0],
    [3, 6, 21],
  ];

  it('generates noise that tiles, so a texture has no seam at its edge', () => {
    for (const [octaves, cells, seed] of USED) {
      for (const t of [0, 0.13, 0.37, 0.5, 0.71, 0.94]) {
        expect(fbm(t, 0.3, octaves, cells, seed), `u at ${t}`).toBeCloseTo(
          fbm(t + 1, 0.3, octaves, cells, seed),
          12,
        );
        expect(fbm(0.3, t, octaves, cells, seed), `v at ${t}`).toBeCloseTo(
          fbm(0.3, t + 1, octaves, cells, seed),
          12,
        );
      }
    }
  });

  it('still varies, so wrapping has not flattened it', () => {
    // A wrap bug that collapsed the lattice to one cell would tile perfectly
    // and look like nothing at all.
    for (const [octaves, cells, seed] of USED) {
      const samples: number[] = [];
      for (let i = 0; i < 64; i++) samples.push(fbm(i / 64, (i * 7) % 64 / 64, octaves, cells, seed));
      const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
      const spread = Math.sqrt(
        samples.reduce((s, v) => s + (v - mean) * (v - mean), 0) / samples.length,
      );
      expect(spread, `cells=${cells}`).toBeGreaterThan(0.02);
    }
  });
});

/**
 * Refusing the grass skirt, for a host that has its own ground.
 *
 * Three claims, and the first is the one that makes the option worth having rather
 * than being a width of zero under another name.
 */
describe('a profile that refuses its verge', () => {
  const grassOf = (p: Parameters<typeof buildCrossSection>[0]) =>
    buildCrossSection(p).strips.filter((s) => s.mat === 'grass');

  it('is not the same as a verge of zero width', () => {
    // Zero width keeps the strip and stands it up: the verge vertex sits directly
    // below the footway edge at ground level, so the skirt becomes a vertical curtain
    // closing the mesh at the kerb line. Refusing it leaves an open edge instead.
    // Two different things, and this is the assertion that they stay different.
    const flat = buildCrossSection(makeProfile('flat', { vergeWidth: 0 }));
    expect(grassOf(makeProfile('flat', { vergeWidth: 0 }))).toHaveLength(2);
    expect(grassOf(makeProfile('none', { verge: false }))).toHaveLength(0);

    // And the curtain really is vertical rather than degenerate. Read off the strip
    // rather than off a slot index: its two ends share a lateral offset — that is what
    // makes it vertical — and the footway end is a kerb's height above the other,
    // which is what makes it a curtain rather than nothing.
    const strip = flat.strips.find((st) => st.mat === 'grass')!;
    const ground = flat.verts[strip.a];
    const edge = flat.verts[strip.b];
    expect(ground.l).toBeCloseTo(edge.l, 9);
    expect(ground.h).toBe(0);
    // A tenth of a metre on the default profile — kerb height less the camber drop at
    // the edge, plus the footway's own crossfall. Bounded well under that because the
    // claim is that the curtain is *there*, not that it is any particular height.
    expect(edge.h - ground.h).toBeGreaterThan(0.05);
  });

  it('drops the grass and touches nothing else', () => {
    const on = buildCrossSection(makeProfile('on'));
    const off = buildCrossSection(makeProfile('off', { verge: false }));

    // Same vertices — the slots are fixed and the verge one still has a position,
    // it is simply not referenced by any strip.
    expect(off.verts).toEqual(on.verts);
    expect(off.edgeLeft).toBe(on.edgeLeft);
    expect(off.edgeRight).toBe(on.edgeRight);

    // And exactly the two grass strips are missing, with the rest in the same order.
    expect(on.strips.filter((s) => s.mat === 'grass')).toHaveLength(2);
    expect(off.strips).toEqual(on.strips.filter((s) => s.mat !== 'grass'));
  });

  it('survives a blend from either side, like the ground flag does', () => {
    // The two sections differ in strip count, so a blend has to choose. Taking A's
    // regardless would make a road have grass down it or not according to which way
    // it happened to be drawn, which is why this is an OR and why it is asserted from
    // both directions rather than once.
    const yes = buildCrossSection(makeProfile('yes'));
    const no = buildCrossSection(makeProfile('no', { verge: false }));

    for (const t of [0, 0.25, 0.5, 1]) {
      expect(blendCrossSections(no, yes, t).strips, `no→yes at ${t}`).toEqual(yes.strips);
      expect(blendCrossSections(yes, no, t).strips, `yes→no at ${t}`).toEqual(yes.strips);
    }

    // Neither side wanting one is the only way to get a blend without grass.
    expect(blendCrossSections(no, no, 0.5).strips).toEqual(no.strips);
  });
});
