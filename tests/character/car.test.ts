import { describe, expect, it } from 'vitest';
import { Color, Euler, Matrix3, Matrix4, PerspectiveCamera, Quaternion, type SkinnedMesh, Vector2, Vector3, Vector4 } from 'three';
import type { Hand, PlayerMode, PlayerSnapshot, TrickId } from '../../src/contracts/game';
import type { CarryId, FaceMood } from '../../src/contracts/story';
import { copyPlayerSnapshot, newPlayerSnapshot } from '../../src/contracts/game';
import { SCENARIO_NAMES } from '../../src/character/synthetic';
import { CarView } from '../../src/character/carView';
import { CAR } from '../../src/character/carModel';
import { ARM_SEGMENTS, FIST_REACH } from '../../src/character/arms';
import { newHeroActing } from '../../src/character/acting';
import { MOODS } from '../../src/character/face';
import { HERO_GESTURES } from '../../src/character/gestures';
import { bodyGeometry, handsGeometry } from '../../src/character/hero/wardrobe';
import { setPlanetLighting } from '../../src/render/litMaterial';
import { FxView } from '../../src/fx/view';
import { mulberry32 } from '../../src/core/rng';
import { playCar, recordCar } from './carHelpers';

const ALL_MODES: PlayerMode[] = ['running', 'airborne', 'diving', 'swinging', 'slingshot', 'zipping', 'wallrun', 'perched', 'rolling', 'stumbling', 'waterRun'];
const HANDS: Hand[] = ['left', 'right'];
const TRICKS: TrickId[] = ['frontflip', 'backflip', 'rollLeft', 'rollRight', 'spinLeft', 'spinRight', 'jazz'];
const CARRIED: CarryId[] = ['pizza', 'cat', 'hat', 'clamp', 'person', 'icecream', 'balloon', 'flag', 'box', 'sign', 'knitting', 'arm', 'flowers'];

/**
 * Most the car's body may turn in one 60 fps frame (degrees). The peaks are a barrel roll after a
 * hard landing (a full turn in 0.55 s) and the synthetic pilot's instant turn on a perch before a
 * leap; everything else stays under half of it.
 */
const TURN_LIMIT = 30;

describe('the car', () => {
  it('sees every movement state and a drift with all three charges and a boost', () => {
    const seen = new Set<PlayerMode>();
    for (const name of SCENARIO_NAMES) playCar(name, 12, 30, (f) => void seen.add(f.car.frame.mode));
    for (const m of ALL_MODES) expect(seen, `mode ${m}`).toContain(m);
    const levels = new Set<number>();
    let boosted = false;
    playCar('drifting', 8, 30, (f) => {
      levels.add(f.car.frame.driftLevel);
      if (f.car.frame.boost > 0) boosted = true;
    });
    expect([...levels].sort()).toEqual([0, 1, 2, 3]);
    expect(boosted).toBe(true);
  }, 120000);

  it('turns and moves continuously across every scenario and mode switch', () => {
    const q = new Quaternion();
    const pq = new Quaternion();
    const c = new Vector3();
    const pc = new Vector3();
    let switches = 0;
    for (const name of SCENARIO_NAMES) {
      let skip = 3;
      let lastMode = '';
      playCar(name, 16, 60, (f) => {
        const p = f.car.pose;
        q.copy(p.carQ).multiply(p.bodyQ);
        c.copy(p.centre);
        if (f.teleport) skip = 3;
        if (f.car.frame.mode !== lastMode) {
          if (lastMode) switches++;
          lastMode = f.car.frame.mode;
        }
        if (skip > 0) skip--;
        else {
          const deg = (q.angleTo(pq) * 180) / Math.PI;
          if (deg > TURN_LIMIT) expect.fail(`${name} t=${f.time.toFixed(2)} ${f.car.frame.mode}: the body turned ${deg.toFixed(1)}° in one frame`);
          // The middle of the car moves with the centre of mass, plus a little spring.
          const extra = c.distanceTo(pc) - f.car.frame.speed / 60;
          if (extra > 0.5) expect.fail(`${name} t=${f.time.toFixed(2)} ${f.car.frame.mode}: the car jumped ${extra.toFixed(2)} m beyond its travel`);
        }
        pq.copy(q);
        pc.copy(c);
      });
    }
    expect(switches).toBeGreaterThan(60);
  }, 240000);

  it('puts its tyres on the road, the roof or the wall', () => {
    const w = new Vector3();
    const up = new Vector3();
    let checked = 0;
    let walls = 0;
    for (const name of ['running', 'drifting', 'wallrun', 'waterRun', 'perched', 'stumbling'] as const) {
      playCar(name, 12, 60, (f) => {
        const fr = f.car.frame;
        if (!fr.inContact || fr.mode === 'rolling' || fr.modeTime < 0.4) return;
        const wall = fr.mode === 'wallrun';
        const plane = wall ? f.car.pose.bodyRadius : f.car.standHeight;
        for (const side of HANDS) {
          for (const rear of [true, false]) {
            f.car.wheelPoint(side, rear, w);
            const height = w.sub(fr.position).dot(fr.normal) + plane;
            expect(Math.abs(height), `${name} ${fr.mode} t=${f.time.toFixed(2)}`).toBeLessThan(0.04);
            checked++;
          }
        }
        // Standing on it: the car's up is the contact normal.
        up.copy(f.car.pose.up);
        expect(up.dot(fr.normal)).toBeGreaterThan(0.97);
        if (wall) walls++;
      });
    }
    expect(checked).toBeGreaterThan(2000);
    expect(walls).toBeGreaterThan(10);
  }, 120000);

  it('drifts nose first: the body yawed off the travel toward the turn, sparks flying', () => {
    let checked = 0;
    let sparks = 0;
    playCar(
      'drifting',
      8,
      60,
      (f) => {
        const fr = f.car.frame;
        if (Math.abs(fr.drift) < 0.9) return;
        // The nose leads the velocity on the drift's side (+ left).
        const side = Math.sign(fr.velDir.clone().cross(f.car.pose.forward).dot(fr.up));
        expect(side).toBe(Math.sign(fr.drift));
        checked++;
        if (f.fx!.particles.count > 0) sparks++;
      },
      true,
    );
    expect(checked).toBeGreaterThan(60);
    expect(sparks).toBe(checked);
  });
});

describe('tricks', () => {
  it('a perfect release in the air spins the car all the way round and back upright', () => {
    const car = new CarView();
    const s = newPlayerSnapshot();
    s.mode = 'airborne';
    s.position = { x: 0, y: 760, z: 0 };
    s.velocity = { x: 22, y: 2, z: 0 };
    s.speed = Math.hypot(22, 2);
    s.up = { x: 0, y: 1, z: 0 };
    s.heading = { x: 1, y: 0, z: 0 };
    const up = new Vector3(0, 1, 0);
    for (let i = 0; i < 30; i++) car.update(s, s, 1, 1 / 60);
    car.onEvent({ type: 'lineReleased', hand: 'left', quality: 1, perfect: true, boost: 6, streak: 1 });
    let most = 0;
    for (let i = 0; i < 60; i++) {
      car.update(s, s, 1, 1 / 60);
      most = Math.max(most, (car.pose.up.angleTo(up) * 180) / Math.PI);
    }
    expect(most).toBeGreaterThan(150);
    expect((car.pose.up.angleTo(up) * 180) / Math.PI).toBeLessThan(15);
  });
});

describe('the arms', () => {
  it('reach from the window to the line: the tip in flight, the palm on the anchor once attached', () => {
    const shoulder = new Vector3();
    const ring = new Vector3();
    let flying = 0;
    let holding = 0;
    for (const name of ['swinging', 'double', 'zipping', 'slingshot'] as const) {
      playCar(name, 10, 60, (f) => {
        const arms = f.car.arms;
        for (const hand of HANDS) {
          const rope = hand === 'left' ? f.car.frame.left : f.car.frame.right;
          // The arm always starts inside its window.
          shoulder.set(hand === 'left' ? CAR.shoulder.x : -CAR.shoulder.x, CAR.shoulder.y, CAR.shoulder.z).applyMatrix4(f.car.pose.bodyMatrix);
          expect(arms.ring(hand, 0, ring).applyMatrix4(f.car.pose.carMatrix).distanceTo(shoulder)).toBeLessThan(2e-3);
          if (!rope.active) continue;
          const wrist = arms.ring(hand, ARM_SEGMENTS, ring).applyMatrix4(f.car.pose.carMatrix);
          if (rope.phase === 'flying') {
            expect(wrist.distanceTo(rope.tip)).toBeLessThan(0.05);
            flying++;
          } else {
            // The palm is on the anchor, the wrist a palm's reach off it.
            expect(wrist.distanceTo(rope.anchor)).toBeLessThan(FIST_REACH + 0.05);
            const palm = f.car.gripPoint(hand, new Vector3());
            expect(palm.distanceTo(rope.anchor)).toBeLessThan(0.02);
            holding++;
          }
        }
      });
    }
    expect(flying).toBeGreaterThan(5);
    expect(holding).toBeGreaterThan(300);
  }, 120000);

  it('thin out as they stretch, and snap back into the window after a release', () => {
    let longest = 0;
    let thinnest = Infinity;
    let restRadius = 0;
    let retracts = 0;
    let backHome = 0;
    const wasActive: Record<Hand, boolean> = { left: false, right: false };
    const sinceRelease: Record<Hand, number> = { left: -1, right: -1 };
    playCar('swinging', 12, 60, (f) => {
      const arms = f.car.arms;
      for (const hand of HANDS) {
        const rope = hand === 'left' ? f.car.frame.left : f.car.frame.right;
        const len = arms.length(hand);
        const r = arms.ringRadius(hand, Math.floor(ARM_SEGMENTS / 2));
        if (arms.phase(hand) === 'rest' && len < 1.5) restRadius = Math.max(restRadius, r);
        if (len > longest) {
          longest = len;
          thinnest = r;
        }
        if (wasActive[hand] && !rope.active) {
          sinceRelease[hand] = 0;
          retracts++;
        }
        wasActive[hand] = rope.active;
        if (sinceRelease[hand] >= 0) {
          sinceRelease[hand] += 1 / 60;
          // Back in under half a second, whatever the length.
          if (sinceRelease[hand] > 0.45 && !rope.active) {
            expect(len, `${hand} still ${len.toFixed(1)} m out after a release`).toBeLessThan(1.8);
            backHome++;
            sinceRelease[hand] = -1;
          }
        }
      }
    });
    expect(longest).toBeGreaterThan(15);
    expect(thinnest).toBeLessThan(restRadius * 0.6);
    expect(retracts).toBeGreaterThan(3);
    expect(backHome).toBeGreaterThan(3);
  });

  it('hang the car from its window: swinging on one arm, that side rolls up toward the anchor', () => {
    const to = new Vector3();
    let checked = 0;
    playCar('swinging', 12, 60, (f) => {
      const fr = f.car.frame;
      const l = fr.left.active && fr.left.phase === 'attached';
      const r = fr.right.active && fr.right.phase === 'attached';
      if (fr.mode !== 'swinging' || l === r || fr.modeTime < 0.5) return;
      const rope = l ? fr.left : fr.right;
      to.subVectors(rope.anchor, fr.position).normalize();
      const side = f.car.pose.left.clone().multiplyScalar(l ? 1 : -1);
      // Rolled most of the way: the window faces up the arm more than the roof does.
      expect(side.dot(to)).toBeGreaterThan(0.45);
      checked++;
    });
    expect(checked).toBeGreaterThan(100);
  });
});

describe('robustness', () => {
  it('random and degenerate snapshots never produce NaN in the car, its arms or the effects', () => {
    const rnd = mulberry32(7);
    const r = (a: number, b: number) => a + (b - a) * rnd();
    const pick = <T>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
    const vec = (s: number) => ({ x: r(-s, s), y: r(-s, s), z: r(-s, s) });
    const unitOrZero = () => {
      const k = rnd();
      if (k < 0.15) return { x: 0, y: 0, z: 0 };
      if (k < 0.18) return { x: NaN, y: 0, z: 1 };
      const v = vec(1);
      const l = Math.hypot(v.x, v.y, v.z) || 1;
      return { x: v.x / l, y: v.y / l, z: v.z / l };
    };
    const car = new CarView();
    const fx = new FxView({ hero: car });
    const camera = new PerspectiveCamera(60, 2, 0.1, 5000);
    const acting = newHeroActing();
    const prev: PlayerSnapshot = newPlayerSnapshot();
    const next: PlayerSnapshot = newPlayerSnapshot();
    const finite = (a: ArrayLike<number>, n = a.length) => {
      for (let k = 0; k < n; k++) if (!Number.isFinite(a[k])) return false;
      return true;
    };
    for (let i = 0; i < 3000; i++) {
      copyPlayerSnapshot(next, prev);
      const s = next;
      s.mode = pick(ALL_MODES);
      s.modeTime = rnd() < 0.1 ? 0 : r(0, 3);
      const dir = unitOrZero();
      const rad = rnd() < 0.05 ? r(0, 5) : r(690, 900);
      s.position = { x: dir.x * rad, y: dir.y * rad, z: dir.z * rad };
      if (rnd() < 0.5) s.position = { x: prev.position.x + r(-1, 1), y: prev.position.y + r(-1, 1), z: prev.position.z + r(-1, 1) };
      s.velocity = rnd() < 0.1 ? { x: 0, y: 0, z: 0 } : vec(r(0, 80));
      s.up = rnd() < 0.1 ? unitOrZero() : dir;
      s.heading = rnd() < 0.15 ? s.up : unitOrZero();
      s.contactNormal = unitOrZero();
      for (const rope of [s.left, s.right]) {
        rope.active = rnd() < 0.5;
        rope.phase = rnd() < 0.3 ? 'flying' : 'attached';
        rope.anchor = rnd() < 0.1 ? { ...s.position } : { x: s.position.x + r(-60, 60), y: s.position.y + r(-60, 60), z: s.position.z + r(-60, 60) };
        rope.tip = rnd() < 0.2 ? { ...s.position } : { ...rope.anchor };
        rope.length = r(0, 80);
        rope.tension = rnd();
        rope.elastic = rnd() < 0.2;
      }
      for (const t of [s.targetLeft, s.targetRight]) {
        t.valid = rnd() < 0.6;
        t.point = { x: s.position.x + r(-70, 70), y: s.position.y + r(-70, 70), z: s.position.z + r(-70, 70) };
        t.normal = unitOrZero();
      }
      s.speed = Math.hypot(s.velocity.x, s.velocity.y, s.velocity.z);
      s.throttle = pick([0, 1, rnd(), NaN, -3]);
      s.steer = pick([0, 1, -1, r(-1, 1), NaN, 7]);
      s.drift = pick([0, 0, 1, -1, r(-1, 1), NaN]);
      s.driftLevel = pick([0, 1, 2, 3] as const);
      s.boost = pick([0, 0, r(0, 1.5), NaN]);
      s.supported = rnd() < 0.5;
      s.altitude = r(-5, 300);
      s.flowLevel = pick([0, 1, 2, 3] as const);
      s.time += 1 / 120;
      const dt = pick([0, 1e-6, 1 / 120, 1 / 60, 1 / 30, 0.1, 2, NaN]);
      const alpha = pick([0, 0.5, 1, rnd(), -0.5, 1.5, NaN]);
      const hand = pick(HANDS);
      if (rnd() < 0.1) car.onEvent({ type: 'landed', impact: pick([r(0, 40), NaN]), surface: 'ground', roll: rnd() < 0.5 });
      if (rnd() < 0.05) car.onEvent({ type: 'lineFired', hand, target: s.targetLeft.point });
      if (rnd() < 0.05) car.onEvent({ type: 'lineAttached', hand, point: s.left.anchor, surface: 'wall', normal: unitOrZero() });
      if (rnd() < 0.05) car.onEvent({ type: 'lineFizzled', hand });
      if (rnd() < 0.05) car.onEvent({ type: 'stumble' });
      if (rnd() < 0.05) car.onEvent({ type: 'driftStart', side: hand });
      if (rnd() < 0.05) car.onEvent({ type: 'boost', level: 3, duration: 1.4 });
      if (rnd() < 0.05) car.onEvent({ type: 'trickBail', trick: 'frontflip' });
      if (rnd() < 0.05) car.onEvent({ type: 'highFive', hand, position: vec(700), quality: pick([1, NaN, 0.3]), chain: 3 });
      if (rnd() < 0.05) car.onEvent({ type: 'propHit', prop: 'hydrant', position: unitOrZero(), speed: 9, slapped: false });
      s.trick.id = rnd() < 0.3 ? pick(TRICKS) : null;
      s.trick.angle = pick([0, r(0, 20), NaN]);
      s.gravityScale = pick([1, 0.2, NaN]);
      if (rnd() < 0.2) {
        acting.gesture = pick([null, ...HERO_GESTURES]);
        acting.gestureTime = pick([0, r(0, 4), NaN, -1]);
        acting.gestureLength = pick([0, r(0, 3), NaN]);
        acting.mood = pick(Object.keys(MOODS) as FaceMood[]);
        acting.arms = pick([0, 1, rnd(), NaN]);
        acting.leftGone = rnd() < 0.2;
        acting.rightGone = rnd() < 0.2;
        acting.disguise = rnd() < 0.1;
        acting.looking = rnd() < 0.4;
        acting.lookAt = pick([vec(800), { ...s.position }, { x: NaN, y: 0, z: 0 }]);
        acting.carry.item = pick([null, ...CARRIED]);
        acting.carry.roof = rnd() < 0.5;
        acting.carry.count = pick([0, 1, 7, NaN]);
        acting.carry.leanX = pick([0, 0.3, NaN]);
        for (const h of [acting.left, acting.right]) {
          h.weight = pick([0, 0, 1, rnd(), NaN, -1]);
          h.target = pick([vec(800), { ...s.position }, { x: NaN, y: 0, z: 0 }]);
          h.palm = unitOrZero();
        }
      }
      if (rnd() < 0.3) car.act(acting);
      if (rnd() < 0.05) fx.onEvent({ type: 'driftLevel', level: pick([1, 2, 3] as const) });
      if (rnd() < 0.05) fx.onEvent({ type: 'boost', level: 2, duration: 0.9 });
      if (rnd() < 0.05) fx.onEvent({ type: 'driftStart', side: hand });
      if (rnd() < 0.05) fx.onEvent({ type: 'landed', impact: r(0, 40), surface: 'water', roll: false });
      car.update(prev, next, alpha, dt);
      camera.position.set(s.position.x + 5, s.position.y + 2, s.position.z);
      camera.lookAt(s.position.x, s.position.y, s.position.z);
      camera.updateMatrixWorld();
      fx.update(prev, next, alpha, dt, camera);
      const p = car.pose;
      const nums = [p.carPos.x, p.carPos.y, p.carPos.z, p.carQ.x, p.carQ.y, p.carQ.z, p.carQ.w, p.bodyQ.x, p.bodyQ.w, p.bodyLift, p.bodyScale.x, p.bodyScale.y, p.bodyScale.z, p.spinFront, p.spinRear, p.steerAngle, p.accel.x, p.accel.y, p.accel.z];
      if (!finite(nums)) expect.fail(`NaN in the pose at step ${i}`);
      if (!finite(p.bodyMatrix.elements)) expect.fail(`NaN in the body matrix at step ${i}`);
      if (!finite(car.rig.matrices)) expect.fail(`NaN in the bones at step ${i} (bone ${Math.floor(car.rig.matrices.findIndex((x) => !Number.isFinite(x)) / 16)})`);
      if (!finite(car.face.now)) expect.fail(`NaN in the face at step ${i}`);
      const u = car.uniforms;
      for (const v of [u.uGaze, u.uLidL, u.uLidR, u.uMouth, u.uMouth2, u.uTail, u.uCabin, u.uMisc]) if (!finite(v.value.toArray())) expect.fail(`NaN in a uniform at step ${i}`);
      if (!finite(fx.particles.numbers)) expect.fail(`NaN in particles at step ${i}`);
      if (!finite(fx.marks.mesh.geometry.getAttribute('position').array)) expect.fail(`NaN in the marks at step ${i}`);
      const glow = fx.glow.batch.mesh.geometry.getAttribute('position').array as Float32Array;
      if (!finite(glow, Math.min(glow.length, 4096))) expect.fail(`NaN in the glow at step ${i}`);
    }
  }, 120000);
});

describe('near the lens', () => {
  it('wears its fine meshes in play, where they show and there is power to spare', () => {
    const taps = { value: 16 };
    setPlanetLighting({ uniforms: { uShadowTaps: taps, uAway: { value: new Vector4() }, uWeather: { value: new Vector4() } }, defines: {} });
    const car = new CarView();
    const s = newPlayerSnapshot();
    Object.assign(s, { mode: 'running', supported: true, position: { x: 0, y: 1, z: 0 }, up: { x: 0, y: 1, z: 0 }, contactNormal: { x: 0, y: 1, z: 0 }, heading: { x: 0, y: 0, z: 1 } });
    const lens = new PerspectiveCamera(45, 16 / 9);
    const renderer = { getDrawingBufferSize: (v: Vector2) => v.set(1920, 1080) };
    /** So many frames seen from so many metres away. */
    const film = (metres: number, frames: number) => {
      for (let i = 0; i < frames; i++) {
        car.update(s, s, 1, 1 / 60);
        car.root.updateMatrixWorld(true);
        lens.position.set(0, 1, metres);
        lens.updateMatrixWorld(true);
        (car.meshes.body.onBeforeRender as (...a: unknown[]) => void)(renderer, null, lens);
      }
    };
    // (Compared outside `expect`, which would print both of them, point by point.)
    const { body, hands } = car.meshes;
    try {
      // From where one plays it is the everyday car, however long; the other one is being made meanwhile.
      film(9, 1200);
      expect(body.geometry === bodyGeometry()).toBe(true);
      film(4, 2);
      expect(body.geometry === bodyGeometry(true)).toBe(true);
      expect(hands.geometry === handsGeometry('white', true)).toBe(true);
      // Its shadow is thrown by the everyday one all the same.
      const shade = (of: SkinnedMesh) => car.root.getObjectByName(`${of.name}-shade`) as SkinnedMesh;
      for (const m of [body, hands, car.meshes.wheels]) {
        expect(m.castShadow).toBe(false);
        expect(shade(m).castShadow).toBe(true);
        expect(shade(m).layers.test(lens.layers)).toBe(false);
      }
      expect(shade(body).geometry === bodyGeometry()).toBe(true);
      expect(shade(hands).geometry === handsGeometry('white')).toBe(true);
      // Other gloves: what there is at once, and soon the fine ones.
      car.applyLoadout({ ...car.loadout, gloves: 'boxing' });
      expect(hands.geometry === handsGeometry('boxing')).toBe(true);
      for (let i = 0; i < 400 && hands.geometry === handsGeometry('boxing'); i++) film(4, 1);
      expect(hands.geometry === handsGeometry('boxing', true)).toBe(true);
      expect(shade(hands).geometry === handsGeometry('boxing')).toBe(true);
      // A little further away it does not dither, a lot further away it changes back.
      film(9, 3);
      expect(body.geometry === bodyGeometry(true)).toBe(true);
      film(12, 3);
      expect(body.geometry === bodyGeometry()).toBe(true);
      // A phone stays with what it can carry.
      taps.value = 9;
      film(2, 5);
      expect(body.geometry === bodyGeometry()).toBe(true);
    } finally {
      setPlanetLighting(null);
      car.dispose();
    }
  }, 60_000);
});

describe('cost', () => {
  it('makes no new vectors, matrices, quaternions or colours per frame', () => {
    const frames = recordCar('tour', 24, 60);
    frames.push(...recordCar('drifting', 9, 60));
    const car = new CarView();
    const fx = new FxView({ hero: car });
    const camera = new PerspectiveCamera(60, 2, 0.1, 5000);
    // Count constructions: each of these sets a field of its own in its constructor (`this.x = x`,
    // `this.elements = [...]`, `this._x = x`, `this.r = 1`). An accessor for that field on the
    // prototype is called on that first assignment, counts it, and puts the field on the object.
    let made = 0;
    const marks: Array<[object, string]> = [
      [Vector2.prototype, 'x'],
      [Vector3.prototype, 'x'],
      [Matrix3.prototype, 'elements'],
      [Matrix4.prototype, 'elements'],
      [Quaternion.prototype, '_x'],
      [Euler.prototype, '_x'],
      [Color.prototype, 'r'],
    ];
    for (const [proto, key] of marks) {
      Object.defineProperty(proto, key, {
        configurable: true,
        set(this: object, v: unknown) {
          made++;
          Object.defineProperty(this, key, { value: v, writable: true, enumerable: true, configurable: true });
        },
      });
    }
    try {
      // The counter counts.
      void new Vector3();
      void new Quaternion();
      expect(made).toBe(2);
      const run = (from: number, to: number) => {
        for (let i = from; i < to; i++) {
          const fr = frames[i];
          for (const e of fr.events) {
            car.onEvent(e);
            fx.onEvent(e);
          }
          car.update(fr.prev, fr.next, fr.alpha, 1 / 60);
          camera.position.set(fr.next.position.x + 5, fr.next.position.y + 2, fr.next.position.z);
          camera.updateMatrixWorld();
          fx.update(fr.prev, fr.next, fr.alpha, 1 / 60, camera);
        }
      };
      run(0, 60);
      made = 0;
      run(60, frames.length);
      expect(made, `${made} math objects made over ${frames.length - 60} frames`).toBe(0);
    } finally {
      for (const [proto, key] of marks) delete (proto as Record<string, unknown>)[key];
    }
  }, 60000);

  it('car + effects update in about 0.2 ms per frame', () => {
    const times: number[] = [];
    playCar('tour', 40, 60, (f) => void (f.frame > 600 && times.push(f.updateMs)), true);
    playCar('drifting', 16, 60, (f) => void (f.frame > 60 && times.push(f.updateMs)), true);
    times.sort((a, b) => a - b);
    const kept = times.slice(0, Math.ceil(times.length * 0.99));
    const trimmed = kept.reduce((s, x) => s + x, 0) / kept.length;
    const p95 = times[Math.floor(times.length * 0.95)];
    console.log(`car + effects update: ${trimmed.toFixed(3)} ms mean (without the slowest 1 %), p95 ${p95.toFixed(3)} ms over ${times.length} frames`);
    // The budget is 0.2 ms; the bound leaves room for a test runner sharing the machine.
    expect(trimmed).toBeLessThan(0.4);
    expect(p95).toBeLessThan(0.8);
  }, 120000);
});
