/**
 * The hero's hands: white gloves on black rubber hose. They press the buttons, point at the focused
 * one, hold the title cards and hand out the stickers, so there is one set of them, in every pose, on
 * a 100 × 100 grid with the wrist at the bottom middle (50, 100) and the fingers up.
 */
import { area, box, disc, draw, fine, marks, oval, part, placed, svg, tube, type Affine, type DrawOptions, type Part } from './ink';

export type GlovePose = 'open' | 'fist' | 'grab' | 'point' | 'thumb' | 'peace' | 'rock' | 'pinch';

const WHITE = '#ffffff';
const SHADE = '#cfd8f2';
const LINE = '#0b1030';
export const HOSE = '#1b1f38';
export const HOSE_LIGHT = '#59628f';

/** The rolled cuff, over the wrist. */
const cuff = (white: string, shade: string): Part[] => [
  part(area(box(30, 80, 40, 15, 7.5), white)),
  marks(tube('M37 91H63', 3, shade)),
];

function parts(pose: GlovePose, white: string, shade: string): Part[] {
  const finger = 17;
  switch (pose) {
    case 'open':
      return [
        part(
          tube('M67 70L88 54', 16, white),
          tube('M38 52L27 22', finger, white),
          tube('M50 48V13', finger, white),
          tube('M62 52L74 24', finger, white),
          area(oval(50, 63, 23, 21), white),
        ),
        marks(tube('M35 68C39 80 60 82 66 72', 3.4, shade), tube('M40 60C46 56 55 56 60 60', 3, shade)),
        ...cuff(white, shade),
      ];
    case 'fist':
      return [
        part(
          tube('M34 47V54', 15, white),
          tube('M45 42V54', 15, white),
          tube('M56 42V54', 15, white),
          tube('M67 47V54', 15, white),
          area(box(27, 46, 48, 38, 15), white),
        ),
        marks(tube('M39.5 44V55', 3.2, LINE), tube('M50.5 40V55', 3.2, LINE), tube('M61.5 44V55', 3.2, LINE)),
        fine(tube('M31 67C38 60 48 60 58 64', 13, white)),
        ...cuff(white, shade),
      ];
    case 'grab':
      // Closed round something, fingertips toward us.
      return [
        part(
          area(oval(50, 58, 25, 23), white),
          tube('M33 43L31 60', 16, white),
          tube('M45 37L44 58', 16, white),
          tube('M57 37L57 58', 16, white),
          tube('M69 43L70 60', 16, white),
        ),
        marks(tube('M38.5 40L37.5 62', 3.2, LINE), tube('M51 35V61', 3.2, LINE), tube('M63 40L63.5 62', 3.2, LINE)),
        fine(tube('M28 76C38 82 48 80 57 73', 13, white)),
        ...cuff(white, shade),
      ];
    case 'point':
      return [
        part(
          tube('M41 52V13', finger, white),
          tube('M56 47V54', 15, white),
          tube('M67 50V56', 15, white),
          area(box(28, 47, 47, 37, 15), white),
        ),
        marks(tube('M50 48V57', 3.2, LINE), tube('M61.5 47V57', 3.2, LINE)),
        fine(tube('M31 68C38 60 49 60 60 65', 13, white)),
        ...cuff(white, shade),
      ];
    case 'peace':
      return [
        part(
          tube('M41 52L30 15', finger, white),
          tube('M53 50L64 14', finger, white),
          tube('M67 52V57', 15, white),
          area(box(28, 48, 47, 36, 15), white),
        ),
        marks(tube('M61 50V58', 3.2, LINE)),
        fine(tube('M31 68C38 61 49 61 60 66', 13, white)),
        ...cuff(white, shade),
      ];
    case 'rock':
      return [
        part(
          tube('M35 52L29 18', finger, white),
          tube('M67 52L73 20', finger, white),
          tube('M51 47V54', 15, white),
          tube('M71 70L90 60', 14, white),
          area(box(27, 48, 48, 36, 15), white),
        ),
        marks(tube('M43.5 47V56', 3.2, LINE), tube('M59 47V56', 3.2, LINE)),
        ...cuff(white, shade),
      ];
    case 'thumb':
      return [
        part(
          tube('M38 50C38 38 42 30 41 18', 17, white),
          area(box(26, 46, 44, 38, 14), white),
          tube('M58 50H71', 12, white),
          tube('M58 60H73', 12, white),
          tube('M58 70H71', 12, white),
          tube('M56 79H67', 11, white),
        ),
        marks(tube('M57 55H75', 3, LINE), tube('M57 65H76', 3, LINE), tube('M57 74.5H73', 3, LINE)),
        ...cuff(white, shade),
      ];
    case 'pinch':
      // Thumb and finger meet: holding a sticker by its edge, a paper by its corner.
      return [
        part(
          tube('M62 52L74 30', 15, white),
          tube('M52 48L58 18', 15, white),
          tube('M40 54C30 42 28 30 36 20', 15, white),
          tube('M32 66C20 54 18 36 33 22', 14, white),
          area(oval(50, 64, 23, 20), white),
        ),
        marks(tube('M36 70C42 78 58 78 64 70', 3.2, shade)),
        ...cuff(white, shade),
      ];
  }
}

export interface GloveOptions extends DrawOptions {
  /** The glove's colour, for the garage; white by default. */
  colour?: string;
  shade?: string;
  /** Without the creases of the palm, for something written on it. */
  plain?: boolean;
}

/** A glove as markup in its 100 × 100 box. */
export function glove(pose: GlovePose, o: GloveOptions = {}): string {
  const all = parts(pose, o.colour ?? WHITE, o.shade ?? SHADE);
  // The creases are the open hand's second part.
  if (o.plain && pose === 'open') all.splice(1, 1);
  return draw(all, { ink: 4.4, ...o });
}

/** The glove's parts, for drawings that build on it. */
export const gloveParts = (pose: GlovePose, colour = WHITE, shade = SHADE): Part[] => parts(pose, colour, shade);

export function gloveSvg(pose: GlovePose, o: GloveOptions = {}): string {
  return svg(glove(pose, o), '0 0 100 100');
}

/** A length of hose along a path: black rubber with a line of light. */
export function hose(d: string, width = 15, o: DrawOptions = {}): string {
  const ink = o.ink ?? 4.4;
  const rim = o.rim ?? 0;
  const s = (colour: string, w: number, extra = '') => `<path d="${d}" fill="none" stroke="${colour}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${extra}/>`;
  return (
    (rim > 0 ? s(o.rimColour ?? '#ffffff', width + 2 * (ink + rim)) : '') +
    s(LINE, width + 2 * ink) +
    s(HOSE, width) +
    s(HOSE_LIGHT, width * 0.2, ` transform="translate(${-width * 0.2} ${-width * 0.16})" stroke-opacity="0.85"`)
  );
}

/** An arm reaching up out of the bottom of its picture: `length` of hose under a glove. */
export function armSvg(pose: GlovePose, length: number, o: GloveOptions & Affine = {}): string {
  const h = 100 + length;
  const g = placed(glove(pose, o), { turn: o.turn, flip: o.flip }, 50, 92);
  return svg(hose(`M50 ${h + 10}V92`, 17, o) + g, `-6 -6 112 ${h}`, 'aria-hidden="true" preserveAspectRatio="xMidYMin meet"');
}

/** Small speed lines beside a hand that is moving. */
export function swish(): string {
  return `<g fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round"><path d="M8 30C4 40 4 52 8 62"/><path d="M-4 36C-7 43 -7 50 -4 57"/></g>`;
}

export { disc };
