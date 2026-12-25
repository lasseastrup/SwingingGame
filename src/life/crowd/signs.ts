/**
 * What people write on cards when there is a car with arms about, and the brush they write it with.
 *
 * The signs are painted once into an atlas of 8 × 8 cells: capital letters made of single strokes,
 * each a little crooked, drawn twice so the paint is thicker where the brush went over it. No font
 * file, and nobody's handwriting is that good anyway.
 */
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, type Texture } from 'three';
import { Rng } from '../../core/rng';
import { PaintedTexture, easel } from '../../render/canvases';

type Doodle = 'heart' | 'hand' | 'car' | 'star' | 'arrow' | 'moon' | 'eyes';

interface Sign {
  /** Lines, separated by |. */
  t: string;
  /** Paint. */
  c: number;
  /** Paint of the last line. */
  c2?: number;
  /** Paint of the last letter: the first pen ran out. */
  c3?: number;
  doodle?: Doodle;
  /** The brush ran out of card, or the card is upside down. */
  odd?: 'cramped' | 'upsideDown';
  /** Only makes sense once the car is known (0–1). */
  fame?: number;
}

const RED = 0xc8362f, BLUE = 0x2456a6, INK = 0x23242e, GREEN = 0x23754d, PINK = 0xc93a78, PURPLE = 0x6a3f9c, TEAL = 0x147a80;

export const SIGNS: readonly Sign[] = [
  { t: 'CAR WITH|ARMS?', c: INK, c2: RED },
  { t: 'HONK|IF ARMS', c: BLUE },
  { t: 'HIGH FIVE|HERE', c: RED, doodle: 'arrow' },
  { t: 'MY OTHER|CAR HAS|LEGS', c: INK },
  { t: 'FREE HUGS|OUT OF HUGS', c: PINK, c2: INK },
  { t: 'GIVE|ME 5', c: RED, doodle: 'hand' },
  { t: 'I MADE|A SIGN', c: PURPLE },
  { t: 'ARMS > LEGS', c: BLUE, c2: BLUE },
  { t: 'LEFT HAND|FAN CLUB', c: GREEN, doodle: 'hand' },
  { t: 'SLAP|HERE', c: INK, doodle: 'arrow' },
  { t: 'NO ARMS|NO CHARM', c: PINK },
  { t: 'MARRY MY|CAR', c: RED, doodle: 'heart' },
  { t: '5 5 5', c: BLUE, doodle: 'hand' },
  { t: 'LOOK MUM|NO HUBCAPS', c: INK },
  { t: "I CAN'T FEEL|MY HAND", c: PURPLE, c2: RED },
  { t: 'WAVE IF|YOU CAN', c: TEAL },
  { t: 'HANDS DOWN|THE BEST', c: RED },
  { t: 'PARK HERE|CAR', c: BLUE, doodle: 'arrow' },
  { t: 'ELBOW|GREASE', c: GREEN },
  { t: 'DO YOU DO|WINDOWS?', c: INK },
  { t: 'TWO THUMBS|UP', c: TEAL },
  { t: 'I QUEUED|FOR THIS', c: INK },
  { t: 'SIGN|ENVY', c: GREEN },
  { t: 'THIS|WAY UP', c: INK, doodle: 'arrow', odd: 'upsideDown' },
  { t: 'HELLO|ELBOWS', c: PINK },
  { t: 'HANDOVER|LOVES YOU', c: RED, doodle: 'heart' },
  { t: 'TOOT|TOOT', c: BLUE },
  { t: 'CAT FOR|MAYOR', c: PURPLE, doodle: 'eyes' },
  { t: 'I WAS HERE|FIRST', c: INK, c2: RED },
  { t: "PLEASE|DON'T STOP", c: TEAL },
  { t: 'GO ON|THEN', c: INK },
  { t: 'A CAR.|WITH ARMS.', c: RED, doodle: 'car' },
  { t: 'SHAKE|ON IT', c: GREEN, doodle: 'hand' },
  { t: 'I BROUGHT|SNACKS', c: PURPLE },
  { t: 'NICE|GLOVES', c: RED, doodle: 'star' },
  { t: 'NOT|A QUEUE', c: INK },
  { t: 'I RAN OUT|OF SPACE ON', c: BLUE, odd: 'cramped' },
  { t: 'UNTITLED', c: INK },
  { t: 'VERY GOOD|VEHICLE', c: TEAL, doodle: 'star' },
  { t: 'ARMS!|ARMS!|ARMS!', c: RED },
  { t: 'MOON|CALL ME', c: PURPLE, doodle: 'moon' },
  { t: 'BEEP', c: PINK, doodle: 'car' },
  { t: 'HUG THE|TRAFFIC', c: GREEN, doodle: 'heart' },
  { t: 'OTHER SIDE|PLEASE TURN', c: INK },
  { t: 'YOU ARE|DOING GREAT', c: BLUE, doodle: 'star' },
  { t: 'GRAN SAYS|HELLO', c: PINK },
  { t: 'BEST ELBOW|IN TOWN', c: TEAL },
  { t: 'AGAIN!|AGAIN!', c: RED, doodle: 'hand' },
];

/** Signs that belong to somebody in particular; nobody else holds these up. */
const OWN: readonly Sign[] = [{ t: 'CAR WITH|ARMS?', c: BLUE, c2: BLUE, c3: 0xf0503c }, { t: 'LEGS 2', c: INK }];
/** Pip's: the question mark is in a different pen. */
export const PIP_SIGN = SIGNS.length;
/** On the back of Car With Legs. */
export const LEGS_PLATE = SIGNS.length + 1;

/** Card colours, sRGB. */
export const CARDS = [0xf7f1e1, 0xfbf8f0, 0xc99f6e, 0xf3dfa6, 0xd6e8ee, 0xf4d3d6] as const;

/**
 * Letters as brush strokes in a box 4 wide and 6 high (y down). Two digits a point; strokes are
 * separated by |, `~` rounds a stroke's corners, `@` rounds it and closes it.
 */
const GLYPHS: Record<string, string> = {
  A: '06 20 46|14 34', B: '00 06|~00 30 41 32 03|~03 33 44 36 06', C: '~41 30 10 02 04 16 36 45', D: '00 06|~00 30 42 44 36 06',
  E: '40 00 06 46|03 33', F: '40 00 06|03 33', G: '~41 30 10 02 04 16 36 45 43|43 23', H: '00 06|40 46|03 43', I: '20 26',
  J: '~40 43 45 26 15 04', K: '00 06|40 03 46', L: '00 06 46', M: '06 00 23 40 46', N: '06 00 46 40', O: '@20 01 05 26 45 41',
  P: '06 00|~00 30 42 34 03', Q: '@20 01 05 26 45 41|24 46', R: '06 00|~00 30 42 33 03|23 46', S: '~41 30 10 01 12 33 45 36 16 05',
  T: '00 40|20 26', U: '~00 04 16 36 44 40', V: '00 26 40', W: '00 16 23 36 40', X: '00 46|40 06', Y: '00 23 40|23 26', Z: '00 40 06 46',
  0: '@20 01 05 26 45 41', 1: '11 20 26', 2: '~01 10 30 41 33 06|06 46', 3: '~01 20 41 23|~23 44 26 05', 4: '30 04 44|30 36',
  5: '40 00 02|~02 32 44 36 05', 6: '~30 02 05 26 45 33 04', 7: '00 40 16', 8: '@20 01 23 05 26 45 23 41', 9: '~42 23 01 20 41 45 26',
  '!': '20 24|26 26', '?': '~01 20 41 23 24|26 26', '.': '26 26', ',': '26 17', "'": '20 21', '>': '01 43 05', '-': '13 33', ':': '22 22|25 25',
};
const NARROW: Record<string, number> = { I: 2.3, 1: 3.2, '!': 2.2, '.': 2.2, ',': 2.2, "'": 2, ':': 2.2, ' ': 3 };
const advance = (ch: string) => NARROW[ch] ?? 5.4;
const textWidth = (line: string) => [...line].reduce((w, ch) => w + advance(ch), 0) - 1.4;

export const SIGN_COLUMNS = 8;
const CELL = 128;
/** The card's proportions: cells are painted this much wider and squeezed. */
const WIDE = 1.5;

/** The atlas; in Node, where nobody can read it, a blank card. */
export function signAtlas(): Texture {
  if (typeof document === 'undefined') {
    const blank = new DataTexture(new Uint8Array(4), 1, 1, RGBAFormat);
    blank.needsUpdate = true;
    return blank;
  }
  const texture = new PaintedTexture('crowd-signs', paintCards);
  texture.flipY = false;
  texture.colorSpace = SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = 4;
  texture.give(paintCards());
  return texture;
}

function paintCards(): HTMLCanvasElement {
  const g = easel(CELL * SIGN_COLUMNS, CELL * SIGN_COLUMNS);
  g.lineCap = 'round';
  g.lineJoin = 'round';
  [...SIGNS, ...OWN].forEach((sign, i) => {
    g.save();
    // Rows are counted from the bottom, as texture coordinates are.
    g.translate((i % SIGN_COLUMNS) * CELL, (SIGN_COLUMNS - 1 - Math.floor(i / SIGN_COLUMNS)) * CELL);
    g.beginPath();
    g.rect(0, 0, CELL, CELL);
    g.clip();
    g.scale(1 / WIDE, 1);
    if (sign.odd === 'upsideDown') {
      g.translate(CELL * WIDE, CELL);
      g.rotate(Math.PI);
    }
    paint(g, sign, new Rng(0x516e + i * 77));
    g.restore();
  });
  return g.canvas;
}

const css = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

function paint(g: CanvasRenderingContext2D, sign: Sign, r: Rng): void {
  const W = CELL * WIDE;
  const H = CELL;
  const lines = sign.t.split('|');
  const margin = 11;
  // The doodle has the right-hand side to itself, unless the text is long.
  const longest = Math.max(...lines.map(textWidth));
  const beside = sign.doodle !== undefined;
  const room = beside ? W * 0.68 : W;
  const u = Math.min((room - margin * 2) / longest, (H - margin * 2) / (lines.length * 7.6 - 1.6), 9.5);
  const top = (H - (lines.length * 7.6 - 1.6) * u) / 2;
  lines.forEach((line, k) => {
    g.strokeStyle = css(k === lines.length - 1 && sign.c2 !== undefined ? sign.c2 : sign.c);
    let size = u;
    let x = (room - textWidth(line) * size) / 2;
    if (sign.odd === 'cramped' && k === lines.length - 1) x = margin;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      const y = top + k * 7.6 * u + r.range(-0.25, 0.25) * u;
      if (sign.c3 !== undefined && k === lines.length - 1 && i === line.length - 1) {
        g.strokeStyle = css(sign.c3);
        letter(g, ch, x + 0.6 * size, y - 0.5 * size, size * 1.22, r);
      } else if (ch !== ' ') letter(g, ch, x, y, size, r);
      x += advance(ch) * size;
      // Oh no.
      if (sign.odd === 'cramped' && k === lines.length - 1) size *= 0.93;
    }
  });
  if (sign.doodle) doodle(g, sign.doodle, W * 0.835, H * 0.5, H * 0.3, sign, r);
}

function letter(g: CanvasRenderingContext2D, ch: string, x: number, y: number, u: number, r: Rng): void {
  const strokes = GLYPHS[ch];
  if (!strokes) return;
  g.save();
  g.translate(x + 2 * u, y + 3 * u);
  g.rotate(r.range(-0.07, 0.07));
  const k = u * r.range(0.95, 1.06);
  for (const pass of [0, 1]) {
    g.lineWidth = u * (pass ? 0.8 : 1.12);
    g.globalAlpha = pass ? 0.55 : 0.94;
    for (const stroke of strokes.split('|')) {
      const round = stroke[0] === '~' || stroke[0] === '@';
      const pts = stroke.replace(/[~@]/, '').split(' ').map((p) => [(Number(p[0]) - 2 + r.range(-0.13, 0.13)) * k, (Number(p[1]) - 3 + r.range(-0.13, 0.13)) * k]);
      brush(g, pts, round, stroke[0] === '@');
    }
  }
  g.restore();
}

function brush(g: CanvasRenderingContext2D, pts: number[][], round: boolean, closed: boolean): void {
  g.beginPath();
  if (!round) {
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    if (pts.length === 1 || (pts.length === 2 && Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]) < 2)) g.lineTo(pts[0][0] + 0.5, pts[0][1] + 0.5);
  } else {
    const n = pts.length;
    const mid = (a: number[], b: number[]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const start = closed ? mid(pts[n - 1], pts[0]) : pts[0];
    g.moveTo(start[0], start[1]);
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const m = closed ? mid(pts[i], pts[(i + 1) % n]) : i === n - 2 ? pts[n - 1] : mid(pts[i], pts[i + 1]);
      if (i > 0 || closed) g.quadraticCurveTo(pts[i][0], pts[i][1], m[0], m[1]);
      else g.lineTo(m[0], m[1]);
    }
  }
  g.stroke();
}

function doodle(g: CanvasRenderingContext2D, kind: Doodle, x: number, y: number, s: number, sign: Sign, r: Rng): void {
  g.save();
  g.translate(x, y);
  g.rotate(r.range(-0.12, 0.12));
  g.globalAlpha = 0.95;
  g.lineWidth = s * 0.17;
  const draw = (pts: number[][], round = true, closed = false) => brush(g, pts.map(([a, b]) => [a * s, b * s]), round, closed);
  if (kind === 'heart') {
    g.fillStyle = css(PINK);
    g.beginPath();
    g.moveTo(0, 0.75 * s);
    g.bezierCurveTo(-1.35 * s, -0.15 * s, -0.7 * s, -1.05 * s, 0, -0.35 * s);
    g.bezierCurveTo(0.7 * s, -1.05 * s, 1.35 * s, -0.15 * s, 0, 0.75 * s);
    g.fill();
  } else if (kind === 'hand') {
    g.strokeStyle = css(sign.c);
    g.fillStyle = css(sign.c);
    g.beginPath();
    g.ellipse(0, 0.35 * s, 0.42 * s, 0.45 * s, 0, 0, Math.PI * 2);
    g.fill();
    g.lineWidth = s * 0.27;
    for (const [a, l] of [[-0.36, 1.02], [-0.06, 1.18], [0.25, 1.05]] as const) draw([[a * 0.8, 0.1], [a * 1.6, 0.1 - l * 0.85]], false);
    draw([[0.3, 0.4], [0.75, 0.05]], false);
  } else if (kind === 'arrow') {
    g.strokeStyle = css(INK);
    draw([[0, -0.85], [0, 0.75]], false);
    draw([[-0.55, 0.2], [0, 0.85], [0.55, 0.2]], false);
  } else if (kind === 'star') {
    g.fillStyle = css(0xd9932a);
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      const q = (i % 2 ? 0.42 : 0.95) * s;
      g.lineTo(Math.cos(a) * q, Math.sin(a) * q);
    }
    g.fill();
  } else if (kind === 'moon') {
    g.fillStyle = css(0x8a8fa8);
    g.beginPath();
    g.arc(0, 0, 0.8 * s, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = css(0xf7f1e1);
    g.lineWidth = s * 0.12;
    draw([[-0.45, -0.1], [-0.28, 0.02], [-0.12, -0.1]]);
    draw([[0.12, -0.1], [0.28, 0.02], [0.45, -0.1]]);
    draw([[-0.2, 0.35], [0, 0.45], [0.2, 0.35]]);
  } else if (kind === 'eyes') {
    g.strokeStyle = css(INK);
    draw([[-0.75, 0.6], [-0.75, -0.75], [-0.3, -0.35], [0.3, -0.35], [0.75, -0.75], [0.75, 0.6]], false);
    draw([[-0.3, 0], [-0.3, 0.12]], false);
    draw([[0.3, 0], [0.3, 0.12]], false);
  } else {
    // The car, as everybody draws it.
    g.fillStyle = css(0xd9632a);
    g.beginPath();
    g.ellipse(0, 0.25 * s, 0.85 * s, 0.42 * s, 0, 0, Math.PI * 2);
    g.ellipse(0, -0.05 * s, 0.48 * s, 0.4 * s, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = css(INK);
    g.lineWidth = s * 0.13;
    draw([[-0.7, 0.1], [-1.05, -0.3], [-0.85, -0.8]]);
    draw([[0.7, 0.1], [1.05, -0.3], [0.85, -0.8]]);
    g.fillStyle = css(INK);
    for (const a of [-0.42, 0.42]) {
      g.beginPath();
      g.arc(a * s, 0.62 * s, 0.19 * s, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.restore();
}

/** Atlas column and row of a sign. */
export const signCell = (i: number): [number, number] => [i % SIGN_COLUMNS, Math.floor(i / SIGN_COLUMNS)];
