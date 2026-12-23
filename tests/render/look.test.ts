/** The look's glides, the sun's clock and the Moon's way: numbers the renderer lives by (src/render). */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { newLook } from '../../src/contracts/look';
import { CITY_CENTRE, CITY_LONGITUDE } from '../../src/world/chart';
import { gradeAt, gradeOut, newGrade } from '../../src/render/grade';
import { LookGlide, towards } from '../../src/render/look';
import { DAY_SECONDS, HOURS, SunClock, hoursBetween, moonDirection, sunDirection } from '../../src/render/sunClock';
import { MoonRig, moonRadius, wayForMoon } from '../../src/render/sky/moonRig';

const up = new THREE.Vector3(CITY_CENTRE.x, CITY_CENTRE.y, CITY_CENTRE.z);
const sunAt = (h: number) => sunDirection(h, CITY_LONGITUDE, new THREE.Vector3());
const moonAt = (h: number) => moonDirection(h, CITY_LONGITUDE, new THREE.Vector3());

describe('the look, followed', () => {
  it('takes everything at once at a cut, and glides otherwise', () => {
    const g = new LookGlide(), look = newLook();
    look.rain = 1;
    g.update(look, 1 / 60);
    expect(g.rain).toBe(1); // the first frame is a cut
    look.rain = 0;
    look.moonSize = 5;
    g.update(look, 1 / 60);
    expect(g.cut).toBe(false);
    expect(g.rain).toBeGreaterThan(0.9);
    expect(g.moonSize).toBeLessThan(1.1);
    look.snap = true;
    g.update(look, 1 / 60);
    expect([g.cut, g.rain, g.moonSize]).toEqual([true, 0, 5]);
    expect(look.snap).toBe(false);
  });

  it('lands: what is off is exactly off after a while, and costs nothing', () => {
    const g = new LookGlide(), look = newLook();
    look.wet = look.fog = look.blur = 1;
    g.update(look, 1 / 60);
    look.wet = look.fog = look.blur = 0;
    let last = 1;
    for (let t = 0; t < 60; t += 1 / 30) {
      g.update(look, 1 / 30);
      expect(g.wet).toBeLessThanOrEqual(last);
      last = g.wet;
    }
    expect([g.wet, g.fog, g.blur]).toEqual([0, 0, 0]);
  });

  it('lets a fringe pulse die by itself, and ignores what is no number', () => {
    const g = new LookGlide(), look = newLook();
    g.update(look, 1 / 60);
    look.fringe = 1;
    look.exposure = NaN;
    g.update(look, 1 / 60);
    expect(g.fringe).toBe(1);
    for (let i = 0; i < 90; i++) g.update(look, 1 / 60);
    expect(look.fringe).toBe(0);
    expect(g.exposure).toBe(1);
  });
});

describe('the time of day', () => {
  it('carries a day by in twelve minutes on cycle, smoothly', () => {
    const c = new SunClock('cycle');
    c.update(0, 1 / 60, null, true);
    const from = c.hour;
    let turned = 0, before = from;
    for (let t = 0; t < DAY_SECONDS; t += 1 / 30) {
      c.update(1 / 30, 1 / 30, null, false);
      const step = hoursBetween(before, c.hour);
      expect(step).toBeGreaterThanOrEqual(0);
      expect(step).toBeLessThan(0.005);
      turned += step;
      before = c.hour;
    }
    expect(turned).toBeCloseTo(24, 1);
    expect(Math.abs(hoursBetween(from, c.hour))).toBeLessThan(0.05);
    // Paused, it comes to rest within a second or two and stands still.
    for (let i = 0; i < 240; i++) c.update(0, 1 / 60, null, false);
    const h = c.hour;
    for (let i = 0; i < 60; i++) c.update(0, 1 / 60, null, false);
    expect(Math.abs(hoursBetween(h, c.hour))).toBeLessThan(1e-3);
  });

  it('swings to another setting the short way round in a few seconds, without going past it', () => {
    const c = new SunClock('golden');
    c.update(0, 1 / 60, null, true);
    c.set('morning');
    const start = c.hour;
    let most = 0;
    for (let t = 0; t < 6; t += 1 / 60) {
      c.update(1 / 60, 1 / 60, null, false);
      most = Math.max(most, Math.abs(hoursBetween(start, c.hour)));
    }
    expect(c.hour).toBeCloseTo(HOURS.morning, 2);
    expect(most).toBeLessThan(Math.abs(hoursBetween(start, HOURS.morning)) + 0.05);
    // The story's hour goes before the setting, and the setting takes over again after it.
    c.update(0, 1, 3, true);
    expect(c.hour).toBe(3);
    c.update(0, 1, null, true);
    expect(c.hour).toBeCloseTo(HOURS.morning, 9);
  });

  it('knows how fast a story is winding it by hand, a cut every frame', () => {
    const c = new SunClock('golden');
    c.update(0, 1 / 60, 5.3, true);
    expect(c.rate).toBe(0);
    c.update(0, 1 / 60, 5.3 + 0.15 / 60, true);
    expect(c.rate).toBeCloseTo(0.15, 5);
    c.update(0, 1 / 60, 17, true); // a real cut
    expect(c.rate).toBe(0);
  });

  it('puts the sun low in the west at golden hour, high at midday, and under at night', () => {
    const height = (h: number) => (Math.asin(sunAt(h).dot(up)) * 180) / Math.PI;
    expect(height(HOURS.day)).toBeGreaterThan(65);
    expect(height(HOURS.golden)).toBeGreaterThan(10);
    expect(height(HOURS.golden)).toBeLessThan(22);
    expect(height(HOURS.night)).toBeLessThan(-40);
  });

  it('keeps the Moon in the sky by night and by afternoon, never overhead, and never lets it jump', () => {
    let before = moonAt(0);
    for (let h = 0; h < 48; h += 0.02) {
      const m = moonAt(h);
      expect(m.length()).toBeCloseTo(1, 6);
      expect(m.angleTo(before)).toBeLessThan(0.05);
      before = m;
    }
    for (const h of [14, 17.02, 20, 23.3, 2, 5]) {
      const height = (Math.asin(moonAt(h).dot(up)) * 180) / Math.PI;
      expect(height).toBeGreaterThan(12);
      expect(height).toBeLessThan(62);
    }
  });
});

describe('the Moon', () => {
  it('grows with every chapter and is gone at none', () => {
    let last = 0;
    for (const s of [0.2, 1, 1.4, 2.1, 3.4, 4.4, 6, 9, 12]) {
      const r = moonRadius(s);
      expect(r).toBeGreaterThan(last);
      last = r;
    }
    expect((moonRadius(1) * 180) / Math.PI).toBeCloseTo(3, 1);
    expect((moonRadius(12) * 180) / Math.PI).toBeLessThan(48);
    const rig = new MoonRig();
    const camera = new THREE.PerspectiveCamera(60, 2, 0.001, 8);
    camera.position.copy(up);
    camera.updateMatrixWorld();
    rig.update(moonAt(17), null, 0, 0, camera, 0, Math.PI / 2);
    expect(rig.radius).toBe(0);
  });

  it('goes where the story wants it, and stands upright there', () => {
    const rig = new MoonRig();
    const camera = new THREE.PerspectiveCamera(60, 2, 0.001, 8);
    camera.position.copy(up);
    camera.up.copy(up);
    camera.updateMatrixWorld();
    const toward = up.clone().multiplyScalar(0.3).add(new THREE.Vector3(0.4, 0.1, 0.8)).normalize();
    rig.update(moonAt(17), toward, 1, 4, camera, 0, Math.PI / 2);
    expect(rig.dir.angleTo(toward)).toBeLessThan(1e-3);
    for (const v of [rig.right, rig.up]) {
      expect(v.length()).toBeCloseTo(1, 5);
      expect(Math.abs(v.dot(rig.dir))).toBeLessThan(1e-5);
    }
    expect(rig.up.dot(up)).toBeGreaterThan(0);
  });

  it('keeps its clouds until it has a face, and then they make way', () => {
    const out = new THREE.Vector4();
    const r = moonRadius(2.8);
    expect(wayForMoon(r, 0, 0, 1, out).x).toBe(0);
    expect(wayForMoon(r, 0.15, 0, 1, out).x).toBe(0);
    let last = 0;
    for (const face of [0.3, 0.45, 0.6, 0.85]) {
      const { x } = wayForMoon(r, face, 0, 1, out);
      expect(x).toBeGreaterThan(last);
      last = x;
    }
    // Mission ten: all gone over the disc and half a radius round it, all back at 2.6, and wider for its arms.
    wayForMoon(r, 1, 1, 1, out);
    expect(out.x).toBe(1);
    expect(out.y / r).toBeCloseTo(1.5, 1);
    expect(out.z / r).toBeCloseTo(2.6, 1);
    expect(out.w).toBeLessThan(0.8);
    // Arms alone are reason enough; from space the clouds are the planet's.
    expect(wayForMoon(r, 0, 1, 1, out).x).toBe(1);
    expect(wayForMoon(r, 1, 1, 0, out).x).toBe(0);
    // However big it gets, it leaves the rest of the sky its clouds.
    const huge = moonRadius(9);
    expect(wayForMoon(huge, 1, 0, 1, out).z - huge).toBeLessThan((21 * Math.PI) / 180);
  });
});

describe('a fade', () => {
  it('arrives and stays: the Moon does not flicker once its light is up', () => {
    for (const step of [1 / 60 / 1.4, 1 / 20 / 1.4, 1.2]) {
      let light = 0;
      for (let i = 0; i < 100; i++) light = towards(light, 1, step);
      expect(light).toBe(1);
      expect(towards(light, 1, step)).toBe(1);
      for (let i = 0; i < 100; i++) light = towards(light, 0, step);
      expect(light).toBe(0);
      expect(towards(light, 0, step)).toBe(0);
    }
    expect(towards(0.5, 1, 0.1)).toBeCloseTo(0.6, 9);
    expect(towards(0.5, 0, 0.1)).toBeCloseTo(0.4, 9);
  });
});

describe('the grade', () => {
  it('opens the eye step by step as the light goes, and never jumps', () => {
    const g = newGrade();
    let last = gradeAt(1, g).exposure;
    for (let s = 1; s >= -0.4; s -= 0.005) {
      const e = gradeAt(s, g).exposure;
      expect(e).toBeGreaterThanOrEqual(last - 1e-6);
      expect(e - last).toBeLessThan(0.06);
      last = e;
      for (const v of [...g.lift, ...g.gamma, ...g.gain, g.saturation, g.contrast]) expect(Number.isFinite(v)).toBe(true);
    }
    expect(gradeOut(1.3, g).exposure).toBe(1.3);
  });
});
