/** B4. Anything else a car may be with: two beats each, and nobody explains any of it. */
import type { Loadout } from '../../../src/contracts/cosmetics';
import { hat } from '../../../src/story/missions/hat';
import { BEAT } from '../grid.mjs';
import { above, addScaled, along, beside, clock, copy, dot, empty, frames, hand, hang, heard, lerpV, light, put, rotateAround, scale, smooth, sub, upAt, v3, type Flow, type Spot, type Stage } from '../kit';
import { forever, type FilmShot } from './shot';

const HALF = 2 * BEAT;
/** Every shot is a little longer than its place in the film, for the scissors. */
const SPARE = 8;
/** A platform with microphones (m). */
const PODIUM = 1.15;

const back = (s: Spot): Spot => ({ ...s, ahead: scale(v3(), s.ahead, -1) });

/** The car drives along a street by its own engine, from `from` metres, at `speed`; `weave` metres to either side of its line. */
function cruise(k: Stage, near: readonly [number, number], o: { from: number; speed: number; right?: number; weave?: number; length?: number; wide?: readonly [number, number] }) {
  const s = k.places.stretch([near[0], near[1]], o.length ?? 150, { minWidth: o.wide?.[0] ?? 6, maxWidth: o.wide?.[1] ?? 10 });
  k.own(k.hero.hold());
  k.host.controls('stick');
  k.hero.speedLimit(o.speed);
  k.own(() => k.hero.speedLimit(Infinity));
  const side = (at: number, right: number): Spot => {
    const p = k.places.on(s, at);
    const q = k.places.floor(beside(p.point, p.ahead, 0, 0, right, v3()), p.ahead);
    return q;
  };
  const start = side(o.from, o.right ?? 0);
  k.hero.place(start);
  k.host.sim.push(scale(v3(), start.ahead, o.speed));
  k.fork(
    (function* (): Flow {
      const step = o.weave ? 11 : s.length;
      for (let at = o.from + step, i = 0; at < s.length + step; at += step, i++) {
        const right = (o.right ?? 0) + (o.weave ?? 0) * (i % 2 ? 1 : -1);
        yield* k.drive(side(Math.min(at, s.length - 4), right).point, { speed: o.speed, stop: false, within: 5, timeout: 60 });
      }
    })(),
  );
  return { street: s, side, ahead: start.ahead };
}

export const TOWN: Record<string, FilmShot> = {
  /** Nine of them, on one arm. */
  pizza: {
    lead: 50,
    frames: HALF + SPARE,
    *play(k) {
      heard(k, 50, [[3, 'boing', 0.35], [15, 'boing', 0.5], [22, 'crowdGasp', 0.4]]);
      light(k, { x: -110 }, 16.6);
      k.traffic(0);
      const c = cruise(k, [-110, -275], { from: 4, speed: 12.5, weave: 1.7, length: 100, wide: [5, 8] });
      empty(k, c.side(40, 0).point, 45);
      yield* frames(8);
      k.play.carry.take('pizza', { hand: 'left', count: 9, wobble: 1 });
      k.own(() => k.play.carry.free());
      k.hero.feel('worried', 9);
      k.camera.cut(along(k, { ahead: 5.0, up: -0.1, right: -2.1, to: { ahead: 4.0, up: 0.2, right: -1.4 }, seconds: 2.4, fov: 57, lift: 0.95 }));
      yield* forever();
    },
  },
  /** People will listen to a hat. */
  speech: {
    lead: 50,
    frames: HALF + SPARE,
    *play(k) {
      const at = hat.where(k.places);
      heard(k, 50, [[0, 'crowdCheer', 0.9], [5, 'camera'], [13, 'camera'], [18, 'camera']]);
      light(k, at, 10.4);
      k.traffic(0);
      empty(k, at.point, 24, { people: true });
      k.piece('podium', at);
      const low = k.places.floor(beside(at.point, at.ahead, 2.5, 0, 0, v3()), at.ahead);
      k.piece('lectern', low);
      k.play.carry.take('hat', { roof: true });
      k.own(() => k.play.carry.free());
      const stand = above(at.point, PODIUM + 1.02);
      k.own(k.hero.hold());
      k.each(() => k.host.sim.teleport({ ...stand }, at.ahead));
      const front = k.places.floor(beside(at.point, at.ahead, 7.6, 0, 0, v3()), at.ahead);
      k.crowd({ center: front.point, count: 46, radius: 5.2, inner: 0, focus: stand, mood: 'handsUp' });
      k.camera.cut((t, out) => {
        copy(out.up, upAt(at.point));
        beside(at.point, at.ahead, 14.2 - 1.2 * t, 2.35, 1.4 - 0.9 * t, out.position);
        beside(at.point, at.ahead, 0, 2.25, 0, out.target);
        out.fov = 30;
      });
      k.hero.feel('smug');
      yield* frames(50 - 10);
      k.hero.gesture('point', 0.75);
      yield* frames(10);
      k.burst('confetti', above(front.point, 4.4), 1.6);
      yield* frames(BEAT - 4);
      k.hero.gesture('flex', 1);
      yield* forever();
    },
  },
  /** The other one has legs. */
  race: {
    lead: 60,
    frames: HALF + SPARE,
    *play(k) {
      const now = clock(k, -60);
      heard(k, 60, [[2, 'gust', 0.5], [13, 'honk', 0.7]]);
      // (The camera runs along with the two of them. The blur is the street's, and only one of them is ours to leave out.)
      light(k, { x: 250 }, 10.5, { motionBlur: 0.25 });
      k.traffic(0);
      const SPEED = 15;
      const c = cruise(k, [260, 220], { from: 6, speed: SPEED, right: -1.9, length: 170, wide: [14, 16] });
      empty(k, c.side(80, 0).point, 90);
      const rival = put(k, 'legs', c.side(6, 1.9));
      rival.goTo(c.side(c.street.length - 4, 1.9).point, SPEED);
      k.hero.feel('focus', 9);
      const p = v3();
      const feet = v3();
      // Neck and neck, and then a nose in it: ours.
      k.each(() => {
        rival.position(feet);
        const lead = dot(sub(p, k.hero.at, feet), c.ahead);
        const want = -0.7 + 1.7 * smooth((now() - 4) / 24);
        k.hero.speedLimit(Math.max(8, Math.min(26, SPEED + 3 * (want - lead))));
      });
      const eye = v3();
      k.camera.handheld = 0.02;
      k.camera.cut((t, out) => {
        rival.position(feet);
        const e = smooth((t - 1.8) / 1.1);
        copy(out.up, upAt(feet));
        // In front of the two of them, low, a little to one side.
        beside(feet, c.ahead, 6.3 - 0.9 * e, 0.62, -3.0 + 1.6 * e, eye);
        copy(out.position, eye);
        beside(feet, c.ahead, 0, 1.45, -1.75, out.target);
        out.fov = 50;
      });
      yield* forever();
    },
  },
  /** One from the Department. Return to sender. */
  clamp: {
    lead: 40,
    frames: HALF + SPARE,
    *play(k) {
      const now = clock(k, -40);
      const s = k.places.stretch([-20, 65], 80, { minWidth: 6, maxWidth: 10 });
      const at = k.places.on(s, 26);
      light(k, at, 17.2);
      k.traffic(0);
      empty(k, at.point, 30);
      const stand = k.places.stand(k.places.floor(at.point, at.ahead), 0.05);
      k.own(k.hero.hold());
      k.each(() => k.host.sim.teleport({ ...stand }, at.ahead));
      const norm = put(k, 'norm', back(k.places.floor(beside(at.point, at.ahead, 5.4, 0, 1.75, v3()), at.ahead)));
      norm.face(k.hero.at);
      norm.play('point');
      const clamp = k.piece('clamp', null);
      const thrown = beside(at.point, at.ahead, 5.0, 1.75, 1.1, v3());
      const HIT = BEAT - 2;
      const meet = beside(at.point, at.ahead, 2.5, 1.45, 0.95, v3());
      const lens = beside(at.point, at.ahead, 8.4, 1.45, -0.55, v3());
      const glass = beside(lens, at.ahead, -1.02, -0.04, 0, v3());
      const p = v3();
      k.each(() => {
        const f = now();
        if (f < HIT) {
          const u = Math.max(0, (f + 3) / (HIT + 3));
          lerpV(p, thrown, meet, u);
          addScaled(p, p, upAt(p), 2.6 * u * (1 - u));
          clamp.turn(f * 0.29, 0, f * 0.21);
        } else {
          // Back where it came from, and a little past that: us.
          const u = Math.min(1, (f - HIT) / 13);
          lerpV(p, meet, glass, u);
          addScaled(p, p, upAt(p), 1.1 * u * (1 - u));
          clamp.turn((1 - u) * 7.4, Math.PI / 2, (1 - u) * 5.2);
        }
        clamp.place(p, at.ahead);
        clamp.visible = f > -3;
      });
      const wind = beside(at.point, at.ahead, 0.1, 2.35, 2.0, v3());
      const over = beside(at.point, at.ahead, 3.0, 1.2, -1.2, v3());
      hand(k, 'right', (_t, target, palm) => {
        const f = now();
        copy(palm, at.ahead);
        if (f < HIT - 4) copy(target, wind);
        else if (f < HIT) lerpV(target, wind, meet, ((f - HIT + 4) / 4) ** 1.6);
        else lerpV(target, meet, over, smooth((f - HIT) / 5));
        return smooth((f + 14) / 10);
      });
      k.hero.feel('focus', 9);
      k.camera.cut((_t, out) => {
        copy(out.up, upAt(at.point));
        copy(out.position, lens);
        beside(at.point, at.ahead, 0, 1.2, 0.35, out.target);
        const hit = now() < HIT ? 0 : Math.exp(-(now() - HIT) / 3);
        const stuck = now() < HIT + 13 ? 0 : Math.exp(-(now() - HIT - 13) / 2);
        addScaled(out.target, out.target, out.up, 0.16 * hit * Math.sin(now() * 2.3) + 0.5 * stuck * Math.sin(now() * 2.6));
        out.fov = 44 - 4 * hit;
      });
      yield* frames(40 + HIT);
      k.cue('clampBreak', meet, 0.8);
      k.burst('sparks', meet, 1.2);
      k.burst('stars', beside(meet, at.ahead, -0.8, 0, 0, v3()), 0.8);
      k.hero.feel('smug', 9);
      norm.play('panic');
      yield* frames(13);
      k.cue('clampLock', lens);
      yield* forever();
    },
  },
  /** It was up there anyway. */
  cow: {
    lead: 40,
    frames: HALF + SPARE,
    *play(k) {
      const m = k.places.spot(180, -120, -0.5, 0.86, 46);
      light(k, m, 9.6);
      const body = k.body('cow', { x: 0.75, y: 0.85, z: 1.35 });
      const cow = k.actor('cow', m, { seed: 4 });
      cow.play('float');
      const up = upAt(m.point);
      const p = v3();
      let t = 0;
      const drift = (gdt: number) => {
        t += gdt;
        beside(m.point, m.ahead, 1.6 * t, 0.35 * Math.sin(t * 1.4), 0, p);
        cow.place(p, m.ahead);
        addScaled(body.position, p, up, body.half.y);
        scale(body.velocity, m.ahead, 1.6);
      };
      copy(body.up, up);
      copy(body.forward, m.ahead);
      beside(v3(), m.ahead, 0, 0, 1, v3());
      const right = beside(m.point, m.ahead, 0, 0, 1, v3());
      addScaled(body.right, right, m.point, -1);
      drift(0);
      k.each(drift);
      k.own(k.hero.hold());
      // It looks where we are.
      const front = rotateAround(v3(), m.ahead, up, (62 * Math.PI) / 180);
      hang(k, 'right', body, above(p, 0.15), 5, { ahead: front });
      k.hero.feel('happy');
      k.camera.cut((s, out) => {
        copy(out.up, up);
        beside(p, m.ahead, 6.4 - 0.8 * s, -4.4 + 0.4 * s, -10.6 + 0.6 * s, out.position);
        beside(p, m.ahead, 0.3, -2.3, 0, out.target);
        out.fov = 48;
      });
      yield* frames(40 + 6);
      k.cue('moo', p);
      k.hero.gesture('wave', 0);
      yield* forever();
    },
  },
  /** An ordinary car. */
  disguise: {
    lead: 30,
    frames: HALF + SPARE,
    *play(k) {
      const now = clock(k, -30);
      light(k, { x: -250 }, 11.4);
      k.traffic(0);
      k.play.acts.out.disguise = true;
      k.play.acts.out.arms = 0;
      k.own(() => {
        k.play.acts.out.disguise = false;
        k.play.acts.out.arms = 1;
      });
      const c = cruise(k, [-260, 122], { from: 21.6, speed: 3.3, length: 80, right: -1.2 });
      const mid = c.side(26.4, -1.2);
      empty(k, mid.point, 24);
      k.hero.feel('neutral', 9);
      const kerb = k.places.kerb(c.street, 29.1, 'left', 0.55);
      const norm = put(k, 'norm', { ...kerb, ahead: scale(v3(), mid.ahead, -1) });
      norm.play('write');
      k.camera.cut((t, out) => {
        copy(out.up, upAt(mid.point));
        beside(mid.point, mid.ahead, 1.9, 1.25, 5.8, out.position);
        beside(mid.point, mid.ahead, 0.9 + 0.3 * t, 1.3, 0, out.target);
        out.fov = 42;
      });
      // It would have been fine.
      k.each(() => void (k.play.acts.out.arms = smooth((now() - 10) / 3)));
      hand(k, 'right', (_t, target, palm) => {
        const f = now();
        beside(k.hero.at, mid.ahead, 0.25 + 0.32 * Math.sin((f - 10) * 0.62), 1.75, 0.75, target);
        beside(v3(), mid.ahead, 0, 0, 1, palm);
        return smooth((f - 11) / 4);
      });
      yield* frames(30 + 10);
      k.cue('armPop', k.hero.at, 0.5);
      k.hero.feel('happy');
      yield* frames(6);
      norm.face(k.hero.at);
      norm.play('idle');
      yield* forever();
    },
  },
  /** Something to wear. */
  outfits: {
    lead: 100,
    frames: HALF + SPARE,
    *play(k) {
      const { studio } = k.host;
      if (!studio) return;
      const all: Partial<Loadout>[] = [
        { paint: 'flames', hat: 'viking', gloves: 'boxing' },
        { paint: 'cow', hat: 'cow', gloves: 'foam' },
        { paint: 'galaxy', hat: 'halo', gloves: 'moon' },
        { paint: 'taxi', hat: 'siren', gloves: 'dish' },
        { paint: 'leopard', hat: 'crown', gloves: 'gold' },
        { paint: 'melon', hat: 'cat', gloves: 'lobster' },
        { paint: 'zebra', hat: 'party', gloves: 'paws' },
        { paint: 'chrome', hat: 'mayor', gloves: 'white' },
      ];
      studio.enter('garage');
      // It has its own opinions of clothes there. Not today.
      const set = (studio as unknown as { stage: { directs: boolean } }).stage;
      set.directs = false;
      k.own(() => {
        set.directs = true;
        studio.leave();
        k.host.wear(null);
      });
      studio.shot('hat');
      // Everything has been on once before anybody looks.
      for (const o of all) {
        k.host.wear(o);
        yield* frames(8);
      }
      k.host.wear(all[0]);
      k.hero.feel('joy');
      yield* frames(100 - 8 * all.length);
      const poses = ['flex', 'think', 'heart', 'salute', 'jazz', 'shush', 'dance', 'thumbsUp'] as const;
      for (let i = 0; i < all.length; i++) {
        k.host.wear(all[i]);
        k.hero.gesture(poses[i], 0);
        k.play.acts.out.gestureTime = 0.45;
        k.cue('equip');
        yield* frames(Math.round(3.5 * (i + 1)) - Math.round(3.5 * i));
      }
      yield* forever();
    },
  },
  /** Everybody dances. Then nobody does. */
  stops: {
    lead: 50,
    frames: HALF + SPARE,
    *play(k) {
      const now = clock(k, -50);
      // They clap to it, and then something in the sky has moved.
      heard(k, 50, [[0, 'crowdClap', 0.9], [BEAT, 'crowdGasp', 1]]);
      const at = k.places.spot(-8, 26, 0.3, -0.95);
      light(k, at, 18.7);
      k.traffic(0);
      empty(k, at.point, 24, { people: true });
      const spot = k.places.floor(at.point, at.ahead);
      k.hero.place(spot);
      k.own(k.hero.hold());
      const side = (forward: number, right: number): Spot => k.places.floor(beside(spot.point, spot.ahead, forward, 0, right, v3()), spot.ahead);
      // Round it, and none of them between it and us.
      const ring = [side(1.2, 6), side(1.2, -6), side(-5.6, 0)].map(({ point }, i) => k.crowd({ center: point, count: i < 2 ? 12 : 16, radius: i < 2 ? 3.1 : 3.8, inner: 0, focus: k.hero.at, mood: 'dance' }));
      const people = [put(k, 'pip', side(2.6, 2.3)), put(k, 'olive', side(1.9, -2.6)), put(k, 'mayor', side(-0.6, 3.1))];
      for (const a of people) a.play('dance');
      k.hero.feel('joy');
      k.hero.gesture('dance', 0);
      // On the beat, whatever the beat of this is.
      k.each(() => void (k.play.acts.out.gestureTime = 0.5 * (now() / BEAT + 4)));
      const sky = above(spot.point, 60);
      k.camera.cut((t, out) => {
        copy(out.up, upAt(spot.point));
        beside(spot.point, spot.ahead, 9.4 - 0.5 * t, 1.9, 0.9 - 0.4 * t, out.position);
        beside(spot.point, spot.ahead, 0, 1.6, 0, out.target);
        out.fov = 44;
      });
      yield* frames(50 + BEAT);
      for (const g of ring) {
        g.mood = 'watch';
        copy(g.focus, sky);
      }
      for (const a of people) a.play('lookUp');
      k.hero.gesture(null);
      k.hero.feel('surprised');
      k.hero.look(sky);
      yield* forever();
    },
  },
};
