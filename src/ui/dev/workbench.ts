/**
 * The interface's workbench (`?scene=ui&show=…`): every state of every part by name, with believable
 * things in it, over a photograph of the real game. Development only: nothing here is in the build's
 * main path, and the photographs are fetched from the dev server by name, never imported.
 */
import { CATALOGUE } from '../../meta/catalogue';
import { FAME_LEVELS, type HudMetaView } from '../../contracts/meta';
import type { PromptView, SpeakerId, TitleCard, VoiceChannel, WaypointView } from '../../contracts/story';
import type { UI } from '../index';
import { dayOf } from '../../modes/daily';
import { fakeDaily, fakeGarage } from './fake';
import { fakeMap } from './fakeMap';
import type { FakeCamera } from './fakePhoto';
import { fakeAlbum } from './fakeStickers';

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

/** The small print about a graphics card that let go, as long as it gets. */
const LOST =
  '24 Dec, 21:07, in the menu, before the city was ready, 6 shaders being made (car body, car face, studio floor …). High, 2560 × 1440. ANGLE (NVIDIA, NVIDIA GeForce GTX 1660 SUPER (0x000021C4) Direct3D11 vs_5_0 ps_5_0, D3D11). Chrome 143 on Windows.';

/** Lines out of the script, one for everybody who speaks. */
const LINES: Record<SpeakerId, [name: string, text: string, channel: VoiceChannel]> = {
  gary: ['The Announcer', 'Introducing the only car you will ever need. Probably.', 'announcer'],
  director: ['The Director', 'Can somebody give me a hand? Anybody? A HAND!', 'off'],
  nana: ['Nana', 'Hello, dear. It’s me. Is that my car? It sounds like it has company.', 'radio'],
  pip: ['Pip', 'My cat’s on the roof. He’s not stuck. He’s just not coming down.', 'world'],
  mayor: ['Mayor Biggs', 'The office of the Mayor wishes it to be known that it is windy.', 'world'],
  norm: ['Inspector Norm', 'It’s in the name. Car. Not car and. Just car.', 'world'],
  perigee: ['Professor Perigee', 'Has anybody looked at the Moon? I mean really looked at it? Recently?', 'radio'],
  legs: ['Car With Legs', 'I don’t race. I arrive.', 'world'],
  olive: ['Chef Olive', 'A cold pizza is not a pizza. It is a floor.', 'world'],
  bo: ['Farmer Bo', 'They do that.', 'world'],
  moon: ['The Moon', 'Hello.', 'world'],
  crowd1: ['Woman with bagel', 'I dropped my bagel. I don’t even mind.', 'world'],
  crowd2: ['Woman with hair', 'It waved at me. It had a hand and it waved it.', 'world'],
  crowd3: ['Man with hat', 'I would raise my hat, but I may still return it.', 'world'],
  crowd4: ['Fan with no voice left', '…!', 'world'],
  crowd5: ['Man on principle', 'I’m not high-fiving a car. It’s the principle.', 'world'],
  crowd6: ['Large man', 'I’m fine. Is everybody else fine?', 'world'],
};

const LINKS = ['HIGH FIVE', 'HIGH FIVE', 'NEAR MISS', 'BACKFLIP', 'HIGH FIVE', 'PERFECT RELEASE', 'BUS SURFING', 'BARREL ROLL', 'DRIFT', 'HYDRANT', 'WALL RUN', 'ZIP', 'HIGH FIVE', 'LANDED ON A COW', 'JAZZ HANDS', 'BACKFLIP ×2'];

export class Workbench {
  /** What the HUD is told every frame; the hooks change it. */
  readonly meta: HudMetaView = {
    fame: { level: 2, name: FAME_LEVELS[2].name, fans: 4210, toNext: 0.31, next: FAME_LEVELS[3].name },
    bolts: 1240,
    chain: null,
    fives: 0,
    sparks: { count: 26, total: 150 },
  };
  /** Buttons the harness holds down. */
  readonly hold = { hand: false, slap: false };
  private points: WaypointView[] = [];
  private live = false;
  /** The film script has stopped the clock: nobody may count seconds. */
  still = false;

  constructor(
    private readonly ui: UI,
    private readonly params: URLSearchParams,
    private readonly camera: FakeCamera,
  ) {
    void this.params;
  }

  /** Loudness of whoever is talking; `level` in the options holds it still. */
  private voice: number | null = null;

  /** Every frame of the sandbox. */
  tick(): void {
    if (this.live) this.ui.meta.hud(this.meta);
    if (this.points.length > 0) this.ui.story.waypoints(this.points, this.points.length);
    if (this.voice === null) return;
    const t = performance.now() / 1000;
    this.ui.story.voiceLevel(this.voice >= 0 ? this.voice : Math.max(0, Math.sin(t * 13) * 0.5 + Math.sin(t * 31) * 0.4 + 0.2));
  }

  /** A front page about something. */
  private paper(o: Options): void {
    const photo = document.createElement('canvas');
    photo.width = 960;
    photo.height = 600;
    const img = new Image();
    const go = () => {
      const k = Math.max(960 / img.width, 600 / img.height);
      photo.getContext('2d')?.drawImage(img, (960 - img.width * k) / 2, (600 - img.height * k) / 2, img.width * k, img.height * k);
      this.ui.story.result({
        title: str(o.title, 'CAR WITH PIZZA?'),
        headline: str(o.headline, 'Pizza arrives before order'),
        subhead: str(o.subhead, 'Customer “not even hungry yet, but delighted”'),
        photo: o.photo === 'none' ? null : photo,
        fans: num(o.fans, 1200),
        bolts: num(o.bolts, 150),
        unlocked: o.unlocked === 0 ? [] : [{ name: 'Chef’s Hat', slot: 'hat' }, { name: 'Oven Gloves', slot: 'gloves' }].slice(0, num(o.unlocked, 1)),
        next: () => this.ui.story.result(null),
      });
    };
    img.onload = go;
    img.src = `/src/ui/dev/backdrops/${str(o.backdrop, 'oldtown')}.jpg`;
  }

  /** A chain of `links`, as the play layer would have it. */
  private chain(links: number, o: Options = {}): void {
    if (links <= 0) {
      this.meta.chain = null;
      return;
    }
    const kinds = new Set(LINKS.slice(0, Math.min(links, LINKS.length)));
    this.meta.chain = {
      links,
      label: str(o.label, LINKS[(links - 1) % LINKS.length]),
      points: num(o.points, links * 45 + links * links * 9),
      multiplier: num(o.mult, kinds.size + Math.floor(links / 10)),
      time: num(o.time, 0.72),
    };
  }

  private goal(which: string): void {
    const s = this.ui.story;
    if (which === 'fives') s.objective({ text: 'Give the street a high five', count: { value: 7, total: 12 } });
    else if (which === 'pizza') s.objective({ text: 'Table three is on a crane', count: { value: 2, total: 5 }, meter: { value: 0.72, label: 'Warm', tone: 'good' } });
    else if (which === 'time') s.objective({ text: 'The hat is getting away', timer: { seconds: 42 } });
    else if (which === 'warn') s.objective({ text: 'The hat is getting away', timer: { seconds: 7.4 } });
    else if (which === 'normal') s.objective({ text: 'Drive past the inspector at a normal speed, with no arms', meter: { value: 0.34, label: 'Normal', tone: 'warn' } });
    else if (which === 'race') s.objective({ text: 'First to the Needle', count: { value: 3, total: 9 }, timer: { seconds: 63.18, up: true } });
    else s.objective(null);
  }

  private hint(which: string): void {
    const P: Record<string, PromptView> = {
      hand: { button: 'hand', action: 'hold', text: 'Hold HAND to grab' },
      slap: { button: 'slap', action: 'tap', text: 'SLAP it back' },
      stick: { button: 'stick', text: 'Drive' },
      both: { button: 'both', action: 'hold', text: 'Hold both to hug' },
      either: { button: 'both', action: 'tap', text: 'Say something. Anything.' },
      release: { button: 'hand', action: 'release', text: 'Let go at the bottom' },
      give: { button: 'hand', action: 'tap', text: 'Give a hand' },
      text: { text: 'Look up' },
      // The longest that the story has for either button.
      throw: { button: 'slap', action: 'tap', text: 'SLAP to throw it to them' },
      grab: { button: 'hand', action: 'hold', text: 'Hold HAND to grab something' },
    };
    this.ui.story.prompt(P[which] ?? null);
  }

  private pins(which: string, o: Options): void {
    const w = window.innerWidth;
    const hgt = window.innerHeight;
    const at = (id: string, kind: WaypointView['kind'], x: number, y: number, distance: number, label?: string): WaypointView => ({ id, kind, x: x * w, y: y * hgt, offScreen: false, angle: 0, distance, label });
    const off = (id: string, kind: WaypointView['kind'], angle: number, distance: number): WaypointView => ({ id, kind, x: 0, y: 0, offScreen: true, angle, distance });
    if (which === 'off') this.points = [off('a', 'mission', Math.PI, 420), off('b', 'objective', -0.35, 85), off('c', 'course', 2.2, 1240), off('d', 'person', -2.2, 40), off('e', 'glove', 0.12, 215)];
    // Friends at large: two of them the same way off, twice, and two in the same place in the street.
    else if (which === 'crowd')
      this.points = [off('a', 'person', Math.PI, 40), off('b', 'person', 3.05, 95), off('c', 'person', 2.2, 120), off('d', 'mission', 2.12, 640), at('e', 'person', 0.55, 0.44, 30, 'Norm'), at('f', 'person', 0.585, 0.43, 62, 'Nana')];
    // Something on a roof, as it is seen from in front of the house.
    else if (which === 'up') this.points = [at('a', 'person', num(o.x, 0.53), num(o.y, 0.21), 55, 'Table two')];
    else
      this.points = [at('a', 'mission', 0.62, 0.42, 42, 'Chef Olive'), at('b', 'objective', 0.36, 0.5, 118), at('c', 'course', 0.27, 0.36, 260, 'Midtown Weave'), at('d', 'person', 0.45, 0.6, 12), at('e', 'glove', 0.7, 0.62, 65)];
    this.ui.story.waypoints(this.points, this.points.length);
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
          beat: num(o.beat, 0) || undefined,
        });
        return true;
      }
      case 'drop':
        this.ui.show('play');
        this.ui.story.titleCard({ lead: 'CAR WITH', word: 'ARMS?', seconds: num(o.seconds, 9), dropQuestion: num(o.drop, 3), colour: (o.colour as TitleCard['colour']) ?? 'night' });
        return true;
      case 'play': {
        // A busy moment: everything the HUD can show at once.
        this.ui.show('play');
        this.live = true;
        this.meta.fives = num(o.fives, 0);
        this.chain(num(o.links, 0), o);
        this.ui.meta.hud(this.meta);
        if (o.goal !== '0') this.goal(str(o.goal, 'fives'));
        if (o.pins) this.pins(str(o.pins, 'on'), o);
        if (o.prompt) this.hint(str(o.prompt, 'hand'));
        if (o.input) this.ui.hud.setInput(o.input as 'keys' | 'pad' | 'touch');
        return true;
      }
      case 'chain':
        this.ui.show('play');
        this.live = true;
        this.chain(num(o.links, 4), o);
        return true;
      case 'bank':
        this.meta.chain = null;
        this.ui.onEvent({ type: 'chainBanked', fans: num(o.fans, 1240), links: 9, multiplier: 7 });
        return true;
      case 'lose':
        this.ui.onEvent({ type: 'chainLost' });
        this.meta.chain = null;
        return true;
      case 'fives':
        this.ui.show('play');
        this.live = true;
        this.meta.fives = num(o.n, 5);
        return true;
      case 'goal':
        this.goal(str(o.goal, 'fives'));
        return true;
      case 'prompt':
        this.hint(str(o.prompt, 'hand'));
        return true;
      case 'pins':
        this.pins(str(o.pins, 'on'), o);
        return true;
      case 'say': {
        this.ui.show('play');
        const who = str(o.who, 'nana') as SpeakerId;
        const l = LINES[who];
        this.voice = num(o.level, -1);
        this.ui.story.subtitle({ speaker: who, name: l[0], text: str(o.text, l[1]), channel: (o.channel as VoiceChannel | undefined) ?? l[2] });
        return true;
      }
      case 'hush':
        this.voice = 0;
        this.ui.story.subtitle(null);
        return true;
      case 'call':
        this.ui.show('play');
        this.ui.story.call(o.who === 'none' ? null : (str(o.who, 'nana') as SpeakerId));
        return true;
      case 'cinema':
        this.ui.show('play');
        this.ui.story.cinema(o.on !== 0, o.skip === 0 ? undefined : () => this.ui.story.cinema(false));
        return true;
      case 'fine':
        this.ui.story.finePrint(o.text === '' ? null : str(o.text, 'Do not attempt. You have not got the arms for it.'));
        return true;
      case 'fade':
        this.ui.story.fade(num(o.to, 1), num(o.seconds, 0.4), o.colour as string | undefined);
        return true;
      case 'flash':
        this.ui.story.flash(str(o.colour, '#fff6d8'), num(o.seconds, 0.35));
        return true;
      case 'result':
        this.ui.show('play');
        if (o.on === 0) this.ui.story.result(null);
        else this.paper(o);
        return true;
      case 'clear':
        this.ui.story.clear();
        return true;
      case 'garage':
        this.ui.meta.garage(o.off ? null : fakeGarage(num(o.bolts, 1240)));
        if (o.slot) this.ui.root.querySelector<HTMLElement>(`.gr__tab:nth-child(${String(o.slot)})`)?.click();
        if (o.item) this.ui.root.querySelector<HTMLElement>(`.gi[data-id="${String(o.item)}"]`)?.click();
        return true;
      case 'still':
        this.still = o.on !== 0;
        return true;
      case 'sticker': {
        // One, or as many as `n`, at once instead of in a quiet moment.
        // Without the photographs: painting those would be all there is to measure.
        const all = fakeAlbum(2, 0, 0).stickers;
        const i = Math.max(0, all.findIndex((s) => s.id === str(o.id, 'backflip')));
        for (let k = 0; k < num(o.n, 1); k++) this.ui.meta.sticker(all[(i + k * 7) % all.length]);
        this.ui.show('play');
        this.live = true;
        if (o.wait === undefined) {
          this.ui.meta.moments.clear();
          this.ui.meta.moments.update(60, 'yes');
        }
        return true;
      }
      case 'fame': {
        const level = num(o.level, 3);
        const { name, fans } = FAME_LEVELS[level];
        const items = CATALOGUE.filter((c) => c.source.by === 'fame').slice(0, num(o.items, 2));
        this.ui.show('play');
        this.live = true;
        this.ui.meta.fameUp({ level, name, fans, toNext: 0.02, next: FAME_LEVELS[level + 1]?.name ?? null }, items.length < num(o.items, 2) ? CATALOGUE.slice(3, 3 + num(o.items, 2)) : items);
        this.meta.fame = { level, name, fans, toNext: 0.02, next: FAME_LEVELS[level + 1]?.name ?? null };
        if (o.wait === undefined) {
          this.ui.meta.moments.clear();
          this.ui.meta.moments.update(60, 'yes');
        }
        return true;
      }
      case 'album': {
        // `seen` keeps the old ones where they are; without it everything is new.
        const view = fakeAlbum(num(o.share, 1), o.cuttings === undefined ? undefined : num(o.cuttings, 0), o.photos === undefined ? undefined : num(o.photos, 0));
        const keep = num(o.fresh, 0);
        const got = view.stickers.filter((s) => s.earned);
        if (o.fresh !== undefined) this.ui.prefs.seeStickers(got.slice(0, got.length - keep).map((s) => s.id));
        this.ui.meta.album(view);
        // From the first page, wherever it was left.
        for (let i = 0; i < 40; i++) this.ui.root.querySelector<HTMLElement>('.al__turn--prev:not([hidden])')?.click();
        const next = () => this.ui.root.querySelector<HTMLElement>('.al__turn--next')?.click();
        for (let i = 0; o.page && i < 40 && !this.ui.root.querySelector(`.al__page--${String(o.page)}`); i++) next();
        for (let i = 0; i < num(o.turns, 0); i++) next();
        if (o.open) window.setTimeout(() => this.ui.root.querySelector<HTMLElement>(`.al__half .as[data-id="${String(o.open)}"]`)?.click(), 750);
        for (const kind of ['cutting', 'photo']) {
          if (o[kind] !== undefined) window.setTimeout(() => this.ui.root.querySelector<HTMLElement>(`.al__half [data-action="album-${kind}"][data-n="${String(o[kind])}"]`)?.click(), 750);
        }
        return true;
      }
      case 'map': {
        // `sel` presses a pin by its id, once the paper lies still.
        this.ui.meta.map(o.off ? null : fakeMap(num(o.done, 3), num(o.gloves, 5), num(o.seed, 1)));
        if (o.sel) window.setTimeout(() => this.ui.root.querySelector<HTMLElement>(`.mp__pin[aria-label^="${String(o.sel)}"]`)?.click(), num(o.after, 2600));
        return true;
      }
      case 'photo': {
        // `tool` opens a tray; any part of the state by its name; `take` presses the button; `share` pretends there is somebody to show it to.
        const { camera, ui } = this;
        if (o.off) {
          ui.meta.photo(null);
          return true;
        }
        if (o.share) Object.assign(navigator, { canShare: () => true, share: () => Promise.resolve() });
        camera.slow = num(o.slow, 0.5);
        camera.blank = Boolean(o.blank);
        camera.open();
        const patch: Record<string, unknown> = {};
        for (const k of ['fov', 'roll', 'blur', 'exposure', 'filter', 'frame', 'gesture', 'timeOfDay', 'hideHero']) if (o[k] !== undefined) patch[k] = o[k];
        camera.change(patch);
        const press = (sel: string) => ui.root.querySelector<HTMLElement>(sel)?.click();
        if (o.tool) press(`.ph__tool[data-id="${String(o.tool)}"]`);
        if (o.dial) press(`.ph__dial[data-id="${String(o.dial)}"]`);
        if (o.take) press('.ph__shutter');
        return true;
      }
      case 'challenges':
      case 'menu': {
        // `run` days in a row, `done` today or not (`stamped`: and seen so), last looked `away` days ago.
        const today = dayOf(new Date());
        const { stats, bestTimes, medals } = this.ui.progress.get();
        const { id } = fakeDaily();
        const done = Boolean(o.done);
        if (o.run !== undefined || o.done !== undefined) Object.assign(stats, { dayRun: num(o.run, 3), dayLast: done ? today : today - 1 });
        delete bestTimes[id];
        delete medals[id];
        if (done) {
          bestTimes[id] = 49.37;
          medals[id] = 'silver';
        }
        if (o.away !== undefined) this.ui.prefs.seeDay(today - num(o.away, 0), Boolean(o.stamped));
        this.ui.progress.save();
        this.ui.show(name === 'menu' ? 'none' : 'menu');
        this.ui.show(name);
        return true;
      }
      case 'calm':
        this.ui.settings.set('reduceMotion', o.on !== 0);
        return true;
      case 'finished':
        this.ui.menu.setFinished(o.on !== 0);
        return true;
      case 'continue':
        this.ui.menu.setContinue(o.on !== 0, o.next === undefined ? 'CAR WITH HAT?' : String(o.next) || undefined);
        return true;
      case 'boot':
        // The page's own first picture again, which a sandbox takes away as it starts.
        void fetch('./').then(async (r) => {
          const page = new DOMParser().parseFromString(await r.text(), 'text/html');
          document.body.append(document.adoptNode(page.getElementById('boot')!));
        });
        return true;
      case 'loading':
        this.ui.loader.show(str(o.label, 'Raising the city'), o.tip as string | undefined);
        this.ui.loader.progress(num(o.f, 0.62), str(o.label, 'Raising the city'));
        return true;
      case 'loaded':
        this.ui.loader.hide();
        return true;
      case 'standby': {
        const key = o.key === undefined ? 'F5' : String(o.key) || null;
        if (o.on === 0) this.ui.standBy.hide();
        else this.ui.standBy.show({ why: o.why === 'off' ? 'off' : 'blocked', left: num(o.left, 103), ready: Boolean(o.ready), key, small: o.small === undefined ? LOST : String(o.small) || null });
        return true;
      }
      case 'held':
        // Settings, on a device whose graphics card has let go of the picture.
        this.ui.settings.note('medium', LOST);
        this.ui.show('settings');
        this.ui.root.querySelector<HTMLElement>('[data-tab="picture"]')?.click();
        return true;
      case 'toast':
        if (o.update) this.ui.offerUpdate(() => undefined);
        else this.ui.toast(str(o.text, 'Forgotten. Pleased to meet you.'), 0);
        return true;
      case 'press':
        // A button by its action, or a key by its name: for screens only a player can open.
        if (o.key) window.dispatchEvent(new KeyboardEvent('keydown', { key: String(o.key), bubbles: true, cancelable: true }));
        else if (o.sel) this.ui.root.querySelector<HTMLElement>(String(o.sel))?.click();
        else this.ui.root.querySelector<HTMLElement>(`.is-open [data-action="${String(o.action)}"]${o.nth ? `:nth-child(${String(o.nth)})` : ''}`)?.click();
        return true;
      case 'shout':
        this.ui.story.shout(str(o.text, 'PERFECT'), (o.tone as 'good' | undefined) ?? 'good');
        return true;
      default:
        return false;
    }
  }
}
