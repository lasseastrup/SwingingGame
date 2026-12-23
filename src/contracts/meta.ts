/**
 * What the interface shows of everything that outlasts a run (VISION §5): fame and the running
 * chain on the HUD, the garage, the sticker album, the map, photo mode. The app fills these views in
 * from `src/play/` and `src/meta/`; the interface draws them and calls back.
 *
 * Owned by the orchestrator: change requests go through it.
 */
import type { CityLayout } from './city';
import type { CosmeticItem, CosmeticSlot, Loadout } from './cosmetics';
import type { TimeOfDay } from './game';
import type { HeroGesture } from './story';

/** The names of the fame levels, 0…8 (VISION §5), and the fans each takes. */
export const FAME_LEVELS: readonly { name: string; fans: number }[] = Object.freeze([
  { name: 'Normal Car', fans: 0 },
  { name: 'Unusual Car', fans: 500 },
  { name: 'Local Oddity', fans: 2_500 },
  { name: 'Talk of the Street', fans: 8_000 },
  { name: 'Talk of the Town', fans: 20_000 },
  { name: 'Famous', fans: 50_000 },
  { name: 'Household Name', fans: 120_000 },
  { name: 'Legend', fans: 300_000 },
  { name: 'Bigger Than the Moon', fans: 1_000_000 },
]);

export interface FameView {
  level: number;
  name: string;
  fans: number;
  /** 0…1 of the way to the next level (1 at the top). */
  toNext: number;
  next: string | null;
}

/** The running chain (VISION §5), under the crosshair of attention: big, kinetic, gone when it banks. */
export interface ChainView {
  points: number;
  multiplier: number;
  links: number;
  /** The latest link's name: "HIGH FIVE", "BACKFLIP ×2", "BUS SURFING". */
  label: string;
  /** 0…1 of the time left before it banks. */
  time: number;
}

export interface HudMetaView {
  fame: FameView;
  bolts: number;
  chain: ChainView | null;
  /** High fives in a row, shown from 3. */
  fives: number;
  sparks: { count: number; total: number } | null;
}

export interface GarageEntry {
  item: CosmeticItem;
  owned: boolean;
  equipped: boolean;
  affordable: boolean;
  /** How to get it, when it is not for sale: "Finish CAR WITH HAT?". */
  hint: string | null;
}
export interface GarageView {
  bolts: number;
  loadout: Loadout;
  entries: readonly GarageEntry[];
}

export interface StickerView {
  id: string;
  name: string;
  /** What to do for it, or a riddle while it is secret. */
  hint: string;
  earned: boolean;
  /** 0…1 toward it, for the counted ones. */
  progress: number;
  /** Drawn by the interface: a glyph id of its own art, or a single emoji-free letter mark. */
  art: string;
  colour: string;
  rare: boolean;
}
/** A front page about the car, cut out and kept. */
export interface ClippingView {
  id: string;
  /** Which mission it is about, from 1. */
  chapter: number;
  headline: string;
  subhead: string;
  /** The picture it was printed with, as a URL; null when there is none (any more). */
  picture: string | null;
}
/** A photograph the player took in photo mode. */
export interface PhotoView {
  id: string;
  picture: string;
  /** When (ms). */
  at: number;
}
export interface AlbumView {
  stickers: readonly StickerView[];
  /** The front pages printed so far, in the order of the story. */
  clippings: readonly ClippingView[];
  /** The player's own photographs, newest first. */
  photos: readonly PhotoView[];
  /** Numbers people like: high fives, metres swung, things sent flying, longest chain… */
  stats: readonly { label: string; value: string }[];
}

export type MapPinKind = 'mission' | 'replay' | 'course' | 'glove' | 'billboard' | 'landmark' | 'home' | 'hero';
export interface MapPin {
  id: string;
  kind: MapPinKind;
  /** Chart metres (x east, z south). */
  x: number;
  z: number;
  label: string;
  sub?: string;
  done?: boolean;
  locked?: boolean;
}
export interface MapView {
  layout: CityLayout;
  hero: { x: number; z: number; /** rad, 0 = east, π/2 = south */ heading: number };
  pins: readonly MapPin[];
}

export type PhotoFilter = 'none' | 'advert' | 'comic' | 'noir' | 'postcard' | 'newspaper' | 'toy' | 'dream' | 'vhs';
export type PhotoFrame = 'none' | 'polaroid' | 'postcard' | 'frontpage' | 'advert' | 'wanted' | 'stickers';
export interface PhotoState {
  fov: number;
  roll: number;
  /** Blur behind and in front of the hero, 0…1. */
  blur: number;
  exposure: number;
  filter: PhotoFilter;
  frame: PhotoFrame;
  gesture: HeroGesture | null;
  timeOfDay: TimeOfDay;
  hideHero: boolean;
}
export const DEFAULT_PHOTO: Readonly<PhotoState> = Object.freeze({
  fov: 55, roll: 0, blur: 0.35, exposure: 1, filter: 'none', frame: 'none', gesture: null, timeOfDay: 'golden', hideHero: false,
});

/** The words of a photograph's frame. */
export interface PhotoInfo {
  /** "CAR WITH ARMS?" */
  title: string;
  /** A headline. */
  line: string;
  date: string;
}

/** What the interface can show (`ui.meta`). */
export interface MetaUI {
  /** Every frame of play; cheap when nothing changed. */
  hud(view: HudMetaView): void;
  fameUp(view: FameView, unlocked: readonly CosmeticItem[]): void;
  sticker(s: StickerView): void;
  garage(view: GarageView | null): void;
  album(view: AlbumView | null): void;
  map(view: MapView | null): void;
  /** `info` is what the frames have to say, in the finder as on the print. */
  photo(state: PhotoState | null, info?: PhotoInfo): void;
}

/** What the player did there (given to the interface by the app). */
export interface MetaCallbacks {
  onGarageOpen(): void;
  onGarageClose(): void;
  /** Another shelf is being looked at. */
  onGarageShelf?(slot: CosmeticSlot): void;
  /** Try it on: shown on the car, not kept. */
  onPreview(slot: CosmeticSlot, id: string): void;
  onEquip(slot: CosmeticSlot, id: string): void;
  onBuy(slot: CosmeticSlot, id: string): boolean;
  onAlbumOpen(): void;
  onAlbumClose(): void;
  onMapOpen(): void;
  onMapClose(): void;
  /** Travel to a pin, or start its mission or course. */
  onMapGo(pin: MapPin): void;
  onPhotoOpen(): void;
  onPhotoClose(): void;
  onPhotoChange(patch: Partial<PhotoState>): void;
  /** Orbit and pan (CSS pixels), zoom (factor). */
  onPhotoMove(dx: number, dy: number, pan: boolean, zoom: number): void;
  /** Take it: resolves with the finished picture (filter and frame applied) for saving or sharing. */
  onPhotoTake(): Promise<Blob | null>;
}
