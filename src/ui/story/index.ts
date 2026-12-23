/** What the story asks of the interface (`ui.story`): cards, voices, bars, objectives, front pages. */
import type { MissionResultView, ObjectiveView, PromptView, SpeakerId, StoryUI, SubtitleView, TitleCard, WaypointView } from '../../contracts/story';
import { h } from '../dom';
import type { Hud } from '../hud';
import { TitleCards, type TitleHooks } from '../title/card';
import type { TitleTiming } from '../title/timing';
import { Cinema } from './cinema';
import { Curtain } from './curtain';
import { Dialogue } from './dialogue';
import { Newspaper } from './newspaper';

export interface StoryHooks extends Omit<TitleHooks, 'active'> {
  /** The cast's words are to be written (the subtitles setting). */
  written(): boolean;
  /** How many missions have been in the paper. */
  edition(): number;
  /** Mark the interface's root while the stage belongs to the story. */
  mark(what: 'is-title' | 'is-cinema' | 'is-paper' | 'is-asked' | 'is-fine', on: boolean): void;
}

export class StoryView implements StoryUI {
  readonly el = h('div', { class: 'st' });
  private readonly titles: TitleCards;
  private readonly bars: Cinema;
  private readonly curtain: Curtain;
  private readonly voices: Dialogue;
  readonly paper: Newspaper;

  constructor(
    private readonly hooks: StoryHooks,
    private readonly hud: Hud,
  ) {
    this.titles = new TitleCards({ ...hooks, active: (on) => hooks.mark('is-title', on) });
    this.bars = new Cinema((on) => hooks.mark('is-cinema', on));
    this.curtain = new Curtain(() => hooks.reduced());
    this.voices = new Dialogue({ ...hooks, talking: (on) => hud.setTalk(on) });
    this.paper = new Newspaper(hooks, (on) => hooks.mark('is-paper', on));
    this.el.append(this.curtain.fadeEl, this.bars.el, hud.shouts.el, this.titles.el, this.curtain.fineEl, this.voices.el, this.curtain.flashEl, this.paper.el);
  }

  /** Every frame. */
  update(): void {
    this.bars.update();
  }

  /** The strip stands between the thumbs: `left` and `right` are what they need (px). */
  layout(width: number, left: number, right: number, rem: number): void {
    this.voices.layout(width, left, right, rem);
    this.el.style.setProperty('--left', `${left.toFixed(0)}px`);
    this.el.style.setProperty('--right', `${right.toFixed(0)}px`);
    this.paper.layout();
  }

  titleCard(card: TitleCard): TitleTiming {
    // There is room for one line of small print: whoever speaks last has it.
    if (card.finePrint) this.finePrint(null);
    return this.titles.show(card);
  }
  subtitle(line: SubtitleView | null): void {
    this.voices.subtitle(line);
  }
  /** Somebody of the cast has the word. */
  get speaking(): boolean {
    return this.voices.speaking;
  }
  voiceLevel(level: number): void {
    this.voices.voiceLevel(level);
  }
  call(from: SpeakerId | null): void {
    this.voices.call(from);
  }
  finePrint(line: string | null): void {
    // Marked first: how much room it has depends on it.
    this.hooks.mark('is-fine', !!line);
    const height = this.curtain.finePrint(line);
    if (height) this.el.style.setProperty('--fine', `${height}px`);
    this.hud.settle();
  }
  cinema(on: boolean, skip?: () => void): void {
    this.bars.set(on, skip);
  }
  objective(o: ObjectiveView | null): void {
    this.hud.setObjective(o);
  }
  prompt(p: PromptView | null): void {
    this.hud.setPrompt(p);
    this.bars.share(p !== null);
    this.hooks.mark('is-asked', p !== null);
  }
  waypoints(list: readonly WaypointView[], count: number): void {
    this.hud.waypoints.set(list, count);
  }
  fade(to: number, seconds: number, colour?: string): void {
    this.curtain.fade(to, seconds, colour);
  }
  flash(colour: string, seconds: number): void {
    this.curtain.flash(colour, seconds);
  }
  shout(text: string, tone?: 'good' | 'great' | 'bad' | 'count'): void {
    this.hud.shout(text, tone);
  }
  result(r: MissionResultView | null): void {
    this.paper.show(r);
  }

  clear(): void {
    this.titles.clear();
    this.voices.clear();
    this.prompt(null);
    this.bars.set(false);
    // By way of the mark it leaves on the interface, which would go on hiding the small print of every card.
    this.finePrint(null);
    this.curtain.clear();
    this.paper.show(null);
    this.hud.clearStory();
  }

  dispose(): void {
    this.clear();
    this.bars.dispose();
  }
}
