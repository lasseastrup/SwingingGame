/**
 * C to F. What everybody is looking at: it has a face, it opens its eyes, it is looking at somebody. Up
 * to it, by whatever has come loose and then the length of an arm; and a hand to be met there.
 */
import type { VehicleKind } from '../../../src/contracts/life';
import type { BystanderId, CastId } from '../../../src/contracts/story';
import type { Vec3 } from '../../../src/contracts/world';
import { skyward } from '../../../src/story/missions/kit';
import { BALL, FAR, foot, GRAVITY, loose, type Loose, Luna, MOON, needle, overThere, REACH, TOUCH } from '../../../src/story/missions/moon';
import { BAR, BEAT } from '../grid.mjs';
import { above, addScaled, beside, clock, copy, cross, dot, empty, frames, hand, hang, heard, hold, len, letGo, lerpV, light, normalize, projectOnPlane, put, rotateAround, scale, smooth, sub, upAt, v3, type Spot, type Stage } from '../kit';
import { forever, type FilmShot } from './shot';

/** The hour of all this: the windows are lit, and there is still some blue. */
const NIGHT = 21.3;
const DUSK = 20.6;
/** How high it stands over the roofs (degrees), and how large it is by now. */
const HIGH = 18;
const LARGE = 6;

/** A roof on the far side of the park, with the town in front and that behind the town. */
export function roof(k: Stage): { at: Spot; way: Vec3 } {
  const town = k.places.spot(-20, -35);
  const r = k.places.roof([344, -156], { min: 20, max: 40, within: 30 })!;
  const at = k.places.edge(r, -20, -35, 1.6);
  const way = projectOnPlane(v3(), sub(v3(), town.point, at.point), upAt(at.point));
  normalize(way, way);
  return { at: { ...at, ahead: way }, way };
}

function moonOver(k: Stage, at: Spot, way: Vec3, o: { high?: number; size?: number; eyes?: number } = {}): void {
  light(k, at, DUSK, { moonToward: skyward(at.point, way, o.high ?? HIGH), moonStays: true, moonSize: o.size ?? LARGE, moonFace: 1, moonEyes: o.eyes ?? 0, wind: 0.2, exposure: 1.1 });
}

/** Whatever it is, it goes up: slowly, turning over, as if it had been meaning to for years. */
function rise(k: Stage, kind: VehicleKind | CastId, s: Spot, speed: number, n: number, as?: BystanderId): void {
  const up = upAt(s.point);
  const f = v3();
  const u = v3();
  const p = v3();
  const tilt = v3();
  const vehicle = !(['cow', 'person', 'norm', 'mayor', 'cat'] as string[]).includes(kind);
  const ride = vehicle ? k.hire(kind as VehicleKind, s) : null;
  const body = ride?.body;
  const actor = vehicle ? null : k.actor(kind as CastId, s, as ? { as } : { seed: 100 + n });
  actor?.play('float');
  let t = n * 1.7;
  let h = 0;
  const place = (gdt: number) => {
    t += gdt;
    h += speed * gdt;
    addScaled(p, s.point, up, h + 0.4 * Math.sin(t * 0.7));
    rotateAround(f, s.ahead, up, t * (n % 2 ? 0.16 : -0.13));
    cross(tilt, f, up);
    normalize(tilt, tilt);
    rotateAround(u, up, tilt, 0.24 * Math.sin(t * 0.5));
    rotateAround(u, u, f, 0.2 * Math.sin(t * 0.37 + n));
    projectOnPlane(f, f, u);
    normalize(f, f);
    actor?.place(p, f, u);
    if (!body) return;
    copy(body.up, u);
    copy(body.forward, f);
    cross(body.right, f, u);
    addScaled(body.position, p, u, body.half.y);
    scale(body.velocity, up, speed);
  };
  place(0);
  k.each(place);
}

/** Where it is in the picture when the shot begins: metres off, degrees to the right and above the level; and metres a second. */
type Riser = readonly [kind: VehicleKind | CastId, far: number, right: number, high: number, speed: number, as?: BystanderId];
function everybody(k: Stage, eye: Vec3, way: Vec3, list: readonly Riser[]): void {
  list.forEach(([kind, far, right, high, speed, as], i) => {
    const up = upAt(eye);
    const to = skyward(eye, rotateAround(v3(), way, up, (-right * Math.PI) / 180), high);
    rise(k, kind, { point: addScaled(v3(), eye, to, far), ahead: way, x: 0, z: 0 }, speed, i, as);
  });
}

/** The way to the Moon from the foot of the Needle: nearly straight up. */
function overhead(k: Stage, at: Spot, degrees = 75): Vec3 {
  const n = needle(k.places);
  return skyward(at.point, sub(v3(), k.places.spot(n.x, n.z, 1, 0, n.height).point, at.point), degrees);
}

/** All of what has come loose, round the Needle, at night, with that over it. */
function climbing(k: Stage, size = 9.5): { steps: Loose[]; over: Vec3; at: Spot } {
  const at = k.places.on(foot(k.places), 30);
  const over = overhead(k, at);
  k.traffic(0);
  k.host.sim.setGravity(GRAVITY);
  k.own(() => k.host.sim.setGravity(1));
  light(k, at, NIGHT, { moonToward: over, moonStays: true, moonSize: size, moonFace: 1, moonEyes: 1, wind: 0.4 });
  return { steps: loose(k, at), over, at };
}

/** Up there: the Moon is a place, and somebody. */
function upThere(k: Stage) {
  const at = k.places.on(foot(k.places), 30);
  const over = overhead(k, at);
  light(k, at, NIGHT, { moonSize: 0, wind: 0 });
  const luna = new Luna(over, at.ahead);
  k.visit({ query: luna.world, centre: scale(v3(), over, FAR) });
  k.host.sim.setGravity(0.42);
  k.own(() => k.host.sim.setGravity(1));
  k.own(k.hero.hold());
  const moon = k.actor('moon', { point: v3(), ahead: luna.f, x: 0, z: 0 }, { scale: MOON });
  moon.place(v3(), luna.f, luna.u);
  return { luna, moon };
}

/** With its own two hands: a raised one, and the way to it from its cheek. */
function raised(k: Stage) {
  const { luna, moon } = upThere(k);
  moon.limb?.('left', 1);
  moon.limb?.('right', 1);
  moon.play('highFive');
  return { luna, moon, palm: () => moon.palm(v3()) };
}

/** From the car's middle to the palm of the one it is about to meet (m). */
const ARM = REACH;

/** From the ground beside its cheek to that hand: `side` is which of its hands that is (1: its right). */
function across(luna: Luna, goal: Vec3) {
  const side = dot(goal, luna.r) >= 0 ? 1 : -1;
  const start = above(luna.spot(34, side * 90).point, 1.2);
  const way = sub(v3(), goal, start);
  const far = len(way);
  normalize(way, way);
  return { goal, start, way, far, side };
}

/** The car's glove goes first. */
function gloveFirst(k: Stage, way: Vec3): void {
  hand(k, 'right', (_t, target, palm) => {
    addScaled(target, k.hero.at, way, ARM - 0.25);
    copy(palm, way);
    return 1;
  });
}

export const SKY: Record<string, FilmShot> = {
  /** Everything that is not tied down. */
  floats: {
    lead: 20,
    frames: 1.5 * BAR + 8,
    *play(k) {
      const { at, way } = roof(k);
      moonOver(k, at, way);
      heard(k, 20, [[1, 'float', 0.8], [10, 'crowdGasp', 0.5], [30, 'moo', 0.6], [58, 'float', 0.5]]);
      k.own(k.hero.hold());
      k.hero.place(at);
      k.hero.feel('surprised', 9);
      k.hero.look(addScaled(v3(), at.point, skyward(at.point, way, HIGH), 200));
      const eye = beside(at.point, way, -6.8, 2.1, 1.1, v3());
      everybody(k, eye, way, [
        ['person', 11.5, 25, 1, 0.55, 'crowd3'],
        ['cow', 15, -26, 7, 0.5],
        ['taxi', 30, 16, 26, 0.6],
        ['person', 20, -17, 1, 0.75, 'crowd2'],
        ['mayor', 24, 13, 4, 0.7],
        ['bus', 74, -14, 31, 0.9],
        ['icecream', 48, -32, 24, 0.7],
        ['person', 46, -7, 5, 0.9, 'crowd1'],
        ['cow', 58, 3, 32, 0.7],
        ['limo', 96, 27, 21, 0.9],
        ['person', 50, 6, 6, 1.0, 'crowd5'],
        ['hotdog', 80, -23, 17, 0.8],
        ['person', 60, 32, 12, 0.9, 'crowd6'],
        ['person', 70, -20, 9, 0.9, 'crowd4'],
        ['truck', 120, 9, 37, 0.9],
      ]);
      const tilt = skyward(at.point, way, 10);
      k.camera.handheld = 0.004;
      k.camera.cut((t, out) => {
        beside(eye, way, 0.32 * t, 0.03 * t, -0.08 * t, out.position);
        copy(out.up, upAt(at.point));
        addScaled(out.target, out.position, tilt, 60);
        out.fov = 56;
      });
      yield* forever();
    },
  },
  /** It has been looking at the ceiling all this time. */
  wakes: {
    lead: 20,
    frames: 1.5 * BAR,
    *play(k) {
      const { at, way } = roof(k);
      moonOver(k, at, way);
      k.own(k.hero.hold());
      k.hero.place({ ...at, point: beside(at.point, way, -14, 0, 0, v3()) });
      const eye = beside(at.point, way, 0, 2.4, 0, v3());
      everybody(k, eye, way, [
        ['person', 34, 17.5, 8, 0.8, 'crowd3'],
        ['cow', 52, -20, 12, 0.7],
        ['taxi', 74, 23, 21, 0.8],
        ['bus', 120, -24, 27, 0.9],
        ['person', 70, -9.5, 7, 0.9, 'crowd2'],
        ['person', 90, 10.5, 10, 0.9, 'crowd1'],
      ]);
      const tilt = skyward(at.point, way, 18.6);
      k.camera.handheld = 0.003;
      k.camera.cut((t, out) => {
        copy(out.position, eye);
        copy(out.up, upAt(at.point));
        addScaled(out.target, eye, tilt, 60);
        out.fov = 34 - 5 * smooth((t - 0.9) / 3);
      });
      yield* frames(20 + BEAT);
      k.cue('moonWake', addScaled(v3(), eye, tilt, 40), 0.9);
      k.fork(k.turn('moonEyes', 1, 1.15));
      yield* forever();
    },
  },
  /** She has said so all along. */
  perigee: {
    lead: 30,
    frames: BAR,
    *play(k) {
      const { at, way } = roof(k);
      moonOver(k, at, way, { eyes: 1 });
      k.own(k.hero.hold());
      k.hero.place({ ...at, point: beside(at.point, way, -4.4, 0, 6.2, v3()) });
      k.hero.feel('surprised', 9);
      const there = skyward(at.point, way, HIGH);
      k.hero.look(addScaled(v3(), at.point, there, 200));
      const her = put(k, 'perigee', { point: beside(at.point, way, -5.9, 0, 4.1, v3()), ahead: way, x: 0, z: 0 });
      her.face(addScaled(v3(), at.point, there, 200));
      her.play('idle');
      const eye = beside(at.point, way, -0.7, 1.25, 4.2, v3());
      const mark = beside(at.point, way, -5, 1.05, 4.95, v3());
      k.camera.handheld = 0.006;
      k.camera.cut((t, out) => {
        beside(eye, way, -0.1 * t, 0, 0.05 * t, out.position);
        copy(out.up, upAt(at.point));
        copy(out.target, mark);
        out.fov = 42;
      });
      yield* frames(30 + 10);
      // And round to it, for the rest of the sentence.
      her.face(k.hero.at);
      her.play('point');
      yield* frames(8);
      k.hero.look(her.head(v3()));
      yield* forever();
    },
  },
  /** Who, me? */
  me: {
    lead: 30,
    frames: BAR + 14,
    *play(k) {
      heard(k, 30, [[35, 'boing', 0.35]]);
      const now = clock(k, -30);
      const { at, way } = roof(k);
      moonOver(k, at, way, { eyes: 1 });
      const stand = k.places.stand({ ...at, point: beside(at.point, way, -4.4, 0, 6.2, v3()) }, 0.05);
      const there = addScaled(v3(), at.point, skyward(at.point, way, HIGH), 200);
      k.own(k.hero.hold());
      k.each(() => k.host.sim.teleport({ ...stand }, way));
      k.hero.feel('surprised', 9);
      k.hero.look(there);
      // Both hands to its face.
      for (const [w, one] of [['left', -1], ['right', 1]] as const) {
        hand(k, w, (_t, target, palm) => {
          const f = now();
          beside(k.hero.at, way, 1.3, -0.28 + 0.02 * Math.sin(f * 0.9 + one), 0.94 * one, target);
          const inwards = cross(v3(), upAt(k.hero.at), way);
          addScaled(palm, scale(palm, inwards, one), way, -0.45);
          return smooth((f - 33) / 6);
        });
      }
      const eye = beside(stand, way, 4.4, 0.42, -1.0, v3());
      k.camera.handheld = 0.006;
      k.camera.cut((t, out) => {
        beside(eye, way, -0.22 * t, 0, 0.06 * t, out.position);
        copy(out.up, upAt(at.point));
        beside(stand, way, 0.6, 0.22, 0, out.target);
        out.fov = 36;
      });
      // Left, and right. There is nobody else up here.
      yield* frames(30 + 8);
      k.hero.look(beside(stand, way, 4, 0.4, -14, v3()));
      yield* frames(11);
      k.hero.look(beside(stand, way, 4, 0.4, 14, v3()));
      yield* frames(12);
      k.hero.look(there);
      yield* forever();
    },
  },
  /** From the foot of the Needle: up. */
  foot: {
    lead: 40,
    frames: 1.5 * BAR,
    *play(k) {
      heard(k, 40, [[0, 'gust', 0.5], [8, 'moonStir', 1], [36, 'boing', 0.3]]);
      const now = clock(k, -40);
      const { at } = climbing(k);
      const way = overhead(k, at, 0);
      const mark = k.places.floor(at.point, way);
      const stand = k.places.stand(mark, 0.05);
      empty(k, at.point, 12);
      k.own(k.hero.hold());
      k.each(() => k.host.sim.teleport({ ...stand }, way));
      k.hero.look(addScaled(v3(), at.point, skyward(at.point, way, 60), 200));
      const eye = beside(at.point, way, -5.2, 0.5, -0.4, v3());
      k.camera.handheld = 0.004;
      k.camera.cut((t, out) => {
        beside(eye, way, 0.1 * t, 0, 0, out.position);
        copy(out.up, upAt(out.position));
        // From it to what is waiting.
        const e = smooth((now() - 6) / 52);
        addScaled(out.target, out.position, skyward(out.position, way, 9 + 33 * e), 60);
        out.fov = 58 + 32 * e;
      });
      yield* frames(40 + 34);
      // Both hands, then.
      k.hero.gesture('stretch', 0);
      yield* forever();
    },
  },
  /** From a bus to a taxi, under the eyes of all that. */
  up: {
    lead: 40,
    frames: BAR + 6,
    *play(k) {
      heard(k, 40, [[-3, 'gust', 0.6], [26, 'gust', 1]]);
      const now = clock(k, -40);
      const { steps } = climbing(k);
      const bus = steps[steps.length - 3].body;
      const taxi = steps[steps.length - 2].body;
      k.own(k.hero.hold());
      const up = upAt(bus.position);
      const way = projectOnPlane(v3(), sub(v3(), taxi.position, bus.position), up);
      normalize(way, way);
      const view = cross(v3(), up, way);
      const middle = lerpV(v3(), bus.position, taxi.position, 0.42);
      const eye = addScaled(v3(), middle, view, -26);
      addScaled(eye, eye, up, -7.5);
      const look = skyward(eye, view, 7);
      light(k, k.places.spot(-20, -35), NIGHT, { moonToward: skyward(eye, view, 16), moonStays: true, moonSize: 6, moonFace: 1, moonEyes: 1, wind: 0.4, exposure: 1.1 });
      k.camera.handheld = 0.003;
      k.camera.cut((t, out) => {
        addScaled(out.position, eye, view, 1.1 * t);
        copy(out.up, up);
        addScaled(out.target, out.position, look, 60);
        out.fov = 54;
      });
      yield* frames(40 - 6);
      const under = addScaled(v3(), bus.position, up, -bus.half.y);
      const L = 9;
      const a = 1.05;
      const start = addScaled(v3(), under, up, -L * Math.cos(a));
      addScaled(start, start, way, -L * Math.sin(a));
      const v = addScaled(v3(), scale(v3(), way, 11.5 * Math.cos(a)), up, -11.5 * Math.sin(a));
      hang(k, 'left', bus, under, L, { at: start, velocity: v, ahead: way });
      k.hero.feel('joy', 9);
      yield* k.until(() => now() >= 25);
      letGo(k, 'left');
      yield* k.until(() => now() >= 31);
      const belly = addScaled(v3(), taxi.position, up, -taxi.half.y);
      k.own(hold(k, 'left', taxi, belly));
      yield* forever();
    },
  },
  /** And the same from above. One should not look down. */
  down: {
    lead: 40,
    frames: 2 * BEAT + 8,
    *play(k) {
      heard(k, 40, [[-2, 'gust', 1], [17, 'gust', 0.8]]);
      const now = clock(k, -40);
      const { steps } = climbing(k);
      const s = steps[steps.length - 3];
      const up = upAt(s.body.position);
      const side = copy(v3(), s.body.right);
      const from = addScaled(v3(), addScaled(v3(), s.body.position, up, -26), side, 6.5);
      k.own(k.hero.hold());
      const p = v3();
      k.each((gdt) => {
        const t = now() / 30;
        addScaled(p, from, up, 21 * t - 1.6 * t * t);
        k.host.sim.teleport({ ...p }, s.body.forward);
        if (gdt > 0) k.host.sim.push(scale(v3(), up, 21));
      });
      k.hero.feel('joy', 9);
      for (const [w, one] of [['left', -1], ['right', 1]] as const) {
        hand(k, w, (_t, target, palm) => {
          beside(k.hero.at, s.body.forward, 0.5, 2.3, 1.15 * one, target);
          copy(palm, up);
          return 1;
        });
      }
      k.camera.handheld = 0;
      k.camera.cut((_t, view) => {
        addScaled(view.position, p, up, 7.5);
        addScaled(view.position, view.position, s.body.forward, 1.6);
        copy(view.up, s.body.forward);
        copy(view.target, p);
        view.fov = 78;
      });
      yield* forever();
    },
  },
  /** There is nothing left to hold on to but one thing. */
  reach: {
    lead: 40,
    frames: 2 * BEAT + 8,
    *play(k) {
      const { over, side } = longArm(k, 52, (f) => 3 + 0.5 * Math.max(0, f - 4) ** 2);
      const { hero } = k;
      const at = copy(v3(), hero.at);
      const up = upAt(at);
      const level = projectOnPlane(v3(), over, up);
      normalize(level, level);
      const eye = addScaled(v3(), at, level, -5.2);
      addScaled(eye, eye, side, -3.4);
      addScaled(eye, eye, up, -0.9);
      const aim = addScaled(v3(), at, over, 4.4);
      k.camera.handheld = 0.006;
      k.camera.cut((t, out) => {
        addScaled(out.position, eye, level, 0.4 * t);
        copy(out.up, up);
        copy(out.target, aim);
        out.fov = 62;
      });
      yield* forever();
    },
  },
  /** As far as it goes, and then as far as it goes again; and what it leaves behind. */
  glove: {
    lead: 40,
    frames: BAR + 6,
    *play(k) {
      const { over, tip, side, from } = longArm(k, 78, (f) => 34 + 0.0021 * Math.max(0, f + 24) ** 3);
      k.look({ exposure: 1.15, snap: true });
      const back = v3();
      k.camera.handheld = 0;
      k.camera.cut((t, out) => {
        const f = smooth((t - 1.3) / 2);
        // From ahead of it, looking back down: a hand, and a town that gets smaller.
        addScaled(out.position, tip, over, 4.2 - 0.5 * f);
        addScaled(out.position, out.position, side, 2.9 - 0.5 * f);
        normalize(back, sub(back, from, tip));
        addScaled(out.target, tip, back, 3.2);
        scale(out.up, side, -1);
        out.fov = 66 + 10 * f;
      });
      yield* forever();
    },
  },
  /** How far that is, from beside it. */
  longest: {
    lead: 40,
    frames: 1.5 * BAR,
    *play(k) {
      const now = clock(k, -40);
      const { over, from, side, arm } = longArm(k, 75, (f) => Math.min(TOUCH - 4, 900 + (TOUCH - 900) * smooth((f + 14) / 84)));
      arm.set('thick', 9);
      k.look({ moonSize: 0, exposure: 1.25, snap: true });
      yield* frames(2);
      const heart = addScaled(v3(), from, over, TOUCH + BALL * 0.97);
      const line = normalize(v3(), heart) ? scale(v3(), heart, 1 / len(heart)) : over;
      const view = overThere(line, side);
      const moon = k.actor('moon', { point: heart, ahead: view.face, x: 0, z: 0 }, { scale: BALL });
      moon.place(heart, view.face, view.up);
      moon.play('idle');
      const off = 4000;
      const across = cross(v3(), view.up, view.toward);
      const near = dot(heart, view.toward);
      const middle = (a: number) => (off * (a + 330 - 740) + 740 * near) / (2 * off - near);
      const aim = addScaled(v3(), scale(v3(), across, middle(dot(heart, across))), view.up, middle(dot(heart, view.up)));
      k.camera.handheld = 0;
      k.camera.cut((_t, out) => {
        copy(out.target, aim);
        addScaled(out.position, aim, view.toward, off * (1.08 - 0.05 * smooth((now() + 10) / 100)));
        copy(out.up, view.up);
        out.fov = 34;
      });
      yield* forever();
    },
  },
};

/** The arm that does not stop: `reach(frame)` metres of it, from the roof of the last bus. */
function longArm(k: Stage, high: number, reach: (f: number) => number, grown?: number) {
  const now = clock(k, -40);
  const { steps } = climbing(k);
  const at = k.places.on(foot(k.places), 30);
  const over = overhead(k, at, high);
  k.look({ moonToward: over, snap: true });
  const bus = steps[steps.length - 1];
  const { hero } = k;
  const up = upAt(bus.body.position);
  const level = projectOnPlane(v3(), over, up);
  normalize(level, level);
  const roof = addScaled(v3(), bus.body.position, bus.body.up, bus.body.half.y);
  k.own(hero.hold());
  k.host.sim.teleport(above(roof, 1.05), level);
  k.play.placed();
  hero.update();
  hero.look(addScaled(v3(), hero.at, over, 500));
  hero.feel('focus', 9);
  if (grown) k.fork(k.turn('moonSize', grown, 4));
  const arm = k.piece('longArm', null);
  arm.set('thick', 0.24);
  const acting = k.play.acts.out.right;
  const from = v3();
  const tip = v3();
  const side = cross(v3(), over, up);
  normalize(side, side);
  k.own(() => void (acting.weight = 0));
  k.each(() => {
    const r = reach(now());
    beside(hero.at, hero.ahead, 0.2, 0.55, 0.95, from);
    addScaled(tip, from, over, r);
    addScaled(tip, tip, side, 14 * Math.sin(Math.min(1, r / 900) * Math.PI) * Math.sin(k.time * 1.1));
    arm.place(from, over);
    arm.reachTo(tip);
    copy(acting.target, addScaled(v3(), from, over, 1.6));
    copy(acting.palm, over);
    acting.shape = 'open';
    acting.weight = 1;
  });
  k.fork(
    (function* () {
      yield* frames(40 + 4);
      k.cue('armPop', hero.at);
    })(),
  );
  return { over, from, tip, side, arm, bus };
}

export const THERE: Record<string, FilmShot> = {
  /** What it wanted, all this time. */
  nose: {
    lead: 40,
    frames: 1.5 * BAR,
    *play(k) {
      heard(k, 40, [[0, 'moonStir', 0.5]]);
      const { luna, moon } = upThere(k);
      const at = luna.spot(4.2);
      k.hero.place(at);
      moon.play('idle');
      moon.face(k.hero.at);
      k.camera.handheld = 0;
      k.camera.cut(luna.shot({ distance: 100, distanceTo: 88, yaw: 6, yawTo: 1, pitch: -5, fov: 52, look: MOON * 1.01, seconds: 5 }));
      k.hero.feel('happy', 9);
      yield* frames(40 + 6);
      moon.play('talk');
      yield* frames(30);
      k.hero.gesture('wave', 0);
      yield* forever();
    },
  },
  /** One of them has a small hand, and one has not. */
  palm: {
    lead: 120,
    frames: 2 * BAR + 4,
    *play(k) {
      heard(k, 120, [[0, 'moonStir', 1], [30, 'float', 0.8]]);
      const now = clock(k, -120);
      const { luna, moon, palm } = raised(k);
      const { hero } = k;
      yield* frames(50);
      const { goal, start, way, far, side } = across(luna, palm());
      moon.face(start);
      k.host.sim.setGravity(0.02);
      hero.feel('joy', 20);
      // Down again, to be seen coming up.
      moon.play('idle');
      const HIT = 2 * BAR;
      const p = v3();
      // The glove is on it when the music stops.
      const last = far - ARM;
      k.each(() => {
        const u = Math.min(1, Math.max(0, (now() - 30) / (HIT - 30)));
        lerpV(p, start, goal, (u * last) / far);
        k.host.sim.teleport({ ...p }, luna.f);
        if (u > 0 && u < 1) k.host.sim.push(scale(v3(), way, (last * 30) / (HIT - 30)));
      });
      gloveFirst(k, way);
      k.camera.handheld = 0;
      const wide = luna.shot({ distance: 236, distanceTo: 222, yaw: side * 10, yawTo: side * 5, pitch: 2, fov: 46, look: MOON * 0.1, seconds: 5 });
      let near = false;
      k.camera.cut((t, out) => {
        if (now() < 44) return wide(t, out);
        if (!near) k.look({ exposure: 0.5, snap: true });
        near = true;
        const e = smooth((now() - 44) / (HIT - 44));
        addScaled(out.position, p, way, -2.6 + 0.6 * e);
        addScaled(out.position, out.position, luna.f, 9.5 - 2.6 * e);
        addScaled(out.target, p, way, 5.2 - 1.6 * e);
        copy(out.up, way);
        out.fov = 60;
      });
      yield* frames(68);
      moon.play('highFive');
      yield* forever();
    },
  },
  /** Nothing is heard. */
  touch: {
    lead: 60,
    frames: BAR + 4,
    *play(k) {
      const now = clock(k, -60);
      const { luna, moon, palm } = raised(k);
      yield* frames(40);
      const { goal, way } = across(luna, palm());
      const p = addScaled(v3(), goal, way, -ARM - 0.6);
      moon.face(p);
      k.host.sim.setGravity(0.02);
      const TOUCHED = 26;
      k.each(() => {
        // The last hand's breadth takes a second.
        const e = Math.min(1, Math.max(0, now() / TOUCHED));
        addScaled(p, goal, way, -ARM - 0.6 * (1 - e) ** 1.4);
        k.host.sim.teleport({ ...p }, luna.f);
      });
      k.hero.feel('love', 20);
      k.hero.look(goal);
      gloveFirst(k, way);
      k.look({ exposure: 0.35, snap: true });
      const across_ = cross(v3(), way, luna.f);
      normalize(across_, across_);
      k.camera.handheld = 0;
      k.camera.cut((_t, out) => {
        const e = now() / BAR;
        addScaled(out.position, goal, way, -4.5 + 0.3 * e);
        addScaled(out.position, out.position, luna.f, 6.2 - 0.6 * e);
        addScaled(out.position, out.position, across_, -1.1);
        addScaled(out.target, goal, way, -2.3 + 0.2 * e);
        copy(out.up, way);
        out.fov = 50 - 4 * e;
      });
      yield* k.until(() => now() >= TOUCHED);
      k.burst('moondust', addScaled(v3(), goal, way, -0.15), 0.5, scale(v3(), way, -1));
      yield* forever();
    },
  },
  /** And then it is. */
  boom: {
    lead: 60,
    frames: 2 * BEAT + 6,
    *play(k) {
      const now = clock(k, -60);
      const { luna, moon, palm } = raised(k);
      yield* frames(40);
      const { goal, way } = across(luna, palm());
      const p = addScaled(v3(), goal, way, -ARM);
      moon.face(p);
      k.host.sim.setGravity(0.02);
      const aside = cross(v3(), way, luna.f);
      normalize(aside, aside);
      k.each(() => {
        const f = Math.max(0, now());
        // Back the way it came, and round and round.
        addScaled(p, goal, way, -ARM - 9 * (1 - Math.exp(-f / 14)) - 0.1 * f);
        const turn = rotateAround(v3(), luna.f, way, f * 0.3);
        k.host.sim.teleport({ ...p }, turn);
      });
      k.hero.feel('joy', 20);
      k.hero.gesture('jazz', 0);
      k.camera.handheld = 0;
      k.camera.cut((_t, out) => {
        const f = Math.max(0, now());
        const hit = f > 0 ? Math.exp(-f / 6) : 0;
        addScaled(out.position, goal, way, -7.5 - 0.12 * f);
        addScaled(out.position, out.position, luna.f, 15 + 0.35 * f);
        addScaled(out.target, goal, way, -4.6);
        addScaled(out.target, out.target, aside, 1.5 * hit * Math.sin(f * 2.3));
        addScaled(out.target, out.target, way, 1.2 * hit * Math.sin(f * 1.7));
        copy(out.up, way);
        out.fov = 62;
      });
      yield* k.until(() => now() >= 0);
      const near = addScaled(v3(), goal, way, -0.5);
      const down = scale(v3(), way, -1);
      const around = (right: number, up: number) => {
        const q = addScaled(v3(), near, aside, right);
        return addScaled(q, q, way, up);
      };
      k.cue('giantFive', near);
      k.burst('stars', near, 6, down);
      k.burst('moondust', near, 6, down);
      k.burst('confetti', near, 3, down);
      k.burst('fireworks', addScaled(v3(), near, luna.f, 1), 2.6);
      k.look({ exposure: 2.6, bloom: 1.5, snap: true });
      yield;
      yield;
      // (White, in the sun: any more than this, and there is no cloth to be seen.)
      k.fork(k.turn('exposure', 0.16, 0.22));
      k.fork(k.turn('bloom', 0.5, 0.4));
      yield* frames(6);
      k.burst('fireworks', around(9, -4), 1.8);
      yield* frames(5);
      k.burst('fireworks', around(-10, -6), 1.8);
      yield* forever();
    },
  },
  /** It has never been happier; and it has been around. */
  beams: {
    lead: 60,
    frames: 2 * BEAT + 6,
    *play(k) {
      const now = clock(k, -60);
      const { luna, moon, palm } = raised(k);
      yield* frames(40);
      const { goal, way, side } = across(luna, palm());
      const p = addScaled(v3(), goal, way, -ARM);
      k.host.sim.setGravity(0.02);
      k.each((gdt) => {
        addScaled(p, p, way, -30 * gdt);
        k.host.sim.teleport({ ...p }, luna.f);
      });
      k.hero.feel('joy', 20);
      k.hero.gesture('jazz', 0);
      moon.play('cheer');
      k.camera.handheld = 0;
      k.camera.cut(luna.shot({ distance: 190, distanceTo: 214, yaw: side * 10, yawTo: side * 6, pitch: 3, fov: 50, look: MOON * 0.18, seconds: 2.4 }));
      k.fork(
        (function* () {
          yield* k.until(() => now() >= -12);
          // A sky full of it, nearer to us than to it.
          const eye = v3();
          for (let i = 0; ; i++) {
            const a = i * 2.4;
            const far = 40 + 18 * ((i * 0.618) % 1);
            addScaled(eye, scale(eye, luna.f, 200 - far), luna.r, Math.cos(a) * far * 0.72);
            addScaled(eye, eye, luna.u, 8 + Math.sin(a) * far * 0.42);
            k.burst('fireworks', eye, 2.4);
            yield* frames(3);
          }
        })(),
      );
      yield* forever();
    },
  },
};
