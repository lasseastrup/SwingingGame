/**
 * What the shell uses of the interface beyond its first version: the story's view and the meta-game's.
 * An interface without one of them (the interface's own sandbox, a test) gets a silent stand-in, so the
 * shell never has to ask.
 */
import type { MetaUI } from '../contracts/meta';
import type { StoryUI } from '../contracts/story';
import type { UI } from '../ui';

export interface Seam {
  story: StoryUI;
  meta: MetaUI;
  /** The story is over: the logo has lost its question mark. */
  setFinished(on: boolean): void;
  setSlap(down: boolean): void;
}

export const SILENT_STORY_UI: StoryUI = {
  titleCard() {},
  subtitle() {},
  voiceLevel() {},
  call() {},
  finePrint() {},
  cinema() {},
  objective() {},
  prompt() {},
  waypoints() {},
  fade() {},
  flash() {},
  shout() {},
  // Nobody to turn the page: it turns itself.
  result: (r) => void (r?.next && setTimeout(r.next, 0)),
  clear() {},
};

export const SILENT_META_UI: MetaUI = { hud() {}, fameUp() {}, sticker() {}, garage() {}, album() {}, map() {}, photo() {} };

export function seamOf(ui: UI): Seam {
  const u = ui as unknown as {
    story?: Partial<StoryUI>;
    meta?: Partial<MetaUI>;
    menu: { setFinished?(on: boolean): void };
    hud: { setSlap?(down: boolean): void };
  };
  return {
    story: fill(u.story, SILENT_STORY_UI),
    meta: fill(u.meta, SILENT_META_UI),
    setFinished: (on) => u.menu.setFinished?.(on),
    setSlap: (down) => u.hud.setSlap?.(down),
  };
}

/** `some`, with whatever it lacks taken from `rest`. */
function fill<T extends object>(some: Partial<T> | undefined, rest: T): T {
  if (!some) return { ...rest };
  const out = {} as Record<string, unknown>;
  for (const [k, f] of Object.entries(rest)) {
    const own = (some as Record<string, unknown>)[k];
    out[k] = typeof own === 'function' ? (own as (...a: unknown[]) => unknown).bind(some) : f;
  }
  return out as T;
}
