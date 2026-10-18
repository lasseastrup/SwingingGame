/**
 * The city layout: what the layout and roads workstream hands to the buildings workstream and to
 * gameplay (DESIGN §9.3–§9.5). All coordinates are **chart metres** (see `world/chart.ts`):
 * the origin at the city's centre, x east, z south.
 *
 * Owned by the orchestrator: change requests go through it (PLAN §3).
 */

export type DistrictId = 'downtown' | 'midtown' | 'oldtown' | 'park' | 'harbour' | 'residential';

/** A chart point (x, z) in metres. */
export type Point2 = [number, number];

export type LandmarkKind = 'needle' | 'crane' | 'waterTower';

export interface Lot {
  id: number;
  district: DistrictId;
  /**
   * The lot's outline: a simple polygon in chart metres with a positive shoelace area
   * (Σ xᵢ·zᵢ₊₁ − xᵢ₊₁·zᵢ > 0), no repeated closing point, edges at least 0.3 m, and no interior
   * angle under 70°.
   */
  outline: Point2[];
  /** Edge i (outline[i] → outline[i + 1]) faces the street: the front door goes on it. */
  frontEdge: number;
  /** Storey range for the building, from its district and the fall-off toward the city's edge. */
  storeys: [min: number, max: number];
  /** Seed for everything random about the building on this lot. */
  seed: number;
  /** Set when the lot is reserved for a landmark rather than an ordinary building. */
  landmark?: LandmarkKind;
}

export type RoadKind = 'avenue' | 'street' | 'boulevard';

/**
 * What a road is in the city's plan (DESIGN §9.3): the Ring round downtown, a radial avenue, the
 * Edge Road round the city, or a neighbourhood's street.
 */
export type RoadRole = 'ring' | 'radial' | 'edge' | 'street';

/** A street's centreline, for gameplay: laying courses, placing sparks, reading the map. */
export interface StreetLine {
  id: string;
  kind: RoadKind;
  role: RoadRole;
  /** Centreline in chart metres, sampled at most 10 m apart. */
  points: Point2[];
  /** True for the loops: the Ring and the Edge Road. */
  closed: boolean;
  /** Kerb-to-kerb width in chart metres. */
  width: number;
  /** For a neighbourhood's street, the district it runs through. */
  district?: DistrictId;
}

/** Where a district is: the pieces of the city between roads that belong to it, along the roads' centrelines. */
export interface DistrictArea {
  id: DistrictId;
  polygons: Point2[][];
}

export interface CityLayout {
  seed: number;
  districts: DistrictArea[];
  lots: Lot[];
  /** Open ground with no buildings (parks, plazas), as outlines in chart metres. */
  parks: Point2[][];
  streets: StreetLine[];
  /** The edge of the city's flat ground, a closed outline in chart metres (positive area). */
  outline: Point2[];
}

/** Twice the signed area of an outline by the shoelace formula (positive for a valid lot). */
export function shoelace2(outline: Point2[]): number {
  let a = 0;
  for (let i = 0; i < outline.length; i++) {
    const [x0, z0] = outline[i];
    const [x1, z1] = outline[(i + 1) % outline.length];
    a += x0 * z1 - x1 * z0;
  }
  return a;
}
