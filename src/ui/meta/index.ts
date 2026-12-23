/**
 * Everything that outlasts a run (`ui.meta`): fame on the HUD and the garage, the album, the map and
 * photo mode over the menu or the pause. The app opens a screen by giving it something to show and
 * closes it with null; each is built the first time it is wanted.
 */
import type { CosmeticItem } from '../../contracts/cosmetics';
import type { AlbumView, FameView, GarageView, HudMetaView, MapView, MetaCallbacks, MetaUI, PhotoState, StickerView } from '../../contracts/meta';
import type { CueId } from '../../contracts/game';
import type { Hud } from '../hud';
import { GarageScreen } from './garage';

export type MetaScreen = 'garage' | 'album' | 'map' | 'photo';

/** What the shell does for these screens. */
export interface MetaShell {
  readonly cb: Partial<MetaCallbacks>;
  /** Put it on top of the screens (or leave it there). */
  open(name: MetaScreen, el: HTMLElement): void;
  shut(name: MetaScreen): void;
  cue(id: CueId, strength: number): void;
  tap(): void;
  reduced(): boolean;
}

export class MetaView implements MetaUI {
  private garageScreen: GarageScreen | null = null;

  constructor(
    private readonly hudView: Hud,
    private readonly shell: MetaShell,
  ) {}

  hud(view: HudMetaView): void {
    this.hudView.meta(view);
  }
  fameUp(_view: FameView, _unlocked: readonly CosmeticItem[]): void {}
  sticker(_s: StickerView): void {}

  garage(view: GarageView | null): void {
    if (!view) return this.shell.shut('garage');
    const { cb } = this.shell;
    this.garageScreen ??= new GarageScreen({
      preview: (slot, id) => cb.onPreview?.(slot, id),
      equip: (slot, id) => cb.onEquip?.(slot, id),
      buy: (slot, id) => cb.onBuy?.(slot, id) ?? false,
      cue: this.shell.cue,
      tap: this.shell.tap,
      reduced: this.shell.reduced,
    });
    this.garageScreen.show(view);
    this.shell.open('garage', this.garageScreen.el);
  }
  album(_view: AlbumView | null): void {}
  map(_view: MapView | null): void {}
  photo(_state: PhotoState | null): void {}

  /** A press on something with one of these screens' actions. */
  handle(action: string, el: HTMLElement): boolean {
    return this.garageScreen?.handle(action, el) ?? false;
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
  }
}
