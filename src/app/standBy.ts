/**
 * What there is to see while the browser keeps the graphics card from this page (pictureWatch.ts, docs/DESIGN.md
 * §15.8): a card that says what helps and how long it will be. As soon as a page loaded now would have a picture,
 * this one loads itself afresh. But if that has happened only just before, it asks first: a page that takes the
 * graphics card down every time should not go on doing it with nobody in the room.
 */
import { isMobileDevice } from '../render/quality';
import { browserStore, createUI, type UI } from '../ui';
import { describeLoss, LossLog } from './losses';
import { type PictureNews, PictureWatch } from './pictureWatch';

/** How long Chrome keeps a page from it (s), after the second time. Measured: 116. */
const BLOCKED_FOR = 120;

/** For a page that got no graphics card to begin with, and was told why: this is all there is of the game. */
export function startWithout(container: HTMLElement, reason: string): void {
  const losses = new LossLog(browserStore());
  const reload = () => {
    losses.reloading();
    location.reload();
  };
  const ui = createUI(container, { onReload: reload });
  document.getElementById('boot')?.remove();
  // (The two minutes began when the page before this one lost it.)
  const { last } = losses;
  const since = last && Date.now() - last.at < BLOCKED_FOR * 1000 ? last.at : undefined;
  new PictureWatch(null, standBy(ui, losses, reload)).refuse(reason, since);
}

/** What to do with the news that there is no picture. `reload` loads the page afresh, and has it noted (`LossLog.reloading`). */
export function standBy(ui: Pick<UI, 'standBy'>, losses: LossLog, reload: () => void): PictureNews {
  const phone = isMobileDevice();
  const mac = typeof navigator !== 'undefined' && /Mac/.test(navigator.platform);
  const show = (why: 'blocked' | 'off', left: number, ready: boolean) => {
    const { last } = losses;
    ui.standBy.show({ why, left, ready, key: phone ? null : mac ? '⌘ R' : 'F5', small: last ? describeLoss(last) : null });
  };
  return {
    refused: (why, waited) => show(why, BLOCKED_FOR - waited, false),
    offered: () => {
      if (losses.mayReload) reload();
      else show('blocked', 0, true);
    },
  };
}
