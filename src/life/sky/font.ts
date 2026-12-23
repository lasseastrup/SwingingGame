/**
 * The letters of the blimp's text display: bulbs, seven rows of them, as wide as each letter needs.
 * Every glyph is its columns from left to right, bit 0 the top row.
 */

/** Drawn as rows, which is how one sees them; `#` is a bulb that is on. */
const ROWS: Readonly<Record<string, string>> = {
  A: ' ### |#   #|#   #|#####|#   #|#   #|#   #',
  B: '#### |#   #|#   #|#### |#   #|#   #|#### ',
  C: ' ### |#   #|#    |#    |#    |#   #| ### ',
  D: '#### |#   #|#   #|#   #|#   #|#   #|#### ',
  E: '#####|#    |#    |#### |#    |#    |#####',
  F: '#####|#    |#    |#### |#    |#    |#    ',
  G: ' ### |#   #|#    |# ###|#   #|#   #| ### ',
  H: '#   #|#   #|#   #|#####|#   #|#   #|#   #',
  I: '###| # | # | # | # | # |###',
  J: '    #|    #|    #|    #|#   #|#   #| ### ',
  K: '#   #|#  # |# #  |##   |# #  |#  # |#   #',
  L: '#    |#    |#    |#    |#    |#    |#####',
  M: '#   #|## ##|# # #|# # #|#   #|#   #|#   #',
  N: '#   #|##  #|## ##|# # #|#  ##|#   #|#   #',
  O: ' ### |#   #|#   #|#   #|#   #|#   #| ### ',
  P: '#### |#   #|#   #|#### |#    |#    |#    ',
  Q: ' ### |#   #|#   #|#   #|# # #|#  # | ## #',
  R: '#### |#   #|#   #|#### |# #  |#  # |#   #',
  S: ' ####|#    |#    | ### |    #|    #|#### ',
  T: '#####|  #  |  #  |  #  |  #  |  #  |  #  ',
  U: '#   #|#   #|#   #|#   #|#   #|#   #| ### ',
  V: '#   #|#   #|#   #|#   #|#   #| # # |  #  ',
  W: '#   #|#   #|#   #|# # #|# # #|## ##|#   #',
  X: '#   #|#   #| # # |  #  | # # |#   #|#   #',
  Y: '#   #|#   #| # # |  #  |  #  |  #  |  #  ',
  Z: '#####|    #|   # |  #  | #   |#    |#####',
  '0': ' ### |#   #|#  ##|# # #|##  #|#   #| ### ',
  '1': ' # |## | # | # | # | # |###',
  '2': ' ### |#   #|    #|  ## | #   |#    |#####',
  '3': ' ### |#   #|    #|  ## |    #|#   #| ### ',
  '4': '   # |  ## | # # |#  # |#####|   # |   # ',
  '5': '#####|#    |#### |    #|    #|#   #| ### ',
  '6': ' ### |#    |#    |#### |#   #|#   #| ### ',
  '7': '#####|    #|   # |  #  |  #  | #   | #   ',
  '8': ' ### |#   #|#   #| ### |#   #|#   #| ### ',
  '9': ' ### |#   #|#   #| ####|    #|    #| ### ',
  '.': '  |  |  |  |  |##|##',
  ',': '  |  |  |  |##|##| #',
  '!': '##|##|##|##|##|  |##',
  '?': ' ### |#   #|    #|  ## |  #  |     |  #  ',
  "'": '##|##| #|  |  |  |  ',
  '"': '## ##|## ##| #  #|     |     |     |     ',
  ':': '  |##|##|  |##|##|  ',
  ';': '  |##|##|  |##|##| #',
  '-': '    |    |    |####|    |    |    ',
  '+': '     |  #  |  #  |#####|  #  |  #  |     ',
  '=': '    |    |####|    |####|    |    ',
  '*': '     |# # #| ### |#####| ### |# # #|     ',
  '/': '    #|    #|   # |  #  | #   |#    |#    ',
  '%': '##  #|##  #|   # |  #  | #   |#  ##|#  ##',
  '&': ' ##  |#  # |# #  | #   |# # #|#  # | ## #',
  '(': '  #| # |#  |#  |#  | # |  #',
  ')': '#  | # |  #|  #|  #| # |#  ',
  '#': ' # # | # # |#####| # # |#####| # # | # # ',
  '<': '   #|  # | #  |#   | #  |  # |   #',
  '>': '#   | #  |  # |   #|  # | #  |#   ',
  '→': '   #   |    #  |     # |#######|     # |    #  |   #   ',
  '←': '   #   |  #    | #     |#######| #     |  #    |   #   ',
  '↑': '   #   |  ###  | # # # |#  #  #|   #   |   #   |   #   ',
  '↓': '   #   |   #   |   #   |#  #  #| # # # |  ###  |   #   ',
  '×': '     |     |#   #| # # |  #  | # # |#   #',
  '♥': ' ## ## |#######|#######|#######| ##### |  ###  |   #   ',
  '★': '   #   |   #   |#######| ##### | ##### | ## ## |#     #',
  '☺': ' ##### |#     #|# # # #|#     #|# ### #|#     #| ##### ',
  '☾': '  ###  | ###   |###    |###    |###    | ###   |  ###  ',
  // The car, arms up; and a hand, by itself.
  '☆': '#   #####   #|#  #  #  #  #|## #  #  # ##| ########### | ########### |  ## ### ##  |  ##     ##  ',
  '✋': '  # #  | # # # | # # # |## # ##|#######|###### | ##### ',
};

/** What people type that the bulbs spell another way. */
const LIKE: Readonly<Record<string, string>> = { '’': "'", '‘': "'", '“': '"', '”': '"', '–': '-', '—': '-', '…': '...', '•': '*', '\u00a0': ' ', '♡': '♥', '✶': '★', '✨': '★', '🌙': '☾', '👋': '✋', '🙌': '✋', '[': '(', ']': ')', '_': '-' };

const GLYPHS = new Map<string, Uint8Array>();
for (const [c, picture] of Object.entries(ROWS)) {
  const rows = picture.split('|');
  const width = Math.max(...rows.map((r) => r.length));
  const columns = new Uint8Array(width);
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) if (row[x] === '#') columns[x] |= 1 << y;
  });
  GLYPHS.set(c, columns);
}

/** Bulbs between two words. */
const SPACE = 3;

/** Whether the display has a letter for this. */
export function spells(c: string): boolean {
  return c === ' ' || GLYPHS.has(c);
}

/** A text in the letters the display has: capitals, no accents, straight quotes. What it cannot spell it leaves out. */
export function spelling(text: string): string {
  let s = '';
  for (const c of text.normalize('NFD')) {
    for (const d of LIKE[c] ?? c.toUpperCase()) if (spells(d)) s += d;
  }
  return s.replace(/ {2,}/g, ' ').trim();
}

/** Sets a text into `out`, one column of seven bulbs a byte; returns how many columns it takes (at most `out.length`). */
export function typeset(text: string, out: Uint8Array): number {
  let x = 0;
  out.fill(0);
  for (const c of spelling(text)) {
    if (c === ' ') {
      x += SPACE;
      continue;
    }
    const g = GLYPHS.get(c)!;
    if (x + g.length > out.length) break;
    out.set(g, x);
    x += g.length + 1;
  }
  return Math.max(0, Math.min(out.length, x - 1));
}
