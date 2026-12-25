/**
 * Whether there is a graphics card to draw with (docs/DESIGN.md §15.8).
 *
 * A browser may take it away from a page at any moment: a phone that has run out of memory, a laptop that
 * wakes up, a driver that fell over a shader. Mostly it is back a second later, with nothing left of all
 * that was on it. But Chrome takes a page that has lost it twice within two minutes for the cause, and
 * gives that page none any more: not on this canvas, not on another, and not when the page loads itself
 * afresh. (All of it measured, by killing the browser's graphics process.) Two things help. The browser's
 * own reload button does, at once. And so does waiting: after two minutes a page loaded afresh gets one,
 * though the canvas that lost it never does.
 *
 *   there     there is one
 *   away      it is gone, and ought to be back in a moment
 *   refused   this page gets none: nothing to do in here but wait
 *   offered   a page loaded now would have one again
 */
export type PictureState = 'there' | 'away' | 'refused' | 'offered';

/** Why there is none: `blocked`, a page that is kept from it for two minutes; `off`, a browser that has none to give. */
export type Refusal = 'blocked' | 'off';

export interface PictureNews {
  /** It is gone. `seen`: somebody was looking. (Phones take it from pages in the background: nobody did anything wrong.) */
  lost?(seen: boolean): void;
  /** It is back, and knows nothing any more. */
  back?(): void;
  /** This page gets none; told once a second for as long as that is so, with the seconds since it went. */
  refused(why: Refusal, waited: number): void;
  offered(): void;
}

/** The page and its browser, or a test's stand-in for them. */
export interface PictureEnv {
  /** A clock (ms). */
  now(): number;
  /** Calls `f` every second until the function it returns is called. */
  everySecond(f: () => void): () => void;
  /** For how long the page has been in front of somebody (ms); 0 while it is hidden. */
  shown(): number;
  /** Would a page loaded now have a graphics card? null: yes; or else what the browser says to it. */
  ask(): string | null;
}

/** A page that was in front of somebody for this long (ms) when it lost the picture lost it by what it did. */
const SEEN = 3000;
/** Chrome gives it back after a second, or never. Whoever takes longer than this (s) has forgotten about it. */
const GIVEN_UP = 8;
/** When it is first asked whether this page is blocked (s): by then the graphics process is running again. */
const ASK_FIRST = 2;
/** And how often it is asked for a new one after that (s): each time it makes one, if there is one to be had. */
const ASK_EVERY = 3;

export class PictureWatch {
  state: PictureState = 'there';
  /** How often it has gone since the page was loaded. */
  losses = 0;
  /** Since when there is none (ms), and for how many seconds somebody has been looking at that. */
  private since = 0;
  private patience = 0;
  private why: Refusal = 'off';
  private stop: (() => void) | null = null;

  /** @param canvas the game's; whoever is to hear of it before this one (three.js) has to listen to it already. */
  constructor(
    canvas: Pick<HTMLCanvasElement, 'addEventListener'> | null,
    private readonly news: PictureNews,
    private readonly env: PictureEnv = pageEnv(),
  ) {
    canvas?.addEventListener('webglcontextlost', (e) => {
      // Without this the browser would take it that nobody wants it back.
      e.preventDefault();
      this.losses++;
      this.state = 'away';
      this.wait();
      this.news.lost?.(this.env.shown() > SEEN);
    });
    canvas?.addEventListener('webglcontextrestored', () => {
      this.state = 'there';
      this.stop?.();
      this.stop = null;
      this.news.back?.();
    });
  }

  /** For a page that got none to begin with, and has been told why. `since`: when it went (ms), if the page before this one knew. */
  refuse(reason: string, since = this.env.now()): void {
    this.state = 'refused';
    this.why = refusalOf(reason);
    this.wait(since);
    this.news.refused(this.why, this.waited);
  }

  /** For how long there has been none (s). */
  private get waited(): number {
    return (this.env.now() - this.since) / 1000;
  }

  private wait(since = this.env.now()): void {
    this.since = since;
    this.patience = 0;
    this.stop ??= this.env.everySecond(() => this.tick());
  }

  private tick(): void {
    // (Nobody gives a graphics card to a page that is not to be seen, nor minds that it has none.)
    if (this.env.shown() <= 0 || this.state === 'offered') return;
    this.patience++;
    /** Not coming by itself any more: from now on a new one would do. */
    const late = this.patience - (this.state === 'away' ? GIVEN_UP : ASK_FIRST);
    if (this.patience === ASK_FIRST || (late >= 0 && late % ASK_EVERY === 0)) {
      const answer = this.env.ask();
      if (answer !== null) {
        this.why = refusalOf(answer);
        if (this.why === 'blocked' || late >= 0) this.state = 'refused';
      } else if (late >= 0) {
        // (Others get one, and this canvas does not: a page loaded afresh will.)
        this.state = 'offered';
        this.news.offered();
      }
    }
    if (this.state === 'refused') this.news.refused(this.why, this.waited);
  }
}

/** Chrome says "Web page caused context loss and was blocked"; everybody else, and Chrome for any other reason, something long. */
export function refusalOf(reason: string): Refusal {
  return /blocked/i.test(reason) ? 'blocked' : 'off';
}

/** Would a page loaded now have a graphics card (`PictureEnv.ask`)? Asked with a canvas of its own. */
export function askForPicture(): string | null {
  const canvas = document.createElement('canvas');
  let why = 'no WebGL 2';
  canvas.addEventListener('webglcontextcreationerror', (e) => {
    why = (e as WebGLContextEvent).statusMessage || why;
  });
  const gl = canvas.getContext('webgl2');
  if (!gl) return why;
  // A page may only have so many of them, and this one has done its work.
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return null;
}

/** What the graphics card calls itself. (To be asked while there is one.) */
export function cardOf(gl: Pick<WebGL2RenderingContext, 'getExtension' | 'getParameter' | 'RENDERER'>): string {
  const plain = String(gl.getParameter(gl.RENDERER) ?? '');
  // Some say it to anybody. Others only say whose WebGL it is, and have to be asked for the card.
  if (plain && !/^(webkit webgl|mozilla)$/i.test(plain)) return plain;
  const more = gl.getExtension('WEBGL_debug_renderer_info') as { UNMASKED_RENDERER_WEBGL: number } | null;
  return String((more && gl.getParameter(more.UNMASKED_RENDERER_WEBGL)) || plain || 'A graphics card without a name');
}

function pageEnv(): PictureEnv {
  let since = document.visibilityState === 'visible' ? performance.now() : null;
  document.addEventListener('visibilitychange', () => {
    since = document.visibilityState === 'visible' ? performance.now() : null;
  });
  return {
    now: () => Date.now(),
    everySecond: (f) => {
      const id = setInterval(f, 1000);
      return () => clearInterval(id);
    },
    // (Never 0 while it can be seen.)
    shown: () => (since === null ? 0 : performance.now() - since + 1),
    ask: askForPicture,
  };
}
