/**
 * The traffic as the hero meets it: bodies that are where the cars are drawn and move as they do,
 * cars that take a knock and find their way back, and nothing left behind.
 */
import { describe, expect, it } from 'vitest';
import type { DynamicBody } from '../../src/contracts/life';
import { CityTraffic } from '../../src/life/traffic/index';
import { ROLE, STATE } from '../../src/life/traffic/vehicle';
import { FRAME, activeNear, apart, focusAt, height, lifeContext, stand } from './helpers';

function town(tier: 'high' | 'medium' = 'high') {
  const life = lifeContext(tier);
  const traffic = new CityTraffic(life.ctx);
  const focus = focusAt(110, 2);
  const run = (seconds: number, each?: () => void): void => {
    for (let i = 0; i < Math.round(seconds / FRAME); i++) {
      focus.time += FRAME;
      traffic.update(FRAME, focus);
      each?.();
    }
  };
  traffic.update(FRAME, focus);
  const of = (role: number) => traffic.vehicles.filter((v) => v.role === role);
  const parked = () => of(ROLE.parked).filter((v) => v.body && v.spec.mass <= 1.1).sort((a, b) => a.away - b.away)[0];
  return { ...life, traffic, focus, run, of, parked };
}

describe('the traffic round the hero', () => {
  it('says how much is driving about, and that nothing is at the other end of the planet', () => {
    const { traffic, focus, run } = town();
    run(4);
    const here = traffic.busy(focus.position, 80);
    expect(here).toBeGreaterThan(0.1);
    expect(here).toBeLessThanOrEqual(1);
    const { x, y, z } = focus.position;
    expect(traffic.busy({ x: -x, y: -y, z: -z }, 80)).toBe(0);
  });

  it('is all there from the first frame on, and in the suggested numbers', () => {
    const t = town();
    expect(t.of(ROLE.road).length).toBeGreaterThan(55);
    expect(t.of(ROLE.parked).length).toBeGreaterThan(100);
    expect(t.of(ROLE.parked).length).toBeLessThanOrEqual(140);
    const phone = town('medium');
    expect(phone.of(ROLE.road).length).toBeGreaterThan(22);
    expect(phone.of(ROLE.road).length).toBeLessThanOrEqual(26);
    expect(phone.of(ROLE.parked).length).toBeLessThanOrEqual(60);
  });

  it('gives bodies to the near ones, moving exactly as they are drawn', () => {
    const t = town();
    const near = activeNear(t.bodies, t.focus.position, 1e4);
    expect(near.length).toBeGreaterThan(12);
    expect(near.length).toBeLessThanOrEqual(34);
    const last = new Map<DynamicBody, { x: number; y: number; z: number; tag: number }>();
    let worst = 0;
    let fastest = 0;
    t.run(12, () => {
      for (const b of activeNear(t.bodies, t.focus.position, 1e4)) {
        const l = last.get(b);
        if (l && l.tag === b.tag) {
          const e = Math.hypot(b.position.x - l.x - b.velocity.x * FRAME, b.position.y - l.y - b.velocity.y * FRAME, b.position.z - l.z - b.velocity.z * FRAME);
          worst = Math.max(worst, e);
          fastest = Math.max(fastest, Math.hypot(b.velocity.x, b.velocity.y, b.velocity.z));
        }
        last.set(b, { ...b.position, tag: b.tag });
      }
    });
    expect(worst).toBeLessThan(1e-6);
    expect(fastest).toBeGreaterThan(5);
    expect(fastest).toBeLessThan(20);
  });

  it('never takes away or swaps a car the hero is on', () => {
    const t = town();
    t.run(1);
    const v = t.of(ROLE.road).filter((x) => x.body && x.away < 40).sort((a, b) => a.away - b.away)[0];
    const body = v.body!;
    const tag = body.tag;
    // A minute on its roof, all across town.
    t.run(60, () => {
      Object.assign(t.focus.position, { x: body.position.x + body.up.x * 2, y: body.position.y + body.up.y * 2, z: body.position.z + body.up.z * 2 });
      expect(body.active).toBe(true);
      expect(body.tag).toBe(tag);
    });
    expect(v.role).toBe(ROLE.road);
  });

  it('is knocked out of its place by a slap, says so once, and drives back', () => {
    const t = town();
    const v = t.parked();
    const seat = { ...v.seat };
    const b = v.body!;
    const a = v.at;
    b.onTouch!('slap', { x: a.rx * 7 + a.ux * 2, y: a.ry * 7 + a.uy * 2, z: a.rz * 7 + a.uz * 2 });
    const hits = t.events.filter((e) => e.type === 'vehicleHit');
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ vehicle: v.spec.kind, how: 'slap' });
    let far = 0;
    let top = 0;
    t.run(1.5, () => {
      far = Math.max(far, apart(v.at, seat));
      top = Math.max(top, height(b.position) - v.spec.height / 2);
    });
    expect(far).toBeGreaterThan(2);
    expect(top).toBeGreaterThan(0.4);
    // It honks about it, and so do the neighbours.
    expect(t.events.filter((e) => e.type === 'cue' && e.cue === 'honk').length).toBeGreaterThan(2);
    t.run(12);
    expect(v.state).toBe(STATE.seated);
    expect(apart(v.at, seat)).toBeLessThan(0.01);
    expect(v.body).toBe(b);
  });

  it('only rocks when it is brushed', () => {
    const t = town();
    const v = t.parked();
    const a = v.at;
    v.body!.onTouch!('bump', { x: a.rx * 2, y: a.ry * 2, z: a.rz * 2 });
    let rolled = 0;
    t.run(0.5, () => (rolled = Math.max(rolled, Math.abs(v.roll))));
    expect(v.state).toBe(STATE.seated);
    expect(rolled).toBeGreaterThan(0.02);
    t.run(4);
    expect(v.still).toBe(true);
  });

  it('leaves no bodies behind when the hero has gone', () => {
    const t = town();
    t.run(2);
    const old = { ...t.focus.position };
    stand(t.focus, -300, 200);
    t.run(1);
    expect(activeNear(t.bodies, old, 80)).toHaveLength(0);
    for (const b of activeNear(t.bodies, t.focus.position, 1e4)) expect(apart(b.position, t.focus.position)).toBeLessThan(100);
    t.traffic.dispose();
    expect(activeNear(t.bodies, t.focus.position, 1e4)).toHaveLength(0);
  });

  it('hires out cars that go where their body is put, and takes them back', () => {
    const t = town();
    const all = () => activeNear(t.bodies, t.focus.position, 1e4);
    const before = all().length;
    const b = t.traffic.hire('bus')!;
    expect(b.kind).toBe('vehicle');
    expect(b.half.z).toBeGreaterThan(3);
    Object.assign(b.position, t.focus.position);
    t.run(0.5);
    const v = t.of(ROLE.hired)[0];
    expect(v.spec.kind).toBe('bus');
    expect(apart(v.at, b.position)).toBeLessThan(b.half.y + 0.01);
    t.traffic.release(b);
    expect(t.of(ROLE.hired)).toHaveLength(0);
    expect(all()).not.toContain(b);
    expect(all().length).toBeLessThanOrEqual(Math.max(before, 34));
    expect(t.traffic.hire('balloon')).toBeNull();
  });

  it('keeps the road clear where it is told to', () => {
    const t = town();
    const p = { ...t.focus.position };
    t.traffic.clear(p, 22, 40);
    t.run(20);
    for (const v of t.of(ROLE.road)) expect(apart(v.at, p), v.spec.kind).toBeGreaterThan(20);
  });

  it('comes off the ground when gravity goes, and stands on its wheels again after', () => {
    const t = town();
    t.run(1);
    t.focus.lift = 1;
    t.run(20);
    const up = [...t.of(ROLE.road), ...t.of(ROLE.parked)].filter((v) => v.body).map((v) => height(v.body!.position));
    expect(Math.min(...up)).toBeGreaterThan(2.5);
    expect(Math.max(...up)).toBeGreaterThan(30);
    expect(Math.max(...up)).toBeLessThan(95);
    // Down again over ten seconds.
    t.run(10, () => (t.focus.lift = Math.max(0, t.focus.lift - FRAME / 10)));
    t.focus.lift = 0;
    t.run(2);
    for (const v of t.traffic.vehicles) {
      if (!v.body || v.role === ROLE.boat) continue;
      expect(height(v.body.position) - v.spec.height / 2).toBeLessThan(0.2);
      expect(v.body.up.x * v.at.ux + v.body.up.y * v.at.uy + v.body.up.z * v.at.uz).toBeGreaterThan(0.999);
    }
  });
});
