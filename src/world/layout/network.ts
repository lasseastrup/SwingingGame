/**
 * The street plan as the road generator's network (src/vendor/roads), with a halo past both ends
 * of [0, CIRCUMFERENCE) so the pieces either side of the seam are built from identical
 * neighbourhoods (DESIGN §15.3).
 *
 * - Avenues are open splines from −HALO to CIRCUMFERENCE + HALO.
 * - Streets are repeated a period to the west and east wherever they fall inside the halo.
 * - The boulevard lies far from the seam and is laid once.
 *
 * Chart coordinates are the road generator's own frame: x east, y up, z south, metres, roads on
 * the XZ plane at y = 0.
 */
import { Vector3 } from 'three';
import type { RoadKind } from '../../contracts/city';
import { CIRCUMFERENCE } from '../chart';
import { RoadNetwork } from '../../vendor/roads/model/RoadNetwork';
import { makeProfile, type Profile } from '../../vendor/roads/model/Profile';
import type { RoadSpline } from '../../vendor/roads/model/RoadSpline';
import {
  AVENUE_Z,
  CORNER_RADIUS,
  CURB_HEIGHT,
  CURB_WIDTH,
  HALO,
  JUNCTION_CLEARANCE,
  ROAD_CLASSES,
  type RoadClassId,
} from './params';
import type { StreetPlan } from './plan';

/** What a spline in the network is, for everything downstream that is not the road generator. */
export interface RoadRecord {
  splineId: string;
  kind: RoadKind;
  cls: RoadClassId;
  /** Avenue index, street index (in the plan) or 0 for the boulevard. */
  index: number;
  /** For a street: which period copy (−1, 0, +1). Avenues and the boulevard: 0. */
  copy: number;
  /** For a street: which of its spans. */
  span: number;
}

export interface CityNetwork {
  network: RoadNetwork;
  records: Map<string, RoadRecord>;
  profiles: Record<RoadClassId, Profile>;
}

/**
 * How far each bend of the boulevard reaches either side of its crossing, m. Inside every junction
 * the boulevard makes (whose trim along the boulevard is well over this), so its meshed stretches
 * are dead straight and the blocks they bound are convex.
 */
export const BOULEVARD_BEND = 9;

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
  const add = (points: Vector3[], cls: RoadClassId, record: Omit<RoadRecord, 'splineId' | 'kind' | 'cls'>): RoadSpline => {
    const spline = network.addSpline(points, `${cls}-${record.index}${record.copy ? `@${record.copy}` : ''}${record.span ? `/${record.span}` : ''}`);
    network.sectionList(spline.id).spans[0].profileId = profiles[cls].id;
    records.set(spline.id, { splineId: spline.id, kind: ROAD_CLASSES[cls].kind, cls, ...record });
    return spline;
  };

  // Avenues: two control points each, so they are exactly straight.
  AVENUE_Z.forEach((z, index) => {
    add([new Vector3(-HALO, 0, z), new Vector3(CIRCUMFERENCE + HALO, 0, z)], 'avenue', { index, copy: 0, span: 0 });
  });

  // Streets, with their period copies inside the halo.
  for (const copy of [-1, 0, 1]) {
    for (const s of plan.streets) {
      const x = s.x + copy * CIRCUMFERENCE;
      if (x < -HALO || x > CIRCUMFERENCE + HALO) continue;
      s.spans.forEach(([z0, z1], span) => {
        add([new Vector3(x, 0, z0), new Vector3(x, 0, z1)], s.cls, { index: s.index, copy, span });
      });
    }
  }

  // The boulevard: straight runs between waypoints, each bend a short curve inside its junction.
  const boulevard = add(boulevardPoints(plan), 'boulevard', { index: 0, copy: 0, span: 0 });
  shapeBoulevard(boulevard);
  network.touchSpline(boulevard.id);

  return { network, records, profiles };
}

/**
 * The boulevard's control points: its two ends, and a pair either side of every interior waypoint,
 * `BOULEVARD_BEND` back along the run in and forward along the run out.
 */
function boulevardPoints(plan: StreetPlan): Vector3[] {
  const w = plan.boulevard;
  const points: Vector3[] = [new Vector3(w[0].x, 0, w[0].z)];
  for (let i = 1; i < w.length - 1; i++) {
    const p = new Vector3(w[i].x, 0, w[i].z);
    const din = p.clone().sub(new Vector3(w[i - 1].x, 0, w[i - 1].z)).normalize();
    const dout = new Vector3(w[i + 1].x, 0, w[i + 1].z).sub(p).normalize();
    points.push(p.clone().addScaledVector(din, -BOULEVARD_BEND), p.clone().addScaledVector(dout, BOULEVARD_BEND));
  }
  const last = w[w.length - 1];
  points.push(new Vector3(last.x, 0, last.z));
  return points;
}

/**
 * Handles that make every run between bends exactly straight (each handle a third of its chord,
 * along the chord) and every bend a smooth curve tangent to both runs. Set by hand ('free'), so the
 * spline's automatic handles do not round the runs off.
 */
function shapeBoulevard(spline: RoadSpline): void {
  const pts = spline.points;
  for (let i = 0; i < pts.length; i++) {
    const cp = pts[i];
    cp.mode = 'free';
    const prev = pts[i - 1];
    const next = pts[i + 1];
    // Points come in pairs round each bend: (end), (in, out), (in, out), ..., (end). A point whose
    // index is odd is the "in" of a bend: straight run behind it, bend ahead of it.
    const isIn = i % 2 === 1 && i < pts.length - 1;
    const isOut = i % 2 === 0 && i > 0 && i < pts.length - 1;
    if (prev) {
      const chord = cp.position.clone().sub(prev.position);
      const len = chord.length();
      const dir = chord.normalize();
      if (isOut) {
        // The bend's far end: the handle runs back along the run out.
        const next2 = pts[i + 1].position.clone().sub(cp.position).normalize();
        cp.handleIn.copy(next2).multiplyScalar(-BOULEVARD_BEND * 0.55);
      } else {
        cp.handleIn.copy(dir).multiplyScalar(-len / 3);
      }
    }
    if (next) {
      const chord = next.position.clone().sub(cp.position);
      const len = chord.length();
      const dir = chord.normalize();
      if (isIn) {
        // The bend's near end: the handle runs on along the run in.
        const back = cp.position.clone().sub(pts[i - 1].position).normalize();
        cp.handleOut.copy(back).multiplyScalar(BOULEVARD_BEND * 0.55);
      } else {
        cp.handleOut.copy(dir).multiplyScalar(len / 3);
      }
    }
  }
}

/** The whole width of a road class, back of footway to back of footway, m. */
export function classWidth(cls: RoadClassId): number {
  const c = ROAD_CLASSES[cls];
  return 2 * (c.medianWidth / 2 + c.lanesRight * c.laneWidth + c.shoulderWidth + CURB_WIDTH + c.sidewalkWidth);
}
