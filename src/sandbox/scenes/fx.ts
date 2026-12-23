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
 *   show=burst     a contact sheet: each row a handful as it flies, next to a standing car
 *     kinds=<a+b|all>  any `BurstKind`, or an event: five/<quality>/<chain>, prop/<kind>, slap/<what>,
 *                      vehicle/<how>, cue/<cue>, bank/<multiplier>, land/<impact>, bail, fame, trick,
 *                      trail/<id> (driving off)
 *     times=, cols=, scale=, dist=, angle=, elev=, ly=, night=1
 *   reduceMotion=1 the reduce-motion versions
 *   lines=<0..1>   force the speed lines' intensity (to look at them at any speed)
 *
 * Accepts the character scene's camera options (cam, dist, t, pause, hud, fov).
 */
import * as THREE from 'three';
import type { SandboxContext } from '../context';
import { createCarView } from '../../character/carView';
import type { ScenarioName } from '../../character/synthetic';
import type { TrailId } from '../../contracts/cosmetics';
import { DEFAULT_LOADOUT } from '../../contracts/cosmetics';
import type { GameEvent } from '../../contracts/game';
import type { BurstKind } from '../../contracts/systems';
import { BURSTS } from '../../fx/bursts';
import { createEffectsView } from '../../fx/view';
import { stage, standing } from './car';
import { playback } from './character';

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
  if (show === 'burst') {
    bursts(ctx);
    return;
  }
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
        fxView.hoop(hero.bodyPoint(tmp), hero.frame.velDir, 1);
      }
    },
  });
}

/** What a word of `kinds=` stands for: an event, or null for a burst of that name. */
function eventOf(word: string, at: THREE.Vector3): GameEvent | null {
  const [what, a, b] = word.split('/');
  const position = { x: at.x, y: at.y, z: at.z };
  switch (what) {
    case 'five':
      return { type: 'highFive', hand: 'left', position, quality: Number(a ?? 0.9), chain: Number(b ?? 1) };
    case 'prop':
      return { type: 'propHit', prop: a, position, speed: 13, slapped: false } as GameEvent;
    case 'slap':
      return { type: 'slap', hand: 'left', hit: a ?? 'person', position } as GameEvent;
    case 'vehicle':
      return { type: 'vehicleHit', vehicle: 'sedan', how: a ?? 'bump', position, speed: 12 } as unknown as GameEvent;
    case 'cue':
      return { type: 'cue', cue: a, position } as GameEvent;
    case 'bank':
      return { type: 'chainBanked', fans: 300, links: 4, multiplier: Number(a ?? 4) };
    case 'land':
      return { type: 'landed', impact: Number(a ?? 14), surface: 'ground', roll: false };
    case 'bail':
      return { type: 'trickBail', trick: 'frontflip' };
    case 'fame':
      return { type: 'fame' } as GameEvent;
    case 'trick':
      return { type: 'trickTurn', trick: 'frontflip', turns: 1 };
    default:
      return null;
  }
}

function bursts(ctx: SandboxContext): void {
  const p = ctx.params;
  const night = p.get('night') === '1';
  stage(ctx, night);
  const arg = p.get('kinds') ?? 'all';
  const kinds = arg === 'all' ? Object.keys(BURSTS) : arg.split(/[ +]/);
  const times = (p.get('times') ?? '0.05,0.18,0.5,1.2').split(',').map(Number);
  const cols = Number(p.get('cols') ?? 2);
  const rows = Math.ceil(kinds.length / cols);
  const { clientWidth: w, clientHeight: h } = ctx.container;
  const cw = w / (cols * times.length);
  const ch = h / rows;
  const cam = new THREE.PerspectiveCamera(Number(p.get('fov') ?? 40), cw / ch, 0.05, 400);
  kinds.forEach((k, i) => {
    const el = document.createElement('div');
    el.textContent = k;
    el.style.cssText = `position:absolute;left:${(i % cols) * times.length * cw + 5}px;top:${Math.floor(i / cols) * ch + 3}px;font:600 12px system-ui;color:#fff;text-shadow:0 1px 2px #000;pointer-events:none`;
    ctx.container.appendChild(el);
  });
  // As in the game: drawn into linear light, and only then graded.
  const target = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 });
  const grade = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.ShaderMaterial({
      uniforms: { map: { value: target.texture } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'varying vec2 vUv; uniform sampler2D map; void main() { gl_FragColor = vec4(texture2D(map, vUv).rgb, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
      depthTest: false,
    }),
  );
  grade.frustumCulled = false;
  const flat = new THREE.Scene();
  flat.add(grade);
  const key = new THREE.Color(night ? 0x223355 : 0xffffff).multiplyScalar(night ? 1 : 2.2);
  const fill = new THREE.Color(0xdfe9ff).multiplyScalar(night ? 0.05 : 0.6);
  const toKey = new THREE.Vector3(0.55, 0.8, 0.35).normalize();
  const angle = (Number(p.get('angle') ?? 38) * Math.PI) / 180;
  const elev = (Number(p.get('elev') ?? 12) * Math.PI) / 180;
  const dist = Number(p.get('dist') ?? 6);
  const ly = Number(p.get('ly') ?? 0.9);
  let drawn = false;
  ctx.setRender((r, scene) => {
    // Everything is thrown and drawn once; the canvas keeps the picture.
    if (drawn) return;
    drawn = true;
    target.scissorTest = true;
    kinds.forEach((kind, i) => {
      const car = createCarView();
      const fxView = createEffectsView({ hero: car, seed: 11 });
      fxView.particles.onSet(key, fill, toKey);
      fxView.thrower.flat = true;
      scene.add(car.root, fxView.root);
      const [what, id] = kind.split('/');
      const drives = what === 'trail';
      fxView.applyLoadout({ ...DEFAULT_LOADOUT, trail: drives ? (id as TrailId) : 'none' });
      const snap = standing(car.standHeight);
      if (drives) snap.velocity = { x: 0, y: 0, z: 14 };
      let t = -0.3;
      let thrown = false;
      const at = new THREE.Vector3(...((p.get('at') ?? '1.15,1.35,0.6').split(',').map(Number) as [number, number, number]));
      const step = (dt: number): void => {
        t += dt;
        snap.time += dt;
        if (drives) snap.position = { x: 0, y: car.standHeight, z: 14 * t };
        car.update(snap, snap, 1, dt);
        if (t >= 0 && !thrown) {
          thrown = true;
          const e = eventOf(kind, at);
          if (e) fxView.onEvent(e);
          else if (kind in BURSTS) fxView.burst(kind as BurstKind, at, { x: 0, y: 1, z: 0 }, Number(p.get('scale') ?? 1));
        }
        fxView.update(snap, snap, 1, dt, cam);
      };
      times.forEach((stop, k) => {
        while (t < stop - 1e-6) step(Math.min(1 / 60, stop - t));
        const z = drives ? snap.position.z - 1.5 : 0;
        cam.position.set(Math.sin(angle) * Math.cos(elev) * dist, ly + Math.sin(elev) * dist, z + Math.cos(angle) * Math.cos(elev) * dist);
        cam.lookAt(drives ? 0 : 0.4, ly, z);
        cam.updateMatrixWorld();
        const x = ((i % cols) * times.length + k) * cw;
        const y = h - (Math.floor(i / cols) + 1) * ch;
        target.viewport.set(x, y, cw, ch);
        target.scissor.set(x, y, cw - 1, ch - 1);
        r.setRenderTarget(target);
        r.render(scene, cam);
      });
      scene.remove(car.root, fxView.root);
      fxView.dispose();
    });
    r.setRenderTarget(null);
    r.render(flat, cam);
  });
  ctx.ready({ kinds: kinds.length });
}
