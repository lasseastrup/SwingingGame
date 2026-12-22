/**
 * The prop cupboard: everything the title cards, the stickers, the map and the newspaper draw, each on
 * a 100 × 100 grid. One of each thing, so the pizza on the title card is the pizza in the album.
 */
import { area, box, disc, fine, marks, oval, part, poly, star, tube, type Part, type Shape } from './ink';

/** The toy box: the game's colours, flat, each with its shade. */
export const TOY = Object.freeze({
  ink: '#0b1030',
  white: '#ffffff',
  paper: '#fff4dc',
  cream: '#ffe9c4',
  tan: '#e6c08c',
  coral: '#ff6b57',
  coralD: '#d9442f',
  teal: '#19c6b5',
  tealD: '#0b8f83',
  mustard: '#ffcf3f',
  mustardD: '#eda11d',
  orange: '#ff9f2e',
  orangeD: '#e07912',
  cherry: '#e0334a',
  cherryD: '#ab1e36',
  sky: '#6cc6ff',
  skyD: '#2f86d8',
  navy: '#26315f',
  navyL: '#4a5a9a',
  pink: '#ff9ec4',
  pinkD: '#ec6399',
  green: '#5cc46a',
  greenD: '#2f8f4a',
  brown: '#8a5230',
  brownD: '#623619',
  grey: '#aab4d4',
  greyD: '#6d779c',
  purple: '#8d7bff',
  purpleD: '#5f4cd0',
  skin1: '#ffd9b8',
  skin2: '#e9ae7c',
  skin3: '#b97a4c',
  skin4: '#7d4a2c',
});
const T = TOY;

/** A pair of eyes looking `look` (−1…1): white, pupil, glint. */
export function eyes(x: number, y: number, gap: number, r: number, look = 0, lookY = 0): Part[] {
  const one = (cx: number): Shape[] => [
    area(disc(cx + look * r * 0.35, y + lookY * r * 0.35, r * 0.56), T.ink),
    area(disc(cx + look * r * 0.35 - r * 0.18, y + lookY * r * 0.35 - r * 0.22, r * 0.19), T.white),
  ];
  return [fine(area(disc(x - gap / 2, y, r), T.white), area(disc(x + gap / 2, y, r), T.white)), marks(...one(x - gap / 2), ...one(x + gap / 2))];
}

export const smile = (x: number, y: number, w: number, pen = 4, deep = 0.55): Part => marks(tube(`M${x - w / 2} ${y}Q${x} ${y + w * deep} ${x + w / 2} ${y}`, pen, T.ink));

// ---------------------------------------------------------------------------------------------
// The hero

/** The car from the front: headlight eyes, cherry bumper. `arms` are the drawing's own business. */
export function carFront(look = 0, body: string = T.orange, shade: string = T.orangeD): Part[] {
  return [
    part(area(box(17, 72, 15, 18, 5), T.navy), area(box(68, 72, 15, 18, 5), T.navy)),
    part(area('M29 44L35 22Q37 16 43 16H57Q63 16 65 22L71 44Z', body), area(box(11, 40, 78, 38, 13), body)),
    fine(area('M35 42L40 25Q41 22 44 22H56Q59 22 60 25L65 42Z', T.sky)),
    marks(area('M40 40L44 25H50L45 40Z', '#c9efff')),
    marks(area(box(14, 62, 72, 6, 3), shade)),
    ...eyes(50, 54, 44, 11.5, look),
    fine(area(box(9, 68, 82, 13, 6.5), T.cherry)),
    marks(tube('M18 72H56', 3, '#ff8f9e')),
    fine(area(box(41, 70, 18, 8, 2), T.paper)),
  ];
}

/** The car from the side, nose to the right. */
export function carSide(body: string = T.orange, shade: string = T.orangeD): Part[] {
  return [
    part(area('M24 48L33 27Q35 23 40 23H62Q67 23 70 27L81 48Z', body), area(box(7, 44, 86, 28, 11), body)),
    fine(area('M33 45L40 31Q41 29 43 29H52V45Z', T.sky), area('M57 45V29H61Q63 29 65 31L74 45Z', T.sky)),
    marks(area(box(10, 59, 80, 6, 3), shade)),
    fine(area(box(3, 60, 15, 10, 5), T.cherry), area(box(82, 60, 15, 10, 5), T.cherry)),
    fine(area(disc(84, 53, 5.5), T.white)),
    marks(area(disc(86, 53, 2.8), T.ink)),
    ...wheel(27, 74, 12.5),
    ...wheel(73, 74, 12.5),
  ];
}

export function wheel(x: number, y: number, r: number): Part[] {
  return [part(area(disc(x, y, r), T.navy)), marks(area(disc(x, y, r * 0.55), T.cream), area(disc(x, y, r * 0.22), T.ink))];
}

// ---------------------------------------------------------------------------------------------
// The missions' things

export function pizzaSlice(): Part[] {
  return [
    part(area('M14 24Q50 6 86 24L54 90Q50 97 46 90Z', T.mustard)),
    fine(area('M9 22Q50 0 91 22Q95 28 90 32Q50 13 10 32Q5 28 9 22Z', '#d98a3c')),
    marks(tube('M20 22Q50 9 80 22', 3, '#f0b061')),
    fine(area(disc(39, 38, 7.5), T.cherry), area(disc(61, 42, 7.5), T.cherry), area(disc(49, 62, 7), T.cherry)),
    marks(area(disc(37, 36, 2.4), '#ff8292'), area(disc(59, 40, 2.4), '#ff8292'), area(disc(47, 60, 2.2), '#ff8292'), tube('M47 28L52 27', 3.4, T.green), tube('M55 53L59 56', 3.4, T.green)),
  ];
}

/** A leaning tower of pizza boxes. */
export function pizzaTower(): Part[] {
  const one = (x: number, y: number, lean: number): Part[] => [
    part(area(poly(x, y, x + 58, y + lean, x + 58, y + 15 + lean, x, y + 15), T.paper)),
    marks(tube(`M${x + 5} ${y + 5}L${x + 53} ${y + 5 + lean}`, 2.4, T.tan), area(disc(x + 29, y + 9 + lean / 2, 3), T.coral)),
  ];
  return [...one(18, 78, 0), ...one(23, 60, -1), ...one(20, 42, 1), ...one(26, 24, -2), ...one(22, 7, 2)];
}

/** Mayor Biggs's hat: mostly height. */
export function topHat(): Part[] {
  return [
    part(area('M29 82L25 10Q50 1 75 10L71 82Z', T.navy)),
    marks(tube('M33 16L36 60', 4.5, T.navyL)),
    fine(area('M28.4 66Q50 74 71.6 66L71 82Q50 88 29 82Z', T.coral)),
    fine(area(oval(50, 84, 44, 10), T.navy)),
    marks(tube('M14 82Q30 90 52 90', 3, T.navyL)),
  ];
}

export function ticket(lines = true): Part[] {
  const out: Part[] = [
    part(area('M20 8H80V88L73 83L66 90L58 83L50 90L42 83L34 90L27 83L20 88Z', T.paper)),
    marks(area(box(20, 8, 60, 15, 1), T.coral)),
  ];
  if (lines) out.push(marks(tube('M29 34H71', 3.6, T.greyD), tube('M29 44H63', 3.6, T.greyD), tube('M29 54H69', 3.6, T.greyD), tube('M31 70C36 62 40 76 45 68S54 66 57 72', 3, T.skyD), area(disc(64, 67, 7), T.cherry)));
  return out;
}

export function clamp(): Part[] {
  return [
    ...wheel(52, 56, 33),
    part(area('M12 34Q10 16 30 14L70 12Q88 14 86 32L84 44H68L66 32H34L32 44H14Z', T.mustard)),
    fine(area(box(39, 40, 26, 26, 6), T.mustardD)),
    marks(area(disc(52, 50, 4.5), T.ink), tube('M52 52V60', 4, T.ink), tube('M24 24H74', 4, '#ffe795')),
  ];
}

/** A cow, face on. She is fine. */
export function cow(): Part[] {
  return [
    part(tube('M24 40L8 34', 13, T.pink), tube('M76 40L92 34', 13, T.pink)),
    fine(tube('M32 22C28 16 28 10 32 6', 7, T.cream), tube('M68 22C72 16 72 10 68 6', 7, T.cream)),
    part(area('M28 28Q50 10 72 28Q78 50 70 70H30Q22 50 28 28Z', T.white)),
    marks(area('M28 28Q36 19 48 18Q54 38 40 46Q28 46 25.5 40Q26 33 28 28Z', T.navy)),
    ...eyes(50, 42, 26, 6.4),
    part(area(box(22, 58, 56, 34, 17), T.pink)),
    marks(area(oval(39, 72, 3.6, 5), T.pinkD), area(oval(61, 72, 3.6, 5), T.pinkD)),
    smile(50, 80, 20, 3.4, 0.4),
  ];
}

/** The Moon, `awake` or not. */
export function moonFace(awake = true, face: string = '#fff1c9', shade: string = '#ecd49a'): Part[] {
  return [
    part(area(disc(50, 50, 40), face)),
    marks(area('M50 90A40 40 0 0 0 76 19.6A44 44 0 0 1 30 84.7A40 40 0 0 0 50 90Z', shade), area(disc(28, 34, 5), shade), area(disc(38, 22, 3.4), shade), area(disc(67, 72, 5.4), shade), area(disc(24, 62, 3.6), shade)),
    ...(awake ? eyes(50, 46, 30, 7) : [marks(tube('M28 46Q35 52 42 46', 4, T.ink), tube('M58 46Q65 52 72 46', 4, T.ink))]),
    marks(area(oval(29, 60, 5.5, 3.6), '#ffb3a0'), area(oval(71, 60, 5.5, 3.6), '#ffb3a0')),
    awake ? smile(50, 60, 20, 4, 0.7) : marks(area(oval(50, 65, 4.4, 5.4), T.ink)),
  ];
}

/** The disguise: a cardboard box with a car drawn on it by somebody in a hurry. */
export function disguiseBox(): Part[] {
  return [
    part(area(poly(4, 30, 96, 30, 96, 92, 4, 92), '#d9a566')),
    part(area(poly(4, 30, 18, 16, 60, 16, 50, 30), '#e8bd82'), area(poly(50, 30, 60, 16, 86, 16, 96, 30), '#c98f50')),
    marks(area(box(44, 30, 12, 62, 0), '#e9c38c')),
    marks(
      tube('M20 66H80V56Q80 52 72 51L63 42H40L32 51Q20 52 20 58Z', 3.4, T.skyD),
      tube('M27 68A6 6 0 1 0 39 68A6 6 0 1 0 27 68', 3.4, T.skyD),
      tube('M61 68A6 6 0 1 0 73 68A6 6 0 1 0 61 68', 3.4, T.skyD),
      tube('M51 43V52', 3, T.skyD),
    ),
  ];
}

/** Two legs in stockings and good shoes, walking. The professional's. */
export function legs(): Part[] {
  return [
    part(tube('M38 10C36 34 34 44 40 60C42 68 40 76 38 82', 13, T.coral), tube('M64 10C68 32 74 42 68 58C64 68 68 76 72 80', 13, T.coral)),
    marks(tube('M36 22C35 34 34 44 38 54', 3, '#ff9c8b'), tube('M66 22C69 34 72 42 68 52', 3, '#ff9c8b')),
    part(area('M28 78H46V84Q46 92 38 92H14Q12 84 28 78Z', T.navy), area('M64 76H81L92 84Q94 91 84 91H62Z', T.navy)),
    marks(tube('M20 88H38', 3, T.navyL), tube('M68 87H84', 3, T.navyL)),
  ];
}

// ---------------------------------------------------------------------------------------------
// Handover's small population

/** Mister Business, sitting. He is on top of something; the drawing says what. */
export function cat(): Part[] {
  return [
    part(tube('M72 82C92 82 92 60 82 54', 9, T.navy)),
    part(area('M30 92Q24 60 40 52H60Q76 60 70 92Z', T.navy)),
    marks(area('M41 92Q36 66 50 58Q64 66 59 92Z', T.white)),
    part(area('M25 20L30 4L44 14H56L70 4L75 20Q82 34 74 46Q64 58 50 58Q36 58 26 46Q18 34 25 20Z', T.navy)),
    marks(area('M38 57Q33 46 43 41Q50 34 57 41Q67 46 62 57Q50 61 38 57Z', T.white)),
    marks(area(poly(30, 11, 33, 20, 40, 15), T.pink), area(poly(70, 11, 67, 20, 60, 15), T.pink)),
    fine(area(oval(37, 33, 7, 6), T.mustard), area(oval(63, 33, 7, 6), T.mustard)),
    marks(area(oval(37, 33, 2, 5), T.ink), area(oval(63, 33, 2, 5), T.ink), area('M46 42H54L50 47Z', T.pinkD), tube('M50 47Q46 53 42 50', 2.4, T.ink), tube('M50 47Q54 53 58 50', 2.4, T.ink)),
    // The tie is why nobody asks what he does.
    fine(area('M46 60H54L52 66L56 80L50 86L44 80L48 66Z', T.cherry)),
  ];
}

export function pigeon(): Part[] {
  return [
    marks(tube('M46 80V92', 4, T.orangeD), tube('M56 80V92', 4, T.orangeD)),
    part(area('M12 58L34 46Q38 26 54 24Q70 22 74 36L86 42L75 47Q76 78 50 82Q30 82 24 66Z', T.grey)),
    marks(area('M30 58Q44 50 58 56Q56 74 38 74Q28 70 30 58Z', T.greyD), tube('M58 38Q66 46 74 44', 5, T.teal)),
    fine(area(disc(64, 33, 4.6), T.white)),
    marks(area(disc(65.4, 33, 2.4), T.ink)),
  ];
}

// ---------------------------------------------------------------------------------------------
// Street furniture, and things found on it

export function bus(): Part[] {
  return [
    part(area(box(8, 14, 84, 66, 10), T.coral)),
    fine(area(box(15, 22, 18, 20, 4), T.sky), area(box(37, 22, 18, 20, 4), T.sky), area(box(59, 22, 26, 20, 4), T.sky)),
    marks(area(box(8, 50, 84, 7, 0), T.paper), area(box(72, 60, 14, 6, 3), T.mustard), area('M19 40L24 24H28L23 40Z', '#c9efff'), area('M63 40L68 24H73L68 40Z', '#c9efff')),
    ...wheel(28, 80, 11),
    ...wheel(72, 80, 11),
  ];
}

export function hydrant(): Part[] {
  return [
    part(area(box(24, 82, 52, 11, 4), T.cherryD), area(box(16, 45, 68, 17, 7), T.cherry), area(box(30, 32, 40, 54, 5), T.cherry), area('M30 34Q32 14 50 12Q68 14 70 34Z', T.cherry)),
    fine(area(box(25, 30, 50, 9, 4.5), T.cherryD), area(box(44, 4, 12, 11, 3), T.cherryD), area(disc(50, 56, 10), T.cream)),
    marks(area(disc(50, 56, 4.4), T.greyD), tube('M37 22Q42 17 48 17', 3.4, '#ff8292')),
  ];
}

export function melon(): Part[] {
  return [
    part(area(disc(50, 52, 38), T.green)),
    marks(tube('M34 20Q20 52 34 84', 7, T.greenD), tube('M50 15V89', 7, T.greenD), tube('M66 20Q80 52 66 84', 7, T.greenD), tube('M24 36Q28 26 36 22', 4, '#a9ecb2')),
    fine(tube('M50 15Q52 6 60 6', 5, T.brown)),
  ];
}

export function cone(): Part[] {
  return [
    part(area(box(10, 80, 80, 12, 5), T.orangeD), area('M44 10Q50 6 56 10L76 82H24Z', T.orange)),
    marks(area('M37.5 34H62.5L66 48H34Z', T.white), area('M30.4 60H69.6L73 72H27Z', T.white)),
  ];
}

export function bin(): Part[] {
  return [
    part(area('M22 32H78L72 92H28Z', T.teal)),
    marks(tube('M38 42L40 82', 4, T.tealD), tube('M50 42V82', 4, T.tealD), tube('M62 42L60 82', 4, T.tealD)),
    part(area(box(14, 20, 72, 13, 6), T.tealD), tube('M40 18Q50 8 60 18', 6, T.tealD)),
  ];
}

export function umbrella(): Part[] {
  return [
    fine(tube('M50 20V80Q50 92 39 92Q30 92 30 83', 5, T.brown)),
    part(area('M6 54Q10 12 50 10Q90 12 94 54Q86 46 77 54Q68 46 59 54Q50 46 41 54Q32 46 23 54Q14 46 6 54Z', T.coral)),
    marks(area('M41 54Q36 26 50 10Q64 26 59 54Q50 46 41 54Z', T.paper)),
  ];
}

export function mailbox(): Part[] {
  return [
    part(area(box(44, 56, 12, 38, 2), T.brown)),
    part(area('M12 60V38Q12 22 28 22H88V60Z', T.sky)),
    marks(area('M12 60V38Q12 22 28 22Q44 22 44 38V60Z', T.skyD), tube('M20 42H36', 4, T.ink)),
    fine(tube('M70 40V12', 5, T.cherry), area(poly(70, 10, 86, 16, 70, 23), T.cherry)),
  ];
}

export function bench(): Part[] {
  return [
    fine(tube('M22 60V88', 7, T.navy), tube('M78 60V88', 7, T.navy)),
    part(area(box(8, 28, 84, 11, 4), T.brown), area(box(8, 43, 84, 11, 4), T.brown)),
    part(area(box(4, 60, 92, 11, 4), '#a56a40')),
  ];
}

// ---------------------------------------------------------------------------------------------
// The sky, and up there

export function blimp(): Part[] {
  return [
    part(area('M6 42Q14 14 50 14Q82 14 94 42Q82 68 50 68Q14 68 6 42Z', T.mustard), area(poly(6, 42, -2, 24, 16, 30), T.coral), area(poly(6, 42, -2, 60, 16, 54), T.coral)),
    marks(tube('M20 32Q48 18 78 30', 4, '#ffe795')),
    fine(area(box(26, 36, 50, 16, 4), T.navy)),
    marks(tube('M32 44H44', 4, T.teal), tube('M50 44H54', 4, T.teal), tube('M60 44H70', 4, T.teal)),
    part(area(box(38, 70, 26, 12, 5), T.cream)),
  ];
}

export function balloon(colour: string = T.coral, light = '#ffa596'): Part[] {
  return [
    marks(tube('M50 70Q44 80 52 88Q56 94 50 99', 2.6, T.greyD)),
    part(area('M50 70Q20 52 20 34A30 28 0 0 1 80 34Q80 52 50 70Z', colour), area(poly(44, 76, 56, 76, 50, 68), colour)),
    marks(tube('M32 34Q33 22 44 16', 6, light)),
  ];
}

export function cloud(colour: string = T.white): Part[] {
  return [part(area(disc(30, 52, 19), colour), area(disc(52, 38, 24), colour), area(disc(74, 52, 18), colour), area(box(18, 48, 68, 24, 12), colour))];
}

export function rain(): Part[] {
  return [fine(tube('M30 76L24 90', 6, T.sky), tube('M50 76L44 92', 6, T.sky), tube('M70 76L64 90', 6, T.sky)), ...shift(cloud('#dfe6f8'), 0, -10)];
}

export function sun(): Part[] {
  return [part(area(star(50, 50, 48, 33, 12, 15), T.orange)), part(area(disc(50, 50, 26), T.mustard)), marks(tube('M37 42Q41 37 45 42', 3.6, T.ink), tube('M55 42Q59 37 63 42', 3.6, T.ink)), smile(50, 54, 18, 3.6, 0.7)];
}

export function planet(): Part[] {
  return [
    part(area(disc(50, 50, 40), T.sky)),
    marks(area('M20 30Q34 14 52 20Q58 32 44 38Q42 50 28 50Q14 46 20 30Z', T.green), area('M56 56Q72 46 86 56Q86 74 68 82Q54 76 56 56Z', T.green), area('M50 90A40 40 0 0 0 80 23.5A46 46 0 0 1 34 86.6Q42 90 50 90Z', 'rgba(20,40,120,.28)')),
    marks(tube('M20 26Q26 18 34 15', 4, '#d3f0ff')),
  ];
}

export function shootingStar(): Part[] {
  return [
    fine(tube('M44 48L10 82', 6, T.orange), tube('M36 36L8 58', 5, T.mustard), tube('M58 60L36 92', 5, T.mustard)),
    part(area(star(64, 34, 32, 14.5, 5, 20), T.mustard)),
    marks(tube('M56 26L62 18', 4, '#fff0ac')),
  ];
}

/** The Needle, with a very small car on it. */
export function needle(): Part[] {
  return [
    part(area(poly(46, 98, 48, 20, 52, 20, 54, 98), T.cream), area('M22 98L44 60H56L78 98H64L52 74L38 98Z', T.cream)),
    part(area(oval(50, 44, 24, 7), T.coral), area(oval(50, 38, 15, 6), T.paper)),
    fine(tube('M50 20V3', 4, T.cherry)),
    marks(tube('M34 45H66', 2.6, '#ffa596')),
  ];
}

export function crane(): Part[] {
  return [
    part(area(poly(30, 96, 34, 24, 44, 24, 48, 96), T.mustard), area(poly(8, 22, 94, 12, 94, 20, 8, 30), T.mustard), area(box(4, 20, 14, 18, 2), T.greyD)),
    marks(tube('M34 40L44 54L33 68L46 82', 3.4, T.mustardD)),
    fine(tube('M80 20V56', 3, T.navy), tube('M80 56Q90 60 84 68Q76 72 74 62', 5, T.navy), area(box(26, 26, 20, 14, 3), T.sky)),
  ];
}

export function boat(): Part[] {
  return [
    part(area('M6 62H94L82 86H20Z', T.coral)),
    fine(area(box(30, 42, 36, 20, 4), T.paper), area(box(52, 24, 12, 18, 2), T.navy)),
    marks(area(disc(40, 52, 4), T.skyD), area(disc(54, 52, 4), T.skyD), tube('M16 70H84', 4, T.paper), tube('M4 92Q14 84 24 92T44 92T64 92T84 92T98 90', 5, T.skyD)),
  ];
}

export function tree(): Part[] {
  return [part(area(box(43, 62, 14, 32, 3), T.brown)), part(area(disc(34, 48, 22), T.green), area(disc(64, 48, 23), T.green), area(disc(50, 28, 23), T.green)), marks(tube('M34 26Q40 14 50 12', 5, '#a9ecb2'), area(disc(66, 54, 4.4), T.coral), area(disc(36, 58, 4.4), T.coral), area(disc(52, 40, 4.4), T.coral))];
}

export function house(wall: string = T.pink, roof: string = T.coral): Part[] {
  return [
    part(area(box(18, 44, 64, 48, 2), wall), area(box(64, 16, 11, 24, 1), T.brown)),
    part(area('M8 48L50 12L92 48Z', roof)),
    fine(area(box(42, 64, 17, 28, 7), T.tealD), area(box(25, 54, 12, 13, 2), T.sky), area(box(64, 54, 12, 13, 2), T.sky)),
    marks(area(disc(55, 79, 2), T.mustard)),
  ];
}

export function towers(): Part[] {
  return [
    part(area(box(10, 46, 24, 48, 2), T.teal), area(box(66, 38, 24, 56, 2), T.coral)),
    part(area(box(35, 12, 30, 82, 3), T.cream)),
    marks(
      ...[22, 34, 46, 58, 70].flatMap((y) => [area(box(41, y, 7, 7, 1), T.skyD), area(box(52, y, 7, 7, 1), T.skyD)]),
      ...[54, 66, 78].flatMap((y) => [area(box(15, y, 5, 6, 1), '#d2fbf5'), area(box(24, y, 5, 6, 1), T.tealD)]),
      ...[48, 60, 72].flatMap((y) => [area(box(72, y, 5, 6, 1), T.coralD), area(box(81, y, 5, 6, 1), '#ffd6cd')]),
    ),
  ];
}

// ---------------------------------------------------------------------------------------------
// Objects with a story

export function camera(): Part[] {
  return [
    part(area(box(8, 30, 84, 54, 9), T.navy), area('M34 32L39 18H61L66 32Z', T.navy)),
    marks(area(box(8, 44, 84, 9, 0), T.coral), area(box(74, 35, 11, 6, 2), T.mustard)),
    part(area(disc(50, 58, 21), T.cream)),
    fine(area(disc(50, 58, 13), T.sky)),
    marks(area(disc(45, 53, 4), T.white)),
  ];
}

export function newspaper(): Part[] {
  return [
    part(area(poly(14, 12, 86, 8, 90, 88, 18, 92), T.paper)),
    marks(tube('M24 24L77 21', 8, T.ink), area(poly(23, 36, 53, 34.5, 54.5, 62, 24.5, 63.5), T.sky), area(disc(38, 50, 7), T.orange), tube('M61 38L80 37', 3.4, T.greyD), tube('M61.5 47L80.5 46', 3.4, T.greyD), tube('M62 56L78 55', 3.4, T.greyD), tube('M26 72L81 69', 3.4, T.greyD), tube('M26.5 81L70 79', 3.4, T.greyD)),
  ];
}

export function phone(): Part[] {
  return [
    part(area('M20 90Q14 60 30 52H70Q86 60 80 90Z', T.teal)),
    fine(area(disc(50, 71, 13), T.cream)),
    marks(area(disc(50, 71, 4.4), T.tealD)),
    part(area('M6 40Q6 20 30 18H70Q94 20 94 40L88 46H72V36H28V46H12Z', T.teal)),
    marks(tube('M20 28Q30 24 44 24', 4, '#8df5e8')),
  ];
}

export function radio(): Part[] {
  return [
    fine(tube('M72 30L88 6', 4, T.greyD), area(disc(88, 6, 4), T.cherry)),
    part(area(box(6, 28, 88, 60, 11), T.coral)),
    fine(area(disc(32, 58, 18), T.navy), area(box(58, 40, 28, 15, 4), T.cream)),
    marks(...[-9, 0, 9].flatMap((dy) => [-9, 0, 9].map((dx) => area(disc(32 + dx, 58 + dy, 2.2), T.navyL))), tube('M74 43V52', 3, T.cherry), area(disc(64, 70, 5), T.mustard), area(disc(80, 70, 5), T.mustard)),
  ];
}

/** Nana's: very long, two of them, and she will not say what for. */
export function knitting(): Part[] {
  return [
    part(tube('M30 58C20 78 44 92 58 82S90 70 88 92', 17, T.coral)),
    marks(tube('M28 70L36 66', 4, T.cream), tube('M36 82L42 76', 4, T.cream), tube('M52 88L52 79', 4, T.cream), tube('M66 84L62 76', 4, T.cream), tube('M80 82L77 75', 4, T.cream)),
    fine(tube('M20 14L62 60', 5, T.tan), tube('M78 12L36 60', 5, T.tan)),
    part(area(disc(48, 42, 22), T.coral)),
    marks(tube('M32 34Q48 28 64 38', 3.4, '#ffa596'), tube('M30 44Q48 36 67 48', 3.4, T.coralD), tube('M36 56Q48 46 62 56', 3.4, '#ffa596')),
  ];
}

export function bolt(): Part[] {
  return [
    part(area(poly(74, 26, 90, 42, 42, 90, 26, 74), T.grey)),
    marks(tube('M66 38L76 48', 4, T.greyD), tube('M56 48L66 58', 4, T.greyD), tube('M46 58L56 68', 4, T.greyD), tube('M36 68L46 78', 4, T.greyD)),
    part(area('M52 10L76 4L96 24L90 48L70 54L46 30Z', T.mustard)),
    marks(area('M60 16L75 12L87 25L83 39L71 43L57 29Z', T.mustardD), tube('M58 22L70 14', 4, '#fff0ac')),
  ];
}

export function trophy(): Part[] {
  return [
    fine(tube('M26 22Q6 22 12 40Q18 52 32 50', 7, T.mustardD), tube('M74 22Q94 22 88 40Q82 52 68 50', 7, T.mustardD)),
    part(area(box(44, 60, 12, 20, 2), T.mustardD), area('M24 12H76Q78 54 50 64Q22 54 24 12Z', T.mustard)),
    part(area(box(28, 78, 44, 15, 4), T.brown)),
    marks(tube('M34 20Q33 38 42 50', 5, '#fff0ac')),
  ];
}

/** A question mark on a stick, in a child's hand; the mark is in a different pen. */
export function pipSign(): Part[] {
  return [
    fine(tube('M50 52V97', 7, T.brown)),
    part(area(poly(8, 12, 90, 6, 94, 56, 12, 62), T.paper)),
    marks(tube('M20 25L20 25', 0.1, T.ink), tube('M31 24Q20 20 19 32Q20 44 32 40', 4.6, T.navy), tube('M38 42L44 22L51 41M40 35L49 34', 4.6, T.navy), tube('M57 41L56 22Q68 20 67 28Q66 33 58 32L68 40', 4.6, T.navy), tube('M75 25Q81 16 86 24Q88 31 81 35V39', 4.8, T.coral), area(disc(81.4, 48, 3.2), T.coral)),
  ];
}

export function crown(): Part[] {
  return [part(area('M12 78L6 28L30 48L50 14L70 48L94 28L88 78Z', T.mustard)), fine(area(box(12, 74, 76, 15, 5), T.mustardD)), marks(area(disc(30, 81, 4), T.cherry), area(disc(50, 81, 4), T.teal), area(disc(70, 81, 4), T.cherry), tube('M22 62L20 48', 4, '#fff0ac'))];
}

export function heart(colour: string = T.coral, light = '#ffa596'): Part[] {
  return [part(area('M50 90C16 66 6 48 10 32C15 10 42 10 50 30C58 10 85 10 90 32C94 48 84 66 50 90Z', colour)), marks(tube('M20 38Q21 24 32 22', 6, light))];
}

export function flower(): Part[] {
  const petals = [0, 72, 144, 216, 288].map((a) => {
    const r = ((a - 90) * Math.PI) / 180;
    return area(disc(50 + 19 * Math.cos(r), 36 + 19 * Math.sin(r), 14), T.pink);
  });
  return [fine(tube('M50 54Q46 76 50 96', 6, T.greenD), area('M48 80Q30 80 26 64Q44 64 48 80Z', T.green)), part(...petals), fine(area(disc(50, 36, 10.5), T.mustard))];
}

export function cake(): Part[] {
  return [
    part(area(box(12, 54, 76, 36, 6), T.pink)),
    marks(tube('M14 74H86', 5, T.paper)),
    part(area('M12 60V48Q12 40 20 40H80Q88 40 88 48V60Q82 70 75 60Q69 72 62 60Q56 70 50 60Q43 72 37 60Q31 70 25 60Q18 70 12 60Z', T.paper)),
    fine(tube('M50 40V22', 7, T.teal)),
    fine(area('M50 20Q42 12 50 2Q58 12 50 20Z', T.mustard)),
  ];
}

export function stopwatch(): Part[] {
  return [
    part(area(box(42, 4, 16, 13, 3), T.coral), tube('M78 24L84 18', 8, T.coral)),
    part(area(disc(50, 56, 37), T.coral)),
    fine(area(disc(50, 56, 26), T.paper)),
    marks(tube('M50 56V38', 5, T.ink), tube('M50 56L62 62', 5, T.ink), area(disc(50, 56, 4.4), T.ink), tube('M50 33V34', 3.4, T.greyD), tube('M73 56H72', 3.4, T.greyD), tube('M27 56H28', 3.4, T.greyD), tube('M50 79V78', 3.4, T.greyD)),
  ];
}

export function hoop(): Part[] {
  return [part(tube('M50 10A40 40 0 1 1 49.9 10Z', 11, T.mustard)), marks(tube('M22 34Q30 20 44 16', 4, '#fff0ac'), tube('M80 62Q74 76 60 82', 4, T.mustardD))];
}

export function flag(): Part[] {
  const sq: Shape[] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) if ((r + c) % 2 === 0) sq.push(area(poly(26 + c * 16, 14 + r * 13, 42 + c * 16, 14 + r * 13, 42 + c * 16, 27 + r * 13, 26 + c * 16, 27 + r * 13), T.ink));
  return [fine(tube('M20 8V96', 7, T.brown)), part(area(poly(26, 14, 90, 14, 90, 53, 26, 53), T.white)), marks(...sq)];
}

export function telescope(): Part[] {
  return [
    fine(tube('M46 54L28 94', 6, T.brown), tube('M50 54V94', 6, T.brown), tube('M54 54L72 94', 6, T.brown)),
    part(area(poly(16, 58, 24, 74, 82, 40, 70, 16), T.navy)),
    part(area(poly(66, 12, 80, 4, 96, 34, 82, 42), T.mustard)),
    marks(tube('M30 58L66 32', 4, T.navyL)),
    fine(area(poly(8, 62, 16, 57, 25, 73, 17, 78), T.coral)),
  ];
}

export function sock(): Part[] {
  return [part(area('M34 6H66V46Q66 54 74 58L86 66Q94 76 84 86Q74 94 62 86L38 70Q34 66 34 60Z', T.teal)), fine(area(box(30, 4, 40, 15, 5), T.paper)), marks(tube('M36 30H64', 5, T.coral), tube('M36 42H64', 5, T.mustard), area('M74 90Q66 78 76 62L86 66Q94 76 84 86Z', T.coral))];
}

/** The parts of a drawing moved (path data is all absolute pairs or relative arcs, so only a translate fits here). */
export function shift(parts: Part[], dx: number, dy: number): Part[] {
  return parts.map((p) => ({ ...p, shapes: p.shapes.map((s) => ({ ...s, d: move(s.d, dx, dy) })) }));
}

/** Translate absolute path data: M L H V A C Q T Z, with relative commands left alone. */
function move(d: string, dx: number, dy: number): string {
  return d.replace(/([MLHVACQTSZmlhvacqtsz])([^MLHVACQTSZmlhvacqtsz]*)/g, (_, c: string, args: string) => {
    const v = (args.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    if (c === 'H') return `H${v.map((x) => x + dx).join(' ')}`;
    if (c === 'V') return `V${v.map((y) => y + dy).join(' ')}`;
    if (c === 'A') return `A${v.map((x, i) => (i % 7 === 5 ? x + dx : i % 7 === 6 ? x + dy : x)).join(' ')}`;
    if (/[MLCQTS]/.test(c)) return c + v.map((x, i) => x + (i % 2 ? dy : dx)).join(' ');
    return c + args;
  });
}
