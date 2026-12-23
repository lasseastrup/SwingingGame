/**
 * What is written on the loose things, painted once into their atlas (2048 units a side).
 *
 *   0 … 1280     signs, 512 × 256 each, four to a row: the street's own, then the cafés' slates
 *   1280 … 1536  pictures, 256 × 256: the pizza's lid, two front pages, an envelope, a meter's face …
 *   1536 … 2048  labels, 256 × 64 each, eight to a row: crates, boxes, plaques, bins
 */
import { letter, pill, rect, type Atlas, type Ink } from '../kit/atlas';
import type { Rect } from '../kit/toy';

/** Two lines at most: the shout and the small print. `|` parts them. */
export const SIGNS = [
  'NO SWINGING|cars excepted, since Tuesday',
  'THIS SIGN IS NEW|please be nice to it',
  'ONE WAY|usually',
  'CAUTION|caution sign ahead',
  'EVERYWHERE 5 min|it is a small planet',
  'QUIET PLEASE|bench asleep',
  'KEEP LEFT|or right. use your judgement',
  'GNOMES CROSSING|very slowly',
  'NO ARMS|by order of the Department',
  'PARKING|for people who have somewhere to be',
  // The road works' own.
  'HOLE|coming soon',
  'MEN AT LUNCH|back at some point',
  'WE DUG THIS|sorry',
  'DIVERSION|see other sign',
] as const;
/** On the slates outside the cafés and shops. They take the cells after the signs. */
export const SLATES = [
  'SOUP|of yesterday',
  'COFFEE|also chairs',
  'MELONS|mostly round',
  'TODAY|yes',
  'OPEN|emotionally',
  'CAKE|while you argue',
] as const;
export const ROADWORK_SIGNS = [10, 11, 12, 13] as const;

export const LABELS = [
  // Crates (0–11).
  'THIS WAY UP, PLEASE', 'BANANAS (PLURAL)', 'MORE CRATES', '1 (ONE) ANCHOR', 'DUCKS, RUBBER, 144', 'MISC.', 'PROBABLY FISH', 'SPARE HANDLES', 'OTHER', 'WOBBLY THINGS', 'THE GOOD CHAIR', 'FRAGILE, LIKE US ALL',
  // Cardboard boxes (12–19).
  'KITCHEN?', 'CABLES, MYSTERY', 'DO NOT DROP. AGAIN.', 'MUGS, MOSTLY', 'HEAVY-ISH', 'WOOL. ALL WOOL.', 'EMPTY (CHECK)', 'THE OTHER SOCKS',
  // Bins (20–25).
  'THANK YOU', 'YES PLEASE', 'BIN HERE ALL DAY', 'STILL HUNGRY', 'NICE THROW', 'CHEERS',
  // Benches (26–31).
  'NORM SAT HERE. BRIEFLY.', 'FOR ANYBODY, REALLY', 'RESERVED: NANA', 'PLEASE SIT NORMALLY', 'BEST SEAT IN TOWN', 'WET PAINT, ONCE',
  // Barriers (32–35).
  'NEARLY DONE', 'HOLE THIS WIDE →', 'SORRY IN ADVANCE', 'PLEASE GO ROUND',
  // Barrels (36–39).
  'PICKLES', 'OLD RAIN', 'OLIVES, MANY', 'BARREL',
  // Mailboxes (40–41), mattress (42), newspaper boxes (43–46).
  'LETTERS. NO SOUP.', 'POST, POSSIBLY', 'FREE. SLIGHTLY SLEPT ON.', 'THE HANDOVER', 'THE HANDOVER', 'THE HANDOVER', 'THE HANDOVER',
] as const;
export const LABEL = { crate: [0, 12], cardboardBox: [12, 8], bin: [20, 6], bench: [26, 6], barrier: [32, 4], barrel: [36, 4], mailbox: [40, 2], mattress: [42, 1], newsbox: [43, 4] } as const satisfies Record<string, readonly [first: number, count: number]>;

const tile = (i: number): Rect => rect(i * 256, 1280, 256, 256, 3);
export const PICTURE = { pizza: tile(0), pages: [tile(1), tile(2)], envelope: rect(768, 1280, 256, 170, 3), meter: tile(4), tick: tile(5), drum: tile(6), coin: tile(7) } as const;

const INK = '#1d2140';

function sign(ink: Ink, w: number, h: number, text: string, i: number): void {
  const [big, small] = text.split('|');
  const works = (ROADWORK_SIGNS as readonly number[]).includes(i);
  const faces = ['#2f6f86', '#c8443f', '#3d7d62', '#f3ead2', '#54497d', '#2f6f86', '#3d7d62', '#f3ead2', '#c8443f', '#54497d'];
  const face = works ? '#d9574a' : faces[i % faces.length];
  const pale = face === '#f3ead2';
  const text1 = pale ? INK : '#fff8e8';
  ink.fillStyle = face;
  ink.fillRect(0, 0, w, h);
  ink.strokeStyle = text1;
  ink.lineWidth = 9;
  pill(ink, 14, 14, w - 28, h - 28, 26);
  ink.stroke();
  letter(ink, big, w / 2, h * 0.42, w - 84, 112, { color: text1, weight: 900 });
  letter(ink, small, w / 2, h * 0.755, w - 92, 40, { color: text1, weight: 700 });
}

function slate(ink: Ink, w: number, h: number, text: string): void {
  const [big, small] = text.split('|');
  ink.fillStyle = '#28313a';
  ink.fillRect(0, 0, w, h);
  // Yesterday's soup, wiped off.
  ink.fillStyle = 'rgba(255,255,255,0.05)';
  for (let i = 0; i < 6; i++) ink.fillRect(30 + i * 74, 40 + (i % 3) * 52, 110, 30);
  letter(ink, big, w / 2, h * 0.4, w - 90, 116, { color: '#fdf6e4', weight: 800, spacing: 0.03 });
  letter(ink, small, w / 2, h * 0.76, w - 110, 48, { color: '#f0b7a6', weight: 600, italic: true });
  ink.strokeStyle = 'rgba(253,246,228,0.7)';
  ink.lineWidth = 4;
  ink.beginPath();
  ink.moveTo(w * 0.3, h * 0.605);
  ink.quadraticCurveTo(w * 0.5, h * 0.64, w * 0.7, h * 0.6);
  ink.stroke();
}

function label(ink: Ink, w: number, h: number, text: string, i: number): void {
  const [a, n] = LABEL.crate;
  const stencil = i >= a && i < a + n;
  const paper = i >= 12 && i < 20;
  const press = i >= 43;
  const plaque = i >= 26 && i < 32;
  if (stencil) {
    letter(ink, text, w / 2, h / 2 + 1, w - 14, 34, { color: 'rgba(58,38,30,0.86)', weight: 800, spacing: 0.02 });
    return;
  }
  if (paper) {
    // A felt pen, in a hurry.
    letter(ink, text, w / 2, h / 2, w - 16, 38, { color: '#3b2f38', weight: 700, italic: true });
    return;
  }
  ink.fillStyle = press ? '#b8324c' : plaque ? '#d9c48e' : i >= 32 && i < 36 ? '#f6f0e0' : '#f3ead2';
  ink.fillRect(0, 0, w, h);
  letter(ink, text, w / 2, h / 2 + 1, w - 22, press ? 40 : 34, { color: press ? '#fff8e8' : INK, weight: 900 });
}

function pizzaLid(ink: Ink, w: number, h: number): void {
  ink.fillStyle = '#f1e4c8';
  ink.fillRect(0, 0, w, h);
  ink.strokeStyle = '#c8443f';
  ink.lineWidth = 10;
  ink.strokeRect(10, 10, w - 20, h - 20);
  ink.fillStyle = '#c8443f';
  ink.beginPath();
  ink.arc(w / 2, h * 0.45, w * 0.27, 0, 7);
  ink.fill();
  ink.fillStyle = '#f7dfa6';
  ink.beginPath();
  ink.arc(w / 2, h * 0.45, w * 0.215, 0, 7);
  ink.fill();
  ink.fillStyle = '#c8443f';
  for (const [x, y] of [[0.42, 0.36], [0.56, 0.42], [0.45, 0.53], [0.6, 0.55]]) {
    ink.beginPath();
    ink.arc(w * x, h * y, w * 0.035, 0, 7);
    ink.fill();
  }
  letter(ink, 'SLICE OF LIFE', w / 2, h * 0.83, w - 44, 30, { color: '#8e2c34', weight: 900 });
}

function page(ink: Ink, w: number, h: number, head: string, small: string): void {
  ink.fillStyle = '#f4ecd9';
  ink.fillRect(0, 0, w, h);
  letter(ink, 'THE HANDOVER', w / 2, 26, w - 26, 30, { color: INK, weight: 900 });
  ink.fillStyle = INK;
  ink.fillRect(12, 45, w - 24, 3);
  letter(ink, head, w / 2, 78, w - 26, 46, { color: INK, weight: 900 });
  // The photograph: something small and round with two arms up.
  ink.fillStyle = '#b9c9cf';
  ink.fillRect(16, 106, w - 32, 92);
  ink.fillStyle = '#3b4560';
  ink.beginPath();
  ink.roundRect(w / 2 - 42, 146, 84, 34, 12);
  ink.roundRect(w / 2 - 27, 126, 54, 30, 10);
  ink.fill();
  ink.strokeStyle = '#3b4560';
  ink.lineWidth = 7;
  ink.lineCap = 'round';
  ink.beginPath();
  ink.moveTo(w / 2 - 38, 152);
  ink.quadraticCurveTo(w / 2 - 66, 140, w / 2 - 58, 116);
  ink.moveTo(w / 2 + 38, 152);
  ink.quadraticCurveTo(w / 2 + 66, 140, w / 2 + 58, 116);
  ink.stroke();
  letter(ink, small, w / 2, 218, w - 30, 21, { color: '#4a4660', weight: 600 });
  ink.fillStyle = 'rgba(60,56,80,0.35)';
  ink.fillRect(16, 236, w - 32, 4);
}

function envelope(ink: Ink, w: number, h: number): void {
  ink.fillStyle = '#f7f1e2';
  ink.fillRect(0, 0, w, h);
  ink.strokeStyle = '#d58b7c';
  ink.lineWidth = 5;
  ink.strokeRect(4, 4, w - 8, h - 8);
  ink.fillStyle = '#c8443f';
  ink.fillRect(w - 62, 16, 44, 50);
  ink.fillStyle = '#f7dfa6';
  ink.beginPath();
  ink.arc(w - 40, 41, 13, 0, 7);
  ink.fill();
  letter(ink, 'YOU, probably', w * 0.44, h * 0.52, w * 0.62, 32, { color: INK, weight: 600, italic: true });
  letter(ink, 'this planet', w * 0.44, h * 0.74, w * 0.5, 24, { color: INK, weight: 500, italic: true });
}

function meter(ink: Ink, w: number, h: number): void {
  ink.fillStyle = '#f3ead2';
  ink.fillRect(0, 0, w, h);
  ink.fillStyle = '#c8443f';
  ink.beginPath();
  ink.moveTo(w / 2, h * 0.52);
  ink.arc(w / 2, h * 0.52, w * 0.4, Math.PI, Math.PI * 1.36);
  ink.fill();
  ink.strokeStyle = INK;
  ink.lineWidth = 8;
  ink.beginPath();
  ink.arc(w / 2, h * 0.52, w * 0.4, Math.PI, 0);
  ink.stroke();
  ink.lineWidth = 10;
  ink.beginPath();
  ink.moveTo(w / 2, h * 0.52);
  ink.lineTo(w * 0.2, h * 0.34);
  ink.stroke();
  letter(ink, "TIME'S UP", w / 2, h * 0.7, w - 30, 40, { color: INK, weight: 900 });
  letter(ink, 'metaphorically', w / 2, h * 0.86, w - 40, 28, { color: INK, weight: 600 });
}

/** Paints all of it, a piece at a time. */
export function* paintPropsAtlas(atlas: Atlas): Generator<void> {
  for (let i = 0; i < SIGNS.length + SLATES.length; i++) {
    atlas.paint((i % 4) * 512, Math.floor(i / 4) * 256, 512, 256, (ink, w, h) => (i < SIGNS.length ? sign(ink, w, h, SIGNS[i], i) : slate(ink, w, h, SLATES[i - SIGNS.length])));
    if (i % 3 === 2) yield;
  }
  atlas.paint(0, 1280, 256, 256, pizzaLid);
  atlas.paint(256, 1280, 256, 256, (ink, w, h) => page(ink, w, h, 'CAR WITH ARMS?', 'Witness: "It was a car. With arms."'));
  yield;
  atlas.paint(512, 1280, 256, 256, (ink, w, h) => page(ink, w, h, 'COW SEEN', 'Forty-one now, says farmer. Recounts.'));
  atlas.paint(768, 1280, 256, 170, envelope);
  yield;
  atlas.paint(1024, 1280, 256, 256, meter);
  atlas.paint(1280, 1280, 256, 256, (ink, w, h) => {
    // The Department's mark: a tick, in a box, in a box.
    ink.fillStyle = '#e9dcb8';
    ink.fillRect(0, 0, w, h);
    ink.strokeStyle = '#5b5648';
    ink.lineWidth = 12;
    ink.strokeRect(20, 20, w - 40, h - 40);
    ink.strokeRect(48, 48, w - 96, h - 96);
    ink.lineWidth = 22;
    ink.beginPath();
    ink.moveTo(84, 130);
    ink.lineTo(116, 166);
    ink.lineTo(176, 88);
    ink.stroke();
  });
  yield;
  for (let i = 0; i < LABELS.length; i++) {
    atlas.paint((i % 8) * 256, 1536 + Math.floor(i / 8) * 64, 256, 64, (ink, w, h) => label(ink, w, h, LABELS[i], i));
    if (i % 8 === 7) yield;
  }
}
