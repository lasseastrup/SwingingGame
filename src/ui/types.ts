/**
 * The UI's public types: what the app shell hands the UI (challenges, HUD data, results) and what
 * the UI hands back (callbacks). The UI never reaches into the game: it receives data and emits
 * callbacks (DESIGN §12).
 */
import type { GameEvent, Medal, Progress, Settings } from '../contracts/game';
import type { MetaCallbacks } from '../contracts/meta';
import type { KeyValueStore } from './storage';
import type { Insets } from './safeArea';

// ---------------------------------------------------------------------------------------------
// Challenges (DESIGN §11). Workstream H fills the list; the UI shows it with the player's progress.

// The challenge types are the contract's (src/contracts/modes.ts), shared with the game modes.
export type { ChallengeDescriptor, ChallengeKind } from '../contracts/modes';
import type { ChallengeDescriptor, ModeStatus } from '../contracts/modes';

/** Seconds to beat for each medal: gold < silver < bronze (lower is better). */
export type MedalTimes = Record<Medal, number>;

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
 * mutates it each frame, so nothing is allocated per frame. `hudInfoFromStatus` fills the mode's
 * part of it from the running mode's `ModeStatus`.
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
   * Any other count toward a challenge's goal (`ModeStatus.progress`): the Lap's gates, a streak of
   * perfect releases. A chip beside the clock; `progressTotal` 0 hides it. `progressLabel` is what
   * it counts ("gates", "perfect"): it picks the chip's icon and shows small where there is room.
   */
  progress: number;
  progressTotal: number;
  progressLabel: string;
  /**
   * Free Swing's running tallies (`ModeStatus.stats`, DESIGN §11), shown on the pause screen and as
   * the style count beside the sparks. `show` is false when the mode keeps none. Top speed in m/s.
   */
  stats: { show: boolean; style: number; topSpeed: number; longestChain: number; laps: number };
  /** A mission is on: the pause screen has a way out of it. */
  mission: boolean;
  /**
   * The world point the off-screen arrow points at (the next ring), projected by the app to CSS
   * pixels in the viewport. `behind` is true when the point is behind the camera (its projection
   * is then mirrored, and the arrow reads only which side it lies on). `distance` in metres, 0 to
   * hide the label.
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
    progress: 0,
    progressTotal: 0,
    progressLabel: '',
    stats: { show: false, style: 0, topSpeed: 0, longestChain: 0, laps: 0 },
    mission: false,
    target: { show: false, x: 0, y: 0, behind: false, distance: 0 },
  };
}

/**
 * The mode's part of the HUD from the running mode's status (contracts/modes.ts): which read-outs
 * show, sparks, clock, rings, progress and Free Swing's tallies. Writes into `info` without
 * allocating; leaves the objective's arrow (`target`) to the app, which projects it.
 */
export function hudInfoFromStatus(status: Readonly<ModeStatus>, info: HudInfo): HudInfo {
  info.mode = status.mode;
  if (status.sparks) {
    info.sparks = status.sparks.count;
    info.sparksTotal = status.sparks.total;
  }
  info.time = status.timer ?? 0;
  info.rings = status.rings?.passed ?? 0;
  info.ringsTotal = status.rings?.total ?? 0;
  const p = status.progress;
  info.progress = p?.value ?? 0;
  info.progressTotal = p?.total ?? 0;
  info.progressLabel = p?.label ?? '';
  const s = status.stats;
  const out = info.stats;
  out.show = s !== undefined;
  if (s) {
    out.style = s.style;
    out.topSpeed = s.topSpeed;
    out.longestChain = s.longestChain;
    out.laps = s.laps;
  }
  return info;
}

// ---------------------------------------------------------------------------------------------
// Screens and the app-facing API

/**
 * - `menu`, `challenges`, `settings`, `newplanet`, `credits`: the menus (§12.1, §12.4);
 * - `play`: no screen, the HUD only;
 * - `pause`, `results`: over the HUD (§12.6);
 * - `garage`, `album`, `map`, `photo`: opened by the app through `ui.meta`, over the menu or the pause;
 * - `none`: nothing at all (e.g. while the camera dives from orbit).
 */
export type ScreenName =
  | 'menu' | 'challenges' | 'settings' | 'newplanet' | 'credits' | 'garage' | 'album' | 'map' | 'photo' | 'pause' | 'results' | 'play' | 'none';

/**
 * What the interface tells the app. All optional. `MetaCallbacks` (contracts/meta.ts) are given here
 * too: a tile whose `on…Open` is missing says that it is not open yet.
 */
export interface UICallbacks extends Partial<MetaCallbacks> {
  /** The pause screen's horn was pressed. Without it the interface sends the cue `honk` itself. */
  onBeep?(): void;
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
  /** Not now, on the pause screen while a mission is on: out of it, and on in the free city. The UI has already switched to `play`. */
  onNotNow?(): void;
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
  /** The stand-by card's button (`ui.standBy`): load the page afresh. */
  onReload?(): void;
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
