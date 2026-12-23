/**
 * The sign writer: draws the atlas (atlas.ts) with a 2D context, in a worker where there is one. A generator, so a
 * thread with frames to draw can do it a few signs at a time.
 */
import { Rng, mixSeed } from '../../core/rng';
import { ATLAS_UNITS, BIG_PATTERNS, MORE_PATTERNS, PAD, PATTERNS, SIGN_ATLAS, paintOf, type BigPattern, type Cell, type Pattern } from './atlas';
import { writeLine, writable, type Line } from './font';
import { drawIcon, type Ctx } from './icons';
import { ADVERTS, BLADES, DOORMAT, FAME_ADVERTS, FAME_POSTERS, MURALS, NEON, PLAQUES, POSTERS, SHOPS, type Advert, type Mural, type Poster, type Shop } from './jokes';

const SERIF = 'Didot, "Bodoni 72", "Playfair Display", Georgia, "Times New Roman", serif';
const SLAB = 'Rockwell, "Roboto Slab", "American Typewriter", "Bookman Old Style", Georgia, serif';
const SCRIPT = '"Snell Roundhand", "Brush Script MT", "Segoe Script", "Apple Chancery", "URW Chancery L", cursive';

export function* paintAtlas(c: Ctx, size: number): Generator<void, void> {
  const s = size / ATLAS_UNITS;
  const A = SIGN_ATLAS;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#888';
  c.fillRect(0, 0, size, size);
  /** Paint a cell: its padding takes its background, its picture is drawn in units from its corner. */
  const cell = (at: Cell, back: string, draw: (w: number, h: number) => void) => {
    c.save();
    c.setTransform(s, 0, 0, s, at.x * s, at.y * s);
    c.beginPath();
    c.rect(-PAD, -PAD, at.w + 2 * PAD, at.h + 2 * PAD);
    c.clip();
    c.fillStyle = back;
    c.fillRect(-PAD, -PAD, at.w + 2 * PAD, at.h + 2 * PAD);
    draw(at.w, at.h);
    c.restore();
  };
  for (let i = 0; i < SHOPS.length; i++) {
    const look = paintOf(i);
    cell(A.shops[i], look.back, (w, h) => shop(c, SHOPS[i], look, w, h, i));
    if (i % 3 === 2) yield;
  }
  for (const [list, cells] of [[ADVERTS, A.adverts], [FAME_ADVERTS, A.fameAdverts]] as const) {
    for (let i = 0; i < list.length; i++) {
      cell(cells[i], list[i].back, (w, h) => advert(c, list[i], w, h, i));
      yield;
    }
  }
  for (const [list, cells] of [[POSTERS, A.posters], [FAME_POSTERS, A.famePosters]] as const) {
    for (let i = 0; i < list.length; i++) {
      const p = POSTER_PAINTS[(i * 5 + (cells === A.famePosters ? 2 : 0)) % POSTER_PAINTS.length];
      cell(cells[i], p[0], (w, h) => poster(c, list[i], p, w, h));
      yield;
    }
  }
  for (let i = 0; i < BLADES.length; i++) {
    const p = BLADE_PAINTS[i % BLADE_PAINTS.length];
    cell(A.blades[i], p[0], (w, h) => {
      c.strokeStyle = p[1];
      c.lineWidth = 2.4;
      c.beginPath();
      c.arc(w / 2, h / 2, w / 2 - 3, 0, 7);
      c.stroke();
      c.save();
      c.translate(w * 0.14, h * 0.14);
      c.scale((w * 0.72) / 100, (h * 0.72) / 100);
      drawIcon(c, BLADES[i].icon, p[1], p[2], p[0]);
      c.restore();
    });
  }
  yield;
  for (const p of [...PATTERNS, ...MORE_PATTERNS]) {
    cell(A.patterns[p], '#808080', (w, h) => pattern(c, p, w, h));
    yield;
  }
  for (let i = 0; i < NEON.length; i++) {
    cell(A.neon[i], '#15162a', (w, h) => tube(c, NEON[i], w, h, TUBES[i % TUBES.length], TUBES[(i * 3 + 2) % TUBES.length]));
    yield;
  }
  for (let i = 0; i < MURALS.length; i++) {
    cell(A.murals[i], '#e9d9bd', (w, h) => mural(c, MURALS[i], w, h, false));
    yield;
  }
  for (let i = 0; i < A.fameMurals.length; i++) {
    cell(A.fameMurals[i], '#e9d9bd', (w, h) => mural(c, MURALS[i], w, h, true));
    yield;
  }
  for (const p of BIG_PATTERNS) {
    cell(A.big[p], '#808080', (w, h) => bigPattern(c, p, w, h));
    yield;
  }
  for (let i = 0; i < PLAQUES.length; i++) {
    cell(A.plaques[i], '#cfc6b4', (w, h) => plaque(c, PLAQUES[i], w, h));
    yield;
  }
}

const TUBES = ['#ff5f9a', '#4fe3e0', '#7dffb0', '#ff6f52', '#b48cff', '#ffe9c4'];
const POSTER_PAINTS = [
  ['#f4e7cc', '#8c2733', '#1f7a78'], ['#1f5f66', '#fdf0d8', '#ef8a78'], ['#f0b7ad', '#3a2350', '#ffffff'], ['#24305e', '#f7e6c6', '#ef6f5e'],
  ['#dfe8dc', '#22422f', '#d2574c'], ['#b8433b', '#fff0da', '#f2c879'],
] as const;
const BLADE_PAINTS = [
  ['#1c4f52', '#fdf0d8', '#ef8a78'], ['#f7ead0', '#7c2430', '#2f8a85'], ['#22315f', '#fdf0d8', '#e8aa8c'], ['#7c2430', '#fdf0d8', '#e9bd85'],
  ['#e4ecdc', '#24513a', '#d2574c'],
] as const;

// ------------------------------------------------------------------------------------------------ lettering

/** Strokes of the city's alphabet, their left at x, baseline at y, capitals `size` high; `squeeze` narrows them. */
export function letter(c: Ctx, line: Line, x: number, y: number, size: number, weight: number, squeeze = 1): void {
  const k = size / 10;
  c.beginPath();
  for (const s of line.strokes) s.forEach(([a, b], i) => (i ? c.lineTo : c.moveTo).call(c, x + a * k * squeeze, y - b * k));
  c.lineWidth = weight * k * (0.5 + 0.5 * squeeze);
  c.stroke();
}

/** Text in the city's alphabet within a box, on one line or two, as big as fits. Calls `put` for each line. */
function fit(text: string, w: number, h: number, weight: number, most: number, put: (line: Line, x: number, y: number, size: number, squeeze: number) => void): void {
  let best: { size: number; squeeze: number; lines: Line[] } | null = null;
  for (const lines of splits(text)) {
    const set = lines.map((t) => writeLine(t, weight));
    const wide = Math.max(...set.map((l) => l.width));
    const tall = (h / (set.length * (10 + weight) + (set.length - 1) * 2.2)) * 10;
    for (const squeeze of [0.88, 0.76, 0.66]) {
      const size = Math.min(most, tall, (w / (wide * squeeze)) * 10);
      if (!best || size > best.size * 1.12) best = { size, squeeze, lines: set };
    }
  }
  if (!best) return;
  const { size, squeeze, lines } = best;
  const step = (size * (12.2 + weight)) / 10;
  const top = (h - step * (lines.length - 1) - size) / 2 + size;
  lines.forEach((l, i) => put(l, (w - (l.width * size * squeeze) / 10) / 2, top + i * step, size, squeeze));
}

/** A text whole, and in two near its middle. */
function splits(text: string): string[][] {
  const out = [[text]];
  const words = text.split(' ');
  let cut = -1, off = Infinity;
  for (let i = 1; i < words.length; i++) {
    const d = Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length);
    if (d < off) [cut, off] = [i, d];
  }
  if (cut > 0) out.push([words.slice(0, cut).join(' '), words.slice(cut).join(' ')]);
  return out;
}

/** Text in one of the device's typefaces, centred at x and squeezed to at most `w` wide. Its size is an em. */
function type(c: Ctx, text: string, font: string, size: number, x: number, y: number, w: number): void {
  c.font = `${font.startsWith('i ') ? 'italic 700' : '700'} ${size}px ${font.replace(/^i /, '')}`;
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  const k = Math.min(1, w / Math.max(1, c.measureText(text).width));
  c.save();
  c.translate(x, y);
  c.scale(k, 1);
  c.fillText(text, 0, 0);
  c.restore();
}

const small = (t: string) => t.toLowerCase().replace(/(^|[\s(-])([a-z])/g, (_, a, b) => a + b.toUpperCase());

/** A neon tube along the current path of strokes: its halo, its colour, its hot middle. */
function glowing(c: Ctx, draw: (weight: number) => void, colour: string, weight: number): void {
  c.save();
  c.strokeStyle = colour;
  for (const [k, a] of [[7, 0.07], [4.6, 0.11], [2.9, 0.2]]) {
    c.globalAlpha = a;
    draw(weight * k);
  }
  c.globalAlpha = 1;
  draw(weight * 1.35);
  c.strokeStyle = '#ffffff';
  c.globalAlpha = 0.72;
  draw(weight * 0.55);
  c.restore();
}

// ------------------------------------------------------------------------------------------------ shops

function shop(c: Ctx, s: Shop, p: { back: string; ink: string; spot: string }, w: number, h: number, i: number): void {
  c.lineCap = c.lineJoin = 'round';
  const top = s.line ? h * 0.6 : h;
  if (s.manner === 'stripe') {
    c.fillStyle = p.spot;
    for (let x = -PAD - 10; x < w + PAD; x += 20) {
      c.beginPath();
      c.moveTo(x, h + PAD);
      c.lineTo(x + 10, h + PAD);
      c.lineTo(x + 22, -PAD);
      c.lineTo(x + 12, -PAD);
      c.fill();
    }
    c.fillStyle = p.back;
    c.beginPath();
    c.ellipse(w / 2, h / 2, w * 0.45, h * 0.62, 0, 0, 7);
    c.fill();
  } else if (s.manner !== 'neon' && s.manner !== 'stencil') {
    c.strokeStyle = s.manner === 'cream' ? p.ink : p.spot;
    c.globalAlpha = 0.75;
    c.lineWidth = 0.9;
    c.strokeRect(1.4, 1.4, w - 2.8, h - 2.8);
    c.globalAlpha = 1;
  }
  if (s.trick === 'blank') {
    c.save();
    c.setLineDash([4, 3]);
    c.strokeStyle = p.ink;
    c.lineWidth = 1;
    c.strokeRect(w * 0.12, h * 0.2, w * 0.76, h * 0.6);
    c.restore();
    c.strokeStyle = p.ink;
    fit('YOUR NAME HERE', w * 0.6, h * 0.4, 1.3, 11, (l, x, y, z, q) => letter(c, l, x + w * 0.2, y + h * 0.3, z, 1.3, q));
    return;
  }
  c.save();
  if (s.trick === 'flip') {
    c.translate(w, h);
    c.rotate(Math.PI);
  } else if (s.trick === 'crooked') {
    c.translate(w / 2, h / 2);
    c.rotate(0.045);
    c.translate(-w / 2, -h / 2);
  }
  const room = w * (s.manner === 'stripe' ? 0.74 : 0.92), left = (w - room) / 2;
  const name = (weight: number, dress: (put: (dx: number, dy: number, k: number) => void) => void, most = 30) => {
    if (s.trick === 'cut') {
      // The sign writer started too big.
      const l = writeLine(s.name, weight), z = h * 0.5;
      dress((dx, dy, k) => letter(c, l, 6 + dx, h / 2 + z / 2 + dy, z, weight * k, 0.8));
      return;
    }
    fit(s.name, room, top * 0.92, weight, most, (l, x, y, z, q) => dress((dx, dy, k) => letter(c, l, x + left + dx * z, y + (s.line ? 1.2 : top * 0.04) + dy * z, z, weight * k, q)));
  };
  const under = (colour: string, weight = 1.4) => {
    if (!s.line) return;
    c.strokeStyle = colour;
    fit(s.line, room * 0.94, h * 0.27, weight, 8.2, (l, x, y, z, q) => letter(c, l, x + left + room * 0.03, y + h * 0.665, z, weight, q));
  };
  switch (s.manner) {
    case 'neon':
      name(1.0, (put) => glowing(c, (k) => put(0, 0, k), p.ink, 1), 21);
      if (s.line) fit(s.line, room * 0.9, h * 0.26, 1.0, 7.6, (l, x, y, z, q) => glowing(c, (k) => letter(c, l, x + left + room * 0.05, y + h * 0.67, z, k, q), p.spot, 1.0));
      break;
    case 'gilt':
    case 'slab':
    case 'script': {
      const face = s.manner === 'gilt' ? SERIF : s.manner === 'slab' ? SLAB : `i ${SCRIPT}`;
      const text = s.manner === 'script' ? small(s.name) : s.name;
      const long = text.length > 17 && !s.line;
      const lines = long ? splits(text)[1] ?? [text] : [text];
      const em = (s.line ? 21 : long ? 17.5 : 27) * (s.manner === 'script' ? 1.12 : 1);
      lines.forEach((t, k) => {
        const y = s.line ? h * 0.52 : long ? h * (0.44 + 0.42 * k) : h * 0.74;
        c.fillStyle = 'rgba(0,0,0,0.38)';
        if (s.manner !== 'script') type(c, t, face, em, w / 2 + 0.9, y + 1.1, room);
        c.fillStyle = p.ink;
        type(c, t, face, em, w / 2, y, room);
      });
      under(s.manner === 'gilt' ? p.spot : p.ink, 1.3);
      break;
    }
    case 'round':
      name(2.5, (put) => {
        c.strokeStyle = p.spot;
        put(0.05, 0.09, 1.55);
        put(0, 0, 1.55);
        c.strokeStyle = p.ink;
        put(0, 0, 1);
      });
      under(p.ink, 1.3);
      break;
    case 'stencil':
      c.lineCap = 'butt';
      c.lineJoin = 'bevel';
      c.strokeStyle = p.ink;
      name(2.1, (put) => put(0, 0, 1));
      // Rust and wear.
      under(p.ink, 1.5);
      for (let k = 0; k < 40; k++) {
        const r = new Rng(mixSeed(i, k + 90));
        c.globalAlpha = 0.16;
        c.fillStyle = p.back;
        c.fillRect(r.range(0, w), r.range(0, h), r.range(1, 6), r.range(0.4, 1.4));
      }
      c.globalAlpha = 1;
      break;
    default:
      if (s.trick === 'blur') {
        // An optician's sign, as his customers see it.
        c.strokeStyle = p.ink;
        for (let k = 0; k < 14; k++) {
          c.globalAlpha = 0.11;
          const a = k * 2.4, r = 1.1 * Math.sqrt(k);
          name(1.8, (put) => put((Math.cos(a) * r) / 24, (Math.sin(a) * r) / 24, 1));
        }
        c.globalAlpha = 1;
        break;
      }
      name(s.manner === 'cream' ? 1.55 : 1.9, (put) => {
        if (s.manner !== 'cream') {
          c.strokeStyle = 'rgba(0,0,0,0.42)';
          put(0.05, 0.08, 1);
        }
        c.strokeStyle = p.ink;
        put(0, 0, 1);
      });
      under(p.ink);
  }
  c.restore();
}

function tube(c: Ctx, text: string, w: number, h: number, ink: string, spot: string): void {
  c.lineCap = c.lineJoin = 'round';
  glowing(c, (k) => {
    c.lineWidth = k;
    c.beginPath();
    c.roundRect?.(3.6, 3.6, w - 7.2, h - 7.2, 7);
    c.stroke();
  }, spot, 0.95);
  const n = text.length;
  const step = Math.min((h - 18) / n, 34), size = Math.min(step * 0.7, 23);
  const y0 = (h - step * n) / 2;
  [...text].forEach((ch, i) => {
    const l = writeLine(ch, 1.1);
    const wide = (l.width * size) / 10, q = Math.min(1, (w - 17) / wide);
    glowing(c, (k) => letter(c, l, (w - wide * q) / 2, y0 + i * step + (step + size) / 2, size, k, q), ink, 1.15);
  });
}

// ------------------------------------------------------------------------------------------------ posters, billboards

/** A big line: the alphabet at a heavy weight with a shadow under it. */
function headline(c: Ctx, lines: readonly string[], x: number, y: number, w: number, h: number, ink: string, shade: string | null, weight = 2.1): void {
  const set = lines.map((t) => writeLine(t, weight));
  const wide = Math.max(...set.map((l) => l.width));
  const tall = (h / (set.length * 10 + (set.length - 1) * 4.2 + weight)) * 10;
  let squeeze = 0.9, size = Math.min(tall, (w / (wide * squeeze)) * 10);
  for (const q of [0.8, 0.7]) {
    const z = Math.min(tall, (w / (wide * q)) * 10);
    if (z > size * 1.08) [squeeze, size] = [q, z];
  }
  const step = size * 1.42, y0 = y + (h - step * (set.length - 1) - size) / 2 + size;
  c.lineCap = c.lineJoin = 'round';
  set.forEach((l, i) => {
    const at = x + (w - (l.width * size * squeeze) / 10) / 2;
    if (shade) {
      c.strokeStyle = shade;
      letter(c, l, at + size * 0.05, y0 + i * step + size * 0.075, size, weight, squeeze);
    }
    c.strokeStyle = ink;
    letter(c, l, at, y0 + i * step, size, weight, squeeze);
  });
}

function advert(c: Ctx, a: Advert, w: number, h: number, i: number): void {
  // Something behind it: a sunburst, a big circle, a slab of the spot colour.
  c.save();
  c.globalAlpha = 0.3;
  c.fillStyle = a.spot;
  if (i % 3 === 0) {
    for (let k = 0; k < 12; k++) {
      const t = (k / 12) * Math.PI * 2, e = 0.13;
      c.beginPath();
      c.moveTo(w * 0.78, h * 0.55);
      c.lineTo(w * 0.78 + Math.cos(t - e) * 400, h * 0.55 + Math.sin(t - e) * 400);
      c.lineTo(w * 0.78 + Math.cos(t + e) * 400, h * 0.55 + Math.sin(t + e) * 400);
      c.fill();
    }
  } else if (i % 3 === 1) {
    c.beginPath();
    c.arc(w * 0.8, h * 0.56, h * 0.62, 0, 7);
    c.fill();
  } else {
    c.beginPath();
    c.moveTo(-9, h + 9);
    c.lineTo(-9, h * 0.72);
    c.lineTo(w + 9, h * 0.5);
    c.lineTo(w + 9, h + 9);
    c.fill();
  }
  c.restore();
  const textW = a.icon ? w * 0.6 : w * 0.92;
  headline(c, a.head, a.icon ? w * 0.03 : w * 0.04, h * (a.small ? 0.05 : 0.08), textW, h * (a.small ? 0.66 : 0.84), a.ink, 'rgba(0,0,0,0.16)', a.head.join('').length < 9 ? 2.5 : 2.0);
  if (a.small) headline(c, [a.small], a.icon ? w * 0.04 : w * 0.12, h * 0.76, a.icon ? w * 0.58 : w * 0.76, h * 0.13, a.ink, null, 1.5);
  if (a.icon) {
    c.save();
    c.translate(w * 0.64, h * 0.12);
    c.scale((h * 0.76) / 100, (h * 0.76) / 100);
    drawIcon(c, a.icon, a.ink, a.spot === a.back ? '#ffffff' : a.spot, a.back === '#ece6d8' ? '#ffffff' : lighten(a.back));
    c.restore();
  }
}

/** Something light enough for a glove or a cow, tinged with the paper it is on. */
function lighten(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.round(v + (255 - v) * 0.86);
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

function poster(c: Ctx, p: Poster, look: readonly [string, string, string], w: number, h: number): void {
  c.strokeStyle = look[1];
  c.lineWidth = 1.4;
  c.strokeRect(3, 3, w - 6, h - 6);
  const top = p.icon ? h * 0.42 : 0;
  if (p.icon) {
    c.save();
    c.translate(w * 0.28, h * 0.055);
    c.scale((w * 0.44) / 100, (w * 0.44) / 100);
    drawIcon(c, p.icon, look[1], look[2], '#fffaf0');
    c.restore();
  }
  const n = p.lines.length, step = (h - top - 12) / n;
  p.lines.forEach((t, i) => headline(c, [t], w * 0.08, top + 5 + i * step, w * 0.84, step * 0.78, i % 2 === 0 || p.icon ? look[1] : look[2] === '#ffffff' ? look[1] : look[2], null, 1.9));
}

// ------------------------------------------------------------------------------------------------ patterns

function pattern(c: Ctx, name: Pattern, w: number, h: number): void {
  const P = PAD, X = w + 2 * P, Y = h + 2 * P;
  const all = (colour: string) => {
    c.fillStyle = colour;
    c.fillRect(-P, -P, X, Y);
  };
  const bars = (n: number, colour: string, share: number, upright: boolean) => {
    c.fillStyle = colour;
    for (let i = 0; i < n; i++) {
      if (upright) c.fillRect((i / n) * w + ((1 - share) * w) / n / 2, -P, (share * w) / n, Y);
      else c.fillRect(-P, (i / n) * h + ((1 - share) * h) / n / 2, X, (share * h) / n);
    }
  };
  switch (name) {
    case 'slats':
      all('#5b5b5b');
      bars(8, '#ffffff', 0.62, true);
      c.fillStyle = '#ffffff';
      c.fillRect(-P, -P, X, P + h * 0.1);
      break;
    case 'grille':
      all('#4a4a4a');
      bars(9, '#f2f2f2', 0.5, false);
      c.strokeStyle = '#ffffff';
      c.lineWidth = 5;
      c.strokeRect(1, 1, w - 2, h - 2);
      break;
    case 'planks':
      all('#5f5f5f');
      for (let i = 0; i < 6; i++) {
        c.fillStyle = ['#ffffff', '#dedede', '#efefef', '#d2d2d2', '#f8f8f8', '#e2e2e2'][i];
        c.fillRect(-P, (i / 6) * h + 0.8, X, h / 6 - 1.6);
      }
      break;
    case 'ladder':
      all('#3f3f3f');
      bars(8, '#ffffff', 0.46, false);
      c.fillStyle = '#ffffff';
      c.fillRect(-P, -P, P + w * 0.1, Y);
      c.fillRect(w * 0.9, -P, w * 0.1 + P, Y);
      break;
    case 'lattice':
      all('#5c5c5c');
      c.strokeStyle = '#ffffff';
      c.lineWidth = 3.4;
      for (let i = -6; i < 12; i++) {
        c.beginPath();
        c.moveTo((i * w) / 6, -P);
        c.lineTo((i * w) / 6 + Y, h + P);
        c.moveTo((i * w) / 6, h + P);
        c.lineTo((i * w) / 6 + Y, -P);
        c.stroke();
      }
      c.lineWidth = 7;
      c.strokeRect(0, 0, w, h);
      break;
    case 'dentil':
      all('#ffffff');
      c.fillStyle = '#6a6a6a';
      for (let i = 0; i < 6; i++) c.fillRect((i / 6) * w, h * 0.42, w / 12, h * 0.58 + P);
      c.fillStyle = '#b4b4b4';
      c.fillRect(-P, h * 0.32, X, h * 0.1);
      break;
    case 'solar':
      all('#e8ecf0');
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 4; j++) {
          c.fillStyle = (i + j) % 2 ? '#1f3f7a' : '#234a8c';
          c.fillRect((i / 4) * w + 0.8, (j / 4) * h + 0.8, w / 4 - 1.6, h / 4 - 1.6);
        }
      break;
    case 'chess':
      for (let i = 0; i < 8; i++)
        for (let j = 0; j < 8; j++) {
          c.fillStyle = (i + j) % 2 ? '#3b2a22' : '#f2e3c4';
          c.fillRect((i / 8) * w, (j / 8) * h, w / 8 + 0.4, h / 8 + 0.4);
        }
      break;
    case 'container':
      all('#ffffff');
      bars(16, '#b9b9b9', 0.42, true);
      c.fillStyle = '#d8d8d8';
      c.fillRect(-P, -P, X, P + 5);
      c.fillRect(-P, h - 5, X, 5 + P);
      break;
    case 'crate':
      all('#8a6a48');
      for (let i = 0; i < 5; i++) {
        c.fillStyle = i % 2 ? '#c99a66' : '#d6a975';
        c.fillRect(-P, (i / 5) * h + 1, X, h / 5 - 2);
      }
      c.strokeStyle = '#a87c50';
      c.lineWidth = 8;
      c.strokeRect(3, 3, w - 6, h - 6);
      c.beginPath();
      c.moveTo(4, h - 4);
      c.lineTo(w - 4, 4);
      c.stroke();
      break;
    case 'hatch':
      all('#d9b64a');
      c.fillStyle = '#2b2b2f';
      for (let i = -4; i < 8; i++) {
        c.beginPath();
        c.moveTo(i * 15, h + P);
        c.lineTo(i * 15 + 7.5, h + P);
        c.lineTo(i * 15 + 7.5 + Y, -P);
        c.lineTo(i * 15 + Y, -P);
        c.fill();
      }
      break;
    case 'shingle':
      all('#8a8a8a');
      for (let j = 0; j < 6; j++)
        for (let i = -1; i < 7; i++) {
          c.fillStyle = ['#ffffff', '#e4e4e4', '#d4d4d4', '#f0f0f0'][(i * 3 + j * 5 + 8) % 4];
          c.fillRect(((i + (j % 2) * 0.5) / 6) * w + 0.6, (j / 6) * h + 0.6, w / 6 - 1.2, h / 6 - 1.2);
        }
      break;
    case 'brick':
      // Two metres of wall: eleven courses, and a few bricks that came from another batch.
      all('#a8a29a');
      for (let j = 0; j < 10; j++)
        for (let i = -1; i < 5; i++) {
          const k = (i * 7 + j * 11 + 20) % 13;
          c.fillStyle = k === 0 ? '#d0c4bc' : k === 5 ? '#ffffff' : ['#f2f2f2', '#e6e2de', '#ece6e2', '#dcd6d2'][k % 4];
          c.fillRect(((i + (j % 2) * 0.5) / 4) * w + 0.5, (j / 10) * h + 0.5, w / 4 - 1, h / 10 - 1);
        }
      break;
    case 'stone':
      all('#a59f96');
      for (let j = 0; j < 4; j++)
        for (let i = -1; i < 3; i++) {
          c.fillStyle = ['#ffffff', '#ece8e2', '#f6f3ee', '#e4dfd8'][(i * 3 + j * 5 + 8) % 4];
          c.fillRect(((i + (j % 2) * 0.5) / 2) * w + 0.7, (j / 4) * h + 0.7, w / 2 - 1.4, h / 4 - 1.4);
        }
      break;
    case 'picket': {
      // White boards with pointed tops; what is between them is the lawn behind.
      all('#5f7d48');
      c.fillStyle = '#d9d6cc';
      c.fillRect(-P, h * 0.34, X, h * 0.1);
      c.fillRect(-P, h * 0.74, X, h * 0.1);
      c.fillStyle = '#ffffff';
      for (let i = 0; i < 6; i++) {
        const x = ((i + 0.16) / 6) * w, b = (w / 6) * 0.68;
        c.beginPath();
        c.moveTo(x, h + P);
        c.lineTo(x, h * 0.16);
        c.lineTo(x + b / 2, h * 0.04);
        c.lineTo(x + b, h * 0.16);
        c.lineTo(x + b, h + P);
        c.fill();
      }
      break;
    }
    case 'mat':
      all('#7a5236');
      c.strokeStyle = '#a87848';
      c.lineWidth = 2.5;
      c.strokeRect(4, 4, w - 8, h - 8);
      headline(c, [...DOORMAT], w * 0.13, h * 0.16, w * 0.74, h * 0.68, '#f4dfb8', null, 2.2);
      break;
    case 'door':
    case 'doorShed':
      all('#ffffff');
      if (name === 'doorShed') {
        bars(5, '#d6d6d6', 0.9, true);
        c.fillStyle = '#f4f4f4';
        c.fillRect(-P, h * 0.12, X, h * 0.09);
        c.fillRect(-P, h * 0.76, X, h * 0.09);
      } else {
        for (const [x, y, a, b] of [[0.13, 0.08, 0.32, 0.36], [0.55, 0.08, 0.32, 0.36], [0.13, 0.54, 0.32, 0.38], [0.55, 0.54, 0.32, 0.38]]) {
          c.fillStyle = '#8f8f8f';
          c.fillRect(x * w, y * h, a * w, b * h);
          c.fillStyle = '#dcdcdc';
          c.fillRect(x * w + 2, y * h + 2, a * w - 3, b * h - 3);
        }
      }
      c.fillStyle = '#caa24a';
      c.beginPath();
      c.arc(w * 0.92, h * 0.52, 2.6, 0, 7);
      c.fill();
      break;
    case 'doorGlass':
      all('#ffffff');
      for (const x of [0.09, 0.53]) {
        const g = c.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, '#6f8a94');
        g.addColorStop(1, '#33424c');
        c.fillStyle = g;
        c.fillRect(x * w, h * 0.06, w * 0.38, h * 0.82);
      }
      c.fillStyle = '#c9a24c';
      c.fillRect(w * 0.455, h * 0.36, 2, h * 0.24);
      c.fillRect(w * 0.515, h * 0.36, 2, h * 0.24);
      break;
    case 'hopscotch':
      all('#8f8a86');
      c.strokeStyle = '#ffffff';
      c.lineWidth = 2;
      c.strokeRect(w * 0.35, h * 0.72, w * 0.3, h * 0.2);
      c.strokeRect(w * 0.18, h * 0.5, w * 0.32, h * 0.22);
      c.strokeRect(w * 0.5, h * 0.5, w * 0.32, h * 0.22);
      c.strokeRect(w * 0.35, h * 0.3, w * 0.3, h * 0.2);
      c.beginPath();
      c.arc(w * 0.5, h * 0.3, w * 0.22, Math.PI, 0);
      c.stroke();
      break;
    case 'skylight': {
      all('#e9eef0');
      const g = c.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#9cc7d6');
      g.addColorStop(1, '#4a7f97');
      c.fillStyle = g;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) c.fillRect((i / 3) * w + 2, (j / 2) * h + 2, w / 3 - 4, h / 2 - 4);
      break;
    }
    case 'deck':
      all('#6e5138');
      for (let i = 0; i < 8; i++) {
        c.fillStyle = ['#b98a5e', '#a97b52', '#c4966a', '#b08258'][i % 4];
        c.fillRect((i / 8) * w + 0.5, -P, w / 8 - 1, Y);
      }
      break;
    case 'quilt':
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 4; j++) {
          c.fillStyle = ['#e2705f', '#f4e4c6', '#3b8f8a', '#e9a9b0', '#5b7fb8'][(i * 2 + j * 3) % 5];
          c.fillRect((i / 4) * w - (i ? 0 : P), (j / 4) * h - (j ? 0 : P), w / 4 + P, h / 4 + P);
        }
      break;
    case 'shirt':
      all('#ffffff');
      c.fillStyle = '#d0d0d0';
      c.fillRect(w * 0.48, 0, 2, h);
      for (let i = 0; i < 4; i++) c.fillRect(w * 0.46, h * (0.2 + i * 0.2), 5, 3);
      break;
    case 'number':
      all('#1f2a5a');
      c.strokeStyle = '#fdf0d8';
      c.lineWidth = 2;
      c.strokeRect(3, 3, w - 6, h - 6);
      headline(c, ['42'], w * 0.14, h * 0.16, w * 0.72, h * 0.68, '#fdf0d8', null, 2);
      break;
    case 'poolTiles':
      all('#7fd0dc');
      for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) if ((i * 5 + j * 3) % 4 === 0) {
        c.fillStyle = '#a6e4ea';
        c.fillRect((i / 6) * w, (j / 6) * h, w / 6, h / 6);
      }
      break;
    case 'gauge':
      all('#d9d4c6');
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.arc(w / 2, h / 2, w * 0.4, 0, 7);
      c.fill();
      c.strokeStyle = '#33383c';
      c.lineWidth = 3;
      c.stroke();
      c.strokeStyle = '#c23b3b';
      c.beginPath();
      c.moveTo(w / 2, h / 2);
      c.lineTo(w * 0.72, h * 0.3);
      c.stroke();
      break;
    case 'books':
      all('#4a3426');
      for (let j = 0; j < 3; j++) {
        let x = 1;
        const r = new Rng(77 + j);
        while (x < w - 4) {
          const b = r.range(3, 6), t = r.range(0.62, 0.92);
          c.fillStyle = r.pick(['#c4544a', '#2f7f7a', '#e2c08a', '#3f5f98', '#7a4a80', '#e9e0cc']);
          c.fillRect(x, (j / 3) * h + (h / 3) * (1 - t), b, (h / 3) * t - 2);
          x += b + 0.6;
        }
      }
      break;
  }
}

/** Bronze on stone, polished by nobody. */
function plaque(c: Ctx, p: (typeof PLAQUES)[number], w: number, h: number): void {
  c.fillStyle = '#4d3b26';
  c.fillRect(2, 2, w - 4, h - 4);
  c.fillStyle = '#6f5636';
  c.fillRect(3.5, 3.5, w - 7, h - 7);
  c.strokeStyle = '#caa468';
  c.lineWidth = 1;
  c.strokeRect(6, 6, w - 12, h - 12);
  headline(c, [p.head], w * 0.09, h * 0.16, w * 0.82, h * 0.46, '#f3dca6', null, 1.8);
  headline(c, [p.small], w * 0.09, h * 0.68, w * 0.82, h * 0.16, '#e2c488', null, 1.5);
}

function bigPattern(c: Ctx, name: BigPattern, w: number, h: number): void {
  const P = PAD;
  const all = (colour: string) => {
    c.fillStyle = colour;
    c.fillRect(-P, -P, w + 2 * P, h + 2 * P);
  };
  const ring = (r: number, width: number, colour: string) => {
    c.strokeStyle = colour;
    c.lineWidth = width;
    c.beginPath();
    c.arc(w / 2, h / 2, r, 0, 7);
    c.stroke();
  };
  c.lineCap = 'butt';
  switch (name) {
    case 'helipad':
      all('#3f6f73');
      ring(w * 0.42, 5, '#f7efdc');
      ring(w * 0.47, 2.5, '#d2574c');
      c.strokeStyle = '#f7efdc';
      c.lineWidth = 9;
      c.beginPath();
      c.moveTo(w * 0.36, h * 0.28);
      c.lineTo(w * 0.36, h * 0.72);
      c.moveTo(w * 0.64, h * 0.28);
      c.lineTo(w * 0.64, h * 0.72);
      c.moveTo(w * 0.36, h * 0.5);
      c.lineTo(w * 0.64, h * 0.5);
      c.stroke();
      break;
    case 'court':
      all('#b5604e');
      c.fillStyle = '#3d7f86';
      c.fillRect(w * 0.08, h * 0.06, w * 0.84, h * 0.88);
      c.strokeStyle = '#f7efdc';
      c.lineWidth = 2;
      c.strokeRect(w * 0.12, h * 0.1, w * 0.76, h * 0.8);
      c.beginPath();
      c.moveTo(w * 0.12, h * 0.5);
      c.lineTo(w * 0.88, h * 0.5);
      c.stroke();
      ring(w * 0.12, 2, '#f7efdc');
      c.strokeRect(w * 0.36, h * 0.1, w * 0.28, h * 0.22);
      c.strokeRect(w * 0.36, h * 0.68, w * 0.28, h * 0.22);
      break;
    case 'target':
      all('#e9dcc2');
      for (const [r, k] of [[0.46, '#b5323c'], [0.36, '#f7efdc'], [0.26, '#b5323c'], [0.16, '#f7efdc'], [0.07, '#b5323c']] as const) {
        c.fillStyle = k;
        c.beginPath();
        c.arc(w / 2, h / 2, w * r, 0, 7);
        c.fill();
      }
      break;
    case 'green':
      all('#4f8f4a');
      for (let i = 0; i < 8; i++) {
        c.fillStyle = i % 2 ? '#5a9c52' : '#4f8f4a';
        c.fillRect((i / 8) * w - (i ? 0 : P), -P, w / 8 + P, h + 2 * P);
      }
      c.fillStyle = '#24331f';
      c.beginPath();
      c.arc(w * 0.68, h * 0.34, 2.6, 0, 7);
      c.fill();
      break;
  }
}

// ------------------------------------------------------------------------------------------------ murals

/** Whole walls: flat shapes a size bigger than anything needs to be. `fame`: the same wall, repainted. */
function mural(c: Ctx, name: Mural, w: number, h: number, fame: boolean): void {
  const P = PAD;
  const all = (colour: string) => {
    c.fillStyle = colour;
    c.fillRect(-P, -P, w + 2 * P, h + 2 * P);
  };
  const icon = (k: Parameters<typeof drawIcon>[1], x: number, y: number, size: number, ink: string, spot: string, paper: string) => {
    c.save();
    c.translate(x - size / 2, y - size / 2);
    c.scale(size / 100, size / 100);
    drawIcon(c, k, ink, spot, paper);
    c.restore();
  };
  const blob = (x: number, y: number, r: number, colour: string) => {
    c.fillStyle = colour;
    c.beginPath();
    c.arc(x, y, r, 0, 7);
    c.fill();
  };
  c.lineCap = c.lineJoin = 'round';
  switch (name) {
    case 'hands':
      // Two hands, one from each side; later it is clear whose they are.
      all('#f0b9a8');
      blob(w * 0.5, h * 0.46, h * 0.34, '#f8e3c6');
      blob(w * 0.5, h * 0.46, h * 0.24, '#e86f5f');
      for (const s of [-1, 1]) {
        c.strokeStyle = '#1f6f74';
        c.lineWidth = 26;
        c.beginPath();
        c.moveTo(w * 0.5 + s * w * 0.6, h * 0.98);
        c.quadraticCurveTo(w * 0.5 + s * w * 0.46, h * 0.5, w * 0.5 + s * w * 0.27, h * 0.5);
        c.stroke();
        c.save();
        c.translate(w * 0.5 + s * w * 0.2, h * 0.48);
        c.scale(s, 1);
        c.rotate(-Math.PI / 2);
        c.translate(-32, -46);
        c.scale(0.68, 0.68);
        drawIcon(c, 'glove', '#fff6e4', '#1f6f74', '#f0b9a8');
        c.restore();
      }
      if (fame) icon('carArms', w * 0.5, h * 0.44, h * 0.4, '#24305e', '#f6a43a', '#fff6e4');
      break;
    case 'whale':
      all('#2f7f8a');
      for (let i = 0; i < 4; i++) {
        c.strokeStyle = i % 2 ? '#3f97a0' : '#4fa9ad';
        c.lineWidth = 9;
        c.beginPath();
        for (let x = -10; x <= w + 10; x += 10) c.lineTo(x, h * (0.7 + i * 0.1) + Math.sin(x / 19 + i * 2) * 6);
        c.stroke();
      }
      c.fillStyle = '#17324f';
      c.beginPath();
      c.moveTo(w * 0.12, h * 0.5);
      c.bezierCurveTo(w * 0.14, h * 0.12, w * 0.62, h * 0.14, w * 0.74, h * 0.46);
      c.quadraticCurveTo(w * 0.8, h * 0.5, w * 0.84, h * 0.3);
      c.lineTo(w * 0.94, h * 0.22);
      c.lineTo(w * 0.93, h * 0.42);
      c.quadraticCurveTo(w * 0.88, h * 0.74, w * 0.5, h * 0.72);
      c.quadraticCurveTo(w * 0.16, h * 0.72, w * 0.12, h * 0.5);
      c.fill();
      c.fillStyle = '#e7efe6';
      c.beginPath();
      c.moveTo(w * 0.13, h * 0.55);
      c.quadraticCurveTo(w * 0.34, h * 0.62, w * 0.6, h * 0.6);
      c.quadraticCurveTo(w * 0.4, h * 0.74, w * 0.26, h * 0.69);
      c.quadraticCurveTo(w * 0.15, h * 0.65, w * 0.13, h * 0.55);
      c.fill();
      blob(w * 0.27, h * 0.42, 4.5, '#ffffff');
      if (fame) icon('carArms', w * 0.45, h * 0.17, h * 0.34, '#17324f', '#f6a43a', '#ffffff');
      else icon('hat', w * 0.4, h * 0.15, h * 0.26, '#e86f5f', '#f8e3c6', '#ffffff');
      break;
    case 'cow':
      all('#9ccbd9');
      for (const [x, y, r] of [[0.16, 0.78, 20], [0.28, 0.82, 26], [0.42, 0.8, 19], [0.78, 0.26, 16], [0.88, 0.29, 20]]) blob(w * x, h * y, r, '#f4f7f2');
      icon('cow', w * 0.5, h * 0.44, h * 0.82, '#2c2430', '#f0a4a4', '#fffaf2');
      if (fame) icon('hand', w * 0.88, h * 0.72, h * 0.5, '#fff6e4', '#b5323c', '#fff');
      break;
    case 'hello':
      all('#ef7a68');
      blob(w * 0.82, h * 0.24, h * 0.3, '#f6c9a4');
      headline(c, fame ? ['HELLO,', 'CAR'] : ['HELLO'], w * 0.06, h * 0.14, w * 0.88, h * 0.72, '#fff3dc', '#8c2733', 2.8);
      break;
    case 'flowers':
      all('#f4e3c4');
      for (let i = 0; i < 9; i++) icon('flower', w * (0.06 + 0.11 * i), h * (0.62 - 0.14 * ((i * 7) % 3)), h * (0.62 + 0.16 * ((i * 5) % 3)), '#2c6b4f', ['#e2604f', '#d77fa1', '#3f7fa6', '#e8a08c'][i % 4], '#fff');
      break;
    case 'moon':
      all('#22305f');
      for (let i = 0; i < 26; i++) blob((i * 67) % w, (i * 41) % h, 0.8 + (i % 3) * 0.6, '#f4e8c8');
      icon('moon', w * 0.5, h * 0.5, h * 0.92, '#22305f', '#f1e2bb', '#fff');
      break;
  }
}

/** The atlas drawn whole. */
export function drawSigns(make: (w: number, h: number) => Ctx, size: number): { data: Uint8ClampedArray<ArrayBuffer>; size: number } {
  const c = make(size, size);
  for (const _ of paintAtlas(c, size)) void _;
  return { data: c.getImageData(0, 0, size, size).data as Uint8ClampedArray<ArrayBuffer>, size };
}

/** What the painter relies on: every text can be written in the city's alphabet. */
export const allWritable = (): string[] =>
  [...SHOPS.flatMap((s) => [s.name, s.line ?? '']), ...NEON, ...DOORMAT, ...PLAQUES.flatMap((p) => [p.head, p.small]), ...POSTERS.flatMap((p) => p.lines), ...FAME_POSTERS.flatMap((p) => p.lines), ...[...ADVERTS, ...FAME_ADVERTS].flatMap((a) => [...a.head, a.small ?? ''])].filter((t) => !writable(t));
