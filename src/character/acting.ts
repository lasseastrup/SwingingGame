/** A `HeroActing` that asks for nothing: what the play layer and the story start from. */
import type { HandActing, HeroActing } from '../contracts/story';

function restHand(): HandActing {
  return { weight: 0, target: { x: 0, y: 0, z: 0 }, palm: { x: 0, y: 0, z: 0 }, shape: 'flat' };
}

export function newHeroActing(): HeroActing {
  return {
    left: restHand(),
    right: restHand(),
    gesture: null,
    gestureTime: 0,
    gestureLength: 0,
    carry: { item: null, hand: 'right', roof: false, count: 1, leanX: 0, leanZ: 0 },
    mood: 'neutral',
    looking: false,
    lookAt: { x: 0, y: 0, z: 0 },
    arms: 1,
    leftGone: false,
    rightGone: false,
    disguise: false,
  };
}
