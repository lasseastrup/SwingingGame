/**
 * What is written in the sky, painted once into its atlas (2048 units a side, half that in pixels on
 * every tier: nobody reads a blimp from a metre away for long).
 *
 *   0 … 256      the blimp's belly and chin
 *   256 … 768    its fin, the sign by the cord, a doormat, a plaster
 *   768 … 1408   the balloons' bands, 1536 × 160 each
 *   1536 … 1792  (right-hand column) the lawn on top, 256 × 1024, and a square of knitting
 */
import { letter, pill, rect, type Atlas, type Ink } from '../kit/atlas';

const INK = '#1d2140';
const CREAM = '#fdf4e0';

/** Round each balloon, twice. The last of them flies the other way up. */
export const BANDS = ['HOT AIR, FRESH DAILY', 'NO BRAKES. NEVER HAD ANY.', 'NANA MADE THIS', 'THIS WAY UP'] as const;

export const SKY_PICTURE = {
  bottom: rect(0, 0, 1024, 256, 3),
  front: rect(1024, 0, 768, 256, 3),
  back: rect(0, 256, 512, 512, 3),
  cord: rect(512, 256, 640, 256, 3),
  mat: rect(512, 512, 384, 192, 3),
  plaster: rect(1152, 256, 384, 160, 3),
  bands: BANDS.map((_, i) => rect(0, 768 + i * 160, 1536, 160, 3)),
  lawn: rect(1536, 256, 256, 1024, 3),
  knit: rect(1536, 1280, 256, 256, 2),
} as const;

/** White paint on grass, rolled on by hand: TOP, for whoever comes from that side; and again from the other. */
function lawn(ink: Ink, w: number, h: number): void {
  ink.strokeStyle = ink.fillStyle = 'rgba(253,250,240,0.92)';
  ink.lineWidth = 7;
  ink.strokeRect(20, 26, w - 40, h - 52);
  ink.beginPath();
  ink.arc(w / 2, h / 2, 84, 0, Math.PI * 2);
  ink.stroke();
  ink.beginPath();
  ink.moveTo(20, h / 2);
  ink.lineTo(w - 20, h / 2);
  ink.stroke();
  for (const end of [0, 1]) {
    ink.save();
    ink.translate(w / 2, end === 0 ? h * 0.17 : h * 0.83);
    if (end === 0) ink.rotate(Math.PI);
    // Stretched along the way one drives, like all lettering on the ground.
    ink.scale(1, 2.1);
    letter(ink, 'TOP', 0, 0, w - 70, 100, { color: 'rgba(253,250,240,0.95)' });
    ink.restore();
  }
}

/** Four by four stitches: a light and a dark side to each, over whatever colour the wool is. */
function knit(ink: Ink, w: number, h: number): void {
  const n = 4;
  const s = w / n, r = h / n;
  ink.lineCap = 'round';
  for (let j = -1; j <= n; j++) {
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * s, y = (j + 0.5) * r;
      for (const side of [-1, 1]) {
        ink.strokeStyle = 'rgba(30,14,40,0.34)';
        ink.lineWidth = 15;
        ink.beginPath();
        ink.moveTo(x + side * s * 0.4, y - r * 0.4);
        ink.lineTo(x + side * s * 0.06, y + r * 0.52);
        ink.stroke();
        ink.strokeStyle = side < 0 ? 'rgba(255,255,255,0.32)' : 'rgba(255,255,255,0.18)';
        ink.lineWidth = 9;
        ink.beginPath();
        ink.moveTo(x + side * s * 0.34, y - r * 0.4);
        ink.lineTo(x + side * s * 0.13, y + r * 0.34);
        ink.stroke();
      }
    }
  }
}

export function* paintSkyAtlas(atlas: Atlas): Generator<void> {
  atlas.paint(0, 0, 1024, 256, (ink, w, h) => letter(ink, 'BOTTOM', w / 2, h * 0.53, w - 40, 236, { color: INK, spacing: 0.02 }));
  atlas.paint(1024, 0, 768, 256, (ink, w, h) => letter(ink, 'FRONT', w / 2, h * 0.53, w - 40, 236, { color: INK, spacing: 0.02 }));
  yield;
  atlas.paint(0, 256, 512, 512, (ink, w, h) => {
    letter(ink, 'BACK', w / 2, h * 0.3, w - 30, 190, { color: CREAM });
    letter(ink, 'SOON', w / 2, h * 0.69, w - 30, 190, { color: CREAM });
  });
  yield;
  atlas.paint(512, 256, 640, 256, (ink, w, h) => {
    ink.fillStyle = CREAM;
    ink.fillRect(0, 0, w, h);
    ink.strokeStyle = '#c8443f';
    ink.lineWidth = 12;
    pill(ink, 16, 16, w - 32, h - 32, 30);
    ink.stroke();
    letter(ink, 'DO NOT PULL', w / 2, h * 0.42, w - 90, 104, { color: '#c8443f' });
    letter(ink, 'it only encourages it', w / 2, h * 0.74, w - 110, 48, { color: INK, weight: 700 });
  });
  atlas.paint(512, 512, 384, 192, (ink, w, h) => {
    ink.fillStyle = '#a8744c';
    ink.fillRect(0, 0, w, h);
    ink.strokeStyle = 'rgba(60,34,22,0.8)';
    ink.lineWidth = 8;
    ink.strokeRect(14, 14, w - 28, h - 28);
    letter(ink, 'WELCOME', w / 2, h * 0.4, w - 70, 72, { color: '#3c2216' });
    letter(ink, '(BRIEFLY)', w / 2, h * 0.7, w - 90, 44, { color: '#3c2216', weight: 800 });
  });
  yield;
  atlas.paint(1152, 256, 384, 160, (ink, w, h) => {
    ink.fillStyle = '#f0c3a0';
    ink.fillRect(0, 0, w, h);
    ink.fillStyle = '#f8dcc2';
    pill(ink, w * 0.32, h * 0.14, w * 0.36, h * 0.72, 16);
    ink.fill();
    ink.fillStyle = 'rgba(120,70,50,0.4)';
    for (const x of [0.07, 0.15, 0.23, 0.77, 0.85, 0.93]) {
      for (const y of [0.25, 0.5, 0.75]) {
        ink.beginPath();
        ink.arc(w * x, h * y, 6, 0, Math.PI * 2);
        ink.fill();
      }
    }
  });
  yield;
  for (let i = 0; i < BANDS.length; i++) {
    atlas.paint(0, 768 + i * 160, 1536, 160, (ink, w, h) => {
      ink.fillStyle = i === 1 ? INK : CREAM;
      ink.fillRect(0, 0, w, h);
      const color = ['#b8324c', CREAM, '#6e4d80', '#35577d'][i];
      ink.fillStyle = color;
      ink.fillRect(0, 7, w, 9);
      ink.fillRect(0, h - 16, w, 9);
      for (const half of [0.25, 0.75]) letter(ink, BANDS[i], w * half, h * 0.52, w / 2 - 90, 104, { color, spacing: 0.02 });
      for (const at of [0, 0.5, 1]) {
        ink.save();
        ink.translate(w * at, h / 2);
        ink.rotate(Math.PI / 4);
        ink.fillRect(-15, -15, 30, 30);
        ink.restore();
      }
    });
    yield;
  }
  atlas.paint(1536, 256, 256, 1024, lawn);
  yield;
  atlas.paint(1536, 1280, 256, 256, knit);
  yield;
}
