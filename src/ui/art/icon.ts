/**
 * The app's icon: the hero on its planet with both hands up, which is the whole game in one picture.
 * Rendered to `public/icons/` by tools/icons/render.mjs; made of the same drawings as everything else.
 */
import { gloveParts, hose } from './glove';
import { area, box, disc, draw, fine, marks, part, placed, star, tube, type Part } from './ink';
import { TOY as T } from './props';

/** Skyscrapers round the horizon: degrees from the top, width, height. */
const CITY: readonly (readonly [at: number, w: number, h: number])[] = [
  [-47, 40, 60], [-38, 46, 118], [-28.5, 38, 78], [-20, 52, 150], [-9, 46, 104], [2, 54, 172], [12, 42, 112], [21, 50, 146], [30.5, 40, 84], [39, 46, 124], [48, 40, 66],
];

const R = 400;
/** The middle of the planet, a long way under the picture. */
const C = { x: 256, y: 826 };

/** The hero from the front, on the usual grid, with more face than bodywork. */
function hero(): Part[] {
  return [
    part(area(box(15, 74, 17, 19, 6), T.navy), area(box(68, 74, 17, 19, 6), T.navy)),
    part(area('M27 45L34 21Q36 13 44 13H56Q64 13 66 21L73 45Z', T.orange), area(box(8, 38, 84, 43, 16), T.orange)),
    fine(area('M34 40L39.5 24Q40.8 20 45 20H55Q59.2 20 60.5 24L66 40Z', T.sky)),
    marks(area('M39 38L44 23.5H50.5L45 38Z', '#c9efff')),
    marks(tube('M20 43.5H30M70 43.5H80', 3.4, '#ffc266')),
    marks(area(box(11, 64, 78, 7, 3), T.orangeD)),
    fine(area(disc(27, 55, 14.6), T.white), area(disc(73, 55, 14.6), T.white)),
    marks(area(disc(29.6, 53, 8.6), T.ink), area(disc(70.4, 53, 8.6), T.ink), area(disc(26.8, 49.6, 3), T.white), area(disc(67.6, 49.6, 3), T.white)),
    // The bumper is what it smiles with.
    fine(area('M7 73Q7 68 13 69Q50 78 87 69Q93 68 93 73Q93 84 82 86Q50 92 18 86Q7 84 7 73Z', T.cherry)),
    marks(tube('M15 74.5Q34 80 54 80.2', 3, '#ff8f9e')),
    fine(area(box(40, 76, 20, 11, 2.6), T.paper)),
    marks(tube('M46.6 80.2A3.2 3.2 0 1 1 50 83', 2, T.ink), area(disc(50, 85.2, 1), T.ink)),
  ];
}

export interface IconOptions {
  /** Everything that matters inside the middle 80 %, for launchers that cut the corners off. */
  maskable?: boolean;
  /** For a browser's tab: the face and the hands, nothing behind them. */
  small?: boolean;
}

export function appIconSvg(o: IconOptions = {}): string {
  const rays = Array.from({ length: 14 }, (_, i) => {
    const a = (i / 14) * 2 * Math.PI + 0.1;
    const b = a + Math.PI / 14;
    const at = (r: number, t: number) => `${(256 + r * Math.cos(t)).toFixed(1)} ${(286 + r * Math.sin(t)).toFixed(1)}`;
    return `M256 286L${at(620, a)}L${at(620, b)}Z`;
  }).join('');
  const city = CITY.map(([at, w, h]) => `<rect x="${-w / 2}" y="${-R - h}" width="${w}" height="${h + 30}" rx="6" transform="translate(${C.x} ${C.y}) rotate(${at})"/>`).join('');
  const sky =
    `<defs><radialGradient id="s" gradientUnits="userSpaceOnUse" cx="256" cy="262" r="400"><stop stop-color="#8ff3e6"/><stop offset=".42" stop-color="#27cdbc"/><stop offset="1" stop-color="#0b8f83"/></radialGradient></defs>` +
    `<rect width="512" height="512" fill="url(#s)"/>` +
    (o.small ? '' : `<path d="${rays}" fill="#d9fff8" opacity=".2"/><g fill="#0a7f75" opacity=".55">${city}</g>`);
  const ground = o.small
    ? ''
    : `<circle cx="${C.x}" cy="${C.y}" r="${R}" fill="${T.green}" stroke="${T.ink}" stroke-width="13"/>` +
      `<circle cx="${C.x}" cy="${C.y}" r="${R - 34}" fill="none" stroke="${T.greenD}" stroke-width="12" stroke-dasharray="46 60" stroke-linecap="round" opacity=".6"/>`;
  // A hand each side, as high as they go, and a size too big: they are what the game is about.
  const hand = (x: number, y: number, turn: number, scale: number, flip: boolean) => placed(draw(gloveParts('open'), { ink: 4.8 }), { x: x - 50, y: y - 92, turn, scale, flip }, 50, 92);
  const [arms, hands, car] = o.small
    ? [
        hose('M150 330C70 322 48 262 86 214', 46, { ink: 17 }) + hose('M362 330C442 322 464 262 426 214', 46, { ink: 17 }),
        hand(92, 222, -8, 1.66, true) + hand(420, 222, 8, 1.66, false),
        placed(draw(hero(), { ink: 4.8 }), { x: 206, y: 272, scale: 4.1 }, 50, 50),
      ]
    : [
        hose('M156 330C74 324 54 268 96 212', 38, { ink: 13 }) + hose('M356 330C438 324 458 268 416 212', 38, { ink: 13 }),
        hand(100, 218, -7, 1.72, true) + hand(412, 218, 7, 1.72, false),
        placed(draw(hero(), { ink: 4 }), { x: 206, y: 272, scale: 3.36 }, 50, 50),
      ];
  const sparks = o.small ? '' : draw([marks(area(star(256, 62, 26, 10, 4), T.white), area(star(300, 104, 13, 5, 4), T.white), area(star(210, 98, 10, 4, 4), T.white))], { ink: 0 });
  const all = `<g transform="rotate(${o.small ? 0 : -4} 256 300)">${arms}${hands}${car}</g>`;
  // The tilt takes it a little to the left: back to the middle, with air round both hands.
  const inner = `<g transform="translate(${o.small ? 256 : 262} 268) scale(${o.maskable ? 0.78 : 0.96}) translate(-256 ${o.small ? -262 : -268})">${sparks}${all}</g>`;
  const floor = o.maskable ? `<g transform="translate(256 268) scale(.8) translate(-256 -268)">${ground}</g>` : ground;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">${sky}${floor}${inner}</svg>`;
}
