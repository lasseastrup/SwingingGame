/**
 * Number formatting for the HUD and the menus. Pure functions: tested in Node (tests/ui/).
 */

/** Speed in whole km/h from m/s (never negative). */
export function kmh(metresPerSecond: number): number {
  if (!Number.isFinite(metresPerSecond) || metresPerSecond <= 0) return 0;
  return Math.round(metresPerSecond * 3.6);
}

export function formatKmh(metresPerSecond: number): string {
  return String(kmh(metresPerSecond));
}

/** Whole centiseconds in `seconds`, truncated (a clock never shows a time it has not reached yet). */
export function centiseconds(seconds: number): number {
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  // The epsilon keeps 0.29 s at 29 cs: 0.29 × 100 is 28.999999999999996 in floating point.
  return Math.floor(seconds * 100 + 1e-6);
}

/** A race clock: `mm:ss.cc` (minutes keep counting past 99). Not-a-number shows dashes. */
export function formatTime(seconds: number): string {
  if (Number.isNaN(seconds) || seconds === Infinity) return '--:--.--';
  const cs = centiseconds(seconds);
  const m = Math.floor(cs / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  return `${pad2(m)}:${pad2(s)}.${pad2(c)}`;
}

/**
 * A short time for medal thresholds and summaries: `1:15`, `0:48.5`, `1:02.25`, trailing zero
 * centiseconds dropped. Always with minutes, so a bare number is never mistaken for a count.
 */
export function formatTimeShort(seconds: number): string {
  if (Number.isNaN(seconds) || seconds === Infinity) return '–';
  const cs = centiseconds(seconds);
  const m = Math.floor(cs / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  const frac = c === 0 ? '' : c % 10 === 0 ? `.${c / 10}` : `.${pad2(c)}`;
  return `${m}:${pad2(s)}${frac}`;
}

/** A signed difference in seconds against a reference time: `+1.23`, `−0.40`. */
export function formatDelta(seconds: number): string {
  if (!Number.isFinite(seconds)) return '';
  const cs = Math.round(Math.abs(seconds) * 100);
  const sign = seconds < 0 && cs > 0 ? '−' : '+';
  return `${sign}${Math.floor(cs / 100)}.${pad2(cs % 100)}`;
}

/** A tally (fans, bolts, points) in whole numbers: `12,480`. */
export function formatCount(n: number): string {
  const v = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
  return v < 1000 ? String(v) : String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** 0–1 as a whole percentage. */
export function formatPercent(fraction: number): string {
  const f = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
  return `${Math.round(f * 100)}%`;
}

/** A distance label for the ring arrow: `85 m`, `1.2 km`. */
export function formatDistance(metres: number): string {
  if (!Number.isFinite(metres) || metres < 0) return '';
  if (metres < 1000) return `${Math.round(metres)} m`;
  return `${(Math.round(metres / 100) / 10).toFixed(1)} km`;
}

/** Largest seed: planets are generated from unsigned 32-bit seeds. */
export const MAX_SEED = 0xffffffff;

/**
 * A typed seed: digits only (spaces and separators ignored), at most MAX_SEED. Returns null when
 * there is nothing to use.
 */
export function parseSeed(text: string): number | null {
  const digits = text.replace(/[\s,._'’-]/g, '');
  if (!/^\d{1,10}$/.test(digits)) return null;
  const n = Number(digits);
  return n <= MAX_SEED ? n : null;
}

/** A random seed for New Planet → Roll. Not game generation, so not from a seeded stream. */
export function randomSeed(random: () => number = Math.random): number {
  return Math.floor(random() * (MAX_SEED + 1)) >>> 0;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** What is longer than `most` characters in two lines of about the same length, broken at a space. */
export function twoLines(text: string, most: number): string {
  if (text.length <= most) return text;
  const off = (i: number) => Math.abs(i - text.length / 2);
  let best = -1;
  for (let i = text.indexOf(' '); i >= 0; i = text.indexOf(' ', i + 1)) if (best < 0 || off(i) < off(best)) best = i;
  return best < 0 ? text : `${text.slice(0, best)}\n${text.slice(best + 1)}`;
}
