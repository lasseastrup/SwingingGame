import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import type { PlayerMode, PlayerSnapshot } from '../../src/contracts/game';
import { copyPlayerSnapshot, newPlayerSnapshot } from '../../src/contracts/game';
import { SCENARIO_NAMES } from '../../src/character/synthetic';
import { HeroView } from '../../src/character/view';
import { FxView } from '../../src/fx/view';
import { DIM, J, JOINT_COUNT, JOINT_NAMES, SCARF_LINKS } from '../../src/character/rig';
import { mulberry32 } from '../../src/core/rng';
import { localRotations, play } from './helpers';

const ALL_MODES: PlayerMode[] = ['running', 'airborne', 'diving', 'swinging', 'slingshot', 'zipping', 'wallrun', 'perched', 'rolling', 'stumbling', 'waterRun'];

/** Most a joint may turn in one 60 fps frame (degrees). Limb peaks are line throws (~58°). */
const LIMIT_PELVIS = 35;
const LIMIT_SPINE = 30;
const LIMIT_LIMB = 65;

function limitFor(j: number): number {
  if (j === J.pelvis) return LIMIT_PELVIS;
  if (j <= J.head) return LIMIT_SPINE;
  return LIMIT_LIMB;
}

describe('synthetic snapshots', () => {
  it('exercise every movement state', () => {
    const seen = new Set<PlayerMode>();
    for (const name of SCENARIO_NAMES) play(name, 12, 30, (f) => void seen.add(f.hero.frame.mode));
    for (const m of ALL_MODES) expect(seen, `mode ${m}`).toContain(m);
  }, 120000);
});

describe('pose continuity', () => {
  it('no joint turns more than a bound in one frame, across every scenario and mode switch', () => {
    const prev = Array.from({ length: JOINT_COUNT }, () => new Quaternion());
    const cur = Array.from({ length: JOINT_COUNT }, () => new Quaternion());
    let switches = 0;
    for (const name of SCENARIO_NAMES) {
      let lastMode = '';
      let skip = 3;
      play(name, 20, 60, (f) => {
        localRotations(f.hero, cur);
        if (f.teleport) skip = 2;
        if (f.hero.frame.mode !== lastMode) {
          if (lastMode) switches++;
          lastMode = f.hero.frame.mode;
        }
        if (skip > 0) skip--;
        else {
          for (let j = 0; j < JOINT_COUNT; j++) {
            const deg = (cur[j].angleTo(prev[j]) * 180) / Math.PI;
            if (deg > limitFor(j)) {
              expect.fail(`${name} t=${f.time.toFixed(2)} ${f.hero.frame.mode}: ${JOINT_NAMES[j]} turned ${deg.toFixed(1)}° in one frame`);
            }
          }
        }
        for (let j = 0; j < JOINT_COUNT; j++) prev[j].copy(cur[j]);
      });
    }
    // The scenarios switch modes plenty of times; the bounds above held through all of them.
    expect(switches).toBeGreaterThan(80);
  }, 240000);

  it('holds at 30 fps too (twice the bound per frame)', () => {
    const prev = Array.from({ length: JOINT_COUNT }, () => new Quaternion());
    const cur = Array.from({ length: JOINT_COUNT }, () => new Quaternion());
    let skip = 3;
    play('tour', 30, 30, (f) => {
      localRotations(f.hero, cur);
      if (f.teleport) skip = 2;
      if (skip > 0) skip--;
      else {
        for (let j = 0; j < JOINT_COUNT; j++) {
          const deg = (cur[j].angleTo(prev[j]) * 180) / Math.PI;
          expect(deg, `${JOINT_NAMES[j]} at ${f.time.toFixed(2)}`).toBeLessThan(2 * limitFor(j));
        }
      }
      for (let j = 0; j < JOINT_COUNT; j++) prev[j].copy(cur[j]);
    });
  }, 120000);
});

describe('pose contacts', () => {
  it('a line hand holds its line: the grip lies on the line from the shoulder to the tip', () => {
    let checked = 0;
    const grip = new Vector3();
    play('swinging', 10, 60, (f) => {
      const s = f.hero.solver;
      for (const [hand, rope, w, shoulder] of [
        ['left', f.hero.frame.left, s.ropeW[0], J.shoulderL],
        ['right', f.hero.frame.right, s.ropeW[1], J.shoulderR],
      ] as const) {
        if (!rope.active || rope.phase !== 'attached' || w < 0.999) continue;
        s.gripPoint(hand, grip);
        const toTip = rope.tip.clone().sub(s.wp[shoulder]).normalize();
        const toGrip = grip.clone().sub(s.wp[shoulder]).normalize();
        expect(toTip.dot(toGrip)).toBeGreaterThan(Math.cos((6 * Math.PI) / 180));
        checked++;
      }
    });
    expect(checked).toBeGreaterThan(200);
  }, 60000);

  it('running feet plant on the ground: the lower ankle sits at ankle height', () => {
    let checked = 0;
    play('running', 12, 60, (f) => {
      const fr = f.hero.frame;
      if (fr.mode !== 'running' || fr.horizontalSpeed < 6) return;
      const ground = fr.position.clone().addScaledVector(fr.normal, -f.hero.solver.standHeight);
      const h = (j: number) => f.hero.solver.wp[j].clone().sub(ground).dot(fr.normal);
      const low = Math.min(h(J.ankleL), h(J.ankleR));
      // Soft IK may leave a planted foot a centimetre or two short at the ends of a stride.
      expect(low).toBeGreaterThan(DIM.ankleHeight - 0.02);
      expect(low).toBeLessThan(DIM.ankleHeight + 0.2);
      checked++;
    });
    expect(checked).toBeGreaterThan(100);
  }, 60000);

  it('standing, the hero is upright and the right height', () => {
    play('idle', 3, 60, (f) => {
      if (f.frame < 60) return;
      const s = f.hero.solver;
      const up = f.hero.frame.up;
      const head = s.wp[J.head].clone().sub(f.hero.frame.position).dot(up);
      const pelvis = s.wp[J.pelvis].clone().sub(f.hero.frame.position).dot(up);
      expect(head).toBeGreaterThan(0.45);
      expect(head).toBeLessThan(0.65);
      expect(Math.abs(pelvis + DIM.comY)).toBeLessThan(0.06);
    });
  });
});

describe('fuzz', () => {
  it('random snapshots never produce NaN in bones, scarf, lines or effects', () => {
    const rnd = mulberry32(99);
    const r = (a: number, b: number) => a + (b - a) * rnd();
    const pick = <T>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
    const vec = (s: number) => ({ x: r(-s, s), y: r(-s, s), z: r(-s, s) });
    const unitOrZero = () => {
      const k = rnd();
      if (k < 0.15) return { x: 0, y: 0, z: 0 };
      const v = vec(1);
      const l = Math.hypot(v.x, v.y, v.z) || 1;
      return { x: v.x / l, y: v.y / l, z: v.z / l };
    };
    const hero = new HeroView();
    const fx = new FxView({ hero });
    const camera = new PerspectiveCamera(60, 2, 0.1, 5000);
    const prev: PlayerSnapshot = newPlayerSnapshot();
    const next: PlayerSnapshot = newPlayerSnapshot();
    const finite = (...xs: number[]) => xs.every(Number.isFinite);
    for (let i = 0; i < 3000; i++) {
      copyPlayerSnapshot(next, prev);
      const s = next;
      s.mode = pick(ALL_MODES);
      s.modeTime = rnd() < 0.1 ? 0 : r(0, 3);
      // Mostly near the city's surface, sometimes anywhere (including the planet's centre).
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
      s.swingAngle = r(-3.2, 3.2);
      s.speed = Math.hypot(s.velocity.x, s.velocity.y, s.velocity.z);
      s.flow = r(0, 100);
      s.flowLevel = pick([0, 1, 2, 3] as const);
      s.time += 1 / 120;
      const dt = pick([0, 1e-6, 1 / 120, 1 / 60, 1 / 30, 0.1, 2]);
      const alpha = pick([0, 0.5, 1, rnd(), -0.5, 1.5, NaN]);
      // Events in the mix too.
      if (rnd() < 0.2) hero.onEvent({ type: 'landed', impact: r(0, 40), surface: 'ground', roll: rnd() < 0.5 });
      if (rnd() < 0.2) hero.onEvent({ type: 'lineReleased', hand: rnd() < 0.5 ? 'left' : 'right', quality: 1, perfect: rnd() < 0.5, boost: 6, streak: 1 });
      if (rnd() < 0.1) hero.onEvent({ type: 'lineAttached', hand: 'left', point: s.left.anchor, surface: 'wall' });
      if (rnd() < 0.1) fx.onEvent({ type: 'landed', impact: r(0, 40), surface: rnd() < 0.5 ? 'water' : 'ground', roll: false });
      if (rnd() < 0.1) fx.onEvent({ type: 'footstep', foot: 'left', surface: 'water', speed: r(0, 15) });
      if (rnd() < 0.1) fx.onEvent({ type: 'lineReleased', hand: 'right', quality: 1, perfect: true, boost: 6, streak: 2 });
      hero.update(prev, next, alpha, dt);
      camera.position.set(s.position.x + 5, s.position.y + 2, s.position.z);
      camera.lookAt(s.position.x, s.position.y, s.position.z);
      camera.updateMatrixWorld();
      fx.update(prev, next, alpha, dt, camera);
      const { wp, wq } = hero.solver;
      for (let j = 0; j < JOINT_COUNT; j++) {
        if (!finite(wp[j].x, wp[j].y, wp[j].z, wq[j].x, wq[j].y, wq[j].z, wq[j].w)) expect.fail(`NaN in ${JOINT_NAMES[j]} at step ${i}`);
      }
      for (let k = 0; k <= SCARF_LINKS; k++) {
        const p = hero.scarf.points[k];
        const q = hero.scarf.quats[k];
        if (!finite(p.x, p.y, p.z, q.x, q.y, q.z, q.w)) expect.fail(`NaN in scarf ${k} at step ${i}`);
      }
      for (const mesh of [hero.lines.batch.mesh, fx.glow.batch.mesh, fx.particles.mesh, fx.markers.mesh]) {
        const pos = mesh.geometry.getAttribute('position').array as Float32Array;
        for (let k = 0; k < Math.min(pos.length, 4096); k++) if (!Number.isFinite(pos[k])) expect.fail(`NaN in ${mesh.name} at step ${i}`);
      }
      const iPos = fx.particles.mesh.geometry.getAttribute('iPos').array as Float32Array;
      for (let k = 0; k < fx.particles.count * 3; k++) if (!Number.isFinite(iPos[k])) expect.fail(`NaN in particles at step ${i}`);
    }
  }, 120000);
});
