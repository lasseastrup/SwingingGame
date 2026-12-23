import type { Flow, Stage } from '../kit';

export interface FilmShot {
  /** Frames that go by unseen before the first that is filmed. */
  lead?: number;
  frames: number;
  /** What of the interface is in the picture (default: titles). */
  shows?: 'title' | 'fine';
  /** Frames [from, to) in which something covers the world: it is not drawn. */
  covered?: readonly [number, number];
  play(k: Stage): Flow;
}

export function* forever(): Flow {
  for (;;) yield;
}
