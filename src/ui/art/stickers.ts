/**
 * The album's stickers. One is a coloured shape with a thing on it that does not quite fit, cut out
 * round both. A glyph id names the thing (`STICKER_GLYPHS`); the colour is the album's, and a rare one is
 * printed on foil. Whatever is not in the list and is a letter or two long becomes a letter on a button.
 *
 * Strings only, no DOM: the album, the moment one is won and the photo frames all use the same picture.
 */
import { layoutWord } from '../lettering/word';
import { gloveParts, HOSE, HOSE_LIGHT } from './glove';
import { area, box, disc, draw, fine, inside, marks, moved, oval, part, poly, star, svg, tube, type Part } from './ink';
import { itemArt } from './items';
import { albumBook, dial, horn, mapSheet, sleepingCat } from './menuArt';
import {
  balloon, bench, bin, blimp, boat, bolt, bus, cake, camera, carFront, carSide, cat, clamp, cloud, cone, cow, crane, crown, disguiseBox, eyes, flag, flower,
  heart, hydrant, knitting, legs, mailbox, melon, moonFace, needle, newspaper, phone, pigeon, pipSign, pizzaSlice, pizzaTower, planet, radio, rain,
  shootingStar, smile, sock, stopwatch, sun, telescope, ticket, topHat, towers, TOY as T, tree, trophy, umbrella, wheel,
} from './props';

const W = '#ffffff';
const GLINT = 'rgba(255,255,255,.75)';

// ------------------------------------------------------------------------------ What they stand on

type Ground = 'disc' | 'burst' | 'scallop' | 'shield' | 'hex' | 'arch' | 'card' | 'none';

const around = (count: number, r: number, turn = 0): [number, number][] =>
  Array.from({ length: count }, (_, i) => {
    const a = ((turn + (i * 360) / count - 90) * Math.PI) / 180;
    return [50 + r * Math.cos(a), 50 + r * Math.sin(a)];
  });

const GROUNDS: Record<Exclude<Ground, 'none'>, (r: number) => string> = {
  disc: (r) => disc(50, 50, r),
  burst: (r) => star(50, 50, r + 5, r - 2, 16),
  scallop: (r) => {
    const p = around(12, r);
    const bump = (r * Math.PI) / 12 + 0.6;
    return `M${p[0][0].toFixed(1)} ${p[0][1].toFixed(1)}${[...p.slice(1), p[0]].map(([x, y]) => `A${bump.toFixed(1)} ${bump.toFixed(1)} 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)}`).join('')}Z`;
  },
  shield: (r) => `M50 ${50 - r * 1.04}Q${50 + r * 0.4} ${50 - r * 0.78} ${50 + r * 0.88} ${50 - r * 0.8}V${50 + r * 0.08}Q${50 + r * 0.84} ${50 + r * 0.72} 50 ${50 + r * 1.08}Q${50 - r * 0.84} ${50 + r * 0.72} ${50 - r * 0.88} ${50 + r * 0.08}V${50 - r * 0.8}Q${50 - r * 0.4} ${50 - r * 0.78} 50 ${50 - r * 1.04}Z`,
  hex: (r) => poly(...around(6, r + 3, 30).flat()),
  arch: (r) => `M${50 - r * 0.86} ${50 + r * 0.96}V${50 - r * 0.12}A${r * 0.86} ${r * 0.86} 0 0 1 ${50 + r * 0.86} ${50 - r * 0.12}V${50 + r * 0.96}Z`,
  card: (r) => box(50 - r * 0.86, 50 - r * 0.96, r * 1.72, r * 1.92, r * 0.24),
};

function channel(hex: string, i: number): number {
  return parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
}
/** `a` with `t` of `b` in it (both #rrggbb). */
export function mix(a: string, b: string, t: number): string {
  let out = '#';
  for (let i = 0; i < 3; i++) out += Math.round(channel(a, i) + (channel(b, i) - channel(a, i)) * t).toString(16).padStart(2, '0');
  return out;
}

/** The ground in its colour, with a little print on it. */
function ground(kind: Exclude<Ground, 'none'>, colour: string): Part[] {
  const g = GROUNDS[kind];
  const light = mix(colour, W, 0.24);
  const print =
    kind === 'disc' || kind === 'burst'
      ? Array.from({ length: 8 }, (_, i) => {
          const a = (i * Math.PI) / 4;
          return area(poly(50, 58, 50 + 90 * Math.cos(a), 58 + 90 * Math.sin(a), 50 + 90 * Math.cos(a + 0.4), 58 + 90 * Math.sin(a + 0.4)), light);
        })
      : kind === 'hex' || kind === 'card'
        ? Array.from({ length: 30 }, (_, i) => area(disc(8 + (i % 6) * 17 + (Math.floor(i / 6) % 2) * 8, 8 + Math.floor(i / 6) * 20, 3.4), light))
        : kind === 'arch'
          ? [area(disc(50, 62, 40), light), area(disc(50, 62, 26), mix(colour, W, 0.42))]
          : [area(poly(0, 74, 100, 34, 100, 58, 0, 98), light), area(poly(0, 40, 100, 0, 100, 12, 0, 52), light)];
  return [part(area(g(43), colour)), inside(g(43), ...print), marks(tube(g(38.5), 1.7, 'rgba(255,255,255,.7)'))];
}

// ------------------------------------------------------------------------------------ Little helpers

const at = moved;
/** A word or a number in the game's own hand, centred. */
function label(text: string, x: number, y: number, h: number, colour: string = W, turn = 0): Part[] {
  const { letters, width } = layoutWord(text, { pen: 34, gap: 14, outline: 0, rim: 0, depth: 0 });
  const k = h / 134;
  const letterParts = letters.map((l): Part => ({ shapes: [tube(l.glyph.d, 34, colour)], ink: 1, at: `translate(${(l.x - width / 2).toFixed(1)} -50)` }));
  return letterParts.map((p) => ({ ...p, at: `translate(${x} ${y})rotate(${turn})scale(${k.toFixed(3)})${p.at}`, zoom: k }));
}
const sparkle = (x: number, y: number, r: number, colour: string = W) => area(star(x, y, r, r * 0.3, 4), colour);
const drop = (x: number, y: number, r: number, colour: string = T.sky) => area(`M${x} ${y - r * 1.5}Q${x + r * 1.2} ${y} ${x + r * 0.8} ${y + r * 0.5}A${r} ${r} 0 0 1 ${x - r * 0.8} ${y + r * 0.5}Q${x - r * 1.2} ${y} ${x} ${y - r * 1.5}Z`, colour);
/** An arm with a glove on it: the hose from here to there, the hand at the end. */
const arm = (d: string, pose: Parameters<typeof gloveParts>[0], x: number, y: number, scale: number, turn: number, flip = false): Part[] => [
  part(tube(d, 8, HOSE)),
  marks(tube(d, 2.4, HOSE_LIGHT)),
  ...at(gloveParts(pose), { x: x - 50, y: y - 100, scale, turn, flip }, 50, 100),
];
const whoosh = (...d: string[]): Part => fine(...d.map((p) => tube(p, 4.6, W)));
const puff = (x: number, y: number, r: number): Part => fine(area(disc(x, y, r), W), area(disc(x + r, y + r * 0.35, r * 0.75), W), area(disc(x - r * 0.95, y + r * 0.4, r * 0.7), W));
/** A turning arrow round the middle, from `a` to `b` degrees (0 = up, clockwise). */
function arrow(a: number, b: number, r = 44, colour: string = W): Part {
  const p = (deg: number, q = r) => [50 + q * Math.sin((deg * Math.PI) / 180), 50 - q * Math.cos((deg * Math.PI) / 180)];
  const [x0, y0] = p(a);
  const [x1, y1] = p(b);
  const [tx, ty] = p(b + (b > a ? 17 : -17));
  const [ox, oy] = p(b, r + 10);
  const [ix, iy] = p(b, r - 10);
  return part(tube(`M${x0.toFixed(1)} ${y0.toFixed(1)}A${r} ${r} 0 ${Math.abs(b - a) > 180 ? 1 : 0} ${b > a ? 1 : 0} ${x1.toFixed(1)} ${y1.toFixed(1)}`, 7, colour), area(poly(tx, ty, ox, oy, ix, iy), colour));
}

// ---------------------------------------------------------------------------------- Drawn for the album

const clap = (): Part[] => [
  part(area(star(50, 34, 40, 22, 11), T.mustard)),
  ...at(gloveParts('open'), { scale: 0.72, x: -18, y: 10, turn: 24 }),
  ...at(gloveParts('open'), { scale: 0.72, x: 18, y: 10, turn: -24, flip: true }),
];
const streak = (): Part[] => [
  ...at(gloveParts('open', '#ffd0c8', '#f59a8c'), { scale: 0.62, x: -25, y: -8, turn: -22 }),
  ...at(gloveParts('open', '#fff0c2', '#ecca74'), { scale: 0.7, x: 1, y: -4, turn: -4 }),
  ...at(gloveParts('open'), { scale: 0.78, x: 22, y: 8, turn: 15 }),
];
const driveBy = (): Part[] => [
  whoosh('M-4 54H12', 'M-8 66H10', 'M0 78H14'),
  ...at(carSide(), { scale: 0.82, x: 6, y: 14 }),
  ...arm('M60 46Q74 40 78 26', 'open', 79, 28, 0.42, 14),
];
const hug = (): Part[] => [
  ...at(heart(), { scale: 0.92, y: -6 }),
  ...arm('M-2 66Q8 92 40 80', 'open', 38, 80, 0.36, 74),
  ...arm('M102 66Q92 92 60 80', 'open', 62, 80, 0.36, -74, true),
];
const jazz = (): Part[] => [
  ...at(gloveParts('open'), { scale: 0.66, x: -23, y: 6, turn: -20 }),
  ...at(gloveParts('open'), { scale: 0.66, x: 23, y: 6, turn: 20, flip: true }),
  fine(sparkle(50, 12, 13, T.mustard), sparkle(8, 86, 8, T.mustard), sparkle(92, 88, 8, T.mustard)),
];
const lostGlove = (): Part[] => [...at(gloveParts('open'), { turn: 74, scale: 0.82, y: 14 }), ...label('?', 74, 24, 42, T.mustard, 12)];
const allGloves = (): Part[] => [
  ...at(gloveParts('open', T.sky, T.skyD), { scale: 0.6, x: -26, y: 14, turn: -58 }),
  ...at(gloveParts('open', T.pink, T.pinkD), { scale: 0.6, x: 26, y: 14, turn: 58 }),
  ...at(gloveParts('open', T.mustard, T.mustardD), { scale: 0.66, x: -13, y: 2, turn: -20 }),
  ...at(gloveParts('open', T.green, T.greenD), { scale: 0.66, x: 14, y: 2, turn: 22 }),
  ...at(gloveParts('open'), { scale: 0.72, y: 12 }),
];
const swing = (): Part[] => [
  part(area(box(6, 0, 92, 13, 3), T.mustard)),
  marks(...[14, 32, 50, 68, 86].map((x) => area(poly(x, 1, x + 8, 1, x + 2, 12, x - 6, 12), T.ink))),
  whoosh('M10 48Q10 66 20 78', 'M-2 54Q-2 72 8 86'),
  ...arm('M56 62Q74 46 74 22', 'grab', 74, 30, 0.36, 0),
  ...at(carFront(0.4), { scale: 0.62, x: -4, y: 20, turn: 16 }),
];
const perfectSwing = (): Part[] => [
  fine(...[-62, -44, -26, 26, 44].map((a) => area(disc(50 + 54 * Math.sin((a * Math.PI) / 180), 26 + 54 * Math.cos((a * Math.PI) / 180), 4), W))),
  part(area(star(50, 82, 21, 10, 5, 0), T.mustard)),
  marks(tube('M44 78L47 72', 3.4, '#fff0ac')),
  ...at(carFront(0.6), { scale: 0.52, x: 34, y: -12, turn: -24 }),
];
const slingshot = (): Part[] => [
  part(tube('M50 98V66Q24 60 24 34M50 66Q76 60 76 34', 12, T.brown)),
  marks(tube('M46 92V70', 3.4, T.tan)),
  fine(tube('M24 34Q50 74 76 34', 6, T.coral)),
  ...at(carFront(0, T.orange), { scale: 0.5, y: -26 }),
  whoosh('M20 14V2', 'M80 14V2'),
];
const nearMiss = (): Part[] => [
  part(tube('M80 100V12Q80 2 66 4', 8, T.greyD)),
  fine(area('M54 0H72L76 10H50Z', T.mustard)),
  ...at(carFront(1), { scale: 0.68, x: -17, y: 12, turn: -8 }),
  fine(drop(8, 34, 5.6), drop(22, 20, 6.6), drop(42, 18, 5)),
];
const drift = (flames = false): Part[] => [
  marks(tube('M-4 96Q26 92 40 70', 7, T.ink), tube('M8 104Q42 100 58 78', 7, T.ink)),
  ...(flames ? [part(area('M34 76Q10 84 -4 66Q8 68 10 58Q-4 56 0 38Q10 50 20 46Q18 34 28 30Q30 48 46 54Z', T.purple)), fine(area('M34 72Q20 74 12 66Q22 66 20 56Q30 60 40 60Z', '#d9d0ff'))] : [puff(14, 72, 9), puff(30, 86, 7)]),
  ...at(carSide(), { scale: 0.8, x: 12, y: -4, turn: -16 }),
  fine(sparkle(10, 26, 8, T.mustard)),
];
const wallRide = (): Part[] => [
  part(area(box(74, -2, 24, 104, 3), T.coral)),
  marks(...[14, 32, 50, 68, 86].map((y) => tube(`M75 ${y}H97`, 2.6, T.coralD)), ...[5, 41, 77].map((y) => tube(`M86 ${y}V${y + 8}`, 2.6, T.coralD)), ...[23, 59].map((y) => tube(`M80 ${y}V${y + 8}M92 ${y}V${y + 8}`, 2.6, T.coralD))),
  ...at(carSide(), { scale: 0.86, x: -7, y: 0, turn: -90 }),
  whoosh('M36 104V92', 'M22 100V88'),
];
const sky = (): Part[] => [...at(carFront(0, T.orange), { scale: 0.62, y: -12, turn: -7 }), ...at(cloud(), { scale: 0.72, x: -20, y: 26 }), ...at(cloud(), { scale: 0.62, x: 26, y: 32 })];
const road = (): Part[] => [
  part(area(poly(42, 18, 58, 18, 104, 98, -4, 98), T.navy)),
  marks(area(poly(49, 24, 51, 24, 52, 34, 48, 34), T.mustard), area(poly(47.4, 42, 52.6, 42, 54, 58, 46, 58), T.mustard), area(poly(45, 68, 55, 68, 57.4, 92, 42.6, 92), T.mustard)),
  ...at(sun(), { scale: 0.42, y: -38 }),
];
const roundTheWorld = (): Part[] => [...at(planet(), { scale: 0.72 }), arrow(-150, 130, 46, T.mustard)];
const splash = (): Part[] => [
  ...at(carFront(0), { scale: 0.62, y: -8, turn: 10 }),
  fine(drop(14, 32, 6), drop(28, 14, 5), drop(86, 30, 6), drop(72, 12, 5), drop(4, 54, 5), drop(96, 52, 5)),
  part(area('M-2 98V74Q8 60 18 74Q28 60 40 74Q50 60 62 74Q72 60 82 74Q92 60 102 74V98Z', T.sky)),
  marks(tube('M10 86H34M52 90H84', 3.6, W)),
];
const boing = (): Part[] => [
  part(area(box(22, 90, 56, 10, 4), T.greyD)),
  part(tube('M34 88L68 80L32 72L68 63L34 55L62 48', 7, T.grey)),
  ...at(gloveParts('open', T.coral, T.coralD), { scale: 0.62, y: -24 }),
  whoosh('M12 40V22', 'M88 40V22'),
];
const backflip = (): Part[] => [arrow(60, -190, 42, T.mustard), ...at(carFront(0), { scale: 0.68, turn: 172, y: 2 })];
const roll = (): Part[] => [arrow(-70, 60, 43, T.mustard), arrow(110, 240, 43, T.mustard), ...at(carFront(0), { scale: 0.64, turn: 38 })];
const spin = (): Part[] => [
  part(area('M10 18Q50 4 92 18Q88 34 72 40Q82 50 66 58Q74 68 58 74Q64 84 46 96Q46 82 42 76Q30 70 38 60Q22 54 30 42Q10 36 10 18Z', '#dfe7fb')),
  marks(tube('M18 24Q50 36 84 22M34 44Q52 52 68 42M42 62Q52 68 62 60M46 78Q50 80 55 76', 3.8, '#9fb0dc')),
  ...at(carFront(-0.6), { scale: 0.46, x: 22, y: -28, turn: 24 }),
];
const bail = (): Part[] => {
  const strip = [part(area(box(4, 37, 92, 26, 13), T.skin2)), fine(area(box(36, 37, 28, 26, 2), T.skin1)), marks(...[14, 23, 77, 86].flatMap((x) => [area(disc(x, 45, 1.8), T.brown), area(disc(x, 55, 1.8), T.brown)]), ...[44, 50, 56].map((x) => area(disc(x, 50, 1.8), T.brown)))];
  return [...at(strip, { turn: 40 }), ...at(strip, { turn: -40 })];
};
const chain = (): Part[] => {
  const link = (x: number, y: number, colour: string, turn: number) => at([part(tube(box(30, 36, 40, 28, 14), 9, colour)), marks(tube('M38 34H56', 3, GLINT))], { x, y, turn });
  return [...link(-24, -24, T.mustard, 45), ...link(24, 24, T.coral, 45), ...at([part(tube('M44 36H56A14 14 0 0 1 56 64H44A14 14 0 0 1 44 36', 9, T.teal)), marks(tube('M40 35H58', 3, GLINT))], { turn: 45 })];
};
const bank = (): Part[] => [
  ...at(bolt(), { scale: 0.44, y: -40, x: 2, turn: 12 }),
  part(tube('M30 82V92M66 82V92', 11, T.pink)),
  part(area(oval(47, 62, 36, 27), T.pink), area('M62 40L80 30L80 50Z', T.pink), tube('M12 58Q2 52 6 44', 5, T.pink), area(box(72, 54, 22, 20, 8), T.pink)),
  marks(area(oval(87, 61, 2, 3), T.pinkD), area(oval(87, 69, 2, 3), T.pinkD), area(disc(68, 54, 3.4), T.ink), area(box(38, 37, 22, 5, 2.5), T.ink), tube('M24 52Q28 44 36 42', 3.6, W)),
];
const iceCream = (): Part[] => [
  part(area('M28 50H72L50 100Z', T.tan)),
  inside('M28 50H72L50 100Z', tube('M26 62L56 92M40 48L66 76M74 62L44 92M60 48L34 76', 2.6, T.brown)),
  part(area(disc(50, 22, 19), T.coral)),
  part(area('M24 46A26 24 0 0 1 76 46Q76 56 68 54Q62 62 55 54Q48 62 42 54Q34 60 30 54Q24 56 24 46Z', T.pink)),
  marks(tube('M38 14Q42 8 48 8', 3.6, W)),
  ...eyes(50, 40, 18, 6.6, 0.3, 0.2),
  fine(area(disc(58, 3, 6), T.cherry)),
];
const garbage = (): Part[] => [
  part(area('M4 34Q4 22 16 22H66V78H4Z', T.green), area('M66 38H84Q92 40 96 58V78H66Z', T.white)),
  marks(area(box(4, 60, 62, 6), T.greenD), tube('M18 32V54M32 32V54M46 32V54', 4, T.greenD)),
  fine(area('M71 43H82Q88 46 90 57H71Z', T.sky)),
  ...wheel(24, 80, 13),
  ...wheel(78, 80, 13),
  puff(2, 12, 6),
];
const limo = (): Part[] => [
  part(area(box(-12, 46, 124, 28, 9), T.navy), area('M10 48L22 28H84L98 48Z', T.navy)),
  fine(...[24, 41, 58, 74].map((x) => area(box(x, 33, 12, 12, 2), T.sky))),
  marks(tube('M-4 56H104', 3, T.mustard), tube('M28 30H78', 2.4, T.navyL)),
  fine(area(disc(106, 57, 4.6), T.mustard)),
  ...wheel(12, 76, 12),
  ...wheel(90, 76, 12),
];
const tractor = (): Part[] => [
  fine(tube('M78 40V18', 6, T.greyD)),
  puff(82, 8, 6),
  part(area('M46 44H88Q94 46 94 56V70H40Z', T.coral), area(box(18, 14, 38, 34, 5), T.coral)),
  fine(area(box(26, 21, 23, 20, 3), T.sky)),
  marks(tube('M62 54H86', 4, T.coralD)),
  ...at(wheel(50, 50, 30), { x: -20, y: 16 }),
  ...wheel(82, 80, 14),
];
const scooter = (): Part[] => [
  part(tube('M72 74L62 24L50 20', 7, T.greyD)),
  part(area('M60 40Q74 48 74 72H64Q58 62 40 66H18Q14 46 34 46H44Q48 58 58 56Z', T.teal), area(box(12, 38, 32, 11, 5), T.brown)),
  marks(tube('M24 56H36', 3.6, T.white)),
  fine(area(disc(66, 34, 6), T.mustard)),
  ...wheel(26, 78, 13),
  ...wheel(76, 80, 13),
];
const hotAir = (): Part[] => [
  fine(tube('M38 66L42 82M62 66L58 82', 3, T.brown)),
  part(area('M50 -4C84 -4 92 34 62 68H38C8 34 16 -4 50 -4Z', T.coral)),
  inside('M50 -4C84 -4 92 34 62 68H38C8 34 16 -4 50 -4Z', area('M50 -8C68 6 66 44 54 72H46C34 44 32 6 50 -8Z', T.cream), area(box(0, 28, 100, 9), T.teal)),
  part(area(box(38, 80, 24, 18, 4), T.tan)),
  marks(tube('M40 87H60', 3, T.brown)),
];
const parkingMeter = (): Part[] => [
  part(tube('M50 98V58', 11, T.greyD)),
  part(area('M24 34A26 26 0 0 1 76 34V56Q76 64 68 64H32Q24 64 24 56Z', T.grey)),
  fine(area('M32 34A18 18 0 0 1 68 34Z', T.cream)),
  marks(tube('M50 33L60 22', 3.6, T.cherry), tube('M46 58V52', 4, T.ink)),
  ...eyes(50, 43, 20, 5.6, 0, 0.4),
  marks(tube('M42 56Q50 49 58 56', 3.4, T.ink)),
];
const gnome = (): Part[] => [
  part(area('M24 58Q18 98 50 98Q82 98 76 58Z', T.sky)),
  part(area(disc(50, 50, 21), T.skin1)),
  part(area('M28 52Q24 84 50 90Q76 84 72 52Q62 62 50 58Q38 62 28 52Z', W)),
  part(area('M24 46Q32 12 56 0Q64 18 76 46Q50 36 24 46Z', T.cherry)),
  marks(tube('M40 26Q44 18 50 12', 3.8, '#ff8f9e'), area(disc(42, 48, 2.8), T.ink), area(disc(58, 48, 2.8), T.ink)),
  fine(area(oval(50, 55, 6, 4.8), T.skin2)),
];
const teddy = (): Part[] => [
  part(area(disc(24, 24, 14), T.brown), area(disc(76, 24, 14), T.brown), area(disc(50, 50, 38), T.brown)),
  marks(area(disc(24, 24, 7), T.tan), area(disc(76, 24, 7), T.tan)),
  fine(area(oval(50, 64, 19, 15), T.cream)),
  ...eyes(50, 44, 28, 6.4, 0.2, 0),
  marks(area(oval(50, 57, 6, 4.4), T.ink), tube('M50 60V66M42 68Q46 73 50 67Q54 73 58 68', 3, T.ink)),
];
const flamingo = (): Part[] => [
  part(tube('M46 70V98M58 70V98', 5, T.pinkD)),
  part(area('M22 58Q30 40 56 44Q80 46 88 60Q66 78 44 74Q26 72 22 58Z', T.pink), tube('M30 56Q14 40 30 26Q42 16 32 6Q24 0 18 8', 11, T.pink)),
  part(area('M20 4Q6 6 6 20Q14 18 22 12Z', T.mustard)),
  marks(area(disc(24, 6, 2.8), T.ink), tube('M50 56Q64 52 74 60', 4, '#ffd0e2')),
];
const football = (): Part[] => [
  part(area(disc(50, 50, 42), W)),
  inside(disc(50, 50, 42), area(poly(50, 34, 65, 45, 59, 62, 41, 62, 35, 45), T.ink), area(poly(50, 2, 66, 8, 58, 20, 42, 20, 34, 8), T.ink), area(poly(98, 40, 98, 64, 84, 58, 82, 44, 92, 32), T.ink), area(poly(2, 40, 2, 64, 16, 58, 18, 44, 8, 32), T.ink), area(poly(24, 92, 22, 78, 34, 74, 42, 84, 36, 98), T.ink), area(poly(76, 92, 78, 78, 66, 74, 58, 84, 64, 98), T.ink), tube('M50 34V20M65 45L82 44M59 62L66 74M41 62L34 74M35 45L18 44', 3, T.ink)),
];
const mattress = (): Part[] => [
  ...at(carFront(0), { scale: 0.52, y: -24, turn: -12 }),
  whoosh('M18 30V14', 'M82 34V18'),
  part(area('M2 66Q30 80 50 80Q70 80 98 66V90Q50 102 2 90Z', T.sky)),
  inside('M2 66Q30 80 50 80Q70 80 98 66V90Q50 102 2 90Z', ...[8, 26, 44, 62, 80].map((x) => area(box(x, 60, 8, 44), W))),
];
const friends = (): Part[] => [
  ...arm('M30 52Q40 34 50 40', 'fist', 49, 44, 0.24, 74),
  ...arm('M70 52Q60 34 50 40', 'fist', 51, 44, 0.24, -74, true),
  ...at(carFront(0.8, T.teal, T.tealD), { scale: 0.56, x: -27, y: 14 }),
  ...at(carFront(-0.8), { scale: 0.56, x: 27, y: 14 }),
  ...at(heart(), { scale: 0.34, y: -36 }),
];
const night = (): Part[] => [
  part(area('M62 2A34 34 0 1 0 92 50A28 28 0 0 1 62 2Z', '#ffe795')),
  fine(area(star(76, 20, 9, 4), W), area(star(12, 14, 6, 2.6), W)),
  ...at(towers(), { scale: 0.74, y: 24 }),
];
const sunrise = (): Part[] => [
  ...at(sun(), { scale: 0.86, y: -8 }),
  part(area('M-2 98V68Q50 54 102 68V98Z', T.teal)),
  marks(tube('M16 78H46M58 82H88M30 90H66', 3.8, '#a8f6ec')),
];
const medal = (): Part[] => [
  part(area(poly(22, -2, 44, -2, 60, 40, 42, 48), T.coral), area(poly(78, -2, 56, -2, 40, 40, 58, 48), T.sky)),
  part(area(disc(50, 64, 31), T.mustard)),
  marks(tube(disc(50, 64, 23), 3, T.mustardD)),
  ...label('1', 50, 64, 32, W),
];
const statue = (): Part[] => [
  part(area(box(20, 74, 60, 24, 3), T.greyD), area(box(28, 64, 44, 13, 2), T.grey)),
  marks(tube('M36 86H64', 4, T.mustard)),
  ...at(gloveParts('open', '#cfd7ee', '#98a4cb'), { scale: 0.68, y: -20 }),
  ...at(pigeon(), { scale: 0.3, x: 8, y: -56 }),
];
/** For waiting: the album has a sticker of nothing at all. */
const nothing = (): Part[] => [
  part(area('M10 50A40 40 0 0 1 90 50Q90 56 88 62L62 88Q56 90 50 90A40 40 0 0 1 10 50Z', '#f4f6ff')),
  fine(area('M88 62Q70 56 62 64Q56 74 62 88Z', '#cdd6ef')),
  marks(tube('M34 44H42M56 44H64M42 60H54', 4, '#aab4d4')),
];
const bagel = (): Part[] => [
  part(area(disc(50, 50, 42), '#d8923e')),
  part(area(disc(50, 50, 13), T.cream)),
  marks(tube('M20 44Q24 24 42 18', 5, '#f4bf73'), ...[[34, 30, 20], [66, 24, -30], [78, 44, 60], [74, 70, 20], [54, 80, -10], [28, 70, 50], [50, 26, 0]].map(([x, y, a]) => tube(`M${x} ${y}l${(5 * Math.cos((a * Math.PI) / 180)).toFixed(1)} ${(5 * Math.sin((a * Math.PI) / 180)).toFixed(1)}`, 3.4, T.cream))),
];
const clapper = (): Part[] => [
  part(area(box(8, 40, 84, 54, 6), T.navy)),
  ...at([part(area(box(8, 24, 86, 17, 3), W)), inside(box(8, 24, 86, 17, 3), ...[14, 38, 62, 86].map((x) => area(poly(x, 22, x + 13, 22, x + 3, 43, x - 10, 43), T.ink)))], { turn: -13 }, 10, 40),
  marks(tube('M18 56H82M18 82H54', 3, T.navyL)),
  ...label('TAKE 1', 50, 70, 13, T.mustard),
];
const megaphone = (): Part[] => [
  part(tube('M40 66L46 92', 11, T.navy)),
  part(area('M14 42L74 12V86L14 60Z', T.coral), area(box(6, 40, 16, 22, 5), T.white)),
  marks(area(poly(30, 34, 40, 29, 40, 71, 30, 67), T.white)),
  part(area(oval(75, 49, 9, 37), T.coralD)),
  whoosh('M92 30L102 24', 'M94 49H106', 'M92 68L102 74'),
];
const selfie = (): Part[] => [
  ...at(
    [
      part(area(box(8, 0, 84, 98, 4), W)),
      marks(area(box(15, 8, 70, 66), T.sky), area(poly(15, 74, 15, 56, 40, 46, 85, 60, 85, 74), T.green)),
      ...at(carFront(0.4), { scale: 0.6, y: -6 }),
      ...at(gloveParts('peace'), { scale: 0.32, x: 28, y: -12, turn: 12 }),
      marks(tube('M28 86H72', 3.4, '#c3cce8')),
    ],
    { turn: -7 },
  ),
];
const spanner = (): Part[] => [
  ...at([part(tube('M50 34V84', 14, T.grey), area('M30 18Q30 36 50 38Q70 36 70 18L60 8V22H40V8Z', T.grey), area(disc(50, 86, 14), T.grey)), marks(area(disc(50, 86, 5.6), T.navy), tube('M46 44V72', 3.6, W))], { turn: 38 }),
  ...at(bolt(), { scale: 0.42, x: 26, y: 26 }),
];
const bag = (): Part[] => [
  part(tube('M34 34Q34 8 50 8Q66 8 66 34', 6, T.brown)),
  part(area('M16 30H84L90 96H10Z', T.pink)),
  marks(area(poly(16, 30, 30, 30, 26, 96, 10, 96), T.pinkD)),
  ...at(heart(T.white, W), { scale: 0.44, x: 6, y: 14 }),
];
const hotdog = (): Part[] => [
  ...at(
    [
      part(area(box(2, 40, 96, 34, 17), '#e0a052')),
      part(area(box(-6, 34, 112, 24, 12), T.coralD)),
      part(area(box(4, 56, 92, 22, 11), '#f0b566')),
      marks(tube('M8 42L20 50L32 42L44 50L56 42L68 50L80 42L92 50', 5, T.mustard)),
    ],
    { turn: -20 },
  ),
];
const mirrorBall = (): Part[] => [
  marks(tube('M50 0V14', 4, T.ink)),
  part(area(disc(50, 54, 38), '#b9c7f2')),
  inside(disc(50, 54, 38), ...Array.from({ length: 25 }, (_, i) => area(box(13 + (i % 5) * 15.5, 18 + Math.floor(i / 5) * 15.5, 13, 13, 2), ['#e9f0ff', T.pink, '#d3defa', T.teal, '#ffffff', T.mustard, '#c9d6fb'][(i * 3) % 7]))),
  fine(sparkle(84, 20, 12), sparkle(12, 84, 8)),
];
const dog = (): Part[] => [
  part(area(oval(20, 44, 12, 24), T.brownD), area(oval(80, 44, 12, 24), T.brownD)),
  part(area('M24 40Q26 10 50 10Q74 10 76 40Q84 66 66 82Q50 94 34 82Q16 66 24 40Z', T.tan)),
  marks(area('M50 10Q74 10 76 40Q74 52 60 50Q52 30 50 10Z', T.brown)),
  ...eyes(50, 44, 30, 7, 0.1, 0.3),
  fine(area(oval(50, 60, 9, 6.6), T.ink)),
  part(area('M42 74Q42 96 50 96Q58 96 58 74Z', T.pink)),
  marks(tube('M34 70Q42 78 50 70Q58 78 66 70', 3.6, T.ink)),
];
const bridge = (): Part[] => [
  part(area('M-6 100V84Q6 76 18 84T42 84T66 84T90 84L106 80V100Z', T.sky)),
  part(tube('M22 88V6M78 88V6', 10, T.coral)),
  marks(tube('M-2 62V40M10 62V24M34 62V30M44 62V42M56 62V42M66 62V30M90 62V24M102 62V40', 3, T.ink)),
  fine(tube('M-6 44Q12 34 22 8C30 54 70 54 78 8Q88 34 106 44', 5, T.mustard)),
  part(area(box(-8, 60, 116, 12, 3), T.coralD)),
];
const balcony = (): Part[] => [
  part(area(box(24, 4, 52, 62, 26), T.navy)),
  ...at(carFront(0), { scale: 0.44, y: -4 }),
  part(area(box(8, 62, 84, 10, 3), W)),
  fine(...[16, 30, 44, 58, 72, 84].map((x) => area(box(x - 2, 70, 5, 22, 2), W)), area(box(6, 88, 88, 8, 3), W)),
];

// ------------------------------------------------------------------------------------------ The list

interface Glyph {
  on: Ground;
  parts: () => Part[];
  /** The thing's size on its ground, and where. */
  scale: number;
  y: number;
  turn: number;
}
const g = (on: Ground, parts: () => Part[], scale = 0.8, y = 0, turn = 0): Glyph => ({ on, parts, scale, y, turn });
const item = (slot: Parameters<typeof itemArt>[0], id: string) => () => itemArt(slot, id);

/** The car goes straight on. Everybody else goes up. */
const rushHour = (): Part[] => [
  part(area(star(50, 62, 40, 20, 11), T.mustard)),
  ...at(itemArt('paint', 'cherry'), { scale: 0.52, x: 25, y: -23, turn: 152 }),
  ...at(itemArt('paint', 'taxi'), { scale: 0.56, x: -23, y: -20, turn: -36 }),
  ...at(carSide(), { scale: 0.78, y: 24 }),
];
const busStop = (): Part[] => [
  part(area(star(50, 60, 42, 21, 11), T.mustard)),
  ...at(bus(), { scale: 0.78, y: -17, turn: 168 }),
  ...at(carSide(), { scale: 0.6, y: 33 }),
];

const GLYPHS: Record<string, Glyph> = {
  // Hands, slapped, shaken and otherwise given
  five: g('burst', () => [whoosh('M4 32Q-2 46 4 60', 'M96 24Q102 38 97 52'), ...gloveParts('open')], 0.86, -1, -6),
  fiveTen: g('disc', () => [...at(gloveParts('open'), { scale: 0.86, x: -10, y: -6, turn: -8 }), ...label('10', 72, 78, 40, T.mustard, -6)]),
  fiveHundred: g('disc', () => [...at(gloveParts('open'), { scale: 0.86, y: -10 }), ...label('100', 54, 82, 36, T.mustard, -6)]),
  fiveThousand: g('burst', () => [...at(gloveParts('open'), { scale: 0.86, y: -12 }), ...label('1000', 50, 82, 31, T.mustard, -6)], 0.84),
  perfectFive: g('disc', clap, 0.92, 2),
  streak: g('scallop', streak, 0.92),
  driveBy: g('hex', driveBy, 0.94, 0),
  fistBump: g('burst', () => [part(area(star(50, 44, 30, 15, 10), T.mustard)), ...at(gloveParts('fist'), { scale: 0.66, x: -26, y: 6, turn: 74 }), ...at(gloveParts('fist'), { scale: 0.66, x: 26, y: 6, turn: -74, flip: true })], 0.9),
  thumb: g('disc', () => gloveParts('thumb'), 0.8, 0, -6),
  peace: g('scallop', () => gloveParts('peace'), 0.84, 0, 8),
  rock: g('burst', () => gloveParts('rock'), 0.84, 0, -8),
  hug: g('scallop', hug, 0.92),
  jazz: g('arch', jazz, 0.94),
  goldenGlove: g('shield', item('gloves', 'gold'), 0.84, -2),
  lostGlove: g('disc', lostGlove, 0.92),
  allGloves: g('shield', allGloves, 1, -2),
  boxing: g('disc', item('gloves', 'boxing'), 0.76),
  mitten: g('scallop', item('gloves', 'mittens'), 0.78),
  paw: g('disc', item('gloves', 'paws'), 0.8),

  // Getting about
  swing: g('arch', swing, 0.94),
  perfectSwing: g('hex', perfectSwing, 0.94),
  slingshot: g('disc', slingshot, 0.82, 1),
  nearMiss: g('card', nearMiss, 0.9),
  drift: g('hex', () => drift(), 0.9, 2),
  purpleDrift: g('burst', () => drift(true), 0.9, 2),
  wallRide: g('card', wallRide, 0.92),
  speed: g('disc', dial, 0.84),
  sky: g('arch', sky, 0.92),
  road: g('arch', road, 0.86, 4),
  roundTheWorld: g('hex', roundTheWorld, 0.92),
  splash: g('disc', splash, 0.88, 3),
  boing: g('scallop', boing, 0.88),
  bridge: g('arch', bridge, 0.86),
  balcony: g('card', balcony, 0.88),

  // Showing off
  backflip: g('disc', backflip, 0.92),
  roll: g('hex', roll, 0.94),
  spin: g('scallop', spin, 0.92),
  bail: g('shield', bail, 0.84),
  chain: g('disc', chain, 0.92),
  bank: g('scallop', bank, 0.88, 3),
  times: g('burst', () => label('×10', 50, 50, 50, T.mustard, -8), 0.94),
  disco: g('disc', mirrorBall, 0.86),

  // Things on wheels, on water and in the way
  rushHour: g('burst', rushHour, 0.94),
  busStop: g('shield', busStop, 0.92),
  bus: g('hex', bus, 0.9),
  taxi: g('card', item('paint', 'taxi'), 0.98),
  limo: g('disc', limo, 0.86),
  scooter: g('scallop', scooter, 0.84),
  tractor: g('shield', tractor, 0.86, -3),
  garbage: g('hex', garbage, 0.88),
  boat: g('arch', boat, 0.88),
  blimp: g('disc', blimp, 0.98),
  hotAir: g('arch', hotAir, 0.88),
  crane: g('card', crane, 0.94),
  cone: g('disc', cone, 0.74, -2),
  hydrant: g('scallop', hydrant, 0.8),
  bin: g('disc', bin, 0.78),
  mailbox: g('shield', mailbox, 0.78, -3),
  parkingMeter: g('card', parkingMeter, 0.84),
  bench: g('arch', bench, 0.88, 6),
  gnome: g('scallop', gnome, 0.84),
  flamingo: g('arch', flamingo, 0.86),
  mattress: g('hex', mattress, 0.9),
  football: g('disc', football, 0.72),
  duck: g('scallop', item('horn', 'duck'), 0.84),
  teddy: g('disc', teddy, 0.78),
  umbrella: g('disc', umbrella, 0.84),

  // To eat
  pizza: g('disc', pizzaSlice, 0.86),
  pizzaTower: g('arch', pizzaTower, 0.94),
  melon: g('scallop', melon, 0.84),
  iceCream: g('burst', iceCream, 0.8, 2),
  hotdog: g('disc', hotdog, 0.9),
  bagel: g('scallop', bagel, 0.72),
  cake: g('scallop', cake, 0.84),

  // The story
  arms: g('burst', () => [...arm('M22 60Q2 54 4 34', 'open', 5, 36, 0.44, -10), ...arm('M78 60Q98 54 96 34', 'open', 95, 36, 0.44, 10, true), ...at(carFront(0), { scale: 0.78, y: 10 })], 0.84, 3),
  advert: g('card', clapper, 0.86, 0, 4),
  director: g('scallop', megaphone, 0.8),
  announcer: g('arch', item('horn', 'gary'), 0.9, 2),
  hat: g('disc', topHat, 0.8, -1, -7),
  legs: g('arch', legs, 0.9),
  ticket: g('disc', () => ticket(), 0.86, 0, 9),
  clamp: g('hex', clamp, 0.86),
  cow: g('disc', cow, 0.86),
  disguise: g('card', disguiseBox, 0.92),
  friends: g('arch', friends, 0.9, 2),
  moon: g('disc', () => moonFace(true), 0.84),
  sleepingMoon: g('scallop', () => moonFace(false), 0.84),
  knitting: g('scallop', knitting, 0.86),
  question: g('burst', () => label('?', 50, 50, 78, T.mustard, 9), 0.92),
  sign: g('shield', pipSign, 0.84, -2),
  phone: g('hex', phone, 0.84),

  // Company
  cat: g('disc', cat, 0.86, 1),
  sleepingCat: g('arch', () => at(sleepingCat(), { y: 6 }), 0.86, 2),
  dog: g('scallop', dog, 0.78),
  pigeon: g('disc', pigeon, 0.88),
  sock: g('shield', sock, 0.8, -3),
  statue: g('arch', statue, 0.94, 2),

  // Weather, places and the time of day
  rain: g('disc', rain, 0.86),
  night: g('arch', night, 0.84, -4),
  sunrise: g('disc', sunrise, 0.86, 0),
  rainbow: g('scallop', item('trail', 'rainbow'), 0.9),
  wind: g('hex', item('hat', 'none'), 0.86),
  shootingStar: g('disc', shootingStar, 0.88),
  planet: g('scallop', planet, 0.86),
  needle: g('arch', needle, 0.96, -1),
  towers: g('card', towers, 0.9),
  tree: g('disc', tree, 0.86),
  flower: g('scallop', flower, 0.84),
  telescope: g('hex', telescope, 0.88),
  balloon: g('disc', () => balloon(), 0.86),

  // Being somebody
  newspaper: g('card', newspaper, 0.84, 0, -6),
  camera: g('scallop', camera, 0.82),
  selfie: g('disc', selfie, 0.88),
  radio: g('hex', radio, 0.82),
  crown: g('shield', crown, 0.8, -4),
  trophy: g('shield', trophy, 0.82, -2),
  medal: g('disc', medal, 0.86),
  flag: g('hex', flag, 0.86),
  stopwatch: g('disc', stopwatch, 0.82),
  bolt: g('hex', bolt, 0.78),
  bag: g('scallop', bag, 0.76),
  spanner: g('hex', spanner, 0.86),
  map: g('card', mapSheet, 0.84, 0, -5),
  album: g('disc', albumBook, 0.8, 0, -6),
  horn: g('burst', horn, 0.8),
  sunglasses: g('disc', item('eyes', 'sunglasses'), 0.92),
  heart: g('scallop', () => [...heart(), ...at([...eyes(50, 44, 24, 6.6), smile(50, 57, 14)], {})], 0.8),
  nothing: g('none', nothing, 1),
};

/** Every glyph id there is: what `StickerView.art` may say. */
export const STICKER_GLYPHS: readonly string[] = Object.freeze(Object.keys(GLYPHS));

// --------------------------------------------------------------------------------------- Printing them

export interface StickerPrint {
  art: string;
  colour: string;
  rare?: boolean;
}

const FOIL = ['#ffb8d6', '#ffdc7d', '#96f2cd', '#97d0ff', '#cbb2ff', '#ffb8d6'];
let foils = 0;

/** The parts of a sticker: the ground first. A foil's colour is a gradient, by its id. */
function build(s: StickerPrint, foil: string | null): Part[] {
  const glyph = GLYPHS[s.art];
  const colour = foil ?? (/^#[0-9a-f]{6}$/i.test(s.colour) ? s.colour : '#19c6b5');
  const thing = glyph ? glyph.parts() : label([...(s.art || '?')].slice(0, 3).join(''), 50, 50, 56, W);
  const on = glyph?.on ?? 'disc';
  const placedThing = glyph ? at(thing, { scale: glyph.scale, y: glyph.y, turn: glyph.turn }) : thing;
  if (on === 'none') return placedThing;
  // On foil the print is only the ring: the colours do the rest.
  const base = foil ? [part(area(GROUNDS[on](43), foil)), marks(tube(GROUNDS[on](38.5), 1.7, W), ...around(9, 31, 12).map(([x, y], i) => sparkle(x, y, i % 3 ? 2.6 : 5)))] : ground(on, colour);
  return [...base, ...placedThing];
}

/** A sticker, cut out: white border and all. `box` is the picture's own viewBox. */
export function stickerSvg(s: StickerPrint, o: { shadow?: string; rim?: number } = {}): string {
  const id = s.rare ? `foil${++foils}` : null;
  const parts = build(s, id ? `url(#${id})` : null);
  const rim = o.rim ?? 4.4;
  const defs = id ? `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="4" y1="4" x2="96" y2="96">${[...FOIL, ...FOIL].map((c, i, all) => `<stop offset="${(i / (all.length - 1)).toFixed(3)}" stop-color="${c}"/>`).join('')}</linearGradient></defs>` : '';
  const shade = o.shadow ? `<g transform="translate(0 3.4)">${draw(parts, { ink: 3.4 + rim, flat: o.shadow })}</g>` : '';
  return svg(defs + shade + draw(parts, { ink: 3.4, rim }), STICKER_BOX, 'aria-hidden="true"');
}

/** The place where one belongs: its outline, and as much of what is on it as a shadow says. */
export function placeSvg(s: StickerPrint, tone: string, line: string): string {
  const glyph = GLYPHS[s.art];
  const on = glyph?.on ?? 'disc';
  const parts = build({ ...s, rare: false }, null);
  const things = on === 'none' ? parts : parts.slice(3);
  const base = on === 'none' ? '' : `<path d="${GROUNDS[on](45)}" fill="${tone}" stroke="${line}" stroke-width="2" stroke-dasharray="5 4.4" stroke-linecap="round"/>`;
  return svg(base + draw(things, { ink: 1.6, flat: line }), STICKER_BOX, 'aria-hidden="true"');
}

export const STICKER_BOX = '-10 -10 120 120';
