/**
 * 0. A CAR. The game opens as what it was meant to be: a very smooth commercial for a very ordinary
 * car. Then the sign slips, and somebody asks for a hand.
 */
import type { Flow } from './flow';
import type { Stage } from './stage';

export function* advert(k: Stage): Flow {
  const { studio } = k.host;
  // Without a set there is nothing to advertise with: straight to the delivery.
  if (!studio) return;
  yield* k.scene(
    function* (k) {
      const { hero, ui } = k;
      const acting = k.play.acts.out;
      // As ordered: no arms, and nothing to show there ever were any.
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
      k.music('advert');
      yield* k.wait(1);

      // Elegance.
      ui.titleCard({ lead: '', word: 'A CAR.', colour: 'night', seconds: 3.8, finePrint: 'Professional driver. Closed road. One car.' });
      yield* k.wait(1.1);
      yield* k.say('advert.introducing', { unwritten: true });
      yield* k.wait(1);
      ui.fade(0, 1.6, '#000000');
      studio.cue('sweep');
      ui.finePrint('Colour shown: Sunny Side Up. Colour supplied: Beige.');
      yield* k.wait(2.8);
      studio.shot('wheel');
      const zero = k.fork(k.say('advert.zero'));
      yield* k.wait(1.5);
      studio.shot('roofline');
      yield* k.wait(1.25);
      studio.shot('headlight');
      ui.finePrint('Surprises sold separately.');
      yield* k.until(() => zero.done);
      yield* k.wait(0.5);
      studio.shot('badge');
      ui.finePrint('Hill not included.');
      yield* k.say('advert.stops', { gap: 0.45 });
      studio.shot('hero');
      ui.finePrint('Contains one (1) engine. May contain traces of road.');
      yield* k.say('advert.normal', { gap: 0.35 });

      // Something creaks.
      ui.finePrint(null);
      studio.cue('flicker');
      k.cue('recordScratch');
      k.music('dialogue');
      studio.shot('wide', 0.9);
      yield* k.say('advert.hand1', { gap: 0.1 });
      yield* giveAHand(k);
      // Far away, somebody has never been asked for anything before.
      studio.cue('moonbeam');
      k.cue('moonStir');
      studio.shot('door', 0.5);
      yield* k.wait(1.25);
      acting.arms = 1;
      acting.rightGone = true;
      k.cue('armPop');
      hero.feel('surprised');
      hero.gesture('offer', 0);
      // Nobody says anything for exactly as long as it takes.
      yield* k.wait(1.9);
      yield* k.say('advert.thanks', { gap: 0.8 });
      studio.shot('hero');
      k.music('advert');
      yield* k.say('advert.responsive', { gap: 0.7 });
      hero.gesture('wave', 1.6);
      hero.feel('happy');
      yield* k.wait(0.5);
      yield* k.say('advert.anArm', { gap: 0.4 });
      acting.rightGone = false;
      k.cue('armPop');
      yield* k.wait(0.75);
      yield* k.say('advert.twoArms', { gap: 0.15 });
      studio.shot('director');
      yield* k.say('advert.keepReading', { gap: 0.1 });

      // It has never had a hand before. It has never had anything to touch things with.
      studio.shot('hands');
      hero.feel('joy');
      hero.gesture('inspect', 1.8);
      yield* k.wait(1.2);
      yield* k.say('advert.nowWith', { gap: 0.2 });
      studio.shot('wide');
      hero.gesture('knock', 1.3);
      yield* k.wait(0.4);
      yield* k.say('advert.dontTouch', { gap: 0 });
      studio.cue('collapse');
      k.cue('setCrash');
      k.music('chase');
      hero.feel('worried');
      yield* k.wait(2.6);
      studio.shot('finale', 0.7);
      yield* k.wait(1.2);
      yield* k.say('advert.set', { gap: 0.5 });
      hero.feel('surprised');
      yield* k.fade(1, 0.45, '#ffffff');
    },
    { release: 0 },
  );
}

/** One button, on its own, in the dark. If nobody presses it, somebody else has been listening. */
function* giveAHand(k: Stage): Flow {
  const given = () => k.handPressed || k.slapPressed;
  k.prompt({ button: 'hand', action: 'tap', text: 'Give a hand' });
  if (!(yield* k.until(given, 4.5))) {
    yield* k.say('advert.hand2');
    yield* k.until(given, 5);
  }
  k.prompt(null);
}
