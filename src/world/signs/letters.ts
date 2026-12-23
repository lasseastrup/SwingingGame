/**
 * Letters one can walk round: the city's alphabet (font.ts) in sheet metal, a stroke at a time, each stroke a bar
 * with a lit face. For the names that stand on roofs.
 */
import { tone, type Dresser } from '../dressing/builder';
import { writeLine } from './font';

/** Heavy enough to read against the sky; few enough corners to stand on a roof. */
const WEIGHT = 1.9;
const STEPS = 2;

/** How wide a line of letters `size` m high is, m. */
export const lettersWidth = (text: string, size: number): number => (writeLine(text, WEIGHT, STEPS).width * size) / 10;

/**
 * Text standing in the dresser's frame, centred on x = 0, its foot at y, facing you at depth z and `deep` m thick.
 * `glow`: how much its faces shine at night.
 */
export function standLetters(d: Dresser, text: string, y: number, z: number, size: number, deep: number, colour: string | number, glow: number): void {
  const line = writeLine(text, WEIGHT, STEPS);
  const k = size / 10, half = (WEIGHT * k) / 2, x0 = -(line.width * k) / 2;
  const back = z - deep;
  for (const s of line.strokes) {
    for (let i = 0; i + 1 < s.length; i++) {
      const ax = x0 + s[i][0] * k, ay = y + s[i][1] * k, bx = x0 + s[i + 1][0] * k, by = y + s[i + 1][1] * k;
      const l = Math.hypot(bx - ax, by - ay) || 1;
      const ux = ((bx - ax) / l) * half, uy = ((by - ay) / l) * half;
      // The bar's four corners, a half-weight past its ends so the joins are filled.
      const e = i === 0 || i + 2 === s.length ? 0.82 : 0.4;
      const ea = i === 0 ? e : 0.4, eb = i + 2 === s.length ? e : 0.4;
      const p = [ax - ux * ea + uy, ay - uy * ea - ux], q = [bx + ux * eb + uy, by + uy * eb - ux];
      const r = [bx + ux * eb - uy, by + uy * eb + ux], t = [ax - ux * ea - uy, ay - uy * ea + ux];
      d.paint(colour, glow);
      d.quad([p[0], p[1], z], [q[0], q[1], z], [r[0], r[1], z], [t[0], t[1], z]);
      d.paint(tone(colour, 0.5));
      d.quad([q[0], q[1], back], [p[0], p[1], back], [t[0], t[1], back], [r[0], r[1], back]);
      d.paint(tone(colour, 0.72));
      d.quad([p[0], p[1], back], [q[0], q[1], back], [q[0], q[1], z], [p[0], p[1], z]);
      d.quad([r[0], r[1], back], [t[0], t[1], back], [t[0], t[1], z], [r[0], r[1], z]);
      if (i === 0) d.quad([t[0], t[1], back], [p[0], p[1], back], [p[0], p[1], z], [t[0], t[1], z]);
      if (i + 2 === s.length) d.quad([q[0], q[1], back], [r[0], r[1], back], [r[0], r[1], z], [q[0], q[1], z]);
    }
  }
}
