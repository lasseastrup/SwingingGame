/**
 * B3. Applause of a kind: a beat, a palm, always in the middle of the picture. The hands meet on frame
 * `MEET` of every shot; the edit puts that on the beat.
 */
import type { LookState } from '../../../src/contracts/look';
import type { ActorGesture, ActorOptions, CastId, FaceMood, TitleCard } from '../../../src/contracts/story';
import { cow } from '../../../src/story/missions/cow';
import { hat } from '../../../src/story/missions/hat';
import { homeOf } from '../../../src/story/missions/nana';
import { pizza } from '../../../src/story/missions/pizza';
import { BEAT } from '../grid.mjs';
import { addScaled, beside, copy, empty, frames, hand, lerpV, light, projectOnPlane, put, rotateAround, scale, upAt, v3, normalize, type Spot, type Stage } from '../kit';
import { forever, type FilmShot } from './shot';

/** The frame on which they meet. */
export const MEET = 6;
/** Undrawn time before: for a hand to have gone up, and for the light to have settled. */
const LEAD = 45;

interface Five {
  who: CastId;
  options?: ActorOptions;
  /** Where they stand, and which way they face. */
  at: (k: Stage) => Spot;
  hour: number;
  look?: Partial<LookState>;
  /** The camera, from the palm: metres in front of them, up, and to their right (+) or left; and its lens. */
  eye?: readonly [number, number, number];
  fov?: number;
  /** The palm is this far from the middle of the picture, as the camera sees it: to the left, down (m). */
  off?: readonly [number, number];
  /** What it does to them. */
  then?: ActorGesture;
  mood?: FaceMood;
  /** Anything else in the picture. */
  also?: (k: Stage, at: Spot) => void;
}

/** Turned by so many degrees (to its left). */
const turned = (s: Spot, degrees: number): Spot => ({ ...s, ahead: rotateAround(v3(), s.ahead, upAt(s.point), (degrees * Math.PI) / 180) });

function five(o: Five, n: number): FilmShot {
  return {
    lead: LEAD,
    frames: BEAT + MEET + 6,
    *play(k) {
      const at = o.at(k);
      light(k, at, o.hour, o.look);
      k.traffic(0.2);
      empty(k, at.point, 8);
      const a = put(k, o.who, at, o.options);
      const back = scale(v3(), at.ahead, -1);
      // The car is out of the picture, on their right: its right arm comes in from the left of it.
      const mark = k.places.floor(beside(at.point, at.ahead, 3.6, 0, 1.9, v3()), back);
      const stand = k.places.stand(mark, 0.05);
      // On the brake, whatever it stands on.
      k.each(() => k.host.sim.teleport({ ...stand }, back));
      k.hero.place(mark);
      a.face(beside(at.point, at.ahead, 6, 1.4, 0, v3()));
      a.play('highFive');
      o.also?.(k, at);
      const [forward, high, right] = o.eye ?? [1.9, 0.12, -0.95];
      const [left, down] = o.off ?? [0, 0];
      const eye = v3();
      const palm = v3();
      const side = v3();
      const up = upAt(at.point);
      let f = -LEAD;
      k.camera.handheld = 0;
      k.each(() => void f++);
      const settled = () => {
        a.palm(palm);
        // The hand bobs with impatience; the picture does not. And what the blow does to the hand it leaves to the hand.
        if (f < MEET - 2) lerpV(eye, eye, palm, f < 4 - LEAD ? 1 : 0.12);
        return eye;
      };
      k.camera.cut((_t, out) => {
        const p = settled();
        beside(p, at.ahead, forward, high, right, out.position);
        copy(out.up, up);
        copy(out.target, p);
        const toward = projectOnPlane(v3(), addScaled(v3(), out.target, out.position, -1), out.up);
        normalize(toward, toward);
        beside(p, toward, 0, down, left, out.target);
        // It is felt.
        const hit = f < MEET ? 0 : Math.exp(-(f - MEET) / 2.6);
        addScaled(out.target, out.target, side, 0.02 * hit * Math.sin(f * 2.4));
        out.fov = (o.fov ?? 44) * (1 - 0.1 * hit) - 0.12 * Math.max(0, f - MEET);
      });
      const met = v3();
      const from = v3();
      hand(k, 'right', (_t, target, face) => {
        a.palm(met);
        const u = (f - (MEET - 6)) / 6;
        // In from the edge of the picture, wound up, and all of the way in six frames.
        beside(eye, at.ahead, forward * 0.62, -0.42, 0.42 + (right < 0 ? 0 : 0.5), from);
        lerpV(target, from, met, u <= 0 ? 0 : u >= 1 ? 1 : u * u);
        addScaled(target, target, at.ahead, 0.07);
        if (f > MEET + 3) {
          // Off again as one does after a good one: up, back, and pleased with itself.
          const v = (f - MEET - 3) / 9;
          beside(target, at.ahead, 0.5 * v, 0.42 * v, 0.55 * v, target);
        }
        copy(face, back);
        return 1;
      });
      k.hero.feel(o.mood ?? 'joy');
      yield* frames(LEAD + MEET);
      a.palm(met);
      // The star of the blow hangs behind the two of them, as in the comics.
      k.host.emit({ type: 'highFive', hand: 'right', position: addScaled(v3(), met, at.ahead, -1.25), quality: 0.9, chain: 1 + (n % 6), who: o.who });
      yield* frames(2);
      a.play(o.then ?? 'cheer');
      yield* forever();
    },
  };
}

/** What the announcer has to say about it, for one beat. */
function word(card: Pick<TitleCard, 'word' | 'colour'>): FilmShot {
  return {
    // "CAR WITH" is there already; the word lands where the hands do, 0.42 s after the card is called for.
    lead: Math.round(0.42 * 30) - MEET,
    frames: BEAT + MEET + 6,
    *play(k) {
      k.ui.titleCard({ lead: 'CAR WITH', ...card, beat: 0.06, seconds: 3 });
      yield* forever();
    },
  };
}

/** On the pavement of the street nearest a chart point, looking along it. */
const down = (x: number, z: number, side: 'left' | 'right', turn = 0) => (k: Stage): Spot => {
  const s = k.places.stretch([x, z], 80, { minWidth: 9 });
  const kerb = k.places.kerb(s, 40, side, 0.4);
  const p = k.places.on(s, 40);
  return turned({ ...kerb, ahead: p.ahead }, turn);
};

export const FIVES: Record<string, FilmShot> = {
  'five-pip': five({ who: 'pip', at: down(0, 60, 'right', 20), hour: 10.5 }, 0),
  'five-woman': five({ who: 'person', options: { as: 'crowd2' }, at: (k) => turned(k.places.square([60, -60]), 40), hour: 12.5 }, 1),
  'five-olive': five({ who: 'olive', at: (k) => turned(pizza.where(k.places), 25), hour: 17.4 }, 2),
  'five-mayor': five({ who: 'mayor', at: (k) => turned(hat.where(k.places), -25), hour: 11 }, 3),
  'five-hatman': five({ who: 'person', options: { as: 'crowd1' }, at: (k) => {
    const w = k.places.water([260, 280], -14) ?? k.places.square([200, 200]);
    return turned(k.places.floor(w.point, w.ahead), 90);
  }, hour: 18.4 }, 4),
  'five-cat': five({ who: 'cat', at: down(-230, -60, 'left', -20), hour: 19.4, eye: [1.3, 0.1, -0.6] }, 5),
  'five-perigee': five({ who: 'perigee', at: (k) => {
    const r = k.places.roof([40, 60], { min: 30, max: 90 });
    return r ? turned(k.places.edge(r, 0, 0, 2), 150) : k.places.square();
  }, hour: 19.2, eye: [1.75, -0.35, -0.9] }, 0),
  'five-nana': five({ who: 'nana', at: (k) => homeOf(k.places).gate, hour: 17.8, also: (k, at) => void k.piece('nanasHouse', at) }, 1),
  'five-legs': five({ who: 'legs', at: down(40, -120, 'left', 10), hour: 13, eye: [2.9, 0.45, -2.3], fov: 48, off: [0, 0.25], then: 'jump' }, 2),
  'five-bo': five({ who: 'bo', at: (k) => cow.where(k.places), hour: 8.2 }, 3),
  'five-norm': five({ who: 'norm', at: down(-90, 40, 'right', -15), hour: 16.4, look: { rain: 0.8, wet: 1 }, then: 'shrug' }, 4),
  'five-cow': five({ who: 'cow', at: (k) => turned(k.places.meadow([1, 0.2], 38), 30), hour: 12, eye: [2.5, 0.35, -1.9], fov: 46 }, 5),
  'word-pizza': word({ word: 'PIZZA?', colour: 'teal' }),
  'word-hat': word({ word: 'HAT?', colour: 'sky' }),
  'word-legs': word({ word: 'LEGS.', colour: 'pink' }),
  'word-cow': word({ word: 'COW?', colour: 'mustard' }),
};

