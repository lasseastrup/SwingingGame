/**
 * The traffic as the hero meets it: bodies that are where the cars are drawn and move as they do,
 * cars that take a knock and find their way back, and nothing left behind.
 */
import { describe, expect, it } from 'vitest';
import type { DynamicBody } from '../../src/contracts/life';
import type { Vec3 } from '../../src/contracts/world';
import { CityTraffic } from '../../src/life/traffic/index';
import { ROLE, STATE, type Vehicle } from '../../src/life/traffic/vehicle';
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

  describe('driven through', () => {
    /**
     * The hero comes at `v` at `speed` from `angle` (0: from behind, a quarter turn: from its left), `beside` its middle, and
     * drives on: straight, or turning at `turn` rad/s towards wherever it flew, which is the worst they can do.
     */
    function through(t: ReturnType<typeof town>, v: Vehicle, speed: number, angle = 0, beside = 0, turn = 0) {
      const a = { ...v.at };
      const c = Math.cos(angle), s = Math.sin(angle);
      const way = { x: a.fx * c + a.rx * s, y: a.fy * c + a.ry * s, z: a.fz * c + a.rz * s };
      const side = { x: a.rx * c - a.fx * s, y: a.ry * c - a.fy * s, z: a.rz * c - a.fz * s };
      const reach = Math.abs(c) * v.spec.length / 2 + Math.abs(s) * v.spec.width / 2 + 1;
      const p = t.focus.position;
      const from = { ...p };
      for (const k of ['x', 'y', 'z'] as const) p[k] = a[k] - way[k] * reach + side[k] * beside + a[`u${k}`];
      v.body!.onTouch!('crash', { x: way.x * speed - v.vx, y: way.y * speed - v.vy, z: way.z * speed - v.vz });
      let top = 0;
      let inTheWay = 0;
      let inThePicture = 0;
      // The camera is where it always is: some way behind, a little late for the turns, and over their head.
      const now = { ...way };
      const eye = { ...way };
      const camera = (): void => {
        for (const k of ['x', 'y', 'z'] as const) t.focus.camera[k] = p[k] - eye[k] * 8 + a[`u${k}`] * 2.2;
      };
      camera();
      t.run(1.6, () => {
        const flew = (v.at.x - a.x) * side.x + (v.at.y - a.y) * side.y + (v.at.z - a.z) * side.z;
        const by = Math.sign(flew) * turn * FRAME;
        for (const k of ['x', 'y', 'z'] as const) now[k] += side[k] * by;
        const l = Math.hypot(now.x, now.y, now.z);
        for (const k of ['x', 'y', 'z'] as const) {
          now[k] /= l;
          eye[k] += (now[k] - eye[k]) * 0.05;
          p[k] += now[k] * speed * FRAME;
        }
        camera();
        top = Math.max(top, v.air);
        if (v.body && between(v.body, t.focus.camera, p)) inThePicture++;
        const b = v.body;
        if (!b || !b.solid) return;
        const d = { x: p.x - b.position.x, y: p.y - b.position.y, z: p.z - b.position.z };
        const out = (n: { x: number; y: number; z: number }, h: number) => Math.max(0, Math.abs(d.x * n.x + d.y * n.y + d.z * n.z) - h);
        if (Math.hypot(out(b.right, b.half.x), out(b.up, b.half.y), out(b.forward, b.half.z)) < 0.45) inTheWay++;
      });
      const d = { x: v.at.x - a.x, y: v.at.y - a.y, z: v.at.z - a.z };
      const ahead = d.x * way.x + d.y * way.y + d.z * way.z;
      const aside = d.x * side.x + d.y * side.y + d.z * side.z;
      Object.assign(p, from);
      return { top, ahead, aside, inTheWay: inTheWay * FRAME, inThePicture: inThePicture * FRAME };
    }

    /** Whether the box of `b` is on the line from the camera to just short of the hero. */
    function between(b: DynamicBody, eye: Readonly<Vec3>, p: Readonly<Vec3>): boolean {
      let near = 0;
      let far = 0.86;
      for (const [n, h] of [[b.right, b.half.x], [b.up, b.half.y], [b.forward, b.half.z]] as const) {
        const from = (eye.x - b.position.x) * n.x + (eye.y - b.position.y) * n.y + (eye.z - b.position.z) * n.z;
        const by = (p.x - eye.x) * n.x + (p.y - eye.y) * n.y + (p.z - eye.z) * n.z || 1e-9;
        near = Math.max(near, (-Math.sign(by) * h - from) / by);
        far = Math.min(far, (Math.sign(by) * h - from) / by);
      }
      return near <= far;
    }

    it('goes flying ahead of the hero and off to its side, comes down, and drives back', () => {
      const t = town();
      const v = t.parked();
      const b = v.body!;
      const r = through(t, v, 18);
      const hits = t.events.filter((e) => e.type === 'vehicleHit');
      expect(hits).toHaveLength(1);
      expect(hits[0]).toMatchObject({ vehicle: v.spec.kind, how: 'crash' });
      expect(r.top).toBeGreaterThan(1.2);
      expect(r.ahead).toBeGreaterThan(12);
      expect(Math.abs(r.aside)).toBeGreaterThan(2.5);
      const down = t.events.filter((e) => e.type === 'vehicleDown');
      expect(down.length).toBeGreaterThan(0);
      expect(down[0]).toMatchObject({ vehicle: v.spec.kind });
      expect(t.events.filter((e) => e.type === 'cue' && e.cue === 'honk').length).toBeGreaterThan(1);
      t.run(14);
      expect(v.state).toBe(STATE.seated);
      expect(apart(v.at, v.seat)).toBeLessThan(0.01);
      expect(v.body).toBe(b);
    });

    it('is out of the hero’s way at once, and out of the picture, whatever it is, however it was met', () => {
      const met = new Map<string, number[]>();
      const hid: number[] = [];
      for (const angle of [0, 0.5, 1, 1.5]) for (const beside of [-0.8, 0, 0.8]) for (const turn of [0, 0.7]) {
        const t = town();
        t.run(1);
        for (const v of t.traffic.vehicles) {
          if (!v.body || v.role === ROLE.boat || v.role === ROLE.hired || v.state !== STATE.seated || v.away > 60) continue;
          const all = met.get(v.spec.kind) ?? [];
          if (all.length >= 12) continue;
          met.set(v.spec.kind, all);
          const r = through(t, v, 20, angle * Math.PI, beside, turn);
          all.push(turn ? 0 : r.inTheWay);
          hid.push(r.inThePicture);
          if (all.length % 3 === 0) break;
        }
      }
      const all = [...met.values()].flat();
      expect(all.length).toBeGreaterThan(30);
      // A tenth of a second is what the hero's nose needs to be through it, at the most.
      expect(all.filter((x) => x > 0.1).length / all.length, JSON.stringify([...met])).toBeLessThan(0.08);
      expect(Math.max(...all)).toBeLessThan(0.4);
      // Seeing where one drives comes first: one in twenty may flit past the camera, and none stays there.
      expect(hid.filter((x) => x > 0.05).length / hid.length, JSON.stringify(hid)).toBeLessThan(0.05);
      expect(Math.max(...hid)).toBeLessThan(0.3);
    });

    it('flies lower the heavier it is, but even a bus flies', () => {
      const t = town();
      const flight = (kind: string): number => {
        const v = t.parked();
        const heavy = t.traffic.vehicles.find((x) => x.body && x.role !== ROLE.hired && x.state === STATE.seated && (kind === 'heavy' ? x.spec.mass >= 2 : false)) ?? v;
        return through(t, kind === 'heavy' ? heavy : v, 18).top;
      };
      const car = flight('car');
      const bus = flight('heavy');
      expect(bus).toBeGreaterThan(0.6);
      expect(bus).toBeLessThan(car);
    });

    it('only rocks when it is hired: whoever hired it wants it where it is', () => {
      const t = town();
      const b = t.traffic.hire('van')!;
      Object.assign(b.position, t.focus.position);
      t.run(0.1);
      const v = t.of(ROLE.hired)[0];
      b.onTouch!('crash', { x: b.forward.x * 16, y: b.forward.y * 16, z: b.forward.z * 16 });
      expect(v.state).toBe(STATE.seated);
      expect(b.mass).toBe(v.spec.mass);
      expect(t.events.filter((e) => e.type === 'vehicleHit')).toMatchObject([{ vehicle: 'van', how: 'crash' }]);
    });

    it('comes off the hero if it tumbles into them', () => {
      const t = town();
      const v = t.parked();
      const b = v.body!;
      const p = t.focus.position;
      const toHero = () => {
        const a = v.at;
        const d = { x: p.x - a.x, y: p.y - a.y, z: p.z - a.z };
        const h = d.x * a.ux + d.y * a.uy + d.z * a.uz;
        const x = d.x - a.ux * h, y = d.y - a.uy * h, z = d.z - a.uz * h, l = Math.hypot(x, y, z);
        return { x: x / l, y: y / l, z: z / l, l };
      };
      // Somebody else runs into it, and it slides off towards the hero, who stands three metres from it.
      const a = v.at;
      Object.assign(p, { x: a.x + a.rx * 3 + a.ux, y: a.y + a.ry * 3 + a.uy, z: a.z + a.rz * 3 + a.uz });
      t.run(FRAME);
      const way = toHero();
      t.traffic.push(b.id, { x: way.x * 9, y: way.y * 9, z: way.z * 9 }, { ...v.at });
      t.run(FRAME);
      expect(v.state).toBe(STATE.loose);
      const closing = () => {
        const d = toHero();
        return b.velocity.x * d.x + b.velocity.y * d.y + b.velocity.z * d.z;
      };
      t.run(0.05);
      const came = closing();
      expect(came).toBeGreaterThan(4);
      const d = toHero();
      b.onTouch!('glance', { x: -d.x * came, y: -d.y * came, z: -d.z * came });
      t.run(FRAME * 2);
      expect(closing()).toBeLessThan(-1);
      const near = toHero().l;
      t.run(0.3);
      expect(toHero().l).toBeGreaterThan(near);
      // Down on its head: off it goes again, and to one side.
      v.air = 1.2;
      b.onTouch!('glance', { x: v.at.ux * 6, y: v.at.uy * 6, z: v.at.uz * 6 });
      t.run(FRAME);
      expect(v.air).toBeGreaterThan(1.22);
      // And so does one that only drives on its way, and a bus as well.
      const bus = t.of(ROLE.road).filter((x) => x.body && x.state === STATE.seated).sort((x, y) => y.spec.mass - x.spec.mass)[0];
      const f = bus.at;
      bus.body!.onTouch!('glance', { x: -f.fx * 7, y: -f.fy * 7, z: -f.fz * 7 });
      expect(bus.state).toBe(STATE.loose);
      t.run(FRAME * 2);
      const on = bus.body!.velocity;
      expect(on.x * f.fx + on.y * f.fy + on.z * f.fz).toBeLessThan(3);
    });

    it('does not come back into a place the hero is standing in', () => {
      const t = town();
      const v = t.parked();
      const place = { ...v.seat };
      through(t, v, 16);
      Object.assign(t.focus.position, { x: place.x + place.ux, y: place.y + place.uy, z: place.z + place.uz });
      t.run(15);
      expect(v.state).not.toBe(STATE.seated);
      expect(apart(v.at, place)).toBeGreaterThan(4);
      stand(t.focus, 140, 2);
      t.run(12);
      expect(v.state).toBe(STATE.seated);
    });

    it('tells who has to jump', () => {
      const t = town();
      const v = t.parked();
      const a = v.at;
      const flying: number[] = [];
      const look = () => t.traffic.hurtling((at) => void flying.push(apart(at, v.at)));
      look();
      expect(flying).toHaveLength(0);
      v.body!.onTouch!('crash', { x: a.fx * 16, y: a.fy * 16, z: a.fz * 16 });
      t.run(FRAME);
      look();
      expect(flying).toEqual([0]);
    });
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
