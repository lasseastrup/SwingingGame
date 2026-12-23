/**
 * `?scene=car`: the car (CAR WITH ARMS?). Three ways to look at it:
 *
 *   view=model         a closeup on a plain ground
 *     angle, elev, dist   where the camera stands: degrees round the car (0: in front, 90: its left),
 *                      degrees up, metres away; ly the height it looks at, fov
 *     turntable=1      orbit
 *     gesture=, mood=, carry=, trick=   have it act, over and over (`at=<s>` holds one moment)
 *     loadout=paint:cherry,hat:cat,…    what it wears (any slots of the catalogue)
 *     night=1          lights on, rain=0…1: beads on the paint, wipers going
 *
 *   view=sheet         a contact sheet, each row a strip of moments (or each cell an item):
 *     gesture=<ids|all>  mood=<ids|all>  trick=<ids|all>  carry=<ids|all>  fidget=<n,n|all>
 *     hold=<ids|all>   HandActing: a five held out, a slap, a grip
 *     scenario=<ids|all> strips of the synthetic simulation
 *     wear=<slot>[:id+id]  every item of a slot of the catalogue; the parameters of view=model say
 *                      what the car does meanwhile, follow=left|right looks at a hand
 *     frames=<n>       moments per strip (default 6); from=, to= the seconds they span
 *     views=front,behind,side,above   a row for each (default front)
 *     cols=<n>         strips side by side
 *
 *   state=<scenario>   the car driven by the synthetic snapshots on the stand-in city (default
 *                      `drifting`): every scenario of `?scene=character` (tour, idle, running,
 *                      swinging, double, slingshot, zipping, perched, airborne, diving, wallrun,
 *                      landing, rolling, stumbling, waterRun) plus `drifting`, with that scene's
 *                      cameras and hooks (cam=chase|side|front|back|orbit|top|up|wall, dist, t,
 *                      pause, fx=0, night=1, hud=0).
 */
import * as THREE from 'three';
import type { SandboxContext } from '../context';
import { StandInLights } from '../../render/litMaterial';
import { CAR } from '../../character/carModel';
import { type CarView, createCarView } from '../../character/carView';
import { Actor } from '../../character/actor';
import { MOODS } from '../../character/face';
import { GESTURE_SECONDS, HERO_GESTURES } from '../../character/gestures';
import type { CosmeticSlot, Loadout } from '../../contracts/cosmetics';
import { DEFAULT_LOADOUT } from '../../contracts/cosmetics';
import { type PlayerSnapshot, type TrickId, copyPlayerSnapshot, newPlayerSnapshot } from '../../contracts/game';
import type { CarryId, FaceMood, HeroActing, HeroGesture } from '../../contracts/story';
import { newHeroActing } from '../../character/acting';
import { buildPlaceholderWorld } from '../../world/placeholder';
import { CATALOGUE } from '../../meta/catalogue';
import { DEFAULT_BODY_RADIUS } from '../../character/carPose';
import { SCENARIO_NAMES, type ScenarioName, SyntheticSim } from '../../character/synthetic';
import { playback } from './character';

export default function car(ctx: SandboxContext): void {
  const p = ctx.params;
  window.addEventListener('error', (e) => console.error((e.error as Error)?.stack ?? e.message));
  if (p.get('view') === 'sheet') {
    sheet(ctx, p);
    return;
  }
  if (p.get('view') === 'model') {
    model(ctx, p);
    return;
  }
  const state = p.get('state') ?? 'drifting';
  const scenario = ((SCENARIO_NAMES as readonly string[]).includes(state) ? state : 'drifting') as ScenarioName;
  if (!p.has('cam')) p.set('cam', 'chase');
  if (!p.has('dist') && p.get('cam') === 'chase') p.set('dist', '7.5');
  playback(ctx, {
    scenario,
    car: true,
    hud: (v) => {
      const f = v.frame;
      return `throttle ${f.throttle.toFixed(2)}  steer ${f.steer.toFixed(2)}  drift ${f.drift.toFixed(2)} L${f.driftLevel}  boost ${f.boost.toFixed(2)}`;
    },
  });
}

const TRICKS: readonly TrickId[] = ['frontflip', 'backflip', 'rollLeft', 'rollRight', 'spinLeft', 'spinRight', 'jazz'];
const CARRIED: readonly CarryId[] = ['pizza', 'cat', 'hat', 'clamp', 'person', 'icecream', 'balloon', 'flag', 'box', 'sign', 'knitting', 'arm', 'flowers'];

export function parseLoadout(text: string | null): Loadout {
  const l = { ...DEFAULT_LOADOUT } as unknown as Record<string, string>;
  for (const part of (text ?? '').split(',')) {
    const [slot, id] = part.split(':');
    if (slot && id) l[slot] = id;
  }
  return l as unknown as Loadout;
}

/** Sun, sky and ground for looking at a car. */
export function stage(ctx: SandboxContext, night = false): THREE.Mesh {
  const lights = new StandInLights();
  lights.sun.intensity = (night ? 0.12 : 2.4) * Math.PI;
  lights.fill.intensity = (night ? 0.12 : 0.62) * Math.PI;
  lights.fill.color.set(night ? 0x8fa4ff : 0xdfe9ff);
  const p = ctx.params;
  lights.setSun(new THREE.Vector3(Number(p.get('sx') ?? 0.55), Number(p.get('sy') ?? 0.8), Number(p.get('sz') ?? 0.35)));
  ctx.renderer.toneMappingExposure = Number(p.get('exposure') ?? 0.62);
  ctx.scene.add(lights.group);
  ctx.scene.background = new THREE.Color(night ? 0x0c1226 : 0x9cc0e6);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(60, 64).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: night ? 0x34343c : 0x77736c }));
  ctx.scene.add(ground);
  return ground;
}

/** A snapshot of the car standing at the origin, facing +z. */
export function standing(height: number): PlayerSnapshot {
  const s = newPlayerSnapshot();
  s.mode = 'running';
  s.supported = true;
  s.position = { x: 0, y: height, z: 0 };
  s.up = { x: 0, y: 1, z: 0 };
  s.contactNormal = { x: 0, y: 1, z: 0 };
  s.heading = { x: 0, y: 0, z: 1 };
  return s;
}

/** Camera stands: degrees round the car, degrees up, metres away, the height looked at. */
const VIEWS: Record<string, [number, number, number, number]> = {
  front: [28, 9, 6.4, 1.0],
  behind: [180, 24, 6.6, 1.05],
  side: [90, 6, 6.4, 1.0],
  above: [200, 58, 6.4, 0.8],
  close: [0, 4, 3.2, 0.72],
  rear: [200, 24, 3.4, 0.72],
};

function place(camera: THREE.PerspectiveCamera, view: readonly [number, number, number, number], about?: THREE.Vector3): void {
  const a = (view[0] * Math.PI) / 180;
  const e = (view[1] * Math.PI) / 180;
  const x = about?.x ?? 0;
  const y = (about?.y ?? 0) + view[3];
  const z = about?.z ?? 0;
  camera.position.set(x + Math.sin(a) * Math.cos(e) * view[2], y + Math.sin(e) * view[2], z + Math.cos(a) * Math.cos(e) * view[2]);
  camera.lookAt(x, y, z);
}

/** Put what the parameters ask for into the acting. */
function direct(p: URLSearchParams, a: HeroActing): void {
  a.gesture = (p.get('gesture') as HeroGesture | null) ?? null;
  a.mood = (p.get('mood') as FaceMood | null) ?? 'neutral';
  a.carry.item = (p.get('carry') as CarryId | null) ?? null;
  a.carry.roof = p.get('roof') === '1';
  a.carry.count = Number(p.get('count') ?? 1);
  a.carry.leanX = Number(p.get('leanx') ?? 0);
  a.carry.leanZ = Number(p.get('leanz') ?? 0);
  a.arms = Number(p.get('arms') ?? 1);
  a.leftGone = p.get('gone') === 'left' || p.get('gone') === 'both';
  a.rightGone = p.get('gone') === 'right' || p.get('gone') === 'both';
  a.disguise = p.get('disguise') === '1';
}

/** The car standing on a plain ground at the origin, facing +z: the real view, idling or acting. */
function model(ctx: SandboxContext, p: URLSearchParams): void {
  const night = p.get('night') === '1';
  stage(ctx, night);
  const car = createCarView({ fine: p.get('fine') === '1' });
  ctx.scene.add(car.root);
  if (night) car.setNightGlow(1);
  car.setRain(Number(p.get('rain') ?? 0));
  car.applyLoadout(parseLoadout(p.get('loadout')));
  const snap = standing(car.standHeight);
  const acting = newHeroActing();
  direct(p, acting);
  const trick = p.get('trick') as TrickId | null;
  const length = acting.gesture ? GESTURE_SECONDS[acting.gesture] : trick ? 0.9 : 2;
  let t = 0;
  const step = (dt: number): void => {
    t += dt;
    snap.time += dt;
    const u = t % (length + 0.8);
    acting.gestureTime = u;
    acting.gestureLength = length;
    const id = (p.get('gesture') as HeroGesture | null) ?? null;
    acting.gesture = u < length ? id : null;
    if (trick) {
      snap.trick.id = u < length ? trick : null;
      snap.trick.angle = u < length ? (u / length) * Math.PI * 2 : 0;
    }
    car.act(acting);
    car.update(snap, snap, 1, dt);
  };
  const view: [number, number, number, number] = [Number(p.get('angle') ?? 35), Number(p.get('elev') ?? 14), Number(p.get('dist') ?? 5.2), Number(p.get('ly') ?? CAR.centreY)];
  const turn = p.get('turntable') === '1';
  ctx.camera.fov = Number(p.get('fov') ?? 40);
  ctx.camera.near = 0.05;
  ctx.camera.updateProjectionMatrix();
  const at = p.get('at');
  const settle = at === null ? 1 / 60 : Number(at);
  for (let k = 0; k < Math.max(1, Math.round(settle * 60)); k++) step(1 / 60);
  place(ctx.camera, view);
  ctx.onFrame((dt) => {
    if (at === null) step(dt);
    if (turn) view[0] += dt * 34;
    place(ctx.camera, view);
  });
  ctx.ready({ view: 'model', triangles: triangles(car) });
}

function triangles(car: CarView): number {
  let n = 0;
  car.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && mesh.visible) n += (mesh.geometry.index?.count ?? 0) / 3;
  });
  return n;
}

// ---------------------------------------------------------------------------------------------
// Contact sheets

/** One strip: set up, then stepped from 0 to the end, a picture taken at each of `times`. */
interface Strip {
  label: string;
  times: number[];
  begin(): void;
  step(dt: number, t: number): void;
  /** What the camera follows (default the origin). */
  about?(): THREE.Vector3;
  loadout?: Loadout;
  /** On the stand-in planet instead of the flat ground. */
  planet?: boolean;
}

function sheet(ctx: SandboxContext, p: URLSearchParams): void {
  const night = p.get('night') === '1';
  const ground = stage(ctx, night);
  const wear = parseLoadout(p.get('loadout'));
  const fine = p.get('fine') === '1';
  let car = createCarView({ fine });
  const fresh = (l: Loadout = wear): void => {
    car.root.removeFromParent();
    car = createCarView({ fine });
    car.applyLoadout(l);
    if (night) car.setNightGlow(1);
    car.setRain(Number(p.get('rain') ?? 0));
    ctx.scene.add(car.root);
  };
  const snap = standing(car.standHeight);
  const acting = newHeroActing();
  const frames = Number(p.get('frames') ?? 6);
  const slotArg = p.get('wear');
  const pick = <T extends string>(key: string, all: readonly T[]): T[] => {
    // (With `wear` the other parameters say what it does while it wears it.)
    const v = slotArg ? null : p.get(key);
    return v === null ? [] : v === 'all' ? [...all] : (v.split(',') as T[]);
  };
  const span = (a: number, b: number): number[] => {
    const from = Number(p.get('from') ?? a);
    const to = Number(p.get('to') ?? b);
    return Array.from({ length: frames }, (_, i) => from + ((i + (p.has('from') ? 0 : 0.35)) / Math.max(1, frames - (p.has('from') ? 1 : 0))) * (to - from));
  };
  const reset = (): void => {
    direct(p, acting);
    acting.gesture = null;
    acting.mood = (p.get('withmood') as FaceMood | null) ?? 'neutral';
    acting.carry.item = null;
    acting.left.weight = acting.right.weight = 0;
    acting.looking = false;
    Object.assign(snap, standing(car.standHeight));
  };
  const strips: Strip[] = [];
  const follow = p.get('follow') as 'left' | 'right' | null;

  for (const id of pick('gesture', HERO_GESTURES)) {
    const len = Number(p.get('length') ?? GESTURE_SECONDS[id]);
    strips.push({
      label: id,
      times: span(0, len),
      begin: reset,
      step: (_dt, t) => {
        // It stands a moment first (time runs from −0.5).
        acting.gesture = t >= 0 && t < len ? id : null;
        acting.gestureTime = Math.max(0, t);
        acting.gestureLength = len;
        if (id === 'pullOff' && t >= len) {
          acting.carry.item = 'arm';
          acting.carry.hand = 'right';
          acting.leftGone = true;
        }
      },
    });
  }
  for (const id of pick('mood', Object.keys(MOODS) as FaceMood[])) {
    strips.push({ label: id, times: frames === 6 ? [0.9] : span(0, 2), begin: reset, step: () => void (acting.mood = id) });
  }
  for (const id of pick('carry', CARRIED)) {
    strips.push({
      label: id,
      times: frames === 6 ? [1.2] : span(0, 2),
      begin: reset,
      step: () => {
        acting.carry.item = id;
        acting.carry.hand = (p.get('hand') as 'left' | 'right' | null) ?? 'right';
        acting.carry.roof = p.get('roof') === '1';
        acting.carry.count = Number(p.get('count') ?? (id === 'pizza' ? 4 : 1));
      },
    });
  }
  for (const i of pick('fidget', Array.from({ length: Actor.fidgets }, (_, k) => String(k)))) {
    strips.push({
      label: `fidget ${i}`,
      times: span(0, 3.2),
      begin: reset,
      step: (_dt, t) => {
        car.actor.fixed = t >= 0 ? { index: Number(i), t } : null;
      },
    });
  }
  for (const id of pick('trick', TRICKS)) {
    const air = 2.4;
    strips.push({
      label: id,
      times: span(0, 1.5),
      begin: () => {
        reset();
        snap.mode = 'airborne';
        snap.supported = false;
        snap.contactNormal = { x: 0, y: 0, z: 0 };
      },
      step: (_dt, t) => {
        const u = Math.max(0, t);
        snap.position = { x: 0, y: car.standHeight + 1.2 + 2.2 * Math.sin((Math.PI * Math.min(u, air)) / air), z: 0 };
        snap.velocity = { x: 0, y: 3 * Math.cos((Math.PI * u) / air), z: 9 };
        const turn = u / 0.62;
        const bail = p.get('bail') === '1';
        const on = u > 0 && (bail ? turn < 0.55 : turn < 1);
        if (snap.trick.id && !on) {
          if (bail) {
            snap.mode = 'running';
            snap.contactNormal = { x: 0, y: 1, z: 0 };
            snap.velocity = { x: 0, y: 0, z: 0 };
            car.onEvent({ type: 'trickBail', trick: id });
          } else car.onEvent({ type: 'trickEnd', trick: id, turns: 1 });
        }
        if (bail && snap.mode === 'running') snap.position = { x: 0, y: car.standHeight, z: 0 };
        if (!snap.trick.id && on) car.onEvent({ type: 'trickStart', trick: id });
        snap.trick.id = on ? id : null;
        snap.trick.angle = on && id !== 'jazz' ? turn * Math.PI * 2 : 0;
      },
      about: () => new THREE.Vector3(0, snap.position.y - car.standHeight, 0),
    });
  }
  for (const id of pick('hold', ['five', 'slap', 'arm', 'grip'] as const)) {
    strips.push({
      label: id,
      times: span(0, 0.8),
      begin: () => {
        reset();
        snap.velocity = { x: 0, y: 0, z: id === 'arm' ? 14 : 0 };
      },
      step: (_dt, t) => {
        const h = acting.right;
        h.weight = t < 0 ? 0 : t < 0.5 ? Math.min(1, t / 0.05) : Math.max(0, 1 - (t - 0.5) / 0.25);
        h.shape = id === 'grip' ? 'grip' : id === 'arm' ? 'open' : 'flat';
        const back = id === 'five' ? -Math.max(0, t - 0.2) * 3 : 0;
        h.target = id === 'grip' ? { x: -0.6, y: 0.4, z: 2.2 } : { x: id === 'arm' ? -2.2 : -1.9, y: id === 'arm' ? 1.05 : 1.5, z: 0.6 + back };
        h.palm = id === 'five' ? { x: -1, y: 0, z: 0 } : id === 'slap' ? { x: 0, y: 0, z: 1 } : { x: 0, y: 0, z: 0 };
        if (id === 'arm') h.palm = { x: 0, y: 0, z: 1 };
        if (id === 'five' && t >= 0.2 && t < 0.2 + 1 / 60) car.onEvent({ type: 'highFive', hand: 'right', position: h.target, quality: 1, chain: 1 });
      },
    });
  }
  if (slotArg) {
    const [slot, ids] = slotArg.split(':') as [CosmeticSlot, string | undefined];
    for (const id of ids ? ids.split('+') : CATALOGUE.filter((i) => i.slot === slot).map((i) => i.id)) {
      strips.push({
        label: id,
        times: [Number(p.get('at') ?? 0.7)],
        begin: () => {
          reset();
          direct(p, acting);
        },
        step: (_dt, t) => {
          acting.gestureTime = Math.max(0, t);
          acting.gestureLength = acting.gesture ? GESTURE_SECONDS[acting.gesture] : 0;
        },
        about: follow ? () => car.palm(follow, new THREE.Vector3()) as THREE.Vector3 : undefined,
        loadout: { ...wear, [slot]: id } as Loadout,
      });
    }
  }
  const scenarios = pick('scenario', SCENARIO_NAMES);
  if (scenarios.length > 0) {
    const world = buildPlaceholderWorld(1);
    ctx.scene.add(world.group);
    const now = newPlayerSnapshot();
    for (const id of scenarios) {
      let sim = new SyntheticSim(world.query, id, { standHeight: car.standHeight, wallDistance: DEFAULT_BODY_RADIUS });
      let clock = 0;
      strips.push({
        label: id,
        planet: true,
        times: span(0, 4),
        begin: () => {
          reset();
          sim = new SyntheticSim(world.query, id, { standHeight: car.standHeight, wallDistance: DEFAULT_BODY_RADIUS });
          clock = 0;
          copyPlayerSnapshot(sim.snapshot, snap);
        },
        step: (dt) => {
          clock += dt;
          while (sim.time < clock) {
            sim.step();
            for (const e of sim.events) car.onEvent(e);
          }
          copyPlayerSnapshot(sim.snapshot, now);
          copyPlayerSnapshot(now, snap);
        },
        about: () => car.pose.carPos.clone(),
      });
    }
  }

  const views = (p.get('views') ?? 'front').split(',').map((v) => {
    const base = VIEWS[v] ?? VIEWS.front;
    return [Number(p.get('angle') ?? base[0]), Number(p.get('elev') ?? base[1]), Number(p.get('dist') ?? base[2]), Number(p.get('ly') ?? base[3])] as [number, number, number, number];
  });
  const per = Math.max(1, ...strips.map((s) => s.times.length));
  const cols = Number(p.get('cols') ?? (per === 1 ? Math.ceil(Math.sqrt(strips.length * 1.6)) : 1));
  const rows = Math.ceil(strips.length / cols);
  const cw = ctx.container.clientWidth / (cols * per);
  const ch = ctx.container.clientHeight / (rows * views.length);
  strips.forEach((s, i) => {
    const el = document.createElement('div');
    el.textContent = s.label;
    el.style.cssText = `position:absolute;left:${(i % cols) * per * cw + 5}px;top:${Math.floor(i / cols) * views.length * ch + 3}px;font:600 12px system-ui;color:#fff;text-shadow:0 1px 2px #000;pointer-events:none`;
    ctx.container.appendChild(el);
  });
  const cam = new THREE.PerspectiveCamera(Number(p.get('fov') ?? 36), cw / ch, 0.05, 4000);
  let drawn = false;
  const up = new THREE.Vector3();
  ctx.setRender((r, scene) => {
    // Everything is simulated and drawn once; the canvas keeps the picture.
    if (drawn) return;
    drawn = true;
    r.setScissorTest(true);
    strips.forEach((s, i) => {
      fresh(s.loadout ?? wear);
      s.begin();
      let t = s.planet ? 0 : -0.5;
      s.times.forEach((at, k) => {
        while (t < at - 1e-6) {
          const dt = Math.min(1 / 60, at - t);
          t += dt;
          snap.time += dt;
          s.step(dt, t);
          car.act(acting);
          car.update(snap, snap, 1, dt);
        }
        const about = s.about?.();
        ground.visible = !s.planet;
        views.forEach((view, v) => {
          const x = ((i % cols) * per + k) * cw;
          const y = ctx.container.clientHeight - (Math.floor(i / cols) * views.length + v + 1) * ch;
          r.setViewport(x, y, cw, ch);
          r.setScissor(x, y, cw - 1, ch - 1);
          if (!ground.visible) {
            // On the planet: stand relative to the car.
            up.copy(car.pose.up);
            const f = car.pose.forward;
            const l = car.pose.left;
            const a = (view[0] * Math.PI) / 180;
            const e = (view[1] * Math.PI) / 180;
            cam.up.copy(car.frame.up);
            cam.position.copy(about!).addScaledVector(up, view[3] + Math.sin(e) * view[2]).addScaledVector(f, Math.cos(a) * Math.cos(e) * view[2]).addScaledVector(l, Math.sin(a) * Math.cos(e) * view[2]);
            cam.lookAt(up.multiplyScalar(view[3]).add(about!));
          } else {
            cam.up.set(0, 1, 0);
            place(cam, view, about);
          }
          r.render(scene, cam);
        });
      });
      car.actor.fixed = null;
    });
    r.setScissorTest(false);
  });
  ctx.ready({ strips: strips.length, triangles: triangles(car) });
}
