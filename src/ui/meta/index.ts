/**
 * Everything that outlasts a run (`ui.meta`): fame on the HUD and the garage, the album, the map and
 * photo mode over the menu or the pause. The app opens a screen by giving it something to show and
 * closes it with null; each is built the first time it is wanted.
 */
import type { CosmeticItem } from '../../contracts/cosmetics';
import type { AlbumView, FameView, GarageView, HudMetaView, MapView, MetaCallbacks, MetaUI, PhotoInfo, PhotoState, StickerView } from '../../contracts/meta';
import type { CueId } from '../../contracts/game';
import type { Hud } from '../hud';
import type { Preferences } from '../storage';
import { AlbumScreen } from './album';
import { GarageScreen } from './garage';
import { MapScreen } from './map';
import { Moments, type Quiet } from './moments';
import { PhotoScreen } from './photo';

export type MetaScreen = 'garage' | 'album' | 'map' | 'photo';

/** What the shell does for these screens. */
export interface MetaShell {
  readonly cb: Partial<MetaCallbacks>;
  readonly prefs: Preferences;
  /**
   * Put it on top of the screens (or leave it there), then `fill` it: what it shows has to be there before the
   * keys are given something on it, and some of it wants to know how big the page is.
   */
  open(name: MetaScreen, el: HTMLElement, fill: () => void): void;
  shut(name: MetaScreen): void;
  cue(id: CueId, strength: number): void;
  tap(): void;
  reduced(): boolean;
  /** Whether the menus are being used with keys or a pad, and pointing at what has the focus again. */
  keys(): boolean;
  point(): void;
  /** Whether anything has the stage. */
  quiet(): Quiet;
  /** The top of the screen is wanted for a banner. */
  banner(on: boolean): void;
  /** A screen has put something over itself, or taken it away: the keys go with it. */
  sync(): void;
  /** A button of the screen's own does what the arrow does. */
  back(): void;
  toast(text: string): void;
  /** The screen (px) and what of it is behind a notch. */
  view(): { w: number; h: number; left: number; right: number };
}

export class MetaView implements MetaUI {
  private garageScreen: GarageScreen | null = null;
  private albumScreen: AlbumScreen | null = null;
  private mapScreen: MapScreen | null = null;
  private photoScreen: PhotoScreen | null = null;
  readonly moments: Moments;

  constructor(
    private readonly hudView: Hud,
    private readonly shell: MetaShell,
  ) {
    this.moments = new Moments({ cue: shell.cue, reduced: shell.reduced, banner: shell.banner, room: (box) => hudView.setCard(box) });
  }

  /** Every frame of play. */
  update(dt: number): void {
    if (this.moments.busy) this.moments.update(dt, this.shell.quiet());
  }

  hud(view: HudMetaView): void {
    this.hudView.meta(view);
  }
  fameUp(view: FameView, unlocked: readonly CosmeticItem[]): void {
    this.moments.fame(view, unlocked);
  }
  sticker(s: StickerView): void {
    this.moments.sticker(s);
  }

  garage(view: GarageView | null): void {
    if (!view) return this.shell.shut('garage');
    const { cb } = this.shell;
    this.garageScreen ??= new GarageScreen({
      shelf: (slot) => cb.onGarageShelf?.(slot),
      preview: (slot, id) => cb.onPreview?.(slot, id),
      equip: (slot, id) => cb.onEquip?.(slot, id),
      buy: (slot, id) => cb.onBuy?.(slot, id) ?? false,
      cue: this.shell.cue,
      tap: this.shell.tap,
      reduced: this.shell.reduced,
    });
    const screen = this.garageScreen;
    this.shell.open('garage', screen.el, () => screen.show(view));
  }
  album(view: AlbumView | null): void {
    if (!view) return this.shell.shut('album');
    const { prefs, cue, tap, reduced, sync, toast, view: size } = this.shell;
    const screen = (this.albumScreen ??= new AlbumScreen({ cue, tap, reduced, sync, toast, view: size, seen: (id) => prefs.hasSeenSticker(id), see: (ids) => prefs.seeStickers(ids) }));
    this.shell.open('album', screen.el, () => screen.show(view));
  }
  map(view: MapView | null): void {
    if (!view) return this.shell.shut('map');
    const { cb } = this.shell;
    const screen = (this.mapScreen ??= new MapScreen({ cue: this.shell.cue, tap: this.shell.tap, reduced: this.shell.reduced, keys: this.shell.keys, point: this.shell.point, go: (pin) => cb.onMapGo?.(pin) }));
    this.shell.open('map', screen.el, () => screen.show(view));
  }
  /** `info` is what the frames say in the finder; the app gives the same to `drawPhotoFrame` for the print. */
  photo(state: PhotoState | null, info?: PhotoInfo): void {
    if (!state) return this.shell.shut('photo');
    const { cb, cue, tap, reduced, keys, point, sync, toast, back } = this.shell;
    const screen = (this.photoScreen ??= new PhotoScreen({
      change: (patch) => cb.onPhotoChange?.(patch),
      move: (dx, dy, pan, zoom) => cb.onPhotoMove?.(dx, dy, pan, zoom),
      take: () => cb.onPhotoTake?.() ?? Promise.resolve(null),
      cue,
      tap,
      reduced,
      keys,
      point,
      sync,
      toast,
      leave: back,
    }));
    // Every turn of a wheel comes back as a new state: only the first of them opens anything.
    if (screen.open) screen.show(state, info);
    else this.shell.open('photo', screen.el, () => screen.show(state, info));
  }

  /** A press on something with one of these screens' actions. */
  handle(action: string, el: HTMLElement): boolean {
    return (this.garageScreen?.handle(action, el) || this.albumScreen?.handle(action, el) || this.mapScreen?.handle(action, el) || this.photoScreen?.handle(action, el)) ?? false;
  }

  /** What has the keys on that screen, when it is not all of it. */
  layer(name: MetaScreen): HTMLElement | null {
    return (name === 'album' ? this.albumScreen?.layer : name === 'photo' ? this.photoScreen?.layer : null) ?? null;
  }

  /** Back, inside a screen: true when there was something of its own to close first. */
  escape(name: MetaScreen): boolean {
    return (name === 'album' ? this.albumScreen?.escape() : name === 'photo' ? this.photoScreen?.escape() : false) ?? false;
  }

  /** The player goes back from a screen: tell the app. */
  close(name: MetaScreen): void {
    const { cb } = this.shell;
    this.left(name);
    if (name === 'garage') cb.onGarageClose?.();
    else if (name === 'album') cb.onAlbumClose?.();
    else if (name === 'map') cb.onMapClose?.();
    else cb.onPhotoClose?.();
  }

  /** It is off the screen, whoever took it off. */
  left(name: MetaScreen): void {
    if (name === 'garage') this.garageScreen?.leave();
    else if (name === 'album') this.albumScreen?.leave();
    else if (name === 'map') this.mapScreen?.leave();
    else this.photoScreen?.leave();
  }
}
