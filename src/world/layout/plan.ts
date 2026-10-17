/**
 * The street plan: where every road runs, in chart metres, before any geometry is made
 * (DESIGN §9.3, §9.4). Pure data and deterministic per seed.
 *
 * - Districts are six equal spans of x, in `DISTRICT_ORDER`, starting at `DISTRICT_ORIGIN_X`.
 * - Avenues run all the way round at `AVENUE_Z`.
 * - Streets run north–south from the northern outer avenue to the southern one, so both ends are
 *   tees; each district is cut into a whole number of blocks close to its `STREET_SPACING`, with
 *   the interior streets nudged a little per seed. The two streets inside the park stop at its
 *   edge, again in tees.
 * - The boulevard runs from a tee on the northern outer avenue to one on the southern, through
 *   `BOULEVARD_DISTRICTS`, as straight runs between its crossings. It crosses avenues mid-block and
 *   streets mid-way between avenues, so every junction it makes stands well clear of the grid's,
 *   and it bends only inside its own junctions, so every block it cuts stays convex.
 */
import type { DistrictId, DistrictSpan } from '../../contracts/city';
import { Rng, mixSeed } from '../../core/rng';
import { CIRCUMFERENCE } from '../chart';
import {
  AVENUE_Z,
  BOULEVARD_DISTRICTS,
  DISTRICT_LENGTH,
  DISTRICT_ORDER,
  DISTRICT_ORIGIN_X,
  PARK_AVENUES,
  PARK_BLOCKS_X,
  PARK_FIRST_BLOCK,
  STREET_JITTER,
  STREET_SPACING,
  type RoadClassId,
} from './params';

export interface PlanStreet {
  /** Index in west-to-east order round one period. */
  index: number;
  /** Centreline x, in [DISTRICT_ORIGIN_X, DISTRICT_ORIGIN_X + CIRCUMFERENCE). */
  x: number;
  cls: RoadClassId;
  /** Stretches of z the street covers, north to south. Normally one, from avenue to avenue. */
  spans: [number, number][];
}

/** A point the boulevard passes through: a crossing, or one of its two ends. */
export interface BoulevardWaypoint {
  x: number;
  z: number;
  /** What it crosses there: an avenue by index, a street by index, or an end tee on an avenue. */
  crosses: { avenue: number } | { street: number };
  end: boolean;
}

export interface StreetPlan {
  seed: number;
  districts: DistrictSpan[];
  /** Every street of one period, sorted by x. */
  streets: PlanStreet[];
  /** Index (into `streets`) of the first street of each district, in `DISTRICT_ORDER`. */
  districtFirstStreet: number[];
  boulevard: BoulevardWaypoint[];
  park: {
    /** Street indices bounding the park west and east. */
    westStreet: number;
    eastStreet: number;
    /** Avenue indices bounding it north and south. */
    northAvenue: number;
    southAvenue: number;
  };
}

/** The district a chart x falls in (any x; wrapped). */
export function districtAt(x: number): DistrictId {
  const rel = (((x - DISTRICT_ORIGIN_X) % CIRCUMFERENCE) + CIRCUMFERENCE) % CIRCUMFERENCE;
  return DISTRICT_ORDER[Math.min(DISTRICT_ORDER.length - 1, Math.floor(rel / DISTRICT_LENGTH))];
}

export function districtSpans(): DistrictSpan[] {
  return DISTRICT_ORDER.map((id, k) => ({
    id,
    x0: DISTRICT_ORIGIN_X + k * DISTRICT_LENGTH,
    x1: DISTRICT_ORIGIN_X + (k + 1) * DISTRICT_LENGTH,
  }));
}

export function generateStreetPlan(seed: number): StreetPlan {
  const rng = new Rng(mixSeed(seed, 0x57ee7));
  const districts = districtSpans();

  // Streets: a whole number of blocks per district, interior streets nudged per seed.
  const xs: number[] = [];
  const firsts: number[] = [];
  for (let k = 0; k < DISTRICT_ORDER.length; k++) {
    const id = DISTRICT_ORDER[k];
    const n = Math.max(1, Math.round(DISTRICT_LENGTH / STREET_SPACING[id]));
    const block = DISTRICT_LENGTH / n;
    firsts.push(xs.length);
    for (let i = 0; i < n; i++) {
      const jitter = i === 0 ? 0 : (rng.next() * 2 - 1) * STREET_JITTER;
      xs.push(districts[k].x0 + i * block + jitter);
    }
  }

  const parkDistrict = DISTRICT_ORDER.indexOf('park');
  const parkWest = firsts[parkDistrict] + PARK_FIRST_BLOCK;
  const parkEast = parkWest + PARK_BLOCKS_X;
  const [northAvenue, southAvenue] = PARK_AVENUES;

  const streets: PlanStreet[] = xs.map((x, index) => {
    const west = districtAt(x - 1);
    const east = districtAt(x + 1);
    const cls: RoadClassId = west === 'oldtown' && east === 'oldtown' ? 'lane' : 'street';
    const full: [number, number] = [AVENUE_Z[0], AVENUE_Z[AVENUE_Z.length - 1]];
    // Inside the park the street stops at the park's edge, so the park is one open space two
    // blocks by three; what is left of the street ends in a tee on the avenue either side.
    const spans: [number, number][] =
      index > parkWest && index < parkEast
        ? [
            [AVENUE_Z[0], AVENUE_Z[northAvenue]],
            [AVENUE_Z[southAvenue], AVENUE_Z[AVENUE_Z.length - 1]],
          ]
        : [full];
    return { index, x, cls, spans };
  });

  const boulevard = planBoulevard(rng, xs, firsts);
  return {
    seed,
    districts,
    streets,
    districtFirstStreet: firsts,
    boulevard,
    park: { westStreet: parkWest, eastStreet: parkEast, northAvenue, southAvenue },
  };
}

/**
 * The boulevard's waypoints: a staircase of crossings from the northern outer avenue to the
 * southern one. In each of the four rows between avenues it crosses one to three streets, at z
 * kept at least 55 m from either avenue, then crosses the next avenue in the middle of a block.
 * Straight runs between those points cross the grid at a spread of angles (about 13° to 50° off
 * the avenues), all far above the road generator's 12° floor.
 */
function planBoulevard(rng: Rng, xs: number[], firsts: number[]): BoulevardWaypoint[] {
  const westDistrict = DISTRICT_ORDER.indexOf(BOULEVARD_DISTRICTS[0]);
  const eastDistrict = DISTRICT_ORDER.indexOf(BOULEVARD_DISTRICTS[1]);
  const westBlocks = firsts[westDistrict + 1] - firsts[westDistrict];
  const span = firsts[eastDistrict + 1] - firsts[westDistrict];

  // Streets crossed per row: eight in all over the four rows, so the run is eight blocks long and
  // straddles the two districts.
  // Never the same count in every row: the angles the boulevard crosses at come from how far it
  // has to drop in each row, and a mix of one, two and three crossings gives a spread of them.
  const patterns = [
    [1, 2, 3, 2],
    [2, 3, 2, 1],
    [3, 2, 1, 2],
    [2, 1, 2, 3],
    [1, 3, 2, 2],
    [2, 2, 3, 1],
  ];
  const perRow = patterns[rng.int(0, patterns.length - 1)];
  const total = perRow.reduce((a, b) => a + b, 0);
  // Start so the run is centred on the boundary between the two districts, give or take a block.
  const startCol = Math.max(0, Math.min(span - total - 1, westBlocks - Math.round(total / 2) + rng.int(-1, 1)));
  let col = firsts[westDistrict] + startCol;

  const midBlock = (c: number) => (xs[c] + xs[c + 1]) / 2 + (rng.next() * 2 - 1) * 4;
  const out: BoulevardWaypoint[] = [{ x: midBlock(col), z: AVENUE_Z[0], crosses: { avenue: 0 }, end: true }];
  for (let row = 0; row < 4; row++) {
    const z0 = AVENUE_Z[row];
    const n = perRow[row];
    for (let k = 0; k < n; k++) {
      col += 1;
      // Spread the street crossings evenly through the middle of the gap between the avenues.
      const t = n === 1 ? 0.5 : k / (n - 1);
      const z = z0 + 58 + t * 34 + (rng.next() * 2 - 1) * 3;
      out.push({ x: xs[col], z, crosses: { street: col }, end: false });
    }
    const last = row === 3;
    out.push({ x: midBlock(col), z: AVENUE_Z[row + 1], crosses: { avenue: row + 1 }, end: last });
  }
  return out;
}

/** Street x for any index, extended periodically beyond one period. */
export function streetXAt(plan: StreetPlan, i: number): number {
  const n = plan.streets.length;
  const wraps = Math.floor(i / n);
  return plan.streets[i - wraps * n].x + wraps * CIRCUMFERENCE;
}
