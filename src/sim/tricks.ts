/**
 * Tricks (VISION §5): what the SLAP button does in free air. The stick picks a flip, a roll or a spin;
 * holding the button keeps the car turning, letting go finishes the turn it is in, quicker, so a tap
 * is exactly one turn. Whole turns count. Come down within `trickTolerance` of the wheels and it is a
 * landing; further round than that and it is a wipe-out. With the stick centred the car holds both
 * hands out and wiggles them (jazz), which turns nothing and cannot go wrong.
 *
 * Only the car's look turns: the point mass flies on as if nothing happened, so a trick never costs a
 * swing. Engine-free like the rest of the simulation; the events are the only objects made.
 */
import type { GameEvent, TrickId } from '../contracts/game';
import type { Tuning } from './tuning';
import { DEG } from './vec';

const TAU = Math.PI * 2;

/** How fast each kind turns, as a share of `trickSpeed`: a roll is quicker than a flip end over end. */
const RATE: Readonly<Record<Exclude<TrickId, 'jazz'>, number>> = {
  frontflip: 1,
  backflip: 0.95,
  rollLeft: 1.2,
  rollRight: 1.2,
  spinLeft: 1.1,
  spinRight: 1.1,
};
/** Hands held out this long count as a turn (s). */
const JAZZ_BEAT = 0.5;

export type TrickLanding = 'none' | 'clean' | 'bail';

export class Tricks {
  id: TrickId | null = null;
  /** How far the car has turned (rad): 2π per turn. */
  angle = 0;
  turns = 0;
  /** Whole turns of the car in this flight, all tricks together: what a landing pays for (the player clears it). */
  airTurns = 0;
  private held = false;
  private time = 0;
  /** Asked for while another was still turning: begins when that one is back on its wheels. */
  private next: TrickId | null = null;

  constructor(
    private readonly emit: (e: GameEvent) => void,
    /** A whole turn is done: the player's flow grows. */
    private readonly onTurn: () => void,
  ) {}

  reset(): void {
    this.id = null;
    this.angle = 0;
    this.turns = 0;
    this.time = 0;
    this.airTurns = 0;
    this.held = false;
    this.next = null;
  }

  /** The button went down in free air, with the stick asking for `id`. */
  press(id: TrickId): void {
    this.held = true;
    if (!this.id) this.begin(id);
    else this.next = id === this.id ? null : id;
  }

  release(): void {
    this.held = false;
  }

  private begin(id: TrickId): void {
    this.id = id;
    this.angle = 0;
    this.turns = 0;
    this.time = 0;
    this.next = null;
    this.emit({ type: 'trickStart', trick: id });
  }

  /** One step of free air; `wants` is what the stick asks for now. */
  step(dt: number, T: Tuning, wants: TrickId): void {
    const id = this.id;
    if (!id) return;
    this.time += dt;
    if (id === 'jazz') {
      while (this.time >= (this.turns + 1) * JAZZ_BEAT) this.count();
      // Pressed first and flicked the stick after: that was meant as a trick.
      if (this.held && wants !== 'jazz') this.next = wants;
      if (!this.held || this.next) this.finish();
      return;
    }
    // Let go, or asked for another: the turn it is in finishes quicker.
    const quick = !this.held || this.next !== null;
    this.angle += TAU * T.trickSpeed * RATE[id] * (quick ? T.trickFinish : 1) * dt;
    if (this.angle >= (this.turns + 1) * TAU) {
      this.count();
      if (quick) this.finish();
    }
  }

  private count(): void {
    this.turns++;
    if (this.id !== 'jazz') this.airTurns++;
    this.onTurn();
    this.emit({ type: 'trickTurn', trick: this.id!, turns: this.turns });
  }

  /** Back on its wheels: the trick is over, and the next one asked for begins. */
  private finish(): void {
    const next = this.next;
    this.end();
    if (next) this.begin(next);
  }

  /** Stop where it is: a line caught the car, a wall did, or it is over. Only whole turns count. */
  end(): void {
    const id = this.id;
    if (!id) return;
    const turns = this.turns;
    this.id = null;
    this.angle = 0;
    this.turns = 0;
    this.next = null;
    this.emit({ type: 'trickEnd', trick: id, turns });
  }

  /**
   * The car met the ground. Near enough its wheels it lands (the last turn counts if it was nearly
   * round) and the caller ends the trick. Otherwise it wipes out.
   */
  land(T: Tuning): TrickLanding {
    if (!this.id) return 'none';
    if (this.id === 'jazz') return 'clean';
    const part = this.angle - this.turns * TAU;
    const tolerance = T.trickTolerance * DEG;
    if (part <= tolerance) return 'clean';
    if (TAU - part <= tolerance) {
      this.count();
      return 'clean';
    }
    const trick = this.id;
    this.id = null;
    this.angle = 0;
    this.turns = 0;
    this.airTurns = 0;
    this.next = null;
    this.emit({ type: 'trickBail', trick });
    return 'bail';
  }
}
