/**
 * What the car's body does on top of the simulation (contracts/story.ts, `HeroActing`): one object,
 * written by the play layer (hands, what it carries, a face for what just happened) and by the story
 * (gestures, looks, moods), read by the car's view every frame.
 *
 * The story's face lasts until it changes it; the play layer's are flashes that lie over it for a
 * moment, so a high five in the middle of a sad scene still makes the car smile, briefly.
 */
import type { FaceMood, HandActing, HeroActing, HeroGesture } from '../contracts/story';
import type { Vec3 } from '../contracts/world';
import { copy, v3 } from '../sim/vec';

function newHand(): HandActing {
  return { weight: 0, target: v3(), palm: v3(), shape: 'open' };
}

export function newHeroActing(): HeroActing {
  return {
    left: newHand(),
    right: newHand(),
    gesture: null,
    gestureTime: 0,
    gestureLength: 0,
    carry: { item: null, hand: 'left', roof: false, count: 0, leanX: 0, leanZ: 0 },
    mood: 'neutral',
    looking: false,
    lookAt: v3(),
    arms: 1,
    leftGone: false,
    rightGone: false,
    disguise: false,
  };
}

/** How long a gesture takes when nobody says (s). */
const GESTURE_SECONDS = 1.5;

export class HeroActs {
  readonly out = newHeroActing();
  /** The face to wear when nothing else is going on. */
  mood: FaceMood = 'neutral';
  private flash: FaceMood = 'neutral';
  private flashLeft = 0;
  /** What to look at, asked anew every frame (it moves); the story's wins over the play layer's. */
  private storyLook: Vec3 | null = null;
  private glance: Vec3 | null = null;

  /** Play a gesture once (`seconds`), or until the next one or `null` (0). */
  gesture(g: HeroGesture | null, seconds = GESTURE_SECONDS): void {
    this.out.gesture = g;
    this.out.gestureTime = 0;
    this.out.gestureLength = seconds;
  }

  /** A face for a moment, over whatever mood there is. */
  feel(mood: FaceMood, seconds: number): void {
    this.flash = mood;
    this.flashLeft = seconds;
  }

  /** Keep looking at a point (the object is read every frame), or at nothing in particular. */
  look(at: Vec3 | null): void {
    this.storyLook = at;
  }

  /** Something passing that is worth a look, for this frame. */
  glanceAt(at: Vec3 | null): void {
    this.glance = at;
  }

  update(dt: number): void {
    const o = this.out;
    if (o.gesture) {
      o.gestureTime += dt;
      if (o.gestureLength > 0 && o.gestureTime >= o.gestureLength) o.gesture = null;
    }
    this.flashLeft = Math.max(0, this.flashLeft - dt);
    o.mood = this.flashLeft > 0 ? this.flash : this.mood;
    const at = this.storyLook ?? this.glance;
    o.looking = at !== null;
    if (at) copy(o.lookAt, at);
    this.glance = null;
  }

  /** Back to an ordinary car with ordinary arms (a new game, the end of a mission). */
  reset(): void {
    const o = this.out;
    o.left.weight = o.right.weight = 0;
    o.gesture = null;
    o.carry.item = null;
    o.carry.count = 0;
    o.arms = 1;
    o.leftGone = o.rightGone = false;
    o.disguise = false;
    this.mood = 'neutral';
    this.flashLeft = 0;
    this.storyLook = this.glance = null;
  }
}
