/**
 * A. A car. The commercial that opens the game, told again in fourteen seconds: it is as smooth as
 * commercials are until an arm comes out of the door, and then nobody has anything to say but the title.
 */
import { at, BEAT, FPS } from '../grid.mjs';
import { fly, frames, light, type Flow, type Stage } from '../kit';
import { forever, type FilmShot } from './shot';
import { FIRST_FLIGHT } from './flying';

/** Seconds between the words of a title: a beat. */
export const TITLE_BEAT = BEAT / FPS;
/** A card's first word lands this long after it is called for (`src/ui/title/timing.ts`). */
const LANDS = 9;

/** Until the film has come to frame `f`; `now` counts them. */
function clock(k: Stage): (f: number) => Flow {
  let n = 0;
  k.each(() => void n++);
  return function* (f) {
    while (n < f) yield;
  };
}

export const COMMERCIAL: Record<string, FilmShot> = {
  open: {
    frames: at(10),
    shows: 'fine',
    covered: [at(7) + 4, at(9) - 20],
    *play(k) {
      const until = clock(k);
      const { ui } = k;
      yield* k.part(function* (k) {
        const { studio } = k.host;
        if (!studio) return;
        const acting = k.play.acts.out;
        acting.arms = 0;
        k.own(() => {
          acting.arms = 1;
          acting.leftGone = acting.rightGone = false;
          ui.finePrint(null);
        });
        ui.fade(1, 0, '#000000');
        studio.enter('advert');
        k.own(() => studio.leave());
        studio.shot('silhouette');
        ui.fade(0, 1.1, '#000000');
        yield* until(10);
        k.fork(k.say('advert.introducing', { unwritten: true }));
        yield* until(18);
        studio.cue('sweep');
        ui.finePrint('Colour shown: Sunny Side Up. Colour supplied: Beige.');
        yield* until(at(1, 2));
        studio.shot('wheel');
        k.fork(k.say('advert.zero', { unwritten: true }));
        yield* until(at(2, 2));
        studio.shot('roofline');
        ui.finePrint('Surprises sold separately.');
        yield* until(at(3, 1));
        studio.shot('headlight');
        yield* until(at(4));
        // It has seen a hill (laid in afterwards: only the end of a longer line).
        studio.shot('hero');
        ui.finePrint('Contains one (1) engine. Hill not included.');
        yield* until(at(5, 2));
        acting.arms = 1;
        acting.rightGone = true;
        ui.finePrint(null);
        k.cue('recordScratch');
        k.cue('armPop');
        k.hero.feel('surprised');
        yield* until(at(5, 2) + 18);
        k.fork(k.say('advert.anArm', { unwritten: true }));
        yield* until(at(5, 2) + 40);
        k.hero.gesture('wave', 1.2);
        yield* until(at(7) - LANDS);
        ui.titleCard({ lead: 'CAR WITH', word: 'ARMS?', colour: 'coral', beat: TITLE_BEAT, seconds: (at(9) - at(7) + LANDS) / FPS });
        yield* until(at(7) + 6);
      });
      yield* FIRST_FLIGHT(k, until, at(9) - 8);
      yield* forever();
    },
  },
};

export { fly, frames, light };
