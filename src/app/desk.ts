/**
 * The front desk: the screens about everything that outlasts a run (VISION §5), filled in and acted
 * on. It turns the career, the story and the city into shelves, pages and pins, and does what is
 * pressed on them. The interface draws; the career counts; this only carries things between them.
 */
import type { CosmeticSlot, Loadout } from '../contracts/cosmetics';
import type { CityLayout } from '../contracts/city';
import type { GameEvent, PlayerSnapshot } from '../contracts/game';
import type { AlbumView, MapPin, MapView, MetaUI } from '../contracts/meta';
import type { ChallengeDescriptor } from '../contracts/modes';
import type { Career } from '../meta/career';
import type { LostGlove } from '../meta/finds';
import { factsOf, newStickers, STICKERS, stickerView } from '../meta/stickers';
import { asks, type Mission } from '../story/mission';
import type { Places, Spot } from '../story/places';
import type { Pictures } from './pictures';
import type { CityContent } from '../world/content/types';
import { localToChart } from '../world/chart';

export interface DeskApp {
  readonly meta: MetaUI;
  readonly career: Career;
  readonly pictures: Pictures;
  save(): void;
  emit(e: GameEvent): void;
  /** Put on what is chosen, with `trying` over it. */
  dress(trying: Partial<Loadout> | null): void;
  /** The car on its stand behind the garage's shelves, or back where it was. */
  showroom(on: boolean): void;
  /** The car turns the side to us that is being talked about, or has an opinion (`bought`, `poor`). */
  pose(side: CosmeticSlot | null, opinion?: string): void;
  readonly missions: readonly Mission[];
  readonly nextMission: Mission | null;
  readonly places: Places | null;
  readonly layout: CityLayout | null;
  readonly content: CityContent | null;
  readonly challenges: readonly ChallengeDescriptor[];
  readonly gloves: readonly LostGlove[];
  readonly seed: number;
  readonly hero: PlayerSnapshot | null;
  /** Off the map and there: a mission, a course, or just a place. */
  mission(id: string): void;
  course(id: string): void;
  travel(spot: Spot): void;
}

/** How often the album looks whether anything has been earned (s). */
const LOOK_EVERY = 0.5;

const whole = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 0 });

/** Lines for the page of numbers nobody asked for. */
const NUMBERS: readonly [what: string, label: string, unit?: (n: number) => string][] = [
  ['fives', 'High fives given'],
  ['fivesInARow', 'Most in a row'],
  ['metres', 'Driven, in one sense or another', (n) => `${(n / 1000).toFixed(1)} km`],
  ['swung', 'Of which: not on the road', (n) => `${(n / 1000).toFixed(1)} km`],
  ['topSpeed', 'Fastest (allegedly)', (n) => `${whole.format(n * 3.6)} km/h`],
  ['apex', 'Highest', (n) => `${whole.format(n)} m`],
  ['tricks', 'Tricks'],
  ['bails', 'Tricks, in the other sense'],
  ['bestChain', 'Longest chain'],
  ['bestBank', 'Most fans at once'],
  ['props', 'Things sent flying'],
  ['prop.bench', 'Benches'],
  ['vehicle.slap', 'Vehicles patted'],
  ['deliveries', 'Things delivered'],
  ['moments', 'People in the street seen to'],
  ['days', 'Courses of the day'],
  ['horns', 'Times the horn was necessary'],
  ['nothing', 'Times it was necessary', () => '0'],
];

export class Desk {
  private lookIn = 0;
  private trying: Partial<Loadout> | null = null;

  constructor(private readonly app: DeskApp) {}

  // -------------------------------------------------------------------------------------------
  // Stickers

  /** Every frame of play: sticks in what has been earned. */
  update(dt: number): void {
    this.lookIn -= dt;
    if (this.lookIn > 0) return;
    this.lookIn = LOOK_EVERY;
    this.look();
  }

  private look(): void {
    const { career, meta } = this.app;
    const p = career.progress;
    const earned = newStickers(p, career.level);
    if (earned.length === 0) return;
    const f = factsOf(p, career.level);
    // An old save's worth at once would be a wall of paper: the album has them all.
    for (const s of earned.slice(0, 3)) {
      meta.sticker(stickerView(s, p, f));
      this.app.emit({ type: 'sticker', id: s.id });
    }
    career.dirty = true;
  }

  // -------------------------------------------------------------------------------------------
  // The garage

  openGarage(): void {
    this.trying = null;
    this.app.showroom(true);
    this.stock();
  }

  closeGarage(): void {
    this.trying = null;
    this.app.dress(null);
    this.app.meta.garage(null);
    this.app.showroom(false);
  }

  shelf(slot: CosmeticSlot): void {
    this.app.pose(slot);
  }

  preview(slot: CosmeticSlot, id: string): void {
    this.trying = { [slot]: id } as Partial<Loadout>;
    this.app.dress(this.trying);
  }

  equip(slot: CosmeticSlot, id: string): void {
    if (!this.app.career.equip(slot, id)) return;
    this.trying = null;
    this.app.dress(null);
    this.stock();
    this.app.save();
  }

  buy(slot: CosmeticSlot, id: string): boolean {
    if (!this.app.career.buy(slot, id)) {
      this.app.pose(null, 'poor');
      return false;
    }
    this.app.pose(null, 'bought');
    this.stock();
    this.app.save();
    return true;
  }

  private stock(): void {
    const title = (id: string): string => {
      const m = this.app.missions.find((x) => x.id === id);
      return m ? `${m.title.lead} ${m.title.word}` : id;
    };
    this.app.meta.garage(this.app.career.garage(title));
  }

  // -------------------------------------------------------------------------------------------
  // The album

  openAlbum(): void {
    const { career, meta } = this.app;
    career.count('albumOpened');
    this.look();
    meta.album(this.album());
    this.app.save();
  }

  closeAlbum(): void {
    this.app.meta.album(null);
  }

  album(): AlbumView {
    const { career, missions, pictures } = this.app;
    const p = career.progress;
    const f = factsOf(p, career.level);
    const printed = missions.map((m, i) => ({ id: m.id, chapter: i + 1, headline: m.front.headline, subhead: m.front.subhead })).filter((m) => p.story.done.includes(m.id));
    return {
      stickers: STICKERS.map((s) => stickerView(s, p, f)),
      clippings: pictures.clippings(printed),
      photos: pictures.photos(),
      stats: NUMBERS.map(([what, label, unit]) => ({ label, value: unit ? unit(career.stat(what)) : whole.format(career.stat(what)) })),
    };
  }

  // -------------------------------------------------------------------------------------------
  // The map

  openMap(): void {
    const view = this.map();
    if (!view) return;
    this.app.career.count('mapOpened');
    this.app.meta.map(view);
  }

  closeMap(): void {
    this.app.meta.map(null);
  }

  /** A pin was pressed. */
  go(pin: MapPin): void {
    const { places } = this.app;
    if (!places || pin.locked) return;
    this.closeMap();
    const [kind, id] = pin.id.split(':');
    if (kind === 'mission') return this.app.mission(id);
    if (kind === 'course') return this.app.course(id);
    // Anywhere else: put down on the nearest bit of road, facing it.
    const s = places.stretch([pin.x, pin.z], 30, { minWidth: 5 });
    this.app.travel(places.lane(s, 15));
  }

  map(): MapView | null {
    const { app } = this;
    const { layout, places, hero, content } = app;
    if (!layout || !places || !hero) return null;
    const pins: MapPin[] = [];
    const at = (p: { x: number; y: number; z: number }): { x: number; z: number } => {
      const c = localToChart(p.x, p.y, p.z, { x: 0, y: 0, z: 0 });
      return { x: c.x, z: c.z };
    };
    const next = app.nextMission;
    const { story } = app.career.progress;
    for (const m of app.missions) {
      const done = story.done.includes(m.id);
      const on = story.bookmark?.mission === m.id;
      if (!done && !on && m !== next) continue;
      const spot = (done || on ? m.where : (p: Places) => asks(m, p))(places);
      // (Continue is what goes on with it. From the map everything begins at the beginning.)
      const sub = on ? 'From the top?' : done ? 'Again?' : 'Somebody has a question.';
      pins.push({ id: `mission:${m.id}`, kind: done ? 'replay' : 'mission', x: spot.x, z: spot.z, label: `${m.title.lead} ${m.title.word}`, sub, done });
    }
    for (const c of app.challenges) {
      const course = content?.courses[c.id];
      if (!course) continue;
      const p = at(course.start.position);
      const medal = app.career.progress.medals[c.id];
      pins.push({ id: `course:${c.id}`, kind: 'course', ...p, label: c.name, sub: medal ? `Best medal: ${medal}` : c.description, done: medal !== undefined });
    }
    const found = app.career.progress.gloves[String(app.seed)] ?? [];
    for (const g of app.gloves) {
      if (!found.includes(g.id)) continue;
      pins.push({ id: `glove:${g.id}`, kind: 'glove', ...at(g.point), label: `Lost glove no. ${g.id + 1}`, sub: g.tag, done: true });
    }
    for (const [kind, label, sub] of [['needle', 'The Needle', 'You cannot miss it. Several have.'], ['crane', 'The Crane', 'Temporary, since before anybody can remember.'], ['waterTower', 'The Water Tower', 'Full.']] as const) {
      const l = places.landmark(kind);
      if (l) pins.push({ id: `landmark:${kind}`, kind: 'landmark', x: l.x, z: l.z, label, sub });
    }
    const h = at(hero.position);
    const ahead = at({ x: hero.position.x + hero.heading.x * 4, y: hero.position.y + hero.heading.y * 4, z: hero.position.z + hero.heading.z * 4 });
    return { layout, hero: { ...h, heading: Math.atan2(ahead.z - h.z, ahead.x - h.x) }, pins };
  }
}
