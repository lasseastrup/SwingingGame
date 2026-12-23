/**
 * Nothing of the town's own stands in front of a camera that is filming. At every cut, the cars, bins
 * and passers-by between the lens and what it looks at step out of the picture; the cut hides them
 * going, and they are let back once it looks elsewhere. The story's own people, cars and furniture
 * are its own business.
 */
import { addScaled, normalize, sub, v3 } from '../sim/vec';
import { newView, type Shot } from './camera';
import type { StoryHost } from './host';

/** Where along the shot the line is laid (s): most of them move a little. */
const MOMENTS = [0, 1.6, 3.4] as const;
/** What is this far from the camera may stand where it likes (m). */
const REACH = 15;
/** And so may what is right beside whoever the shot is about (m). */
const ROOM = 1.6;
/** Closer than this to whoever it is about, a shot is a portrait (m). */
const PORTRAIT = 9;

export class Lens {
  private readonly back: (() => void)[] = [];
  private readonly view = newView();
  private readonly d = v3();
  private readonly end = v3();
  private readonly close = v3();

  constructor(private readonly host: Pick<StoryHost, 'traffic' | 'props' | 'crowd'>) {}

  /** The picture is `shot` from now on, or the game's own again. */
  clear(shot: Shot | null): void {
    const { host, back, view, d, end } = this;
    const old = back.splice(0);
    if (shot) {
      for (const t of MOMENTS) {
        shot(t, view);
        const far = normalize(d, sub(d, view.target, view.position));
        addScaled(end, view.position, d, Math.max(0.5, Math.min(REACH, far - ROOM)));
        for (const free of [
          host.traffic.vacate?.(view.position, end, 2.7),
          // Nor is anything parked in a portrait.
          far < PORTRAIT ? host.traffic.vacate?.(view.target, view.target, 4.6) : undefined,
          host.props.vacate?.(view.position, end, 1.1),
          host.crowd.vacate?.(view.position, end, 0.8),
          // Nor does anybody's hat come right up to the glass.
          host.crowd.vacate?.(view.position, addScaled(this.close, view.position, d, Math.min(2.6, far / 2)), 1.7),
        ]) if (free) back.push(free);
      }
    }
    // The new line first: who stands on both does not come back in between.
    for (const free of old) free();
  }
}
