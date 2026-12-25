/**
 * Stage furniture: the things a scene needs that are nobody's traffic and nobody's litter. The makers
 * are in `src/story/pieces/` (they draw); missions only place and move what they get.
 */
import type { Vec3 } from '../contracts/world';

export type PieceKind =
  /** A platform to say things from. */
  | 'podium'
  /** A lectern with too many microphones, for somebody tall. */
  | 'lectern'
  /** "NORMAL MOTORS DELIVERIES": paint on the road, a rope, a very small red carpet. */
  | 'deliveryBay'
  /** The tall hat of office, and the small one it had underneath. */
  | 'hat'
  | 'smallHat'
  /** A yellow wheel clamp with ideas above its station. */
  | 'clamp'
  /** The whole budget: a clamp the size of a garage on six wheels, with one large red button. */
  | 'clampomatic'
  /** A gate, some fence, and a trough. */
  | 'pen'
  /** Somebody's melons, going somewhere. */
  | 'pram'
  /** The one at the end of the title. */
  | 'questionMark'
  /** A finishing line held up by two very bored poles. */
  | 'finish'
  /** A rooftop beacon: the way goes over here. */
  | 'beacon'
  /** Nana's front garden, front door and half a hedge. */
  | 'nanasHouse'
  /** Letters as big as a car (`text`), to drive through. */
  | 'letters'
  /** An arm on its own. */
  | 'arm'
  /** The longest arm in the world, from here (`place`) to there (`reachTo`). */
  | 'longArm'
  /** A hot-air balloon with room for one. */
  | 'balloon'
  /** A slab on its way to a house that is not there yet, laid for one, on a crane's hook; its rope goes up to `reachTo`. */
  | 'hungTable'
  /** An ice cream, face down. */
  | 'iceCream'
  /** A parasol, a table and a bus to float past with. */
  | 'wreckage'
  /** A pair of sunglasses, for somebody a million kilometres across. */
  | 'sunglasses'
  /** A glove on its own, waving; its origin is the hem. */
  | 'lostGlove'
  /** A billboard somebody has gone through. The hole has arms. */
  | 'tornBoard';

export interface Piece {
  /** Its foot there, facing `ahead`; upright unless `up` says otherwise. */
  place(p: Vec3, ahead: Vec3, up?: Vec3): void;
  /** Turned about its own axes (rad), on top of how it stands: for what tumbles. */
  turn(pitch: number, yaw: number, roll: number): void;
  scale(s: number): void;
  /** A long thing's other end. */
  reachTo(p: Vec3): void;
  /** Whatever it can do (a door, a button, a jaw), 0…1. */
  set(param: string, value: number): void;
  visible: boolean;
  remove(): void;
}

export interface PieceMaker {
  make(kind: PieceKind, o?: { text?: string; colour?: number; seed?: number }): Piece;
  /** Has models built between the next frames, for what will be wanted soon. */
  prepare?(kinds: readonly PieceKind[], letters?: string): void;
}

/** Pieces nobody sees: for tests, and wherever nothing is drawn. */
export const NO_PIECES: PieceMaker = {
  make: () => ({ place() {}, turn() {}, scale() {}, reachTo() {}, set() {}, visible: true, remove() {} }),
};
