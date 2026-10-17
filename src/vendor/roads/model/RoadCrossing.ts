import { uid } from '../core/uid';
import { clamp } from '../core/xz';

/**
 * A pedestrian crossing the user has put somewhere along a road.
 *
 * The other kind of crossing — the one at a junction arm — is *derived*: it
 * exists because the junction does, and where it goes falls out of the arm's
 * gate. This kind is authored, so it lives in the document beside the splines
 * and the sections rather than in the graph, and it is the only crossing a save
 * file has to describe.
 *
 * ## Why it is on the spline and not at a position
 *
 * A world position would come loose the moment the road under it moved. `u` is
 * normalised arc length, the same anchor a `ProfileSpan` boundary uses, and it
 * is re-anchored the same way when an edit changes the spline's length — so a
 * crossing stays the same distance along the road rather than sliding down it
 * as the user drags a control point at the far end.
 */
export interface RoadCrossing {
  id: string;
  /** Normalised arc length along the spline. */
  u: number;
  /**
   * Whether traffic gets a red light for it.
   *
   * On is a pelican: the road has its own signal group and the crossing walks
   * during the red. Off is a zebra, walked by looking — the drivers still stop
   * for anybody on it, because that is `Occupancy` and not a signal, but they
   * are never held for an empty crossing.
   */
  signals: boolean;
}

/** Keeps a crossing clear of the ends, where it would land inside a junction. */
const MIN_U = 1e-3;

/**
 * The crossings on one spline, ordered along it.
 *
 * Ordered because two of them are walked past in sequence and the footway is
 * split at each in turn; an unordered list would have to be sorted by every
 * consumer, and one that forgot would emit overlapping pieces of pavement.
 */
export class CrossingList {
  crossings: RoadCrossing[];

  constructor(crossings: RoadCrossing[] = []) {
    this.crossings = [...crossings].sort((a, b) => a.u - b.u);
  }

  get length(): number {
    return this.crossings.length;
  }

  add(u: number, signals = true): RoadCrossing {
    const crossing: RoadCrossing = { id: uid('x'), u: clamp(u, MIN_U, 1 - MIN_U), signals };
    this.crossings.push(crossing);
    this.crossings.sort((a, b) => a.u - b.u);
    return crossing;
  }

  remove(id: string): boolean {
    const i = this.crossings.findIndex((c) => c.id === id);
    if (i < 0) return false;
    this.crossings.splice(i, 1);
    return true;
  }

  byId(id: string): RoadCrossing | undefined {
    return this.crossings.find((c) => c.id === id);
  }

  /** The nearest crossing to a point on the spline, in `u`, or null. */
  nearest(u: number): RoadCrossing | null {
    let best: RoadCrossing | null = null;
    for (const c of this.crossings) {
      if (!best || Math.abs(c.u - u) < Math.abs(best.u - u)) best = c;
    }
    return best;
  }

  /** Re-anchor after an edit changed the spline's length; see `SectionList`. */
  rescale(oldLength: number, newLength: number): void {
    if (oldLength < 1e-6 || newLength < 1e-6) return;
    const ratio = oldLength / newLength;
    for (const c of this.crossings) c.u = clamp(c.u * ratio, MIN_U, 1 - MIN_U);
    this.crossings.sort((a, b) => a.u - b.u);
  }

  clone(): CrossingList {
    return new CrossingList(this.crossings.map((c) => ({ ...c })));
  }
}
