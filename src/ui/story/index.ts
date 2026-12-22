/** What the story asks of the interface (`ui.story`): cards, voices, bars, objectives. */
import type { TitleCard } from '../../contracts/story';
import { h } from '../dom';
import { TitleCards, type TitleHooks } from '../title/card';
import type { TitleTiming } from '../title/timing';

export class StoryView {
  readonly el = h('div', { class: 'st' });
  private readonly titles: TitleCards;

  constructor(hooks: TitleHooks) {
    this.titles = new TitleCards(hooks);
    this.el.append(this.titles.el);
  }

  titleCard(card: TitleCard): TitleTiming {
    return this.titles.show(card);
  }

  clear(): void {
    this.titles.clear();
  }
}
