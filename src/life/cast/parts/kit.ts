/** What the bespoke people have in common: the body everybody has, in the detail a close-up needs. */
import { MODE, PuppetGeometryBuilder } from '../puppet/geometry';
import { INK, LIMB, REST } from '../puppet/layout';
import { shoes } from '../puppet/person';
import { along, curve, type Shape, type V3 } from '../puppet/shape';

const { sin, cos } = Math;

export interface BodyOptions {
  skirt?: boolean;
  legs?: boolean;
  /** Which legs wear no sock. */
  bareLegs?: readonly number[];
  shoes?: boolean;
  /** Ink of the hands and their palms (gloves). */
  hand?: number;
  palm?: number;
  /** Ears and nose of the standard head. */
  extras?: boolean;
  arms?: boolean;
}

/** Torso, head, arms, legs, hands and shoes of a person, on the standard nodes and hoses. */
export function body(b: PuppetGeometryBuilder, near: boolean, o: BodyOptions = {}): void {
  b.torso(near ? 24 : 9, near ? 1 : 0.5);
  if (o.skirt) b.skirt(near ? 28 : 9, near ? 7 : 2);
  b.head(near ? 30 : 11, near ? 21 : 8, (o.extras ?? true) && near, 14);
  if (o.arms ?? true) {
    for (const limb of [LIMB.armL, LIMB.armR]) b.hose(limb, near ? 10 : 5, near ? 6 : 2, near ? 10 : 3, INK.top, INK.skin);
    for (const right of [false, true]) b.hand(right, near ? 14 : 6, near ? 1 : 0.6, o.hand ?? INK.skin, near ? (o.palm ?? INK.palm) : (o.hand ?? INK.skin));
  }
  if (o.legs ?? true) for (const limb of [LIMB.legL, LIMB.legR]) b.hose(limb, near ? 11 : 5, near ? 7 : 2, near ? 7 : 1, INK.bottom, INK.skin, 0, 0.25, o.bareLegs?.includes(limb) ? MODE.plain : MODE.bare);
  if (o.shoes ?? true) shoes(b, near ? 16 : 6, near);
}

/** A point on the head (before the build), `yaw` to the puppet's left and `pitch` up from the middle of the face; `lift` metres out. */
export function onHead(yaw: number, pitch: number, lift = 0): V3 {
  // The head is a slightly square egg.
  const sq = (x: number, e: number) => Math.sign(x) * Math.abs(x) ** (2 / e);
  const c = sq(cos(pitch), 2.16);
  return [
    sq(sin(yaw), 2.12) * c * (REST.headW + lift),
    REST.headUp + sq(sin(pitch), 2.16) * (REST.headH + lift),
    sq(cos(yaw), 2.12) * c * (REST.headD + lift),
  ];
}

/** A lock of hair lying on the head: from one place to another by way of a third (yaw, pitch, lift), thick in the middle and pointed at the end. */
export function lock(s: Shape, a: V3, b: V3, c: V3, r: number, near: boolean, tip = 0.1): void {
  const n = near ? 3 : 1;
  s.tube(curve([onHead(...a), onHead(...b), onHead(...c)], n), along([r * 0.7, r, r * tip], n), { cap: near ? 2 : 1 });
}

export { shoes };
