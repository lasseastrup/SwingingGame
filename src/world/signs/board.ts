/**
 * The picture every video screen (and some billboards) shares: the latest photograph with its headline over it, and
 * under it the news in three rows, end to end, for the strips that run it round a corner. One canvas, one texture:
 * a new photograph is one small upload.
 */
import type { Ctx } from './icons';
import { drawIcon } from './icons';
import { writeLine, writable } from './font';
import { letter } from './paint';
import { FAME_NEWS, NEWS } from './jokes';

/** Width of the whole; its height is 5/8 of it: 4/8 photograph, 1/8 news. */
export const BOARD_ASPECT = 0.625;
export const NEWS_ROWS = 3;

/** Any text as the city's alphabet can write it: capitals, and nothing it has no letter for. */
export function plainText(text: string): string {
  const flat = text.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-');
  return [...flat].filter((c) => writable(c)).join('').replace(/\s+/g, ' ').trim();
}

function caption(c: Ctx, text: string, x: number, y: number, w: number, size: number, weight: number): void {
  const l = writeLine(text, weight);
  const wide = (l.width * size) / 10, q = Math.min(1, w / wide), k = Math.max(q, 0.66);
  const z = size * Math.min(1, q / k);
  letter(c, l, x, y - (size - z) / 2, z, weight, k);
}

/** The photograph (or, until there is one, what the paper has instead) with its headline, over the top 4/5. */
export function drawBoard(c: Ctx, w: number, image: CanvasImageSource | null, iw: number, ih: number, headline: string, fame: number): void {
  const h = w / 2;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.lineCap = c.lineJoin = 'round';
  const text = plainText(headline) || 'NOTHING HAPPENED';
  if (image) {
    // Cover the frame, a little above the middle: the car is usually there.
    const k = Math.max(w / iw, h / ih), sw = w / k, sh = h / k;
    c.drawImage(image, (iw - sw) / 2, (ih - sh) * 0.45, sw, sh, 0, 0, w, h);
    const g = c.createLinearGradient(0, h * 0.6, 0, h);
    g.addColorStop(0, 'rgba(11,16,48,0)');
    g.addColorStop(1, 'rgba(11,16,48,0.72)');
    c.fillStyle = g;
    c.fillRect(0, h * 0.6, w, h * 0.4);
  } else {
    c.fillStyle = '#1f7f86';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#2f9a9c';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      c.beginPath();
      c.moveTo(w * 0.5, h * 0.42);
      c.lineTo(w * 0.5 + Math.cos(a - 0.13) * w, h * 0.42 + Math.sin(a - 0.13) * w);
      c.lineTo(w * 0.5 + Math.cos(a + 0.13) * w, h * 0.42 + Math.sin(a + 0.13) * w);
      c.fill();
    }
    c.save();
    c.translate(w * 0.5 - h * 0.27, h * 0.12);
    c.scale((h * 0.54) / 100, (h * 0.54) / 100);
    drawIcon(c, 'clock', '#16204a', '#ef6f5e', '#fbefd9');
    c.restore();
  }
  // The strap: the paper's name on coral, the headline on navy.
  const y = h * 0.765, t = h * 0.165;
  c.fillStyle = '#0b1030';
  c.fillRect(0, y, w, t);
  c.fillStyle = '#ef6f5e';
  c.fillRect(0, y - h * 0.09, w * 0.3, h * 0.09);
  c.strokeStyle = '#fff4e0';
  caption(c, 'THE HANDOVER', w * 0.016, y - h * 0.022, w * 0.27, h * 0.05, 1.8);
  caption(c, text, w * 0.02, y + t * 0.79, w * 0.96, t * 0.6, 2);
  drawNews(c, w, h, image ? text : '', fame);
}

/** The strip: headline first, then whatever else is known, repeated to fill the rows. */
function drawNews(c: Ctx, w: number, top: number, headline: string, fame: number): void {
  const row = (w * (BOARD_ASPECT - 0.5)) / NEWS_ROWS;
  c.fillStyle = '#05060c';
  c.fillRect(0, top, w, row * NEWS_ROWS);
  const items = fame > 0.35 ? [...FAME_NEWS, ...NEWS.slice(0, 2)] : fame > 0.1 ? [FAME_NEWS[0], ...NEWS] : [...NEWS];
  if (headline) items.unshift(`${headline}!`);
  const size = row * 0.62, total = w * NEWS_ROWS, gap = row * 1.6;
  const lines: { l: ReturnType<typeof writeLine>; w: number }[] = [];
  let used = 0;
  for (const t of items) {
    const l = writeLine(plainText(t), 1.7), wide = (l.width * size) / 10 + gap;
    if (used + wide > total) continue;
    lines.push({ l, w: wide });
    used += wide;
  }
  const spare = (total - used) / Math.max(1, lines.length);
  for (let r = 0; r < NEWS_ROWS; r++) {
    c.save();
    c.beginPath();
    c.rect(0, top + r * row, w, row);
    c.clip();
    let x = spare / 2 - r * w;
    lines.forEach(({ l, w: wide }, i) => {
      c.strokeStyle = i === 0 && headline ? '#ffd9a0' : ['#ff9d6b', '#7fe6df', '#fff0d0'][i % 3];
      letter(c, l, x, top + r * row + row * 0.81, size, 1.7);
      x += wide + spare;
    });
    c.restore();
  }
}
