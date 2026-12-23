/**
 * The loose things: laid out the same way every time and out of everybody's way; struck, they fly,
 * come down on the ground and not in it, lie still, and are back in their places once nobody looks.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { LifeFocus, PropHit, PropKind } from '../../src/contracts/life';
import type { Vec3 } from '../../src/contracts/world';
import { CityProps, createProps } from '../../src/life/props/index';
import { layProps, type Spot } from '../../src/life/props/place';
import { PROP, PROPS } from '../../src/life/props/specs';
import { townOf, type Town } from '../../src/life/town';
import { GROUND_RADIUS, frameAt, localToChart, newFrame } from '../../src/world/chart';
import { FRAME, SEED, activeNear, apart, bareGround, cityPlan, focusAt, height, lifeContext, stand, type Wall } from './helpers';

const run = <T>(g: Generator<void, T>): T => {
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
};
let town: Town;
const lay = (): Spot[] => {
  const out: Spot[] = [];
  run(layProps(town, cityPlan().layout, bareGround(), SEED, out));
  return out;
};
const hits = (): PropHit[] => Array.from({ length: 16 }, () => ({ kind: 'bin', position: { x: 0, y: 0, z: 0 }, speed: 0 }) as PropHit);
const chart = (p: Vec3): { x: number; z: number } => localToChart(p.x, p.y, p.z, { x: 0, y: 0, z: 0 });

interface Stage {
  props: CityProps;
  focus: LifeFocus;
  events: ReturnType<typeof lifeContext>['events'];
  bodies: ReturnType<typeof lifeContext>['bodies'];
  pass: (seconds: number, each?: () => void) => void;
}

/** The whole city's props with the hero next to one of a kind that stands alone. */
function stage(o: { tier?: 'low' | 'medium' | 'high' | 'ultra'; beside?: PropKind; walls?: Wall[]; sea?: (p: Vec3) => boolean } = {}): Stage & { spot: Spot; index: number } {
  const { ctx, events, bodies } = lifeContext(o.tier ?? 'high', bareGround(o.walls, o.sea));
  const props = createProps(ctx) as CityProps;
  props.later.finish();
  // One with nothing else within three metres, so that what happens is about this one.
  const kind = PROP[o.beside ?? 'bin'];
  const index = props.spots.findIndex((s) => s.kind === kind && s.version === 0 && !props.spots.some((q) => q !== s && apart(q, s) < 3));
  const spot = props.spots[index];
  const at = chart(spot);
  const focus = focusAt(at.x - 5, at.z);
  const pass = (seconds: number, each?: () => void): void => {
    for (let t = 0; t < seconds; t += FRAME) {
      focus.time += FRAME;
      props.update(FRAME, focus);
      each?.();
    }
  };
  pass(FRAME);
  return { props, focus, events, bodies, pass, spot, index };
}

/** A blow through the middle of the thing at `s`, eastwards. */
function blow(props: CityProps, s: Readonly<Spot>, speed: number, slapped: boolean, out = hits(), radius = 0.6): number {
  const at = chart(s);
  const f = frameAt(at.x, at.z, newFrame());
  const h = PROPS[s.kind].kind === 'sign' && s.version === 0 ? 1.6 : PROPS[s.kind].com;
  const p = { x: s.x + s.ux * h + f.south.x * 0.12, y: s.y + s.uy * h + f.south.y * 0.12, z: s.z + s.uz * h + f.south.z * 0.12 };
  const v = { x: f.east.x * speed, y: f.east.y * speed, z: f.east.z * speed };
  return props.strike(p, radius, v, slapped, out);
}

beforeAll(() => {
  town = run(townOf(cityPlan().layout, SEED));
});

describe('where the loose things stand', () => {
  it('is the same for a seed, in every part of town, hundreds of them', () => {
    const a = lay(), b = lay();
    expect(a.length).toBeGreaterThan(3000);
    expect(b).toEqual(a);
    const kinds = new Set(a.map((s) => PROPS[s.kind].kind));
    // The story brings the letters, the clamps and the gloves itself.
    for (const { kind } of PROPS) if (!['letter', 'clamp', 'glove'].includes(kind)) expect(kinds, kind).toContain(kind);
  });

  it('is on the paving, and off the carriageway but for the roadworks', () => {
    const at = { x: 0, y: 0, z: 0 };
    for (const s of lay()) {
      localToChart(s.x, s.y, s.z, at);
      const floor = town.ground.over(at.x, at.z);
      expect(height(s) - floor).toBeGreaterThan(-0.01);
      expect(height(s) - floor).toBeLessThan(1.3);
      if (!s.works) expect(floor, `${PROPS[s.kind].kind} at ${at.x.toFixed(0)}, ${at.z.toFixed(0)}`).toBeGreaterThan(0.01);
    }
  });
});

describe('a blow', () => {
  it('sends it flying and tells everybody how fast', () => {
    const { props, events, spot, index } = stage();
    const out = hits();
    expect(blow(props, spot, 18, true, out)).toBe(1);
    expect(out[0].kind).toBe('bin');
    const told = events.filter((e) => e.type === 'propHit');
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ prop: 'bin', slapped: true });
    expect(told[0].type === 'propHit' && told[0].speed).toBeGreaterThan(12);
    const l = props.loose.find((q) => q.spot === index)!;
    expect(l.on && l.awake).toBe(true);
    // Not again by the same blow.
    expect(blow(props, spot, 18, true)).toBe(0);
  });

  it('is generous: up over a car, and hanging there', () => {
    const { props, spot, index, pass } = stage();
    blow(props, spot, 20, false);
    const l = props.loose.find((q) => q.spot === index)!;
    let top = 0, air = 0;
    pass(3, () => {
      const h = height(l);
      top = Math.max(top, h);
      if (h > 0.9) air += FRAME;
    });
    expect(top).toBeGreaterThan(2.4);
    expect(top).toBeLessThan(9);
    expect(air).toBeGreaterThan(0.9);
  });

  it.each(PROPS.filter((s) => s.kind !== 'balloon').map((s) => s.kind))('ends with the %s lying still, on the ground and not in it', (kind) => {
    const { props, focus, pass, spot } = stage();
    const at = chart(spot);
    const f = frameAt(at.x, at.z, newFrame());
    const p = { x: spot.x + f.up.x * 1.5, y: spot.y + f.up.y * 1.5, z: spot.z + f.up.z * 1.5 };
    const id = props.spawn(kind, p, { x: f.east.x * 9 + f.up.x * 5, y: f.east.y * 9 + f.up.y * 5, z: f.east.z * 9 + f.up.z * 5 });
    expect(id).toBeGreaterThanOrEqual(0);
    const where = { x: 0, y: 0, z: 0 };
    pass(1, () => {
      props.where(id, where);
      Object.assign(focus.position, where);
      expect(height(where)).toBeGreaterThan(-0.02);
    });
    // Balls are allowed to take their time.
    pass(kind === 'football' ? 45 : 14, () => {
      if (props.where(id, where)) expect(height(where)).toBeGreaterThan(-0.02);
    });
    const l = props.loose.find((q) => q.on && q.kept)!;
    expect(l.spec.kind).toBe(kind);
    expect(l.awake).toBe(false);
    expect(l.clearance()).toBeGreaterThan(-0.05);
    expect(l.clearance()).toBeLessThan(0.05);
  });

  it('does not push anything through a wall', () => {
    const free = stage();
    const at = chart(free.spot);
    const f = frameAt(at.x, at.z, newFrame());
    // Three metres down the way it goes.
    const n = { x: -f.east.x, y: -f.east.y, z: -f.east.z };
    const d = n.x * (free.spot.x + f.east.x * 3) + n.y * (free.spot.y + f.east.y * 3) + n.z * (free.spot.z + f.east.z * 3);
    const { props, pass } = stage({ walls: [{ n, d }] });
    const spot = props.spots.reduce((a, b) => (apart(b, free.spot) < apart(a, free.spot) ? b : a));
    blow(props, spot, 24, true);
    const l = props.loose.find((q) => q.on)!;
    pass(5, () => expect(l.x * n.x + l.y * n.y + l.z * n.z - d).toBeGreaterThan(0.02));
  });

  it('turns a street sign on its post and leaves it standing', () => {
    const { props, events, spot, index, pass } = stage({ beside: 'sign' });
    expect(blow(props, spot, 12, true)).toBe(1);
    expect(events.filter((e) => e.type === 'propHit')).toHaveLength(1);
    expect(props.loose.some((l) => l.spot === index)).toBe(false);
    pass(8);
    expect(props.loose.some((l) => l.on)).toBe(false);
    // Driven into, it comes along like everything else.
    blow(props, spot, 16, false);
    expect(props.loose.some((l) => l.spot === index)).toBe(true);
  });

  it('opens a hydrant: a fountain at its foot, for a while', () => {
    const { props, spot, pass } = stage({ beside: 'hydrant' });
    const out = [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }];
    expect(props.fountains(spot, 9, out)).toBe(0);
    blow(props, spot, 15, false);
    pass(1);
    expect(props.fountains(spot, 9, out)).toBe(1);
    expect(apart(out[0], spot)).toBeLessThan(0.1);
    expect(props.fountains({ x: spot.x * 1.1, y: spot.y * 1.1, z: spot.z * 1.1 }, 9, out)).toBe(0);
    pass(28);
    expect(props.fountains(spot, 9, out)).toBe(0);
    expect(props.counts.fountains).toBe(0);
  });

  it('splits a melon in two and pops a balloon', () => {
    const { props, spot, pass } = stage();
    const f = frameAt(chart(spot).x, chart(spot).z, newFrame());
    const lifted = (h: number): Vec3 => ({ x: spot.x + f.up.x * h, y: spot.y + f.up.y * h, z: spot.z + f.up.z * h });
    props.spawn('melon', lifted(1.6), { x: 0, y: 0, z: 0 });
    props.spawn('balloon', lifted(4), { x: 0, y: 0, z: 0 });
    pass(0.6);
    const melon = props.loose.find((l) => l.on && l.spec.kind === 'melon')!, balloon = props.loose.find((l) => l.on && l.spec.kind === 'balloon')!;
    const v = { x: f.east.x * 20, y: f.east.y * 20, z: f.east.z * 20 };
    props.strike({ x: melon.x, y: melon.y, z: melon.z }, 0.6, v, true, hits());
    props.strike({ x: balloon.x, y: balloon.y, z: balloon.z }, 0.6, v, true, hits());
    pass(0.4);
    expect(props.loose.filter((l) => l.on && l.spec.kind === 'melon' && l.version === 1)).toHaveLength(2);
    expect(props.loose.filter((l) => l.on && l.spec.kind === 'balloon')).toHaveLength(0);
    expect(props.counts.bits).toBeGreaterThan(5);
  });

  it('that lands on a pile brings the pile down', () => {
    const { props, focus, pass } = stage();
    const i = props.spots.findIndex((s) => s.kind === PROP.crate && s.pile >= 0);
    const at = chart(props.spots[i]);
    stand(focus, at.x - 5, at.z);
    pass(0.3);
    const pile = props.spots.filter((s) => s.pile === props.spots[i].pile).length;
    expect(pile).toBeGreaterThan(1);
    blow(props, props.spots[i], 16, false, hits(), 0.4);
    pass(0.5);
    expect(props.loose.filter((l) => l.on).length).toBeGreaterThanOrEqual(pile - 1);
  });
});

describe('afterwards', () => {
  it('everything is back in its place, but never before somebody’s eyes', () => {
    const { props, focus, pass, spot, index } = stage();
    const home = chart(spot);
    blow(props, spot, 20, false);
    pass(10);
    const l = props.loose.find((q) => q.spot === index)!;
    expect(l.on).toBe(true);
    // Sixty metres off, looking at it: it stays where it fell.
    stand(focus, home.x - 60, home.z);
    pass(6);
    expect(l.on && l.spot === index).toBe(true);
    // Round the corner and away.
    stand(focus, home.x + 130, home.z);
    pass(2);
    expect(props.loose.some((q) => q.on && q.spot === index)).toBe(false);
    stand(focus, home.x - 5, home.z);
    pass(1);
    expect(blow(props, spot, 20, false)).toBe(1);
  });

  it('handles know theirs until it is removed, and nobody else’s', () => {
    const { props, pass, spot, focus } = stage();
    const p = { x: spot.x * 1.004, y: spot.y * 1.004, z: spot.z * 1.004 };
    const still = { x: 0, y: 0, z: 0 };
    const a = props.spawn('hat', p, still), b = props.spawn('clamp', p, still);
    const out = { x: 0, y: 0, z: 0 };
    expect(a).not.toBe(b);
    expect(props.where(a, out)).toBe(true);
    pass(2);
    props.remove(a);
    pass(1.5);
    expect(props.where(a, out)).toBe(false);
    expect(props.where(b, out)).toBe(true);
    expect(props.where(-1, out)).toBe(false);
    // The one that gets its place gets another number.
    const c = props.spawn('duck', p, still);
    expect(c).not.toBe(a);
    expect(props.where(a, out)).toBe(false);
    // Out of town for a long time: let go.
    const at = chart(spot);
    stand(focus, at.x + 200, at.z);
    pass(65);
    expect(props.where(b, out)).toBe(false);
  });
});

describe('in numbers', () => {
  it.each([['low', 48, 20], ['medium', 60, 24], ['high', 120, 48]] as const)('keeps to what the %s tier can carry', (tier, loose, awake) => {
    const { props, pass, focus, bodies } = stage({ tier });
    let most = 0, moving = 0, struck = 0;
    // From one end of town to the other at 40 m/s, through everything within four metres.
    const f = frameAt(0, 0, newFrame());
    const v = { x: f.east.x * 40, y: f.east.y * 40, z: f.east.z * 40 };
    const out = hits();
    let x = -300;
    pass(15, () => {
      const c = props.counts;
      most = Math.max(most, c.loose);
      moving = Math.max(moving, c.awake);
      x += 40 * FRAME;
      stand(focus, x, 60 * Math.sin(x / 40));
      struck += props.strike(focus.position, 4, v, false, out);
    });
    expect(struck).toBeGreaterThan(40);
    expect(most).toBeLessThanOrEqual(loose);
    expect(moving).toBeLessThanOrEqual(awake);
    // They are not bodies: the registry is for what carries the hero.
    expect(activeNear(bodies, focus.position, 1000)).toHaveLength(0);
  });

  it('is the same twice', () => {
    const story = (): number[] => {
      const { props, pass, spot } = stage();
      blow(props, spot, 19, true);
      pass(4);
      return props.loose.filter((l) => l.on).flatMap((l) => [l.kind, l.x, l.y, l.z, l.ux, l.uy, l.uz]);
    };
    expect(story()).toEqual(story());
  });

  it('goes up when the Moon calls, and comes down again', () => {
    const { props, focus, pass, spot, index } = stage();
    blow(props, spot, 14, false);
    pass(14);
    const l = props.loose.find((q) => q.spot === index)!;
    expect(l.awake).toBe(false);
    const before = height(l);
    focus.lift = 1;
    pass(9);
    expect(height(l)).toBeGreaterThan(before + 0.8);
    expect(height(l)).toBeLessThan(25);
    focus.lift = 0;
    pass(9);
    expect(height(l)).toBeLessThan(1.2);
    expect(height(l) + GROUND_RADIUS).toBeGreaterThan(GROUND_RADIUS);
  });
});
