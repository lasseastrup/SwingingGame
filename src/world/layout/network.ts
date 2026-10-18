/**
 * The street plan as the road generator's network (src/vendor/roads).
 *
 * - The Ring's sides, the radials and the streets are straight splines with two control points.
 * - Each stretch of the Edge Road is straight between its corners, each corner a short curve.
 *
 * Every road starts and ends at a junction, so the generator finds every junction where roads
 * touch: a tee where a road ends on another, a crossing where two cross or two end at one point
 * from either side.
 *
 * Chart coordinates are the road generator's own frame: x east, y up, z south, metres, roads on
 * the XZ plane at y = 0.
 */
import { Vector3 } from 'three';
import type { Point2, RoadKind } from '../../contracts/city';
import { RoadNetwork } from '../../vendor/roads/model/RoadNetwork';
import { makeProfile, type Profile } from '../../vendor/roads/model/Profile';
import type { RoadSpline } from '../../vendor/roads/model/RoadSpline';
import { CORNER_RADIUS, CURB_HEIGHT, CURB_WIDTH, JUNCTION_CLEARANCE, ROAD_CLASSES, type RoadClassId } from './params';
import type { RoadRole, StreetPlan } from './plan';

/** What a spline in the network is, for everything downstream that is not the road generator. */
export interface RoadRecord {
  splineId: string;
  /** The plan's road id ('ring', 'radial-3', 'edge', 'grid-4-17'). */
  roadId: string;
  role: RoadRole;
  kind: RoadKind;
  cls: RoadClassId;
}

export interface CityNetwork {
  network: RoadNetwork;
  records: Map<string, RoadRecord>;
  profiles: Record<RoadClassId, Profile>;
}

/**
 * How far each corner's curve reaches either side of the corner along the road, m: short enough
 * on the Edge Road's gentle corners that a street meeting it there still touches it.
 */
export const CORNER_BEND = 9;
/** A handle of a corner's curve is this share of the curve's reach. */
const HANDLE = 0.55;

export function buildCityNetwork(plan: StreetPlan): CityNetwork {
  const network = new RoadNetwork();
  network.updateSettings({
    drivingSide: 'right',
    // Stations at most 5 m apart (the sampler overshoots this by up to a twelfth; see the SWING
    // patch to MAX_STATION_RUN in mesh/sweep.ts): two cells of the 2.5 m grid the paving is cut
    // into before it is bent, and not so many that the sweep itself gets slow.
    resolution: { maxSegmentLength: 4.6, maxAngleDeg: 4 },
    junction: { cornerRadius: CORNER_RADIUS, clearance: JUNCTION_CLEARANCE, crosswalks: true, stopLines: true },
    groundY: 0,
  });

  const profiles = {} as Record<RoadClassId, Profile>;
  for (const id of Object.keys(ROAD_CLASSES) as RoadClassId[]) {
    const c = ROAD_CLASSES[id];
    const p = makeProfile(c.name, {
      lanesLeft: c.lanesLeft,
      lanesRight: c.lanesRight,
      laneWidth: c.laneWidth,
      medianWidth: c.medianWidth,
      shoulderWidth: c.shoulderWidth,
      sidewalkLeft: true,
      sidewalkRight: true,
      sidewalkWidth: c.sidewalkWidth,
      curbHeight: CURB_HEIGHT,
      curbWidth: CURB_WIDTH,
      speedLimit: c.speedLimit,
      weight: c.weight,
      // Flat across: the sweep paves a flat carriageway as one plane, and the low-poly look
      // wants no crown.
      camber: 0,
      // The game has its own ground; the road stops at the back of its footway.
      verge: false,
    });
    network.addProfile(p);
    profiles[id] = p;
  }

  const records = new Map<string, RoadRecord>();
  for (const road of plan.roads) {
    const spline = network.addSpline(controlPoints(road.points), road.id);
    if (road.points.length > 2) shapeCorners(spline, road.points);
    network.sectionList(spline.id).spans[0].profileId = profiles[road.cls].id;
    network.touchSpline(spline.id);
    records.set(spline.id, { splineId: spline.id, roadId: road.id, role: road.role, kind: ROAD_CLASSES[road.cls].kind, cls: road.cls });
  }
  return { network, records, profiles };
}

/** How far an interior corner's curve reaches along each of its two runs: CORNER_BEND, or less on a short run. */
function reach(points: readonly Point2[], i: number): [number, number] {
  const prev = points[i - 1];
  const cur = points[i];
  const next = points[i + 1];
  const inLen = Math.hypot(cur[0] - prev[0], cur[1] - prev[1]);
  const outLen = Math.hypot(next[0] - cur[0], next[1] - cur[1]);
  // Never more than a third of a run, so two curves never meet on it.
  return [Math.min(CORNER_BEND, inLen / 3), Math.min(CORNER_BEND, outLen / 3)];
}

/** A road's control points: its two ends, and a pair round each interior corner, its curve's ends. */
function controlPoints(points: readonly Point2[]): Vector3[] {
  const n = points.length;
  const out: Vector3[] = [new Vector3(points[0][0], 0, points[0][1])];
  for (let i = 1; i < n - 1; i++) {
    const cur = points[i];
    const [rIn, rOut] = reach(points, i);
    const din = unit(cur[0] - points[i - 1][0], cur[1] - points[i - 1][1]);
    const dout = unit(points[i + 1][0] - cur[0], points[i + 1][1] - cur[1]);
    out.push(new Vector3(cur[0] - din[0] * rIn, 0, cur[1] - din[1] * rIn), new Vector3(cur[0] + dout[0] * rOut, 0, cur[1] + dout[1] * rOut));
  }
  out.push(new Vector3(points[n - 1][0], 0, points[n - 1][1]));
  return out;
}

/**
 * Handles that make every run between corners exactly straight (each handle a third of its chord,
 * along the chord) and every corner a smooth curve tangent to both runs. Set by hand ('free'), so
 * the spline's automatic handles do not round the runs off.
 */
function shapeCorners(spline: RoadSpline, corners: readonly Point2[]): void {
  const pts = spline.points;
  const last = pts.length - 1;
  // Along the runs: a third of the chord to the neighbouring control point.
  for (let i = 0; i <= last; i++) {
    const cp = pts[i];
    cp.mode = 'free';
    if (i > 0) cp.handleIn.copy(pts[i - 1].position).sub(cp.position).multiplyScalar(1 / 3);
    if (i < last) cp.handleOut.copy(pts[i + 1].position).sub(cp.position).multiplyScalar(1 / 3);
  }
  // Round each corner: control points 2i − 1 and 2i bracket corner i.
  for (let i = 1; i < corners.length - 1; i++) {
    const cur = corners[i];
    const [rIn, rOut] = reach(corners, i);
    const din = unit(cur[0] - corners[i - 1][0], cur[1] - corners[i - 1][1]);
    const dout = unit(corners[i + 1][0] - cur[0], corners[i + 1][1] - cur[1]);
    pts[2 * i - 1].handleOut.set(din[0] * rIn * HANDLE, 0, din[1] * rIn * HANDLE);
    pts[2 * i].handleIn.set(-dout[0] * rOut * HANDLE, 0, -dout[1] * rOut * HANDLE);
  }
}

function unit(x: number, z: number): [number, number] {
  const l = Math.hypot(x, z) || 1;
  return [x / l, z / l];
}

/** The whole width of a road class, back of footway to back of footway, m. */
export function classWidth(cls: RoadClassId): number {
  const c = ROAD_CLASSES[cls];
  return 2 * (c.medianWidth / 2 + c.lanesRight * c.laneWidth + c.shoulderWidth + CURB_WIDTH + c.sidewalkWidth);
}
