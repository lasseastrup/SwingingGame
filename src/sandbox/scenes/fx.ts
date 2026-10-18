/**
 * `?scene=fx`: the effects (DESIGN §14) on the stand-in city, each in the situation that makes it,
 * round the car (`biped=1`: round the biped hero).
 *
 *   show=speed     a fast swing chain at flow level 3: speed lines, trail, motes (default)
 *   show=markers   standing in the avenue: the two anchor markers against sky and walls
 *   show=ring      perfect-release rings, one a second, round a swinging hero
 *   show=dust      hard landings, rolls and dust
 *   show=spray     running on water
 *   show=wall      a wall-run kicking dust off the facade
 *   show=sparks    lines landing (splats and sparks)
 *   show=drift     drifts: sparks in the mini-turbo's colours, tyre smoke, boost flames
 *   reduceMotion=1 the reduce-motion versions
 *   lines=<0..1>   force the speed lines' intensity (to look at them at any speed)
 *
 * Accepts the character scene's camera options (cam, dist, t, pause, hud, fov).
 */
import * as THREE from 'three';
import type { SandboxContext } from '../context';
import { playback } from './character';
import type { ScenarioName } from '../../character/synthetic';

const SHOWS: Record<string, { scenario: ScenarioName; flow?: 0 | 1 | 2 | 3; cam?: string }> = {
  speed: { scenario: 'diving', flow: 3, cam: 'chase' },
  markers: { scenario: 'idle', cam: 'targets' },
  ring: { scenario: 'swinging', flow: 2, cam: 'chase' },
  dust: { scenario: 'rolling', cam: 'side' },
  spray: { scenario: 'waterRun', cam: 'side' },
  wall: { scenario: 'wallrun', cam: 'chase' },
  sparks: { scenario: 'swinging', cam: 'chase' },
  drift: { scenario: 'drifting', cam: 'chase' },
};

export default function fx(ctx: SandboxContext): void {
  const show = ctx.params.get('show') ?? 'speed';
  const s = SHOWS[show] ?? SHOWS.speed;
  if (!ctx.params.has('cam') && s.cam) ctx.params.set('cam', s.cam);
  let timer = 0;
  const tmp = new THREE.Vector3();
  playback(ctx, {
    scenario: s.scenario,
    flowLevel: s.flow,
    car: ctx.params.get('biped') !== '1',
    onFrame: (fxView, hero, dt) => {
      if (fxView && ctx.params.has('lines')) fxView.speedLines.force = Number(ctx.params.get('lines'));
      if (!fxView || show !== 'ring') return;
      // A ring every second, as if every release were perfect.
      timer += dt;
      if (timer > 1) {
        timer = 0;
        fxView.glow.ring(hero.bodyPoint(tmp), hero.frame.velDir, 1);
      }
    },
  });
}
