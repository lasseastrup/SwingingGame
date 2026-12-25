/**
 * The loader, which more than one may want at a time: a planet that is being made, and its city for
 * somebody who has pressed Play too early; and a picture that has to be painted again (docs/DESIGN.md
 * §15.8). It tells how far the picture is while there is one to paint, since nothing else can be seen
 * before that, and goes when nobody needs it any more. Behind it nothing is drawn.
 */
import type { UI } from '../ui';

export type Errand = 'world' | 'picture';

interface Progress {
  label: string;
  done: number;
  /** Somebody waits for it with nothing else to look at. */
  wanted: boolean;
}

export class Curtain {
  private readonly errands: Record<Errand, Progress> = { world: { label: '', done: 0, wanted: false }, picture: { label: '', done: 0, wanted: false } };

  constructor(private readonly loader: Pick<UI['loader'], 'show' | 'progress' | 'hide'>) {}

  /** An errand from its beginning, behind the loader. */
  begin(errand: Errand, label: string): void {
    Object.assign(this.errands[errand], { label, done: 0 });
    this.close(errand);
  }

  /** Down for this errand, wherever it has got to meanwhile. */
  close(errand: Errand): void {
    this.errands[errand].wanted = true;
    if (this.told === errand) this.tell(errand);
  }

  /** How far it is, 0 … 1, and what it is about by now; whether anybody waits for it or not. */
  progress(errand: Errand, done: number, label?: string): void {
    const e = this.errands[errand];
    e.done = done;
    if (label !== undefined) e.label = label;
    if (this.told === errand) this.loader.progress(done, e.label);
  }

  /** Nobody waits for this one any more. It goes up, unless somebody does for the other. */
  open(errand: Errand): void {
    if (!this.errands[errand].wanted) return;
    this.errands[errand].wanted = false;
    if (this.told) this.tell(this.told);
    else this.loader.hide();
  }

  private tell(errand: Errand): void {
    const { label, done } = this.errands[errand];
    this.loader.show(label);
    this.loader.progress(done, label);
  }

  /** Whose errand the loader is telling of. */
  private get told(): Errand | null {
    return this.errands.picture.wanted ? 'picture' : this.errands.world.wanted ? 'world' : null;
  }
}
