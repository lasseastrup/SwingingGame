/** What the bespoke people have in common: the body everybody has, in the detail a close-up needs. */
import { MODE, PuppetGeometryBuilder, bodyRadius } from '../puppet/geometry';
import { INK, LIMB, NODE, REST } from '../puppet/layout';
import { shoes } from '../puppet/person';
import { P, hangNode, nodes, setNode, toBody, type Point, type Stand } from '../puppet/rig';
import { along, curve, type Shape, type V3 } from '../puppet/shape';
import { hypot } from '../puppet/hypot';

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

/** The same on a head of a certain build (`Look.head`), for what hangs on a node of its own rather than on the head's. */
export function onSkull(h: readonly [number, number, number, number], yaw: number, pitch: number, lift = 0): V3 {
  const [x, y, z] = onHead(yaw, pitch, lift);
  const low = soft(0, 1, (REST.headUp - y) / REST.headH);
  return [x * h[0] * (1 + h[3] * 0.24 * low), (y - REST.headUp) * h[1] + REST.headUp * h[1], z * h[2] * (1 + h[3] * 0.16 * low)];
}

/** A lock of hair lying on the head: from one place to another by way of a third (yaw, pitch, lift), thick in the middle and pointed at the end. */
export function lock(s: Shape, a: V3, b: V3, c: V3, r: number, near: boolean, tip = 0.1): void {
  const n = near ? 3 : 1;
  s.tube(curve([onHead(...a), onHead(...b), onHead(...c)], n), along([r * 0.7, r, r * tip], n), { cap: near ? 2 : 1 });
}

/** Turns something that faces +z to face a direction: `rot` for blobs and boxes. */
export function facing(n: V3): V3 {
  const l = hypot(n[0], n[1], n[2]) || 1;
  return [-Math.asin(n[1] / l), Math.atan2(n[0], n[2]), 0];
}

/** Which way the head's surface faces at a yaw and pitch. */
export function outOf(yaw: number, pitch: number): V3 {
  const a = onHead(yaw, pitch, 0);
  const b = onHead(yaw, pitch, 0.02);
  return [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
}

/** Let the pieces added since `from` bend: each ring hangs on the nodes its height says (node, other, how much of it). */
export function bend(s: Shape, from: number, hang: (y: number, z: number) => [number, number, number]): void {
  for (let i = from; i < s.rings.length; i++) {
    const r = s.rings[i];
    const [node, node2, blend] = hang(r.cy, r.cz);
    r.style = { ...r.style, node, node2, blend };
  }
}

/** What makes a torso: chest, belly, hips and depth (`Look.body`), and how far the belly goes ahead (`Look.belly`). */
export interface Girth {
  readonly body: readonly [number, number, number, number];
  readonly belly: number;
}

/**
 * A point on the shirt of somebody of that girth, `lift` metres off it: at a height, `yaw` to the
 * left of the front. The arithmetic is the vertex shader's (material.ts), so aprons and buttons lie on it.
 */
export function onBody(g: Girth, y: number, yaw: number, lift = 0): V3 {
  const w = (c: number, k: number) => Math.exp(-(((y - c) / k) ** 2));
  const [a, b, c] = [w(0.84, 0.17), w(0.6, 0.13), w(0.42, 0.12)];
  const r = bodyRadius(y) * 1.03 * ((a * g.body[0] + b * g.body[1] + c * g.body[2]) / (a + b + c));
  const ahead = soft(-0.4, 1, cos(yaw));
  return [sin(yaw) * (r + lift), y, cos(yaw) * (r * g.body[3] + lift) + g.belly * Math.exp(-(((y - 0.59) / 0.15) ** 2)) * ahead];
}

/** How much of the chest (rather than the hips) moves the torso at a height. */
export const chestAt = (y: number): number => soft(0.46, 0.82, y);

/** 0 at a, 1 at b, smoothly. */
export const soft = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------------------------------------
// Placing free nodes, once the body has been posed

/** Put a node on another at a point of it, turned there. Its own origin comes to lie on that point. */
export function attach(node: number, parent: number, x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0, k = 1): void {
  setNode(node, x, y, z, yaw, pitch, roll, k);
  hangNode(node, parent);
}

/** The same in a hand (hand space), in the thing's own size whatever the hand's. */
export function inHand(node: number, right: boolean, x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0, k = 1): void {
  const h = (right ? NODE.handR : NODE.handL) * 12;
  const size = hypot(nodes[h], nodes[h + 4], nodes[h + 8]) || 1;
  attach(node, right ? NODE.handR : NODE.handL, x, y, z, yaw, pitch, roll, k / size);
}

/** An arm that is busy holding something: out, up, forward; pitch, twist, roll; how far the elbow is out and down; the grip. */
export function hold(p: Float32Array, right: boolean, x: number, y: number, z: number, pitch: number, twist: number, roll = 0, bow = 0.04, drop = 0.5, curl = 0.92): void {
  const h = right ? P.rx : P.lx;
  p[h] = x;
  p[h + 1] = y;
  p[h + 2] = z;
  p[h + 3] = 0;
  p[h + 4] = pitch;
  p[h + 5] = roll;
  p[h + 6] = twist;
  p[h + 7] = 0.05;
  p[h + 8] = curl;
  p[h + 9] = curl;
  p[h + 10] = 0.7;
  p[h + 11] = 1;
  p[h + 12] = bow;
  p[h + 13] = drop;
}

const foot: Point = { x: 0, y: 0, z: 0 };

/**
 * A pole through the left hand, upright whatever the hand does: its origin is where it is held, and
 * its foot stays on the ground, `grip` metres below, unless it is `raised` (0–1).
 */
export function pole(node: number, s: Stand, raised: number, grip: number, yaw: number, pitch: number, roll: number): void {
  const o = NODE.handL * 12;
  const at = (r: number) => nodes[o + r + 1] * 0.085 + nodes[o + r + 2] * 0.03 + nodes[o + r + 3];
  setNode(node, at(0), at(4), at(8), yaw, pitch, roll);
  if (raised >= 0.05) return;
  // Standing: it slides through the hand so that its foot stays where it is.
  toBody(s.x, s.y, s.z, foot);
  nodes[node * 12 + 7] = foot.y + grip;
}

export { shoes };
