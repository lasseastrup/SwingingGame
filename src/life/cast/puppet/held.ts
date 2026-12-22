/**
 * Things in people's hands: how an arm carries each of them, and where the thing itself is.
 *
 * Small things (a cup, an ice cream) sit on node `a` in the right hand; the rest use node `b`, which
 * hangs plumb from a hand (bags, balloons, canes) or is held between two (signs, newspapers). They
 * swing with the skirt's sway spring, so nothing carried is ever quite still.
 */
import { NODE } from './layout';
import { P, nodes, writeNode } from './rig';
import type { Cue } from './acting';

const { sin, cos, max, PI } = Math;

export type HeldKind =
  | 'phone' | 'coffee' | 'icecream' | 'bagel' | 'bouquet' | 'bag' | 'groceries' | 'balloon' | 'umbrella' | 'cane' | 'whiteCane'
  | 'backpack' | 'satchel' | 'newspaper' | 'camera' | 'sign' | 'card' | 'baguette' | 'foamHand' | 'carrier';

/** Which arm a thing occupies while it is being carried (gestures should lead with the other one). */
export function heldBy(kind: string | null): 'left' | 'right' | 'both' | null {
  switch (kind) {
    case 'coffee': case 'icecream': case 'bagel': case 'bouquet': case 'cane': case 'whiteCane': case 'phone': case 'foamHand': return 'right';
    case 'bag': case 'groceries': case 'balloon': case 'umbrella': case 'baguette': return 'left';
    case 'newspaper': case 'camera': case 'sign': case 'card': return 'both';
    default: return null;
  }
}

function hand(p: Float32Array, a: number, right: boolean, x: number, y: number, z: number, pitch: number, twist: number, roll: number, bow: number, drop: number, curl: number): void {
  const h = a + (right ? P.rx : P.lx);
  p[h] = x;
  p[h + 1] = y;
  p[h + 2] = z;
  p[h + 3] = 0;
  p[h + 4] = pitch;
  p[h + 5] = roll;
  p[h + 6] = twist;
  p[h + 7] = 0.1;
  p[h + 8] = curl;
  p[h + 9] = curl;
  p[h + 10] = 0.55;
  p[h + 12] = bow;
  p[h + 13] = drop;
}

/** The arm (or arms) that carry a thing, over whatever walking or standing did with them. */
export function carryPose(kind: string | null, p: Float32Array, a: number, c: Cue): void {
  switch (kind) {
    case 'coffee':
    case 'icecream':
    case 'bagel': {
      // Every so often, a sip or a bite.
      const u = (c.clock * 0.17 + c.seed) % 1;
      const sip = u < 0.16 ? sin((u / 0.16) * PI) : 0;
      hand(p, a, true, 0.2 - 0.12 * sip, 0.7 + 0.26 * sip, 0.24 + 0.06 * sip, 1.35 - 0.5 * sip, 1.5, 0, 0.05, 0.7, 0.7);
      if (sip > 0.6) p[a + P.open] = max(p[a + P.open], 0.25);
      break;
    }
    case 'bouquet':
      hand(p, a, true, 0.1, 0.74, 0.25, 1.2, 1.5, -0.2, 0.07, 0.6, 0.75);
      break;
    case 'bag':
      hand(p, a, false, p[a + P.lx] + 0.03, 0.45, p[a + P.lz] * 0.5, PI, 1.2, 0, 0, 0.3, 0.95);
      break;
    case 'groceries':
      hand(p, a, false, 0.04, 0.62, 0.3, 1.6, 0.2, -1.1, 0.1, 0.4, 0.25);
      break;
    case 'balloon':
      hand(p, a, false, 0.3, 0.92, 0.16, 0.5, 1.2, 0.2, 0.03, 0.7, 0.95);
      break;
    case 'umbrella':
      hand(p, a, false, 0.15, 0.9, 0.2, 0.7, 1.5, -0.1, 0.05, 0.8, 0.95);
      break;
    case 'baguette':
      hand(p, a, false, 0.18, 0.6, 0.16, 1.5, 1.4, -0.4, 0.12, 0.2, 0.7);
      break;
    case 'cane':
      hand(p, a, true, 0.33, 0.63, 0.16 + 0.5 * p[a + P.rz], 1.9, 0.3, 0.1, 0.03, 0.5, 0.9);
      p[a + P.hipPitch] += 0.05;
      break;
    case 'whiteCane':
      hand(p, a, true, 0.1, 0.62, 0.3, 1.6, 0.9, 0.1, 0.06, 0.6, 0.85);
      break;
    case 'newspaper':
      for (const r of [false, true]) hand(p, a, r, 0.165, 0.86, 0.33, 0.6, 1.7, 0, 0.09, 0.4, 0.75);
      p[a + P.headPitch] += 0.22;
      p[a + P.lookY] = -0.4;
      break;
    case 'camera':
      for (const r of [false, true]) hand(p, a, r, 0.09, 0.78, 0.27, 1.0, 1.6, -0.15, 0.08, 0.4, 0.6);
      break;
    default:
  }
}

const A = NODE.a * 12;
const B = NODE.b * 12;
const HR = NODE.handR * 12;
const HL = NODE.handL * 12;

/** Rotation: tip by `x` (forwards) and `z` (to the puppet's right), after a turn. */
function tip(o: number, x: number, z: number, turn = 0, k = 1): void {
  const cx = cos(x), sx = sin(x), cz = cos(z), sz = sin(z), cy = cos(turn), sy = sin(turn);
  nodes[o] = (cy * cz + sy * sx * sz) * k;
  nodes[o + 1] = (sy * sx * cz - cy * sz) * k;
  nodes[o + 2] = sy * cx * k;
  nodes[o + 4] = cx * sz * k;
  nodes[o + 5] = cx * cz * k;
  nodes[o + 6] = -sx * k;
  nodes[o + 8] = (cy * sx * sz - sy * cz) * k;
  nodes[o + 9] = (sy * sz + cy * sx * cz) * k;
  nodes[o + 10] = cy * cx * k;
}

/** Put a node at a point of a hand (hand space). */
function grip(o: number, h: number, x: number, y: number, z: number): void {
  nodes[o + 3] = nodes[h] * x + nodes[h + 1] * y + nodes[h + 2] * z + nodes[h + 3];
  nodes[o + 7] = nodes[h + 4] * x + nodes[h + 5] * y + nodes[h + 6] * z + nodes[h + 7];
  nodes[o + 11] = nodes[h + 8] * x + nodes[h + 9] * y + nodes[h + 10] * z + nodes[h + 11];
}

/** Place the thing for the puppet last written, and write its node. */
export function placeHeld(kind: string | null, out: Float32Array, row: number, p: Float32Array, a: number, c: Cue): void {
  const sx = p[a + P.swayX], sz = p[a + P.swayZ];
  switch (kind) {
    case 'coffee':
    case 'icecream':
    case 'bagel':
    case 'bouquet':
      tip(A, 0.12 + 1.2 * sz, 1.2 * sx);
      grip(A, HR, 0, 0.075, 0.05);
      writeNode(out, row, NODE.a);
      break;
    case 'bag':
      tip(B, 3.4 * sz, 3.4 * sx, 0.25);
      grip(B, HL, 0, 0.085, 0.025);
      writeNode(out, row, NODE.b);
      break;
    case 'groceries':
      tip(B, 0.06, -0.1, 0.3);
      nodes[B + 3] = 0.14;
      nodes[B + 7] = nodes[HL + 7] + 0.12;
      nodes[B + 11] = 0.27;
      writeNode(out, row, NODE.b);
      break;
    case 'balloon':
      tip(B, -4 * sz + 0.1 * sin(c.clock * 1.1), -4 * sx + 0.1 * sin(c.clock * 0.83));
      grip(B, HL, 0, 0.09, 0.03);
      writeNode(out, row, NODE.b);
      break;
    case 'umbrella':
      tip(B, 0.1 + 1.5 * sz, -0.1 + 1.5 * sx);
      grip(B, HL, 0, 0.085, 0.035);
      writeNode(out, row, NODE.b);
      break;
    case 'cane': {
      tip(B, 0.08, 0);
      grip(B, HR, 0, 0.08, 0.03);
      writeNode(out, row, NODE.b);
      break;
    }
    case 'whiteCane':
      tip(B, 0, 0, 0.45 * sin(c.clock * 3.3));
      grip(B, HR, 0, 0.08, 0.03);
      writeNode(out, row, NODE.b);
      break;
    case 'baguette':
      tip(B, 1.0, 0.25, 0.3);
      grip(B, HL, 0, 0.06, 0.03);
      writeNode(out, row, NODE.b);
      break;
    case 'newspaper':
    case 'camera':
      tip(B, kind === 'camera' ? 0 : 0.35, 0);
      nodes[B + 3] = (nodes[HL + 3] + nodes[HR + 3]) / 2;
      nodes[B + 7] = (nodes[HL + 7] + nodes[HR + 7]) / 2 + (kind === 'camera' ? 0.05 : 0.02);
      nodes[B + 11] = (nodes[HL + 11] + nodes[HR + 11]) / 2 + 0.04;
      writeNode(out, row, NODE.b);
      break;
    case 'sign':
      tip(B, -0.05 + 0.4 * sz, 0.09 * sin(c.clock * 2.7 + c.seed * 9) + sx);
      nodes[B + 3] = (nodes[HL + 3] + nodes[HR + 3]) / 2;
      nodes[B + 7] = (nodes[HL + 7] + nodes[HR + 7]) / 2 + 0.1;
      nodes[B + 11] = (nodes[HL + 11] + nodes[HR + 11]) / 2 + 0.045;
      writeNode(out, row, NODE.b);
      break;
    case 'card':
      tip(B, -0.05, 0.06 * sin(c.clock * 2.7 + c.seed * 9));
      nodes[B + 3] = 0;
      nodes[B + 7] = (nodes[HL + 7] + nodes[HR + 7]) / 2 + 0.03;
      nodes[B + 11] = (nodes[HL + 11] + nodes[HR + 11]) / 2 + 0.05;
      writeNode(out, row, NODE.b);
      break;
    default:
  }
}
