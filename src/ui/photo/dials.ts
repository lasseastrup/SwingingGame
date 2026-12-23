/**
 * The camera's four rings: what is engraved on them and what the engraving means. A ring is a row of
 * ticks; numbers stand where a lens has them, not where a program would. No DOM.
 */
import type { PhotoState } from '../../contracts/meta';
import { WHEELS } from '../copy/photo';

export type DialKey = 'fov' | 'roll' | 'blur' | 'exposure';

export interface Dial {
  key: DialKey;
  name: string;
  /** Ticks from end to end. */
  length: number;
  /** Where it clicks into place. */
  home: number;
  /** Every so many ticks a longer one, when there is no number. */
  long: number;
  marks: readonly { at: number; text: string }[];
  /** The value at a tick, and the tick of a value. */
  value(at: number): number;
  at(value: number): number;
  /** The value as a photographer would say it. */
  read(value: number): string;
}

const DEG = Math.PI / 180;
/** Half the height of the film (mm): the lengths engraved on the zoom are those of a small camera. */
const HALF = 12;
const LOG2 = Math.log(2);
const log2 = (v: number): number => Math.log(v) / LOG2;
const round = (v: number, to: number): number => Math.round(v / to) * to;

export const lens = (fov: number): number => HALF / Math.tan((fov * DEG) / 2);
export const fovOf = (mm: number): number => (2 * Math.atan(HALF / mm)) / DEG;

const WIDE = 12;
const zoomAt = (mm: number): number => 12 * log2(mm / WIDE);
/** 22 at one end, 1.4 at the other, half the light with every number. */
const aperture = (blur: number): number => 22 * 2 ** (-4 * blur);
const STOPS = [22, 16, 11, 8, 5.5, 4, 2.8, 2, 1.4];

export const DIALS: Readonly<Record<DialKey, Dial>> = Object.freeze({
  fov: {
    key: 'fov',
    name: WHEELS.fov,
    length: zoomAt(100),
    home: zoomAt(24),
    long: 0,
    marks: [12, 16, 20, 24, 35, 50, 70, 100].map((mm) => ({ at: zoomAt(mm), text: String(mm) })),
    value: (at) => round(fovOf(WIDE * 2 ** (at / 12)), 0.1),
    at: (fov) => zoomAt(lens(fov)),
    read: (fov) => `${Math.round(lens(fov))} mm`,
  },
  roll: {
    key: 'roll',
    name: WHEELS.roll,
    length: 60,
    home: 30,
    long: 5,
    marks: [-90, -60, -30, 0, 30, 60, 90].map((d) => ({ at: 30 + d / 3, text: d < 0 ? `−${-d}` : String(d) })),
    value: (at) => round((at - 30) * 3, 0.5),
    at: (roll) => 30 + roll / 3,
    read: (roll) => (Math.abs(roll) < 0.5 ? 'level' : `${roll < 0 ? '−' : ''}${Math.round(Math.abs(roll))}°`),
  },
  blur: {
    key: 'blur',
    name: WHEELS.blur,
    length: 40,
    home: 14,
    long: 0,
    marks: STOPS.map((n, i) => ({ at: i * 5, text: n === 5.5 ? '5' : String(n) })),
    value: (at) => round(at / 40, 0.005),
    at: (blur) => blur * 40,
    // The best aperture there is.
    read: (blur) => {
      const n = aperture(blur);
      if (Math.abs(blur - 0.5) < 0.02) return 'high f/5';
      return `f/${n >= 7.5 ? Math.round(n) : n.toFixed(1)}`;
    },
  },
  exposure: {
    key: 'exposure',
    name: WHEELS.exposure,
    length: 40,
    home: 20,
    long: 5,
    marks: [-2, -1, 0, 1, 2].map((s) => ({ at: 20 + s * 10, text: s > 0 ? `+${s}` : s < 0 ? `−${-s}` : '0' })),
    value: (at) => round(2 ** ((at - 20) / 10), 0.001),
    at: (exposure) => 20 + 10 * log2(exposure),
    read: (exposure) => {
      const s = round(log2(exposure), 0.1);
      return Math.abs(s) < 0.05 ? 'as it is' : `${s > 0 ? '+' : '−'}${Math.abs(s).toFixed(1)}`;
    },
  },
});
export const DIAL_KEYS: readonly DialKey[] = ['fov', 'roll', 'blur', 'exposure'];

/** On the ring, and in its notch when it is nearly there. */
export function settle(d: Dial, at: number, notch = 0.8): number {
  if (Math.abs(at - d.home) < notch) return d.home;
  return Math.max(0, Math.min(d.length, at));
}

/** Has it gone past a number between here and there? */
export const passed = (d: Dial, from: number, to: number): boolean => from !== to && d.marks.some((m) => (m.at > from) !== (m.at > to) && m.at !== from);

/** The middle of the screen that ends up in the picture. */
export function finder(w: number, h: number): { x: number; y: number; w: number; h: number } {
  const wide = Math.min(w, (h * 16) / 9);
  const high = (wide * 9) / 16;
  return { x: (w - wide) / 2, y: (h - high) / 2, w: wide, h: high };
}

export type Patch = Partial<PhotoState>;
