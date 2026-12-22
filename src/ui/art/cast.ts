/**
 * Everybody who speaks (docs/VISION.md §4), as stickers: a head and shoulders in a round frame, with
 * whatever is too tall for it sticking out of the top. The mouth, the eyelids and anything that lights
 * up are drawings of their own on the same grid, laid over the portrait, so that talking moves one
 * transform and never repaints a face.
 */
import type { SpeakerId } from '../../contracts/story';
import { INK, area, box, disc, draw, fine, marks, oval, part, poly, star, svg, tube, type Part } from './ink';
import { TOY, cow, eyes } from './props';
import { gloveParts } from './glove';

const T = TOY;

export interface Portrait {
  /** Behind the head. */
  back: string;
  /** Drawn on the back, inside the frame: stars, a cow. */
  scene?: string;
  /** Head, shoulders, hats. What is above the middle may leave the frame. */
  parts: Part[];
  /** Where the mouth is and how large it opens; none for those who have something else that moves. */
  mouth?: { x: number; y: number; w: number; h: number; teeth?: 'gap' | 'plain' };
  /** Shown as loud as the voice: a glow, sound coming out. */
  light?: string;
  /** Eyes that blink. */
  lids?: { x: number; gap: number; y: number; r: number; skin: string; shade: string };
  /** Nothing leaves the frame: whoever this is does not fit. */
  inside?: boolean;
  /** No frame: whoever this is does not need one. */
  bare?: boolean;
  /** Of the name tag. */
  tag: string;
}

// -------------------------------------------------------------------------------- Bits of people

const BLUSH = '#ff8f7a';

const shoulders = (cloth: string, top = 83, wide = 40): Part => part(area(`M${50 - wide} 112Q${50 - wide} ${top + 3} ${50 - wide * 0.45} ${top}H${50 + wide * 0.45}Q${50 + wide} ${top + 3} ${50 + wide} 112Z`, cloth));

/** Ears and a head; the ears sit behind nothing. */
const head = (skin: string, x: number, y: number, rx: number, ry: number, ears = 6): Part =>
  part(...(ears > 0 ? [area(disc(x - rx, y + 3, ears), skin), area(disc(x + rx, y + 3, ears), skin)] : []), area(oval(x, y, rx, ry), skin));

const cheeks = (x: number, y: number, gap: number, r = 5, colour = BLUSH): Part => marks(area(oval(x - gap, y, r, r * 0.68), colour), area(oval(x + gap, y, r, r * 0.68), colour));

/** Dot eyes with a glint, as everybody in Handover has. */
const dots = (x: number, y: number, gap: number, r = 3.8, tall = 1.3): Part =>
  marks(
    area(oval(x - gap / 2, y, r, r * tall), INK),
    area(oval(x + gap / 2, y, r, r * tall), INK),
    area(disc(x - gap / 2 - r * 0.3, y - r * 0.55, r * 0.36), '#fff'),
    area(disc(x + gap / 2 - r * 0.3, y - r * 0.55, r * 0.36), '#fff'),
  );

/** Upper lids, for the unimpressed: skin over the top of the eyes and a line. */
const lids = (x: number, y: number, gap: number, r: number, skin: string, drop = 0.1): Part => {
  const one = (cx: number) => [area(`M${cx - r * 1.5} ${y - r * 1.8}H${cx + r * 1.5}V${y + r * drop}H${cx - r * 1.5}Z`, skin), tube(`M${cx - r * 1.35} ${y + r * drop}H${cx + r * 1.35}`, 2.4, INK)];
  return marks(...one(x - gap / 2), ...one(x + gap / 2));
};

const rest = (x: number, y: number, w: number, bend = 0.4): Part => marks(tube(`M${x - w / 2} ${y}Q${x} ${y + w * bend} ${x + w / 2} ${y}`, 3, INK));

const brows = (x: number, y: number, gap: number, w: number, tilt: number, colour: string, pen = 3.6): Part =>
  marks(tube(`M${x - gap / 2 - w / 2} ${y - tilt}L${x - gap / 2 + w / 2} ${y + tilt}`, pen, colour), tube(`M${x + gap / 2 - w / 2} ${y + tilt}L${x + gap / 2 + w / 2} ${y - tilt}`, pen, colour));

const nose = (x: number, y: number, r: number, colour: string): Part => marks(area(oval(x, y, r, r * 0.8), colour));

// -------------------------------------------------------------------------------- The cast

const nana = (): Portrait => ({
  back: T.pink,
  tag: T.pink,
  parts: [
    // The needles through the bun.
    part(tube('M22 -18L66 10', 3.4, T.mustard), tube('M78 -18L34 10', 3.4, T.mustard)),
    marks(area(disc(21, -19, 5), T.coral), area(disc(79, -19, 5), T.coral)),
    part(area(disc(50, 1, 15), '#f4f1ff')),
    marks(tube('M41 -1Q50 -10 58 -2M44 6Q51 -1 57 5', 2.6, '#cfc9ee')),
    shoulders('#19a89a', 76, 42),
    part(area('M20 48Q14 18 34 12Q50 4 66 12Q86 18 80 48Q84 56 76 60H24Q16 56 20 48Z', '#f4f1ff')),
    head(T.skin1, 50, 45, 26, 28, 0),
    marks(area('M24 38Q26 16 50 16Q74 16 76 38Q70 26 50 26Q30 26 24 38Z', '#f4f1ff'), tube('M30 28Q34 20 44 19M70 28Q66 20 56 19', 2.4, '#cfc9ee')),
    // Her glasses are on her head. She will ask you about them.
    fine(area(disc(38, 17, 7.6), '#c9efff'), area(disc(62, 17, 7.6), '#c9efff')),
    marks(tube('M45.5 16Q50 13 54.5 16', 2.6, INK), tube('M34 15L38 12M58 15L62 12', 2, '#fff')),
    cheeks(50, 55, 17, 5.8),
    dots(50, 44, 25, 3.7, 1.2),
    lids(50, 44, 25, 3.7, T.skin1, -0.75),
    brows(50, 34.4, 27, 8, -1.6, '#d9d4f2', 3),
    nose(50, 51, 4, '#f3b38c'),
    marks(tube('M31 48L27 46M31 52L27 52M69 48L73 46M69 52L73 52', 1.6, '#e2a27d')),
    rest(50, 59, 17, 0.42),
    fine(area(disc(23.5, 58, 3.2), T.white), area(disc(76.5, 58, 3.2), T.white)),
    // Something long, in two colours. She will say when it is finished.
    part(area('M26 76Q50 92 74 76L82 92Q50 112 18 92Z', T.coral)),
    marks(tube('M22 86Q50 104 78 86', 5, '#ffd0c4'), tube('M31 80L28 96M40 84L38 101M50 86V103M60 84L62 101M69 80L72 96', 2, T.coralD)),
  ],
  mouth: { x: 50, y: 61.6, w: 17, h: 12 },
  lids: { x: 50, gap: 25, y: 44, r: 5.2, skin: T.skin1, shade: '#e2a27d' },
});

const pip = (): Portrait => ({
  back: T.mustard,
  tag: T.mustard,
  parts: [
    // The sign, held up, with the question mark in another pen.
    part(area(box(82, 26, 6, 88, 2), T.tan)),
    part(area(poly(62, -34, 108, -27, 104, 17, 59, 11), '#fffaf0')),
    marks(tube('M77 -16Q78 -24 86 -23Q94 -21 92 -13Q90 -8 84 -6V-1', 5.4, T.coral), area(disc(83, 6.4, 3.5), T.coral)),
    shoulders(T.coral, 86, 32),
    marks(tube('M20 100Q50 94 80 100', 5, '#fff')),
    part(area('M24 48Q12 40 22 30Q16 16 32 18Q34 4 48 12Q60 0 66 14Q82 12 78 28Q88 38 76 48Z', '#3a2418')),
    head(T.skin3, 48, 53, 26, 26, 6.4),
    marks(area('M23 47Q24 26 48 25Q72 26 73 47Q68 40 62 41Q58 33 50 40Q42 32 37 41Q29 38 23 47Z', '#3a2418'), tube('M40 20Q46 14 52 18', 2.4, '#66432c')),
    // A plaster: he has been nine for a while.
    fine(area('M58 34L70 41L67.5 46L55.5 39Z', '#ffe0c0')),
    marks(area(disc(63, 40, 1.4), '#e0a880')),
    cheeks(48, 63, 17, 5, '#d96a48'),
    dots(48, 53, 24, 4.4, 1.25),
    brows(48, 43, 25, 7, -1.4, '#3a2418', 3),
    nose(48, 59, 3.4, '#9b6038'),
    marks(...[-15, -11, -13, 11, 15, 13].map((x, i) => area(disc(48 + x, 58 + (i % 3 === 2 ? 2.6 : 0), 0.9), '#8a5430'))),
    rest(48, 65, 19, 0.45),
  ],
  mouth: { x: 48, y: 67, w: 21, h: 13, teeth: 'gap' },
  lids: { x: 48, gap: 24, y: 53, r: 6, skin: T.skin3, shade: '#8a5430' },
});

const mayor = (): Portrait => ({
  back: T.coral,
  tag: T.coral,
  parts: [
    shoulders(T.navy, 86, 34),
    fine(area('M44 86H56L53 108H47Z', '#fff')),
    fine(area('M43 87L50 91L43 95ZM57 87L50 91L57 95Z', T.cherry)),
    // The chain of office: more office than he has room for.
    marks(tube('M22 90Q34 110 50 110Q66 110 78 90', 5.5, INK), tube('M22 90Q34 110 50 110Q66 110 78 90', 3.2, T.mustard)),
    head(T.skin2, 50, 68, 20, 18, 5),
    part(area('M26 50L20 -44Q50 -56 80 -44L74 50Z', T.navy)),
    marks(tube('M30 -36L34 26', 5, T.navyL)),
    fine(area('M24.6 30Q50 40 75.4 30L74.2 48Q50 58 25.8 48Z', T.mustard)),
    part(area(oval(50, 51, 38, 8), T.navy)),
    marks(tube('M20 50Q32 56 50 56.4', 2.8, T.navyL)),
    dots(50, 66, 20, 3, 1.2),
    brows(50, 60.6, 20, 7, 0, '#fff', 3.4),
    cheeks(50, 74, 14.5, 4, '#e07a5a'),
    // Moustache, white, load-bearing.
    fine(area('M50 73Q42 67 33 74Q28 78 25 74Q28 85 40 82Q47 81 50 77Q53 81 60 82Q72 85 75 74Q72 78 67 74Q58 67 50 73Z', '#fff')),
    fine(area(oval(50, 71, 4.4, 3.6), '#dd9466')),
  ],
  mouth: { x: 50, y: 84, w: 12, h: 8 },
  lids: { x: 50, gap: 20, y: 66, r: 4.4, skin: T.skin2, shade: '#b87a50' },
});

const COAT = '#d9c6a0';
const norm = (): Portrait => ({
  back: T.grey,
  tag: T.grey,
  parts: [
    shoulders(COAT, 82, 36),
    marks(tube('M50 92V112', 2.4, '#a8946c'), area(disc(56, 100, 2.6), '#8d7a54')),
    fine(area('M43 84H57L54 112H46Z', '#fff'), area('M47.4 85H52.6L55 104L50 110L45 104Z', T.greyD)),
    part(tube('M50 72V84', 13, T.skin1)),
    head('#ffe2c8', 50, 52, 19, 27, 5),
    // A collar that has heard things.
    part(area('M22 70Q30 66 36 72L50 96L30 104Q18 92 22 70Z', COAT), area('M78 70Q70 66 64 72L50 96L70 104Q82 92 78 70Z', COAT)),
    marks(tube('M27 76Q31 88 41 97M73 76Q69 88 59 97', 2.4, '#a8946c')),
    // Hat, regulation.
    part(area('M28 34Q26 8 40 8Q50 12 60 8Q74 8 72 34Z', '#b8a680')),
    fine(area('M28 26Q50 32 72 26L72.6 34H27.4Z', '#6d5f42')),
    part(area('M12 35Q50 25 88 35Q86 41 78 40Q50 33 22 40Q14 41 12 35Z', '#b8a680')),
    marks(area(oval(41, 50, 3, 3.6), INK), area(oval(59, 50, 3, 3.6), INK)),
    lids(50, 49.4, 18, 4, '#ffe2c8', 0),
    brows(50, 43, 19, 9, 1.6, '#5c4630', 2.8),
    marks(tube('M50 50L53.4 60Q50 62.6 47.4 60.6', 2.6, '#e0a67e')),
    // The moustache is the minimum the regulations allow.
    marks(area('M44.4 67Q50 62.4 55.6 67Q50 69 44.4 67Z', '#5c4630')),
    marks(tube('M45 73H55', 2.8, INK)),
    // Clipboard.
    part(area('M2 74L26 68L35 104L10 110Z', '#c98f50')),
    marks(area(poly(6, 77, 25, 72.6, 32, 102, 13, 107), '#fffaf0'), tube('M10 82L23 79M11.6 88L24.6 85M13 94L22 92', 2, T.greyD), tube('M11 74.4L18 72.6', 4.4, T.navy)),
  ],
  mouth: { x: 50, y: 74, w: 10, h: 7 },
  lids: { x: 50, gap: 18, y: 50, r: 4.6, skin: '#ffe2c8', shade: '#dba684' },
});

const NIGHT = '#2c2a72';
const perigee = (): Portrait => ({
  back: NIGHT,
  tag: '#b9adff',
  scene: draw([marks(area(star(16, 34, 4, 1.7), T.mustard), area(star(88, 62, 3.4, 1.4), T.mustard), area(disc(10, 58, 1.6), '#fff'), area(disc(90, 40, 1.4), '#fff'), area(disc(26, 14, 1.3), '#fff'))]),
  parts: [
    // The telescope on her back, pointing at what nobody will discuss.
    part(tube('M60 80L86 6', 13, T.mustardD)),
    marks(tube('M57 78L82 8', 4, T.mustard)),
    part(area('M78.6 5L94 10.4L105 -17L82 -25Z', T.mustardD)),
    marks(area('M82 4L86 5.4L92 -18L87 -20Z', T.mustard)),
    fine(area('M80 -27Q95 -32 107 -17.6Q92 -13 80 -27Z', '#c9efff')),
    shoulders(T.purple, 85, 35),
    // Hair that has been up all night too.
    part(
      area(disc(20, 48, 14), '#6b6480'), area(disc(22, 28, 15), '#6b6480'), area(disc(38, 13, 15), '#6b6480'), area(disc(58, 12, 15), '#6b6480'),
      area(disc(76, 26, 15), '#6b6480'), area(disc(80, 47, 14), '#6b6480'), area(oval(50, 40, 32, 28), '#6b6480'),
    ),
    marks(tube('M16 40Q12 30 22 24M32 12Q38 4 46 8M56 6Q66 4 70 14M80 26Q88 34 84 44', 2.8, '#a49dbd')),
    head(T.skin4, 50, 54, 24, 26, 0),
    marks(area('M26 50Q24 30 50 29Q76 30 74 50Q68 38 58 40Q50 34 42 41Q32 38 26 50Z', '#6b6480')),
    cheeks(50, 66, 16, 4.6, '#a4553a'),
    // Glasses that have seen it, and are full of it.
    fine(area(disc(38, 54, 11), '#e8f6ff'), area(disc(62, 54, 11), '#e8f6ff')),
    marks(tube('M48.4 52Q50 50 51.6 52', 3, INK), area(oval(39, 55, 4, 5), INK), area(oval(61, 55, 4, 5), INK), area(disc(37.4, 52.6, 1.6), '#fff'), area(disc(59.4, 52.6, 1.6), '#fff')),
    marks(tube('M31 50Q33 46.6 36 46M55 50Q57 46.6 60 46', 2, '#fff')),
    brows(50, 39.6, 26, 9, -2.4, '#4a4560', 3.2),
    nose(50, 63, 3.6, '#5f3520'),
    rest(50, 71, 9, 0.2),
    // A chart, rolled, with the exclamation mark showing.
    part(area('M8 82L30 74L38 104L14 112Z', '#fffaf0')),
    marks(tube('M14 88Q22 80 32 88', 2, T.skyD), area(disc(25, 95, 4.4), T.mustard), tube('M16 98V102', 2.6, T.cherry), area(disc(16.4, 106.4, 1.6), T.cherry)),
  ],
  mouth: { x: 50, y: 73, w: 13, h: 12 },
  lids: { x: 50, gap: 22, y: 55, r: 6.6, skin: T.skin4, shade: '#5f3520' },
});

const COOL = '#3f8fe0';
const legs = (): Portrait => ({
  back: '#ffb9d3',
  tag: T.sky,
  parts: [
    part(tube('M29 80V120M71 80V120', 13, '#26315f')),
    marks(tube('M26.8 86V112M68.8 86V112', 3, T.navyL)),
    // Low, long and pleased with it.
    part(area('M17 34L28 5Q31 -1 39 -1H61Q69 -1 72 5L83 34Z', COOL), area('M6 55Q6 33 23 32H77Q94 33 94 55V69Q94 80 83 80H17Q6 80 6 69Z', COOL)),
    fine(area('M25 32L34 9Q35 6 39 6H61Q65 6 66 9L75 32Z', '#20305f')),
    marks(area('M31.6 31L41 6H48L38.6 31Z', '#5f7fc4'), area('M41.6 31L51 6H53.6L44.2 31Z', '#5f7fc4')),
    marks(tube('M14 40Q30 35.6 50 35.6Q66 35.6 74 36.8', 3, '#8cc6ff')),
    // Sunglasses. It is always sunny where it is going.
    part(area('M10 41H46Q49 60 30 61.4Q12 61 10 41Z', INK), area('M54 41H90Q88 61 70 61.4Q51 60 54 41Z', INK), tube('M44 43.4H56', 5, INK)),
    marks(area('M16 44.6H26L21 56Q16.6 51 16 44.6Z', '#7485cc'), area('M61 44.6H71L66 57Q61.4 53 61 44.6Z', '#7485cc'), area('M29 44.6H32L26.4 58L24 57Z', '#7485cc')),
    fine(area(box(17, 68, 66, 12, 6), '#e9efff')),
    marks(tube('M41 72.4Q51 77.4 60 69.6', 3.2, INK)),
  ],
  mouth: { x: 51, y: 74.4, w: 19, h: 9 },
});

const olive = (): Portrait => ({
  back: '#b9d36a',
  tag: '#b9d36a',
  parts: [
    // The hat has its own weather.
    part(area(disc(28, 4, 16), '#fff'), area(disc(50, -8, 19), '#fff'), area(disc(73, 4, 16), '#fff'), area('M26 6H75L73 28H28Z', '#fff')),
    marks(tube('M37 4L39 17M50 0V17M63 4L61 17', 2.6, '#cdd6ee')),
    shoulders('#fff', 84, 40),
    marks(area(disc(42, 102, 2.4), INK), area(disc(58, 102, 2.4), INK)),
    part(area('M34 82Q50 92 66 82L68 90Q58 96 53 95L58 106L50 100L42 106L47 95Q42 96 32 90Z', '#7d9a2c')),
    part(area('M22 56Q14 44 24 30H76Q86 44 78 56Q86 66 74 72H26Q14 66 22 56Z', '#2c1a22')),
    head(T.skin2, 50, 53, 26, 27, 0),
    fine(area('M24 22H76V32Q50 39 24 32Z', '#fff')),
    marks(area('M24 40Q30 38 33 46Q28 50 25 56Q22 48 24 40ZM76 40Q70 38 67 46Q72 50 75 56Q78 48 76 40Z', '#2c1a22')),
    cheeks(50, 64, 17, 6, '#e8795a'),
    // Eyes shut: the crust.
    marks(tube('M32 53Q38 58.6 44 53M56 53Q62 58.6 68 53', 3.2, INK), tube('M32 53L29.4 54.6M34 55.6L32 58M68 53L70.6 54.6M66 55.6L68 58', 2.2, INK)),
    brows(50, 44, 27, 12, -2.6, '#2c1a22', 4.4),
    nose(50, 60, 4.4, '#c98a58'),
    marks(area(disc(61, 68, 1.3), INK)),
    rest(50, 69, 14, 0.3),
    fine(area(disc(23.6, 66, 3.4), T.mustard), area(disc(76.4, 66, 3.4), T.mustard)),
  ],
  mouth: { x: 50, y: 71, w: 19, h: 15 },
});

const bo = (): Portrait => ({
  back: T.sky,
  tag: '#8fdc8a',
  parts: [
    // Behind him. He will get to it.
    ...shifted(cow(), 0.36, 72, -34),
    shoulders('#e0584c', 84, 42),
    marks(tube('M20 92H80M20 102H80M30 86V112M70 86V112', 2.4, '#b03a30')),
    part(area('M34 90H66V112H34Z', T.skyD), tube('M36 82V96M64 82V96', 6, T.skyD)),
    marks(area(disc(36, 96, 2.4), T.mustard), area(disc(64, 96, 2.4), T.mustard)),
    head(T.skin2, 50, 54, 26, 26, 6),
    // Beard.
    fine(area('M24 56Q28 60 34 60Q42 58 50 61Q58 58 66 60Q72 60 76 56Q80 88 50 90Q20 88 24 56Z', '#d9793a')),
    marks(tube('M36 70V77M43 76V83M57 76V83M64 70V77', 2.4, '#b45c22')),
    dots(50, 51, 25, 3.7, 1.2),
    lids(50, 51, 25, 4, T.skin2, 0.1),
    nose(50, 57, 5.4, '#cf8e5c'),
    // A hat he has had since before it was a hat.
    part(area('M27 34Q26 4 44 6Q50 11 56 6Q74 4 73 34Z', '#f0c766')),
    fine(area('M26.6 26Q50 34 73.4 26L73.6 34H26.4Z', T.cherry)),
    part(area('M-4 36Q22 26 50 26Q78 26 104 36Q98 46 76 40Q50 34 24 40Q2 46 -4 36Z', '#f0c766')),
    marks(tube('M8 37Q28 30 50 30M34 14L38 20M60 12L62 20M46 14V20', 2.4, '#cf9f3c')),
    rest(50, 68, 13, 0.24),
    // The straw comes and goes.
    marks(tube('M56 69L78 61', 5, INK), tube('M56 69L78 61', 2.6, '#f7dc8a')),
  ],
  mouth: { x: 49, y: 69.6, w: 13, h: 8 },
  lids: { x: 50, gap: 25, y: 51, r: 5, skin: T.skin2, shade: '#b87a50' },
});

const MOONLIGHT = '#fff1c9';
const moon = (): Portrait => ({
  back: '#1d2a66',
  tag: '#ffe9a8',
  bare: true,
  parts: [
    // It has leaned in a little too close again.
    part(area(disc(50, 44, 55), MOONLIGHT)),
    marks(
      area('M105 44A55 55 0 0 1 46 98.8A63 63 0 0 0 85 2A55 55 0 0 1 105 44Z', '#ecd49a'),
      area(disc(20, 12, 7.4), '#ecd49a'), area(disc(36, 0, 4.2), '#ecd49a'), area(disc(70, 5, 5.4), '#ecd49a'), area(disc(7, 38, 4.4), '#ecd49a'), area(disc(20, 77, 6), '#ecd49a'),
    ),
    // Shy: it looks at you from under its eyelids, then does not.
    ...eyes(47, 38, 40, 10, 0.75, 0.7),
    marks(area(oval(20, 56, 8.4, 5.4), '#ffb3a0'), area(oval(74, 56, 8.4, 5.4), '#ffb3a0')),
    marks(tube('M18 22Q26 17 33 20M61 20Q68 17 76 22', 3.4, '#d9b66e')),
    rest(47, 61, 14, 0.34),
  ],
  mouth: { x: 47, y: 63, w: 15, h: 13 },
  lids: { x: 47, gap: 40, y: 38, r: 11.4, skin: '#f7e2a8', shade: '#c9a85e' },
});

// -------------------------------------------------------------------------------- Voices without a face

const gary = (): Portrait => ({
  back: '#37206b',
  tag: '#ffd96b',
  scene: draw([marks(tube('M10 20L2 10M90 20L98 10M4 48H-6M96 48H106', 3, '#ffffff'))]),
  parts: [
    part(tube('M50 74V112', 9, T.greyD)),
    part(area('M22 46V52Q24 80 50 80Q76 80 78 52V46', 'none'), tube('M20 44V50Q22 79 50 79Q78 79 80 50V44', 6, T.grey)),
    // A capsule older than television, polished daily.
    part(area(box(29, -2, 42, 70, 21), '#dfe6fb')),
    marks(tube('M32 18H68M30.6 27H69.4M30.6 36H69.4M32 45H68', 3, '#8f9bc8'), tube('M42 4V60M50 1V62M58 4V60', 2.4, '#8f9bc8')),
    fine(area(box(27, 47, 46, 9, 3), T.mustard)),
    marks(tube('M35 12Q36 4 44 2.6', 3.4, '#fff')),
    // The bow tie is in his contract.
    part(area('M50 87L30 77Q26 87 30 98Z', T.cherry), area('M50 87L70 77Q74 87 70 98Z', T.cherry)),
    fine(area(disc(50, 87.4, 5), T.cherryD)),
  ],
  // The grille lights up from inside.
  light: `<g>${`<path d="${box(29, -2, 42, 49, 21)}" fill="#ffcf3f" opacity=".85"/><path d="${box(36, 5, 28, 36, 14)}" fill="#fff6d0"/><path d="M32 18H68M30.6 27H69.4M30.6 36H69.4M42 4V46M50 1V46M58 4V46" stroke="#d9920f" stroke-width="2.4" fill="none" stroke-linecap="round"/>`}<g fill="none" stroke="#ffcf3f" stroke-width="4.4" stroke-linecap="round"><path d="M18 8Q9 24 18 40M82 8Q91 24 82 40"/></g></g>`,
});

const director = (): Portrait => ({
  back: T.orange,
  tag: T.orange,
  parts: [
    // A sleeve and a hand from out of frame. That is all anybody has seen.
    part(tube('M86 112L68 74', 21, T.navy)),
    fine(tube('M69.6 77L66.6 70.6', 22, '#fff')),
    // The megaphone.
    part(area('M66 26L16 2Q8 0 6 10V60Q8 71 17 67L66 50Z', T.cherry), area('M64 25H79Q87 26 87 38Q87 50 79 51H64Z', T.cherryD)),
    marks(area('M14 9L62 31V36L14 18Z', '#ff7f8f')),
    fine(area(oval(12, 34.6, 9.6, 32), '#fff')),
    marks(area(oval(11, 34.6, 5.2, 23), '#5d1424')),
    ...shifted(gloveParts('fist'), 0.46, 49, 32),
  ],
  light: '<g fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"><path d="M-6 16Q-14 35 -6 54" stroke="#0b1030" stroke-width="10"/><path d="M-18 8Q-30 35 -18 62" stroke="#0b1030" stroke-width="10"/><path d="M-6 16Q-14 35 -6 54M-18 8Q-30 35 -18 62"/></g>',
});

/** Another drawing's parts, smaller and somewhere else, with this drawing's outline around them. */
const shifted = (parts: readonly Part[], s: number, dx: number, dy: number): Part[] => parts.map((p) => ({ ink: p.ink, shapes: p.shapes.map((q) => ({ ...q, d: scalePath(q.d, s, dx, dy), pen: q.pen * s })) }));

/** Scale and move absolute path data (arcs scale their radii and keep their flags). */
function scalePath(d: string, s: number, dx: number, dy: number): string {
  const n = (v: number) => (Math.round(v * 100) / 100).toString();
  return d.replace(/([A-Za-z])([^A-Za-z]*)/g, (_m, c: string, args: string) => {
    const v = (args.match(/-?\d*\.?\d+(?:e-?\d+)?/g) ?? []).map(Number);
    const rel = c === c.toLowerCase();
    const X = (x: number) => n(x * s + (rel ? 0 : dx));
    const Y = (y: number) => n(y * s + (rel ? 0 : dy));
    const out: string[] = [];
    const k = c.toUpperCase();
    if (k === 'H') for (const x of v) out.push(X(x));
    else if (k === 'V') for (const y of v) out.push(Y(y));
    else if (k === 'A') for (let i = 0; i + 6 < v.length; i += 7) out.push(n(v[i] * s), n(v[i + 1] * s), String(v[i + 2]), String(v[i + 3]), String(v[i + 4]), X(v[i + 5]), Y(v[i + 6]));
    else for (let i = 0; i + 1 < v.length; i += 2) out.push(X(v[i]), Y(v[i + 1]));
    return `${c}${out.join(' ')}`;
  });
}

// -------------------------------------------------------------------------------- The people of Handover

const bagel = (): Portrait => ({
  back: '#9fe0d6',
  tag: '#9fe0d6',
  parts: [
    shoulders(T.mustard, 84, 36),
    marks(area('M44 84L50 96L56 84Z', '#fff')),
    part(area('M22 74Q10 30 34 22Q50 12 66 22Q90 30 78 74Q66 82 60 74H40Q34 82 22 74Z', '#7a2f2a')),
    head(T.skin1, 50, 53, 23, 26, 0),
    marks(area('M27 52Q24 28 52 27Q76 28 73 52Q70 40 56 37Q38 38 27 52Z', '#7a2f2a'), tube('M34 28Q42 22 52 23', 2.6, '#a8514a')),
    cheeks(50, 63, 15.5, 5),
    dots(50, 53, 22, 3.8, 1.3),
    marks(tube('M35.4 48.6L32.6 46.4M64.6 48.6L67.4 46.4', 2, INK)),
    brows(50, 44, 24, 7, -1.6, '#7a2f2a', 2.8),
    nose(50, 59.4, 3.2, '#f0ac86'),
    rest(50, 66, 11, 0.4),
    // The bagel. It has been in more scenes than she has.
    part(area(oval(77, 82, 17, 15), '#d98f45')),
    fine(area(oval(77, 81, 5.6, 4.6), '#8a4d20')),
    marks(...[[66, 76], [72, 71], [80, 70], [88, 76], [90, 84], [66, 86]].map(([x, y]) => area(oval(x, y, 1.6, 1.1), '#fff3d0'))),
    part(area('M59 84Q56 78 62 76Q66 80 64 88Q62 92 59 90Z', T.skin1), area('M64 95Q62 90 68 90Q76 92 82 98Q76 106 66 102Z', T.skin1)),
  ],
  mouth: { x: 50, y: 68, w: 13, h: 10 },
  lids: { x: 50, gap: 22, y: 53, r: 5.4, skin: T.skin1, shade: '#e2a27d' },
});

const hair = (): Portrait => ({
  back: '#ffd0a8',
  tag: '#ffd0a8',
  parts: [
    shoulders(T.purple, 86, 30),
    // It started as a fringe.
    part(
      area(disc(23, 48, 17), '#4a1f3d'), area(disc(13, 20, 21), '#4a1f3d'), area(disc(32, -14, 24), '#4a1f3d'), area(disc(66, -16, 24), '#4a1f3d'),
      area(disc(87, 18, 21), '#4a1f3d'), area(disc(77, 48, 17), '#4a1f3d'), area(disc(28, 66, 14), '#4a1f3d'), area(disc(72, 66, 14), '#4a1f3d'), area(disc(50, 24, 36), '#4a1f3d'),
    ),
    marks(tube('M14 46Q8 36 14 28M4 12Q8 2 18 0M22 -22Q30 -30 40 -26M62 -30Q74 -30 78 -18M94 6Q102 18 96 28M24 22Q30 10 44 8', 3, '#7d3f68')),
    // Somebody lives there.
    fine(area('M58 -4Q58 -16 68 -16Q76 -16 77 -8L84 -5L77 -2Q77 8 66 8Q56 8 50 2Z', T.grey)),
    marks(area(disc(70, -9.6, 1.7), INK), tube('M58 0Q64 4 70 0', 2, T.greyD)),
    head(T.skin4, 50, 60, 19, 22, 0),
    marks(area('M31 60Q29 40 50 39Q71 40 69 60Q64 48 50 48Q36 48 31 60Z', '#4a1f3d')),
    cheeks(50, 69, 12.6, 4, '#a4553a'),
    dots(50, 60, 18, 3.3, 1.3),
    marks(tube('M38 56L35.6 54.4M62 56L64.4 54.4', 1.8, INK)),
    nose(50, 65.4, 2.8, '#5f3520'),
    rest(50, 71.6, 10, 0.4),
    fine(area(disc(31, 74, 4), T.mustard), area(disc(69, 74, 4), T.mustard)),
  ],
  mouth: { x: 50, y: 73, w: 12, h: 9 },
  lids: { x: 50, gap: 18, y: 60, r: 4.7, skin: T.skin4, shade: '#5f3520' },
});

const hat = (): Portrait => ({
  back: '#c9d4ff',
  tag: '#c9d4ff',
  parts: [
    shoulders('#4a5a9a', 85, 37),
    fine(area('M43 85H57L52 110H48Z', '#fff'), area('M44 86L50 90L44 94ZM56 86L50 90L56 94Z', T.teal)),
    head(T.skin3, 50, 54, 24, 27, 6),
    // Bowler, new. The label is still on it: he may take it back.
    part(area('M26 34Q24 2 50 2Q76 2 74 34Z', '#6a3a2a')),
    marks(tube('M34 26Q34 12 46 8', 3.4, '#9b6048')),
    fine(area('M26 25Q50 32 74 25V34H26Z', INK)),
    part(area('M14 35Q18 28 28 32Q50 39 72 32Q82 28 86 35Q80 43 66 41Q50 43 34 41Q20 43 14 35Z', '#6a3a2a')),
    marks(tube('M76 38Q84 44 84 50', 2, INK)),
    fine(area(poly(80, 48, 95, 52, 90, 68, 75, 64), '#fffaf0')),
    marks(tube('M81.6 54L90 56.2M80.4 59L86.6 60.6', 1.9, T.cherry)),
    dots(50, 53, 23, 3.6, 1.2),
    brows(50, 46.4, 23, 7, 0, '#3a2418', 3),
    cheeks(50, 64, 16.5, 4.6, '#d96a48'),
    fine(area('M50 64Q44 59 37 65Q34 68 31 66Q34 74 43 71.6Q48 70.6 50 67.6Q52 70.6 57 71.6Q66 74 69 66Q66 68 63 65Q56 59 50 64Z', '#3a2418')),
    nose(50, 60.6, 4, '#9b6038'),
  ],
  mouth: { x: 50, y: 74, w: 11, h: 8 },
  lids: { x: 50, gap: 23, y: 53, r: 5, skin: T.skin3, shade: '#8a5430' },
});

const fan = (): Portrait => ({
  back: '#ff8f7d',
  tag: '#ffb0a2',
  parts: [
    // The foam hand came with the ticket. There was no ticket.
    part(tube('M83 20V-30', 15, T.teal), area('M66 12Q66 -1 78 -1H87Q100 -1 100 14V30Q98 46 83 46Q66 44 66 28Z', T.teal), tube('M70 24L60 12', 11, T.teal), tube('M83 40V60', 14, T.teal)),
    marks(tube('M77 16Q79 9 85 10Q92 12 88 19Q84 22 84 27', 3.8, '#fff'), area(disc(83.6, 34.4, 2.4), '#fff')),
    shoulders('#fff', 86, 34),
    // Scarf, both colours of the logo.
    part(area('M22 78Q48 92 74 78L78 92Q48 108 18 92Z', T.teal)),
    marks(area('M34 83.6L42 86L41 99.6L31 97ZM54 86L62 83.6L65 97L55 99.6Z', T.orange)),
    part(area('M24 44Q14 26 30 20Q38 6 52 14Q68 8 70 24Q80 32 72 46Z', '#f0b43c')),
    head(T.skin2, 48, 54, 25, 27, 6),
    marks(area('M23 46Q24 26 48 26Q72 26 73 46Q66 42 60 36Q48 44 36 36Q30 42 23 46Z', '#f0b43c')),
    // Paint, applied with feeling.
    marks(tube('M25 60L37 58M25.6 65L37 63', 3.6, T.teal), tube('M59 58L71 60M59 63L70.4 65', 3.6, T.orange)),
    marks(tube('M32 52Q36 46 41 51M55 51Q60 46 64 52', 3.4, INK)),
    brows(48, 42, 26, 8, -2.4, '#c98a1c', 3.2),
    nose(48, 59, 3.8, '#c98a58'),
    // All that comes out is air.
    fine(area(oval(48, 71, 8.4, 6.6), '#7a1526')),
    marks(area('M42 74.6Q48 70 54 74.6Q51.6 77.2 48 77.4Q44.4 77.2 42 74.6Z', '#ff8292'), area('M42.4 67.6Q48 64.6 53.6 67.6L52.6 69Q48 67.4 43.4 69Z', '#fff')),
  ],
  light: '<g fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"><path d="M22 72Q14 76 8 73M21 78Q14 84 7 82" stroke="#0b1030" stroke-width="7"/><path d="M22 72Q14 76 8 73M21 78Q14 84 7 82"/></g>',
});

const principle = (): Portrait => ({
  back: '#c6b7a2',
  tag: '#dccbb4',
  parts: [
    shoulders('#6b7a3a', 84, 40),
    fine(area('M42 84H58L52 112H48Z', '#fff'), area('M46.4 86H53.6L55 104L50 111L45 104Z', '#8a2f3a')),
    // Arms folded since 1974.
    part(area('M8 100Q30 88 54 98Q72 92 92 100L94 116H6Z', '#7f9046')),
    marks(tube('M22 103Q40 96 58 104', 2.6, '#56642c')),
    // What is left, kept at the sides.
    part(area('M20 60Q12 48 22 40L30 56ZM80 60Q88 48 78 40L70 56Z', '#dadfe8')),
    head('#ffcfb0', 50, 52, 26, 28, 6.4),
    marks(tube('M34 32Q50 27 66 32M37 37.4Q50 33.6 63 37.4', 2, '#eaa584'), tube('M40 27Q46 24 52 25', 3, '#ffe4d2')),
    marks(area(oval(40, 54, 3.4, 3.8), INK), area(oval(60, 54, 3.4, 3.8), INK)),
    // The eyebrows do the talking.
    fine(area('M27 45Q36 40 47 51Q45 55 41 52.6Q34 48 28 51Z', '#eef1f7'), area('M73 45Q64 40 53 51Q55 55 59 52.6Q66 48 72 51Z', '#eef1f7')),
    fine(area(oval(50, 61, 6, 5), '#f0a282')),
    marks(tube('M42 73.4Q50 68 58 73.4', 3.2, INK), tube('M34 65Q33 70 36 74M66 65Q67 70 64 74', 1.9, '#eaa584')),
  ],
  mouth: { x: 50, y: 72, w: 14, h: 8 },
  lids: { x: 50, gap: 20, y: 55, r: 4.6, skin: '#ffcfb0', shade: '#e39a78' },
});

const large = (): Portrait => ({
  back: '#a8dcff',
  tag: '#a8dcff',
  inside: true,
  parts: [
    // He does not fit. He has never fitted.
    part(area('M-12 122V74Q2 58 26 57H74Q98 58 112 74V122Z', '#ff9f2e')),
    marks(area('M-12 84H112V96H-12Z', '#fff4dc'), tube('M12 68Q18 62 28 61', 3, '#ffc67d')),
    part(area('M10 -60H90V32Q88 70 50 71Q12 70 10 32Z', T.skin3)),
    marks(tube('M34 63.4Q50 69 66 63.4', 2.4, '#8a5430')),
    cheeks(50, 32, 29, 8, '#d96a48'),
    fine(area(oval(50, 19, 13, 10), '#a96a3e')),
    marks(tube('M43 16Q45 12.6 49 12.4', 3, '#c98a5c')),
    rest(50, 44, 28, 0.4),
    marks(tube('M34 41Q33 44 35 47M66 41Q67 44 65 47', 2.2, '#8a5430')),
  ],
  mouth: { x: 50, y: 48, w: 28, h: 17 },
});

export const CAST: Readonly<Record<SpeakerId, () => Portrait>> = Object.freeze({
  gary, director, nana, pip, mayor, norm, perigee, legs, olive, bo, moon,
  crowd1: bagel, crowd2: hair, crowd3: hat, crowd4: fan, crowd5: principle, crowd6: large,
});

// -------------------------------------------------------------------------------- As pictures

/** The grid every layer of a portrait shares: 100 units across the frame, room above for hats. */
export const PORTRAIT_BOX = '-14 -62 128 172';
const INNER = 45.5;
/** Inside the frame below its middle, anywhere above it. */
const clip = (r: number) => `M${50 - r} 50V-80H${50 + r}V50A${r} ${r} 0 0 1 ${50 - r} 50Z`;

let serial = 0;

export interface PortraitArt {
  /** The picture itself. */
  face: string;
  /** Overlays on the same grid, each its own `<svg>`; empty when it has none. */
  mouth: string;
  lids: string;
  light: string;
  tag: string;
  /** The mouth's centre in fractions of the box, for `transform-origin`. */
  origin: string;
}

/** How far a drawing may leave the frame sideways above its middle. */
const WIDE = 60;

export function portrait(who: SpeakerId, o: { rim?: boolean } = {}): PortraitArt {
  const p = CAST[who]();
  const id = `po${++serial}`;
  const rim = o.rim ?? true;
  const ink = 3.4;
  const R = 50;
  const body = draw(p.parts, { ink });
  const out = p.inside ? 'c' : 'a';
  // The white die-cut border goes round the frame and whatever leaves it, but not round what is cut off below.
  const border = rim ? `<circle cx="50" cy="50" r="${R + 4.6}" fill="#fff"/>${p.inside ? '' : `<g clip-path="url(#${id}b)">${draw(p.parts, { ink, rim: 4.6, flat: '#fff' })}</g>`}` : '';
  const defs = `<defs><clipPath id="${id}a"><path d="${clip(INNER).replace(`V-80H${50 + INNER}`, `H${50 - WIDE}V-80H${50 + WIDE}V50H${50 + INNER}`)}"/></clipPath><clipPath id="${id}b"><path d="${clip(R + 4.6).replace(`V-80H${50 + R + 4.6}`, `H${50 - WIDE - 6}V-80H${50 + WIDE + 6}V50H${50 + R + 4.6}`)}"/></clipPath><clipPath id="${id}c"><circle cx="50" cy="50" r="${INNER}"/></clipPath></defs>`;
  if (p.bare) {
    return { ...layers(p), face: svg(draw(p.parts, { ink, rim: rim ? 4.6 : 0 }), PORTRAIT_BOX) };
  }
  const face = svg(
    `${defs}${border}<circle cx="50" cy="50" r="${R}" fill="${INK}"/><circle cx="50" cy="50" r="${INNER}" fill="${p.back}"/>` +
      `<path d="M${50 - INNER} 50A${INNER} ${INNER} 0 0 1 ${50 + INNER} 50Q50 28 ${50 - INNER} 50Z" fill="#fff" opacity=".22"/>` +
      `${p.scene ? `<g clip-path="url(#${id}c)">${p.scene}</g>` : ''}<g clip-path="url(#${id}${out})">${body}</g>`,
    PORTRAIT_BOX,
  );
  return { ...layers(p), face };
}

/** What moves on top of the face. */
function layers(p: Portrait): Omit<PortraitArt, 'face'> {
  const m = p.mouth;
  return {
    mouth: m ? svg(mouthArt(m), PORTRAIT_BOX) : '',
    lids: p.lids ? svg(lidArt(p.lids), PORTRAIT_BOX) : '',
    light: p.light ? svg(p.light, PORTRAIT_BOX) : '',
    tag: p.tag,
    origin: m ? `${(((m.x + 14) / 128) * 100).toFixed(2)}% ${(((m.y - m.h * 0.35 + 62) / 172) * 100).toFixed(2)}%` : '50% 50%',
  };
}

/** An open mouth: dark, a tongue, the upper teeth. */
function mouthArt(m: NonNullable<Portrait['mouth']>): string {
  const { x, y, w, h } = m;
  const t = y - h / 2;
  const d = `M${x - w / 2} ${t + h * 0.12}Q${x} ${t - h * 0.1} ${x + w / 2} ${t + h * 0.12}Q${x + w * 0.46} ${t + h} ${x} ${t + h}Q${x - w * 0.46} ${t + h} ${x - w / 2} ${t + h * 0.12}Z`;
  const tooth = m.teeth === 'gap' ? [box(x - w * 0.3, t + h * 0.02, w * 0.24, h * 0.3, 1), box(x + w * 0.06, t + h * 0.02, w * 0.24, h * 0.3, 1)] : [box(x - w * 0.34, t + h * 0.02, w * 0.68, h * 0.22, 1.2)];
  return draw([fine(area(d, '#7a1526')), marks(area(oval(x, t + h * 0.86, w * 0.26, h * 0.24), '#ff8292'), ...tooth.map((q) => area(q, '#fff')))], { ink: 3.4 });
}

function lidArt(l: NonNullable<Portrait['lids']>): string {
  const one = (x: number) => [area(oval(x, l.y, l.r, l.r * 1.25), l.skin), tube(`M${x - l.r * 0.8} ${l.y + l.r * 0.1}Q${x} ${l.y + l.r * 0.8} ${x + l.r * 0.8} ${l.y + l.r * 0.1}`, 2.4, INK)];
  return draw([marks(...one(l.x - l.gap / 2), ...one(l.x + l.gap / 2))]);
}
