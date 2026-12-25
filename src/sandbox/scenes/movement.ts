/**
 * `?scene=movement`: the movement simulation (workstream D) on the stand-in world. Touch the left
 * or right half of the screen (or hold ← / A and → / D) to fire that hand's line.
 *
 * A capsule stands in for the hero; the lines run from the hands to their tips; the cyan and
 * magenta markers are the left and right hands' anchors; the camera is the simulation's own rig.
 *
 * URL parameters: `?debug` opens a tuning panel bound to the live tuning table; `assist=relaxed|
 * standard|pro`; `bot=masher|skilled` lets a bot play; `seed=n` picks the stand-in world;
 * `start=x,z[,height[,headingDeg[,speed]]]` starts at a chart position instead of the roof.
 *
 * Harness hooks (`window.__sandbox`): `press(hand, timeMs?)`, `release(hand, timeMs?)`,
 * `advance(seconds)`, `assist(level)`, `snapshot()`, `bot(kind, seconds, seed?)`,
 * `spawn(x, z, height?, headingDeg?, speed?)`, `spawnRoof()`, `live(on)`.
 */
import * as THREE from 'three';
import type { SandboxContext } from '../context';
import type { AssistLevel, GameEvent, Hand, InputFrame, PlayerSnapshot } from '../../contracts/game';
import { newInputFrame } from '../../contracts/game';
import { InputController } from '../../input';
import { StandInLights, createLitMaterial } from '../../render/litMaterial';
import { buildPlaceholderWorld } from '../../world/placeholder';
import { chartToLocal, frameAt, newFrame } from '../../world/chart';
import {
  CameraRig,
  CITY_LOOP,
  MasherBot,
  SIM_DT,
  Simulation,
  SkilledBot,
  courseFromChart,
  type Bot,
} from '../../sim';

const LEFT_COLOR = 0x22e0ff;
const RIGHT_COLOR = 0xff3df0;
const SLING_COLOR = 0xffd23d;

export default function movement(ctx: SandboxContext): void {
  const params = ctx.params;
  const seed = Number(params.get('seed') ?? 1);
  const world = buildPlaceholderWorld(seed);
  ctx.scene.add(world.group);
  const lights = new StandInLights();
  ctx.scene.add(lights.group);

  const assist = (params.get('assist') ?? 'standard') as AssistLevel;
  const sim = new Simulation(world.query, { assist });
  const rig = new CameraRig(world.query);
  const course = courseFromChart('city loop', CITY_LOOP);

  // --- The stand-in hero, lines and markers ---------------------------------------------------
  const hero = new THREE.Group();
  const bodyMat = createLitMaterial({ color: 0xff7a5c, name: 'hero' });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.33, 1.0, 6, 12), bodyMat);
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.2), createLitMaterial({ color: 0x1b8f8f, name: 'visor' }));
  visor.position.set(0, 0.4, 0.26);
  const scarf = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.6, 8), createLitMaterial({ color: 0x1fb5a5, name: 'scarf' }));
  scarf.position.set(0, 0.2, -0.35);
  scarf.rotation.x = -Math.PI / 2;
  body.add(visor, scarf);
  hero.add(body);
  ctx.scene.add(hero);

  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.6, 20), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }));
  ctx.scene.add(shadow);

  const lineL = makeLine(LEFT_COLOR);
  const lineR = makeLine(RIGHT_COLOR);
  ctx.scene.add(lineL, lineR);

  const markerL = makeMarker(LEFT_COLOR);
  const markerR = makeMarker(RIGHT_COLOR);
  ctx.scene.add(markerL, markerR);

  // --- HUD ------------------------------------------------------------------------------------
  const hud = document.createElement('div');
  hud.style.cssText =
    'position:fixed;left:12px;bottom:30px;padding:5px 9px;font:11px/1.35 ui-monospace,Menlo,monospace;color:#f4f6ff;' +
    'background:rgba(10,14,30,0.55);border-radius:6px;white-space:pre;pointer-events:none;z-index:10';
  document.body.appendChild(hud);
  const hint = document.createElement('div');
  hint.style.cssText = 'position:fixed;left:0;right:0;bottom:8px;text-align:center;font:12px system-ui;color:#fff;opacity:0.75;pointer-events:none;text-shadow:0 1px 2px #000';
  hint.textContent = 'left half / ← A: left hand   ·   right half / → D: right hand';
  document.body.appendChild(hint);

  // --- Input: the real controller, plus hooks that push straight into the simulation ----------
  const input = new InputController(ctx.renderer.domElement, { ignore: (t) => t instanceof Element && t.closest('.lil-gui') !== null });
  const mapped: InputFrame = newInputFrame();
  let sceneMs = 0;
  let bot: Bot | null = null;
  const events: GameEvent[] = [];

  function startAt(x: number, z: number, height = 1, headingDeg = 0, speed = 0): void {
    const position = chartToLocal(x, height, z, new THREE.Vector3());
    const f = frameAt(x, z, newFrame());
    const h = new THREE.Vector3(f.east.x, f.east.y, f.east.z).multiplyScalar(Math.cos(headingDeg * THREE.MathUtils.DEG2RAD));
    h.addScaledVector(new THREE.Vector3(f.south.x, f.south.y, f.south.z), Math.sin(headingDeg * THREE.MathUtils.DEG2RAD));
    sim.spawn(position, h);
    if (speed > 0) {
      sim.player.standing = false;
      sim.player.v.x = h.x * speed;
      sim.player.v.y = h.y * speed;
      sim.player.v.z = h.z * speed;
    }
    sim.syncClock(sceneMs);
    rig.reset(sim.snapshot);
  }

  function startOnRoof(): void {
    sim.spawn(world.spawn.position, world.spawn.heading);
    sim.syncClock(sceneMs);
    rig.reset(sim.snapshot);
  }

  const start = params.get('start');
  if (start) {
    const [x, z, h, hd, v] = start.split(',').map(Number);
    startAt(x, z, h ?? 1, hd ?? 0, v ?? 0);
  } else startOnRoof();

  const botKind = params.get('bot');
  if (botKind === 'masher') bot = new MasherBot({ seed });
  else if (botKind === 'skilled') bot = new SkilledBot({ course });

  // --- Frame loop -----------------------------------------------------------------------------
  ctx.onFrame((dt) => {
    const now = performance.now();
    const frame = input.poll();
    sceneMs += dt * 1000;
    // Input times are on the performance.now() clock; the scene's clock is the sum of frame
    // durations (it pauses with the sandbox and steps with the harness). Map each event by how
    // long ago it happened.
    mapped.events.length = 0;
    for (const e of frame.events) mapped.events.push({ hand: e.hand, kind: e.kind, time: sceneMs - Math.max(0, now - e.time) });
    events.length = 0;
    if (bot) {
      for (const e of mapped.events) sim.pushInput(e);
      const steps = Math.min(30, Math.round(dt / SIM_DT));
      for (let i = 0; i < steps; i++) {
        bot.act(sim);
        sim.step();
      }
      for (const e of sim.events) events.push(e);
      sim.clearEvents();
      sim.syncClock(sceneMs);
      sim.alpha = 1;
    } else {
      sim.update(mapped, sceneMs);
      for (const e of sim.events) events.push(e);
    }
    draw(dt, sim.alpha);
  });

  function draw(dt: number, alpha: number): void {
    const prev = sim.previous;
    const cur = sim.snapshot;
    const pose = rig.update(dt, prev, cur, alpha, events);
    ctx.camera.position.set(pose.position.x, pose.position.y, pose.position.z);
    ctx.camera.up.set(pose.up.x, pose.up.y, pose.up.z);
    ctx.camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
    if (Math.abs(ctx.camera.fov - pose.fov) > 0.01) {
      ctx.camera.fov = pose.fov;
      ctx.camera.updateProjectionMatrix();
    }
    poseHero(prev, cur, alpha);
    updateLine(lineL, cur.left, 'left', cur);
    updateLine(lineR, cur.right, 'right', cur);
    updateMarker(markerL, cur.targetLeft.valid && !cur.left.active, cur.targetLeft.point);
    updateMarker(markerR, cur.targetRight.valid && !cur.right.active, cur.targetRight.point);
    hud.textContent = hudText(cur);
  }

  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const tmpUp = new THREE.Vector3();
  const tmpQ = new THREE.Quaternion();
  const basis = new THREE.Matrix4();

  function poseHero(prev: PlayerSnapshot, cur: PlayerSnapshot, alpha: number): void {
    hero.position.set(prev.position.x, prev.position.y, prev.position.z).lerp(tmpA.set(cur.position.x, cur.position.y, cur.position.z), alpha);
    tmpUp.copy(hero.position).normalize();
    // Hang along the line while swinging; otherwise stand along the local up.
    const axis = tmpB.copy(tmpUp);
    const ropes = [cur.left, cur.right].filter((r) => r.active && r.phase === 'attached');
    if (ropes.length) {
      axis.set(0, 0, 0);
      for (const r of ropes) axis.add(tmpA.set(r.anchor.x, r.anchor.y, r.anchor.z).sub(hero.position).normalize());
      axis.normalize();
      if (cur.mode === 'slingshot') axis.lerp(tmpUp, 0.5).normalize();
    } else if (cur.mode === 'diving') {
      axis.set(-cur.velocity.x, -cur.velocity.y, -cur.velocity.z).normalize();
    } else if (cur.mode === 'wallrun') {
      axis.copy(tmpUp).lerp(tmpA.set(cur.contactNormal.x, cur.contactNormal.y, cur.contactNormal.z), 0.6).normalize();
    }
    const fwd = tmpA.set(cur.heading.x, cur.heading.y, cur.heading.z);
    fwd.addScaledVector(axis, -fwd.dot(axis));
    if (fwd.lengthSq() < 1e-6) fwd.set(1, 0, 0).addScaledVector(axis, -axis.x);
    fwd.normalize();
    const side = new THREE.Vector3().crossVectors(axis, fwd).normalize();
    basis.makeBasis(side, axis, fwd);
    tmpQ.setFromRotationMatrix(basis);
    hero.quaternion.copy(tmpQ);
    const crouch = cur.mode === 'perched' || cur.mode === 'rolling' ? 0.7 : 1;
    body.scale.set(1, crouch, 1);
    const ground = world.query.groundAt(hero.position, { radius: 0, normal: { x: 0, y: 1, z: 0 }, water: false, surface: 'ground' });
    shadow.position.copy(tmpUp).multiplyScalar(ground.radius + 0.05);
    shadow.lookAt(tmpUp.clone().multiplyScalar(ground.radius + 10));
  }

  const handPos = new THREE.Vector3();
  function updateLine(line: THREE.Line, rope: PlayerSnapshot['left'], hand: Hand, cur: PlayerSnapshot): void {
    line.visible = rope.active;
    if (!rope.active) return;
    const up = tmpUp.set(cur.position.x, cur.position.y, cur.position.z).normalize();
    const left = tmpA.crossVectors(up, tmpB.set(cur.heading.x, cur.heading.y, cur.heading.z)).normalize();
    handPos.copy(hero.position).addScaledVector(left, hand === 'left' ? 0.3 : -0.3).addScaledVector(up, 0.45);
    const pos = line.geometry.getAttribute('position') as THREE.BufferAttribute;
    pos.setXYZ(0, handPos.x, handPos.y, handPos.z);
    pos.setXYZ(1, rope.tip.x, rope.tip.y, rope.tip.z);
    pos.needsUpdate = true;
    line.geometry.computeBoundingSphere();
    (line.material as THREE.LineBasicMaterial).color.setHex(rope.elastic ? SLING_COLOR : hand === 'left' ? LEFT_COLOR : RIGHT_COLOR);
  }

  function updateMarker(m: THREE.Object3D, visible: boolean, p: { x: number; y: number; z: number }): void {
    m.visible = visible;
    if (!visible) return;
    m.position.set(p.x, p.y, p.z);
    const d = m.position.distanceTo(ctx.camera.position);
    m.scale.setScalar(Math.max(0.6, d * 0.022));
    m.quaternion.copy(ctx.camera.quaternion);
  }

  function hudText(s: PlayerSnapshot): string {
    const kmh = (s.speed * 3.6).toFixed(0).padStart(3);
    const theta = s.swingAngle ? `${((s.swingAngle * 180) / Math.PI).toFixed(0)}°` : '–';
    const hands = `${s.targetLeft.valid ? 'L' : '·'} ${s.targetRight.valid ? 'R' : '·'}`;
    const cd = s.slingshotCooldown > 0 ? `  sling ${s.slingshotCooldown.toFixed(1)}s` : '';
    return (
      `${s.mode.padEnd(9)} ${kmh} km/h  θ ${theta}\n` +
      `flow ${s.flow.toFixed(0).padStart(3)} (L${s.flowLevel})  streak ${sim.extras.perfectStreak}\n` +
      `assist ${sim.assist}  anchors ${hands}${cd}${bot ? `\nbot ${bot.name}` : ''}`
    );
  }

  // --- Debug panel ----------------------------------------------------------------------------
  if (params.has('debug')) void openPanel();

  async function openPanel(): Promise<void> {
    const { default: GUI } = await import('lil-gui');
    const gui = new GUI({ title: 'movement tuning', width: 300 });
    const state = { assist: sim.assist };
    gui.add(state, 'assist', ['relaxed', 'standard', 'pro']).onChange((v: AssistLevel) => {
      sim.setAssist(v);
      gui.controllersRecursive().forEach((c) => c.updateDisplay());
    });
    const t = sim.tuning as unknown as Record<string, number | string>;
    const groups: Record<string, string[]> = {
      body: ['gravity', 'terminalSpeed', 'bodyRadius', 'standHeight'],
      line: ['lineSpeed', 'softCatchTime', 'maxStretch', 'catchStiffness', 'catchDamping', 'reelSpeed', 'stretchTakeUp', 'minLength'],
      assists: ['clearance', 'pump', 'swingSoftCap', 'capBand', 'liftOffJump', 'liftOffReel', 'attachCarry', 'pivotShift', 'pivotLift', 'airSteer'],
      swing: ['pullMax', 'pullHard', 'reelCap', 'tug', 'tugSlow', 'tugTime', 'tugRest', 'pumpSlow', 'pumpFast', 'swingCap', 'flySpeed', 'swingOver', 'lean', 'leanGain', 'leanEase', 'stickSnap', 'stickSide', 'stickTurn', 'stickGrip', 'swingLow', 'aimSweep', 'aimThrough'],
      hold: ['holdEnd', 'holdSweet', 'sweetTime', 'holdSlow', 'holdFall', 'holdDrop', 'holdRest', 'hop'],
      wall: ['wallGravity', 'wallAccel', 'wallSpeed', 'wallTake', 'wallTurn', 'wallHeave'],
      haul: ['haulReach', 'goalReach', 'haulRoad', 'haulAir', 'haulPast', 'haulFrom', 'haulAccel', 'haulSpeed', 'haulBrake', 'haulOver', 'haulNext', 'holdRoof', 'roofPace'],
      steering: ['streetSteer', 'streetSnap', 'streetCentre', 'turnDelay', 'turnRamp', 'turnGuide', 'turnRadius', 'turnAccel', 'turnSettle'],
      release: ['releaseBoost', 'windowMin', 'windowMax', 'perfectMin', 'perfectMax', 'minSwingTime', 'boostFloor'],
      zip: ['tapTime', 'zipTime', 'zipAdd', 'zipTop', 'zipLift', 'zipMost', 'zipAim', 'zipSpeed', 'zipUp', 'zipRepeatWindow', 'zipRepeatFactor', 'perchRange', 'leapForward', 'leapUp'],
      slingshot: ['slingWindow', 'slingCooldown', 'slingRestFraction', 'slingStiffness', 'slingDamping', 'slingMaxSpeed'],
      driving: ['driveSpeed', 'driveAccel', 'driveBrake', 'driveTurnSlow', 'driveTurn', 'driveTurnSpeed', 'driveCorner', 'driveCornerBrake', 'driveGrip', 'driveWaterGrip', 'driftAngle', 'driftMinSpeed', 'driftTurn', 'driftGrip', 'driftExit', 'boostSpeed', 'boostAccel', 'stickJump', 'stickLeap', 'airPush', 'airSpeed'],
      ground: ['runSpeed', 'sprintSpeed', 'turnRate', 'wallRunAngle', 'wallRunTime', 'wallRunGravity', 'rollImpact', 'diveDragFactor', 'diveBonus'],
      aim: ['aimCone', 'aimRange', 'aimSideFast', 'aimSideSlow', 'aimElevationFast', 'aimElevationSlow', 'aimDistMin', 'aimDistMax', 'aimMinTime', 'aimHysteresis', 'aimCornerBonus'],
      flow: ['flowSwing', 'flowPerfect', 'flowDecayAir', 'flowDecayGround', 'flowStickDecay', 'flowStickHold', 'flowLevelBonus'],
    };
    for (const [name, keys] of Object.entries(groups)) {
      const folder = gui.addFolder(name);
      for (const k of keys) if (typeof t[k] === 'number') folder.add(t, k);
      if (name !== 'swing' && name !== 'hold' && name !== 'release') folder.close();
    }
    gui.add(t, 'headOnWall', ['bounce', 'runUp']);
  }

  // --- Harness hooks --------------------------------------------------------------------------
  ctx.hook('press', (hand: Hand, timeMs?: number) => sim.pushInput({ hand, kind: 'press', time: timeMs ?? sim.inputClockNow() }));
  ctx.hook('release', (hand: Hand, timeMs?: number) => sim.pushInput({ hand, kind: 'release', time: timeMs ?? sim.inputClockNow() }));
  ctx.hook('advance', (seconds: number) => {
    // Deterministic: run the simulation (and any bot) for `seconds`, easing the camera in frames.
    const steps = Math.round(seconds / SIM_DT);
    for (let i = 0; i < steps; i++) {
      bot?.act(sim);
      sim.step();
      events.length = 0;
      for (const e of sim.events) events.push(e);
      sim.clearEvents();
      if (i % 2 === 1 || i === steps - 1) draw(2 * SIM_DT, 1);
    }
    sceneMs += seconds * 1000;
    sim.syncClock(sceneMs);
    ctx.renderer.render(ctx.scene, ctx.camera);
    return snapshotJson();
  });
  ctx.hook('assist', (level: AssistLevel) => {
    sim.setAssist(level);
    return sim.assist;
  });
  ctx.hook('snapshot', () => snapshotJson());
  ctx.hook('bot', (kind: 'masher' | 'skilled' | 'none', seconds = 0, botSeed = seed) => {
    bot = kind === 'masher' ? new MasherBot({ seed: botSeed }) : kind === 'skilled' ? new SkilledBot({ course }) : null;
    if (seconds > 0) {
      const steps = Math.round(seconds / SIM_DT);
      for (let i = 0; i < steps; i++) {
        bot?.act(sim);
        sim.step();
        sim.clearEvents();
      }
      sceneMs += seconds * 1000;
      sim.syncClock(sceneMs);
      rig.reset(sim.snapshot);
      draw(0, 1);
      ctx.renderer.render(ctx.scene, ctx.camera);
    }
    return snapshotJson();
  });
  ctx.hook('spawn', (x: number, z: number, height = 1, headingDeg = 0, speed = 0) => {
    startAt(x, z, height, headingDeg, speed);
    draw(0, 1);
    return snapshotJson();
  });
  ctx.hook('spawnRoof', () => {
    startOnRoof();
    draw(0, 1);
    return snapshotJson();
  });

  function snapshotJson(): unknown {
    return { ...structuredClone(sim.snapshot), extras: { ...sim.extras }, assist: sim.assist };
  }

  draw(0, 1);
  ctx.ready({ ...world.stats, assist: sim.assist, bot: bot?.name ?? 'none' });
}

function makeLine(color: number): THREE.Line {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
  const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color, linewidth: 2 }));
  line.frustumCulled = false;
  line.visible = false;
  return line;
}

function makeMarker(color: number): THREE.Object3D {
  const group = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.8, 24), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, depthTest: false, transparent: true, opacity: 0.95 }));
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.22, 16), new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.95 }));
  ring.renderOrder = 10;
  dot.renderOrder = 10;
  group.add(ring, dot);
  group.visible = false;
  return group;
}
