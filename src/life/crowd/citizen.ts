/**
 * One person in the crowd: where they are, what they are up to, and how that looks.
 *
 * Positions are chart metres (world/chart.ts), headings are angles there: 0 looks south (+z), and
 * more turns to the left, as in the puppets' own space. `perform` turns the state into a row of the
 * pose texture; it is only called for people who can be seen, as often as their distance deserves.
 */
import type { Vec3 } from '../../contracts/world';
import { chartToLocal, frameAt, newFrame } from '../../world/chart';
import { GESTURES, blink, lookAt, newCue, relax, snap, walk, type Cue, type GestureName } from '../cast/puppet/acting';
import { carryPose, heldBy, placeHeld } from '../cast/puppet/held';
import { INK, LOOK, LOOK_TEXELS, NODE } from '../cast/puppet/layout';
import { P, POSE_SIZE, newStand, palmPoint, restPose, setNode, toBody, writeMisc, writeNode, writePuppet, writeRoot, type Build } from '../cast/puppet/rig';
import { styleId } from '../cast/puppet/wardrobe';
import type { Person } from './people';
import { signCell } from './signs';
import { Color } from 'three';
import { hypot } from '../cast/puppet/hypot';

/** What somebody is doing. */
export const DO = {
  /** Going along the network of footways. */
  walk: 0,
  /** Something in one place: a chat, a phone, a shop window. */
  stand: 1,
  /** At the kerb with a hand up. */
  offer: 2,
  /** Met: spinning, then in awe, then telling somebody about it. */
  five: 3,
  /** Not met. */
  missed: 4,
  /** The car has been noticed. */
  react: 5,
  /** Out of its way. */
  dodge: 6,
  /** In a gathering. */
  group: 7,
  /** Up on a roof, looking over the edge. */
  perch: 8,
} as const;

export type Big = 'pram' | 'wheelchair' | 'rollator' | 'crate' | 'guitar' | 'blanket';

/** The hero, in chart terms. */
export interface Hero {
  x: number;
  /** Height above the city's ground sphere (m). */
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Speed along the ground, and altogether. */
  run: number;
  speed: number;
  /** Heading, unit. */
  hx: number;
  hz: number;
  altitude: number;
  supported: boolean;
  swinging: boolean;
  fame: number;
  night: number;
  lift: number;
  /** The camera, and where it looks (unit). */
  camX: number;
  camY: number;
  camZ: number;
  lookX: number;
  lookY: number;
  lookZ: number;
}

export function newHero(): Hero {
  return {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, run: 0, speed: 0, hx: 0, hz: 1, altitude: 0, supported: true, swinging: false,
    fame: 0, night: 0, lift: 0, camX: 0, camY: 0, camZ: 0, lookX: 0, lookY: 0, lookZ: 1,
  };
}

const smooth = (x: number): number => {
  const t = x < 0 ? 0 : x > 1 ? 1 : x;
  return t * t * (3 - 2 * t);
};
export const wrap = (a: number): number => {
  a = (a + Math.PI) % (Math.PI * 2);
  return a < 0 ? a + Math.PI : a - Math.PI;
};

export class Citizen {
  readonly build: Build;
  /** 0–1, their own. */
  readonly k: number;
  // Where they are.
  x = 0;
  y = 0.15;
  z = 0;
  heading = 0;
  /** Going at (chart m/s). */
  vx = 0;
  vz = 0;
  v = 0;
  phase = 0;
  // Where they are going: along a path, or to a place.
  path = -1;
  s = 0;
  dir = 1;
  lane = 0;
  goalX = 0;
  goalZ = 0;
  goalY = 0.15;
  /** Which way to look when there. */
  facing = 0;
  /** Most they will hurry (m/s). */
  hurry = 1.4;
  /** Somebody they walk with (their row), −1 nobody. */
  leader = -1;
  // What they are doing.
  do: number = DO.stand;
  /** Seconds at it, and when it is over. */
  t = 0;
  until = Infinity;
  gesture: GestureName = 'idle';
  readonly cue: Cue = newCue();
  /** Eyes on something: how much, and where (chart). */
  heed = 0;
  wantHeed = 0;
  lookX = 0;
  lookY = 0;
  lookZ = 0;
  /** The point is somebody or something else than the car. */
  fixed = false;
  /** Not excited again for this long (s). */
  calm = 0;
  /** Off the ground (m), and how fast (m/s). */
  air = 0;
  rise = 0;
  /** Spinning: seconds into it, how long it takes, how far round. */
  spinT = 0;
  spinFor = 0;
  spinTurn = 0;
  spin = 0;
  /** Thrown sideways: seconds left, and speed. */
  leapT = 0;
  leapFor = 0.45;
  leapX = 0;
  leapZ = 0;
  /** Size, for popping up out of nowhere. */
  pop = 1;
  popV = 0;
  /** What they are carrying now (a wardrobe name). */
  carry: string | null;
  big: Big | null = null;
  bigK = 1;
  /** Their dog, −1 none. */
  dog = -1;
  /** The gathering they belong to, or a chat: who else is in it. */
  group: { readonly count: number } | null = null;
  circle = -1;
  /** A palm to be met: where it is (planet-local), and whether it is up. */
  readonly palm: Vec3 = { x: 0, y: 0, z: 0 };
  raised = false;
  /** How much of a light of their own they have: by night, while they hold a hand out (0…1). */
  lamp = 0;
  /** Slot of the hand director, −1 none. */
  slot = -1;
  // Bookkeeping for the renderer.
  /** Exists at all (the reserve does not, until it is wanted). */
  on = false;
  /** In front of the camera; behind a wall (and for how many looks); both together: to be drawn. */
  inView = false;
  hidden = false;
  blockedFor = 0;
  /** Standing in front of a camera that is filming: for how many shots, and gone until they are out of the picture. */
  held = 0;
  offstage = false;
  seen = false;
  /** Seconds since they were last posed; −1 to start afresh. */
  stale = -1;
  distance = 0;
  /** Skip in their step after something good (0–1). */
  joy = 0;
  /** Something they will do in a moment (s): news travels down a pavement, it does not flash. */
  soon = 0;
  soonPlay: GestureName = 'none';
  soonFor = 0;
  /** Whoever they are telling, or about to pat hands with (their row), −1 nobody. */
  mate = -1;

  constructor(readonly row: number, readonly person: Person) {
    this.build = person.look.build;
    this.k = ((person.seed * 0.7548776662) % 1 + 1) % 1;
    this.cue.seed = this.k;
    this.cue.clock = this.k * 40;
    this.carry = person.carries;
  }

  /** Do something for a while. */
  begin(what: number, gesture: GestureName, seconds = Infinity): void {
    this.do = what;
    this.t = 0;
    this.until = seconds;
    this.raised = false;
    this.play(gesture);
  }

  play(gesture: GestureName): void {
    if (this.gesture === gesture) return;
    this.gesture = gesture;
    this.cue.t = 0;
    this.cue.k = 1;
    // Lead with the hand that is free.
    this.cue.right = heldBy(this.carry) === 'right' ? false : heldBy(this.carry) === 'left' ? true : this.k > 0.38;
  }

  /** Look at the car; it moves, the crowd keeps the point up to date. */
  watch(heed: number): void {
    this.wantHeed = heed;
    this.fixed = false;
  }

  /** Look at a point that is not the car. */
  lookTo(x: number, y: number, z: number, heed: number): void {
    this.lookX = x;
    this.lookY = y;
    this.lookZ = z;
    this.wantHeed = heed;
    this.fixed = true;
  }

  /** The heading that faces a point. */
  toward(x: number, z: number): number {
    return Math.atan2(x - this.x, z - this.z);
  }

  /** The height of a raised palm above the ground they stand on (m), to judge who needs a crate. */
  get palmHeight(): number {
    const b = this.build;
    const seat = this.person.aid === 'wheelchair' ? -0.1 : 0.05;
    return b.scale * (1.47 + 0.55 * (b.headH - 1) + b.legs + b.trunk + seat + 0.095 * b.handSize);
  }
}

// ---------------------------------------------------------------------------------------------
// From state to pose

const target = new Float32Array(POSE_SIZE);
const stand = newStand();
const frame = newFrame();
const at = { x: 0, y: 0, z: 0 };
const gait = { bounce: 0, sway: 0, stoop: 0 };
const CASTERS = new Set<Big>(['wheelchair']);

export interface Rows {
  /** The pose texture's data. */
  data: Float32Array;
  pose: Float32Array;
  vel: Float32Array;
}

/** The frame somebody stands in: planet-local, scaled by how much of them there is yet. */
export function standAt(x: number, y: number, z: number, heading: number, k: number, out = stand): typeof stand {
  chartToLocal(x, y, z, at);
  frameAt(x, z, frame);
  const c = Math.cos(heading) * k, s = Math.sin(heading) * k;
  const e = frame.east, o = frame.south, u = frame.up;
  out.x = at.x;
  out.y = at.y;
  out.z = at.z;
  out.lx = e.x * c - o.x * s;
  out.ly = e.y * c - o.y * s;
  out.lz = e.z * c - o.z * s;
  out.ux = u.x * k;
  out.uy = u.y * k;
  out.uz = u.z * k;
  out.fx = e.x * s + o.x * c;
  out.fy = e.y * s + o.y * c;
  out.fz = e.z * s + o.z * c;
  return out;
}

/** By night whoever holds a hand out can be seen between two lamps too, as the car can: this much of their own colours, as if its headlights had found them. */
const LAMP = 0.24;

/** Work out somebody's pose after `dt` seconds and write their row. `cut` jumps there (just placed). */
export function perform(c: Citizen, dt: number, r: Rows, cut = false): void {
  const b = c.build;
  const p = target;
  const cue = c.cue;
  const who = c.person;
  restPose(p, 0, b);
  p[P.lidU] = who.lids;
  const v = c.v / b.scale;
  const amount = smooth((v - 0.08) / 0.5);
  const chair = c.big === 'wheelchair';
  if (chair) {
    cue.yaw = c.phase * 6.2832;
    cue.k = amount;
    GESTURES.roll(p, 0, cue);
    cue.k = 1;
  } else if (amount > 0.01) {
    gait.bounce = Math.min(1.15, who.bounce + c.joy * 0.6);
    gait.sway = who.sway;
    gait.stoop = who.stoop;
    walk(p, 0, c.phase, v, amount, b, gait);
  } else {
    // Standing, elders still stoop a little.
    p[P.hipPitch] += who.stoop * 0.35;
    p[P.headPitch] -= who.stoop * 0.3;
  }
  if (c.big === 'pram' || c.big === 'rollator') GESTURES.push(p, 0, cue);
  else carryPose(c.carry, p, 0, cue);

  const feet0 = p[P.flz], feet1 = p[P.frz];
  if (c.gesture !== 'none' && !(c.gesture === 'idle' && amount > 0.3)) {
    // Legs that are walking are not told what to do by a gesture written for standing still.
    if (amount > 0.3) {
      for (let i = 0; i < 10; i++) legs[i] = p[P.flx + i];
      GESTURES[c.gesture === 'highFive' ? 'reachUp' : c.gesture](p, 0, cue);
      for (let i = 0; i < 10; i++) p[P.flx + i] = legs[i];
    } else GESTURES[c.gesture](p, 0, cue);
  }
  if (chair) {
    // Whatever the arms are up to, one stays seated.
    p[P.flz] = Math.max(feet0, 0.3);
    p[P.frz] = Math.max(feet1, 0.3);
    p[P.fly] = p[P.fry] = 0.1;
    p[P.flPitch] = p[P.frPitch] = 0;
    p[P.y] *= 0.4;
  }

  if (c.heed > 0.01) {
    const dx = c.lookX - c.x, dz = c.lookZ - c.z;
    const sh = Math.sin(c.heading), ch = Math.cos(c.heading);
    const far = hypot(dx, dz);
    const dy = c.lookY - (c.y + who.height * 0.84);
    lookAt(p, 0, Math.atan2(dx * ch - dz * sh, dx * sh + dz * ch), -Math.atan2(dy, Math.max(0.6, far)), c.heed);
  }
  blink(p, 0, cue.clock, c.k);
  p[P.y] += c.air / b.scale;
  // Coming down, everybody gives at the knees; the squash spring does the rest.
  if (c.rise < 0) p[P.squash] += 0.04;

  const a = c.row * POSE_SIZE;
  if (cut) snap(r.pose, r.vel, p, a, 0);
  else relax(r.pose, r.vel, p, a, 0, dt);

  standAt(c.x, c.y, c.z, c.heading + c.spin, Math.max(0.02, c.pop));
  writePuppet(r.data, c.row, r.pose, a, b, stand);
  writeMisc(r.data, c.row, 0, LAMP * c.lamp, 0, 0);
  // From the moment the hand starts up: once it counts as raised, its palm must be known.
  if (c.gesture === 'highFive') palmPoint(cue.right, c.palm);
  if (c.carry) placeHeld(c.carry, r.data, c.row, r.pose, a, cue);
  if (c.big) placeBig(c, r.data);
}

const legs = new Float32Array(10);

/** The big things people push, stand on, sit in or play, in their own size whatever the person's. */
function placeBig(c: Citizen, data: Float32Array): void {
  const k = c.bigK / c.build.scale;
  switch (c.big) {
    case 'pram':
      setNode(NODE.c, 0, 0, 0.72 * k, 0, 0, 0.03 * Math.sin(c.phase * 6.28), k);
      break;
    case 'rollator':
      setNode(NODE.c, 0, 0, 0.42 * k, 0, 0, 0, k);
      break;
    case 'crate':
      // The crate stands on the ground; they are standing on it.
      setNode(NODE.c, 0, (-c.air - CRATE) / c.build.scale, 0, 0.2 * (c.k - 0.5), 0, 0, k);
      break;
    case 'wheelchair':
      setNode(NODE.c, 0, 0, 0, 0, 0, 0, k);
      setNode(NODE.d, 0, 0.29 * k, -0.02 * k, 0, c.phase * 3.4, 0, k);
      writeNode(data, c.row, NODE.d);
      break;
    case 'blanket':
      setNode(NODE.c, 0, 0, 0.85 * k, 0, 0, 0, k);
      break;
    default:
      return;
  }
  writeNode(data, c.row, NODE.c);
}

/** How high a crate lifts whoever stands on it (m). */
export const CRATE = 0.44;

export const castsBig = (b: Big | null): boolean => b !== null && CASTERS.has(b);

// ---------------------------------------------------------------------------------------------
// Changing what somebody holds

const colour = new Color();

/** Put a thing in somebody's hands (a wardrobe name), or a sign of their own making. */
export function wear(c: Citizen, look: Float32Array, thing: string | null): void {
  if (c.carry === thing) return;
  c.carry = thing;
  const o = c.row * LOOK_TEXELS * 4;
  look[o + LOOK.slots * 4 + 2] = thing ? styleId('prop', thing) : 0;
  const written = thing === 'sign' || thing === 'card';
  colour.set(written ? c.person.card : (c.person.look.ink.prop ?? 0xffffff));
  look[o + INK.prop * 4] = colour.r;
  look[o + INK.prop * 4 + 1] = colour.g;
  look[o + INK.prop * 4 + 2] = colour.b;
  if (written) {
    const [x, y] = signCell(Math.max(0, c.person.sign));
    look[o + LOOK.sign * 4] = x;
    look[o + LOOK.sign * 4 + 1] = y;
    look[o + LOOK.sign * 4 + 2] = thing === 'sign' ? 0.47 : 0;
  }
}

export { setNode, toBody, writeNode, writeRoot, NODE, stand };
