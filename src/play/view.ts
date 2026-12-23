/**
 * What is in the air between two pairs of hands (`throws.flights`): pizzas, hats, clamps, somebody's
 * arm. Each flight gets an object that looks like the thing the car was holding a moment ago; objects
 * are kept, because the next pizza will be along shortly.
 */
import { Group, Matrix4, type Object3D, Vector3 } from 'three';
import type { CarryId } from '../contracts/story';
import type { Flight, Throws } from './throws';

/** What lies flat and spins like a plate; the rest turns head over heels. */
const FLAT: Partial<Record<CarryId, true>> = { pizza: true, hat: true, clamp: true };

interface Shown {
  item: CarryId | null;
  object: Object3D | null;
}
const NOTHING: Flight = { item: null, position: { x: 0, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, spin: 0 };

export class FlightView {
  readonly root = new Group();
  private readonly shown: Shown[] = [];
  /** What hangs about (`throws.loose`): upright, turning a little. */
  private readonly hung: Shown[] = [];
  private readonly kept = new Map<CarryId, Object3D[]>();
  private readonly up = new Vector3();
  private readonly side = new Vector3();
  private readonly ahead = new Vector3();
  private readonly m = new Matrix4();
  private readonly turn = new Matrix4();

  constructor(private readonly make: (item: CarryId) => Object3D) {
    this.root.name = 'flights';
  }

  update(throws: Throws): void {
    this.draw(throws.flights, this.shown, false);
    this.draw(throws.loose, this.hung, true);
  }

  private draw(flights: readonly Flight[], shown: Shown[], upright: boolean): void {
    for (let i = 0; i < Math.max(flights.length, shown.length); i++) {
      const f = i < flights.length ? flights[i] : NOTHING;
      const s = (shown[i] ??= { item: null, object: null });
      if (s.item !== f.item) {
        if (s.object && s.item) {
          s.object.visible = false;
          this.shelf(s.item).push(s.object);
        }
        s.item = f.item;
        s.object = f.item ? (this.shelf(f.item).pop() ?? this.fresh(f.item)) : null;
        if (s.object) s.object.visible = true;
      }
      const { object } = s;
      if (!object || !f.item) continue;
      this.up.set(f.up.x, f.up.y, f.up.z).normalize();
      // Any direction square to up will do: it is about to spin.
      this.side.set(0.36, 0.48, 0.8).cross(this.up).normalize();
      this.ahead.crossVectors(this.side, this.up);
      this.m.makeBasis(this.side, this.up, this.ahead);
      this.m.multiply(upright || FLAT[f.item] ? this.turn.makeRotationY(f.spin) : this.turn.makeRotationX(f.spin * 0.6));
      this.m.setPosition(f.position.x, f.position.y, f.position.z);
      object.matrix.copy(this.m);
      object.matrixWorldNeedsUpdate = true;
    }
  }

  private fresh(item: CarryId): Object3D {
    const o = this.make(item);
    o.matrixAutoUpdate = false;
    this.root.add(o);
    return o;
  }

  private shelf(item: CarryId): Object3D[] {
    let s = this.kept.get(item);
    if (!s) this.kept.set(item, (s = []));
    return s;
  }
}
