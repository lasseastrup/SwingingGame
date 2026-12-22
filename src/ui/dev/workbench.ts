/**
 * The interface's workbench (`?scene=ui&show=…`): every state of every part by name, with believable
 * things in it, over a photograph of the real game. Development only: nothing here is in the build's
 * main path, and the photographs are fetched from the dev server by name, never imported.
 */
import type { TitleCard } from '../../contracts/story';
import type { UI } from '../index';

const PHOTOS = ['downtown', 'oldtown', 'night', 'warm', 'space', 'garage'] as const;
/** States that sit over the planet or bring a background of their own. */
const OVER_SPACE = new Set(['menu', 'challenges', 'settings', 'newplanet', 'credits', 'loader', 'rotate', 'none']);

/** The photograph to stand behind a state, or null for the stand-in world. `backdrop=` chooses. */
export function backdropFor(params: URLSearchParams, state: string): string | null {
  const asked = params.get('backdrop');
  if (asked === 'none' || asked === 'world') return null;
  const name = asked ?? (OVER_SPACE.has(state) ? null : 'downtown');
  return name && (PHOTOS as readonly string[]).includes(name) ? `/src/ui/dev/backdrops/${name}.jpg` : null;
}

type Options = Record<string, unknown>;
const str = (v: unknown, otherwise: string): string => (typeof v === 'string' && v !== '' ? v : otherwise);
const num = (v: unknown, otherwise: number): number => (v === undefined || v === '' || Number.isNaN(Number(v)) ? otherwise : Number(v));

const FINE: Record<string, string> = {
  'ARMS?': 'Arms not included. Arms not available. Arms not our fault.',
  'PIZZA?': 'Pizza shown larger than actual pizza. Actual pizza also quite large.',
  'HAT?': 'Hat is the property of the Office of the Mayor. The wind is not.',
  'LEGS?': 'Legs are a registered feature of somebody else.',
  'TICKET?': 'Parking is permitted between the hours of.',
  'COW?': 'No cow was surprised in the making of this mission.',
  'DISGUISE?': 'This is a car. It says so on the box.',
  'FRIENDS?': 'Friends may be longer than they appear.',
  'WHEELS?': 'Everyone else worked this out years ago.',
  'MOON?': 'Batteries not included. Moon not included. Moon included.',
};
const COLOURS: Record<string, TitleCard['colour']> = {
  'ARMS?': 'coral', 'PIZZA?': 'teal', 'HAT?': 'sky', 'LEGS?': 'pink', 'TICKET?': 'mustard', 'COW?': 'sky', 'DISGUISE?': 'mustard', 'FRIENDS?': 'pink', 'WHEELS?': 'teal', 'MOON?': 'night',
};

export class Workbench {
  constructor(
    private readonly ui: UI,
    private readonly params: URLSearchParams,
  ) {
    void this.params;
  }

  /** True when the state was one of the workbench's; the scene opens the plain screens itself. */
  show(name: string, o: Options): boolean {
    switch (name) {
      case 'title': {
        this.ui.show('play');
        const word = str(o.word, 'ARMS?');
        this.ui.story.titleCard({
          lead: o.lead === undefined ? 'CAR WITH' : String(o.lead),
          word,
          kicker: o.kicker === undefined ? 'Mission 2' : String(o.kicker) || undefined,
          finePrint: str(o.fine, FINE[word] ?? 'Professional driver on closed planet.'),
          seconds: num(o.seconds, 4.2),
          colour: (o.colour as TitleCard['colour']) ?? COLOURS[word],
        });
        return true;
      }
      case 'drop':
        this.ui.show('play');
        this.ui.story.titleCard({ lead: 'CAR WITH', word: 'ARMS?', seconds: num(o.seconds, 9), dropQuestion: num(o.drop, 3), colour: (o.colour as TitleCard['colour']) ?? 'night' });
        return true;
      default:
        return false;
    }
  }
}
