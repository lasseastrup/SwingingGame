/**
 * Settings and progress saved on the device (DESIGN §12.4), versioned and defensive.
 *
 * Storage can fail in every way a browser allows: localStorage missing, throwing on access (Safari
 * with storage blocked), throwing on write (quota, old private mode), or holding something another
 * build wrote. None of that may break the game: every read falls back to defaults field by field,
 * every write is caught, and the game keeps running from memory.
 *
 * Pure apart from the store it is given: tested in Node with a fake store (tests/ui/).
 */
import type { AssistLevel, ControlScheme, Medal, Progress, QualityLevel, Settings, TimeOfDay } from '../contracts/game';
import { DEFAULT_SETTINGS } from '../contracts/game';

/** The part of the Web Storage API used here, so tests and other stores can stand in. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const STORAGE_KEYS = {
  settings: 'pocketswing.settings',
  progress: 'pocketswing.progress',
} as const;

/** Version of the saved settings envelope. Bump it and add a migration when the meaning of a field changes. */
export const SETTINGS_VERSION = 1;
/**
 * `Progress.version` (contracts/game.ts). 2: the city was rebuilt as one city on the coast (its
 * courses and sparks are new); see `migrateProgress`.
 */
export const PROGRESS_VERSION = 2;

export class MemoryStore implements KeyValueStore {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

/** localStorage if it can be read and written here, else null. */
export function browserStore(): KeyValueStore | null {
  try {
    const s = globalThis.localStorage;
    if (!s) return null;
    const probe = '__pocketswing_probe__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Settings

const ASSIST: readonly AssistLevel[] = ['relaxed', 'standard', 'pro'];
const QUALITY: readonly QualityLevel[] = ['auto', 'low', 'medium', 'high'];
const TIME_OF_DAY: readonly TimeOfDay[] = ['morning', 'day', 'golden', 'night'];
const CONTROLS: readonly ControlScheme[] = ['stick', 'hands'];

export function defaultSettings(): Settings {
  return { ...DEFAULT_SETTINGS };
}

/** Any value → valid settings: each known field is kept if it is valid, else its default. */
export function sanitizeSettings(raw: unknown): Settings {
  const s = defaultSettings();
  if (!isRecord(raw)) return s;
  s.musicVolume = unit(raw.musicVolume, s.musicVolume);
  s.sfxVolume = unit(raw.sfxVolume, s.sfxVolume);
  s.assist = oneOf(raw.assist, ASSIST, s.assist);
  s.quality = oneOf(raw.quality, QUALITY, s.quality);
  s.anchorMarkers = bool(raw.anchorMarkers, s.anchorMarkers);
  s.cameraShake = bool(raw.cameraShake, s.cameraShake);
  s.reduceMotion = bool(raw.reduceMotion, s.reduceMotion);
  s.timeOfDay = oneOf(raw.timeOfDay, TIME_OF_DAY, s.timeOfDay);
  s.tutorialDone = bool(raw.tutorialDone, s.tutorialDone);
  s.controls = oneOf(raw.controls, CONTROLS, s.controls);
  return s;
}

/**
 * Upgrades a saved settings payload from an older envelope version. There is only version 1 so
 * far; a later version adds a case here rather than dropping what players chose.
 */
function migrateSettings(version: number, data: unknown): unknown {
  if (version < 1) return {};
  return data;
}

export function loadSettings(store: KeyValueStore | null): Settings {
  const raw = readJson(store, STORAGE_KEYS.settings);
  if (!isRecord(raw)) return defaultSettings();
  // A newer build's envelope is read leniently: fields that still mean the same thing are kept.
  const version = typeof raw.version === 'number' ? raw.version : 0;
  return sanitizeSettings(migrateSettings(version, raw.settings));
}

export function saveSettings(store: KeyValueStore | null, settings: Settings): boolean {
  return writeJson(store, STORAGE_KEYS.settings, { version: SETTINGS_VERSION, settings: sanitizeSettings(settings) });
}

// ---------------------------------------------------------------------------------------------
// Progress

const MEDALS: readonly Medal[] = ['bronze', 'silver', 'gold'];
export const DEFAULT_SUIT = 'classic';

export function newProgress(): Progress {
  return { version: PROGRESS_VERSION, bestTimes: {}, medals: {}, sparks: {}, unlocked: [], suit: DEFAULT_SUIT };
}

/** Any value → valid progress, keeping every entry that makes sense. */
export function sanitizeProgress(raw: unknown): Progress {
  const p = newProgress();
  if (!isRecord(raw)) return p;
  if (isRecord(raw.bestTimes)) {
    for (const [id, t] of Object.entries(raw.bestTimes)) {
      if (typeof t === 'number' && Number.isFinite(t) && t > 0) p.bestTimes[id] = t;
    }
  }
  if (isRecord(raw.medals)) {
    for (const [id, m] of Object.entries(raw.medals)) {
      if (typeof m === 'string' && (MEDALS as readonly string[]).includes(m)) p.medals[id] = m as Medal;
    }
  }
  if (isRecord(raw.sparks)) {
    for (const [seed, ids] of Object.entries(raw.sparks)) {
      if (!Array.isArray(ids)) continue;
      const clean = [...new Set(ids.filter((n): n is number => Number.isInteger(n) && n >= 0))].sort((a, b) => a - b);
      if (clean.length) p.sparks[seed] = clean;
    }
  }
  if (Array.isArray(raw.unlocked)) p.unlocked = [...new Set(raw.unlocked.filter((u): u is string => typeof u === 'string' && u.length > 0))];
  if (typeof raw.suit === 'string' && raw.suit.length > 0) p.suit = raw.suit;
  return p;
}

export function loadProgress(store: KeyValueStore | null): Progress {
  return sanitizeProgress(migrateProgress(readJson(store, STORAGE_KEYS.progress)));
}

/**
 * Upgrades saved progress, read field by field after. Before version 2 the city was a belt round
 * the planet's equator, with other courses and sparks: their best times, medals and collected
 * sparks mean nothing in the new city and are dropped. What they unlocked, and the suit worn, are
 * kept. A newer build's progress is read as it is.
 */
function migrateProgress(raw: unknown): unknown {
  if (!isRecord(raw)) return raw;
  const version = typeof raw.version === 'number' ? raw.version : 0;
  if (version < 2) return { unlocked: raw.unlocked, suit: raw.suit };
  return raw;
}

export function saveProgress(store: KeyValueStore | null, progress: Progress): boolean {
  return writeJson(store, STORAGE_KEYS.progress, sanitizeProgress(progress));
}

// ---------------------------------------------------------------------------------------------
// The live copy the app and the UI share

/**
 * Settings and progress in memory, saved to a store. Reads never throw; writes report whether they
 * reached the store (`persistent` says whether anything is saved at all).
 */
export class Preferences {
  readonly settings: Settings;
  progress: Progress;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(readonly store: KeyValueStore | null = browserStore()) {
    this.settings = loadSettings(store);
    this.progress = loadProgress(store);
  }

  /** True when settings and progress are saved on the device. */
  get persistent(): boolean {
    return this.store !== null;
  }

  /** Change one setting; returns false when the value was already set. Saved straight away. */
  set<K extends keyof Settings>(key: K, value: Settings[K]): boolean {
    if (this.settings[key] === value) return false;
    this.settings[key] = value;
    const clean = sanitizeSettings(this.settings);
    this.settings[key] = clean[key];
    this.saveSettings();
    return true;
  }

  /**
   * Change one setting and save it a moment later: for sliders, so a drag writes once rather than
   * on every move. `flush()` writes anything pending.
   */
  setDeferred<K extends keyof Settings>(key: K, value: Settings[K], delayMs = 250): boolean {
    if (this.settings[key] === value) return false;
    this.settings[key] = sanitizeSettings({ ...this.settings, [key]: value })[key];
    if (this.saveTimer !== null) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.saveSettings(), delayMs);
    return true;
  }

  saveSettings(): boolean {
    if (this.saveTimer !== null) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    return saveSettings(this.store, this.settings);
  }

  saveProgress(): boolean {
    return saveProgress(this.store, this.progress);
  }

  /** Clear medals, best times, sparks and unlocks. Settings are kept. */
  resetProgress(): boolean {
    this.progress = newProgress();
    return this.saveProgress();
  }

  flush(): void {
    if (this.saveTimer !== null) this.saveSettings();
  }
}

// ---------------------------------------------------------------------------------------------

function readJson(store: KeyValueStore | null, key: string): unknown {
  if (!store) return null;
  let text: string | null = null;
  try {
    text = store.getItem(key);
  } catch {
    return null;
  }
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    // Keep the unreadable copy for a bug report instead of silently losing it on the next save.
    try {
      store.setItem(`${key}.corrupt`, text);
    } catch {
      // Nothing more to do: the defaults are used.
    }
    return null;
  }
}

function writeJson(store: KeyValueStore | null, key: string, value: unknown): boolean {
  if (!store) return false;
  try {
    store.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function unit(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback;
}

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

function oneOf<T extends string>(v: unknown, options: readonly T[], fallback: T): T {
  return typeof v === 'string' && (options as readonly string[]).includes(v) ? (v as T) : fallback;
}
