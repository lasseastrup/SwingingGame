/** What the car does for the camera, drawn: its face, and wherever its hands have got to. */
import type { HeroGesture } from '../../contracts/story';
import { gloveParts, HOSE, type GlovePose } from '../art/glove';
import { area, disc, draw, fine, marks, moved, part, svg, tube, type Part } from '../art/ink';
import { carFront, heart, shift } from '../art/props';

/** A hand with its wrist at (x, y). */
const hand = (pose: GlovePose, x: number, y: number, turn: number, flip = false, size = 0.44): Part[] =>
  moved(gloveParts(pose), { x: x - 50, y: y - 92, turn, scale: size, flip }, 50, 92);
/** Arms behind the car, or in front of it. */
const arms = (...d: string[]): Part => part(...d.map((p) => tube(p, 7, HOSE)));
const car = (look = 0, x = 0, y = 16, turn = 0): Part[] => moved(carFront(look), { x, y, turn, scale: 0.7 });
const lines = (d: string, colour = '#0b1030'): Part => marks(tube(d, 3.6, colour));

const ART: Partial<Record<HeroGesture | 'none', () => Part[]>> = {
  none: () => [arms('M27 66Q12 72 16 86', 'M73 66Q88 72 84 86'), ...hand('fist', 16, 82, 176, true, 0.34), ...hand('fist', 84, 82, 184, false, 0.34), ...car()],
  wave: () => [arms('M73 66Q92 62 86 42'), ...hand('open', 86, 44, 14), ...car(1), lines('M63 14Q66 8 72 6'), lines('M99 22Q100 15 97 9')],
  peace: () => [arms('M73 66Q92 62 84 44'), ...car(0, -4), ...hand('peace', 84, 48, 12, false, 0.5)],
  thumbsUp: () => [arms('M73 66Q94 74 84 60'), ...car(0, -5), ...hand('thumb', 80, 74, 4, false, 0.52)],
  jazz: () => [arms('M27 66Q8 62 12 46', 'M73 66Q92 62 88 46'), ...hand('open', 12, 48, -20, true), ...hand('open', 88, 48, 20), ...car(), lines('M36 16L32 8M50 13V4M64 16L68 8')],
  heart: () => [arms('M27 66Q10 50 30 34', 'M73 66Q90 50 70 34'), ...car(), ...moved(heart(), { y: -31, scale: 0.42 }), ...hand('fist', 27, 40, 34, true, 0.34), ...hand('fist', 73, 40, -34, false, 0.34)],
  flex: () => [arms('M27 70Q0 74 10 48', 'M73 70Q100 74 90 48'), part(area(disc(9, 66, 9), HOSE), area(disc(91, 66, 9), HOSE)), ...hand('fist', 11, 50, 12, true, 0.42), ...hand('fist', 89, 50, -12, false, 0.42), ...car()],
  point: () => [arms('M73 68Q80 70 82 62'), ...car(3, -14), ...hand('point', 66, 58, 82, false, 0.5)],
  hug: () => [...car(0, 0, 8), arms('M27 58Q2 60 14 84', 'M73 58Q98 60 86 84'), ...hand('open', 16, 90, 38, true, 0.5), ...hand('open', 84, 90, -38, false, 0.5)],
  bow: () => [arms('M70 70Q92 60 94 40'), ...hand('open', 93, 44, 40, false, 0.36), ...car(0, -4, 20, -16), ...hand('open', 52, 100, -24, true, 0.42)],
  dance: () => [arms('M27 64Q8 56 20 38', 'M74 70Q96 76 92 86'), ...hand('point', 20, 42, -10, true, 0.42), ...hand('open', 90, 80, 150, false, 0.4), ...car(0, 0, 16, 9), lines('M80 26V8L94 5V22'), marks(area(disc(76, 27, 5), '#0b1030'), area(disc(90, 23, 5), '#0b1030'))],
  think: () => [...car(2, -4, 8), arms('M72 72Q92 92 62 96'), ...hand('point', 62, 100, -8, true, 0.44), marks(area(disc(82, 24, 3), '#0b1030'), area(disc(89, 15, 4.4), '#0b1030'))],
  shrug: () => [arms('M27 68Q8 72 14 60', 'M73 68Q92 72 86 60'), ...hand('open', 20, 62, -72, true, 0.44), ...hand('open', 80, 62, 72, false, 0.44), ...car(0, 0, 18)],
  facepalm: () => [...car(0, 0, 14), arms('M73 68Q100 84 80 62'), ...hand('open', 84, 66, -58, false, 0.56)],
  coverEyes: () => [...car(0, 0, 14), arms('M27 72Q4 88 22 72', 'M73 72Q96 88 78 72'), ...hand('open', 20, 78, 34, true, 0.5), ...hand('open', 80, 78, -34, false, 0.5)],
  salute: () => [...car(0, -4), arms('M69 66Q104 66 92 40'), ...hand('open', 94, 46, -62, false, 0.48)],
  stretch: () => [arms('M29 60Q14 40 32 28', 'M71 60Q86 40 68 28'), ...hand('fist', 32, 32, 6, true, 0.42), ...hand('fist', 68, 32, -6, false, 0.42), ...car(0, 0, 20), lines('M14 24L8 19M12 34H4M86 24L92 19M88 34H96')],
  sneeze: () => [...car(0, -6, 10), arms('M69 70Q92 92 66 86'), ...hand('fist', 72, 92, -70, false, 0.44), fine(area(disc(82, 40, 3.4), '#6cc6ff'), area(disc(92, 50, 4.2), '#6cc6ff'), area(disc(91, 33, 2.8), '#6cc6ff'))],
};

export function poseSvg(id: HeroGesture | null): string {
  const parts = (ART[id ?? 'none'] ?? ART.none!)();
  return svg(draw(shift(parts, 0, -3), { ink: 4.4 }), '-7 -7 114 114');
}

/** Nobody there: the place where it was. */
export function goneSvg(): string {
  const parts = shift(car(), 0, -3);
  return svg(`<g opacity=".5">${draw(parts, { ink: 3, flat: '#c9d1f2' })}</g><path d="M50 30v26M50 69v.1" fill="none" stroke="#0b1030" stroke-width="9" stroke-linecap="round" transform="rotate(8 50 50)" opacity="0"/>`, '-7 -7 114 114');
}
