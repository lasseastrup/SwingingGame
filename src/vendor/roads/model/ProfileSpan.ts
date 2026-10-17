import { uid } from '../core/uid';
import { clamp } from '../core/xz';

/**
 * A stretch of one spline that carries a particular cross-section — what the
 * user selects and edits when they "select a section to customise".
 */
export interface ProfileSpan {
  id: string;
  /** Normalised arc length, inclusive start. */
  uStart: number;
  /** Normalised arc length, exclusive end. */
  uEnd: number;
  profileId: string;
  /**
   * Length in metres over which this span's profile blends in from the
   * previous one. Gives lane widenings and sidewalk starts a taper instead of a
   * step change.
   */
  transition: number;
}

const MIN_SPAN_U = 1e-3;

/**
 * The ordered, gap-free list of sections covering one spline's `[0, 1]`.
 *
 * The invariant "contiguous and covering" is maintained by every mutation, so
 * `spanAt` can never miss and the mesh builder never has to handle a hole.
 */
export class SectionList {
  spans: ProfileSpan[];

  constructor(defaultProfileId: string, spans?: ProfileSpan[]) {
    this.spans = spans?.length
      ? spans
      : [{ id: uid('sec'), uStart: 0, uEnd: 1, profileId: defaultProfileId, transition: 8 }];
  }

  spanAt(u: number): ProfileSpan {
    const t = clamp(u, 0, 1);
    for (const s of this.spans) {
      if (t >= s.uStart && t < s.uEnd) return s;
    }
    return this.spans[this.spans.length - 1];
  }

  spanById(id: string): ProfileSpan | undefined {
    return this.spans.find((s) => s.id === id);
  }

  indexOf(id: string): number {
    return this.spans.findIndex((s) => s.id === id);
  }

  /**
   * Cut the span containing `u` in two. The new (later) span inherits the
   * profile, so splitting alone changes nothing visually — the user then edits
   * one half. Returns null if `u` is too close to an existing boundary.
   */
  splitAt(u: number): ProfileSpan | null {
    const t = clamp(u, 0, 1);
    const i = this.spans.findIndex((s) => t > s.uStart + MIN_SPAN_U && t < s.uEnd - MIN_SPAN_U);
    if (i < 0) return null;

    const original = this.spans[i];
    const created: ProfileSpan = {
      id: uid('sec'),
      uStart: t,
      uEnd: original.uEnd,
      profileId: original.profileId,
      transition: original.transition,
    };
    original.uEnd = t;
    this.spans.splice(i + 1, 0, created);
    return created;
  }

  /** Remove a boundary by absorbing a span into its predecessor. */
  merge(id: string): boolean {
    const i = this.indexOf(id);
    if (i <= 0) return false;
    this.spans[i - 1].uEnd = this.spans[i].uEnd;
    this.spans.splice(i, 1);
    return true;
  }

  /**
   * Rescale boundaries when the spline's length changes.
   *
   * Section boundaries are stored in `u`, but a user dragging a control point
   * changes the spline's length, which would slide every boundary along the
   * road. Storing the boundary distance from the start and re-normalising keeps
   * sections anchored where the user put them.
   */
  rescale(oldLength: number, newLength: number): void {
    if (oldLength < 1e-6 || newLength < 1e-6) return;
    const ratio = oldLength / newLength;
    for (let i = 0; i < this.spans.length - 1; i++) {
      const boundary = clamp(this.spans[i].uEnd * ratio, MIN_SPAN_U, 1 - MIN_SPAN_U);
      this.spans[i].uEnd = boundary;
      this.spans[i + 1].uStart = boundary;
    }
    this.spans[0].uStart = 0;
    this.spans[this.spans.length - 1].uEnd = 1;
    this.enforceOrder();
  }

  /** Every internal boundary `u`, for forcing mesh samples onto section edges. */
  boundaries(): number[] {
    return this.spans.slice(0, -1).map((s) => s.uEnd);
  }

  /** Drop any span that has been squeezed below the minimum width. */
  private enforceOrder(): void {
    for (let i = this.spans.length - 1; i > 0; i--) {
      if (this.spans[i].uEnd - this.spans[i].uStart < MIN_SPAN_U) {
        this.spans[i - 1].uEnd = this.spans[i].uEnd;
        this.spans.splice(i, 1);
      }
    }
  }

  clone(): SectionList {
    return new SectionList(
      this.spans[0].profileId,
      this.spans.map((s) => ({ ...s })),
    );
  }
}
