/**
 * Places to start: Free Swing's rooftop spawn (DESIGN §12.1: the dive from orbit ends on a roof) and
 * the two spots the first-run tutorial needs (DESIGN §12.5).
 *
 * Both are checked with the movement's own aim assist (`sim/aim.ts`), so "a press fires a line here"
 * and "a press finds nothing here" mean what the hero will actually do.
 */
import type { CityLayout, Point2 } from '../../contracts/city';
import { STAND_HEIGHT, newPlayerSnapshot, type Hand, type TargetSnapshot } from '../../contracts/game';
import type { Vec3, WorldQuery } from '../../contracts/world';
import { newRayHit } from '../../contracts/world';
import { AimAssist, type AimState } from '../../sim/aim';
import { tuningFor } from '../../sim/tuning';
import { chartToLocal, localToChart } from '../chart';
import { avenueZs, chartDirection, districtSpan, groundPlacement } from './route';
import { roofAt } from './sparks';
import type { Placement } from './types';

interface Candidate {
  x: number;
  z: number;
  height: number;
  point: Vec3;
}

/** Roofs of the lots near chart (x, z), nearest first, between `lo` and `hi` metres up. */
function roofsNear(layout: CityLayout, query: WorldQuery, x: number, z: number, radius: number, lo: number, hi: number): Candidate[] {
  const lots = layout.lots
    .filter((l) => !l.landmark)
    .map((l) => ({ l, c: centroid(l.outline) }))
    .filter(({ c }) => Math.hypot(c[0] - x, c[1] - z) < radius)
    .sort((a, b) => Math.hypot(a.c[0] - x, a.c[1] - z) - Math.hypot(b.c[0] - x, b.c[1] - z));
  const out: Candidate[] = [];
  for (const { c } of lots) {
    const roof = roofAt(query, c[0], c[1]);
    if (roof && roof.height >= lo && roof.height <= hi) out.push({ x: c[0], z: c[1], height: roof.height, point: roof.point });
  }
  return out;
}

function centroid(outline: readonly Point2[]): Point2 {
  let x = 0;
  let z = 0;
  for (const p of outline) {
    x += p[0];
    z += p[1];
  }
  return [x / outline.length, z / outline.length];
}

/** Standing on a surface point, facing the chart direction (dx, dz). */
function standingOn(point: Vec3, dx: number, dz: number): Placement {
  const r = Math.hypot(point.x, point.y, point.z);
  const k = (r + STAND_HEIGHT) / r;
  const c = localToChart(point.x, point.y, point.z, { x: 0, y: 0, z: 0 });
  return { position: { x: point.x * k, y: point.y * k, z: point.z * k }, heading: chartDirection(c.x, c.z, dx, dz) };
}

/** Which hands would find an anchor for a hero standing at `p` facing `heading`. */
class AnchorProbe {
  private readonly aim: AimAssist;
  private readonly target: TargetSnapshot = newPlayerSnapshot().targetLeft;
  private readonly state: AimState = { position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, heading: { x: 1, y: 0, z: 0 }, altitude: STAND_HEIGHT, pairWith: null };

  constructor(query: WorldQuery) {
    this.aim = new AimAssist(query, tuningFor('standard'));
  }

  has(p: Vec3, heading: Vec3, hand: Hand, altitude: number): boolean {
    const s = this.state;
    s.position = p;
    s.heading = heading;
    const r = Math.hypot(p.x, p.y, p.z);
    s.up = { x: p.x / r, y: p.y / r, z: p.z / r };
    s.altitude = altitude;
    this.target.valid = false;
    this.aim.update(hand, s, this.target);
    return this.target.valid;
  }
}

/**
 * Free Swing's spawn: on a downtown roof west of the Needle, facing east along the avenues, with an
 * anchor in reach for both hands so the first press swings.
 */
export function findFreeSpawn(layout: CityLayout, query: WorldQuery): Placement {
  const probe = new AnchorProbe(query);
  const needle = layout.lots.find((l) => l.landmark === 'needle');
  const dt = districtSpan(layout, 'downtown');
  const [nx, nz] = needle ? centroid(needle.outline) : [(dt.x0 + dt.x1) / 2, 0];
  // East first (along the avenues, toward the Needle from the west), then the other ways round.
  const headings = [0, 1, 7, 2, 6, 4].map((k) => (k * Math.PI) / 4);
  let tries = 0;
  for (const c of roofsNear(layout, query, nx - 150, nz - 60, 420, 15, 135)) {
    for (const a of headings) {
      const spot = standingOn(c.point, Math.cos(a), Math.sin(a));
      // Open air ahead (the first view of the game is not a wall), and an anchor for each hand.
      if (!openAhead(query, spot, 45)) continue;
      if (probe.has(spot.position, spot.heading, 'left', STAND_HEIGHT) && probe.has(spot.position, spot.heading, 'right', STAND_HEIGHT)) return spot;
    }
    if (++tries >= 40) break;
  }
  // No roof fits (an unusual seed): the street west of the Needle.
  return groundPlacement(nx - 150, avenueZs(layout)[2], 1, 0);
}

/**
 * The tutorial's spots. `start` is the middle of midtown's central avenue, facing east: both hands
 * find anchors from the street. `turnSpot` is a roof with nothing to swing from in any direction, the
 * only kind of place where holding a side turns the hero (a press with an anchor in reach always
 * fires, DESIGN §2.1): the tallest roof in midtown or downtown with no anchor for either hand facing
 * any of eight ways.
 */
export function findTutorialSpots(layout: CityLayout, query: WorldQuery): { start: Placement; turnSpot: Placement | null } {
  const md = districtSpan(layout, 'midtown');
  const start = groundPlacement(md.x0 + 247, avenueZs(layout)[2], 1, 0);
  const probe = new AnchorProbe(query);
  const tall: Candidate[] = [];
  for (const id of ['midtown', 'downtown'] as const) {
    const span = districtSpan(layout, id);
    tall.push(...roofsNear(layout, query, (span.x0 + span.x1) / 2, 0, (span.x1 - span.x0) / 2 + 40, 30, 200));
  }
  tall.sort((a, b) => b.height - a.height);
  for (const c of tall.slice(0, 12)) {
    const spot = standingOn(c.point, 1, 0);
    let any = false;
    for (let k = 0; k < 8 && !any; k++) {
      const a = (k / 8) * Math.PI * 2;
      const heading = chartDirection(c.x, c.z, Math.cos(a), Math.sin(a));
      any = probe.has(spot.position, heading, 'left', STAND_HEIGHT) || probe.has(spot.position, heading, 'right', STAND_HEIGHT);
    }
    if (!any) return { start, turnSpot: spot };
  }
  return { start, turnSpot: null };
}

const hit = newRayHit();

/** Nothing in the way for `distance` metres ahead of a standing hero, at head height. */
function openAhead(query: WorldQuery, spot: Placement, distance: number): boolean {
  const p = spot.position;
  const r = Math.hypot(p.x, p.y, p.z);
  const from = { x: p.x * (1 + 1 / r), y: p.y * (1 + 1 / r), z: p.z * (1 + 1 / r) };
  return !query.raycast(from, spot.heading, distance, hit);
}

/** A chart point `h` metres up, planet-local (for callers that place things by the chart). */
export function chartPoint(x: number, h: number, z: number): Vec3 {
  return chartToLocal(x, h, z, { x: 0, y: 0, z: 0 });
}
