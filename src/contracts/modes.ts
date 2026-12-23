/**
 * Game modes as the interface and the app see them (DESIGN §11): what a challenge is, and what a
 * running mode reports each frame. The modes workstream defines the challenges and runs them; the
 * interface lists them and shows their HUD; the app shell drives them.
 *
 * Owned by the orchestrator: change requests go through it (PLAN §3).
 */
import type { GameEvent, Medal, PlayerSnapshot } from './game';
import type { Vec3 } from './world';

export type ChallengeKind = 'rings' | 'lap' | 'summit' | 'flow';

export interface ChallengeDescriptor {
  id: string;
  name: string;
  /** One line for the challenges list. */
  description: string;
  kind: ChallengeKind;
  /**
   * What earns each medal: seconds to beat for timed challenges (lower is better); for flow trials,
   * seconds to reach the goal.
   */
  medalTimes: Record<Medal, number>;
  /** The challenge that must be finished first (any medal), or none. */
  unlockedBy?: string;
  /** Today's, and only today's: always open, and not part of the row the others open in. */
  daily?: boolean;
}

/** What the HUD and the app need from the running mode each frame. */
export interface ModeStatus {
  mode: 'free' | 'challenge';
  /** Free Swing: sparks collected on this planet / in total. */
  sparks?: { count: number; total: number };
  /** Challenge: seconds since the start (0 before it). */
  timer?: number;
  /** Ring runs: rings passed / total. */
  rings?: { passed: number; total: number };
  /** Any other count toward the goal, e.g. the Lap's gates (3/8) or a perfect streak (4/10). */
  progress?: { value: number; total: number; label: string };
  /** Free Swing's running tallies (DESIGN §11). */
  stats?: { style: number; topSpeed: number; longestChain: number; laps: number };
  /** Where the next objective is (planet-local metres), for the off-screen arrow; null if none. */
  objective: Vec3 | null;
  /** Set when a challenge has just ended, for the results screen. */
  result?: { id: string; time: number; medal: Medal | null; best: boolean };
}

/** A running mode: fed the simulation's output, it emits gameplay events and reports its status. */
export interface ModeRuntime {
  readonly status: ModeStatus;
  /** Called after each simulation advance; push gameplay events (collect, ringPassed, …) to `out`. */
  update(dt: number, snapshot: PlayerSnapshot, events: readonly GameEvent[], out: GameEvent[]): void;
  /** Where the hero should start (a challenge's start line, or the free-swing spawn). */
  start(): { position: Vec3; heading: Vec3 };
  dispose(): void;
}
