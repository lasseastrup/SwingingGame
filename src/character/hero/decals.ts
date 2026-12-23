/** The hero's sheet of lettering and little drawings (hero/strokes.ts), made once and shared. */
import { type Drawing, type StrokeSheet, arc, lines, shifted, smoothStroke, strokeSheet, textStrokes } from './strokes';

/** Drawings on the sheet, in order (the shader has the numbers). */
export const DECAL = {
  plate: 0,
  hand: 1,
  belly: 2,
  five: 3,
  taxi: 4,
  thisway: 5,
  boxface: 6,
  boxside: 7,
  boxback: 8,
  mayor: 9,
  arrows: 10,
  one: 11,
  sign: 12,
  parcel: 13,
  fernanda: 14,
  nobody: 15,
} as const;

/** A cartoon glove with its fingers spread: the car's badge. */
function hand(): [number, number][][] {
  const finger = (x: number, y: number, a: number, l: number): [number, number][] => [
    [x, y],
    [x + Math.sin(a) * l, y + Math.cos(a) * l],
  ];
  return [
    finger(-0.17, 0.02, -0.34, 0.36),
    finger(0.0, 0.05, 0.0, 0.42),
    finger(0.17, 0.02, 0.34, 0.36),
    finger(0.19, -0.16, 1.15, 0.3),
    [[-0.12, -0.02], [0.12, -0.02], [0.12, -0.18], [-0.12, -0.18], [-0.12, -0.02]],
    [[-0.05, -0.1], [0.05, -0.1]],
    [[-0.15, -0.4], [0.15, -0.4]],
  ];
}

const wheel = (x: number, y: number, r: number): [number, number][][] => [arc(x, y, r, r * 0.96, 8, 372, 20), arc(x, y, r * 0.38, r * 0.4, 0, 360, 10)];

const DRAWINGS: readonly Drawing[] = [
  { name: 'plate', width: 5.2, height: 2.4, pen: 0.36, strokes: textStrokes('HI 5', 1.62, 'centre', 1.9) },
  { name: 'hand', width: 1.1, height: 1.1, pen: 0.17, strokes: hand() },
  { name: 'belly', width: 10.4, height: 5.6, pen: 0.2, strokes: lines(['IF YOU CAN', 'READ THIS', 'I AM FLYING'], 1.12, 1.85) },
  { name: 'five', width: 1.9, height: 2.3, pen: 0.36, strokes: textStrokes('5', 1.7) },
  { name: 'taxi', width: 6.4, height: 2.1, pen: 0.36, strokes: textStrokes('TAXI', 1.6) },
  {
    name: 'thisway',
    width: 7.6,
    height: 3.6,
    pen: 0.24,
    strokes: [
      ...shifted(lines(['THIS SIDE', 'FORWARDS'], 0.95, 1.5), 0.55, 0.35),
      // Two arrows that do not agree.
      [[-3.3, -0.9], [-3.3, 1.3]],
      [[-3.7, 0.8], [-3.3, 1.35], [-2.9, 0.8]],
      [[-2.2, 1.3], [-2.2, -0.9]],
      [[-2.6, -0.4], [-2.2, -0.95], [-1.8, -0.4]],
      [[-3.5, -1.4], [3.4, -1.45]],
    ],
  },
  {
    // The front of the cardboard car: what a car looks like to somebody hiding in a box.
    name: 'boxface',
    width: 5,
    height: 3.6,
    pen: 0.13,
    strokes: [
      arc(-1.45, 0.2, 0.62, 0.6, 5, 368, 22),
      arc(1.45, 0.2, 0.62, 0.62, -20, 345, 22),
      arc(-1.35, 0.16, 0.2, 0.22, 0, 360, 10),
      arc(1.35, 0.16, 0.2, 0.22, 0, 360, 10),
      arc(0, -0.45, 0.7, 0.42, 190, 350, 14),
      [[-2.1, 1.0], [-1.55, 1.18], [-0.95, 1.05]],
      [[0.95, 1.05], [1.5, 1.2], [2.1, 0.98]],
      ...shifted(textStrokes('CAR', 0.5), 0, -1.35),
      [[-0.75, -1.02], [0.78, -1.0], [0.76, -1.7], [-0.77, -1.68], [-0.75, -1.0]],
    ],
  },
  {
    name: 'boxside',
    width: 9,
    height: 3.8,
    pen: 0.13,
    strokes: [
      ...wheel(-2.7, -1.05, 0.72),
      ...wheel(2.7, -1.05, 0.7),
      // Roof and windows in one shaky go.
      [[-3.6, 0.05], [-2.6, 0.1], [-1.9, 1.45], [1.4, 1.5], [2.3, 0.12], [3.9, 0.0]],
      [[-1.6, 0.25], [-1.35, 1.15], [-0.25, 1.17], [-0.2, 0.22], [-1.6, 0.25]],
      [[0.15, 0.22], [0.15, 1.17], [1.15, 1.16], [1.65, 0.22], [0.15, 0.22]],
      [[-0.1, -0.35], [0.3, -0.33]],
      ...shifted(textStrokes('VROOM', 0.42), 0.1, -1.0),
    ],
  },
  {
    name: 'boxback',
    width: 5,
    height: 3.6,
    pen: 0.13,
    strokes: [
      ...shifted(textStrokes('NOT A PERSON', 0.42), 0, 0.95),
      arc(-1.6, -0.1, 0.32, 0.32, 0, 365, 14),
      arc(1.6, -0.1, 0.32, 0.3, 10, 372, 14),
      ...shifted(textStrokes('HI 5', 0.55), 0, -0.6),
      [[-0.95, -0.12], [0.95, -0.1], [0.96, -1.1], [-0.94, -1.12], [-0.95, -0.12]],
      smoothStroke([[1.2, -1.3], [1.5, -1.25], [1.45, -1.5], [1.8, -1.45], [1.75, -1.65]]),
    ],
  },
  { name: 'mayor', width: 7, height: 1.8, pen: 0.26, strokes: textStrokes('MAYOR', 1.2) },
  {
    name: 'arrows',
    width: 2.6,
    height: 2.4,
    pen: 0.2,
    strokes: [
      [[-0.65, -0.55], [-0.65, 0.95]],
      [[-1.05, 0.45], [-0.65, 0.98], [-0.25, 0.45]],
      [[0.65, -0.55], [0.65, 0.95]],
      [[0.25, 0.45], [0.65, 0.98], [1.05, 0.45]],
      [[-1.1, -0.95], [1.1, -0.95]],
    ],
  },
  { name: 'one', width: 1.7, height: 2, pen: 0.42, strokes: textStrokes('1', 1.4) },
  { name: 'sign', width: 7.4, height: 5, pen: 0.4, strokes: lines(['FREE', 'FIVES'], 1.65, 2.25) },
  { name: 'parcel', width: 7, height: 4.4, pen: 0.24, strokes: [...shifted(textStrokes('TO: NANA', 0.84), 0, 1.46), ...shifted(textStrokes('NOT A', 0.95), 0, 0.24), ...shifted(textStrokes('BOMB', 0.95), 0, -1.02), [[-1.75, -1.86], [1.8, -1.9]]] },
  { name: 'fernanda', width: 9.6, height: 2.8, pen: 0.26, strokes: textStrokes('FERNANDA', 1.5) },
  { name: 'nobody', width: 7.4, height: 5.6, pen: 0.34, strokes: lines(['NOBODY', 'ON', 'BOARD'], 1.25, 1.75) },
];

/** Texels each drawing is high on the sheet. */
const HEIGHT: Record<string, number> = { plate: 72, hand: 80, belly: 100, five: 52, taxi: 46, thisway: 72, boxface: 72, boxside: 76, boxback: 72, mayor: 40, arrows: 44, one: 44, sign: 72, parcel: 56, fernanda: 40, nobody: 60 };

let sheet: StrokeSheet | null = null;

export function heroDecals(): StrokeSheet {
  sheet ??= strokeSheet(DRAWINGS, 512, (d) => HEIGHT[d.name] ?? 40);
  return sheet;
}

/** Texels each drawing is high, by index: what tells the shader how sharp it is. */
export const decalHeights = (): readonly number[] => DRAWINGS.map((d) => HEIGHT[d.name] ?? 40);

export const decalRects = (): readonly (readonly [number, number, number, number])[] => heroDecals().rects;
