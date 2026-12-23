/** What stands on the map: a kind of pin for every kind of place. */
import type { MapPin, MapPinKind } from '../../contracts/meta';
import { gloveParts } from '../art/glove';
import { INK, area, box, draw, fine, marks, part, placed, star, svg, tube, type Part } from '../art/ink';
import { clamp, cow, crane, disguiseBox, flag, heart, house, knitting, legs, moonFace, needle, pizzaSlice, TOY as T, topHat } from '../art/props';
import { layoutWord, letterSprite, PAINTS, STICKER_SHAPE } from '../lettering/word';
import { waterTower } from './mapArt';

/** What the missions were about: an answered question is remembered by its thing. */
const THINGS: Record<string, () => Part[]> = {
  arms: () => gloveParts('open'),
  pizza: pizzaSlice,
  hat: topHat,
  ticket: clamp,
  legs,
  cow,
  disguise: disguiseBox,
  friends: heart,
  moon: () => moonFace(),
  nana: knitting,
};
const SIGHTS: Record<string, () => Part[]> = { needle, crane, waterTower };
const tick = (): Part[] => [fine(tube('M20 54L42 76L82 26', 17, T.green))];

const board = (): Part[] => [fine(tube('M30 60V94M70 60V94', 7, T.brown)), part(area(box(6, 12, 88, 52, 4), T.paper)), marks(area(box(14, 20, 34, 36, 2), T.coral), tube('M56 28H84M56 40H78M56 52H84', 5, T.navy))];
const padlock = (): Part[] => [fine(tube('M32 48V34A18 18 0 0 1 68 34V48', 9, '#dfe6f8')), part(area(box(20, 44, 60, 46, 9), T.mustard)), marks(area(box(46, 60, 8, 16, 4), INK))];

const DROP = 'M30 73C25 60 5 49 5 29A25 25 0 0 1 55 29C55 49 35 60 30 73Z';

function drop(face: string, inside: readonly Part[], o: { size?: number; turn?: number; done?: boolean } = {}): string {
  const size = o.size ?? 34;
  const body = draw([part(area(DROP, face)), marks(tube('M12.5 28A18.5 18.5 0 0 1 24 12.4', 3.4, 'rgba(255,255,255,.6)'))], { ink: 3, rim: 3 });
  const thing = placed(draw([...inside], { ink: 6.4 }), { x: 30 - 50, y: 29.5 - 50, scale: size / 100, turn: o.turn ?? 0 }, 50, 50);
  // A medal, a tick: something has been settled here.
  const star5 = o.done ? draw([part(area(star(49, 8, 11, 5.4, 5), T.mustard))], { ink: 2.6, rim: 2 }) : '';
  return svg(body + thing + star5, '-8 -6 76 82', 'aria-hidden="true"');
}

const tail = (id: string): string => id.slice(id.indexOf(':') + 1);

/** The pin itself, on a box of 76 × 82 with its point at the bottom middle. */
export function pinSvg(p: Pick<MapPin, 'id' | 'kind' | 'done' | 'locked'>): string {
  if (p.locked) return drop('#aab4d4', padlock(), { size: 30 });
  switch (p.kind) {
    case 'mission': {
      // Nobody is sure about you: the same question that stands in the street.
      const q = letterSprite(layoutWord('?', STICKER_SHAPE).letters[0].glyph, STICKER_SHAPE, PAINTS.mustard).svg;
      return q;
    }
    case 'replay':
      return drop('#fff4dc', (THINGS[tail(p.id)] ?? tick)(), { size: 38 });
    case 'course':
      return drop(T.teal, flag(), { size: 32, done: p.done });
    case 'glove':
      return drop(T.pink, gloveParts('point'), { size: 34, turn: 24 });
    case 'billboard':
      return drop(T.sky, board(), { size: 33 });
    case 'landmark':
      return drop('#3c4a94', (SIGHTS[tail(p.id)] ?? needle)(), { size: 38 });
    case 'home':
      return drop(T.mustard, house(), { size: 36 });
    case 'hero':
      return drop(T.orange, gloveParts('open'), { size: 34 });
  }
}

/** In the order of the buttons: what one is most likely looking for comes first. */
export const PIN_ORDER: readonly MapPinKind[] = Object.freeze(['mission', 'course', 'home', 'glove', 'billboard', 'landmark', 'replay']);
