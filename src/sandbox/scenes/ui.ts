/**
 * `?scene=ui`: the whole UI over the stand-in world, with fake data (workstream G).
 *
 *   screen=menu|challenges|settings|newplanet|credits|hud|pause|results|tutorial|rotate|loader
 *   insets=l,t,r,b | notch | island   simulated safe areas (CSS px), drawn as a notch and home bar
 *   notch=left|right|none             which side the simulated notch is drawn on (default left)
 *   mode=free|challenge               what the HUD's top centre shows (default free)
 *   t=<seconds>                       freeze the fake game at this moment (repeatable screenshots)
 *   medal=gold|silver|bronze|none     the results screen's medal
 *   progress=demo|none                seed fake progress into empty storage (default demo)
 *   unlock=all                        every challenge open
 *   backdrop=none                     no 3D world behind the UI (fast interaction checks: software
 *                                     WebGL is by far the slowest part of a harness run)
 *
 * Menus sit over the planet seen from orbit, slowly turning; the HUD, pause, results and tutorial
 * over a fake swing down an avenue. An InputController on the container (with the UI's
 * `isUiTarget` as its ignore option) counts hand presses, so the harness can check that UI never
 * presses a hand and the play area always does.
 *
 * Hooks: `state()`, `show(screen)`, `results(medal)`, `seek(t)`, `tutorialStart()`, `info(patch)` (merge
 * into the HUD data: progress, stats, rings; a `target` in it pins the objective arrow there), `event(e)`
 * (a game event to the UI, e.g. `{ type: 'ringMissed', index: 2, penalty: 3 }`).
 */
import * as THREE from 'three';
import type { SandboxContext } from '../context';
import { StandInLights } from '../../render/litMaterial';
import { buildPlaceholderWorld, groundPoint } from '../../world/placeholder';
import { InputController } from '../../input';
import { createUI, standardTutorial, type ScreenName, type UI } from '../../ui';
import { browserStore, STORAGE_KEYS, saveProgress } from '../../ui/storage';
import { fakeMap } from '../../ui/dev/fakeMap';
import { FakeCamera } from '../../ui/dev/fakePhoto';
import { fakeAlbum } from '../../ui/dev/fakeStickers';
import { FAKE_CHALLENGES, FakeGame, fakeDaily, fakeGarage, fakeProgress } from '../../ui/dev/fake';
import { Workbench, backdropFor } from '../../ui/dev/workbench';
import { parseInsets } from '../../ui/safeArea';
import type { GameEvent, Medal, Settings } from '../../contracts/game';

type SandboxScreen = ScreenName | 'hud' | 'tutorial' | 'rotate' | 'loader';
const ORBIT_SCREENS = new Set<SandboxScreen>(['menu', 'challenges', 'settings', 'newplanet', 'credits', 'loader', 'rotate', 'none']);

export default function uiScene(ctx: SandboxContext): void {
  const params = ctx.params;
  const screen = (params.get('show') ?? params.get('screen') ?? 'menu') as SandboxScreen;
  const kind = params.get('mode') === 'challenge' ? 'challenge' : 'free';
  const frozen = params.has('t') ? Number(params.get('t')) : null;

  // ---------------------------------------------------------------------------------------------
  // The backdrop: the stand-in planet, from orbit for the menus, along an avenue for play.

  const world = buildPlaceholderWorld(1);
  // A coarser ground sphere: plenty from orbit and along a street, and far cheaper in software GL.
  const ground = world.group.getObjectByName('placeholder-ground') as THREE.Mesh;
  ground.geometry.dispose();
  ground.geometry = new THREE.SphereGeometry(700, 192, 96);
  // A photograph of the real game, or nothing, instead of the stand-in world: far quicker to shoot.
  const photo = backdropFor(params, screen);
  if (params.get('backdrop') === 'none' || photo) {
    world.group.visible = false;
    ctx.renderer.setPixelRatio(0.25);
  }
  if (photo) {
    ctx.renderer.domElement.style.visibility = 'hidden';
    ctx.container.style.background = `center / cover no-repeat url(${photo})`;
  }
  ctx.scene.add(world.group);
  const lights = new StandInLights();
  ctx.scene.add(lights.group);

  const orbit = ORBIT_SCREENS.has(screen);
  const space = new THREE.Group();
  const glow = halo();
  if (orbit) {
    ctx.scene.background = new THREE.Color(0x060a1c);
    space.add(stars(), glow);
    ctx.scene.add(space);
  }
  ctx.camera.far = 30000;
  ctx.camera.updateProjectionMatrix();

  // The planet fills the space right of the menu column: its outline (about 760 m across from the
  // centre, buildings included) is sized to that space, then the view is shifted to centre it there.
  const frameOrbit = () => {
    const w = ctx.container.clientWidth;
    const hgt = ctx.container.clientHeight;
    const col = document.querySelector('.ps-menu__col')?.getBoundingClientRect();
    const left = col ? col.right + 16 : w * 0.45;
    const free = Math.max(160, w - left);
    const radiusPx = Math.min(hgt * 0.42, free * 0.44);
    const halfFov = THREE.MathUtils.degToRad(ctx.camera.fov / 2);
    const theta = Math.atan((radiusPx / (hgt / 2)) * Math.tan(halfFov));
    const distance = 760 / Math.sin(theta);
    // The glow hugs the ground sphere's outline, which lies this far out in the glow's plane.
    glow.scale.setScalar((2 * 1.03 * 700 * distance) / Math.sqrt(distance * distance - 700 * 700) / 0.66);
    const dir = new THREE.Vector3(0.78, 0.36, 0.52).normalize();
    ctx.camera.up.set(0, 1, 0);
    ctx.camera.position.copy(dir).multiplyScalar(distance);
    ctx.camera.lookAt(0, 0, 0);
    const centreX = left + free / 2;
    ctx.camera.setViewOffset(w, hgt, w / 2 - centreX, -0.02 * hgt, w, hgt);
    ctx.camera.updateProjectionMatrix();
  };
  let flyX = 1180;
  const frameStreet = () => {
    ctx.camera.clearViewOffset();
    const eye = groundPoint(flyX, 0, 30 + 5 * Math.sin(flyX * 0.02));
    const ahead = groundPoint(flyX + 90, 0, 16);
    ctx.lookAt(eye.toArray(), ahead.toArray(), eye.clone().normalize().toArray());
  };
  window.addEventListener('resize', () => (orbit ? frameOrbit() : frameStreet()));

  // ---------------------------------------------------------------------------------------------
  // The UI, with fake data, and the input it must keep from the hands.

  const store = browserStore();
  if (store && params.get('progress') !== 'none' && store.getItem(STORAGE_KEYS.progress) === null) saveProgress(store, fakeProgress());

  const insets = parseInsets(params.get('insets'));
  if (insets) drawDevice(ctx.container, insets, params.get('notch') ?? 'left');

  const log = {
    presses: { left: 0, right: 0 },
    gestures: 0,
    calls: [] as string[],
    seeds: [] as number[],
    settingsChanges: [] as string[],
    uiEvents: 0,
    /** The fake game's last few events, newest last. */
    gameEvents: [] as string[],
    rotate: false,
    tutorialDone: null as null | boolean,
  };
  const call = (name: string) => log.calls.push(name);
  const uiRoot = document.createElement('div');
  ctx.container.appendChild(uiRoot);
  const game = new FakeGame(screen === 'tutorial' ? 'input' : 'auto', kind);
  let paused = false;

  const camera = new FakeCamera(() => ui, ctx.container, photo);
  const ui: UI = createUI(
    uiRoot,
    {
      onFirstGesture: () => log.gestures++,
      // The app's side of what outlasts a run, with nothing behind it.
      onGarageOpen: () => ui.meta.garage(fakeGarage()),
      onGarageClose: () => call('garageClose'),
      onAlbumOpen: () => ui.meta.album(fakeAlbum()),
      onAlbumClose: () => call('albumClose'),
      onPhotoOpen: () => camera.open(),
      onPhotoClose: () => call('photoClose'),
      onPhotoChange: (patch) => camera.change(patch),
      onPhotoMove: (dx, dy, pan, zoom) => camera.move(dx, dy, pan, zoom),
      onPhotoTake: () => camera.take(),
      onMapOpen: () => ui.meta.map(fakeMap()),
      onMapClose: () => call('mapClose'),
      onMapGo: (pin) => {
        call(`go:${pin.id}`);
        ui.meta.map(null);
        ui.show('play');
      },
      onPreview: (slot, id) => call(`preview:${slot}:${id}`),
      onEquip: (slot, id) => call(`equip:${slot}:${id}`),
      onBuy: (slot, id) => {
        call(`buy:${slot}:${id}`);
        return true;
      },
      onPlay: () => {
        call('play');
        paused = false;
      },
      onChallenge: (id) => {
        call(`challenge:${id}`);
        paused = false;
      },
      onNewPlanet: (seed) => {
        call('newPlanet');
        log.seeds.push(seed);
      },
      onSettingsChange: (_s: Readonly<Settings>, key) => log.settingsChanges.push(key),
      onPause: () => {
        call('pause');
        paused = true;
      },
      onResume: () => {
        call('resume');
        paused = false;
      },
      onRestart: () => {
        call('restart');
        paused = false;
      },
      onNotNow: () => {
        call('notNow');
        paused = false;
      },
      onQuit: () => call('quit'),
      onReplayTutorial: () => call('replayTutorial'),
      onResetProgress: () => call('resetProgress'),
      onTutorialDone: (skipped) => {
        call('tutorialDone');
        log.tutorialDone = skipped;
      },
      onRotate: (blocked) => {
        call(`rotate:${blocked}`);
        log.rotate = blocked;
      },
      onEvent: () => log.uiEvents++,
    },
    { challenges: [fakeDaily(), ...FAKE_CHALLENGES], seed: 1, version: '0.1.0' },
  );
  const input = new InputController(ctx.container, { ignore: (t) => ui.isUiTarget(t) });
  const bench = new Workbench(ui, params, camera);
  const scheme = params.get('controls') === 'hands' ? 'hands' : 'stick';
  input.setScheme(scheme);
  ui.hud.setControls(scheme);
  // Pictures show the thumbs' controls unless asked, whatever the browser says it has.
  ui.hud.setInput((params.get('input') ?? 'touch') as 'touch' | 'keys' | 'pad');

  const resultsFor = (medal: Medal | 'none', daily = false) => {
    const c = daily ? { ...fakeDaily(), medalTimes: FAKE_CHALLENGES[1].medalTimes } : FAKE_CHALLENGES[1];
    const time = medal === 'none' ? 92.31 : medal === 'bronze' ? 81.06 : medal === 'silver' ? 63.18 : 52.74;
    return { challenge: c, time, medal: medal === 'none' ? null : medal, best: Math.min(time, 63.4), newBest: time < 63.4, next: daily ? null : FAKE_CHALLENGES[2] };
  };

  const open = (s: SandboxScreen | string, o: Record<string, unknown> = {}) => {
    if (bench.show(s, o)) return;
    switch (s) {
      case 'hud':
        ui.show('play');
        break;
      case 'tutorial':
        // The tutorial runs on live touch, not on the HUD's script.
        game.setMode('input');
        paused = false;
        ui.show('play');
        ui.tutorial.start(standardTutorial({ snapshot: () => game.snapshot, held: (hand) => input.isDown(hand) }));
        break;
      case 'loader':
        ui.show('menu');
        ui.loader.show('Raising the city');
        ui.loader.progress(0.62, 'Raising the city');
        break;
      case 'rotate':
        ui.show('menu');
        break;
      case 'pause':
        ui.show('play');
        if (kind === 'challenge' || o.restart) ui.pause.open({ restart: true, subtitle: 'Midtown Weave' });
        else if (o.mission) ui.pause.open({ mission: true, objective: 'High five Pip' });
        else ui.pause.open({ restart: false, subtitle: 'Free Swing · 23 of 150 sparks' });
        paused = true;
        break;
      case 'results':
        ui.show('play');
        ui.results.open(resultsFor(((o.medal ?? params.get('medal')) as Medal | 'none' | null) ?? 'gold', Boolean(o.daily)));
        paused = true;
        break;
      default:
        ui.show(s as ScreenName);
    }
  };

  const w = () => ctx.container.clientWidth;
  const hgt = () => ctx.container.clientHeight;
  if (frozen !== null) game.seek(frozen, w(), hgt());

  ctx.onFrame((dt) => {
    const frame = input.poll();
    for (const e of frame.events) if (e.kind === 'press') log.presses[e.hand]++;
    if (frame.pause && ui.screen === 'play') {
      ui.pause.open();
      paused = true;
    }
    const running = !paused && !ui.rotate.blocked && ui.screen === 'play' && frozen === null;
    if (running) game.update(dt, frame, w(), hgt());
    else game.events.length = 0;
    for (const e of game.events) {
      ui.onEvent(e);
      log.gameEvents.push('hand' in e ? `${e.type}:${e.hand}` : e.type);
      if (log.gameEvents.length > 16) log.gameEvents.shift();
    }
    if (bench.still) return;
    ui.update(running ? dt : 0, game.snapshot, game.info);
    bench.tick();
    if (ui.hud.visible) {
      ui.hud.setStick(input.stickView, frame.action.down || bench.hold.hand);
      ui.hud.setSlap(frame.slap.down || bench.hold.slap);
    }

    if (orbit) {
      world.group.rotation.y += dt * 0.05;
    } else if (running) {
      flyX += dt * game.snapshot.speed;
      frameStreet();
    }
  });

  ctx.hook('state', () => ({
    screen: ui.screen,
    hudVisible: ui.hud.visible,
    paused,
    blocked: ui.rotate.blocked,
    gameTime: game.time,
    mode: game.snapshot.mode,
    tutorial: { active: ui.tutorial.active, step: ui.tutorial.step, phase: ui.tutorial.phase },
    settings: { ...ui.settings.get() },
    progress: structuredClone(ui.progress.get()),
    ...log,
    presses: { ...log.presses },
    calls: [...log.calls],
    gameEvents: [...log.gameEvents],
  }));
  ctx.hook('show', (s: string, o?: Record<string, unknown>) => open(s, o));
  ctx.hook('results', (medal: Medal | 'none') => ui.results.open(resultsFor(medal)));
  ctx.hook('seek', (t: number) => game.seek(t, w(), hgt()));
  ctx.hook('tutorialStart', () => open('tutorial'));
  ctx.hook('info', (patch: Partial<Record<string, unknown>>) => {
    const info = game.info as unknown as Record<string, unknown>;
    for (const [k, v] of Object.entries(patch)) {
      if (v && typeof v === 'object' && info[k] && typeof info[k] === 'object') Object.assign(info[k] as object, v);
      else info[k] = v;
    }
    if (patch.target) game.pinTarget = true;
    ui.update(0, game.snapshot, game.info);
  });
  ctx.hook('event', (e: GameEvent) => ui.onEvent(e));
  ctx.hook('hold', (hand: boolean, slap: boolean) => Object.assign(bench.hold, { hand, slap }));
  ctx.hook('stick', (x: number, y: number) => input.holdStick(x, y));

  open(screen, Object.fromEntries(params));
  if (orbit) frameOrbit();
  else frameStreet();
  // Let the first screen finish fading in before the harness looks.
  requestAnimationFrame(() => setTimeout(() => ctx.ready({ screen, insets: insets ?? 'device' }), 450));
}

/** A starfield far beyond the planet. */
function stars(): THREE.Points {
  const n = 1400;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  let s = 12345;
  const rnd = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);
  for (let i = 0; i < n; i++) {
    const u = rnd() * 2 - 1;
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    pos.set([Math.cos(a) * r * 12000, u * 12000, Math.sin(a) * r * 12000], i * 3);
    const b = 0.35 + 0.65 * rnd() ** 3;
    const warm = rnd();
    col.set([b * (warm > 0.8 ? 1 : 0.85), b * 0.9, b * (warm < 0.2 ? 0.75 : 1)], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false });
  return new THREE.Points(g, m);
}

/** A soft blue glow round the planet, standing in for the real atmosphere. */
function halo(): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, 'rgba(120,180,255,0.0)');
  grad.addColorStop(0.6, 'rgba(120,180,255,0.0)');
  grad.addColorStop(0.66, 'rgba(140,195,255,0.65)');
  grad.addColorStop(0.74, 'rgba(90,150,255,0.22)');
  grad.addColorStop(1, 'rgba(60,120,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
  sprite.renderOrder = -1;
  return sprite;
}

/** Draw a simulated notch and home indicator, so screenshots show what the safe areas avoid. */
function drawDevice(container: HTMLElement, insets: { left: number; right: number; bottom: number }, side: string): void {
  const layer = document.createElement('div');
  layer.style.cssText = 'position:absolute;inset:0;z-index:100;pointer-events:none';
  const notchSide = side === 'right' ? 'right' : side === 'none' ? null : 'left';
  const width = notchSide === 'right' ? insets.right : insets.left;
  if (notchSide && width > 0) {
    const notch = document.createElement('div');
    notch.style.cssText = `position:absolute;top:50%;${notchSide}:0;width:${Math.round(width * 0.66)}px;height:${Math.min(210, innerHeight * 0.5)}px;transform:translateY(-50%);background:#000;border-radius:${notchSide === 'left' ? '0 22px 22px 0' : '22px 0 0 22px'}`;
    layer.append(notch);
  }
  if (insets.bottom > 0) {
    const bar = document.createElement('div');
    bar.style.cssText = `position:absolute;left:50%;bottom:${Math.round(insets.bottom * 0.38)}px;width:140px;height:5px;margin-left:-70px;border-radius:3px;background:rgba(255,255,255,0.85)`;
    layer.append(bar);
  }
  container.append(layer);
}
