/**
 * The game's alphabet: every letter as a centreline, drawn by a thick round pen. The logo, the title
 * cards and the shouts stroke these paths directly (`word.ts`), and the interface's typeface is
 * generated from the same ones (`tools/fonts/build.mjs`), so everything the game says is in one hand.
 *
 * The grid: capitals run from 0 (their top) to 100 (the baseline), y down; small letters are
 * `X_TOP` to 100; descenders reach about 134. Widths are of the centreline: the pen adds half its width
 * on every side.
 *
 * Self-contained, with no imports, so the font tool can load this file straight into Node.
 */

export interface Glyph {
  /** Centreline width. */
  w: number;
  /** SVG path data in a 0…w × 0…100 box. Only M, L, H, V, A, C, Q and Z, all absolute. */
  d: string;
  /** Optical spacing: negative pulls the neighbour on that side in (round and slanting letters). */
  l?: number;
  r?: number;
}

/** Where small letters start: their height is 64 of a capital's 100. */
export const X_TOP = 36;

/** A dot is a stroke a hair long, which the round pen makes round. */
const dot = (x: number, y: number) => `M${x} ${y - 0.5}V${y}`;

const CAPITALS: Record<string, Glyph> = {
  A: { w: 74, l: -7, r: -7, d: 'M0 100L37 0L74 100M15 66H59' },
  B: { w: 55, r: -2, d: 'M0 49H25A24.5 24.5 0 0 0 25 0H0V100H29.5A25.5 25.5 0 0 0 29.5 49H25' },
  C: { w: 64, l: -4, r: -1, d: 'M61.8 12.8A37 50 0 1 0 61.8 87.2' },
  D: { w: 64, r: -4, d: 'M0 0H20A44 50 0 0 1 20 100H0Z' },
  E: { w: 47, r: -2, d: 'M47 0H0V100H47M0 50H39' },
  F: { w: 46, r: -7, d: 'M46 0H0V100M0 51H37' },
  G: { w: 79, l: -4, d: 'M67.8 14A40 50 0 1 0 79 58H54' },
  H: { w: 56, d: 'M0 0V100M56 0V100M0 50H56' },
  I: { w: 0, d: 'M0 0V100' },
  J: { w: 43, l: -4, d: 'M43 0V69A21.5 31 0 0 1 0 70' },
  K: { w: 56, r: -5, d: 'M0 0V100M53 0L0 61M20 42L56 100' },
  L: { w: 45, r: -7, d: 'M0 0V100H45' },
  M: { w: 78, d: 'M0 100V0L39 62L78 0V100' },
  N: { w: 58, d: 'M0 100V0L58 100V0' },
  O: { w: 80, l: -4, r: -4, d: 'M40 0A40 50 0 1 1 40 100A40 50 0 1 1 40 0Z' },
  P: { w: 52, r: -7, d: 'M0 100V0H23A29 29 0 0 1 23 58H0' },
  Q: { w: 80, l: -4, r: -4, d: 'M40 0A40 50 0 1 1 40 100A40 50 0 1 1 40 0ZM52 70L79 103' },
  R: { w: 53, r: -4, d: 'M0 100V0H23A28 28 0 0 1 23 56H0M23 56L53 100' },
  S: { w: 56, l: -1, r: -1, d: 'M52.7 13.3A28 25 0 1 0 28 50A28 25 0 1 1 3.3 86.7' },
  T: { w: 62, l: -5, r: -5, d: 'M0 0H62M31 0V100' },
  U: { w: 60, d: 'M0 0V63A30 37 0 0 0 60 63V0' },
  V: { w: 72, l: -7, r: -7, d: 'M0 0L36 100L72 0' },
  W: { w: 100, l: -5, r: -5, d: 'M0 0L23 100L50 24L77 100L100 0' },
  X: { w: 62, l: -5, r: -5, d: 'M0 0L62 100M62 0L0 100' },
  Y: { w: 66, l: -8, r: -8, d: 'M0 0L33 50L66 0M33 50V100' },
  Z: { w: 57, l: -1, r: -1, d: 'M0 0H57L0 100H57' },
};

const DIGITS: Record<string, Glyph> = {
  '0': { w: 64, l: -2, r: -2, d: 'M32 0A32 50 0 1 1 32 100A32 50 0 1 1 32 0Z' },
  '1': { w: 27, d: 'M0 20L27 0V100' },
  '2': { w: 56, d: 'M0.5 27A27.5 27 0 1 1 48.4 45L0 100H56' },
  '3': { w: 56, d: 'M3 14A26 25 0 1 1 27 49.6A28 25.2 0 1 1 1.5 86' },
  '4': { w: 60, l: -3, d: 'M43 100V0L0 71H60' },
  '5': { w: 57, d: 'M50 0H10L5.8 47.1A30 31 0 1 1 2.4 86.8' },
  '6': { w: 58, l: -1, r: -1, d: 'M44 0C18 15 0 40 0 69A29 31 0 1 0 58 69A29 31 0 1 0 0 69' },
  '7': { w: 54, l: -2, r: -4, d: 'M0 0H54L18 100' },
  '8': { w: 57, d: 'M28.5 0A24.5 25 0 1 1 28.5 50A24.5 25 0 1 1 28.5 0ZM28.5 50A28.5 25 0 1 1 28.5 100A28.5 25 0 1 1 28.5 50Z' },
  '9': { w: 58, l: -1, r: -1, d: 'M14 100C40 85 58 60 58 31A29 31 0 1 0 0 31A29 31 0 1 0 58 31' },
};

const SMALL: Record<string, Glyph> = {
  a: { w: 55, l: -2, d: 'M55 36V100M55 68A27.5 32 0 1 0 0 68A27.5 32 0 1 0 55 68' },
  b: { w: 55, r: -2, d: 'M0 0V100M0 68A27.5 32 0 1 1 55 68A27.5 32 0 1 1 0 68' },
  c: { w: 47, l: -2, r: -2, d: 'M45.5 44A28 32 0 1 0 45.5 92' },
  d: { w: 55, l: -2, d: 'M55 0V100M55 68A27.5 32 0 1 0 0 68A27.5 32 0 1 0 55 68' },
  e: { w: 56, l: -2, r: -2, d: 'M0 67H56A28 31.5 0 1 0 47 91.5' },
  f: { w: 34, l: -3, r: -6, d: 'M34 1C20 -3 12 6 12 21V100M0 38H31' },
  g: { w: 55, l: -2, d: 'M55 36V104A27 28 0 0 1 4 118M55 68A27.5 32 0 1 0 0 68A27.5 32 0 1 0 55 68' },
  h: { w: 51, d: 'M0 0V100M0 64A25.5 28 0 0 1 51 64V100' },
  i: { w: 0, d: `M0 36V100${dot(0, 6)}` },
  j: { w: 13, l: -10, d: `M13 36V110C13 126 6 133 -6 131${dot(13, 6)}` },
  k: { w: 46, r: -5, d: 'M0 0V100M42 36L0 77M17 61L46 100' },
  l: { w: 13, r: -4, d: 'M0 0V82A15 18 0 0 0 13 99.5' },
  m: { w: 84, d: 'M0 36V100M0 60A21 24 0 0 1 42 60V100M42 60A21 24 0 0 1 84 60V100' },
  n: { w: 51, d: 'M0 36V100M0 64A25.5 28 0 0 1 51 64V100' },
  o: { w: 59, l: -2, r: -2, d: 'M29.5 36A29.5 32 0 1 1 29.5 100A29.5 32 0 1 1 29.5 36Z' },
  p: { w: 55, r: -2, d: 'M0 36V134M0 68A27.5 32 0 1 1 55 68A27.5 32 0 1 1 0 68' },
  q: { w: 55, l: -2, d: 'M55 36V134M55 68A27.5 32 0 1 0 0 68A27.5 32 0 1 0 55 68' },
  r: { w: 32, r: -7, d: 'M0 36V100M0 66C0 46 12 35 32 37.5' },
  s: { w: 45, l: -1, r: -1, d: 'M42.5 45.5C37 37 8 32 4 49C0.5 66 45 62 44.5 83C44 104 9 104 0.5 90' },
  t: { w: 33, l: -3, r: -5, d: 'M12 10V80A17 20 0 0 0 33 98.5M0 38H31' },
  u: { w: 51, d: 'M0 36V72A25.5 28 0 0 0 51 72M51 36V100' },
  v: { w: 52, l: -5, r: -5, d: 'M0 36L26 100L52 36' },
  w: { w: 80, l: -4, r: -4, d: 'M0 36L19 100L40 48L61 100L80 36' },
  x: { w: 48, l: -4, r: -4, d: 'M0 36L48 100M48 36L0 100' },
  y: { w: 52, l: -5, r: -5, d: 'M0 36L26 98M52 36L27 108C22 122 16 130 2 128' },
  z: { w: 45, l: -1, r: -1, d: 'M0 36H45L0 100H45' },
};

const MARKS: Record<string, Glyph> = {
  ' ': { w: -8, d: '' },
  '.': { w: 0, d: dot(0, 100) },
  ',': { w: 5, d: 'M5 98V101L0 116' },
  '!': { w: 0, d: `M0 0V58${dot(0, 100)}` },
  // A hook over a short stem, and the dot. `QUESTION` splits it: at the very end they part.
  '?': { w: 54, l: -3, r: -3, d: `M0 26A27 26 0 1 1 40 46Q27 52 27 60${dot(27, 100)}` },
  "'": { w: 0, d: 'M0 0V19' },
  '"': { w: 25, d: 'M0 0V19M25 0V19' },
  '’': { w: 5, l: -2, r: -2, d: 'M5 0V5L0 21' },
  '‘': { w: 5, l: -2, r: -2, d: 'M0 21V16L5 0' },
  '”': { w: 31, l: -2, r: -2, d: 'M5 0V5L0 21M31 0V5L26 21' },
  '“': { w: 31, l: -2, r: -2, d: 'M0 21V16L5 0M26 21V16L31 0' },
  '-': { w: 30, d: 'M0 60H30' },
  '–': { w: 48, d: 'M0 60H48' },
  '—': { w: 84, d: 'M0 60H84' },
  '−': { w: 46, d: 'M0 56H46' },
  '+': { w: 50, d: 'M25 31V81M0 56H50' },
  '×': { w: 40, d: 'M0 36L40 76M40 36L0 76' },
  '=': { w: 46, d: 'M0 42H46M0 74H46' },
  ':': { w: 0, d: `${dot(0, 46)}${dot(0, 100)}` },
  ';': { w: 5, d: `${dot(5, 46)}M5 98V101L0 116` },
  '…': { w: 76, d: `${dot(0, 100)}${dot(38, 100)}${dot(76, 100)}` },
  '·': { w: 0, d: dot(0, 58) },
  '•': { w: 12, d: 'M6 50A6 6 0 1 1 6 62A6 6 0 1 1 6 50Z' },
  '/': { w: 42, l: -3, r: -3, d: 'M42 -4L0 104' },
  '\\': { w: 42, l: -3, r: -3, d: 'M0 -4L42 104' },
  '|': { w: 0, d: 'M0 -8V112' },
  '(': { w: 20, r: -3, d: 'M20 -6C-7 25 -7 81 20 112' },
  ')': { w: 20, l: -3, d: 'M0 -6C27 25 27 81 0 112' },
  '[': { w: 20, d: 'M20 -6H0V110H20' },
  ']': { w: 20, d: 'M0 -6H20V110H0' },
  '<': { w: 40, d: 'M40 28L0 56L40 84' },
  '>': { w: 40, d: 'M0 28L40 56L0 84' },
  '_': { w: 60, d: 'M0 122H60' },
  '~': { w: 54, d: 'M0 64C8 44 22 46 28 56C34 66 46 68 54 48' },
  '#': { w: 66, d: 'M25 4L13 96M55 4L43 96M4 34H66M0 68H62' },
  '%': { w: 84, d: 'M68 0L16 100M17 2A17 19 0 1 1 17 40A17 19 0 1 1 17 2ZM67 60A17 19 0 1 1 67 98A17 19 0 1 1 67 60Z' },
  '&': { w: 68, d: 'M66 100L16 38C6 25 12 0 32 0C52 0 54 24 40 34C24 46 2 52 2 74C2 91 13 100 28 100C48 100 62 84 64 62' },
  '*': { w: 40, d: 'M20 2V44M2 12.5L38 33.5M38 12.5L2 33.5' },
  '°': { w: 26, d: 'M13 0A13 13 0 1 1 13 26A13 13 0 1 1 13 0Z' },
  '@': { w: 88, d: 'M62 36V64A13 14 0 0 0 88 62C88 24 68 4 44 4A44 48 0 1 0 66 94M62 52A17 19 0 1 0 28 54A17 19 0 1 0 62 54' },
  '£': { w: 52, d: 'M49 18C44 -6 12 -4 12 24V72C12 86 8 95 0 100H52M0 54H38' },
  '$': { w: 54, d: 'M50 22C44 8 6 8 5 29C4 51 53 48 52 72C51 95 10 94 2 78M27 -4V104' },
  '→': { w: 58, d: 'M0 56H58M34 32L58 56L34 80' },
  '←': { w: 58, d: 'M58 56H0M24 32L0 56L24 80' },
  '↑': { w: 48, d: 'M24 90V22M0 46L24 22L48 46' },
  '↓': { w: 48, d: 'M24 22V90M0 66L24 90L48 66' },
  '¿': { w: 54, l: -3, r: -3, d: `M54 108A27 26 0 1 1 14 88Q27 82 27 74${dot(27, 34)}` },
  '¡': { w: 0, d: `M0 134V76${dot(0, 34)}` },
};

/** Accents over a letter, as centrelines about x = 0, standing on y = 0 and rising. */
const ACCENTS: Record<string, string> = {
  acute: 'M-7 0L9 -15',
  grave: 'M7 0L-9 -15',
  circumflex: 'M-15 0L0 -14L15 0',
  diaeresis: `${dot(-14, -5)}${dot(14, -5)}`,
  tilde: 'M-17 -2C-10 -16 -2 -12 2 -7C6 -2 12 -2 17 -12',
};

const ACCENTED: Record<string, [base: string, accent: string]> = {
  á: ['a', 'acute'], à: ['a', 'grave'], â: ['a', 'circumflex'], ä: ['a', 'diaeresis'], ã: ['a', 'tilde'],
  é: ['e', 'acute'], è: ['e', 'grave'], ê: ['e', 'circumflex'], ë: ['e', 'diaeresis'],
  í: ['ı', 'acute'], ì: ['ı', 'grave'], î: ['ı', 'circumflex'], ï: ['ı', 'diaeresis'],
  ó: ['o', 'acute'], ò: ['o', 'grave'], ô: ['o', 'circumflex'], ö: ['o', 'diaeresis'], õ: ['o', 'tilde'],
  ú: ['u', 'acute'], ù: ['u', 'grave'], û: ['u', 'circumflex'], ü: ['u', 'diaeresis'],
  ñ: ['n', 'tilde'],
  Á: ['A', 'acute'], À: ['A', 'grave'], Â: ['A', 'circumflex'], Ä: ['A', 'diaeresis'],
  É: ['E', 'acute'], È: ['E', 'grave'], Ê: ['E', 'circumflex'], Ë: ['E', 'diaeresis'],
  Ó: ['O', 'acute'], Ô: ['O', 'circumflex'], Ö: ['O', 'diaeresis'],
  Ú: ['U', 'acute'], Û: ['U', 'circumflex'], Ü: ['U', 'diaeresis'],
  Ñ: ['N', 'tilde'],
};

function accented(base: Glyph, accent: string, capital: boolean): Glyph {
  const x = base.w / 2;
  const y = capital ? -30 : 8;
  return { ...base, d: base.d + shift(ACCENTS[accent], x, y) };
}

/** Move path data by (dx, dy). The accents use only M, L, C and V. */
function shift(d: string, dx: number, dy: number): string {
  return d.replace(/([MLCV])([^MLCV]*)/g, (_, cmd: string, args: string) => {
    const n = args.trim().split(/[\s,]+/).map(Number);
    if (cmd === 'V') return `V${n[0] + dy}`;
    return cmd + n.map((v, i) => +(v + (i % 2 ? dy : dx)).toFixed(2)).join(' ');
  });
}

function build(): Record<string, Glyph> {
  const g: Record<string, Glyph> = { ...CAPITALS, ...DIGITS, ...SMALL, ...MARKS };
  g['ı'] = { w: 0, d: 'M0 36V100' };
  g['ç'] = { ...SMALL.c, d: `${SMALL.c.d}M28 100L30 112C36 116 30 128 20 124` };
  g['Ç'] = { ...CAPITALS.C, d: `${CAPITALS.C.d}M38 100L40 112C46 116 40 128 30 124` };
  for (const [ch, [base, accent]] of Object.entries(ACCENTED)) g[ch] = accented(g[base], accent, base >= 'A' && base <= 'Z');
  return g;
}

export const GLYPHS: Readonly<Record<string, Glyph>> = build();

/** The question mark's two parts, for the day they part company (the last title card, the menu). */
export const QUESTION = Object.freeze({
  hook: 'M0 26A27 26 0 1 1 40 46Q27 52 27 60',
  dot: dot(27, 100),
  /** The dot's centre: it ends up the full stop. */
  dotX: 27,
  dotY: 100,
});

/** The glyph for a character; a capital stands in for a missing small letter, and the reverse. */
export function glyphFor(ch: string): Glyph | null {
  return GLYPHS[ch] ?? GLYPHS[ch.toUpperCase()] ?? GLYPHS[ch.toLowerCase()] ?? null;
}
