/**
 * G. All that joy, a half bar each: over the Moon, up in the air, round somebody's neck, on its feet, and
 * then everybody in one picture; and the title, which had one thing left to lose. H: the phone.
 */
import type { ActorGesture, ActorOptions, CastId } from '../../../src/contracts/story';
import type { Vec3 } from '../../../src/contracts/world';
import { around } from '../../../src/story/camera';
import { skyward } from '../../../src/story/missions/kit';
import { homeOf, onTheWay } from '../../../src/story/missions/nana';
import { BAR, BEAT, END, FPS } from '../grid.mjs';
import { above, addScaled, beside, clock, copy, cross, empty, frames, hand, heard, lerpV, light, normalize, projectOnPlane, put, rotateAround, scale, sub, upAt, v3, type Spot, type Stage } from '../kit';
import { roof } from './moon';
import { forever, type FilmShot } from './shot';

const HALF = 2 * BEAT;
const SPARE = 8;
const LEAD = 40;

/** Both hands up: how high over the car and how far out from its middle. */
function handsUp(k: Stage, wave = 0.16, high = 2.2, wide = 1.15): void {
  for (const [w, one] of [['left', -1], ['right', 1]] as const) {
    hand(k, w, (t, target, palm) => {
      beside(k.hero.at, k.hero.ahead, 0.15, high + wave * Math.sin(t * 9 + one), (wide + 0.5 * wave * Math.sin(t * 7)) * one, target);
      copy(palm, k.hero.ahead);
      return 1;
    });
  }
}

/** Her gate, and places round it: `forward` into the road (or up the path: negative), `right` as one looks out of it. */
function herGate(k: Stage, o: { people?: boolean } = {}) {
  const { gate } = homeOf(k.places);
  const place = (forward: number, right: number, ahead: Vec3 = gate.ahead): Spot => k.places.floor(beside(gate.point, gate.ahead, forward, 0, right, v3()), ahead);
  const house = k.piece('nanasHouse', gate);
  house.set('light', 1);
  k.traffic(0);
  empty(k, gate.point, 26, o);
  k.host.wear({ gloves: 'wool' });
  k.own(() => k.host.wear(null));
  return { gate, place, back: scale(v3(), gate.ahead, -1) };
}

const DANCERS: readonly [who: CastId, forward: number, right: number][] = [['bo', 0.5, -2.7], ['olive', -1.1, 3], ['pip', 1.5, 2.6]];

/** Who is in the picture: where they stand (metres before the gate, and to its right), and what they do for it. */
const EVERYBODY: readonly [who: CastId, forward: number, right: number, doing: ActorGesture, options?: ActorOptions][] = [
  ['nana', 1.5, -1.55, 'wave'],
  ['pip', 1.7, 1.75, 'cheer'],
  ['norm', 0.7, 3.0, 'handsOnHips'],
  ['mayor', 0.5, -3.1, 'wave'],
  ['olive', 0.2, 4.3, 'cheer'],
  ['bo', 0.1, -4.5, 'cheer'],
  ['perigee', -0.5, 2.2, 'wave'],
  ['person', -0.7, -2.3, 'cheer', { as: 'crowd3' }],
  ['person', -0.9, 3.7, 'cheer', { as: 'crowd2' }],
  ['person', -0.9, -3.8, 'cheer', { as: 'crowd1' }],
  ['person', -1.4, 0.9, 'cheer', { as: 'crowd5' }],
  ['person', -1.4, -0.8, 'cheer', { as: 'crowd4' }],
  ['cow', 1.3, 5.6, 'idle'],
  ['legs', 0.6, -5.9, 'dance'],
];

export const JOY: Record<string, FilmShot> = {
  /** Across all of it, with everybody who could hold on. */
  bike: {
    lead: LEAD,
    frames: BAR + SPARE,
    *play(k) {
      heard(k, LEAD, [[4, 'bell', 0.9], [10, 'bell', 0.9], [30, 'moo', 0.9]]);
      const now = clock(k, -LEAD);
      const { at, way } = roof(k);
      const up = upAt(at.point);
      const eye = beside(at.point, way, 1.4, 2.4, 0, v3());
      light(k, at, 21, { moonToward: skyward(eye, way, 23), moonStays: true, moonSize: 6.3, moonFace: 1, moonEyes: 1, wind: 0.1 });
      k.own(k.hero.hold());
      const FAR = 31;
      /** Where it is on frame f: degrees across and above the level. */
      const path = (f: number, out: Vec3): Vec3 => {
        const x = -27 + 0.98 * f;
        const h = 24.5 - 0.0125 * (x + 1) ** 2;
        const to = skyward(eye, rotateAround(v3(), way, up, (-x * Math.PI) / 180), h);
        return addScaled(out, eye, to, FAR);
      };
      const p = v3();
      const q = v3();
      const ahead = v3();
      const chain = (['nana', 'pip', 'person', 'cow'] as const).map((who, i) => k.actor(who, at, who === 'person' ? { as: 'crowd2' } : { seed: i }));
      for (const a of chain) a.play('hang');
      const feet = v3();
      const hold = v3();
      const along = v3();
      const face = v3();
      k.each((gdt) => {
        const f = now();
        path(f, p);
        path(f + 0.5, q);
        sub(ahead, q, p);
        k.host.sim.teleport({ ...p }, ahead);
        if (gdt > 0) k.host.sim.push(scale(v3(), ahead, 60));
        normalize(ahead, ahead);
        // By its bumper, and by each other's feet; a string of them, and it swings.
        addScaled(hold, p, ahead, -1.5);
        chain.forEach((a, i) => {
          path(f - 3.6 - 3.0 * (i + 1), feet);
          addScaled(feet, feet, up, 0.5 * Math.sin(f * 0.16 - i * 0.9) * (0.3 + 0.3 * i) - 0.35 * (i + 1));
          sub(along, hold, feet);
          normalize(along, along);
          addScaled(feet, hold, along, -2.2);
          projectOnPlane(face, up, along);
          normalize(face, face);
          a.place(feet, scale(v3(), face, -1), along);
          copy(hold, feet);
        });
      });
      handsUp(k, 0.3);
      k.hero.feel('joy', 9);
      const tilt = skyward(eye, way, 22);
      k.camera.handheld = 0.002;
      k.camera.cut((_t, out) => {
        copy(out.position, eye);
        copy(out.up, up);
        addScaled(out.target, eye, tilt, 50);
        out.fov = 46;
      });
      yield* forever();
    },
  },
  /** One, two, and up. */
  catch: {
    lead: LEAD,
    frames: HALF + SPARE,
    *play(k) {
      const now = clock(k, -LEAD);
      const at = k.places.spot(-14, 52, 0.3, -0.95);
      light(k, at, 17.6);
      k.traffic(0);
      empty(k, at.point, 22, { people: true });
      const spot = k.places.floor(at.point, at.ahead);
      k.own(k.hero.hold());
      const p = v3();
      const up = upAt(spot.point);
      const turned = v3();
      k.each(() => {
        // Up on the one, and in all those hands again on the two.
        const u = (((now() + 4) % HALF) + HALF) % HALF / HALF;
        addScaled(p, spot.point, up, 2.75 + 2.5 * 4 * u * (1 - u));
        rotateAround(turned, spot.ahead, up, -0.42 + 0.3 * Math.sin(now() / 13));
        k.host.sim.teleport({ ...p }, turned);
      });
      handsUp(k, 0.4, 1.25, 1.9);
      k.hero.feel('joy', 9);
      k.crowd({ center: spot.point, count: 13, radius: 2.5, inner: 0.7, focus: above(spot.point, 5), mood: 'handsUp' });
      k.crowd({ center: spot.point, count: 26, radius: 7.5, inner: 3.6, focus: above(spot.point, 4), mood: 'cheer' });
      const eye = beside(spot.point, spot.ahead, 8.4, 1.25, 3.4, v3());
      k.camera.handheld = 0.008;
      k.camera.cut((t, out) => {
        beside(eye, spot.ahead, -0.5 * t, 0, 0, out.position);
        copy(out.up, up);
        addScaled(out.target, spot.point, up, 3.5);
        out.fov = 50;
      });
      yield* frames(LEAD - 2);
      k.burst('confetti', above(spot.point, 5), 2.4);
      yield* frames(HALF / 2);
      k.burst('confetti', above(spot.point, 6), 2.4);
      yield* forever();
    },
  },
  /** For as long as anybody likes. */
  hug: {
    lead: LEAD,
    frames: HALF + SPARE,
    *play(k) {
      heard(k, LEAD, [[-1, 'hug', 1], [5, 'crowdAww', 0.5]]);
      const { gate, place, back } = herGate(k);
      light(k, gate, 18.2);
      const nana = put(k, 'nana', place(0.2, 0));
      const mark = place(2.75, 0, back);
      const stand = k.places.stand(mark, 0.05);
      k.own(k.hero.hold());
      k.each(() => k.host.sim.teleport({ ...stand }, back));
      nana.face(stand);
      nana.play('hug');
      k.hero.gesture('hug', 0);
      k.hero.feel('love', 9);
      const between = above(lerpV(v3(), nana.position(v3()), stand, 0.45), 0.7);
      k.camera.handheld = 0.005;
      k.camera.cut(around(between, gate.ahead, { distance: 5.6, distanceTo: 5, yaw: 74, yawTo: 84, pitch: 4, fov: 40, seconds: 2.6 }));
      yield* frames(LEAD - 4);
      for (;;) {
        k.burst('hearts', above(between, 1), 0.8);
        yield* frames(9);
      }
    },
  },
  /** On the beat, whatever the beat of this is. */
  dance: {
    lead: LEAD,
    frames: HALF + SPARE,
    *play(k) {
      heard(k, LEAD, [[0, 'crowdCheer', 0.8], [14, 'crowdClap', 0.9]]);
      const now = clock(k, -LEAD);
      const at = k.places.spot(-8, 26, 0.3, -0.95);
      light(k, at, 20.4);
      k.traffic(0);
      empty(k, at.point, 24, { people: true });
      const spot = k.places.floor(at.point, at.ahead);
      k.own(k.hero.hold());
      k.hero.place(spot);
      const side = (forward: number, right: number): Spot => k.places.floor(beside(spot.point, spot.ahead, forward, 0, right, v3()), spot.ahead);
      for (const [f, r] of [[-3.4, 5.4], [-3.4, -5.4], [-6, 0]] as const) k.crowd({ center: side(f, r).point, count: 13, radius: 3.4, inner: 0, focus: k.hero.at, mood: 'dance' });
      for (const [who, f, r] of DANCERS) put(k, who, side(f, r)).play('dance');
      k.hero.feel('joy', 9);
      k.hero.gesture('dance', 0);
      k.each(() => void (k.play.acts.out.gestureTime = 0.5 * (now() / BEAT + 6)));
      k.camera.handheld = 0.006;
      k.camera.cut((t, out) => {
        copy(out.up, upAt(spot.point));
        const a = 0.42 - 0.3 * t;
        beside(spot.point, spot.ahead, 5.3 * Math.cos(a), 0.7, 5.3 * Math.sin(a), out.position);
        beside(spot.point, spot.ahead, 0, 1.45, 0, out.target);
        out.fov = 54;
      });
      yield* frames(LEAD);
      k.burst('confetti', above(spot.point, 4), 2);
      yield* forever();
    },
  },
  /** For the whole town. */
  fireworks: {
    lead: LEAD,
    frames: HALF + SPARE,
    *play(k) {
      heard(k, LEAD, [[6, 'crowdCheer', 0.4]]);
      const { at, way } = roof(k);
      const up = upAt(at.point);
      const eye = beside(at.point, way, -5.4, 2.0, -1.5, v3());
      light(k, at, 21.4, { moonToward: skyward(eye, rotateAround(v3(), way, up, 0.3), 27), moonStays: true, moonSize: 2.6, moonFace: 1, moonEyes: 1 });
      k.own(k.hero.hold());
      k.hero.place(at);
      handsUp(k, 0.3);
      const tilt = skyward(eye, way, 13);
      k.camera.handheld = 0.004;
      k.camera.cut((t, out) => {
        beside(eye, way, 0.3 * t, 0, 0, out.position);
        copy(out.up, up);
        addScaled(out.target, out.position, tilt, 50);
        out.fov = 54;
      });
      yield* frames(LEAD - 14);
      const p = v3();
      for (let i = 0; ; i++) {
        const right = 34 * Math.sin(i * 2.4 + 0.6);
        const far = 24 + 16 * ((i * 0.618) % 1);
        const to = skyward(eye, rotateAround(v3(), way, up, (-right * Math.PI) / 180), 17 + 15 * ((i * 0.382) % 1));
        k.burst('fireworks', addScaled(p, eye, to, far), 5);
        yield* frames(3);
      }
    },
  },
  /** One at a time, as on the first day. Those are wool. */
  wool: {
    lead: LEAD,
    frames: HALF + SPARE,
    *play(k) {
      heard(k, LEAD, [[1, 'boing', 0.45], [15, 'boing', 0.45]]);
      const { gate, place, back } = herGate(k);
      light(k, gate, 17.4);
      const mark = place(4.2, 0.4, back);
      const stand = k.places.stand(mark, 0.05);
      k.own(k.hero.hold());
      k.each(() => k.host.sim.teleport({ ...stand }, back));
      put(k, 'nana', place(6.9, -1.7, gate.ahead)).play('knit');
      k.hero.feel('joy', 9);
      k.hero.gesture('jazz', 0);
      const eye = beside(stand, back, 4.7, 0.35, -0.9, v3());
      k.camera.handheld = 0.005;
      k.camera.cut((t, out) => {
        beside(eye, back, -0.4 * t, 0, 0.1 * t, out.position);
        copy(out.up, upAt(stand));
        beside(stand, back, 0, 0.5, 0, out.target);
        out.fov = 42;
      });
      yield* forever();
    },
  },
  /** One of them has the arms and one has the sleeves. */
  moonwave: {
    lead: LEAD,
    frames: HALF + SPARE,
    *play(k) {
      heard(k, LEAD, [[0, 'moonStir', 0.7]]);
      // Down her road, where the credits end too.
      const spot = onTheWay(k.places, homeOf(k.places), 700);
      const up = upAt(spot.point);
      const to = skyward(spot.point, spot.ahead, 20);
      light(k, spot, 19.8, { moonToward: to, moonStays: true, moonSize: 4.6, moonFace: 1, moonEyes: 1, moonArms: true });
      k.traffic(0);
      empty(k, spot.point, 26);
      k.host.wear({ gloves: 'wool' });
      k.own(() => k.host.wear(null));
      k.own(k.hero.hold());
      k.hero.place(spot);
      k.hero.gesture('wave', 0);
      k.hero.look(addScaled(v3(), spot.point, to, 400));
      k.camera.handheld = 0.004;
      k.camera.cut((t, out) => {
        beside(spot.point, spot.ahead, -7.2 - 0.4 * t, 1.5 + 0.12 * t, 1.6, out.position);
        copy(out.up, up);
        addScaled(out.target, out.position, skyward(spot.point, spot.ahead, 14), 60);
        out.fov = 54;
      });
      yield* forever();
    },
  },
  /** Say arms. And the title, once more; it had one thing left to lose. */
  everybody: {
    lead: 60,
    frames: END.phone + SPARE - END.photo,
    *play(k) {
      const now = clock(k, -60);
      const { gate, place } = herGate(k, { people: true });
      heard(k, 60, [[1, 'crowdCheer', 0.8], [16, 'crowdClap', 0.7]]);
      light(k, gate, 17.8);
      const mark = place(2.2, 0.1);
      const stand = k.places.stand(mark, 0.05);
      k.own(k.hero.hold());
      k.each(() => k.host.sim.teleport({ ...stand }, gate.ahead));
      k.hero.feel('joy', 20);
      const eye = beside(gate.point, gate.ahead, 10.4, 1.35, 1.1, v3());
      for (const [who, f, r, doing, options] of EVERYBODY) {
        const a = put(k, who, place(f, r), options);
        a.face(eye);
        a.play(doing);
      }
      // On its roof, where a cat would.
      const cat = k.actor('cat', mark);
      cat.play('sit');
      cat.face(eye);
      k.each(() => cat.place(beside(stand, gate.ahead, -0.3, 0.385, 0, v3()), gate.ahead));
      k.crowd({ center: place(-2.4, 0).point, count: 12, radius: 6.5, inner: 0, along: cross(v3(), upAt(gate.point), gate.ahead), focus: eye, mood: 'cheer' });
      handsUp(k, 0.2);
      k.camera.handheld = 0;
      const mid = place(0, 0.2).point;
      k.camera.cut((t, out) => {
        beside(eye, gate.ahead, -0.22 * Math.min(t, 4), 0, 0, out.position);
        copy(out.up, upAt(gate.point));
        addScaled(out.target, mid, out.up, 2.35);
        out.fov = 43;
      });
      yield* k.until(() => now() >= END.flash - END.photo);
      k.cue('camera');
      k.ui.flash('#ffffff', 0.5);
      // Nobody moves.
      k.slow(0, 0);
      yield* k.until(() => now() >= END.card - END.photo);
      k.ui.titleCard({ lead: 'CAR WITH', word: 'ARMS?', colour: 'coral', beat: BEAT / FPS, seconds: 4.9, dropQuestion: (END.rings[0] - END.card) / FPS });
      yield* forever();
    },
  },
};

/** H. Somebody ordered this. */
export const PHONE: Record<string, FilmShot> = {
  phone: {
    lead: 30,
    frames: END.out - END.phone,
    shows: 'fine',
    *play(k) {
      const now = clock(k, -30);
      const until = (f: number) => k.until(() => now() >= f - END.phone);
      const { studio } = k.host;
      if (!studio) return;
      const acting = k.play.acts.out;
      studio.enter('advert');
      k.own(() => {
        studio.leave();
        k.hero.feel('neutral');
        k.ui.finePrint(null);
        k.host.wear(null);
        acting.arms = 1;
      });
      // The same black room; but somebody is at home in there now.
      studio.shot('caught');
      acting.arms = 1;
      k.hero.feel('happy');
      yield* until(END.phone + 6);
      k.cue('phonePickUp');
      k.fork(k.say('armsCall.myCar', { unwritten: true }));
      yield* until(END.phone + 40);
      k.hero.feel('surprised');
      yield* until(END.phone + 86);
      // What arms?
      k.hero.feel('worried');
      k.fork(
        (function* () {
          while (acting.arms > 0) {
            acting.arms = Math.max(0, acting.arms - 1 / 26);
            yield;
          }
        })(),
      );
      yield* until(END.phone + 128);
      k.fork(k.say('armsCall.beige', { unwritten: true }));
      yield* until(END.beige);
      // (Silently: what there is to hear at that moment is a wrong note.)
      k.host.wear({ paint: 'beige' });
      k.hero.feel('neutral');
      k.ui.finePrint('Colour supplied: Beige.');
      yield* until(END.beige + 44);
      acting.arms = 1;
      acting.rightGone = false;
      k.hero.gesture('thumbsUp', 0);
      yield* forever();
    },
  },
};
