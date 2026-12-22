/** Everything that outlasts a run (`ui.meta`): fame on the HUD, garage, album, map, photo mode. */
import type { CosmeticItem } from '../../contracts/cosmetics';
import type { FameView, HudMetaView, MetaUI, AlbumView, GarageView, MapView, PhotoState, StickerView } from '../../contracts/meta';
import type { Hud } from '../hud';

export class MetaView implements MetaUI {
  constructor(private readonly hudView: Hud) {}

  hud(view: HudMetaView): void {
    this.hudView.meta(view);
  }
  fameUp(_view: FameView, _unlocked: readonly CosmeticItem[]): void {}
  sticker(_s: StickerView): void {}
  garage(_view: GarageView | null): void {}
  album(_view: AlbumView | null): void {}
  map(_view: MapView | null): void {}
  photo(_state: PhotoState | null): void {}
}
