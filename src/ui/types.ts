/**
 * The UI's public types: what the app shell hands the UI (challenges, HUD data, results) and what
 * the UI hands back (callbacks). The UI never reaches into the game: it receives data and emits
 * callbacks (DESIGN §12).
 */
import type { GameEvent, Medal, Progress, Settings } from '../contracts/game';
import type { KeyValueStore } from './storage';
import type { Insets } from './safeArea';

// ---------------------------------------------------------------------------------------------
// Challenges (DESIGN §11). Workstream H fills the list; the UI shows it with the player's progress.

export type ChallengeKind = 'rings' | 'lap' | 'summit' | 'flow';

/** Seconds to beat for each medal: gold < silver < bronze (lower is better). */
export type MedalTimes = Record<Medal, number>;

export interface ChallengeDescriptor {
  /** Stable id: the key for this challenge's best time and medal in `Progress`. */
  id: string;
  name: string;
  /** One short line under the name. */
  description: string;
  kind: ChallengeKind;
  medalTimes: MedalTimes;
}

/** What the results screen shows after a challenge (DESIGN §12.6). */
export interface ResultsData {
  challenge: ChallengeDescriptor;
  /** This run's time (s). */
  time: number;
  /** The medal this run earned, if any. */
  medal: Medal | null;
  /** Best time including this run (s). */
  best: number;
  newBest: boolean;
  /** Where Next goes; null hides Next (the last challenge, or the next one is still locked). */
  next: ChallengeDescriptor | null;
}

// ---------------------------------------------------------------------------------------------
// HUD (DESIGN §12.2)

/**
 * Everything the HUD shows besides the player snapshot. The app keeps one (`newHudInfo()`) and
 * mutates it each frame, so nothing is allocated per frame.
 */
export interface HudInfo {
  /** Top centre: sparks in Free Swing, the clock (and rings) in a challenge, nothing otherwise. */
  mode: 'free' | 'challenge' | 'none';
  sparks: number;
  sparksTotal: number;
  /** Challenge clock (s). */
  time: number;
  /** Rings passed and in the course. `ringsTotal` 0 hides the ring count. */
  rings: number;
  ringsTotal: number;
  /**
   * The world point the off-screen arrow points at (the next ring), projected by the app to CSS
   * pixels in the viewport. `behind` is true when the point is behind the camera (its projection
   * is then mirrored, and the arrow flips it back). `distance` in metres, 0 to hide the label.
   */
  target: { show: boolean; x: number; y: number; behind: boolean; distance: number };
  /** The slingshot cooldown's full length (s): the indicators' ring fills over it. Default 3 (DESIGN §3.6). */
  slingshotCooldown: number;
}

export function newHudInfo(): HudInfo {
  return {
    slingshotCooldown: 3,
    mode: 'free',
    sparks: 0,
    sparksTotal: 0,
    time: 0,
    rings: 0,
    ringsTotal: 0,
    target: { show: false, x: 0, y: 0, behind: false, distance: 0 },
  };
}

// ---------------------------------------------------------------------------------------------
// Screens and the app-facing API

/**
 * - `menu`, `challenges`, `settings`, `newplanet`, `credits`: the menus (§12.1, §12.4);
 * - `play`: no screen, the HUD only;
 * - `pause`, `results`: over the HUD (§12.6);
 * - `none`: nothing at all (e.g. while the camera dives from orbit).
 */
export type ScreenName = 'menu' | 'challenges' | 'settings' | 'newplanet' | 'credits' | 'pause' | 'results' | 'play' | 'none';

export interface UICallbacks {
  /**
   * Called once, from inside the first user-activation event (pointerup, touchend, mousedown,
   * keydown) anywhere on the page: start or resume audio here, iOS allows it only then.
   * `ui.rearmGesture()` asks for it again (e.g. after iOS interrupted the audio).
   */
  onFirstGesture?(): void;
  /** Play / Continue on the main menu. The UI has already switched to `play`. */
  onPlay?(): void;
  /** Start a challenge (from the list, Retry or Next). The UI has already switched to `play`. */
  onChallenge?(id: string): void;
  /** Generate a new planet from this seed. The UI has gone back to the menu. */
  onNewPlanet?(seed: number): void;
  /** A setting changed (already saved on the device). Called continuously while a slider moves. */
  onSettingsChange?(settings: Readonly<Settings>, key: keyof Settings): void;
  /** The HUD's pause button was pressed: pause the game. The UI has already opened the pause screen. */
  onPause?(): void;
  /** Resume from the pause screen. The UI has already switched to `play`. */
  onResume?(): void;
  /** Restart the current challenge (pause screen). The UI has already switched to `play`. */
  onRestart?(): void;
  /** Quit to the main menu (pause or results). The UI has already switched to `menu`. */
  onQuit?(): void;
  /** Settings → Replay tutorial. `settings.tutorialDone` is already false and saved. */
  onReplayTutorial?(): void;
  /** Settings → Reset progress, after confirmation. Progress is already cleared and saved. */
  onResetProgress?(): void;
  /** The tutorial finished or was skipped. `settings.tutorialDone` is already true and saved. */
  onTutorialDone?(skipped: boolean): void;
  /**
   * The rotate-your-phone card appeared (true) or went away (false). While it is up the game must
   * stay paused; when it appears during play the UI also opens the pause screen and calls onPause.
   */
  onRotate?(blocked: boolean): void;
  /** UI sounds: `{ type: 'ui', action }` for every tap, open, close, back and toggle. */
  onEvent?(e: GameEvent): void;
}

export interface UIOptions {
  /** Where settings and progress are saved. Default: localStorage when it works, else memory only. */
  storage?: KeyValueStore | null;
  /** Challenges to list, in unlock order (more can be set later with `ui.challenges.set`). */
  challenges?: ChallengeDescriptor[];
  /** The current planet's seed, and the one everyone shares. Default 1 for both. */
  seed?: number;
  defaultSeed?: number;
  /**
   * Simulated safe-area insets in CSS px, for screenshots. Default: parsed from `?insets=l,t,r,b`
   * (or `?insets=notch` / `island`); null uses the device's real insets.
   */
  insets?: Insets | null;
  /** When the rotate card shows in portrait: on touch devices (default), always, or never. */
  rotateCard?: 'touch' | 'always' | 'never';
  /** Every challenge is unlocked (debugging). Default: `?unlock=all`. */
  unlockAll?: boolean;
  /** Shown small in the credits. */
  version?: string;
}

/** Re-exported for convenience: the progress a screen shows. */
export type { Progress, Settings };
