/**
 * What this device remembers of the times the picture went (docs/DESIGN.md §15.8): when, what the game was
 * doing, and on which graphics card. It has two uses. Where it keeps happening the game starts a tier lower.
 * And whoever wants to know why can read it out: the last one stands in Settings under the picture's
 * quality. It is kept on the device, like the settings, and goes nowhere else.
 */
import type { QualityTier } from '../render/quality';
import { type KeyValueStore, STORAGE_KEYS } from '../ui/storage';

export interface Loss {
  /** When (ms since 1970). */
  at: number;
  /** What the game was doing: "in the menu". */
  during: string;
  /** Which shader programs the graphics driver had in hand. */
  making: string[];
  /** Which it had turned down until then, and which were left out of the picture for it (render/programs.ts). */
  refused: string[];
  tier: QualityTier;
  /** The canvas (pixels). */
  width: number;
  height: number;
  /** The graphics card and the browser, as they call themselves. */
  card: string;
  browser: string;
}

/**
 * What was written down under an older number counts for nothing any more. To be raised when what used to take the picture
 * has been found and mended: whoever it happened to is not to go on with less for it. (2: the smoke, which Windows'
 * compiler would not have, so that it happened on every PC with Windows a few seconds into the menu, and again right after.)
 */
export const LOSSES_VERSION = 2;
/** Losses count, and are told of, for this long (ms). */
const FRESH = 14 * 24 * 3600_000;
/** So many of them, and it is not chance. */
const OFTEN = 2;
/** Playing for this long (s) without one is a calm session; after so many of those, all is forgiven. */
const CALM = 300;
const CALM_SESSIONS = 3;
/** A page that keeps losing the picture does not load itself afresh more often than this (ms). */
const RELOAD_EVERY = 600_000;
const KEPT = 6;

export class LossLog {
  private readonly losses: Loss[] = [];
  /** Losses until then are no longer held against anybody (ms since 1970). */
  private forgiven = 0;
  private reloaded = 0;
  private calm = 0;
  private played = 0;

  constructor(
    private readonly store: KeyValueStore | null,
    private readonly now: () => number = Date.now,
  ) {
    let raw: unknown = null;
    try {
      raw = JSON.parse(store?.getItem(STORAGE_KEYS.losses) ?? 'null');
    } catch {
      // Then nothing is remembered.
    }
    if (!isRecord(raw) || raw.version !== LOSSES_VERSION) return;
    const since = this.now() - FRESH;
    if (Array.isArray(raw.losses)) for (const l of raw.losses) if (isLoss(l) && l.at > since && l.at <= this.now()) this.losses.push(l);
    this.forgiven = number(raw.forgiven);
    this.reloaded = number(raw.reloaded);
    this.calm = number(raw.calm);
  }

  note(loss: Omit<Loss, 'at'>): void {
    this.losses.push({ at: this.now(), ...loss });
    if (this.losses.length > KEPT) this.losses.shift();
    this.calm = this.played = 0;
    this.save();
  }

  /** The last one, if it is not long ago. */
  get last(): Loss | null {
    return this.losses[this.losses.length - 1] ?? null;
  }

  /** It keeps happening here: better to begin with less. */
  get often(): boolean {
    return this.losses.filter((l) => l.at > this.forgiven).length >= OFTEN;
  }

  /** So many more seconds were played, and nothing went. */
  play(seconds: number): void {
    const before = this.played;
    this.played += seconds;
    if (!this.often || before >= CALM || this.played < CALM) return;
    if (++this.calm >= CALM_SESSIONS) this.forgive();
    else this.save();
  }

  /** All that has been so far does not count any more (it is still told of): enough calm, or somebody knows better. */
  forgive(): void {
    if (this.losses.length === 0) return;
    this.calm = 0;
    this.forgiven = this.now();
    this.save();
  }

  /** Whether the page may load itself afresh without being asked to. Once is a help; again and again is not. */
  get mayReload(): boolean {
    return Math.abs(this.now() - this.reloaded) > RELOAD_EVERY;
  }

  reloading(): void {
    this.reloaded = this.now();
    this.save();
  }

  private save(): void {
    const { losses, forgiven, reloaded, calm } = this;
    try {
      this.store?.setItem(STORAGE_KEYS.losses, JSON.stringify({ version: LOSSES_VERSION, losses, forgiven, reloaded, calm }));
    } catch {
      // Then it is remembered for as long as the page lives.
    }
  }
}

/** One loss in one line, for somebody to read out. */
export function describeLoss(l: Loss): string {
  const when = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(l.at);
  const making = l.making.length === 0 ? '' : `, ${shaders(l.making, 'being made')}`;
  const refused = l.refused.length === 0 ? '' : `, ${shaders(l.refused, 'turned down')}`;
  return `${when}, ${l.during}${making}${refused}. ${l.tier[0].toUpperCase()}${l.tier.slice(1)}, ${l.width} × ${l.height}. ${l.card}. ${l.browser}.`;
}

/** The same for a card that has kept the picture, but would not have some of what is to be in it. */
export function describeRefusal(refused: readonly string[], card: string, browser: string): string {
  return `Not in the picture: ${shaders(refused, 'turned down')}. ${card}. ${browser}.`;
}

/** "3 shaders being made (hero-body, tree, moon)" */
function shaders(names: readonly string[], what: string): string {
  const many = names.length;
  return `${many === 1 ? 'one shader' : `${many} shaders`} ${what} (${names.slice(0, 3).join(', ')}${many > 3 ? ' …' : ''})`;
}

/** "Chrome 141 on Windows", out of the long line browsers send about themselves. */
export function browserName(agent: string): string {
  const name = [
    ['Edge', /Edg(?:e|A|iOS)?\/(\d+)/],
    ['Opera', /OPR\/(\d+)/],
    ['Samsung Internet', /SamsungBrowser\/(\d+)/],
    ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/],
    ['Chrome', /(?:Chrome|CriOS)\/(\d+)/],
    ['Safari', /Version\/(\d+)/],
  ] as const;
  const system = [
    ['iPhone', /iPhone/],
    ['iPad', /iPad/],
    ['Android', /Android/],
    ['Windows', /Windows/],
    ['ChromeOS', /CrOS/],
    ['Mac', /Mac OS X/],
    ['Linux', /Linux/],
  ] as const;
  const browser = name.map(([n, r]) => [n, r.exec(agent)?.[1]] as const).find(([, version]) => version);
  const on = system.find(([, r]) => r.test(agent))?.[0];
  return `${browser ? browser.join(' ') : 'A browser'}${on ? ` on ${on}` : ''}`;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function number(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function isLoss(v: unknown): v is Loss {
  if (!isRecord(v)) return false;
  const strings = [v.during, v.tier, v.card, v.browser].every((s) => typeof s === 'string' && s.length > 0);
  const numbers = [v.at, v.width, v.height].every((n) => typeof n === 'number' && Number.isFinite(n));
  return strings && numbers && [v.making, v.refused].every((names) => Array.isArray(names) && names.every((s) => typeof s === 'string'));
}
