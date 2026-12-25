/**
 * What is painted on the stage furniture: signs, a doormat, the road paint of a delivery bay, and the
 * hall behind Nana's front door. Everything written is written in the game's own hand: its alphabet is
 * a set of centrelines, so a canvas can stroke them like a sign painter would.
 */
import { pill, rect, type Atlas, type Ink } from '../../life/kit/atlas';
import type { Rect } from '../../life/kit/toy';
import { glyphFor } from '../../ui/lettering/glyphs';

/** Where each picture is, on the painters' 2048 grid. */
const AT = {
  bay: [0, 0, 1024, 640],
  clampName: [1024, 0, 1024, 224],
  clampSmall: [1024, 224, 1024, 96],
  hazard: [1024, 320, 1024, 64],
  press: [1024, 384, 256, 160],
  noHands: [1280, 384, 256, 256],
  benches: [1536, 384, 512, 192],
  crest: [1024, 544, 256, 256],
  finish: [0, 640, 1024, 128],
  nana: [0, 768, 256, 96],
  mat: [256, 768, 256, 128],
  toot: [512, 768, 256, 128],
  gingham: [768, 768, 128, 128],
  two: [896, 768, 128, 128],
  three: [256, 1024, 128, 128],
  cows: [1024, 800, 512, 160],
  hall: [1536, 576, 512, 512],
  window: [0, 896, 256, 256],
  cafe: [256, 896, 256, 128],
  clamping: [512, 896, 512, 160],
} as const satisfies Record<string, readonly [number, number, number, number]>;

export const ART_AT = Object.fromEntries(Object.entries(AT).map(([k, r]) => [k, rect(r[0], r[1], r[2], r[3])])) as Record<keyof typeof AT, Rect>;

const NIGHT = '#1b2050';
const CREAM = '#fff3dc';
const CORAL = '#ff6b57';
const MUSTARD = '#ffc23d';
const TEAL = '#2fc4b2';
const PINK = '#ff9ac1';

interface Hand {
  color?: string;
  /** Around the letters, and how much wider than them (share of the size). */
  outline?: string;
  rim?: number;
  /** The pen's width as a share of the size. */
  pen?: number;
}

/** A line of lettering centred on (x, y), `size` high, smaller if it has to be. */
export function write(ink: Ink, text: string, x: number, y: number, width: number, size: number, o: Hand = {}): void {
  const pen = (o.pen ?? 0.28) * 100;
  const gap = 12;
  let w = 0;
  const line: { d: string; x: number }[] = [];
  for (const ch of text) {
    if (ch === ' ') {
      w += 46;
      continue;
    }
    const g = glyphFor(ch);
    if (!g) continue;
    w += (g.l ?? 0) + pen / 2;
    line.push({ d: g.d, x: w });
    w += g.w + pen / 2 + gap + (g.r ?? 0);
  }
  w -= gap;
  const k = Math.min(size / 100, width / Math.max(w + pen * (o.rim ?? 0), 1));
  ink.save();
  ink.translate(x - (w * k) / 2, y - 50 * k);
  ink.scale(k, k);
  ink.lineCap = ink.lineJoin = 'round';
  const stroke = (): void => {
    for (const l of line) {
      ink.save();
      ink.translate(l.x, 0);
      ink.stroke(new Path2D(l.d));
      ink.restore();
    }
  };
  if (o.outline) {
    ink.strokeStyle = o.outline;
    ink.lineWidth = pen * (1 + (o.rim ?? 0.9));
    stroke();
  }
  ink.strokeStyle = o.color ?? NIGHT;
  ink.lineWidth = pen;
  stroke();
  ink.restore();
}

function fill(ink: Ink, w: number, h: number, color: string): void {
  ink.fillStyle = color;
  ink.fillRect(0, 0, w, h);
}

function board(ink: Ink, w: number, h: number, back: string, edge: string, line = 10): void {
  fill(ink, w, h, edge);
  ink.fillStyle = back;
  pill(ink, line, line, w - 2 * line, h - 2 * line, line * 1.6);
  ink.fill();
}

/** Road paint that has been driven over for a while. */
function worn(ink: Ink, w: number, h: number, seed: number): void {
  let r = seed;
  const next = (): number => (r = (r * 16807) % 2147483647) / 2147483647;
  // The road comes through where wheels have been.
  ink.fillStyle = '#5d5b66';
  for (let i = 0; i < 420; i++) {
    ink.globalAlpha = 0.25 + 0.6 * next();
    ink.beginPath();
    ink.ellipse(next() * w, next() * h, 1 + 6 * next(), 1 + 2.6 * next(), next() * 3, 0, 7);
    ink.fill();
  }
  ink.globalAlpha = 1;
}

function hazard(ink: Ink, w: number, h: number): void {
  fill(ink, w, h, '#ffc21f');
  ink.fillStyle = '#22212a';
  for (let x = -h; x < w + h; x += h * 1.5) {
    ink.beginPath();
    ink.moveTo(x, h);
    ink.lineTo(x + h * 0.75, h);
    ink.lineTo(x + h * 1.75, 0);
    ink.lineTo(x + h, 0);
    ink.fill();
  }
}

/** A glove, waving at whoever is not allowed one: palm, three fingers and a thumb. */
function glove(ink: Ink, x: number, y: number, s: number, color: string): void {
  ink.save();
  ink.translate(x, y);
  ink.scale(s, s);
  ink.strokeStyle = color;
  ink.lineCap = 'round';
  ink.lineWidth = 15;
  for (const [a, b, c, d] of [[-14, -6, -21, -44], [1, -10, 1, -54], [16, -6, 23, -43], [-22, 16, -42, -4]] as const) {
    ink.beginPath();
    ink.moveTo(a, b);
    ink.lineTo(c, d);
    ink.stroke();
  }
  ink.fillStyle = color;
  pill(ink, -25, -14, 51, 48, 20);
  ink.fill();
  pill(ink, -21, 37, 43, 12, 6);
  ink.fill();
  ink.restore();
}

const PAINT: { [K in keyof typeof AT]: (ink: Ink, w: number, h: number) => void } = {
  bay(ink, w, h) {
    // A whole panel of road painted over: the paint is new, the road is not.
    fill(ink, w, h, '#2b8f8a');
    ink.strokeStyle = CREAM;
    ink.lineWidth = 22;
    ink.strokeRect(30, 30, w - 60, h - 60);
    // Hatched corners, and the name of the firm, to be read by whoever drives up to it.
    ink.lineWidth = 14;
    for (const cx of [0, 1]) {
      for (let i = 1; i < 6; i++) {
        ink.beginPath();
        ink.moveTo(cx ? w - 40 : 40, 40 + i * 34);
        ink.lineTo(cx ? w - 40 - i * 34 : 40 + i * 34, 40);
        ink.stroke();
      }
    }
    write(ink, 'NORMAL MOTORS', w / 2, 300, w - 170, 120, { color: CREAM, pen: 0.24 });
    write(ink, 'DELIVERIES', w / 2, 450, w - 260, 96, { color: CREAM, pen: 0.24 });
    write(ink, 'cars only', w / 2, 556, 300, 50, { color: MUSTARD, pen: 0.2 });
    worn(ink, w, h, 4711);
  },
  clampName(ink, w, h) {
    fill(ink, w, h, '#e6dcc0');
    write(ink, 'CLAMP-O-MATIC', w / 2, h / 2, w - 70, 150, { color: CORAL, outline: NIGHT, rim: 0.75, pen: 0.3 });
  },
  clampSmall(ink, w, h) {
    fill(ink, w, h, NIGHT);
    write(ink, 'Department of Normal Vehicles', w / 2, h / 2, w - 90, 46, { color: CREAM, pen: 0.17 });
  },
  hazard,
  press(ink, w, h) {
    board(ink, w, h, '#fff', '#d8342c', 12);
    write(ink, 'DO NOT', w / 2, 52, w - 60, 40, { color: '#d8342c', pen: 0.26 });
    write(ink, 'PRESS', w / 2, 108, w - 60, 46, { color: '#d8342c', pen: 0.28 });
  },
  noHands(ink, w) {
    const c = w / 2;
    ink.fillStyle = '#fff';
    ink.beginPath();
    ink.arc(c, c, c - 4, 0, 7);
    ink.fill();
    glove(ink, c + 4, c + 10, 1.5, NIGHT);
    ink.strokeStyle = '#d8342c';
    ink.lineWidth = 24;
    ink.beginPath();
    ink.arc(c, c, c - 18, 0, 7);
    ink.moveTo(c - 74, c - 74);
    ink.lineTo(c + 74, c + 74);
    ink.stroke();
  },
  benches(ink, w, h) {
    board(ink, w, h, CREAM, CORAL, 12);
    write(ink, 'MORE BENCHES', w / 2, 80, w - 70, 66, { color: NIGHT });
    write(ink, 'sit down for Handover', w / 2, 145, w - 120, 34, { color: CORAL, pen: 0.2 });
  },
  crest(ink, w) {
    const c = w / 2;
    ink.fillStyle = MUSTARD;
    ink.beginPath();
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const r = i % 2 ? c - 4 : c - 14;
      ink.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r);
    }
    ink.fill();
    ink.fillStyle = NIGHT;
    ink.beginPath();
    ink.arc(c, c, c - 26, 0, 7);
    ink.fill();
    glove(ink, c + 5, c + 2, 1.15, CREAM);
    write(ink, 'HANDOVER', c, w - 60, w - 120, 28, { color: MUSTARD, pen: 0.24 });
  },
  finish(ink, w, h) {
    fill(ink, w, h, '#fff');
    ink.fillStyle = NIGHT;
    const q = h / 4;
    for (let j = 0; j < 4; j++) for (let i = 0; i < w / q; i++) if ((i + j) % 2 && (i < 7 || i > w / q - 8)) ink.fillRect(i * q, j * q, q, q);
    write(ink, 'FINISH, FINALLY', w / 2, h / 2, w - 520, 74, { color: CORAL, outline: NIGHT, rim: 0.6 });
  },
  nana(ink, w, h) {
    board(ink, w, h, CREAM, CORAL, 8);
    write(ink, 'NANA', w / 2, h / 2, w - 60, 50, { color: CORAL });
  },
  mat(ink, w, h) {
    fill(ink, w, h, '#a9743f');
    ink.strokeStyle = '#7c5230';
    ink.lineWidth = 10;
    ink.strokeRect(10, 10, w - 20, h - 20);
    write(ink, 'WIPE YOUR', w / 2, 44, w - 60, 32, { color: '#4b2f1c' });
    write(ink, 'WHEELS', w / 2, 88, w - 70, 36, { color: '#4b2f1c' });
  },
  toot(ink, w, h) {
    board(ink, w, h, TEAL, CREAM, 10);
    write(ink, 'TOOT', w / 2, 52, w - 80, 56, { color: CREAM });
    write(ink, 'if you are nearly here', w / 2, 104, w - 50, 22, { color: CREAM, pen: 0.2 });
  },
  gingham(ink, w, h) {
    fill(ink, w, h, '#fff');
    for (let i = 0; i < 8; i += 2) {
      ink.fillStyle = 'rgba(226, 66, 58, .5)';
      ink.fillRect((i * w) / 8, 0, w / 8, h);
      ink.fillRect(0, (i * h) / 8, w, h / 8);
    }
  },
  two: (ink, w, h) => table(ink, w, h, '2'),
  three: (ink, w, h) => table(ink, w, h, '3'),
  cows(ink, w, h) {
    fill(ink, w, h, '#c89a62');
    ink.strokeStyle = '#a57a46';
    ink.lineWidth = 3;
    for (let y = 26; y < h; y += 27) {
      ink.beginPath();
      ink.moveTo(0, y);
      ink.bezierCurveTo(w * 0.3, y + 9, w * 0.6, y - 9, w, y + 4);
      ink.stroke();
    }
    write(ink, 'BO’S COWS', w / 2, 58, w - 80, 66, { color: CREAM, outline: '#5b3d20', rim: 0.6 });
    write(ink, 'please put them back', w / 2, 126, w - 130, 30, { color: '#5b3d20', pen: 0.2 });
  },
  hall(ink, w, h) {
    // Papered in stripes, lamplit, with a photograph of a car on the wall and coats with very long arms.
    const light = ink.createRadialGradient(w * 0.5, h * 0.24, 20, w * 0.5, h * 0.36, h * 0.8);
    light.addColorStop(0, '#fff0c4');
    light.addColorStop(0.5, '#f8c983');
    light.addColorStop(1, '#a8683f');
    ink.fillStyle = light;
    ink.fillRect(0, 0, w, h);
    ink.fillStyle = 'rgba(255, 122, 100, .22)';
    for (let x = 8; x < w; x += 44) ink.fillRect(x, 0, 20, h * 0.78);
    ink.fillStyle = '#7d4a2c';
    ink.fillRect(0, h * 0.78, w, h * 0.22);
    ink.fillStyle = '#a5663d';
    ink.fillRect(0, h * 0.765, w, 12);
    // The lamp.
    ink.fillStyle = '#fffbe8';
    ink.beginPath();
    ink.moveTo(w * 0.42, h * 0.2);
    ink.lineTo(w * 0.58, h * 0.2);
    ink.lineTo(w * 0.63, h * 0.31);
    ink.lineTo(w * 0.37, h * 0.31);
    ink.fill();
    ink.fillRect(w * 0.495, 0, 5, h * 0.2);
    // A beige car, framed.
    ink.fillStyle = '#6d4327';
    ink.fillRect(w * 0.1, h * 0.36, w * 0.26, h * 0.2);
    ink.fillStyle = '#dff0ea';
    ink.fillRect(w * 0.12, h * 0.38, w * 0.22, h * 0.16);
    ink.fillStyle = '#d9c8a2';
    pill(ink, w * 0.145, h * 0.45, w * 0.17, h * 0.05, 10);
    ink.fill();
    pill(ink, w * 0.18, h * 0.41, w * 0.1, h * 0.06, 12);
    ink.fill();
    ink.fillStyle = '#3a3335';
    for (const x of [0.18, 0.28]) {
      ink.beginPath();
      ink.arc(w * x, h * 0.5, 9, 0, 7);
      ink.fill();
    }
    // Pegs, and what hangs on them.
    [TEAL, CORAL, MUSTARD].forEach((c, i) => {
      const x = w * (0.68 + i * 0.105);
      ink.strokeStyle = c;
      ink.lineCap = 'round';
      ink.lineWidth = 24;
      ink.beginPath();
      ink.moveTo(x, h * 0.42);
      ink.quadraticCurveTo(x + 10, h * 0.6, x - 4 + i * 5, h * 0.75 - i * 24);
      ink.stroke();
      ink.fillStyle = '#6d4327';
      ink.beginPath();
      ink.arc(x, h * 0.4, 7, 0, 7);
      ink.fill();
    });
  },
  window(ink, w, h) {
    const light = ink.createRadialGradient(w * 0.5, h * 0.4, 10, w * 0.5, h * 0.5, h * 0.75);
    light.addColorStop(0, '#fff2cc');
    light.addColorStop(1, '#f0a75c');
    ink.fillStyle = light;
    ink.fillRect(0, 0, w, h);
    // A basket of wool on the sill.
    for (const [x, y, r, c] of [[88, 208, 24, CORAL], [126, 200, 28, TEAL], [164, 210, 22, MUSTARD]] as const) {
      ink.fillStyle = c;
      ink.beginPath();
      ink.arc(x, y, r, 0, 7);
      ink.fill();
      ink.strokeStyle = 'rgba(60, 30, 20, .28)';
      ink.lineWidth = 3;
      for (let i = -1; i <= 1; i++) {
        ink.beginPath();
        ink.ellipse(x, y, r * 0.9, r * 0.4, 0.6 + i * 0.5, 0, 7);
        ink.stroke();
      }
    }
    ink.fillStyle = '#8a5a34';
    pill(ink, 62, 218, 132, 40, 10);
    ink.fill();
    // Curtains, drawn back.
    for (const s of [-1, 1]) {
      ink.save();
      ink.translate(w / 2, 0);
      ink.scale(s, 1);
      ink.fillStyle = PINK;
      ink.beginPath();
      ink.moveTo(10, 0);
      ink.quadraticCurveTo(58, h * 0.46, 92, h * 0.6);
      ink.lineTo(104, h);
      ink.lineTo(w / 2, h);
      ink.lineTo(w / 2, 0);
      ink.fill();
      ink.strokeStyle = 'rgba(190, 70, 110, .5)';
      ink.lineWidth = 4;
      for (let i = 0; i < 4; i++) {
        ink.beginPath();
        ink.moveTo(40 + i * 24, 0);
        ink.quadraticCurveTo(72 + i * 15, h * 0.4, 98 + i * 8, h * 0.62);
        ink.stroke();
      }
      ink.fillStyle = MUSTARD;
      ink.fillRect(88, h * 0.57, 42, 12);
      ink.restore();
    }
  },
  cafe(ink, w, h) {
    board(ink, w, h, CREAM, NIGHT, 8);
    write(ink, 'CAFÉ', w / 2, 46, w - 90, 44, { color: CORAL });
    write(ink, 'back in a moment', w / 2, 96, w - 60, 24, { color: NIGHT, pen: 0.2 });
  },
  clamping(ink, w, h) {
    board(ink, w, h, MUSTARD, NIGHT, 10);
    write(ink, 'How’s my clamping?', w / 2, 62, w - 70, 50, { color: NIGHT, pen: 0.22 });
    write(ink, 'tell nobody', w / 2, 118, w - 220, 32, { color: NIGHT, pen: 0.2 });
  },
};

/** Paints the lot, a picture at a time. */
/** The number on a table. */
function table(ink: Ink, w: number, h: number, number: string): void {
  board(ink, w, h, CREAM, '#e2423a', 8);
  write(ink, 'TABLE', w / 2, 32, w - 36, 24, { color: NIGHT });
  write(ink, number, w / 2, 82, w - 40, 56, { color: '#e2423a' });
}

export function* paintSets(atlas: Atlas): Generator<void> {
  for (const [k, r] of Object.entries(AT) as [keyof typeof AT, readonly [number, number, number, number]][]) {
    atlas.paint(r[0], r[1], r[2], r[3], PAINT[k]);
    yield;
  }
  atlas.done();
}
