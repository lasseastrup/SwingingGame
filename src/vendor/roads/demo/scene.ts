import { Vector3 } from 'three';
import type { RoadNetwork } from '../model/RoadNetwork';
import { makeProfile } from '../model/Profile';
import { nodeKeyForSplines } from '../graph/NetworkGraph';

const v = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);

/**
 * A starter network that exercises every junction type the prototype supports,
 * so the first thing on screen demonstrates the system rather than an empty
 * ground plane.
 *
 * Junctions are produced by geometry, never declared: a crossroads exists
 * because two splines cross, a tee because one ends on another. The layouts
 * below are arranged so those conditions arise exactly.
 *
 * Control points sit *on* the curve (they are Bezier segment endpoints), so
 * placing a point at a shared coordinate is enough to guarantee two roads meet
 * precisely there rather than near-missing by a few centimetres.
 */
export interface DemoScene {
  /**
   * Nodes the demo wants built as roundabouts.
   *
   * Returned rather than applied here because a roundabout is not part of the
   * document: it is a setting the user has pinned to a derived node, and it
   * lives with the mesh builder alongside the traffic-control overrides.
   */
  roundabouts: string[];
}

export function buildDemoScene(network: RoadNetwork): DemoScene {
  const divided = makeProfile('Demo boulevard', {
    lanesLeft: 2,
    lanesRight: 2,
    medianWidth: 3.5,
    sidewalkWidth: 3,
    shoulderWidth: 0.4,
  });
  const avenue = makeProfile('Demo avenue', {
    lanesLeft: 2,
    lanesRight: 2,
    sidewalkWidth: 2.6,
  });
  const street = makeProfile('Demo street', {
    lanesLeft: 1,
    lanesRight: 1,
    sidewalkWidth: 2.2,
  });
  const lane = makeProfile('Demo lane', {
    lanesLeft: 1,
    lanesRight: 1,
    laneWidth: 3.1,
    sidewalkLeft: false,
    sidewalkRight: false,
    shoulderWidth: 0.8,
    vergeWidth: 7,
  });
  const highway = makeProfile('Demo highway', {
    lanesLeft: 2,
    lanesRight: 2,
    laneWidth: 3.75,
    medianWidth: 2.5,
    shoulderWidth: 2.2,
    sidewalkLeft: false,
    sidewalkRight: false,
    vergeWidth: 10,
  });

  for (const p of [divided, avenue, street, lane, highway]) network.addProfile(p);

  // --- crossroads: boulevard and avenue both pass through the origin --------
  const boulevard = network.addSpline(
    [v(-170, 0, 12), v(-80, 0, 0), v(0, 0, 0), v(95, 0, -7), v(175, 0, -5)],
    'Boulevard',
  );
  network.sectionList(boulevard.id).spans[0].profileId = divided.id;

  const northSouth = network.addSpline(
    [v(0, 0, -152), v(0, 0, -60), v(0, 0, 0), v(2, 0, 70), v(16, 0, 152)],
    'Avenue',
  );
  network.sectionList(northSouth.id).spans[0].profileId = avenue.id;

  // --- tee: a side street that stops on the boulevard ----------------------
  const side = network.addSpline([v(-80, 0, 82), v(-81, 0, 44), v(-80, 0, 0)], 'Side street');
  network.sectionList(side.id).spans[0].profileId = street.id;

  // --- wye: two branches terminating where a stem begins -------------------
  const fork = v(104, 0, 96);
  const stem = network.addSpline([fork.clone(), v(106, 0, 140), v(112, 0, 186)], 'Fork stem');
  const branchWest = network.addSpline([v(58, 0, 44), v(80, 0, 70), fork.clone()], 'Fork west');
  const branchEast = network.addSpline([v(156, 0, 40), v(128, 0, 68), fork.clone()], 'Fork east');
  for (const s of [stem, branchWest, branchEast]) {
    network.sectionList(s.id).spans[0].profileId = street.id;
  }

  // --- overpass: crosses the avenue in plan, eight metres above it ---------
  // Vertical separation exceeds the overpass clearance, so the graph reports no
  // contact here and no junction is generated. Lower these points and a
  // crossroads appears instead — the two cases share one code path.
  const bridge = network.addSpline(
    [
      v(-205, 0, -116),
      v(-120, 4.5, -116),
      v(-40, 8, -116),
      v(45, 8, -116),
      v(125, 4.5, -116),
      v(208, 0, -116),
    ],
    'Overpass',
  );
  network.sectionList(bridge.id).spans[0].profileId = highway.id;

  // --- a quiet lane making a second tee, to show an unsignalised junction ---
  // The last point is one of the boulevard's own control points, which sits
  // exactly on the curve — the surest way to guarantee the endpoint contact.
  const quiet = network.addSpline([v(112, 0, -104), v(99, 0, -58), v(95, 0, -7)], 'Quiet lane');
  network.sectionList(quiet.id).spans[0].profileId = lane.id;

  // --- roundabout: a cross street meeting the avenue south of the centre ---
  // Kept clear of the quiet lane's western edge at x = 95 so the two do not
  // fuse into one sprawling node.
  const ringStreet = network.addSpline(
    [v(-95, 0, -72), v(0, 0, -60), v(70, 0, -54)],
    'Orbital street',
  );
  network.sectionList(ringStreet.id).spans[0].profileId = street.id;

  // --- minor crossroads: two single-lane streets, so no signals ------------
  // The fourth control the rules can choose, and the only one the demo had no
  // example of. Every other junction here touches something four lanes wide,
  // which is the test that calls for signals; two ordinary streets crossing
  // come to eight lanes between them without a multi-lane approach among them,
  // and get an all-way stop instead. Kept in the empty north-west quarter so it
  // is a clean case rather than a node fused onto its neighbours.
  const millStreet = network.addSpline(
    [v(-210, 0, 118), v(-150, 0, 120), v(-95, 0, 122)],
    'Mill Street',
  );
  const kilnStreet = network.addSpline(
    [v(-150, 0, 60), v(-150, 0, 120), v(-148, 0, 182)],
    'Kiln Street',
  );
  for (const s of [millStreet, kilnStreet]) {
    network.sectionList(s.id).spans[0].profileId = street.id;
  }

  // --- two sections on one road, to show a mid-road profile change ---------
  // Placed clear of both the crossroads and the quiet-lane tee so the taper is
  // visible on open road rather than inside a junction.
  const boulevardSections = network.sectionList(boulevard.id);
  const created = boulevardSections.splitAt(0.85);
  if (created) {
    created.profileId = avenue.id;
    created.transition = 25;
  }

  for (const spline of network.splines.values()) network.touchSpline(spline.id, false);

  return { roundabouts: [nodeKeyForSplines([northSouth.id, ringStreet.id])] };
}

/**
 * How tight a snake is: the amplitude it weaves through and the road it takes
 * to do it, in metres.
 *
 * `tight` puts the lane centreline at about a 6 m radius and `gentle` at about
 * 24 m, which is either side of where a car stops being able to keep its body
 * pointed along the road. See `tests/snake.test.ts` for the measurement: at 24 m
 * the yaw lag is nil and the bodywork stays inside the lane, and at 6 m the body
 * is up to 54 degrees out and a metre of it is over the kerb.
 *
 * The two exist as a pair so the difference can be seen rather than argued
 * about, and they are here rather than in the test so the editor and the
 * measurement are looking at the same road.
 */
export const SNAKES = {
  gentle: { amplitude: 6, halfWave: 40 },
  tight: { amplitude: 18, halfWave: 26 },
} as const;

/**
 * A single road weaving along +X, for testing what a car does in a bend far
 * tighter than the speed its width signs it for.
 *
 * One spline and one profile: no junctions, no lane changes, nothing else to
 * account for when the cars come off the tarmac.
 */
export function buildSnakeScene(
  network: RoadNetwork,
  shape: { amplitude: number; halfWave: number } = SNAKES.tight,
  bends = 8,
): void {
  const points: Vector3[] = [];
  for (let i = 0; i <= bends; i++) {
    points.push(v(i * shape.halfWave, 0, i % 2 === 0 ? -shape.amplitude : shape.amplitude));
  }
  const spline = network.addSpline(points);
  const profile = makeProfile('Snake', { lanesLeft: 1, lanesRight: 1, sidewalkWidth: 2.2 });
  network.addProfile(profile);
  network.sectionList(spline.id).spans[0].profileId = profile.id;
}


/**
 * A filling station on a trunk road: the case the priority junction is for.
 *
 * Two lanes each way with a forecourt access off it. Left to the rules this
 * node signalises — four lanes on an arm is enough — so a trunk road waits at a
 * red light for a petrol station, which is the thing `priority` exists to say
 * is wrong. Returns the node key so the caller can set it.
 */
export function buildForecourtScene(network: RoadNetwork): string {
  const trunk = network.addSpline([v(-220, 0, 0), v(0, 0, 0), v(220, 0, 0)]);
  const access = network.addSpline([v(0, 0, 0), v(0, 0, 45), v(4, 0, 120)]);

  const main = makeProfile('Trunk road', {
    lanesLeft: 2,
    lanesRight: 2,
    medianWidth: 2.5,
    speedLimit: 25,
  });
  const side = makeProfile('Forecourt access', {
    lanesLeft: 1,
    lanesRight: 1,
    laneWidth: 3.1,
    sidewalkWidth: 1.8,
    speedLimit: 8,
  });
  network.addProfile(main);
  network.addProfile(side);
  network.sectionList(trunk.id).spans[0].profileId = main.id;
  network.sectionList(access.id).spans[0].profileId = side.id;

  return nodeKeyForSplines([trunk.id, access.id]);
}
