/**
 * The garage's catalogue in pictures (VISION §5, `src/meta/catalogue.ts`): one drawing for everything
 * the car can wear, on the 100 × 100 grid. The 3D things are made elsewhere; these are how the
 * catalogue, the fame card and the album show them.
 */
import type { CosmeticSlot } from '../../contracts/cosmetics';
import { gloveParts } from './glove';
import { area, box, disc, fine, inside, marks, oval, part, poly, star, tube, type Part, type Shape } from './ink';
import { cat, cone, cow, crown, eyes, pizzaSlice, shift, smile, topHat, TOY as T, umbrella } from './props';

const GLINT = '#ffffff';
const DIM = 'rgba(11,16,48,.16)';
const sparkle = (x: number, y: number, r: number, colour: string = GLINT): Shape => area(star(x, y, r, r * 0.3, 4), colour);
const heart = (x: number, y: number, r: number): string =>
  `M${x} ${y + r}C${x - r * 1.5} ${y} ${x - r * 1.15} ${y - r * 1.05} ${x - r * 0.5} ${y - r * 0.85}Q${x - r * 0.08} ${y - r * 0.72} ${x} ${y - r * 0.28}Q${x + r * 0.08} ${y - r * 0.72} ${x + r * 0.5} ${y - r * 0.85}C${x + r * 1.15} ${y - r * 1.05} ${x + r * 1.5} ${y} ${x} ${y + r}Z`;
/** Sound going out from a point, to the right (`side` 1) or the left. */
const waves = (x: number, y: number, side: number, colour: string = T.white, count = 3): Part =>
  fine(...Array.from({ length: count }, (_, i) => { const r = 9 + i * 9; return tube(`M${x + side * r * 0.72} ${y - r * 0.8}Q${x + side * r * 1.4} ${y} ${x + side * r * 0.72} ${y + r * 0.8}`, 4.6, colour); }));
const note = (x: number, y: number, s: number, colour: string): Part =>
  fine(area(oval(x, y + 16 * s, 6 * s, 4.6 * s), colour), area(oval(x + 19 * s, y + 12 * s, 6 * s, 4.6 * s), colour), tube(`M${x + 5 * s} ${y + 15 * s}V${y - 12 * s}L${x + 24 * s} ${y - 17 * s}V${y + 11 * s}`, 4 * s, colour));
const question = (x: number, y: number, s: number, colour: string): Shape[] => [
  tube(`M${x - 8 * s} ${y - 8 * s}Q${x - 7 * s} ${y - 19 * s} ${x + 2 * s} ${y - 18 * s}Q${x + 11 * s} ${y - 16 * s} ${x + 9 * s} ${y - 7 * s}Q${x + 7 * s} ${y - 1 * s} ${x} ${y + 1 * s}V${y + 6 * s}`, 7 * s, colour),
  area(disc(x, y + 17 * s, 4.4 * s), colour),
];

// ------------------------------------------------------------------------------------------ Paint

const ROOF = 'M24 48L33 27Q35 23 40 23H62Q67 23 70 27L81 48Z';
const SIDE = box(7, 44, 86, 28, 11);

/** The car from the side in a coat of paint, `pattern` and all. */
function painted(body: string, pattern: Shape[] = [], o: { trim?: string; glass?: string; hub?: string; tyre?: string } = {}): Part[] {
  const trim = o.trim ?? T.cherry;
  const wheel = (x: number): Part[] => [part(area(disc(x, 74, 12.5), o.tyre ?? T.navy)), marks(area(disc(x, 74, 6.8), o.hub ?? T.cream), area(disc(x, 74, 2.7), T.ink))];
  return [
    part(area(ROOF, body), area(SIDE, body)),
    inside(ROOF + SIDE, ...pattern, area(box(5, 62, 90, 14), DIM), tube('M36 27H64', 3, 'rgba(255,255,255,.55)'), tube('M14 49H22', 3.4, 'rgba(255,255,255,.55)')),
    fine(area('M33 45L40 31Q41 29 43 29H52V45Z', o.glass ?? T.sky), area('M57 45V29H61Q63 29 65 31L74 45Z', o.glass ?? T.sky)),
    fine(area(box(3, 60, 15, 10, 5), trim), area(box(82, 60, 15, 10, 5), trim)),
    fine(area(disc(84, 53, 5.5), T.white)),
    marks(area(disc(86, 53, 2.8), T.ink)),
    ...wheel(27),
    ...wheel(73),
  ];
}

const spots = (list: number[][], colour: string): Shape[] => list.map(([x, y, a, b = a]) => area(oval(x, y, a, b), colour));

const PAINT: Record<string, () => Part[]> = {
  classic: () => painted(T.orange, [area(box(5, 58, 90, 5), T.orangeD)]),
  beige: () => painted('#e4d3b2', [], { trim: '#c9b48d', glass: '#e9f1f4', hub: '#f6ecd7' }),
  cherry: () => painted(T.cherry, [area(box(5, 57, 90, 3), '#ff8f9e')], { trim: '#c3cce8' }),
  mint: () => [...painted('#8cf0cf', [area(box(5, 57, 90, 4), T.white)], { trim: T.white }), marks(sparkle(88, 26, 11), sparkle(14, 30, 7))],
  midnight: () => painted('#2b3680', [area(star(16, 54, 4.5, 1.8), '#ffe795'), area(star(48, 53, 3.4, 1.4), '#ffe795'), area(star(62, 58, 4, 1.6), '#ffe795'), area(star(33, 57, 3, 1.2), T.white)], { trim: T.navyL, glass: '#ffe795' }),
  bubblegum: () => [...painted(T.pink, [area(box(5, 57, 90, 4), '#ffd0e2')], { trim: T.pinkD }), fine(area(disc(93, 40, 11), '#ffc3da')), marks(tube('M88 36Q89 33 92 33', 3, GLINT))],
  taxi: () => painted(T.mustard, Array.from({ length: 11 }, (_, i) => [area(box(5 + i * 9, 50, 4.5, 4.5), T.ink), area(box(9.5 + i * 9, 54.5, 4.5, 4.5), T.ink)]).flat(), { trim: T.navy }),
  racing: () => [
    ...painted(T.white, [area(box(5, 47, 90, 6), T.skyD), area(box(5, 55, 90, 3), T.coral)], { trim: T.skyD }),
    fine(area(disc(50, 58, 10.5), T.white)),
    marks(tube('M47 55L51 52V64', 4, T.ink)),
  ],
  zebra: () => painted(T.white, [8, 18, 28, 39, 50, 60, 70, 81, 92].map((x, i) => tube(`M${x + 7} 18Q${x - 3} 40 ${x + (i % 2 ? 5 : -3)} 76`, i % 3 ? 4.4 : 5.6, T.ink)), { trim: T.navy }),
  cow: () => painted(T.white, [area('M4 42Q22 40 24 52Q20 62 4 60Z', T.navy), area('M36 50Q48 44 56 52Q58 62 46 62Q34 60 36 50Z', T.navy), area('M66 40Q82 42 78 54Q68 56 66 40Z', T.navy), area('M60 20Q74 22 72 32Q62 32 60 20Z', T.navy)], { trim: T.pink }),
  leopard: () => painted('#ffc56b', [[14, 52], [29, 55], [44, 51], [57, 57], [70, 52], [38, 60], [60, 24], [82, 60], [90, 47]].flatMap(([x, y]) => [tube(`M${x - 4} ${y + 2}A4.6 4.6 0 0 1 ${x + 3} ${y - 3.4}`, 3, T.brownD), tube(`M${x + 4} ${y - 0.4}A4.6 4.6 0 0 1 ${x - 1} ${y + 4.4}`, 3, T.brownD), area(disc(x, y, 1.9), '#c98328')])),
  melon: () => painted(T.green, [10, 25, 40, 55, 70, 85].map((x) => tube(`M${x + 4} 18Q${x - 4} 34 ${x + 4} 48T${x} 78`, 6, T.greenD)), { trim: '#ff6f7d', hub: '#ff6f7d' }),
  flames: () => painted('#2a315f', [area('M96 40H86Q70 44 68 53Q62 45 52 49Q57 55 47 59Q38 52 26 57Q40 62 52 65Q70 74 96 74Z', T.coral), area('M96 50H88Q76 52 74 58Q66 54 60 58Q64 64 74 67L96 72Z', T.mustard)], { trim: T.mustard }),
  cardboard: () => [
    part(area(ROOF, '#d9a566'), area(SIDE, '#d9a566')),
    inside(ROOF + SIDE, area(box(46, 20, 9, 60), '#ebc793'), area(box(5, 62, 90, 14), DIM)),
    marks(tube('M34 44L41 31H51V44ZM58 31H62L72 44H58Z', 2.8, T.skyD), tube('M84 48A5 5 0 1 0 84.1 48M10 62H20M80 62H91', 2.8, T.skyD)),
    ...[27, 73].flatMap((x) => [part(area(disc(x, 74, 12.5), '#c28d4e')), marks(tube(`M${x - 6} 74A6 6 0 1 0 ${x + 6} 74A6 6 0 1 0 ${x - 6} 74`, 2.8, T.skyD))]),
  ],
  chrome: () => [...painted('#e8effc', [area(box(5, 20, 90, 30), '#bfe0ff'), area('M5 50Q30 45 55 50T95 49V56H5Z', '#54628f'), area(box(5, 56, 90, 7), '#f4ead2'), area(box(5, 63, 90, 12), '#a9b5d6')], { trim: '#c8d2ea', hub: '#e8effc' }), marks(sparkle(22, 30, 11), sparkle(90, 34, 8))],
  galaxy: () => painted('#46309c', [area('M4 60Q30 40 58 52T96 46V58Q70 58 52 62T4 72Z', '#8b4fd0'), area('M12 60Q34 50 54 56T90 52Q66 58 50 60T12 64Z', '#ff8ac0'), ...[[16, 50, 2], [30, 47, 1.4], [44, 50, 2.2], [68, 47, 1.6], [62, 26, 1.8], [38, 26, 1.4], [78, 60, 1.8]].map(([x, y, r]) => area(disc(x, y, r), T.white))], { trim: T.purple, glass: '#b9a8ff' }),
  gold: () => [...painted(T.mustard, [area(poly(20, 76, 40, 20, 52, 20, 32, 76), '#ffe795'), area(poly(58, 76, 78, 20, 83, 20, 63, 76), '#ffe795')], { trim: T.mustardD, hub: '#ffe795' }), marks(sparkle(16, 32, 10), sparkle(88, 30, 12))],
  moonrock: () => painted('#d9d3c3', [...spots([[17, 53, 5], [37, 58, 4], [52, 51, 3], [66, 57, 6, 5], [80, 47, 3.4], [64, 25, 3]], '#b3ab97'), ...spots([[18, 54, 3.2], [67, 58, 3.8, 3]], '#c7c0ae')], { trim: '#8d9ac4' }),
};

// ------------------------------------------------------------------------------------------ Hands

const cuff = (colour: string, ribs: string): Part[] => [part(area(box(25, 78, 50, 17, 6), colour)), marks(...[34, 42, 50, 58, 66].map((x) => tube(`M${x} 82V91`, 3, ribs)))];
const MITT = 'M29 82V38Q29 9 51 9Q73 9 73 38V50Q79 35 89 37Q98 41 93 54Q87 70 73 77V82Z';

const GLOVES: Record<string, () => Part[]> = {
  white: () => gloveParts('open'),
  mittens: () => [
    part(area(MITT, T.coral)),
    inside(MITT, area(box(20, 26, 80, 9), T.cream), area(box(20, 44, 56, 9), T.cream), ...[34, 44, 54, 64].map((x) => area(poly(x, 34, x + 5, 39.5, x, 45, x - 5, 39.5), T.mustard))),
    ...cuff(T.cream, '#dcc79d'),
  ],
  dish: () => [
    ...gloveParts('open', '#ffe14d', '#e9a91e').slice(0, 2),
    part(area('M32 76H68L76 97H24Z', '#ffe14d')),
    marks(tube('M30 91H70', 3.4, '#e9a91e')),
    fine(area(disc(14, 74, 9), '#d9f3ff'), area(disc(88, 82, 7), '#d9f3ff'), area(disc(11, 50, 5), '#d9f3ff')),
    marks(tube('M10 71Q11 68 14 68', 2.6, GLINT), area(disc(86, 80, 1.8), GLINT)),
  ],
  boxing: () => [
    part(area('M27 76Q10 58 17 32Q25 8 53 8Q84 10 84 40Q84 62 74 76Z', T.cherry)),
    marks(tube('M34 20Q42 14 54 15', 5, '#ff8f9e')),
    fine(area('M25 44Q22 30 35 29Q47 31 47 45Q47 60 37 66Q24 62 25 44Z', T.cherry)),
    part(area(box(25, 73, 50, 21, 6), T.white)),
    marks(tube('M42 79L58 89M58 79L42 89', 3.4, T.cherry)),
  ],
  oven: () => [
    fine(tube('M36 92Q36 101 44 99', 4, T.white)),
    part(area(MITT, '#3f7df0')),
    inside(MITT, ...[14, 26, 38, 50, 62, 74].flatMap((y, i) => [30, 46, 62, 78, 94].map((x) => area(disc(x + (i % 2) * 8, y, 2.7), T.white))), area('M36 60Q44 50 54 56Q66 54 62 66Q54 74 44 70Q34 70 36 60Z', T.cherry)),
    part(area(box(25, 77, 50, 17, 5), T.white)),
    marks(tube('M32 85H68', 3, '#c9d3ee')),
  ],
  surgeon: () => [...gloveParts('peace', '#9fe6ea', '#58b9c4'), marks(tube('M26 24L30 38', 4, '#dffbfc'), tube('M67 24L62 38', 4, '#dffbfc')), waves(74, 84, 1, T.white, 2)],
  foam: () => [
    part(area('M33 50V16Q33 5 44 5Q55 5 55 16V43H72Q86 44 86 58V78Q86 94 70 94H36Q21 94 21 79V63Q21 52 33 50Z', '#3f7df0')),
    marks(tube('M55 43Q54 50 48 54', 3.4, '#2257c4'), tube('M70 44V54', 3.4, '#2257c4'), tube('M41 14V30', 4, '#9cc0ff')),
    marks(tube('M47 66L55 60V84M46 84H64', 6, T.white)),
  ],
  lobster: () => [
    part(area('M39 95Q27 82 23 64Q10 42 24 22Q33 7 47 5Q41 21 48 36Q57 17 75 12Q90 28 83 50Q78 71 63 80L61 95Z', T.cherry)),
    marks(...[[44, 24], [46, 33], [52, 32], [59, 23]].map(([x, y]) => area(disc(x, y, 3), T.white)), tube('M26 34Q28 24 35 18', 4.6, '#ff8f9e'), tube('M38 84H62', 3.4, T.cherryD)),
    ...eyes(50, 58, 20, 6.4),
  ],
  socks: () => [
    part(area('M40 95V70Q20 72 11 61Q7 52 14 46H46L14 44Q4 38 10 25Q20 8 48 9Q82 11 82 46V95Z', T.pink)),
    marks(area('M15 46H48Q40 58 18 57Q9 53 15 46Z', T.cherry), area('M18 53Q8 58 8 66Q14 70 20 62Q26 58 30 55Z', '#ffd0e2')),
    inside('M40 95V70Q20 72 11 61Q7 52 14 46H46L14 44Q4 38 10 25Q20 8 48 9Q82 11 82 46V95Z', area(box(36, 66, 50, 8), T.cream), area(box(36, 82, 50, 8), T.cream)),
    ...eyes(38, 24, 22, 9.4, -0.6, 0.5),
  ],
  paws: () => [
    part(area('M29 95V58Q8 48 14 28Q20 13 33 19Q37 5 50 7Q63 5 67 19Q80 13 86 28Q92 48 71 58V95Z', '#f0963f')),
    marks(area(oval(28, 31, 5.6, 7.4), T.pink), area(oval(42, 20, 5.6, 7.6), T.pink), area(oval(58, 20, 5.6, 7.6), T.pink), area(oval(72, 31, 5.6, 7.4), T.pink), area('M50 36Q67 38 68 53Q64 64 50 60Q36 64 32 53Q33 38 50 36Z', T.pink), tube('M40 44Q44 40 49 40', 3.6, '#ffd0e2')),
    marks(tube('M34 74Q50 80 66 74', 4, '#c96f1c'), tube('M34 85Q50 91 66 85', 4, '#c96f1c')),
  ],
  gold: () => [...gloveParts('open', T.mustard, T.mustardD), marks(tube('M27 26L31 38', 4, '#fff0ac'), tube('M50 16V28', 4, '#fff0ac'), sparkle(88, 30, 13), sparkle(12, 60, 9), sparkle(88, 86, 7))],
  // Nana's: knitted, darned at the thumb, and with the wool still on.
  wool: () => [
    ...gloveParts('open', '#fff1d6', '#e6cfa2'),
    marks(...[[40, 54], [50, 54], [60, 54], [45, 62], [55, 62], [50, 70], [31, 40], [29, 30], [46, 34], [45, 23], [62, 36], [64, 25]].map(([x, y]) => tube(`M${x - 3.6} ${y - 3}L${x} ${y + 2}L${x + 3.6} ${y - 3}`, 2.7, '#d9b981'))),
    part(area(box(29, 76, 42, 19, 6), '#fff1d6')),
    marks(area(box(29, 76, 42, 6, 3), T.coral), ...[37, 45.5, 54, 62.5].map((x) => tube(`M${x} 86V92`, 3, '#d9b981'))),
    fine(tube('M69 90Q84 96 88 84T78 66', 3.4, T.coral)),
    fine(tube('M78 66L94 40', 3.2, '#c9d3ee')),
  ],
  moon: () => [marks(area(disc(50, 50, 49), 'rgba(200,214,255,.34)')), ...gloveParts('open', '#e8ecff', '#a9b7ec'), marks(area('M58 52A12 12 0 1 0 58 74A9.6 9.6 0 0 1 58 52Z', '#ffe795'), area(star(14, 24, 5, 2), '#ffe795'), area(star(88, 74, 4, 1.6), '#ffe795'))],
};

// ------------------------------------------------------------------------------------------ Hats

const HAT: Record<string, () => Part[]> = {
  none: () => [
    // What a hat keeps off.
    fine(tube('M8 40H60Q76 40 76 28Q75 17 64 18Q56 20 58 28', 7, T.white), tube('M16 58H80Q94 60 92 72Q88 82 78 77', 7, T.white), tube('M10 75H52Q62 77 60 86', 7, T.white)),
  ],
  cone: () => cone(),
  party: () => [
    part(area('M50 14L79 82Q50 94 21 82Z', T.teal)),
    inside('M50 14L79 82Q50 94 21 82Z', tube('M20 44L64 24', 8, T.mustard), tube('M14 66L76 40', 8, T.coral), tube('M18 86L84 58', 8, T.mustard)),
    fine(area(star(50, 13, 15, 8, 9), T.coral)),
  ],
  pizza: () => [
    part(area(disc(50, 52, 42), '#d98a3c')),
    marks(area(disc(50, 52, 34), T.mustard)),
    fine(...[[36, 38], [62, 34], [70, 58], [46, 70], [30, 58]].map(([x, y]) => area(disc(x, y, 7), T.cherry))),
    marks(...[[34, 36], [60, 32], [68, 56], [44, 68], [28, 56]].map(([x, y]) => area(disc(x, y, 2.2), '#ff8292')), tube('M48 48L54 46', 4, T.green), tube('M56 74L60 79', 4, T.green), tube('M50 26L48 21', 4, T.green), tube('M52 58L49 61', 4, T.green)),
  ],
  propeller: () => [
    fine(tube('M50 36V16', 5, T.greyD)),
    part(area(oval(27, 15, 21, 6.5), T.teal), area(oval(73, 15, 21, 6.5), T.teal)),
    fine(area(disc(50, 15, 6), T.mustard)),
    part(area('M17 74Q16 34 50 33Q84 34 83 74Z', T.coral)),
    marks(area('M50 33Q35 46 34 75H66Q65 46 50 33Z', T.mustard), area('M50 33Q84 34 83 74H66Q65 46 50 33Z', T.sky)),
    part(area('M10 74Q50 60 90 74Q94 84 84 85Q50 74 16 85Q6 84 10 74Z', T.navy)),
  ],
  beret: () => [
    fine(tube('M52 26Q53 14 61 13', 6, T.cherryD)),
    part(area('M7 54Q5 27 44 22Q88 17 95 45Q97 63 76 68Q58 76 28 71Q8 67 7 54Z', T.cherry)),
    marks(tube('M22 42Q30 32 46 31', 5, '#ff8f9e')),
    fine(area('M27 68Q51 78 74 67L72 79Q50 88 30 80Z', T.navy)),
  ],
  chef: () => [
    part(area(disc(27, 38, 19), T.white), area(disc(50, 27, 21), T.white), area(disc(74, 38, 19), T.white), area(box(27, 40, 46, 46, 5), T.white)),
    marks(tube('M39 50V64', 3.4, '#cfd8f2'), tube('M50 46V64', 3.4, '#cfd8f2'), tube('M61 50V64', 3.4, '#cfd8f2')),
    fine(area(box(25, 69, 50, 18, 4), '#e8edfb')),
  ],
  cat: () => cat(),
  mayor: () => topHat(),
  cowboy: () => [
    part(area('M3 58Q22 78 50 76Q78 78 97 58Q101 80 74 87Q50 93 26 87Q-1 80 3 58Z', T.brown), area('M25 72L30 27Q37 11 50 22Q63 11 70 27L75 72Q50 84 25 72Z', T.brown)),
    marks(tube('M37 24L34 52', 4.6, '#b57a4c')),
    fine(area('M26.4 60Q50 71 73.6 60L75 72Q50 84 25 72Z', T.coral)),
    marks(area(star(50, 71, 6, 2.6), T.mustard)),
  ],
  nest: () => [
    part(area(disc(33, 42, 15), T.mustard), area(disc(66, 40, 16), T.mustard)),
    marks(...[[27, 38], [39, 38], [60, 35], [72, 35]].map(([x, y]) => area(disc(x, y, 2.6), T.ink))),
    fine(area(poly(28, 43, 38, 43, 33, 51), T.orange), area(poly(61, 41, 71, 41, 66, 50), T.orange)),
    part(area('M6 58Q50 72 94 58Q92 90 50 92Q8 90 6 58Z', '#a56a40')),
    marks(tube('M14 67L44 80', 3, T.brownD), tube('M30 68L70 84', 3, '#cf9058'), tube('M52 72L84 66', 3, T.brownD), tube('M20 80L54 86', 3, '#cf9058'), tube('M62 78L82 78', 3, T.brownD)),
  ],
  siren: () => [
    marks(tube('M8 30L18 38', 5, T.mustard), tube('M92 30L82 38', 5, T.mustard), tube('M50 2V12', 5, T.mustard), tube('M24 9L30 18', 5, T.mustard), tube('M76 9L70 18', 5, T.mustard)),
    part(area('M25 76V48Q25 23 50 23Q75 23 75 48V76Z', T.skyD)),
    marks(area('M50 23Q75 23 75 48V76H50Z', T.sky), area(oval(50, 56, 11, 14), '#d9f3ff'), tube('M34 38Q38 31 45 30', 4.4, GLINT)),
    part(area(box(14, 74, 72, 17, 6), T.navy)),
    marks(tube('M24 82H76', 3.4, T.navyL)),
  ],
  plant: () => [
    part(tube('M50 56Q46 26 22 22', 9, T.green), tube('M50 56Q54 22 78 16', 9, T.green), tube('M50 56Q30 44 12 48', 9, T.greenD), tube('M50 56Q72 42 90 46', 9, T.greenD), tube('M50 56V14', 9, T.green)),
    marks(tube('M50 50V16', 2.6, '#a9ecb2'), tube('M47 42Q40 28 26 24', 2.6, '#a9ecb2'), tube('M54 40Q60 24 74 19', 2.6, '#a9ecb2')),
    part(area('M27 62H73L67 93H33Z', T.coral)),
    fine(area(box(23, 54, 54, 12, 4), T.coralD)),
    ...eyes(50, 74, 20, 4.4), smile(50, 81, 12, 2.8, 0.7),
  ],
  umbrella: () => umbrella(),
  viking: () => [
    part(area('M22 56Q-4 52 6 12Q16 34 34 40Z', T.cream), area('M78 56Q104 52 94 12Q84 34 66 40Z', T.cream)),
    part(area('M18 76Q14 28 50 26Q86 28 82 76Z', T.grey)),
    marks(tube('M28 54Q30 40 42 36', 5, '#d8dff2')),
    fine(area(box(12, 66, 76, 14, 5), T.mustard), area('M44 27H56V92Q50 98 44 92Z', T.mustard)),
    marks(...[22, 34, 66, 78].map((x) => area(disc(x, 73, 2.6), T.mustardD))),
  ],
  wig: () => [
    part(...[[50, 24, 20], [28, 32, 17], [72, 32, 17], [16, 52, 14], [84, 52, 14], [20, 72, 14], [80, 72, 14], [30, 86, 11], [70, 86, 11]].map(([x, y, r]) => area(disc(x, y, r), '#ffb52e'))),
    marks(area('M36 44Q50 34 64 44V84Q50 92 36 84Z', T.ink)),
    marks(...[[46, 18], [26, 28], [70, 26], [14, 50], [84, 49], [18, 70], [80, 70]].map(([x, y]) => tube(`M${x - 6} ${y + 3}Q${x - 3} ${y - 6} ${x + 5} ${y - 3}`, 3.6, '#ffdf8f'))),
  ],
  tinfoil: () => [
    fine(tube('M50 20L40 6M50 20L62 4', 4, T.greyD), area(disc(40, 6, 4.4), T.coral), area(disc(62, 4, 4.4), T.teal)),
    part(area(poly(50, 12, 60, 26, 72, 48, 88, 80, 62, 88, 38, 86, 12, 82, 28, 50, 40, 28), '#ccd5ec')),
    marks(area(poly(50, 12, 60, 26, 54, 50, 40, 28), '#eef2fc'), area(poly(54, 50, 72, 48, 88, 80, 62, 88), '#9eaad0'), area(poly(28, 50, 54, 50, 38, 86, 12, 82), '#b4bfde'), area(poly(28, 50, 40, 28, 54, 50), '#dfe6f7'), area(poly(54, 50, 62, 88, 38, 86), '#d8e0f4')),
  ],
  cow: () => cow(),
  crown: () => crown(),
  halo: () => [
    part(area('M42 66Q30 42 6 46Q2 60 14 66Q8 74 20 80Q32 88 44 78Z', T.white), area('M58 66Q70 42 94 46Q98 60 86 66Q92 74 80 80Q68 88 56 78Z', T.white)),
    marks(tube('M14 58Q26 56 34 66', 3.4, '#cfd8f2'), tube('M86 58Q74 56 66 66', 3.4, '#cfd8f2'), tube('M22 72Q30 70 36 75', 3.4, '#cfd8f2'), tube('M78 72Q70 70 64 75', 3.4, '#cfd8f2')),
    part(tube('M18 26A32 11 0 1 0 82 26A32 11 0 1 0 18 26', 8, T.mustard)),
    marks(tube('M26 19Q38 13 52 14', 3, '#fff0ac')),
  ],
};

// ------------------------------------------------------------------------------------------ Eyes

const pair = (look = 0, lookY = 0, r = 21): Part[] => eyes(50, 52, 46, r, look, lookY);
const lid = (d: string): Shape => area(d, T.orange);

const EYES: Record<string, () => Part[]> = {
  standard: () => pair(0.3),
  sleepy: () => [
    ...pair(0, 0.5),
    fine(lid('M5 53A22 22 0 0 1 49 53Q27 59 5 53Z'), lid('M51 53A22 22 0 0 1 95 53Q73 59 51 53Z')),
    marks(tube('M76 14H90L76 27H90', 4.4, T.white), tube('M62 6H70L62 14H70', 3.4, T.white)),
  ],
  lashes: () => [fine(...[[8, 40, 0, 30], [17, 33, 11, 21], [28, 30, 27, 17], [72, 30, 73, 17], [83, 33, 89, 21], [92, 40, 100, 30]].map(([a, b, c, d]) => tube(`M${a} ${b}L${c} ${d}`, 5, T.ink))), ...pair(-0.3, -0.2), marks(area(oval(10, 80, 7, 4), '#ff9cb0'), area(oval(90, 80, 7, 4), '#ff9cb0'))],
  brows: () => [...shift(pair(0.4, 0), 0, 6), part(tube('M8 26Q24 10 44 20', 9, T.brownD), tube('M56 30Q74 24 92 32', 9, T.brownD))],
  reading: () => [
    ...pair(0, 0.6, 17),
    fine(tube('M8 50Q-4 62 6 78Q16 90 34 86', 2.6, T.mustard), tube('M92 50Q104 62 94 78Q84 90 66 86', 2.6, T.mustard)),
    part(tube('M6 52A21 21 0 1 0 48 52A21 21 0 1 0 6 52', 5, T.pinkD), tube('M52 52A21 21 0 1 0 94 52A21 21 0 1 0 52 52', 5, T.pinkD), tube('M47 48Q50 45 53 48', 5, T.pinkD)),
    marks(tube('M14 43Q17 38 22 37', 3.4, GLINT), tube('M60 43Q63 38 68 37', 3.4, GLINT)),
  ],
  cinema: () => [
    part(area('M3 28H97V56Q97 74 76 74H66Q56 74 50 62Q44 74 34 74H24Q3 74 3 56Z', T.white)),
    fine(area('M11 36H43V52Q43 66 32 66H24Q11 66 11 54Z', T.cherry), area('M57 36H89V54Q89 66 76 66H68Q57 66 57 52Z', T.sky)),
    marks(tube('M18 43L26 43', 4, '#ff9fab'), tube('M64 43L72 43', 4, '#d9f3ff')),
  ],
  googly: () => [
    part(area(disc(27, 46, 23), T.white), area(disc(75, 56, 20), T.white)),
    marks(area(disc(18, 56, 11), T.ink), area(disc(83, 45, 9.6), T.ink), area(disc(14, 52, 3.4), GLINT), area(disc(80, 41, 3), GLINT), tube('M36 28Q44 34 45 44', 3.4, '#cfd8f2')),
  ],
  sunglasses: () => [
    part(area('M2 34H98L95 44Q94 70 74 70Q56 70 53 48H47Q44 70 26 70Q6 70 5 44Z', T.ink)),
    marks(area('M10 41H42Q42 63 27 63Q11 63 10 41Z', '#2f3b78'), area('M58 41H90Q89 63 73 63Q58 63 58 41Z', '#2f3b78'), tube('M16 47L25 57', 5, '#7f8fd6'), tube('M64 47L73 57', 5, '#7f8fd6')),
  ],
  monocle: () => [
    ...pair(0.2, 0),
    part(tube('M50 52A23 23 0 1 0 96 52A23 23 0 1 0 50 52', 6, T.mustard)),
    fine(tube('M92 66Q98 84 84 96', 3, T.mustard), tube('M8 24Q24 16 42 26', 6, T.brownD), tube('M56 18Q74 6 92 16', 6, T.brownD)),
    marks(tube('M60 42Q64 36 70 35', 3.6, GLINT)),
  ],
  hearts: () => [fine(area(disc(27, 52, 22), T.white), area(disc(73, 52, 22), T.white)), marks(area(heart(27, 54, 13.5), T.cherry), area(heart(73, 54, 13.5), T.cherry), area(disc(21, 48, 2.8), '#ff9fab'), area(disc(67, 48, 2.8), '#ff9fab')), fine(area(heart(50, 14, 8), T.cherry))],
};

// ------------------------------------------------------------------------------------------ Wheels

const spokes = (count: number, r0: number, r1: number, pen: number, colour: string, turn = 0): Shape[] =>
  Array.from({ length: count }, (_, i) => {
    const a = ((i * 360) / count + turn) * (Math.PI / 180);
    return tube(`M${(50 + r0 * Math.cos(a)).toFixed(1)} ${(50 + r0 * Math.sin(a)).toFixed(1)}L${(50 + r1 * Math.cos(a)).toFixed(1)} ${(50 + r1 * Math.sin(a)).toFixed(1)}`, pen, colour);
  });
const around = (count: number, r: number, f: (x: number, y: number, i: number) => Shape, turn = 0): Shape[] =>
  Array.from({ length: count }, (_, i) => {
    const a = ((i * 360) / count + turn) * (Math.PI / 180);
    return f(+(50 + r * Math.cos(a)).toFixed(1), +(50 + r * Math.sin(a)).toFixed(1), i);
  });

const WHEELS: Record<string, () => Part[]> = {
  standard: () => [part(area(disc(50, 50, 42), T.navy)), marks(tube('M22 34A32 32 0 0 1 40 19', 5, T.navyL)), fine(area(disc(50, 50, 24), T.cream)), marks(area(disc(50, 50, 8), T.ink), ...around(5, 15.5, (x, y) => area(disc(x, y, 2.6), T.tan), -90))],
  wagon: () => [part(...spokes(8, 8, 36, 7, T.brown)), part(tube('M12 50A38 38 0 1 0 88 50A38 38 0 1 0 12 50', 9, '#a56a40')), marks(tube('M18 36A36 36 0 0 1 40 14.6', 3, '#d79c66')), part(area(disc(50, 50, 12), T.brownD)), marks(area(disc(50, 50, 4.4), T.tan))],
  cookie: () => [part(area('M50 8Q62 5 70 13Q84 15 86 30Q97 40 91 54Q92 70 80 76Q74 90 58 89Q46 96 35 88Q20 88 16 74Q4 64 10 50Q6 34 20 27Q26 11 40 13Q45 7 50 8Z', '#dba15c')), marks(tube('M26 32Q34 21 48 20', 4.6, '#f2c78d')), fine(...[[34, 40, 7], [58, 32, 6], [70, 54, 7.4], [48, 58, 6], [32, 68, 6], [62, 76, 5.4]].map(([x, y, r]) => area(disc(x, y, r), T.brownD))), marks(...[[52, 44], [44, 78], [76, 38], [22, 54]].map(([x, y]) => area(disc(x, y, 2), '#b97b3a')))],
  donut: () => [
    part(area(`${disc(50, 50, 42)}`, '#e0a35c')),
    fine(area('M50 12Q66 10 76 21Q90 30 88 47Q92 62 80 72Q72 88 55 85Q42 92 30 82Q14 78 14 60Q6 46 17 34Q24 18 38 17Q44 11 50 12Z', T.pink)),
    marks(...([[30, 34, 40, T.teal], [46, 23, -20, T.mustard], [66, 28, 60, T.white], [77, 46, 10, T.coral], [72, 66, -50, T.teal], [54, 77, 20, T.mustard], [34, 70, 70, T.white], [23, 54, -30, T.coral]] as [number, number, number, string][]).map(([x, y, a, c]) => { const r = (a * Math.PI) / 180; const dx = 4 * Math.cos(r); const dy = 4 * Math.sin(r); return tube(`M${(x - dx).toFixed(1)} ${(y - dy).toFixed(1)}L${(x + dx).toFixed(1)} ${(y + dy).toFixed(1)}`, 4.2, c); })),
    fine(area(disc(50, 50, 13), '#6b4424')),
    marks(area(disc(50, 50, 11), T.ink)),
  ],
  melon: () => [part(area(disc(50, 50, 42), T.greenD)), marks(area(disc(50, 50, 36), '#d9f7c8'), area(disc(50, 50, 32), '#ff6473'), tube('M28 40Q34 28 46 25', 4.6, '#ffa3ac'), ...around(8, 20, (x, y) => area(oval(x, y, 2.4, 3.6), T.ink), 12), ...around(4, 9, (x, y) => area(oval(x, y, 2, 3), T.ink), 40))],
  cheese: () => [part(area('M50 50L88 32A42 42 0 1 1 68 12Z', T.cherry)), marks(area('M50 50L81 35A35 35 0 1 1 65 18.4Z', '#ffd765')), fine(...[[32, 38, 6.4], [48, 72, 7], [68, 60, 5.4], [28, 60, 4.4], [48, 28, 4]].map(([x, y, r]) => area(disc(x, y, r), T.mustardD))), part(area('M62 40L92 8L98 30Z', '#ffd765')), marks(area(disc(86, 23, 3), T.mustardD))],
  vinyl: () => [part(area(disc(50, 50, 42), '#1b2047')), marks(tube('M16 50A34 34 0 1 0 84 50A34 34 0 1 0 16 50', 1.8, '#3b4684'), tube('M22 50A28 28 0 1 0 78 50A28 28 0 1 0 22 50', 1.8, '#3b4684'), area('M50 50L18 23A42 42 0 0 1 34 11.2Z', 'rgba(255,255,255,.22)'), area('M50 50L82 77A42 42 0 0 1 66 88.8Z', 'rgba(255,255,255,.22)')), fine(area(disc(50, 50, 16), T.coral)), marks(tube('M41 45H59', 2.6, T.paper), tube('M44 56H56', 2.6, T.paper), area(disc(50, 50, 3), T.ink))],
  monster: () => [part(...spokes(12, 38, 43, 11, T.navy, 15), area(disc(50, 50, 39), T.navy)), marks(tube('M22 38A30 30 0 0 1 38 22.5', 5, T.navyL)), fine(area(disc(50, 50, 22), T.cherry)), marks(...around(6, 14.5, (x, y) => area(disc(x, y, 3), T.white)), area(disc(50, 50, 6.4), T.white))],
  gold: () => [part(area(disc(50, 50, 42), T.navy)), fine(area(disc(50, 50, 29), T.mustard)), marks(area(star(50, 50, 23, 10.6), '#fff0ac'), area(star(50, 50, 15, 7), T.mustardD), sparkle(80, 20, 13), sparkle(20, 78, 8))],
};

// ------------------------------------------------------------------------------------------ Trails

const TRAIL: Record<string, () => Part[]> = {
  none: () => [fine(tube('M8 76Q36 70 50 54T92 18', 6, T.white), tube('M22 92Q50 84 64 66T96 40', 5, T.white), tube('M6 52Q22 48 32 38T58 14', 5, T.white))],
  bubbles: () => [fine(area(disc(26, 74, 17), '#bfeaff'), area(disc(58, 58, 14), '#d9f3ff'), area(disc(80, 30, 17), '#bfeaff'), area(disc(48, 26, 9), '#d9f3ff'), area(disc(82, 74, 8), '#bfeaff'), area(disc(16, 40, 6), '#d9f3ff')), marks(tube('M15 70Q17 62 24 60', 4, GLINT), tube('M50 54Q52 49 57 48', 3.6, GLINT), tube('M69 26Q71 18 78 16', 4, GLINT))],
  petals: () => [fine(...([[22, 76, 30], [46, 52, -20], [76, 66, 60], [72, 24, 10], [32, 26, -50]] as number[][]).map(([x, y, a]) => { const r = (a * Math.PI) / 180; const p = (u: number, v: number) => `${(x + u * Math.cos(r) - v * Math.sin(r)).toFixed(1)} ${(y + u * Math.sin(r) + v * Math.cos(r)).toFixed(1)}`; return area(`M${p(0, 17)}Q${p(-17, 2)} ${p(-7, -15)}Q${p(-3, -14)} ${p(0, -9)}Q${p(3, -14)} ${p(7, -15)}Q${p(17, 2)} ${p(0, 17)}Z`, T.pink); })), marks(...[[20, 74], [45, 50], [74, 64], [70, 22], [31, 25]].map(([x, y]) => area(disc(x, y, 3), '#ffd8e6')))],
  confetti: () => [fine(...([[18, 78, 20, T.coral], [40, 62, -30, T.teal], [62, 74, 50, T.mustard], [84, 58, 10, T.pink], [28, 38, 60, T.mustard], [56, 36, 0, T.coral], [78, 24, -40, T.teal], [44, 14, 30, T.pink], [12, 18, -10, T.sky], [88, 88, 30, T.sky]] as [number, number, number, string][]).map(([x, y, a, c]) => { const r = (a * Math.PI) / 180; const p = (u: number, v: number) => [x + u * Math.cos(r) - v * Math.sin(r), y + u * Math.sin(r) + v * Math.cos(r)]; return area(poly(...p(-8, -5), ...p(8, -5), ...p(8, 5), ...p(-8, 5)), c); }))],
  stars: () => [part(area(star(70, 32, 25, 11, 5, 12), T.mustard)), fine(area(star(32, 60, 17, 7.6, 5, -14), T.mustard), area(star(74, 78, 11, 5, 5, 20), T.white), area(star(14, 88, 9, 4, 5, 0), T.white), area(star(28, 22, 9, 4, 5, 30), T.white)), marks(tube('M62 26L67 18', 4, '#fff0ac'))],
  rainbow: () => [
    part(tube('M18 74A34 34 0 0 1 82 74', 29, T.cherry)),
    marks(...([[46, T.cherry], [40, T.orange], [34, T.mustard], [28, T.green], [22.5, T.skyD]] as [number, string][]).map(([r, c]) => tube(`M${50 - r} 78A${r} ${r} 0 0 1 ${50 + r} 78`, 6.4, c))),
    fine(area(disc(12, 76, 10), T.white), area(disc(26, 72, 12), T.white), area(disc(38, 80, 9), T.white), area(box(6, 76, 38, 12, 6), T.white)),
    fine(area(disc(62, 80, 9), T.white), area(disc(75, 72, 12), T.white), area(disc(88, 77, 10), T.white), area(box(56, 76, 38, 12, 6), T.white)),
  ],
  pizza: () => pizzaSlice(),
  question: () => [part(...question(66, 40, 1.7, T.coral)), part(...question(26, 62, 1.05, T.mustard)), fine(...question(86, 82, 0.6, T.teal))],
  moondust: () => [
    part(...[[80, 26, 9], [66, 36, 12], [49, 47, 16], [27, 62, 21], [48, 66, 13]].map(([x, y, r]) => area(disc(x, y, r), '#f6e8c2'))),
    marks(tube('M12 58Q16 47 27 46', 4.4, T.white), tube('M40 38Q44 34 50 35', 4, T.white), tube('M60 30Q63 27 67 28', 3.4, T.white), area(disc(30, 68, 4), '#dcc995'), area(disc(20, 72, 2.4), '#dcc995'), area(disc(48, 54, 3), '#dcc995')),
    marks(sparkle(24, 22, 14, '#ffe795'), sparkle(80, 62, 13, '#ffe795'), sparkle(50, 12, 8, '#ffe795'), sparkle(64, 86, 8, '#ffe795')),
  ],
};

// ------------------------------------------------------------------------------------------ Horns

const lips = (y = 50): Part[] => [
  part(area(`M6 ${y - 2}Q22 ${y - 30} 38 ${y - 26}Q46 ${y - 25} 50 ${y - 19}Q54 ${y - 25} 62 ${y - 26}Q78 ${y - 30} 94 ${y - 2}Q78 ${y + 34} 50 ${y + 34}Q22 ${y + 34} 6 ${y - 2}Z`, T.cherry)),
  marks(area(`M18 ${y - 2}Q34 ${y - 14} 50 ${y - 9}Q66 ${y - 14} 82 ${y - 2}Q68 ${y + 20} 50 ${y + 20}Q32 ${y + 20} 18 ${y - 2}Z`, T.ink), area(`M26 ${y - 6}Q38 ${y - 11} 50 ${y - 7.6}Q62 ${y - 11} 74 ${y - 6}L70 ${y + 2}H30Z`, T.white), area(oval(50, y + 15, 13, 5), '#ff8292'), tube(`M22 ${y - 14}Q30 ${y - 21} 38 ${y - 20}`, 3.6, '#ff9fab')),
];

const HORN: Record<string, () => Part[]> = {
  beep: () => [part(area(disc(42, 52, 36), T.navy)), fine(area(disc(42, 52, 24), T.coral)), marks(tube('M28 44Q32 36 41 35', 4.6, '#ffb3a6'), tube('M35 52V60M42 50V62M49 52V60', 3.6, T.ink)), waves(74, 52, 1, T.white, 2)],
  duck: () => [
    part(area('M14 62Q8 48 18 46Q28 54 40 50Q34 40 38 28Q44 12 60 14Q78 18 76 36Q76 44 70 50Q90 56 86 72Q80 90 50 90Q20 90 14 62Z', T.mustard)),
    marks(tube('M34 66Q48 78 62 66', 4.6, T.mustardD)),
    fine(area('M74 28Q88 26 94 33Q88 42 74 40Q72 34 74 28Z', T.orange), area(disc(61, 28, 5), T.white)),
    marks(area(disc(62.6, 28, 2.7), T.ink), tube('M48 24Q51 20 56 19', 3.6, '#fff0ac')),
  ],
  clown: () => [
    part(area(disc(20, 62, 18), T.cherry)),
    marks(tube('M10 57Q12 50 19 49', 4, '#ff8f9e')),
    part(area(box(34, 54, 22, 14, 3), T.mustardD), area('M54 52Q74 50 88 22Q98 48 92 84Q76 70 54 70Z', T.mustard)),
    fine(area(oval(91, 53, 7, 31), T.mustardD)),
    marks(tube('M60 57Q72 54 80 44', 4, '#fff0ac'), area(oval(91.6, 53, 3, 24), T.ink)),
  ],
  moo: () => [
    fine(tube('M36 20Q50 2 64 20', 7, T.brown)),
    part(area('M32 20H68L84 80Q50 90 16 80Z', T.mustard)),
    marks(area('M32 20H46Q50 38 38 46Q28 46 26 42Z', T.navy), area('M62 50Q76 48 76 58Q72 68 62 66Q54 58 62 50Z', T.navy), tube('M58 26H66', 4, '#fff0ac')),
    fine(area(disc(50, 88, 8), T.mustardD)),
    waves(84, 58, 1, T.white, 1), waves(16, 58, -1, T.white, 1),
  ],
  doorbell: () => [part(area(box(24, 8, 44, 84, 12), T.mustard)), marks(tube('M32 18H46', 4, '#fff0ac')), fine(area(disc(46, 42, 14), T.cream)), marks(area(disc(46, 42, 7.4), T.coral), tube('M34 72H58', 4, T.mustardD), tube('M37 80H55', 4, T.mustardD)), waves(70, 42, 1, T.white, 2)],
  trombone: () => [
    part(tube('M2 74H84Q95 74 95 64Q95 54 84 54H24', 6.4, T.mustard)),
    fine(tube('M40 52V76M56 52V76', 5, T.mustardD), area(box(-4, 69, 10, 10, 3), T.grey)),
    part(tube('M24 54Q12 54 12 43Q12 32 24 32H48', 6.4, T.mustard), area('M42 27Q64 27 78 8Q88 32 78 56Q64 37 42 37Z', T.mustard)),
    fine(area(oval(79, 32, 5.4, 24), T.mustardD)),
    marks(tube('M22 30H46Q60 30 70 20', 2.8, '#fff0ac'), area(oval(80, 32, 2, 17), T.ink)),
    note(20, 6, 0.62, T.white),
  ],
  meow: () => [
    part(area('M14 36L20 6L40 22H60L80 6L86 36Q94 62 78 78Q66 90 50 90Q34 90 22 78Q6 62 14 36Z', T.navy)),
    marks(area(poly(25, 17, 29, 32, 38, 24), T.pink), area(poly(75, 17, 71, 32, 62, 24), T.pink), tube('M26 46Q33 53 40 46', 4.4, T.mustard), tube('M60 46Q67 53 74 46', 4.4, T.mustard), area('M34 80Q30 62 42 58H58Q70 62 66 80Q50 90 34 80Z', T.white), area('M46 57H54L50 62Z', T.pinkD), area(oval(50, 73, 9, 10), T.ink), area(oval(50, 78, 5.6, 4), '#ff8292')),
    marks(tube('M4 58L20 62M2 70L19 70M96 58L80 62M98 70L81 70', 2.8, T.grey)),
  ],
  opera: () => [
    part(area('M28 10H68Q72 44 48 50Q24 44 28 10Z', '#d9f3ff'), area(box(45, 48, 6, 32, 2), '#d9f3ff'), area(oval(48, 84, 22, 6), '#d9f3ff')),
    marks(area('M30 26H66Q64 42 48 45Q32 42 30 26Z', T.sky), tube('M35 16V30', 4, GLINT)),
    note(74, 52, 0.95, T.mustard),
  ],
  crowd: () => [
    part(area(disc(24, 40, 14), T.skin1), area(disc(76, 40, 14), T.skin4), area(disc(50, 30, 16), T.skin3)),
    marks(area('M10 38Q10 24 24 24Q38 24 38 38Q30 30 10 38Z', T.orangeD), area('M62 36Q64 24 77 25Q90 26 90 40Q80 30 62 36Z', T.ink), area('M34 26Q38 12 51 13Q66 14 66 30Q52 20 34 26Z', T.brownD)),
    marks(area(oval(24, 46, 4.4, 5.4), T.ink), area(oval(76, 46, 4.4, 5.4), T.ink), area(oval(50, 38, 5.4, 6.4), T.ink), ...[[19, 38], [29, 38], [71, 38], [81, 38], [44, 29], [56, 29]].map(([x, y]) => area(disc(x, y, 2.1), T.ink))),
    part(area(box(6, 56, 88, 34, 9), T.orange)),
    marks(area(box(6, 74, 88, 6), T.orangeD), area(box(40, 62, 20, 9, 2), T.paper)),
    fine(area(box(11, 62, 13, 9, 4), T.cherry), area(box(76, 62, 13, 9, 4), T.cherry)),
  ],
  gary: () => [
    marks(area(disc(50, 38, 38), 'rgba(255,207,63,.34)')),
    part(area(box(45, 66, 10, 22, 2), T.greyD), area(oval(50, 91, 24, 6), T.greyD), tube('M22 40Q22 72 50 72Q78 72 78 40', 6, T.greyD)),
    part(area(box(31, 6, 38, 58, 19), T.grey)),
    marks(area(box(31, 32, 38, 7), T.mustard), ...[16, 24, 46, 54].map((y) => tube(`M39 ${y}H61`, 3.4, T.navy))),
  ],
};

// ------------------------------------------------------------------------------------------ Engines

const ENGINE: Record<string, () => Part[]> = {
  petrol: () => [
    part(area(box(22, 40, 56, 42, 6), T.grey), area(box(30, 26, 40, 18, 4), T.cherry), area(box(76, 50, 16, 14, 3), T.greyD), area(box(8, 48, 16, 22, 3), T.greyD)),
    marks(tube('M38 32V38M46 32V38M54 32V38M62 32V38', 3.4, T.cherryD), tube('M30 74H70', 3.4, T.greyD)),
    fine(area(disc(50, 60, 13), T.navy)),
    marks(...[0, 60, 120].map((a) => { const r = (a * Math.PI) / 180; return tube(`M${(50 - 8 * Math.cos(r)).toFixed(1)} ${(60 - 8 * Math.sin(r)).toFixed(1)}L${(50 + 8 * Math.cos(r)).toFixed(1)} ${(60 + 8 * Math.sin(r)).toFixed(1)}`, 4, T.mustard); })),
    fine(area(disc(86, 32, 8), T.white), area(disc(94, 18, 6), T.white)),
  ],
  mouth: () => [...lips(50), waves(50, 4, 0, T.white, 0)],
  sewing: () => [
    part(area(box(6, 76, 88, 14, 4), T.brown)),
    part(area('M14 76V28Q14 18 26 18H74Q88 18 88 32V52H72V40H34V76Z', T.navy)),
    fine(tube('M80 52V70', 4, T.grey), area(disc(16, 32, 9), T.mustard)),
    marks(tube('M40 28H66', 4, T.mustard), tube('M30 70Q52 58 80 72', 3, T.coral), area(disc(16, 32, 3), T.ink)),
    fine(area(box(44, 6, 12, 13, 3), T.coral)),
  ],
  kazoo: () => [
    part(area('M6 62L70 30Q84 24 92 34Q98 46 86 54L22 86Q10 90 4 80Q0 70 6 62Z', T.teal)),
    marks(tube('M14 68L58 46', 4.4, '#8df5ea')),
    part(area(disc(62, 34, 14), T.mustard)),
    fine(area(disc(62, 32, 7.4), T.cream)),
    note(16, 22, 0.8, T.white),
  ],
  purr: () => [
    part(area('M8 72Q8 40 44 40Q86 38 92 66Q94 84 80 84H22Q8 84 8 72Z', T.navy), tube('M88 76Q98 88 80 90H54', 9, T.navy)),
    part(area('M8 42L14 24L27 34H40L53 24L58 42Q63 57 53 66Q43 74 33 74Q20 73 12 65Q3 55 8 42Z', T.navy)),
    marks(area('M22 68Q19 59 27 55Q33 49 39 55Q47 59 44 68Q33 74 22 68Z', T.white), area(poly(16, 30, 18, 38, 25, 35), T.pink), area(poly(51, 30, 49, 38, 42, 35), T.pink), tube('M15 51Q20 56 25 51', 3, T.mustard), tube('M42 51Q47 56 52 51', 3, T.mustard), area('M30 57H37L33.5 61Z', T.pinkD)),
    fine(area(heart(76, 22, 12), T.cherry), area(heart(56, 10, 6), T.cherry)),
  ],
  spaceship: () => [
    part(area('M36 74Q34 92 50 100Q66 92 64 74Z', T.orange)),
    marks(area('M43 74Q42 85 50 90Q58 85 57 74Z', T.mustard)),
    part(area('M28 50Q10 58 12 80L32 72Z', T.coral), area('M72 50Q90 58 88 80L68 72Z', T.coral)),
    part(area('M50 2Q76 20 72 58L66 78H34L28 58Q24 20 50 2Z', T.white)),
    inside('M50 2Q76 20 72 58L66 78H34L28 58Q24 20 50 2Z', area(box(20, 0, 60, 20), T.coral), area(box(58, 0, 20, 80), 'rgba(11,16,48,.12)')),
    fine(area(disc(50, 40, 11), T.sky)),
    marks(tube('M43 37Q45 33 49 32', 3.4, GLINT), tube('M38 66H62', 3.4, T.grey)),
  ],
};

const SHELVES: Record<CosmeticSlot, Record<string, () => Part[]>> = { paint: PAINT, gloves: GLOVES, hat: HAT, eyes: EYES, wheels: WHEELS, trail: TRAIL, horn: HORN, engine: ENGINE };

/** The picture of an item, or of what it is not: a box with a question mark for one nobody has drawn. */
export function itemArt(slot: CosmeticSlot, id: string): Part[] {
  return SHELVES[slot]?.[id]?.() ?? [part(area(box(16, 24, 68, 62, 7), '#d9a566')), fine(...question(50, 56, 1.2, T.white))];
}

/** The items there is a picture for, for the test that nothing in the catalogue goes without. */
export const drawnItems = (slot: CosmeticSlot): readonly string[] => Object.keys(SHELVES[slot]);

export { heart, note, question, sparkle, waves };
