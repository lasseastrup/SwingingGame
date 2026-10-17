import { Vector3 } from 'three';
import { uid } from '../core/uid';

/**
 * How a point's Bezier handles behave when the point or its neighbours move.
 *
 * `auto` is the default and is what makes the tool feel like "just click some
 * points and get a road" — handles are derived from the neighbours so the user
 * never has to think about tangents until they want to.
 */
export type HandleMode = 'auto' | 'aligned' | 'free';

export interface ControlPointJSON {
  id: string;
  p: [number, number, number];
  hIn: [number, number, number];
  hOut: [number, number, number];
  mode: HandleMode;
}

export class ControlPoint {
  readonly id: string;

  /** World position. */
  readonly position = new Vector3();

  /** Handle offsets, **relative to `position`**, pointing away from the point. */
  readonly handleIn = new Vector3();
  readonly handleOut = new Vector3();

  mode: HandleMode = 'auto';

  constructor(position?: Vector3, id?: string) {
    this.id = id ?? uid('p');
    if (position) this.position.copy(position);
  }

  /** World-space position of the incoming Bezier control point. */
  controlIn(target = new Vector3()): Vector3 {
    return target.copy(this.position).add(this.handleIn);
  }

  /** World-space position of the outgoing Bezier control point. */
  controlOut(target = new Vector3()): Vector3 {
    return target.copy(this.position).add(this.handleOut);
  }

  /**
   * Move one handle and mirror it onto the other according to `mode`.
   * `aligned` keeps the opposite handle's *length* but flips its direction, so
   * a user can shape one side of a curve without destroying the other.
   */
  setHandle(which: 'in' | 'out', offset: Vector3): void {
    const target = which === 'in' ? this.handleIn : this.handleOut;
    const other = which === 'in' ? this.handleOut : this.handleIn;
    target.copy(offset);

    if (this.mode === 'aligned') {
      const otherLen = other.length();
      if (otherLen > 1e-6 && offset.lengthSq() > 1e-12) {
        other.copy(offset).normalize().multiplyScalar(-otherLen);
      }
    } else if (this.mode === 'auto') {
      // Touching a handle is an explicit override; stop deriving it.
      this.mode = 'aligned';
      const otherLen = other.length() || offset.length();
      if (offset.lengthSq() > 1e-12) {
        other.copy(offset).normalize().multiplyScalar(-otherLen);
      }
    }
  }

  clone(): ControlPoint {
    const cp = new ControlPoint(this.position, this.id);
    cp.handleIn.copy(this.handleIn);
    cp.handleOut.copy(this.handleOut);
    cp.mode = this.mode;
    return cp;
  }

  toJSON(): ControlPointJSON {
    return {
      id: this.id,
      p: [this.position.x, this.position.y, this.position.z],
      hIn: [this.handleIn.x, this.handleIn.y, this.handleIn.z],
      hOut: [this.handleOut.x, this.handleOut.y, this.handleOut.z],
      mode: this.mode,
    };
  }

  static fromJSON(j: ControlPointJSON): ControlPoint {
    const cp = new ControlPoint(new Vector3(...j.p), j.id);
    cp.handleIn.set(...j.hIn);
    cp.handleOut.set(...j.hOut);
    cp.mode = j.mode;
    return cp;
  }
}
