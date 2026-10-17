/**
 * The numbers the city is laid out with (DESIGN §9.3, §9.4): where the avenues run, how far apart
 * the streets are in each district, what each class of road looks like across, and how tall each
 * district builds. Everything here is chart metres (see `world/chart.ts`).
 */
import type { DistrictId, RoadKind } from '../../contracts/city';
import { BELT_HALF_WIDTH_Z, CIRCUMFERENCE } from '../chart';

/**
 * The districts in order eastward round the belt, starting at `DISTRICT_ORIGIN_X`.
 *
 * Chosen so the skyline makes one wave per lap and the hard districts are never back to back:
 * the towers of downtown give way to the park (a breather ringed by tall buildings, like a central
 * park), then midtown and residential step the heights down, the harbour is the low, sparse
 * stretch where you have to plan a line, and the old town's low roofs lead back up to downtown,
 * which stands over them. Going west, it is the same wave the other way round.
 */
export const DISTRICT_ORDER: readonly DistrictId[] = ['downtown', 'park', 'midtown', 'residential', 'harbour', 'oldtown'];

/** Every district is the same length: a sixth of the way round. */
export const DISTRICT_LENGTH = CIRCUMFERENCE / DISTRICT_ORDER.length;

/**
 * Chart x where downtown starts. Not zero, so the seam at x = 0 falls part-way into a block rather
 * than on a street: no junction, edge or lot then has its centre within a few metres of the seam,
 * where floating point would decide which copy is kept.
 */
export const DISTRICT_ORIGIN_X = 27;

/** Avenue centrelines (chart z): five, 150 m apart; the outer two follow the belt's edges. */
export const AVENUE_Z: readonly number[] = [-300, -150, 0, 150, 300];

/** The belt's flattened ground ends here (|z|); lots keep `BELT_EDGE_MARGIN` inside it. */
export const BELT_EDGE_Z = BELT_HALF_WIDTH_Z;
export const BELT_EDGE_MARGIN = 1.5;

/**
 * Street spacing (centreline to centreline) aimed for in each district. Each district is cut into
 * a whole number of blocks as close to this as fits, so district boundaries fall on streets.
 */
export const STREET_SPACING: Record<DistrictId, number> = {
  downtown: 120,
  park: 120,
  midtown: 108,
  residential: 100,
  harbour: 128,
  oldtown: 82,
};

/**
 * How far an interior street may move off its regular position, per seed (m). Zero: a regular grid
 * per district repeats the same junctions and the same block-long stretches of road, which are then
 * built once and moved (`roads/flat.ts`), and that is most of the city's build time. Seeds still
 * differ in their lots, heights, landmarks and the boulevard's path.
 */
export const STREET_JITTER = 0;

/**
 * The park: blocks [first, first + 3) of the park district along x, and the two avenue gaps either
 * side of the equator along z, so it is two blocks by three with the central avenue crossing it.
 */
export const PARK_FIRST_BLOCK = 2;
export const PARK_BLOCKS_X = 3;
/** The park lies between these two avenues (indices into AVENUE_Z). */
export const PARK_AVENUES: readonly [number, number] = [1, 3];

/** The two districts the boulevard weaves through, west to east. */
export const BOULEVARD_DISTRICTS: readonly [DistrictId, DistrictId] = ['midtown', 'residential'];

// ---------------------------------------------------------------------------------------------
// Road classes

/** A road class across: what `makeProfile` is given, plus the class it belongs to. */
export interface RoadClass {
  kind: RoadKind;
  name: string;
  lanesLeft: number;
  lanesRight: number;
  laneWidth: number;
  medianWidth: number;
  shoulderWidth: number;
  sidewalkWidth: number;
  /** Signed limit for the traffic layer, m/s. */
  speedLimit: number;
  /** How much traffic prefers it at a junction (the road generator's `Profile.weight`). */
  weight: number;
}

export type RoadClassId = 'avenue' | 'street' | 'lane' | 'boulevard';

/**
 * The road classes. Kerbs are the road generator's defaults (0.15 m high, 0.3 m wide); roads are
 * flat across (no camber), which suits the low-poly look and lets the sweep pave a carriageway as
 * one plane.
 *
 * Kerb-to-kerb plus footways, the whole width is 21.4 m for an avenue, 13.1 m for a street,
 * 11.3 m for an old-town lane and 26.4 m for the boulevard. With lots set back from the footway,
 * that keeps facade-to-facade canyons inside the 16–30 m DESIGN asks for (a little under in the
 * old town, whose narrow streets are the point).
 */
export const ROAD_CLASSES: Record<RoadClassId, RoadClass> = {
  avenue: {
    kind: 'avenue',
    name: 'Avenue',
    lanesLeft: 2,
    lanesRight: 2,
    laneWidth: 3.5,
    medianWidth: 0,
    shoulderWidth: 0.4,
    sidewalkWidth: 3.0,
    speedLimit: 13.9,
    weight: 2,
  },
  street: {
    kind: 'street',
    name: 'Street',
    lanesLeft: 1,
    lanesRight: 1,
    laneWidth: 3.25,
    medianWidth: 0,
    shoulderWidth: 0.5,
    sidewalkWidth: 2.5,
    speedLimit: 11.1,
    weight: 1,
  },
  lane: {
    kind: 'street',
    name: 'Old-town street',
    lanesLeft: 1,
    lanesRight: 1,
    laneWidth: 3.0,
    medianWidth: 0,
    shoulderWidth: 0.35,
    sidewalkWidth: 2.0,
    speedLimit: 8.3,
    weight: 0.8,
  },
  boulevard: {
    kind: 'boulevard',
    name: 'Boulevard',
    lanesLeft: 2,
    lanesRight: 2,
    laneWidth: 3.5,
    medianWidth: 4.0,
    shoulderWidth: 0.4,
    sidewalkWidth: 3.5,
    speedLimit: 13.9,
    weight: 2,
  },
};

/** Kerb height and width (the road generator's defaults, restated because lots measure from them). */
export const CURB_HEIGHT = 0.15;
export const CURB_WIDTH = 0.3;

/** Half the whole width of a road class: centreline to the back of its footway. */
export function halfWidth(c: RoadClass): number {
  return c.medianWidth / 2 + c.lanesRight * c.laneWidth + c.shoulderWidth + CURB_WIDTH + c.sidewalkWidth;
}

/** Half the kerb-to-kerb width. */
export function halfCarriageway(c: RoadClass): number {
  return c.medianWidth / 2 + c.lanesRight * c.laneWidth + c.shoulderWidth;
}

/** Junction kerb radius (m) and the breathing room added to every trim. */
export const CORNER_RADIUS = 5;
export const JUNCTION_CLEARANCE = 1;

/**
 * How far past both ends of [0, CIRCUMFERENCE) the network is generated, so the pieces either side
 * of the seam are built from identical neighbourhoods (DESIGN §15.3). Three blocks is plenty: a
 * junction's geometry depends on its neighbours one block away at most.
 */
export const HALO = 380;

// ---------------------------------------------------------------------------------------------
// Lots

export interface LotStyle {
  /** How deep lots run back from the front, m (the block's middle is left as a courtyard). */
  depth: number;
  /** Street frontage of one lot, m. */
  frontage: [min: number, max: number];
  /** Gap left between neighbouring lots, m. */
  gap: number;
  /** Storeys at the equator; the fall-off toward the belt's edges scales these down. */
  storeys: [min: number, max: number];
}

/** ~3.3 m per storey; the heights in DESIGN §9.4 divided by that. */
export const STOREY_HEIGHT = 3.3;

export const LOT_STYLE: Record<DistrictId, LotStyle> = {
  // Few big tower lots, 60–150 m.
  downtown: { depth: 56, frontage: [44, 64], gap: 7, storeys: [18, 45] },
  // Tall buildings ringing the park.
  park: { depth: 40, frontage: [30, 48], gap: 5, storeys: [10, 28] },
  // Office blocks, 25–80 m.
  midtown: { depth: 38, frontage: [26, 42], gap: 4, storeys: [8, 24] },
  // Five to fourteen storeys, 15–45 m.
  residential: { depth: 30, frontage: [22, 34], gap: 4, storeys: [5, 14] },
  // Warehouses, 8–20 m.
  harbour: { depth: 50, frontage: [40, 72], gap: 6, storeys: [2, 6] },
  // Three to seven storeys on narrow frontages.
  oldtown: { depth: 22, frontage: [12, 20], gap: 0.6, storeys: [3, 7] },
};

/**
 * Districts that build on the fringe beyond the outer avenues, up to the belt's edge: the harbour's
 * quays (where its cranes stand). Elsewhere the strip is left open, as a promenade along the city's
 * edge, which keeps the building count near DESIGN's 1,300.
 */
export const FRINGE_DISTRICTS: readonly DistrictId[] = ['harbour'];

/** How far a lot is kept back from the back of the footway, m (the contract asks for ≥ 1). */
export const LOT_SETBACK = 1.25;

/** Heights fall off toward the belt's edges: this much lower at |z| = 300 than at the equator. */
export const EDGE_FALLOFF = 0.45;

/** Reference |z| for the fall-off (the outer avenues). */
export const FALLOFF_Z = 300;

/** Interior angles under this are cut off (contract: none under 70°). */
export const MIN_LOT_ANGLE_DEG = 72;

/** Halo-free sanity: the belt's flattened ground, for tests. */
export const BELT_LIMIT_Z = BELT_EDGE_Z - BELT_EDGE_MARGIN;
