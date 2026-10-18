/**
 * The numbers the city is laid out with (DESIGN §9.3, §9.4): where the Ring and the radials run,
 * how far apart the streets are in each district, what each class of road looks like across, and
 * how tall each district builds. Everything here is chart metres (see `world/chart.ts`), with the
 * origin at the city's centre.
 */
import type { DistrictId, RoadKind } from '../../contracts/city';

/** The Ring: an octagon round downtown, its corners this far from the centre (give or take). */
export const RING_RADIUS = 200;
export const RING_JITTER = 8;
/** Radial avenues, one from each corner of the Ring out to the Edge Road. */
export const RADIALS = 8;
/** How far a radial may turn off the line through its corner (degrees). */
export const RADIAL_JITTER_DEG = 4;

/**
 * The Edge Road runs this far inside the city's outline: inland just clear of the edge, at the shore
 * far enough in to leave the quays between it and the water.
 */
export const EDGE_INSET_INLAND = 15;
export const EDGE_INSET_SHORE = 46;
/** Corners of the Edge Road are about this far apart: it follows the outline in short runs. */
export const EDGE_STEP = 45;

/**
 * Street spacing (centreline to centreline) in each district's grid. A neighbourhood's grid is
 * turned to suit its cell; its cross streets are spaced by the inner district's number.
 */
export const STREET_SPACING: Record<DistrictId, number> = {
  // Centred on the city's centre, 110 m keeps downtown's streets clear of the Ring's corners.
  downtown: 110,
  park: 110,
  midtown: 100,
  residential: 96,
  harbour: 118,
  oldtown: 76,
};

/** A neighbourhood's grid turns up to this far from square to its cell (degrees). */
export const GRID_TURN_DEG = 12;
/** No street meets another road at a sharper angle than this (degrees). */
export const MIN_CROSSING_DEG = 38;
/** Junctions along any road stay at least this far apart (centre to centre). */
export const MIN_JUNCTION_GAP = 34;
/** Streets shorter than this are left out. */
export const MIN_STREET = 44;
/** Grid lines keep at least this far from a corner of their cell. */
export const CORNER_KEEP = 30;

/** A neighbourhood is split into an inner and an outer district about this far from the centre. */
export const BAND_RADIUS = 330;
/** ... when it reaches at least this far beyond the band; otherwise it is one district. */
export const BAND_MIN_DEPTH = 110;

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

// ---------------------------------------------------------------------------------------------
// Lots

export interface LotStyle {
  /** How deep lots run back from the front, m (the block's middle is left as a courtyard). */
  depth: number;
  /** Street frontage of one lot, m. */
  frontage: [min: number, max: number];
  /** Gap left between neighbouring lots, m. */
  gap: number;
  /** Storeys near the centre; the fall-off toward the city's edge scales these down. */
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

/** The quays between the Edge Road and the water are the harbour's (where its cranes stand). */
export const QUAY_DISTRICT: DistrictId = 'harbour';

/** How far a lot is kept back from the back of the footway, m (the contract asks for ≥ 1). */
export const LOT_SETBACK = 1.25;

/** Heights fall off from the centre: this much lower at `FALLOFF_RADIUS` than within `FALLOFF_START`. */
export const EDGE_FALLOFF = 0.5;
export const FALLOFF_START = 150;
export const FALLOFF_RADIUS = 520;

/** Interior angles under this are cut off (contract: none under 70°). */
export const MIN_LOT_ANGLE_DEG = 72;

/**
 * Lots narrower than this (m) are dropped: a building stands 1.45 m in from its lot on every side, so a
 * narrower lot leaves a wall of a few metres or none at all.
 */
export const MIN_LOT_WIDTH = 7;

