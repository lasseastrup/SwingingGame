/**
 * The standard first-run tutorial (DESIGN §12.5): hold right → let go → hold left → alternate →
 * release on the upswing → tap to zip → hold one side longer to turn.
 *
 * Its conditions read only the contracts (`PlayerSnapshot`, `GameEvent`) and which hands are held,
 * so it runs against the real simulation and against the sandbox's stand-in alike. The modes
 * workstream may replace or extend it; the framework (`tutorial.ts`) does not depend on it.
 */
import type { Hand, PlayerSnapshot } from '../contracts/game';
import type { TutorialStep } from './tutorial';

/** The turn step is done once the hero has turned this far (rad) toward the side held. */
const TURN_DONE = Math.PI / 3;

export interface TutorialSource {
  /** The latest simulation snapshot. */
  snapshot(): PlayerSnapshot;
  /** Is this hand's side held down right now? */
  held(hand: Hand): boolean;
}

/** Fresh steps for one run (they keep a little state in closures, so make new ones per run). */
export function standardTutorial(src: TutorialSource): TutorialStep[] {
  const attached = (hand: Hand) => {
    const rope = src.snapshot()[hand];
    return rope.active && rope.phase === 'attached';
  };
  let lastHand: Hand | null = null;
  let alternations = 0;
  let perfect = false;
  // The turn step: how far the hero has turned toward the side held, since it was pressed.
  let turnHand: Hand | null = null;
  let turned = 0;
  const lastHeading = { x: 0, y: 0, z: 0 };

  return [
    {
      id: 'hold-right',
      side: 'right',
      icon: 'hold',
      text: 'Hold the right side',
      hint: 'Your right arm grabs a building',
      check: () => attached('right'),
      hold: 0.35,
    },
    {
      id: 'let-go',
      side: 'right',
      icon: 'release',
      text: 'Let go to fly',
      hint: 'You keep all your speed',
      onEvent: (e) => e.type === 'lineReleased',
      minTime: 0.3,
    },
    {
      id: 'hold-left',
      side: 'left',
      icon: 'hold',
      text: 'Now hold the left side',
      check: () => attached('left'),
      hold: 0.35,
    },
    {
      id: 'alternate',
      side: 'both',
      icon: 'alternate',
      text: 'Alternate left and right',
      hint: 'One side, then the other, flies straight',
      onEvent: (e) => {
        if (e.type !== 'lineReleased') return false;
        alternations = lastHand !== null && e.hand !== lastHand ? alternations + 1 : 0;
        lastHand = e.hand;
        return alternations >= 2;
      },
      praise: 'Smooth!',
    },
    {
      id: 'upswing',
      side: 'center',
      icon: 'upswing',
      text: 'Let go on the upswing',
      hint: 'Release as you rise for a boost',
      onEvent: (e) => {
        if (e.type !== 'lineReleased' || (e.boost <= 0 && !e.perfect)) return false;
        perfect = e.perfect;
        return true;
      },
      praise: () => (perfect ? 'Perfect!' : 'Boost!'),
      celebrate: () => perfect,
    },
    {
      id: 'zip',
      side: 'both',
      icon: 'tap',
      text: 'Tap quickly to zip',
      hint: 'A sharp pull toward the anchor',
      onEvent: (e) => e.type === 'zip',
    },
    {
      id: 'turn',
      side: 'both',
      icon: 'turn',
      text: 'Hold one side longer to turn',
      hint: 'You curve that way: let go when you face where you want to go',
      check: () => {
        const s = src.snapshot();
        const l = src.held('left');
        const r = src.held('right');
        const hand: Hand | null = l === r ? null : l ? 'left' : 'right';
        const h = s.heading;
        if (hand !== turnHand) {
          turnHand = hand;
          turned = 0;
        } else if (hand) {
          // The signed turn since the last frame, about the hero's up (+ to the left).
          const u = s.up;
          const sin = (lastHeading.y * h.z - lastHeading.z * h.y) * u.x + (lastHeading.z * h.x - lastHeading.x * h.z) * u.y + (lastHeading.x * h.y - lastHeading.y * h.x) * u.z;
          const cos = lastHeading.x * h.x + lastHeading.y * h.y + lastHeading.z * h.z;
          turned += Math.atan2(sin, cos);
        }
        lastHeading.x = h.x;
        lastHeading.y = h.y;
        lastHeading.z = h.z;
        return hand !== null && (hand === 'left' ? turned : -turned) >= TURN_DONE;
      },
      timeout: 20,
      praise: "You're ready!",
      celebrate: true,
    },
  ];
}
