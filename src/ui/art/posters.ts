/** The pictures on the course posters: the hero in the middle of the thing the course is about. */
import type { ChallengeKind } from '../../contracts/modes';
import { gloveParts } from './glove';
import { area, box, disc, draw, marks, oval, part, placed, svg, tube, type Part } from './ink';
import { carFront, carSide, flag, house, needle, stopwatch, towers, TOY as T } from './props';

type Colours = [field: string, ray: string];
const CORAL: Colours = ['#ff7a66', '#ff8d7b'];
const TEAL: Colours = ['#22bdad', '#38cabb'];
const SKY: Colours = ['#48b0fb', '#63bdff'];
const PINK: Colours = ['#ff9ec4', '#ffb0d0'];
const GOLD: Colours = ['#ffc83a', '#ffd55f'];
const NIGHT: Colours = ['#3b4a9c', '#4757ae'];

/** Each kind has as many pictures as it needs to never hang beside itself. */
export const POSTER: Readonly<Record<ChallengeKind, { label: string; looks: readonly Colours[] }>> = Object.freeze({
  rings: { label: 'Ring run', looks: [CORAL, SKY, GOLD, NIGHT, TEAL] },
  lap: { label: 'Circuit', looks: [SKY] },
  summit: { label: 'Climb', looks: [PINK] },
  flow: { label: 'Flow trial', looks: [TEAL, PINK] },
});

const hoopBack = (x: number, y: number, rx: number, ry: number): Part => part({ d: oval(x, y, rx, ry), fill: T.mustard, pen: 9 });
const hoopFront = (x: number, y: number, rx: number, ry: number): Part => part(tube(`M${x} ${y - ry}A${rx} ${ry} 0 0 0 ${x} ${y + ry}`, 9, T.mustard));

function rays(colour: string, cx: number, cy: number): string {
  let d = '';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const b = a + Math.PI / 12;
    d += `M${cx} ${cy}L${(cx + 160 * Math.cos(a)).toFixed(1)} ${(cy + 160 * Math.sin(a)).toFixed(1)}L${(cx + 160 * Math.cos(b)).toFixed(1)} ${(cy + 160 * Math.sin(b)).toFixed(1)}Z`;
  }
  return `<path d="${d}" fill="${colour}"/>`;
}

const at = (parts: Part[], x: number, y: number, scale: number, turn = 0, flip = false): string => placed(draw(parts, { ink: 5 / Math.sqrt(scale) }), { x: x - 50, y: y - 50, scale, turn, flip });

const speed = (x: number, y: number): string => draw([marks(tube(`M${x} ${y}H${x + 13}`, 3.5, T.white), tube(`M${x - 6} ${y + 12}H${x + 9}`, 3.5, T.white), tube(`M${x + 2} ${y + 24}H${x + 15}`, 3.5, T.white))]);
const ring = (x: number, y: number, r: number, pen = 9, lean = 0.62): Part => part({ d: oval(x, y, r * lean, r), fill: T.mustard, pen });

/** Ring runs: through one, five at once, one over the old town, one as a bangle, and a slalom. */
function rings(i: number): string {
  switch (i % 5) {
    case 0:
      return draw([hoopBack(66, 46, 16, 31)]) + at(carSide(), 50, 50, 0.62, -8) + draw([hoopFront(66, 46, 16, 31)]) + speed(5, 38);
    case 1:
      // Down the avenue: one inside the other, with the hero in the last of them.
      return draw([part({ d: disc(50, 45, 41), fill: T.coral, pen: 10 }), part({ d: disc(50, 43, 26), fill: T.mustard, pen: 7 }), part({ d: disc(50, 41, 14), fill: T.white, pen: 5 })]) + at(carFront(), 50, 60, 0.44, 5);
    case 2:
      return at(house(T.pink, T.coral), 16, 70, 0.62) + at(house(T.sky, T.navy), 84, 72, 0.66) + draw([hoopBack(56, 36, 13, 25)]) + at(carSide(), 44, 38, 0.52, -18) + draw([hoopFront(56, 36, 13, 25)]);
    case 3:
      // Worn on the wrist.
      return (
        at(carFront(0.6), 82, 70, 0.42, -10) +
        draw([part({ d: 'M24 86A20 9 -28 0 1 44 60', fill: T.mustard, pen: 9 })]) +
        draw([part(tube('M-14 112Q18 92 37 70', 14, '#1b1f38')), marks(tube('M-16 108Q14 88 33 67', 3, '#59628f'))]) +
        placed(draw(gloveParts('open'), { ink: 6.4 }), { x: 3, y: -23, turn: 34, scale: 0.62 }, 50, 92) +
        draw([part({ d: 'M24 86A20 9 -28 0 0 44 60', fill: T.mustard, pen: 9 })])
      );
    default:
      return at(towers(), 22, 58, 0.72) + at(towers(), 86, 62, 0.66) + draw([part({ d: 'M-6 74C26 88 34 36 54 44S78 70 106 22', fill: T.white, pen: 9 }), ring(32, 62, 11, 6), ring(80, 50, 11, 6)]) + at(carSide(), 56, 34, 0.48, -14);
  }
}

function scene(kind: ChallengeKind, i: number): string {
  switch (kind) {
    case 'rings':
      return rings(i);
    case 'lap':
      return draw([part(tube('M-20 84Q50 50 120 84', 34, T.navy)), marks({ d: 'M-20 84Q50 50 120 84', fill: T.white, pen: 3 })]) + at(flag(), 82, 32, 0.6, 8) + at(carSide(), 44, 52, 0.66, -6);
    case 'summit':
      return at(needle(), 60, 50, 1.05) + at(gloveParts('grab'), 38, 40, 0.42, 62) + draw([part(tube('M24 74Q14 48 28 44', 8, '#1b1f38'))]) + at(carFront(0.5), 25, 74, 0.5, -16);
    case 'flow':
      return draw([part(tube('M-10 74C20 90 30 20 56 34S70 84 112 30', 12, T.white)), marks(tube('M-10 74C20 90 30 20 56 34S70 84 112 30', 5, T.mustard))]) + at(i % 2 ? stopwatch() : [part(area('M56 4L22 56H44L38 96L78 38H54L62 4Z', T.mustard)), marks(tube('M52 14L36 44', 4, '#fff3bd'))], 74, 40, 0.56, 12) + at(carSide(), 32, 40, 0.5, 24);
  }
}

/** A course's picture: `i` counts the courses of its kind. A locked one shows the lock. */
export function posterArt(kind: ChallengeKind, i: number, locked = false): string {
  const { looks } = POSTER[kind];
  const [field, ray] = locked ? ['#4b5583', '#566193'] : looks[i % looks.length];
  return svg(
    `<rect x="-20" y="-20" width="140" height="140" fill="${field}"/>${rays(ray, 50, 54)}${locked ? padlock() : scene(kind, i)}`,
    '0 0 100 88',
    'aria-hidden="true" preserveAspectRatio="xMidYMid slice"',
  );
}

const padlock = (): string => draw([part({ d: 'M37 46V34A13 13 0 0 1 63 34V46', fill: '#c3ccec', pen: 7 }), part(area(box(28, 44, 44, 34, 7), T.mustard)), marks(area(disc(50, 58, 5), T.ink), tube('M50 60V68', 5, T.ink))]);
