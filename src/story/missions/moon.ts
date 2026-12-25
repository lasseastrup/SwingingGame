/**
 * 9. CAR WITH MOON? Up the Needle, through everything that has come loose, to the end of the city and
 * then the length of an arm further. Up there is a small quiet world with somebody asleep on it. It
 * was never falling. It heard somebody ask for a hand, once, and gave both of its own; it only wanted
 * to see what they were up to. The car gives them back.
 */
import type { DynamicBody, VehicleKind } from '../../contracts/life';
import type { Actor } from '../../contracts/story';
import type { Vec3 } from '../../contracts/world';
import { moonHeight } from '../../life/cast/moonShape';
import { moonUp } from '../../render/sky/moonRig';
import { addScaled, copy, cross, dot, len, lerpV, normalize, projectOnPlane, rotateAround, scale, sub, v3 } from '../../sim/vec';
import { RoundWorld, type Relief } from '../../world/roundWorld';
import { beside, dolly, smooth, type Shot } from '../camera';
import type { Flow } from '../flow';
import type { Mission } from '../mission';
import type { Piece } from '../pieces';
import type { Places, Spot, Stretch } from '../places';
import type { Stage } from '../stage';
import { UP_TO_IT, above, meet, skyward, titleOf, upAt } from './kit';

export const GRAVITY = 0.33;
/** The climb: metres from one loose thing to the next, and how far above the Needle the last one hangs. */
const STEP = 11.5;
const BEYOND = 46;
/** Metres from the planet's centre to the Moon's: near enough to fill the sky, far enough for a planet to be one. */
export const FAR = 3300;
export const MOON = 60;
/** How far the arm has to go, and how large it is as seen from beside the two of them (m). */
export const TOUCH = 1500;
export const BALL = 300;
/** From the middle of the car to the palm of a glove held as far out as it goes (m). */
export const REACH = 3.35;

export function foot(p: Places): Stretch {
  const n = needle(p);
  return p.stretch([n.x, n.z], 60, { turn: 3 });
}
export function needle(p: Places): { x: number; z: number; height: number } {
  return p.landmark('needle') ?? { x: 0, z: 0, height: 120 };
}

export const moon: Mission = {
  id: 'moon',
  number: 9,
  title: { lead: 'CAR WITH', word: 'MOON?', line: 'title.moon', colour: 'night', finePrint: 'Moon not to scale. Moon much, much bigger.' },
  giver: { who: 'perigee' },
  where: (p) => p.kerb(foot(p), 30, 'right', 0.2),
  place: 'The Needle, and up',
  reward: { fans: 250_000, bolts: 500 },
  front: { headline: 'MOON HAS ARMS', subhead: 'Car has not' },
  scenes: ['climb', 'moon', 'moonRadio'],
  furniture: ['wreckage', 'longArm', 'arm'],
  beats: ['goodLuck', 'climb', 'longestArm', 'quiet', 'wake', 'itsYou', 'theyreYours', 'highBumper'],
  leadsOn: true,
  *play(k, giver) {
    const { a: perigee, at } = meet(k, moon, giver, 5);
    k.traffic(0);
    k.clearRoad(at.point, 90, 400);
    k.host.sim.setGravity(GRAVITY);
    k.own(() => k.host.sim.setGravity(1));
    // Night, and it hangs right over the Needle and watches.
    const n = needle(k.places);
    const over = skyward(at.point, sub(v3(), k.places.spot(n.x, n.z, 1, 0, n.height).point, at.point), 75);
    k.look({ hour: 22.6, wind: 0.5, moonToward: over, moonStays: true, moonSize: 9.5, moonFace: 1, moonEyes: 1, moonArms: false, snap: true });
    const steps = loose(k, at);
    const bus = steps[steps.length - 1];
    yield* k.beat('goodLuck', (k) => goodLuck(k, perigee, at, over));
    yield* k.beat('climb', (k) => climb(k, steps), () => k.hero.place({ ...at, ahead: skyward(at.point, over, 0) }));
    yield* k.beat('longestArm', (k) => longestArm(k, over, bus), () => void onTheBus(k, over, bus));
    yield* k.part((k) => onTheMoon(k, over, bus));
  },
};

// ---------------------------------------------------------------------------------------------
// Up

export interface Loose {
  body: DynamicBody;
  /** Metres above the street its top is, more or less. */
  height: number;
  /** Something to stand on without spilling anything. */
  broad: boolean;
}

/** What came loose first is highest. */
const LOOSE: readonly (VehicleKind | 'cow' | 'wreckage')[] = [
  'bus', 'taxi', 'cow', 'icecream', 'wreckage', 'bus', 'limo', 'cow', 'hotdog', 'wreckage', 'truck', 'taxi', 'cow', 'garbage', 'wreckage', 'cow', 'pizza',
];

/** How much further round the tower each step hangs than the one below it, and where else it may if there is a house in the way. */
const ROUND = 0.92;
const TURNS = [0, 0.2, -0.2, 0.4, -0.4, 0.6, -0.6, 0.9, -0.9] as const;
const NEARER = [0, 3, -3, 6, -6, 10, -10, 15] as const;
/** Room round a step, and round the way to it (m). */
const ROOMY = 6;
const WAY = 2.2;
/** So far from the one below it, seen from above (m): not right over it, where nobody looks, and within an arm's reach. */
const APART = [12, 38] as const;

/**
 * A stair of things that ought not to be up there, from where the street sees the car off round and round the Needle and
 * off its end; the last is a bus. The Needle's own street has tall houses in it: down among those each step hangs where
 * there is a clear way to it from the one below, or nobody would call it a stair.
 */
export function loose(k: Stage, from: Spot): Loose[] {
  const n = needle(k.places);
  const top = n.height + BEYOND;
  const count = Math.round(top / STEP);
  const out: Loose[] = [];
  const contacts = Array.from({ length: 2 }, () => ({ point: v3(), normal: v3(), depth: 0, surface: 'wall' as const, objectId: -1 }));
  const free = (p: Vec3, room: number) => k.host.query.collideSphere(p, room, contacts as never) === 0;
  const between = v3();
  /** From on top of one of them to over the next. */
  const clear = (a: Vec3, b: Vec3) => {
    for (let i = 1; i < 12; i++) if (!free(lerpV(between, a, b, i / 12), WAY)) return false;
    return true;
  };
  const [x, z] = k.places.chart(from.point);
  let round = Math.atan2(z - n.z, x - n.x);
  let below: { x: number; z: number; top: Vec3 } = { x, z, top: above(from.point, WAY + 0.4) };
  for (let i = 0; i < count; i++) {
    const last = i === count - 1;
    const h = 13 + ((top - 13) * i) / (count - 1);
    // Close round the tower, which gets thinner; over its tip they drift together.
    const want = last ? 0 : h < n.height ? 36 - (13 * h) / n.height : Math.max(4, 23 * (1 - (h - n.height) / BEYOND));
    let at: Spot | null = null;
    let good = -1;
    for (const dr of last ? [0] : NEARER) {
      for (const da of last ? [0] : TURNS) {
        const a = round + da;
        const r = Math.max(last ? 0 : 3, want + dr);
        const s = k.places.spot(n.x + Math.cos(a) * r, n.z + Math.sin(a) * r, -Math.sin(a), Math.cos(a), h);
        const off = Math.hypot(s.x - below.x, s.z - below.z);
        const fits = !free(s.point, ROOMY) ? 0 : off < APART[0] || !clear(below.top, above(s.point, 3)) ? 1 : off > APART[1] ? 2 : 3;
        if (fits <= good) continue;
        good = fits;
        at = s;
        if (good === 3) break;
      }
      if (good === 3) break;
    }
    const kind = last ? 'bus' : LOOSE[i % LOOSE.length];
    out.push(adrift(k, kind, at!, h, i));
    below = { x: at!.x, z: at!.z, top: above(at!.point, 3) };
    round = Math.atan2(at!.z - n.z, at!.x - n.x) + ROUND;
  }
  return out;
}

/** One of them, turning over very slowly in the air. */
export function adrift(k: Stage, kind: VehicleKind | 'cow' | 'wreckage', s: Spot, height: number, i: number): Loose {
  const hired = kind !== 'cow' && kind !== 'wreckage' ? k.hire(kind, s) : null;
  const body = hired?.body ?? k.body(kind === 'cow' ? 'cow' : 'platform', kind === 'cow' ? { x: 0.75, y: 0.85, z: 1.35 } : { x: 2.4, y: 0.25, z: 2.4 });
  // A stair: whoever flies into a step of it is not to go through.
  body.mass = Infinity;
  const cow = kind === 'cow' ? k.actor('cow', s, { seed: 30 + i }) : null;
  const piece: Piece | null = hired || cow ? null : k.piece('wreckage', s, { seed: i });
  cow?.play('float');
  const up = upAt(s.point);
  const at = v3();
  const before = v3();
  const tilt = v3();
  let t = i * 1.3;
  const place = (gdt: number) => {
    t += gdt;
    copy(before, at);
    addScaled(at, s.point, up, 0.7 * Math.sin(t * 0.55));
    // A bus lies as good as flat: people like to know where they stand.
    const lean = (kind === 'bus' || kind === 'truck' ? 0.05 : 0.14) * Math.sin(t * 0.4);
    rotateAround(body.forward, s.ahead, up, t * (i % 2 ? 0.07 : -0.06));
    cross(tilt, body.forward, up);
    normalize(tilt, tilt);
    rotateAround(body.up, up, tilt, lean);
    cross(body.right, body.forward, body.up);
    normalize(body.right, body.right);
    cross(body.forward, body.up, body.right);
    addScaled(body.position, at, up, body.half.y);
    if (gdt > 0) for (const c of ['x', 'y', 'z'] as const) body.velocity[c] = (at[c] - before[c]) / gdt;
    cow?.place(at, body.forward, body.up);
    piece?.place(at, body.forward, body.up);
  };
  place(0);
  body.velocity.x = body.velocity.y = body.velocity.z = 0;
  k.each(place);
  return { body, height: height + body.half.y * 2, broad: body.half.x * body.half.z > 3 };
}

/** The whole street has come to see it off. */
function* goodLuck(k: Stage, perigee: Actor, at: Spot, moonward: Vec3): Flow {
  yield* k.scene(
    function* (k) {
      k.music('moon');
      const way = skyward(at.point, moonward, 0);
      k.hero.place({ ...at, ahead: way });
      const s = foot(k.places);
      const friends = (['pip', 'mayor', 'norm', 'legs', 'olive', 'bo'] as const).map((who, i) => {
        const a = k.actor(who, k.places.kerb(s, 21 + i * 2.6 + (i > 2 ? 3 : 0), i % 2 ? 'left' : 'right', 0.1));
        a.face(k.hero.at);
        return a;
      });
      k.crowd({ center: k.places.on(s, 30).point, count: 24, radius: 18, inner: 9, focus: above(at.point, 90), mood: 'watch' });
      // From the people to what they are looking at, and what is over that.
      const low = (back: number, right: number, from: number, to: number, late: number): Shot => {
        const eye = beside(at.point, way, -back, 0.75, right, v3());
        return (t, out) => {
          const f = smooth((t - late) / 3.6);
          beside(eye, way, 0.25 * t, 0, 0, out.position);
          addScaled(out.target, out.position, skyward(out.position, way, from + (to - from) * f), 60);
          copy(out.up, upAt(out.position));
          out.fov = 48 + 18 * f;
        };
      };
      k.camera.cut(low(9.6, 0.9, 4, 55, 0.9));
      for (const a of friends) a.play('lookUp');
      // Beside the car, not behind it: a telescope growing out of its roof is one thing too many.
      const hers = k.places.floor(beside(at.point, way, 1.4, 0, 4.4, v3()), way);
      perigee.place(hers.point, hers.ahead);
      perigee.play('lookUp');
      yield* k.wait(4.6);
      yield* k.say('climb.goodLuck');
      k.camera.cut(k.portrait({ distance: 5, distanceTo: 4.2, yaw: 14, yawTo: 4, pitch: 2 }));
      k.hero.feel('worried', 1.5);
      yield* k.wait(0.9);
      k.hero.feel('focus');
      k.hero.gesture('flex', 1.1);
      yield* k.wait(1.1);
      for (const a of friends) a.play('cheer', 3);
      k.camera.cut(k.overCar(friends[1], -1, { fov: 46 }));
      k.cue('crowdCheer', at.point);
      yield* k.wait(1.4);
      // Both hands up, and it is all up from here: the car, the tower, and what is looking down it.
      k.camera.cut((t, out) => {
        beside(at.point, way, -4.7 + 0.12 * t, 0.42, -0.35, out.position);
        addScaled(out.target, out.position, skyward(out.position, way, 45), 60);
        copy(out.up, upAt(out.position));
        out.fov = 80 - 5 * smooth(t / 4);
      });
      k.hero.gesture('stretch', 3.4);
      yield* k.wait(1.5);
      yield* titleOf(k, moon);
    },
    { release: 0.5 },
  );
}

function* climb(k: Stage, steps: readonly Loose[]): Flow {
  const { hero } = k;
  const last = steps[steps.length - 1];
  const o = k.objective('Up');
  k.music('challenge');
  const top = (s: Loose) => addScaled(v3(), s.body.position, s.body.up, s.body.half.y);
  const next = () => steps.find((s) => s.height > hero.now.altitude + 3) ?? last;
  k.marker(() => above(top(next()), 0.8), { label: 'Up' });
  k.hint(UP_TO_IT, () => hero.now.altitude < 26 && !hero.swinging && !hero.now.climbing && !hero.now.haul.on);
  // What pulls at everything pulls at the car as well: nobody falls far tonight.
  let kept = 0;
  let lifting = false;
  k.each((gdt) => {
    const h = hero.now.altitude;
    if (hero.grounded) for (const s of steps) if (s.broad && Math.abs(h - s.height) < 4) kept = Math.max(kept, s.height);
    const up = upAt(hero.at);
    const rise = dot(hero.now.velocity, up);
    if (!lifting && !hero.swinging && kept > 20 && h < kept - 24 && rise < 2) {
      lifting = true;
      k.cue('gust', hero.at);
      k.shout('THE MOON HAS GOT YOU', 'good');
    }
    if (lifting && (h > kept + 3 || hero.swinging)) lifting = false;
    if (lifting) {
      k.host.sim.push(scale(v3(), up, (17 - rise) * Math.min(1, gdt * 2.5)));
      if (Math.random() < gdt * 20) k.burst('moondust', hero.at, 0.4, up);
    }
    o.meter(Math.min(1, h / last.height), `${Math.max(0, Math.round(h))} m`, 'good');
  });
  let at = 0;
  k.wish('up', () => hero.now.altitude < last.height - 3, () => {
    at = Math.min(steps.length - 1, at + 2);
    k.host.sim.teleport(above(top(steps[at]), 1.2), steps[at].body.forward);
  });
  const when = (share: number, line: string) =>
    k.fork(
      (function* () {
        yield* k.until(() => hero.now.altitude > last.height * share);
        yield* k.say(line, { patience: 3 });
      })(),
    );
  when(0.12, 'climb.jump');
  when(0.42, 'climb.behindYou');
  when(0.62, 'climb.licensed');
  when(0.82, 'climb.theBus');
  yield* k.until(() => hero.grounded && hero.now.altitude > last.height - 3);
  k.cue('success');
}

/** The way to the Moon along the roof of the bus: which way the car looks up there. */
function levelOn(bus: Loose, moonward: Vec3): Vec3 {
  const level = projectOnPlane(v3(), moonward, upAt(bus.body.position));
  normalize(level, level);
  return level;
}

/** It stands on a bus over the city, and there is nothing left to hold on to but one thing. */
function onTheBus(k: Stage, moonward: Vec3, bus: Loose): { roof: Vec3; level: Vec3 } {
  const level = levelOn(bus, moonward);
  const roof = addScaled(v3(), bus.body.position, bus.body.up, bus.body.half.y);
  k.host.sim.teleport(above(roof, 1.05), level);
  k.play.placed();
  k.hero.update();
  return { roof, level };
}

/** As far as it goes, and then as far as it goes again. */
function* longestArm(k: Stage, moonward: Vec3, bus: Loose): Flow {
  yield* k.scene(
    function* (k) {
      k.noObjective();
      k.music('moon');
      const { hero } = k;
      const { roof, level } = onTheBus(k, moonward, bus);
      const eye = beside(roof, level, -7.5, 0.4, 2.2, v3());
      k.camera.cut(dolly(eye, beside(roof, level, -5.6, 0.2, 1.4, v3()), () => addScaled(v3(), hero.at, moonward, 5), { seconds: 5, fov: 62, fovTo: 54 }));
      hero.look(addScaled(v3(), hero.at, moonward, 500));
      hero.feel('surprised');
      yield* k.wait(1.6);
      k.prompt({ button: 'hand', action: 'hold', text: 'Hold HAND' });
      yield* k.until(() => k.handDown);
      k.prompt(null);
      hero.feel('focus');
      // The arm: from the shoulder to wherever it has got to, on a slow curve.
      const arm = k.piece('longArm', null);
      arm.set('thick', 0.24);
      const acting = k.play.acts.out.right;
      const from = v3();
      const tip = v3();
      const side = cross(v3(), moonward, upAt(roof));
      normalize(side, side);
      let reach = 3;
      const stretch = () => {
        beside(hero.at, hero.ahead, 0.2, 0.55, 0.95, from);
        addScaled(tip, from, moonward, reach);
        addScaled(tip, tip, side, 14 * Math.sin(Math.min(1, reach / 900) * Math.PI) * Math.sin(k.time * 1.1));
        arm.place(from, moonward);
        arm.reachTo(tip);
        // The car's own arm points the way and lets the long one do the rest.
        copy(acting.target, addScaled(v3(), from, moonward, 1.6));
        copy(acting.palm, moonward);
        acting.shape = 'open';
        acting.weight = 1;
      };
      k.own(() => void (acting.weight = 0));
      k.each(stretch);
      k.cue('armPop', hero.at);
      let speed = 14;
      // It goes on for as long as somebody wants it to; and nobody pats a face at four hundred metres a second.
      let wide = false;
      k.each((gdt) => {
        const holding = k.handDown || k.fast;
        const pace = wide ? Math.max(24, Math.min(310, (TOUCH - reach) * 1.9)) : 60 + Math.min(330, reach) * 0.85;
        speed += ((holding ? pace : -20) - speed) * Math.min(1, gdt * (wide ? 6 : 2.5));
        reach = Math.min(TOUCH, Math.max(3, reach + speed * gdt));
      });
      k.hint({ button: 'hand', action: 'hold', text: 'Keep going' }, () => !k.handDown);
      yield* k.until(() => reach > 60, 20);
      k.fork(k.say('climb.longest', { patience: 2 }));
      // Along with the glove, up through whatever is up there.
      k.camera.cut((t, out) => {
        const f = smooth(t / 3);
        addScaled(out.position, tip, moonward, -6 - 3 * f);
        copy(out.up, moonUp(out.position, moonward));
        addScaled(out.position, out.position, out.up, 1.7);
        addScaled(out.position, out.position, side, 1.3 - 0.9 * f);
        addScaled(out.target, tip, moonward, 40);
        out.fov = 56 + 16 * f;
      });
      k.fork(k.turn('moonSize', 12, 5));
      // It has been up for four and a half billion years, and what is coming is slow and warm.
      k.fork(k.turn('moonEyes', 0, 3.4));
      yield* k.until(() => reach > 210, 20);
      // From ahead of the glove, looking back down past it: a hand, and a town that gets smaller.
      const back = v3();
      k.camera.cut((t, out) => {
        const f = smooth(t / 2.4);
        addScaled(out.position, tip, moonward, 4.2 - 0.5 * f);
        addScaled(out.position, out.position, side, 2.9 - 0.5 * f);
        normalize(back, sub(back, from, tip));
        addScaled(out.target, tip, back, 3.2);
        scale(out.up, side, -1);
        out.fov = 66 + 10 * f;
      });
      yield* k.until(() => reach > 860, 20);
      // How far that is, from beside it: a line from a small town to the sky. The Moon of the skies is a
      // picture on the inside of a dome; this one has a side to be seen from.
      wide = true;
      arm.set('thick', 7);
      k.look({ moonSize: 0, snap: true });
      const heart = addScaled(v3(), from, moonward, TOUCH + BALL * 0.97);
      const other = k.actor('moon', { point: heart, ahead: scale(v3(), moonward, -1), x: 0, z: 0 }, { scale: BALL });
      // (The bus is not in the middle of the world: what goes through both of them is the way to the Moon's heart.)
      const line = copy(v3(), heart);
      normalize(line, line);
      const view = overThere(line, side);
      other.place(heart, view.face, view.up);
      other.play('faint');
      // Aimed at the middle of the two, from the clouds on the far side of the one (740 m) to the far side
      // of the other (330, with what rises from it), as far off as a picture of 16:9 needs to have both.
      const off = 4000;
      const across = cross(v3(), view.up, view.toward);
      const near = dot(heart, view.toward);
      const middle = (a: number) => (off * (a + 330 - 740) + 740 * near) / (2 * off - near);
      const aim = addScaled(v3(), scale(v3(), across, middle(dot(heart, across))), view.up, middle(dot(heart, view.up)));
      k.camera.cut((t, out) => {
        copy(out.target, aim);
        addScaled(out.position, aim, view.toward, off * (1.02 - 0.05 * smooth(t / 6)));
        copy(out.up, view.up);
        out.fov = 34;
      });
      yield* k.until(() => reach > TOUCH - 3, 20);
      k.cue('boing', from, 0.5);
      k.cue('moonStir');
      yield* k.wait(0.9);
      k.prompt(null);
      yield* k.fade(1, 0.35, '#0b1030');
    },
    { release: 0, skip: true },
  );
}

/** From far out to one side: the town at the lower left, the Moon at the upper right, and a camera (`toward` it from there) that has both. */
export function overThere(moonward: Vec3, side: Vec3): { toward: Vec3; up: Vec3; face: Vec3 } {
  // A little of the town's own side, or there would be no telling that it is one.
  const toward = addScaled(v3(), scale(v3(), side, Math.cos(0.36)), moonward, Math.sin(0.36));
  normalize(toward, toward);
  const along = projectOnPlane(v3(), moonward, toward);
  normalize(along, along);
  const over = cross(v3(), toward, along);
  const a = 0.17;
  const up = addScaled(v3(), scale(v3(), along, Math.sin(a)), over, Math.cos(a));
  // It faces the town, and us a little.
  const face = addScaled(v3(), scale(v3(), moonward, -0.72), toward, 0.7);
  normalize(face, face);
  return { toward, up, face };
}

// ---------------------------------------------------------------------------------------------
// The Moon

/** Its relief: what is drawn is made from the same function, so the wheels stand on what one sees. */
const RELIEF: Relief = moonHeight;

/** The Moon as a place: a ball that looks home. Everything here is reckoned from its middle. */
export class Luna {
  /** The way its face looks (at the planet), the top of its head, and its right hand side. */
  readonly f = v3();
  readonly u = v3();
  readonly r = v3();
  readonly world: RoundWorld;

  constructor(moonward: Vec3, side: Vec3) {
    scale(this.f, moonward, -1);
    normalize(this.f, this.f);
    projectOnPlane(this.u, side, this.f);
    normalize(this.u, this.u);
    cross(this.r, this.f, this.u);
    this.world = new RoundWorld(MOON, RELIEF, { right: this.r, up: this.u, ahead: this.f });
  }

  /** On the ground `below` degrees from the tip of its nose, down over the chin or `aside` of that (degrees), facing the nose. */
  spot(below: number, aside = 0, height = 0): Spot {
    const b = (below * Math.PI) / 180;
    const a = (aside * Math.PI) / 180;
    const out = v3();
    addScaled(out, scale(out, this.f, Math.cos(b)), this.u, -Math.cos(a) * Math.sin(b));
    addScaled(out, out, this.r, Math.sin(a) * Math.sin(b));
    const ahead = projectOnPlane(v3(), this.f, out);
    if (normalize(ahead, ahead) === 0) copy(ahead, this.u);
    scale(out, out, this.world.height(out) + height);
    return { point: out, ahead, x: 0, z: 0 };
  }

  /** How far a point is from the tip of the nose, along the ground (degrees). */
  from(p: Vec3): number {
    return (Math.acos(Math.min(1, Math.max(-1, dot(p, this.f) / len(p)))) * 180) / Math.PI;
  }

  /** From out in space: `yaw` to its left or right, `pitch` above or below, degrees off its nose. */
  shot(o: { distance: number; distanceTo?: number; yaw?: number; yawTo?: number; pitch?: number; fov: number; fovTo?: number; seconds?: number; look?: number }): Shot {
    const d = v3();
    return (t, out) => {
      const e = smooth(t / (o.seconds ?? 6));
      const yaw = (((o.yaw ?? 0) + ((o.yawTo ?? o.yaw ?? 0) - (o.yaw ?? 0)) * e) * Math.PI) / 180;
      const pitch = ((o.pitch ?? 0) * Math.PI) / 180;
      scale(d, this.f, Math.cos(pitch) * Math.cos(yaw));
      addScaled(d, d, this.r, Math.cos(pitch) * Math.sin(yaw));
      addScaled(d, d, this.u, Math.sin(pitch));
      scale(out.position, d, o.distance + ((o.distanceTo ?? o.distance) - o.distance) * e);
      scale(out.target, this.f, o.look ?? MOON * 0.4);
      copy(out.up, this.u);
      out.fov = o.fov + ((o.fovTo ?? o.fov) - o.fov) * e;
    };
  }
}

/** The Moon talks from everywhere: it is what one is standing on. */
function* says(k: Stage, id: string, gap = 0.5): Flow {
  const near = v3();
  yield* k.say(id, { at: () => addScaled(near, k.speech.ears.position, k.speech.ears.forward, 0.01), gap });
}

function* onTheMoon(k: Stage, moonward: Vec3, bus: Loose): Flow {
  const luna = new Luna(moonward, levelOn(bus, moonward));
  k.visit({ query: luna.world, centre: scale(v3(), moonward, FAR) });
  k.host.sim.setGravity(0.42);
  k.hero.speedLimit(14);
  k.own(() => k.hero.speedLimit(Infinity));
  // What was the Moon in the sky is now the ground.
  k.look({ moonSize: 0, wind: 0, fog: 0, rain: 0, snap: true });
  const moon = k.actor('moon', { point: v3(), ahead: luna.f, x: 0, z: 0 }, { scale: MOON });
  moon.place(v3(), luna.f, luna.u);
  moon.play('faint');
  const cat = k.actor('cat', luna.spot(0.6, 180));
  cat.play('sit');
  // The one nobody had an explanation for.
  const cow = k.actor('cow', luna.spot(74, 24), { seed: 77 });
  cow.play('idle');
  // For whoever comes back up here: on its nose; which is awake by then; and has two arms by then, and the car has none.
  const onItsNose = () => k.hero.place(luna.spot(4.2));
  const awake = () => {
    onItsNose();
    moon.play('idle');
    moon.face(k.hero.at);
  };
  const given = () => {
    awake();
    k.play.acts.out.leftGone = k.play.acts.out.rightGone = true;
    k.host.sim.setArms(false, false);
    moon.limb?.('left', 1);
    moon.limb?.('right', 1);
  };
  yield* k.beat('quiet', (k) => quiet(k, luna, cat), () => k.hero.place(landing(luna)));
  yield* k.beat('wake', (k) => wake(k, luna, moon, cat), onItsNose);
  yield* k.beat('itsYou', (k) => itsYou(k, luna, moon), awake);
  yield* k.beat('theyreYours', (k) => theyreYours(k, luna, moon), awake);
  yield* k.beat('highBumper', (k) => highBumper(k, luna, moon), given);
}

/** Round the back of it, where one sees nothing of home. */
const landing = (luna: Luna): Spot => luna.spot(126, 10);

/** A hand comes down out of the dark, and after it a car. */
function* quiet(k: Stage, luna: Luna, cat: Actor): Flow {
  const at = landing(luna);
  yield* k.scene(
    function* (k) {
      k.hero.place(at);
      k.music('moon');
      const arm = k.piece('longArm', null);
      const sky = addScaled(v3(), addScaled(v3(), at.point, upAt(at.point), 160), luna.f, 220);
      const grip = beside(at.point, at.ahead, 6, 0.4, 0.6, v3());
      const car = v3();
      let f = 0;
      let slack = 0;
      k.each((gdt) => {
        f = Math.min(1, f + gdt / 1.1);
        slack = f >= 1 ? Math.min(1, slack + gdt / 1.5) : 0;
        lerpV(car, sky, beside(at.point, at.ahead, 0, 1.2, 0, v3()), smooth(slack));
        arm.place(car, at.ahead);
        arm.reachTo(lerpV(v3(), sky, grip, smooth(f)));
      });
      k.host.sim.teleport(sky, at.ahead);
      k.each(() => {
        if (slack < 1) k.host.sim.teleport({ ...car }, at.ahead);
      });
      k.ui.fade(0, 0.6, '#0b1030');
      const eye = beside(at.point, at.ahead, 13, 1.4, -5, v3());
      k.camera.cut(dolly(eye, beside(at.point, at.ahead, 11, 1.2, -4, v3()), () => (slack > 0.7 ? k.hero.at : grip), { seconds: 4, fov: 46 }));
      yield* k.wait(1.2);
      k.cue('splat', grip, 0.6);
      k.burst('moondust', grip, 2);
      yield* k.wait(1.5);
      k.cue('boing', at.point, 0.7);
      k.burst('moondust', at.point, 3);
      k.host.sim.punch(0, 0.3);
      k.hero.feel('surprised', 2);
      yield* k.wait(0.9);
      k.camera.cut(k.portrait({ distance: 6, distanceTo: 7.4, yaw: 24, yawTo: 40, pitch: 5 }));
      k.hero.gesture('stretch', 1.4);
      yield* k.wait(1.1);
      yield* k.say('moonRadio.quiet');
    },
    { release: 1.2 },
  );
  // Over the edge of the world, and there is home.
  k.objective('Have a look round');
  k.marker(() => cat.head(v3()), { hidden: () => luna.from(k.hero.at) > 100 });
  k.wish('round', () => luna.from(k.hero.at) > 95, () => k.hero.place(luna.spot(90)));
  let seen = false;
  k.each(() => {
    if (seen || luna.from(k.hero.at) > 98) return;
    seen = true;
    k.hero.feel('love', 2);
    k.photograph();
  });
  const snore = k.fork(
    (function* () {
      for (;;) {
        yield* k.wait(3.4);
        if (luna.from(k.hero.at) < 80) {
          k.cue('gust', luna.spot(14).point, 0.5);
          k.burst('moondust', luna.spot(9).point, 1.2);
        }
      }
    })(),
  );
  yield* k.until(() => luna.from(k.hero.at) < 14);
  k.fork(k.say('moonRadio.already', { patience: 1.5 }));
  yield* k.until(() => k.hero.to(cat.position(v3())) < 7);
  snore.cancel();
}

/** One knocks. Gently: it has been asleep since before there were doors. */
function* wake(k: Stage, luna: Luna, moon: Actor, cat: Actor): Flow {
  yield* k.scene(
    function* (k) {
      k.hero.place(luna.spot(4.2));
      k.host.music('moon');
      k.camera.cut(luna.shot({ distance: 190, distanceTo: 165, yaw: 24, yawTo: 14, pitch: -6, fov: 46 }));
      yield* k.wait(1.6);
      k.camera.cut(k.overCar(cat, 1, { back: 4.6, up: 2.4, fov: 52 }));
      yield* k.wait(0.7);
      k.prompt({ button: 'slap', action: 'tap', text: 'Knock' });
      for (let n = 1; n <= 3; n++) {
        yield* k.until(() => k.slapPressed);
        k.hero.gesture('knock', 0.55);
        yield* k.wait(0.16);
        k.cue('boing', k.hero.at, 0.4);
        k.burst('moondust', luna.spot(2.4).point, 0.7);
        k.cue('moonStir', luna.f, 0.3 + 0.2 * n);
        k.host.sim.punch(0, 0.12 * n);
        yield* k.wait(0.45);
      }
      k.prompt(null);
      cat.play('panic', 0.6);
      yield* k.wait(0.6);
      k.camera.cut(luna.shot({ distance: 150, distanceTo: 128, yaw: -4, pitch: 2, fov: 44, seconds: 5 }));
      moon.play('idle');
      moon.face(k.hero.at);
      k.cue('moonWake', luna.f);
      yield* k.wait(3.2);
      yield* says(k, 'moon.oh', 0.9);
    },
    { release: 0, skip: false },
  );
}

/** Why somebody who lives up there comes down here. */
function* itsYou(k: Stage, luna: Luna, moon: Actor): Flow {
  yield* k.scene(
    function* (k) {
      k.hero.place(luna.spot(4.2));
      // From its own nose it takes both eyes to see a car.
      moon.face(k.hero.at);
      const wide = (yaw: number, fov = 40) => luna.shot({ distance: 158, distanceTo: 150, yaw, yawTo: yaw * 0.7, pitch: 1, fov });
      // Down on the nose, the whole sky is somebody looking at you.
      const down = (side: number) => luna.shot({ distance: 94, distanceTo: 90, yaw: 5 * side, yawTo: 2 * side, pitch: -5, fov: 52, look: MOON * 1.01 });
      k.camera.cut(wide(-6));
      moon.play('talk');
      yield* says(k, 'moon.itsYou', 0.4);
      k.camera.cut(down(1));
      k.hero.feel('happy', 3);
      k.hero.gesture('wave', 1.6);
      yield* k.wait(1.8);
      k.camera.cut(wide(8));
      yield* says(k, 'moon.looking', 0.7);
      k.camera.cut(luna.shot({ distance: 104, distanceTo: 96, yaw: 20, yawTo: 14, pitch: 6, fov: 44, look: MOON * 0.7 }));
      yield* says(k, 'moon.asked', 0.7);
      k.camera.cut(k.portrait({ distance: 4.6, distanceTo: 4, yaw: 16, yawTo: 6 }));
      k.hero.feel('surprised', 3);
      yield* says(k, 'moon.gaveMine', 0.4);
      // Oh.
      k.hero.gesture('inspect', 1.8);
      yield* k.wait(1.9);
      k.camera.cut(wide(-9));
      yield* says(k, 'moon.lovelyTime', 0.6);
      // What it has been looking at, all this time: from here one can cover it with a glove.
      const home = beside(luna.spot(4.2).point, luna.spot(4.2).ahead, 0, 3, 0, v3());
      k.camera.cut((t, out) => {
        copy(out.up, luna.u);
        addScaled(out.position, home, luna.f, 1);
        addScaled(out.target, home, luna.f, 200);
        out.fov = 44 - 10 * smooth(t / 6);
      });
      yield* says(k, 'moon.tuesday', 0.8);
      k.camera.cut(down(-1));
      k.hero.feel('joy', 2);
      k.prompt({ button: 'hand', action: 'hold', text: 'High five?' });
      yield* k.until(() => k.handDown);
      k.prompt(null);
      k.hero.gesture('offer', 3.4);
      yield* k.wait(1.5);
      k.camera.cut(wide(5, 36));
      moon.play('think');
      yield* says(k, 'moon.cant', 1.1);
      k.camera.cut(k.portrait({ distance: 4.8, distanceTo: 3.8, yaw: 0, yawTo: 0, seconds: 4 }));
      k.hero.gesture(null);
      k.hero.feel('sad');
      yield* k.wait(2.2);
    },
    { release: 0 },
  );
}

/** They are in the title. */
function* theyreYours(k: Stage, luna: Luna, moon: Actor): Flow {
  yield* k.scene(
    function* (k) {
      const { hero } = k;
      const acting = k.play.acts.out;
      hero.place(luna.spot(4.2));
      k.music('sad');
      k.camera.cut(k.portrait({ distance: 4.4, distanceTo: 3.8, yaw: -14, yawTo: -4, pitch: 9, seconds: 6 }));
      hero.gesture('inspect', 3.2);
      yield* k.wait(2.4);
      yield* k.say('moonRadio.inTheTitle');
      yield* k.wait(0.4);
      // The one thing in this game that must be held for longer than is comfortable.
      yield* pull(k, { button: 'both', action: 'hold', text: 'Hold both' }, () => k.bothDown, 2.4);
      acting.leftGone = true;
      k.hero.feel('surprised', 1);
      yield* k.wait(0.7);
      yield* k.part((k) => across(k, luna, moon, 'left'));
      k.camera.cut(luna.shot({ distance: 120, distanceTo: 112, yaw: -16, yawTo: -10, pitch: 3, fov: 42, look: MOON * 0.6 }));
      moon.play('talk');
      yield* says(k, 'moon.sure', 0.8);
      k.camera.cut(k.portrait({ distance: 4.6, distanceTo: 3.9, yaw: 12, yawTo: 2 }));
      hero.feel('love');
      yield* pull(k, { button: 'hand', action: 'hold', text: 'Hold it out' }, () => k.handDown, 1.8);
      acting.rightGone = true;
      yield* k.wait(0.6);
      yield* k.part((k) => across(k, luna, moon, 'right'));
      moon.limb?.('left', 1);
      moon.limb?.('right', 1);
      k.host.sim.setArms(false, false);
      k.camera.cut(luna.shot({ distance: 185, distanceTo: 172, yaw: 0, pitch: 2, fov: 46, look: MOON * 0.2 }));
      moon.play('think');
      yield* says(k, 'moon.warm', 0.9);
      moon.play('cheer');
      k.camera.cut(luna.shot({ distance: 205, distanceTo: 190, yaw: 10, yawTo: -6, pitch: -4, fov: 50, look: 0 }));
      yield* k.title({ lead: 'MOON WITH', word: 'ARMS?', colour: 'night', finePrint: 'One previous owner. Two, really.' }, 'title.moonArms');
      k.photograph();
    },
    { release: 0, skip: false },
  );
  // Whoever skips the rest has given them away all the same.
  k.play.acts.out.leftGone = k.play.acts.out.rightGone = true;
}

/** Hold, and it comes; let go, and it stays. */
function* pull(k: Stage, p: { button: 'both' | 'hand'; action: 'hold'; text: string }, held: () => boolean, seconds: number): Flow {
  k.prompt(p);
  let f = 0;
  let creak = 0;
  k.hero.gesture('pullOff', 0);
  while (f < 1 && !k.fast) {
    yield;
    const on = held();
    f = Math.max(0, f + (on ? k.dt / seconds : -k.dt * 0.7));
    k.look({ vignette: 0.2 + 0.5 * f });
    creak -= k.dt;
    if (on && creak <= 0) {
      creak = 0.34 - 0.16 * f;
      k.cue('boing', k.hero.at, 0.15 + 0.5 * f);
      k.host.sim.punch(-1.2 * f, 0.1 + 0.2 * f);
    }
  }
  k.prompt(null);
  k.hero.gesture(null);
  k.cue('armPop', k.hero.at);
  k.burst('stars', k.hero.at, 1);
  k.host.sim.punch(5, 0.5);
}

/** An arm on its own, from a very small shoulder to a very large one, growing on the way. */
function* across(k: Stage, luna: Luna, moon: Actor, side: 'left' | 'right'): Flow {
  const arm = k.piece('arm', null);
  const from = above(k.hero.at, 1);
  const shoulder = v3();
  scale(shoulder, luna.r, side === 'right' ? MOON * 0.98 : -MOON * 0.98);
  addScaled(shoulder, shoulder, luna.u, -MOON * 0.15);
  addScaled(shoulder, shoulder, luna.f, MOON * 0.12);
  const p = v3();
  const out = scale(v3(), luna.f, 70);
  const k1 = side === 'right' ? 1 : -1;
  k.camera.cut(luna.shot({ distance: 150, distanceTo: 176, yaw: 7 * k1, yawTo: 16 * k1, pitch: 2, fov: 46, look: MOON * 0.3, seconds: 4.5 }));
  k.cue('float', from);
  for (let t = 0; t < 1; ) {
    yield;
    t = Math.min(1, t + (k.fast ? 1 : k.dt / 3));
    const f = smooth(t);
    lerpV(p, from, shoulder, f);
    addScaled(p, p, out, 4 * f * (1 - f) * 0.5);
    arm.place(p, luna.f, luna.u);
    arm.turn(0, 0, t * 5 * k1);
    arm.scale(1 + 22 * f * f);
    if (Math.random() < k.dt * 12) k.burst('stars', p, 0.3 + f);
  }
  arm.visible = false;
  k.cue('armPop', shoulder);
  k.burst('moondust', shoulder, 4);
  for (let t = 0; t < 1; ) {
    yield;
    t = Math.min(1, t + (k.fast ? 1 : k.dt / 0.8));
    // In with a wobble: it has been a while.
    moon.limb?.(side, Math.min(1.15, 0.55 + 0.45 * t + 0.16 * Math.sin(t * Math.PI * 2.5) * (1 - t)));
  }
  moon.limb?.(side, 1);
  yield* k.wait(0.6);
}

/** One of them has hands and one has not. There is a way round that. */
/** Rockets, everywhere round its face: much nearer to us than to it. */
function* rocketsRound(k: Stage, luna: Luna): Flow {
  const at = v3();
  for (let i = 0; ; i++) {
    const a = i * 2.4;
    const far = 40 + 18 * ((i * 0.618) % 1);
    addScaled(at, scale(at, luna.f, 200 - far), luna.r, Math.cos(a) * far * 0.72);
    addScaled(at, at, luna.u, 8 + Math.sin(a) * far * 0.42);
    k.burst('fireworks', at, 2.4);
    yield* k.wait(0.1);
  }
}

function* highBumper(k: Stage, luna: Luna, moon: Actor): Flow {
  const { hero } = k;
  yield* k.scene(
    function* (k) {
      hero.place(luna.spot(4.2));
      k.music('moon');
      k.camera.cut(luna.shot({ distance: 160, distanceTo: 150, yaw: -8, yawTo: -4, pitch: 0, fov: 46, look: MOON * 0.3 }));
      moon.play('talk');
      yield* says(k, 'moon.tides', 0.5);
      hero.feel('happy');
      k.camera.cut(k.portrait({ distance: 5.4, distanceTo: 5, yaw: 20, yawTo: 14 }));
      yield* says(k, 'moon.askAgain', 0.8);
      moon.play('highFive');
      k.camera.cut(luna.shot({ distance: 178, distanceTo: 170, yaw: 14, yawTo: 8, pitch: 0, fov: 48, look: MOON * 0.2 }));
      yield* k.wait(1.2);
      hero.look(moon.palm(v3()));
      yield* k.wait(0.6);
      yield* says(k, 'moon.bumper', 0.2);
      k.prompt({ button: 'stick', action: 'hold', text: 'Drive!' });
      yield* k.until(() => Math.hypot(k.s.input.stick.x, k.s.input.stick.y) > 0.3 || k.handDown || k.slapDown);
      k.prompt(null);
      // Off its cheek and into its hand: nobody misses this one.
      const palm = moon.palm(v3());
      const aside = dot(palm, luna.r) >= 0 ? 1 : -1;
      const from = above(luna.spot(34, aside * 90).point, 1.2);
      const way = sub(v3(), palm, from);
      const far = len(way) - REACH;
      normalize(way, way);
      hero.speedLimit(Infinity);
      k.host.sim.setGravity(0.02);
      k.music('chase');
      hero.feel('joy', 20);
      k.own(hero.hold());
      const glove = k.play.acts.out.right;
      k.own(() => void (glove.weight = 0));
      const p = copy(v3(), from);
      const nose = copy(v3(), luna.f);
      let flown = 0;
      let hit = false;
      let homeward = false;
      let since = 0;
      let fall = 0;
      k.each((gdt) => {
        if (!hit) flown = Math.min(1, flown + gdt / 2.7);
        else since += gdt;
        // Up to it, and then back the way it came, round and round, and in the end home.
        addScaled(p, from, way, flown * far - 9 * (1 - Math.exp(-since * 2.1)) - 3 * since);
        addScaled(p, p, luna.f, fall);
        if (homeward) fall += 95 * gdt;
        rotateAround(nose, luna.f, way, since * 9);
        k.host.sim.teleport({ ...p }, nose);
        if (homeward) k.host.sim.push(scale(v3(), luna.f, 95));
        else if (!hit) k.host.sim.push(scale(v3(), way, far / 2.7));
        addScaled(glove.target, p, way, REACH - 0.25);
        copy(glove.palm, way);
        glove.shape = 'open';
        glove.weight = hit ? 0 : 1;
      });
      k.camera.cut(luna.shot({ distance: 236, distanceTo: 226, yaw: aside * 9, yawTo: aside * 6, pitch: 2, fov: 46, look: MOON * 0.1 }));
      yield* k.until(() => flown > 0.3, 6);
      // Face to face with it, and over it the largest hand there is. (All that white is as bright as day.)
      k.look({ exposure: 0.66, snap: true });
      k.camera.cut((_t, out) => {
        const e = smooth((flown - 0.3) / 0.7);
        addScaled(out.position, p, way, -2.6 + 0.6 * e);
        addScaled(out.position, out.position, luna.f, 9.5 - 2.6 * e);
        // (The bars take a tenth of the picture at the top and at the bottom: the car is well above theirs.)
        addScaled(out.target, p, way, 3 - 0.8 * e);
        copy(out.up, way);
        out.fov = 62;
      });
      yield* k.until(() => flown >= 1, 8);
      hit = true;
      const near = addScaled(v3(), palm, way, -0.5);
      const down = scale(v3(), way, -1);
      k.cue('giantFive', near);
      k.burst('stars', near, 6, down);
      k.burst('moondust', near, 6, down);
      k.burst('confetti', near, 3, down);
      k.burst('fireworks', addScaled(v3(), near, luna.f, 1), 2.6);
      k.shout('HIGH BUMPER', 'great');
      hero.gesture('jazz', 0);
      k.look({ exposure: 3.2, bloom: 1.6, snap: true });
      const sideways = cross(v3(), way, luna.f);
      normalize(sideways, sideways);
      k.camera.cut((t, out) => {
        const shake = Math.exp(-t * 5);
        addScaled(out.position, palm, way, -7.5 - 3.6 * t);
        addScaled(out.position, out.position, luna.f, 15 + 10 * t);
        addScaled(out.target, palm, way, -4.6 + 1.2 * shake * Math.sin(t * 51));
        addScaled(out.target, out.target, sideways, 1.5 * shake * Math.sin(t * 69));
        copy(out.up, way);
        out.fov = 62;
      });
      yield* k.wait(0.05);
      // The eye closes to what this much white leaves of it: only then is there cloth to be seen in it.
      k.fork(k.turn('exposure', 0.44, 0.34));
      k.fork(k.turn('bloom', 0.5, 0.4));
      yield* k.wait(1);
      // It has waited four and a half billion years for that, and there is room for fireworks.
      moon.play('cheer');
      k.look({ exposure: 1, snap: true });
      k.camera.cut(luna.shot({ distance: 190, distanceTo: 216, yaw: aside * 10, yawTo: aside * 6, pitch: 3, fov: 50, look: MOON * 0.18, seconds: 3 }));
      const rockets = k.fork(rocketsRound(k, luna));
      yield* k.wait(2.2);
      rockets.cancel();
      // Home is that way, and downhill.
      homeward = true;
      yield* k.wait(1.4);
      yield* k.fade(1, 0.7, '#ffffff');
    },
    { release: 0, skip: false },
  );
}
