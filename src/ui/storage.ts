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
import type { Loadout } from '../contracts/cosmetics';
import { DEFAULT_LOADOUT } from '../contracts/cosmetics';
import type { AssistLevel, ControlScheme, Medal, Progress, QualityLevel, Settings, TimeOfDay } from '../contracts/game';
import { DEFAULT_SETTINGS, newProgress } from '../contracts/game';

/** The part of the Web Storage API used here, so tests and other stores can stand in. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const STORAGE_KEYS = {
  settings: 'pocketswing.settings',
  progress: 'pocketswing.progress',
  /** Stickers that have been stuck in while the player watched. */
  album: 'pocketswing.album',
  /** The last day whose course the player has looked at (`dayOf`), and the last they saw stamped. */
  day: 'pocketswing.day',
  /** When the graphics card let go of the picture, and what the game was doing (app/losses.ts). */
  losses: 'pocketswing.losses',
} as const;

/** Version of the saved settings envelope. Bump it and add a migration when the meaning of a field changes. */
export const SETTINGS_VERSION = 1;
/**
 * `Progress.version` (contracts/game.ts). 2: the city was rebuilt as one city on the coast (its
 * courses and sparks are new). 3: the game got a story, fans, bolts and a garage; challenges moved to
 * the stick, so their times start again. See `migrateProgress`.
 */
export const PROGRESS_VERSION = 3;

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
const QUALITY: readonly QualityLevel[] = ['auto', 'low', 'medium', 'high', 'ultra'];
const TIME_OF_DAY: readonly TimeOfDay[] = ['morning', 'day', 'golden', 'night', 'cycle'];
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
  s.voiceVolume = unit(raw.voiceVolume, s.voiceVolume);
  s.subtitles = bool(raw.subtitles, s.subtitles);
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
export { newProgress };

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
  p.sparks = idLists(raw.sparks);
  p.gloves = idLists(raw.gloves);
  p.billboards = idLists(raw.billboards);
  if (isRecord(raw.story)) {
    p.story.opened = bool(raw.story.opened, false);
    p.story.done = strings(raw.story.done);
    p.story.flags = strings(raw.story.flags);
    // Whether there is such a mission, with such a beat, is the story's business (`Story.left`).
    const at = raw.story.bookmark;
    if (isRecord(at) && typeof at.mission === 'string' && typeof at.beat === 'string') p.story.bookmark = { mission: at.mission, beat: at.beat };
  }
  p.fans = count(raw.fans);
  p.bolts = count(raw.bolts);
  p.owned = strings(raw.owned);
  p.stickers = strings(raw.stickers);
  // Which ids exist is the catalogue's business (src/meta/): an id it does not know is worn as the default.
  if (isRecord(raw.loadout)) {
    const worn = p.loadout as unknown as Record<string, string>;
    for (const slot of Object.keys(DEFAULT_LOADOUT) as (keyof Loadout)[]) {
      const id = raw.loadout[slot];
      if (typeof id === 'string' && id.length > 0) worn[slot] = id;
    }
  }
  if (isRecord(raw.stats)) {
    for (const [name, n] of Object.entries(raw.stats)) if (typeof n === 'number' && Number.isFinite(n)) p.stats[name] = n;
  }
  return p;
}

/** Ids collected per planet seed. */
function idLists(raw: unknown): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  if (!isRecord(raw)) return out;
  for (const [seed, ids] of Object.entries(raw)) {
    if (!Array.isArray(ids)) continue;
    const clean = [...new Set(ids.filter((n): n is number => Number.isInteger(n) && n >= 0))].sort((a, b) => a - b);
    if (clean.length) out[seed] = clean;
  }
  return out;
}

function strings(raw: unknown): string[] {
  return Array.isArray(raw) ? [...new Set(raw.filter((u): u is string => typeof u === 'string' && u.length > 0))] : [];
}

function count(raw: unknown): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
}

export function loadProgress(store: KeyValueStore | null): Progress {
  return sanitizeProgress(migrateProgress(readJson(store, STORAGE_KEYS.progress)));
}

/**
 * Upgrades saved progress, read field by field after. Before version 2 the city was a belt round
 * the planet's equator, with other courses and sparks, so nothing of it carries over. Before version
 * 3 challenges were played with two hands: their times and medals are dropped, the sparks are kept. A
 * newer build's progress is read as it is.
 */
function migrateProgress(raw: unknown): unknown {
  if (!isRecord(raw)) return raw;
  const version = typeof raw.version === 'number' ? raw.version : 0;
  if (version < 2) return {};
  if (version < 3) return { sparks: raw.sparks };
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
  private readonly stuck: Set<string>;
  private readonly days: { seen: number | null; stamped: number | null };

  constructor(readonly store: KeyValueStore | null = browserStore()) {
    this.settings = loadSettings(store);
    this.progress = loadProgress(store);
    const album = readJson(store, STORAGE_KEYS.album);
    this.stuck = new Set(Array.isArray(album) ? album.filter((id): id is string => typeof id === 'string') : []);
    const days = readJson(store, STORAGE_KEYS.day);
    const day = (v: unknown): number | null => (Number.isInteger(v) ? (v as number) : null);
    this.days = isRecord(days) ? { seen: day(days.seen), stamped: day(days.stamped) } : { seen: null, stamped: null };
  }

  /** Whether this sticker is in the album already, as far as the player has seen. */
  hasSeenSticker(id: string): boolean {
    return this.stuck.has(id);
  }
  seeStickers(ids: readonly string[]): void {
    for (const id of ids) this.stuck.add(id);
    writeJson(this.store, STORAGE_KEYS.album, [...this.stuck]);
  }

  /** The last day whose sheet of the calendar the player has seen, or seen stamped; null for none yet. */
  get daySeen(): number | null {
    return this.days.seen;
  }
  get dayStamped(): number | null {
    return this.days.stamped;
  }
  seeDay(day: number, stamped = false): void {
    this.days.seen = day;
    if (stamped) this.days.stamped = day;
    writeJson(this.store, STORAGE_KEYS.day, this.days);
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
    this.stuck.clear();
    writeJson(this.store, STORAGE_KEYS.album, []);
    this.days.seen = this.days.stamped = null;
    writeJson(this.store, STORAGE_KEYS.day, this.days);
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
