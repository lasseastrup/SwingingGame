/** What the story asks of the interface (`ui.story`): cards, voices, bars, objectives. */
import type { ObjectiveView, PromptView, TitleCard, WaypointView } from '../../contracts/story';
import { h } from '../dom';
import type { Hud } from '../hud';
import { TitleCards, type TitleHooks } from '../title/card';
import type { TitleTiming } from '../title/timing';

export class StoryView {
  readonly el = h('div', { class: 'st' });
  private readonly titles: TitleCards;

  constructor(
    hooks: TitleHooks,
    private readonly hud: Hud,
  ) {
    this.titles = new TitleCards(hooks);
    this.el.append(this.titles.el, hud.shouts.el);
  }

  titleCard(card: TitleCard): TitleTiming {
    return this.titles.show(card);
  }

  objective(o: ObjectiveView | null): void {
    this.hud.setObjective(o);
  }

  prompt(p: PromptView | null): void {
    this.hud.setPrompt(p);
  }

  waypoints(list: readonly WaypointView[], count: number): void {
    this.hud.waypoints.set(list, count);
  }

  shout(text: string, tone?: 'good' | 'great' | 'bad' | 'count'): void {
    this.hud.shout(text, tone);
  }

  clear(): void {
    this.titles.clear();
    this.hud.clearStory();
  }
}
