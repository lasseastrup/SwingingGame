/**
 * `?scene=studio`: the commercial's set and the garage (src/studio/).
 *
 *   set=advert|garage   which one
 *   shot=<name>         one framing, held (see the set's `shots`)
 *   play=1              the commercial with the story's own timing, over and over
 *   loadout=paint:cherry,hat:cat,…   what the car wears
 *   pixels=0.8          the most pixels a frame may have (millions), mirror=0.5, samples=4
 *
 * Without `shot` or `play` the framings follow one another. The harness takes stills of it with
 * tools/scripts/studio.mjs, which calls `take(spec)`: a spec is a list of steps, and each step may
 * call a shot, cues and dials, direct the car, and wait.
 */
import type { SandboxContext } from '../context';
import type { FaceMood, HeroGesture } from '../../contracts/story';
import { newHeroActing } from '../../character/acting';
import { createCarView } from '../../character/carView';
import { createStudio, type SetName } from '../../studio/studio';
import { parseLoadout } from './car';

export interface Step {
  shot?: string;
  /** The move takes so long (s); 0 cuts. */
  seconds?: number;
  cue?: string;
  set?: Record<string, number>;
  arms?: number;
  leftGone?: boolean;
  rightGone?: boolean;
  gesture?: HeroGesture | null;
  length?: number;
  mood?: FaceMood;
  wear?: string;
  /** Then this many seconds go by. */
  wait?: number;
}

/** The advert as src/story/advert.ts plays it, lines and all taking about as long as they do. */
const ADVERT: readonly Step[] = [
  { shot: 'silhouette', arms: 0, wait: 4.1 },
  { cue: 'sweep', wait: 2.8 },
  { shot: 'wheel', wait: 1.5 },
  { shot: 'roofline', wait: 1.25 },
  { shot: 'headlight', wait: 2.6 },
  { shot: 'badge', wait: 2.9 },
  { shot: 'hero', wait: 3.4 },
  { cue: 'flicker', shot: 'wide', seconds: 0.9, wait: 5.5 },
  { cue: 'moonbeam', shot: 'door', seconds: 0.5, wait: 1.25 },
  { arms: 1, rightGone: true, mood: 'surprised', gesture: 'offer', length: 0, wait: 4.6 },
  { shot: 'hero', wait: 3 },
  { gesture: 'wave', length: 1.6, mood: 'happy', wait: 1.9 },
  { rightGone: false, wait: 2.3 },
  { shot: 'director', wait: 2.4 },
  { shot: 'hands', mood: 'joy', gesture: 'inspect', length: 1.8, wait: 3.2 },
  { shot: 'wide', gesture: 'knock', length: 1.3, wait: 1.9 },
  { cue: 'collapse', mood: 'worried', wait: 2.6 },
  { shot: 'finale', seconds: 0.7, wait: 2.4 },
  { mood: 'surprised', wait: 1.4 },
];

export default function studio(ctx: SandboxContext): void {
  const p = ctx.params;
  window.addEventListener('error', (e) => console.error((e.error as Error)?.stack ?? e.message));
  const hero = createCarView({ seed: 5 });
  ctx.scene.add(hero.root);
  hero.applyLoadout(parseLoadout(p.get('loadout')));
  const { renderer } = ctx;
  const show = createStudio(renderer, hero, {
    maxPixels: Number(p.get('pixels') ?? 1.2) * 1e6,
    samples: Number(p.get('samples') ?? 4),
    mirror: Number(p.get('mirror') ?? 0.5),
  });
  const acting = newHeroActing();
  const set = (p.get('set') ?? 'advert') as SetName;

  const again = (): void => {
    show.leave();
    Object.assign(acting, newHeroActing(), { arms: set === 'advert' ? 0 : 1 });
    show.enter(set);
  };
  const tell = (s: Step): void => {
    if (s.arms !== undefined) acting.arms = s.arms;
    if (s.leftGone !== undefined) acting.leftGone = s.leftGone;
    if (s.rightGone !== undefined) acting.rightGone = s.rightGone;
    if (s.gesture !== undefined) {
      acting.gesture = s.gesture;
      acting.gestureTime = 0;
      acting.gestureLength = s.length ?? 0;
    }
    if (s.mood) acting.mood = s.mood;
    if (s.wear) hero.applyLoadout(parseLoadout(s.wear));
    if (s.cue) show.cue(s.cue);
    if (s.shot) show.shot(s.shot, s.seconds ?? 0);
    for (const [k, v] of Object.entries(s.set ?? {})) show.set(k, v);
  };
  const advance = (dt: number): void => {
    acting.gestureTime += dt;
    if (acting.gesture && acting.gestureLength > 0 && acting.gestureTime > acting.gestureLength) acting.gesture = null;
    if (set === 'advert') hero.act(acting);
    show.update(dt);
  };
  const run = (steps: readonly Step[]): void => {
    for (const s of steps) {
      tell(s);
      for (let t = s.wait ?? 0; t > 1e-6; t -= 1 / 60) advance(Math.min(t, 1 / 60));
    }
  };

  again();
  const names = Object.keys((show as unknown as { stage: { shots: object } }).stage.shots);
  let held = false;
  if (p.get('shot')) {
    run([{ shot: p.get('shot')!, wait: Number(p.get('t') ?? 1) }]);
    held = p.get('hold') === '1';
  }
  let script = p.get('play') === '1' ? [...ADVERT] : [];
  let left = 0;
  let n = 0;
  ctx.onFrame((dt) => {
    if (held) return;
    advance(dt);
    if (p.get('shot')) return;
    left -= dt;
    if (left > 0) return;
    if (p.get('play') === '1') {
      if (!script.length) {
        again();
        script = [...ADVERT];
      }
      const s = script.shift()!;
      tell(s);
      left = s.wait ?? 0;
    } else {
      show.shot(names[n++ % names.length]);
      left = 3;
    }
  });
  ctx.setRender(() => {
    if (!held) show.render(renderer);
  });
  window.addEventListener('resize', () => show.resize(ctx.container.clientWidth, ctx.container.clientHeight, renderer.getPixelRatio()));

  /** For the harness: play these steps from the top (or go on from where it stands), draw one frame. */
  ctx.hook('take', (spec: { steps?: Step[]; until?: number; go?: boolean }) => {
    held = true;
    if (!spec.go) again();
    if (spec.until !== undefined) {
      // So many seconds into the commercial.
      let t = spec.until;
      for (const s of ADVERT) {
        const w = Math.min(t, s.wait ?? 0);
        run([{ ...s, wait: w }]);
        t -= w;
        if (t <= 0) break;
      }
    }
    run(spec.steps ?? []);
    renderer.info.autoReset = false;
    renderer.info.reset();
    show.render(renderer);
    renderer.info.autoReset = true;
    renderer.getContext().finish();
    return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, programs: renderer.info.programs?.length };
  });
  Object.assign(ctx.hooks, { studio: show, hero, acting });
  ctx.ready({ shots: names.join(' ') });
}
