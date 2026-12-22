/**
 * Everything on the vehicles that is painted rather than built: liveries, plates, door lines, who is
 * sitting in them, painted once into the traffic's atlas (2048 units a side whatever its size).
 *
 *   0 … 1024     liveries, 512 × 256 each, four to a row (an instance has one of its own)
 *   1024 … 1280  who is seen through the windows: front, back and side of each kind of car
 *   1280 … 1536  the sides of cars: door gaps, handles
 *   1536 … 1792  plates, 256 × 64 each, eight to a row (also the destination boards of the buses)
 *   1792 … 2048  the limousine's side, the bus's passengers, badges, roof signs
 *
 * Whoever sits in a vehicle is a dark shape: by day it is barely there behind the glass, by night it
 * stands against the light inside.
 */
import { letter, pill, rect, type Atlas, type Ink } from '../kit/atlas';
import type { Rect } from '../kit/toy';

export const DOORS = {
  sedan: rect(0, 1280, 1024, 128),
  taxi: rect(1024, 1280, 1024, 128),
  hatchback: rect(0, 1408, 1024, 128),
  dnv: rect(1024, 1408, 1024, 128),
  limo: rect(0, 1792, 2048, 128),
} satisfies Record<string, Rect>;

/** Windscreen, rear window, side windows (front of the car on the right). */
const inside = (x: number, y: number): { front: Rect; back: Rect; side: Rect } => ({ front: rect(x, y, 192, 64), back: rect(x + 192, y, 192, 64), side: rect(x + 384, y, 384, 64) });
export const INSIDE = {
  hatchback: inside(0, 1024),
  sedan: inside(768, 1024),
  taxi: inside(0, 1088),
  dnv: inside(768, 1088),
  limo: { front: rect(0, 1152, 192, 64), back: rect(192, 1152, 192, 64), side: rect(0, 1216, 2048, 64) },
  van: inside(768, 1152),
  // Borrowed: the driver of a pickup looks like the driver of a van.
  pickup: { front: rect(768, 1152, 192, 64), back: rect(384, 1152, 192, 64), side: rect(1344, 1152, 192, 64) },
  bus: rect(960, 1152, 192, 64),
};

/** Painted on roofs, for whoever comes by from above. */
export const ROOF = {
  bus: rect(1536, 1024, 170, 192),
  truck: rect(1706, 1024, 170, 192),
} satisfies Record<string, Rect>;
export const NOODLES = rect(1876, 1024, 172, 172);

export const BUS_WINDOWS = rect(0, 1920, 1024, 128);
export const ROOF_ART = { taxi: rect(1024, 1920, 256, 80) } satisfies Record<string, Rect>;
export const DEPARTMENT = rect(1024, 2000, 256, 48);

/** What it says on the back, in chrome. */
export const BADGES = ['Adequate 1.1', 'Sensible', 'Unnecessary XL', 'Regulation', 'Probably Fine', 'Van', 'Muddy'] as const;
export const badge = (name: (typeof BADGES)[number]): Rect => {
  const i = BADGES.indexOf(name);
  return rect(1280 + (i % 3) * 256, 1920 + Math.floor(i / 3) * 32, 256, 32);
};

export const PLATES = [
  'OK 2', 'BEIGE 1', 'LATE 4', 'NOT HORN', 'WHY 1', 'ASK DAD', 'MEH 7', '2 SLOW',
  'HI MUM', 'OOPS 3', 'B4 LUNCH', 'A CAR', '1 OWNER', 'SORRY', 'NOT ME', 'VERY CAR',
] as const;
/** Where the buses go. They share the cells after the plates; and the boats' names come after those. */
export const BOARDS = ['7 EVENTUALLY', '12 ROUND AGAIN', '0 NOT HERE', '42 THE OTHER WAY', '3 ISH', 'SORRY', 'ASK THE DRIVER', '9 HOME', '1 STOP', 'NOT THIS ONE', '5 MORE MINUTES', '88 SIDEWAYS'] as const;
export const BOATS = ['SEA YOU LATER', 'ANCHOR MANAGEMENT', 'UNSINKABLE III', 'KNOT MINE'] as const;

// ---------------------------------------------------------------------------------------------
// The sides

/** Door gaps and handles on the side of a car: `gaps` in metres from its back, over `length`. */
function doors(ink: Ink, w: number, h: number, length: number, gaps: readonly number[], handles: readonly number[]): void {
  const k = w / length;
  ink.strokeStyle = 'rgba(12,10,18,0.66)';
  ink.lineWidth = Math.max(3.4, 0.016 * k);
  ink.lineJoin = 'round';
  for (let i = 0; i + 1 < gaps.length; i++) {
    const a = gaps[i] * k, b = gaps[i + 1] * k;
    ink.beginPath();
    ink.moveTo(a, -4);
    ink.lineTo(a, h * 0.72);
    ink.quadraticCurveTo(a, h * 0.84, a + 0.09 * k, h * 0.84);
    ink.lineTo(b - 0.09 * k, h * 0.84);
    ink.quadraticCurveTo(b, h * 0.84, b, h * 0.72);
    ink.lineTo(b, -4);
    ink.stroke();
  }
  for (const x of handles) {
    ink.fillStyle = 'rgba(12,10,18,0.5)';
    pill(ink, x * k - 0.09 * k, h * 0.235, 0.18 * k, h * 0.1, 99);
    ink.fill();
    ink.fillStyle = 'rgba(240,240,236,0.96)';
    pill(ink, x * k - 0.085 * k, h * 0.205, 0.17 * k, h * 0.07, 99);
    ink.fill();
  }
}

// ---------------------------------------------------------------------------------------------
// Who is in there

type Hat = 'none' | 'bowler' | 'cap' | 'top' | 'bun' | 'peak' | 'beret' | 'beanie';
const DARK = 'rgba(9,20,26,0.9)';

/** Head and shoulders at (x, bottom), a head of radius r. */
function person(ink: Ink, x: number, y: number, r: number, hat: Hat): void {
  ink.fillStyle = DARK;
  ink.beginPath();
  ink.ellipse(x, y + r * 0.6, r * 1.95, r * 1.7, 0, Math.PI, 0);
  ink.fill();
  ink.beginPath();
  ink.ellipse(x, y - r * 1.55, r * 0.86, r, 0, 0, 7);
  ink.fill();
  ink.fillRect(x - r * 0.32, y - r * 1.1, r * 0.64, r);
  const top = y - r * 2.2;
  ink.beginPath();
  if (hat === 'bowler') {
    ink.ellipse(x, top, r * 0.95, r * 0.95, 0, Math.PI, 0);
    ink.rect(x - r * 1.4, top - r * 0.08, r * 2.8, r * 0.22);
  } else if (hat === 'top') {
    ink.rect(x - r * 0.8, top - r * 1.75, r * 1.6, r * 1.8);
    ink.rect(x - r * 1.35, top - r * 0.1, r * 2.7, r * 0.22);
  } else if (hat === 'cap') {
    ink.ellipse(x, top + r * 0.1, r * 1.05, r * 0.6, 0, Math.PI, 0);
    ink.rect(x, top, r * 1.5, r * 0.16);
  } else if (hat === 'peak') {
    ink.ellipse(x, top - r * 0.1, r * 1.2, r * 0.5, 0, 0, 7);
    ink.rect(x - r * 0.9, top - r * 0.1, r * 1.8, r * 0.4);
  } else if (hat === 'bun') {
    ink.ellipse(x, top - r * 0.4, r * 0.55, r * 0.5, 0, 0, 7);
    ink.ellipse(x, top + r * 0.3, r * 0.95, r * 0.7, 0, 0, 7);
  } else if (hat === 'beret') ink.ellipse(x + r * 0.25, top + r * 0.02, r * 1.25, r * 0.42, 0.12, 0, 7);
  else if (hat === 'beanie') {
    ink.ellipse(x, top + r * 0.2, r * 0.92, r * 0.85, 0, Math.PI, 0);
    ink.ellipse(x, top - r * 0.75, r * 0.3, r * 0.3, 0, 0, 7);
  }
  ink.fill();
}

function seat(ink: Ink, x: number, y: number, w: number, h: number): void {
  ink.fillStyle = 'rgba(9,20,26,0.62)';
  pill(ink, x - w / 2, y - h, w, h * 1.3, w * 0.3);
  ink.fill();
}

function steering(ink: Ink, x: number, y: number, r: number): void {
  ink.strokeStyle = DARK;
  ink.lineWidth = 4;
  ink.beginPath();
  ink.ellipse(x, y, r, r * 0.8, 0, Math.PI, 0);
  ink.stroke();
}

function plant(ink: Ink, x: number, y: number, s: number): void {
  ink.fillStyle = DARK;
  ink.fillRect(x - s * 0.3, y - s * 0.4, s * 0.6, s * 0.5);
  for (let i = -3; i <= 3; i++) {
    ink.beginPath();
    ink.ellipse(x + i * s * 0.17, y - s * (1.05 - Math.abs(i) * 0.1), s * 0.09, s * 0.62, i * 0.24, 0, 7);
    ink.fill();
  }
}

/** A dog that nods, as it has since it was bought. */
function dog(ink: Ink, x: number, y: number, s: number): void {
  ink.fillStyle = DARK;
  ink.beginPath();
  ink.ellipse(x, y, s * 0.55, s * 0.6, 0, Math.PI, 0);
  ink.ellipse(x, y - s * 0.72, s * 0.36, s * 0.3, 0, 0, 7);
  ink.fill();
  for (const k of [-1, 1]) {
    ink.beginPath();
    ink.ellipse(x + k * s * 0.34, y - s * 0.68, s * 0.13, s * 0.28, k * -0.3, 0, 7);
    ink.fill();
  }
}

function* roofs(atlas: Atlas): Generator<void> {
  const text = (r: Rect, rows: readonly string[], color: string, size: number): void =>
    atlas.paint(r[0] * 2048, r[1] * 2048, (r[2] - r[0]) * 2048, (r[3] - r[1]) * 2048, (ink, w, h) => rows.forEach((row, i) => letter(ink, row, w / 2, ((i + 0.5) * h) / rows.length + 2, w * 0.96, size, { color })));
  text(ROOF.bus, ['THIS', 'WAY', 'UP'], '#c8504a', 62);
  text(ROOF.truck, ['HELLO', 'FROM', 'BELOW'], '#9a8d76', 54);
  atlas.paint(1876, 1024, 172, 172, (ink, w, h) => {
    letter(ink, 'NOODLES', w / 2, h * 0.24, w * 0.9, 40, { color: '#fff3dc' });
    letter(ink, 'RAPIDLY', w / 2, h * 0.86, w * 0.8, 30, { color: '#fff3dc', weight: 700 });
    // The bowl, at speed.
    ink.strokeStyle = '#fff3dc';
    ink.fillStyle = '#fff3dc';
    ink.lineWidth = 6;
    ink.lineCap = 'round';
    ink.beginPath();
    ink.ellipse(w * 0.58, h * 0.5, 40, 32, 0, 0, Math.PI);
    ink.fill();
    for (let i = 0; i < 3; i++) {
      ink.beginPath();
      ink.moveTo(w * 0.1 + i * 6, h * (0.52 + i * 0.07));
      ink.lineTo(w * 0.24 + i * 4, h * (0.52 + i * 0.07));
      ink.moveTo(w * (0.45 + i * 0.13), h * 0.45);
      ink.quadraticCurveTo(w * (0.4 + i * 0.13), h * 0.4, w * (0.45 + i * 0.13), h * 0.36);
      ink.stroke();
    }
  });
  yield;
}

function* insides(atlas: Atlas): Generator<void> {
  const at = (r: { front: Rect; back: Rect; side: Rect }, front: (ink: Ink, w: number, h: number) => void, back: (ink: Ink, w: number, h: number) => void, side: (ink: Ink, w: number, h: number) => void): void => {
    for (const [q, fn] of [[r.front, front], [r.back, back], [r.side, side]] as const) atlas.paint(q[0] * 2048, q[1] * 2048, (q[2] - q[0]) * 2048, (q[3] - q[1]) * 2048, fn);
  };
  // The driver sits on the car's left: on the right of the windscreen, on the left of the rear window.
  at(
    INSIDE.hatchback,
    (c, w, h) => (seat(c, w * 0.7, h, 44, 44), person(c, w * 0.7, h, 15, 'none'), steering(c, w * 0.72, h, 20), plant(c, w * 0.27, h, 46)),
    (c, w, h) => (seat(c, w * 0.28, h, 40, 34), seat(c, w * 0.72, h, 40, 34), person(c, w * 0.28, h + 8, 14, 'none'), plant(c, w * 0.72, h + 8, 40), dog(c, w * 0.5, h, 22)),
    (c, w, h) => (seat(c, w * 0.6, h, 30, 44), person(c, w * 0.67, h, 14, 'none'), seat(c, w * 0.2, h, 34, 30)),
  );
  at(
    INSIDE.sedan,
    (c, w, h) => (seat(c, w * 0.7, h, 44, 44), seat(c, w * 0.3, h, 44, 44), person(c, w * 0.7, h, 15, 'bun'), steering(c, w * 0.72, h, 20)),
    (c, w, h) => (seat(c, w * 0.28, h, 42, 30), seat(c, w * 0.72, h, 42, 30), person(c, w * 0.28, h + 10, 14, 'bun'), dog(c, w * 0.7, h, 20), dog(c, w * 0.84, h, 16)),
    (c, w, h) => (seat(c, w * 0.56, h, 28, 42), person(c, w * 0.62, h, 14, 'bun'), seat(c, w * 0.22, h, 34, 32)),
  );
  yield;
  at(
    INSIDE.taxi,
    (c, w, h) => (seat(c, w * 0.7, h, 44, 44), person(c, w * 0.7, h, 15, 'cap'), steering(c, w * 0.72, h, 20), person(c, w * 0.3, h + 14, 12, 'top')),
    (c, w, h) => (seat(c, w * 0.28, h, 42, 26), person(c, w * 0.3, h + 12, 13, 'cap'), person(c, w * 0.7, h, 14, 'top')),
    (c, w, h) => (seat(c, w * 0.56, h, 28, 42), person(c, w * 0.62, h, 14, 'cap'), person(c, w * 0.27, h, 14, 'top')),
  );
  at(
    INSIDE.dnv,
    (c, w, h) => (person(c, w * 0.7, h, 14, 'bowler'), person(c, w * 0.3, h, 14, 'bowler'), steering(c, w * 0.72, h, 18)),
    (c, w, h) => (person(c, w * 0.28, h, 13, 'bowler'), person(c, w * 0.72, h, 13, 'bowler')),
    (c, w, h) => (person(c, w * 0.62, h, 13, 'bowler'), person(c, w * 0.3, h, 13, 'bowler')),
  );
  yield;
  at(
    INSIDE.van,
    (c, w, h) => (seat(c, w * 0.7, h, 46, 46), person(c, w * 0.7, h, 16, 'beanie'), steering(c, w * 0.72, h, 22), plant(c, w * 0.26, h, 36)),
    // (A van has no rear window; its place is the back row of the bus.)
    (c, w, h) => (person(c, w * 0.2, h, 14, 'bun'), person(c, w * 0.42, h, 14, 'none'), person(c, w * 0.62, h, 14, 'cap'), person(c, w * 0.82, h, 14, 'bowler')),
    (c, w, h) => (seat(c, w * 0.66, h, 34, 44), person(c, w * 0.76, h, 16, 'beanie')),
  );
  at(
    INSIDE.limo,
    (c, w, h) => (person(c, w * 0.7, h, 15, 'peak'), steering(c, w * 0.72, h, 20)),
    (c, w, h) => person(c, w * 0.5, h, 13, 'top'),
    (c, w, h) => {
      // Somebody small at the very back, somebody with a tray a long way off, and candles between.
      person(c, w * 0.045, h + 6, 13, 'top');
      person(c, w * 0.93, h, 14, 'peak');
      person(c, w * 0.76, h, 14, 'none');
      c.fillStyle = DARK;
      c.fillRect(w * 0.1, h - 13, w * 0.56, 7);
      for (let i = 0; i < 7; i++) {
        const x = w * (0.14 + i * 0.08);
        c.fillRect(x - 3, h - 32, 6, 20);
        c.beginPath();
        c.ellipse(x, h - 37, 4, 7, 0, 0, 7);
        c.fill();
      }
      // The chandelier.
      c.fillRect(w * 0.38 - 2, 0, 4, 12);
      c.beginPath();
      c.ellipse(w * 0.38, 12, 34, 9, 0, 0, Math.PI);
      c.fill();
    },
  );
  yield;
  // The bus: everybody looks ahead. Nobody mentions the cow.
  atlas.paint(0, 1920, 1024, 128, (c, w, h) => {
    const hats: Hat[] = ['none', 'bun', 'bowler', 'beanie', 'cap', 'beret', 'none', 'top'];
    for (let i = 0; i < 9; i++) {
      const x = w * (0.055 + i * 0.111);
      seat(c, x - 18, h, 34, 56);
      if (i === 3) plant(c, x, h, 88);
      else if (i === 6) {
        // The cow.
        c.fillStyle = DARK;
        c.beginPath();
        c.ellipse(x - 6, h, 56, 58, 0, Math.PI, 0);
        c.ellipse(x + 10, h - 74, 21, 25, 0.25, 0, 7);
        c.ellipse(x + 20, h - 58, 16, 12, 0.2, 0, 7);
        c.fill();
        for (const k of [-1, 1]) {
          c.beginPath();
          c.ellipse(x + 8 + k * 27, h - 86, 13, 6, k * 0.35, 0, 7);
          c.fill();
          c.beginPath();
          c.ellipse(x + 8 + k * 14, h - 102, 4, 11, k * 0.4, 0, 7);
          c.fill();
        }
      } else person(c, x, h, 26, hats[(i * 3 + 1) % hats.length]);
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Liveries

interface Livery {
  /** Background (null: the vehicle's own paint shows). */
  ground: string | null;
  draw: (ink: Ink, w: number, h: number) => void;
}

const lines = (big: string, small: string, color: string, o: { size?: number; outline?: string; band?: string } = {}) => (ink: Ink, w: number, h: number): void => {
  if (o.band) {
    ink.fillStyle = o.band;
    ink.fillRect(0, h * 0.68, w, h * 0.2);
  }
  letter(ink, big, w / 2, h * 0.4, w * 0.9, o.size ?? 92, { color, outline: o.outline });
  letter(ink, small, w / 2, h * 0.785, w * 0.86, 36, { color: o.band ? '#fff7e6' : color, weight: 700 });
};

/** By livery cell. What each kind of vehicle may wear is in `WEAR`. */
const LIVERIES: Livery[] = [
  { ground: '#d9cbb0', draw: lines('BEIGE MATTERS', 'painters', '#8d7b5c') },
  { ground: null, draw: lines('THE OTHER PLUMBER', 'you tried the first one', '#fff8e8', { band: 'rgba(20,30,50,0.55)' }) },
  { ground: '#f4efe2', draw: lines('QUIET DRUMS', 'est. shh', '#c2405f') },
  { ground: null, draw: lines('DOORS, MOSTLY', 'some windows', '#fff8e8', { band: 'rgba(20,30,50,0.55)' }) },
  { ground: '#274b52', draw: lines('LADDERS', 'up to a point', '#f4e9cf') },
  { ground: '#f1ddd2', draw: lines('LEFT GLOVES ONLY', 'the right ones are next door', '#2c6d73') },
  { ground: null, draw: lines('ALMOST FRESH FISH', 'ask us when', '#fff8e8', { band: 'rgba(20,30,50,0.55)' }) },
  { ground: '#e8ece4', draw: lines('MISTER FIXED-IT', 'it was like that when we left', '#4d7f5e') },
  { ground: '#f3ead2', draw: lines('CONTAINS BOX', 'this truck is 40% truck', '#b0405a') },
  { ground: '#2c6d73', draw: lines('BULK SILENCE', '                       ', '#f4efe2') },
  { ground: '#8fb8de', draw: lines('HEAVY FEATHERS', 'one tonne is one tonne', '#24344f') },
  {
    ground: '#c9333f',
    draw: (ink, w, h) => {
      ink.fillStyle = '#f6efdc';
      ink.fillRect(0, h * 0.74, w, h * 0.09);
      ink.fillStyle = '#3f8a5a';
      ink.fillRect(0, h * 0.83, w, h * 0.09);
      letter(ink, 'Slice of Life', w / 2, h * 0.36, w * 0.88, 104, { color: '#fbf3df', italic: true });
      letter(ink, 'hot, or an apology', w / 2, h * 0.61, w * 0.7, 32, { color: '#fbf3df', weight: 700 });
    },
  },
  {
    ground: '#f7f1e4',
    draw: (ink, w, h) => {
      const c = ['#e88fa5', '#8fd0c4', '#f3ead2', '#a8bfe6'];
      for (let i = 0; i < 16; i++) {
        ink.fillStyle = c[i % 4];
        ink.fillRect((i * w) / 16, h * 0.78, w / 16 + 1, h * 0.22);
      }
      letter(ink, 'MR BRISK', w / 2, h * 0.33, w * 0.86, 104, { color: '#c94f73', outline: '#fff', line: 14 });
      letter(ink, 'ICES · SCARVES', w / 2, h * 0.63, w * 0.7, 38, { color: '#3d7f86', weight: 800 });
    },
  },
  {
    ground: null,
    draw: (ink, w, h) => {
      ink.fillStyle = 'rgba(247,241,226,0.94)';
      pill(ink, w * 0.05, h * 0.17, w * 0.9, h * 0.6, 26);
      ink.fill();
      letter(ink, 'DEPT. OF GONE', w / 2, h * 0.39, w * 0.8, 74, { color: '#31573f' });
      letter(ink, 'your rubbish is important to us', w / 2, h * 0.63, w * 0.78, 30, { color: '#31573f', weight: 700 });
    },
  },
  {
    ground: '#1f2a44',
    draw: (ink, w, h) => {
      letter(ink, 'TRY WALKING', w / 2, h * 0.42, w * 0.88, 88, { color: '#f4e9cf' });
      letter(ink, 'Handover Buses', w / 2, h * 0.76, w * 0.7, 36, { color: '#8fd0c4', weight: 700 });
    },
  },
  {
    ground: '#efd9d0',
    draw: (ink, w, h) => {
      letter(ink, 'GLOVES.', w * 0.5, h * 0.34, w * 0.8, 96, { color: '#b0405a' });
      letter(ink, 'Why not two?', w / 2, h * 0.72, w * 0.7, 48, { color: '#24344f', weight: 700 });
    },
  },
];

export const WEAR = { van: [0, 1, 2, 3, 4, 5, 6, 7], truck: [8, 9, 10], pizza: [11], icecream: [12], garbage: [13], bus: [14, 15] } as const;

// ---------------------------------------------------------------------------------------------

export function* paintTrafficAtlas(atlas: Atlas): Generator<void> {
  for (let i = 0; i < LIVERIES.length; i++) {
    atlas.paint((i % 4) * 512, Math.floor(i / 4) * 256, 512, 256, (ink, w, h) => {
      const l = LIVERIES[i];
      if (l.ground) {
        ink.fillStyle = l.ground;
        ink.fillRect(0, 0, w, h);
      }
      l.draw(ink, w, h);
    });
    if (i % 2 === 1) yield;
  }
  yield* roofs(atlas);
  yield* insides(atlas);
  yield;
  atlas.paint(0, 1280, 1024, 128, (ink, w, h) => doors(ink, w, h, 3.9, [1.16, 1.98, 2.76], [1.32, 2.14]));
  atlas.paint(1024, 1280, 1024, 128, (ink, w, h) => {
    // The chequered band.
    const s = 17;
    for (let i = 0; i * s < w; i++) {
      for (let j = 0; j < 2; j++) {
        ink.fillStyle = (i + j) % 2 ? '#23222a' : '#f6f2e6';
        ink.fillRect(i * s, 40 + j * s, s, s);
      }
    }
    doors(ink, w, h, 3.9, [1.16, 1.98, 2.76], [1.32, 2.14]);
  });
  yield;
  atlas.paint(0, 1408, 1024, 128, (ink, w, h) => doors(ink, w, h, 3.2, [1.08, 2.16], [1.25]));
  atlas.paint(1024, 1408, 1024, 128, (ink, w, h) => {
    ink.fillStyle = '#7d7260';
    ink.fillRect(0, 86, w, 5);
    doors(ink, w, h, 3.6, [1.08, 1.8, 2.52], [1.23, 1.95]);
  });
  yield;
  atlas.paint(0, 1792, 2048, 128, (ink, w, h) => {
    const gaps: number[] = [];
    const handles: number[] = [];
    for (let i = 0; i <= 9; i++) gaps.push(1.55 + i * 0.84);
    for (let i = 0; i < 9; i++) handles.push(1.7 + i * 0.84);
    doors(ink, w, h, 10.8, gaps, handles);
  });
  atlas.paint(1024, 1920, 256, 80, (ink, w, h) => {
    ink.fillStyle = '#f8f0d4';
    ink.fillRect(0, 0, w, h);
    letter(ink, 'TAXI?', w / 2, h / 2 + 3, w * 0.86, 66, { color: '#1f6f6a' });
  });
  atlas.paint(1024, 2000, 256, 48, (ink, w, h) => {
    letter(ink, 'DEPARTMENT OF', w / 2, h * 0.28, w * 0.96, 21, { color: '#5f5647', weight: 800 });
    letter(ink, 'NORMAL VEHICLES', w / 2, h * 0.74, w * 0.96, 25, { color: '#5f5647', weight: 900 });
  });
  BADGES.forEach((name, i) =>
    atlas.paint(1280 + (i % 3) * 256, 1920 + Math.floor(i / 3) * 32, 256, 32, (ink, w, h) => {
      letter(ink, name, w / 2, h / 2 + 2, w * 0.94, 29, { color: '#f2f1ec', italic: true, weight: 800, outline: 'rgba(25,24,32,0.75)', line: 4 });
    }),
  );
  yield;
  const cells = [...PLATES, ...BOARDS, ...BOATS];
  for (let i = 0; i < cells.length; i++) {
    atlas.paint((i % 8) * 256, 1536 + Math.floor(i / 8) * 64, 256, 64, (ink, w, h) => {
      if (i >= PLATES.length + BOARDS.length) {
        ink.fillStyle = '#f4eede';
        ink.fillRect(0, 0, w, h);
        letter(ink, cells[i], w / 2, h / 2 + 2, w * 0.92, 40, { color: '#8c3b3b', weight: 900 });
        return;
      }
      if (i >= PLATES.length) {
        ink.fillStyle = '#17171d';
        ink.fillRect(0, 0, w, h);
        letter(ink, cells[i], w / 2, h / 2 + 2, w * 0.92, 44, { color: '#ffc46b', weight: 800 });
        return;
      }
      ink.fillStyle = '#f6f1de';
      ink.fillRect(0, 0, w, h);
      ink.fillStyle = '#2d6f8c';
      ink.fillRect(0, 0, 22, h);
      ink.strokeStyle = '#2a2a33';
      ink.lineWidth = 4;
      pill(ink, 3, 3, w - 6, h - 6, 10);
      ink.stroke();
      letter(ink, cells[i], w / 2 + 10, h / 2 + 2, w - 48, 46, { color: '#22232e', weight: 800 });
    });
    if (i % 6 === 5) yield;
  }
}
