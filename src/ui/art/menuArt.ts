/** What stands on the menus' buttons: each a little scene on the 100 × 100 grid (`ink.ts`), from the prop cupboard. */
import { gloveParts } from './glove';
import { area, box, disc, draw, fine, marks, oval, part, placed, poly, star, svg, tube, type Part } from './ink';
import { question } from './items';
import { bench, camera, carFront, cat, eyes, house, sun, TOY as T, trophy } from './props';

/** The garage: somebody inside is lifting the door to see who it is. */
export function garage(): Part[] {
  return [
    part(area('M4 38L50 8L96 38V92H4Z', T.coral)),
    marks(area('M4 38L50 8L96 38V46L50 17L4 46Z', T.coralD)),
    fine(area(box(17, 42, 66, 50, 3), '#1c2450')),
    marks(area(box(24, 74, 52, 18, 7), T.orange), area(box(20, 84, 60, 8, 3), T.cherry)),
    ...eyes(50, 77, 26, 7.5, 0, -0.6),
    fine(area(box(15, 40, 70, 25, 3), T.paper)),
    marks(tube('M19 48H81', 2.6, T.tan), tube('M19 56H81', 2.6, T.tan)),
    fine(tube('M27 62V69', 7, T.white), tube('M35 61V69', 7, T.white), tube('M65 61V69', 7, T.white), tube('M73 62V69', 7, T.white)),
  ];
}

/** A tourist map, folded wrongly. */
export function mapSheet(): Part[] {
  const a = '#c9eaa8';
  const b = '#afdb8d';
  return [
    part(area(poly(6, 24, 35, 13, 65, 24, 94, 13, 94, 79, 65, 90, 35, 79, 6, 90), a)),
    marks(area(poly(35, 13, 65, 24, 65, 90, 35, 79), b)),
    marks(tube('M8 68C24 60 26 78 40 70S60 58 70 66S86 62 92 56', 9, T.sky)),
    marks(tube('M18 22V52Q18 58 26 56L50 48Q56 46 56 52V84', 5, T.white), tube('M50 48L92 32', 5, T.white)),
    marks(tube('M35 14V78', 2, 'rgba(20,50,30,.28)'), tube('M65 25V89', 2, 'rgba(20,50,30,.28)')),
    fine(area('M74 58Q56 38 60 26A15 15 0 0 1 88 26Q92 38 74 58Z', T.coral)),
    marks(area(disc(74, 28, 6), T.white)),
  ];
}

/** The album, open at a page that is not quite stuck down. */
export function albumBook(): Part[] {
  return [
    part(area('M6 20Q28 10 50 20Q72 10 94 20V86Q72 76 50 86Q28 76 6 86Z', T.pinkD)),
    fine(area('M12 21Q31 14 50 23V80Q31 71 12 78Z', T.paper), area('M88 21Q69 14 50 23V80Q69 71 88 78Z', T.paper)),
    marks(tube('M50 24V79', 2.4, T.tan)),
    marks(area(disc(31, 36, 8), '#e6d3ae'), area(box(22, 53, 18, 14, 3), '#e6d3ae')),
    part(area(star(71, 42, 22, 10.5, 5, 12), T.mustard)),
    marks(tube('M60 38L68 34', 3.6, '#fff3bd')),
  ];
}

/** Settings: a dial that goes past ten. */
export function dial(): Part[] {
  const ticks = [-120, -80, -40, 0, 40, 80, 120].map((a) => {
    const r = ((a - 90) * Math.PI) / 180;
    return tube(`M${50 + 40 * Math.cos(r)} ${50 + 40 * Math.sin(r)}L${50 + 45 * Math.cos(r)} ${50 + 45 * Math.sin(r)}`, 5, a > 60 ? T.coral : T.mustard);
  });
  return [
    part(area(disc(50, 50, 48), T.navy)),
    marks(...ticks),
    part(area(disc(50, 50, 29), '#dfe6f8')),
    marks(area(disc(50, 50, 22), T.white), tube('M50 50L69 38', 7, T.coral)),
  ];
}

/** A horn with a rubber bulb. */
export function horn(): Part[] {
  return [
    part(area(oval(20, 62, 18, 16), T.navy)),
    marks(tube('M11 56Q14 50 21 50', 4, T.navyL)),
    part(area('M34 56H54Q74 54 82 28L94 90Q78 72 54 70H34Z', T.mustard), area(oval(88, 59, 8, 33), T.mustardD)),
    marks(area(oval(89, 59, 4, 25), '#8a5208'), tube('M38 61H56Q68 60 74 52', 4, '#ffeaa0')),
    fine(area(box(33, 52, 8, 22, 3), T.mustardD)),
  ];
}

export function door(): Part[] {
  return [
    part(area(box(20, 8, 60, 84, 5), T.sky)),
    fine(area(box(29, 17, 42, 26, 3), T.paper), area(box(29, 51, 42, 32, 3), T.skyD)),
    marks(tube('M37 30H61', 5, T.coral), area(poly(68, 30, 57, 21, 57, 39), T.coral)),
    fine(area(disc(70, 49, 4.6), T.mustard)),
  ];
}

/** Not now: a question has sat down on a bench, and waits. */
export function waiting(): Part[] {
  return [...bench(), part(...question(46, 32, 1.4, T.coral)), marks(tube('M36 18Q37 10 45 8', 3.4, '#ffa596'))];
}

/** Round again. */
export function again(): Part[] {
  return [
    part(tube('M77 32A34 34 0 1 0 84 54', 15, T.teal), area(poly(90, 10, 92, 44, 60, 36), T.teal)),
    marks(tube('M25 40A30 30 0 0 1 48 23', 4, '#8df5ea')),
  ];
}

export function playSign(): Part[] {
  return [part(area('M24 16Q24 6 34 11L86 43Q94 49 86 56L34 89Q24 94 24 84Z', T.white))];
}

export { camera, carFront, cat, house, sun, trophy };

/** Mister Business asleep: what is left of a question is a good place for it. */
export function sleepingCat(): Part[] {
  return [
    part(area('M10 74Q8 44 44 42Q82 40 90 66Q93 80 82 82H20Q11 82 10 74Z', T.navy), tube('M86 74Q98 84 82 88H58', 9, T.navy)),
    part(area('M10 40L16 24L28 34H40L52 24L57 42Q62 56 52 65Q42 73 32 73Q20 72 13 64Q5 54 10 40Z', T.navy)),
    marks(area('M22 67Q19 58 27 54Q33 48 39 54Q47 58 44 67Q33 73 22 67Z', T.white), area(poly(18, 30, 20, 38, 26, 35), T.pink), area(poly(50, 30, 48, 38, 42, 35), T.pink)),
    marks(tube('M16 50Q21 55 26 50', 3, T.mustard), tube('M41 50Q46 55 51 50', 3, T.mustard), area('M30 56H37L33.5 60Z', T.pinkD)),
    fine(area('M30 72H40L36 80L42 88H28L34 80Z', T.cherry)),
  ];
}

/** The hero with both hands up, for the loader's end of the line and empty lists. */
export function carHello(): string {
  const arm = (d: string) => tube(d, 9, '#1b1f38');
  const hand = (x: number, y: number, turn: number, flip = false) => placed(draw(gloveParts('open'), { ink: 7 }), { x: x - 50, y: y - 92, turn, scale: 0.36, flip }, 50, 92);
  return draw([part(arm('M16 58Q-6 50 2 26'), arm('M84 58Q106 50 98 26'))]) + hand(2, 26, -10, true) + hand(98, 26, 10) + draw(carFront());
}

export const art = (parts: Part[], o: { ink?: number; rim?: number; box?: string } = {}): string => svg(draw(parts, { ink: o.ink ?? 5, rim: o.rim ?? 0 }), o.box ?? '-8 -8 116 116');
