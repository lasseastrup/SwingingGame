import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, newInputFrame, type GameEvent, type Hand, type InputEvent, type InputFrame } from '../../src/contracts/game';
import { SimAdapter, newPose } from '../../src/app/sim';
import { CITY_LOOP_START, chartSpawn } from '../../src/sim';
import { buildPlaceholderWorld } from '../../src/world/placeholder';
import { at, axes, chartBox, openWorld } from '../sim/helpers';

const world = buildPlaceholderWorld(1);

/** On the stand-in's avenue, where both hands have something to fire at (its spawn roof is its tallest). */
function adapter(onRoof = false): SimAdapter {
  const spawn = onRoof ? world.spawn : chartSpawn(CITY_LOOP_START[0], CITY_LOOP_START[1]);
  return new SimAdapter(world.query, spawn, { ...DEFAULT_SETTINGS });
}

/** Which fingers are on the glass, as the input layer tracks them across frames. */
type Fingers = Record<Hand, boolean>;

/** The input layer's frame: these presses and releases, and the hands down once they happened. */
function frame(events: InputEvent[] = [], fingers: Fingers = { left: false, right: false }): InputFrame {
  const f = newInputFrame();
  f.events = events;
  for (const e of events) fingers[e.hand] = e.kind === 'press';
  f.left.down = fingers.left;
  f.right.down = fingers.right;
  return f;
}

/** Advance `seconds` of game time in 60 Hz frames, gathering the events. */
function play(a: SimAdapter, seconds: number, out: GameEvent[], wall = { ms: 0 }, fingers?: Fingers): void {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    wall.ms += 1000 / 60;
    a.advance(frame([], fingers), 1 / 60, wall.ms);
    out.push(...a.events);
  }
}

/** Press `hand` in a frame of its own, 5 ms before the frame. */
function press(a: SimAdapter, hand: Hand, out: GameEvent[], wall: { ms: number }, fingers: Fingers): void {
  wall.ms += 1000 / 60;
  a.advance(frame([{ hand, kind: 'press', time: wall.ms - 5 }], fingers), 1 / 60, wall.ms);
  out.push(...a.events);
}

describe('the simulation behind the shell', () => {
  it('runs on game time: a slow frame plays as the frame it was given', () => {
    const a = adapter();
    for (let i = 0; i < 60; i++) a.advance(frame(), 1 / 60, 1000 + i * 1000);
    expect(a.time).toBeCloseTo(1, 1);
  });

  it('keeps a press and its release in order however slow the frames are', () => {
    const a = adapter();
    const fingers: Fingers = { left: false, right: false };
    const events: GameEvent[] = [];
    // Frames a second apart on the wall clock, a tenth of a second in game time: the press lands
    // late in one frame and the release early in the next, which mapped naively would come first.
    a.advance(frame([], fingers), 0.1, 1000);
    a.advance(frame([{ hand: 'right', kind: 'press', time: 1900 }], fingers), 0.1, 2000);
    events.push(...a.events);
    for (let i = 0; i < 8; i++) {
      a.advance(frame(i === 0 ? [{ hand: 'right', kind: 'release', time: 2050 }] : [], fingers), 0.1, 3000 + i * 1000);
      events.push(...a.events);
    }
    const types = events.map((e) => e.type);
    expect(types).toContain('lineFired');
    // Released after the press: the line was let go (a tap: a zip, or a release), not left held.
    expect(types.some((t) => t === 'zip' || t === 'lineReleased')).toBe(true);
    expect(a.current.left.active || a.current.right.active).toBe(false);
  });

  it('stands the hero on the spawn roof with the snapshot contract filled in', () => {
    const a = adapter(true);
    const events: GameEvent[] = [];
    play(a, 0.5, events);
    const s = a.current;
    expect(s.supported).toBe(true);
    expect(s.mode).toBe('running');
    expect(s.altitude).toBeGreaterThan(5);
    expect(s.gaitPhase).toBe(0);
    expect(s.perfectStreak).toBe(0);
  });

  it('swings on a held press, with the line attached where it landed', () => {
    const a = adapter();
    const fingers: Fingers = { left: false, right: false };
    const events: GameEvent[] = [];
    const wall = { ms: 0 };
    play(a, 0.2, events, wall, fingers);
    press(a, 'right', events, wall, fingers);
    play(a, 0.8, events, wall, fingers);
    expect(a.current.right.active).toBe(true);
    const attached = events.find((e) => e.type === 'lineAttached');
    expect(attached).toBeDefined();
    if (attached?.type === 'lineAttached') {
      const n = attached.normal!;
      expect(Math.hypot(n.x, n.y, n.z)).toBeCloseTo(1, 3);
    }
    expect(a.current.supported).toBe(false);
    expect(a.current.gaitPhase).toBeGreaterThanOrEqual(0);
    expect(a.current.gaitPhase).toBeLessThan(1);
  });

  it('lets go of a hand whose release it never saw: a thumb lifted during a pause, or in the background', () => {
    const a = adapter();
    const fingers: Fingers = { left: false, right: false };
    const events: GameEvent[] = [];
    const wall = { ms: 0 };
    play(a, 0.2, events, wall, fingers);
    press(a, 'right', events, wall, fingers);
    play(a, 0.6, events, wall, fingers);
    expect(a.current.right.active).toBe(true);
    // Paused: the thumb leaves the glass, and the shell drops that frame's release with the rest of
    // the paused input, so the simulation still holds the hand.
    fingers.right = false;
    expect(a.sim.player.handDown('right')).toBe(true);
    // The first frame after the resume lets go of the line.
    events.length = 0;
    play(a, 0.1, events, wall, fingers);
    expect(a.sim.player.handDown('right')).toBe(false);
    expect(a.current.right.active).toBe(false);
    expect(events.some((e) => e.type === 'lineReleased' && e.hand === 'right')).toBe(true);
    // And the next press on that side is a press again, not ignored.
    events.length = 0;
    press(a, 'right', events, wall, fingers);
    play(a, 0.2, events, wall, fingers);
    expect(a.sim.player.handDown('right')).toBe(true);
    expect(events.some((e) => (e.type === 'lineFired' || e.type === 'lineFizzled') && e.hand === 'right')).toBe(true);
  });

  it('keeps a hand held while its finger stays down, frame after frame', () => {
    const a = adapter();
    const fingers: Fingers = { left: false, right: false };
    const events: GameEvent[] = [];
    const wall = { ms: 0 };
    play(a, 0.2, events, wall, fingers);
    press(a, 'left', events, wall, fingers);
    play(a, 1.5, events, wall, fingers);
    expect(a.sim.player.handDown('left')).toBe(true);
    expect(events.some((e) => e.type === 'lineReleased')).toBe(false);
  });

  it('reports a respawn, and puts the camera behind the hero again', () => {
    const a = adapter();
    const events: GameEvent[] = [];
    play(a, 0.2, events);
    events.length = 0;
    a.reset();
    play(a, 0.1, events);
    expect(events.map((e) => e.type)).toContain('respawned');
    const pose = a.rig.pose;
    const d = Math.hypot(pose.position.x - a.current.position.x, pose.position.y - a.current.position.y, pose.position.z - a.current.position.z);
    expect(d).toBeGreaterThan(1);
    expect(d).toBeLessThan(12);
  });
});

describe('the stick behind the shell (DESIGN §2.4)', () => {
  /** The camera's forward and right along the ground at the hero, as the adapter reads them. */
  function cameraAxes(a: SimAdapter): { fwd: number[]; right: number[] } {
    const p = a.rig.pose;
    const up = a.current.up;
    const f = [p.target.x - p.position.x, p.target.y - p.position.y, p.target.z - p.position.z];
    const fu = f[0] * up.x + f[1] * up.y + f[2] * up.z;
    const g = [f[0] - up.x * fu, f[1] - up.y * fu, f[2] - up.z * fu];
    const l = Math.hypot(g[0], g[1], g[2]);
    const fwd = g.map((c) => c / l);
    // Right = forward × up.
    const right = [fwd[1] * up.z - fwd[2] * up.y, fwd[2] * up.x - fwd[0] * up.z, fwd[0] * up.y - fwd[1] * up.x];
    return { fwd, right };
  }

  /** On the ground, settled: the direction the simulation is given for the stick at (x, y), and the camera's axes then. */
  function steerFor(x: number, y: number): { steer: number[]; axes: { fwd: number[]; right: number[] }; a: SimAdapter; wall: { ms: number } } {
    const a = adapter();
    a.setControls('stick');
    const wall = { ms: 0 };
    play(a, 1, [], wall);
    const axes = cameraAxes(a);
    wall.ms += 1000 / 60;
    const f = newInputFrame();
    f.stick.x = x;
    f.stick.y = y;
    a.advance(f, 1 / 60, wall.ms);
    const d = (a.sim.player as unknown as { stickDir: { x: number; y: number; z: number } }).stickDir;
    return { steer: [d.x, d.y, d.z], axes, a, wall };
  }

  const dot = (u: number[], w: number[]) => u[0] * w[0] + u[1] * w[1] + u[2] * w[2];

  it('turns the stick by the camera: up is where it looks along the ground, right its right', () => {
    const up = steerFor(0, 1);
    expect(dot(up.steer, up.axes.fwd)).toBeGreaterThan(0.999);
    const right = steerFor(1, 0);
    expect(dot(right.steer, right.axes.right)).toBeGreaterThan(0.999);
    const diag = steerFor(-0.5, 0.5);
    expect(dot(diag.steer, diag.axes.right)).toBeCloseTo(-Math.SQRT1_2, 3);
    // Held up, the hero runs that way.
    const { a, wall } = up;
    for (let i = 0; i < 30; i++) {
      wall.ms += 1000 / 60;
      const f = newInputFrame();
      f.stick.y = 1;
      a.advance(f, 1 / 60, wall.ms);
    }
    const v = a.current.velocity;
    const speed = Math.hypot(v.x, v.y, v.z);
    expect(dot([v.x / speed, v.y / speed, v.z / speed], up.axes.fwd)).toBeGreaterThan(0.98);
  });

  /** On open ground at full speed, and then the thumb this far over to the left (deg) with SLAP held, for `seconds`. */
  function slide(over: number, seconds: number): { events: GameEvent[]; longest: number } {
    const a = new SimAdapter(openWorld(), chartSpawn(CITY_LOOP_START[0], CITY_LOOP_START[1]), { ...DEFAULT_SETTINGS });
    a.setControls('stick');
    const events: GameEvent[] = [];
    let longest = 0, now = 0;
    for (let i = 0; i < (2 + seconds) * 60; i++) {
      const f = newInputFrame();
      const turns = i >= 120;
      f.stick.x = turns ? -Math.sin((over * Math.PI) / 180) : 0;
      f.stick.y = turns ? Math.cos((over * Math.PI) / 180) : 1;
      f.slap.down = turns;
      if (i === 120) f.slaps = [{ kind: 'press', time: ((i + 1) * 1000) / 60 - 5 }];
      a.advance(f, 1 / 60, ((i + 1) * 1000) / 60);
      events.push(...a.events);
      now = a.current.drift !== 0 ? now + 1 / 60 : 0;
      longest = Math.max(longest, now);
    }
    return { events, longest };
  }

  it('slides round and round for as long as the thumb is held over, and comes out of it where a thumb half over points', () => {
    // (The camera comes round after the car, and so does where the thumb points: a held slide never quite gets there.)
    const held = slide(95, 2.4);
    expect(held.longest).toBeGreaterThan(2.2);
    expect(held.events.filter((e) => e.type === 'driftStart')).toHaveLength(1);
    expect(held.events.some((e) => e.type === 'driftLevel' && e.level === 3)).toBe(true);
    const half = slide(50, 2.4);
    expect(half.longest).toBeLessThan(1);
    expect(half.events.some((e) => e.type === 'boost')).toBe(true);
  });

  it('turns about every time the thumb is pulled back, whether it was up in between or only off the glass', () => {
    const a = new SimAdapter(openWorld(), chartSpawn(CITY_LOOP_START[0], CITY_LOOP_START[1]), { ...DEFAULT_SETTINGS });
    a.setControls('stick');
    let i = 0;
    const drive = (y: number, seconds: number): number[] => {
      for (const end = i + seconds * 60; i < end; i++) {
        const f = newInputFrame();
        f.stick.y = y;
        a.advance(f, 1 / 60, ((i + 1) * 1000) / 60);
      }
      const v = a.current.velocity;
      const l = Math.hypot(v.x, v.y, v.z);
      return [v.x / l, v.y / l, v.z / l];
    };
    const there = drive(1, 1.5);
    const back = drive(-1, 1.5);
    expect(dot(back, there)).toBeLessThan(-0.95);
    drive(0, 0.3);
    expect(dot(drive(-1, 1.5), there)).toBeGreaterThan(0.95);
  });

  it('turns about in full swing as well, once, and goes on that way for as long as the thumb is left back', () => {
    const a = adapter();
    a.setControls('stick');
    const wall = { ms: 0 };
    const seen = { spin: 0, last: null as number[] | null };
    const pose = newPose();
    /** HAND held and the thumb there, for so long: which way the car went over the last second. */
    const go = (y: number, seconds: number): number[] => {
      let from = a.current.position;
      for (let i = 0; i < seconds * 60; i++) {
        if (i === (seconds - 1) * 60) from = { ...a.current.position };
        wall.ms += 1000 / 60;
        const f = newInputFrame();
        if (!a.sim.player.actionDown() && i === 0) f.actions = [{ kind: 'press', time: wall.ms - 5 }];
        f.action.down = true;
        f.stick.y = y;
        a.advance(f, 1 / 60, wall.ms);
        // How far the view has turned in all, one way or the other.
        a.cameraPose(pose);
        const { up } = a.current;
        const l = pose.target.clone().sub(pose.position);
        const h = l.addScaledVector(new THREE.Vector3().copy(up), -l.dot(up)).normalize().toArray();
        if (seen.last) seen.spin += (Math.acos(Math.min(1, dot(h, seen.last))) * 180) / Math.PI;
        seen.last = h;
      }
      const p = a.current.position;
      const d = [p.x - from.x, p.y - from.y, p.z - from.z];
      const n = Math.hypot(d[0], d[1], d[2]);
      return d.map((c) => c / n);
    };
    const there = go(1, 3);
    seen.spin = 0;
    expect(dot(go(-1, 3), there)).toBeLessThan(-0.8);
    expect(dot(go(-1, 3), there)).toBeLessThan(-0.8);
    expect(seen.spin).toBeLessThan(270);
    // And up again is on, that way.
    expect(dot(go(1, 2), there)).toBeLessThan(-0.8);
  });

  it('jumps on a tap of the action button, through the frame timing like a hand', () => {
    const a = adapter();
    a.setControls('stick');
    const wall = { ms: 0 };
    const events: GameEvent[] = [];
    play(a, 1, events, wall);
    wall.ms += 1000 / 60;
    const f = newInputFrame();
    f.actions = [{ kind: 'press', time: wall.ms - 5 }];
    f.action.down = true;
    a.advance(f, 1 / 60, wall.ms);
    events.push(...a.events);
    wall.ms += 1000 / 60;
    const g = newInputFrame();
    g.actions = [{ kind: 'release', time: wall.ms - 5 }];
    a.advance(g, 1 / 60, wall.ms);
    events.push(...a.events);
    play(a, 0.2, events, wall);
    expect(events.some((e) => e.type === 'leap')).toBe(true);
    expect(events.some((e) => e.type === 'lineFired')).toBe(false);
    expect(a.current.supported).toBe(false);
  });

  it('a thumb that is on HAND from before a scene counts again, once the stick is pushed as well', () => {
    const a = adapter();
    a.setControls('stick');
    const wall = { ms: 0 };
    const events: GameEvent[] = [];
    play(a, 1, events, wall);
    events.length = 0;
    // The scene is over, and the thumb came down on the button while it lasted: the simulation has not heard of it.
    const held = (seconds: number, stick: number) => {
      for (let i = 0; i < Math.round(seconds * 60); i++) {
        wall.ms += 1000 / 60;
        const f = newInputFrame();
        f.action.down = true;
        f.stick.y = stick;
        a.advance(f, 1 / 60, wall.ms);
        events.push(...a.events);
      }
    };
    const pressed = () => events.some((e) => e.type === 'leap' || e.type === 'lineFired');
    // Whoever only holds it, as one does to skip the scene, wants nothing of the car.
    held(1.5, 0);
    expect(pressed()).toBe(false);
    held(0.3, 1);
    expect(pressed()).toBe(false);
    held(0.4, 1);
    expect(pressed()).toBe(true);
    expect(a.sim.player.actionDown()).toBe(true);
    // And up it comes, as ever.
    play(a, 0.1, events, wall);
    expect(a.sim.player.actionDown()).toBe(false);
  });
});

describe('the thumb at a house, behind the shell (DESIGN §3.12)', () => {
  type V = { x: number; y: number; z: number };
  const dot = (u: V, w: V) => u.x * w.x + u.y * w.y + u.z * w.z;
  const unit = (u: V): V => {
    const l = Math.hypot(u.x, u.y, u.z);
    return { x: u.x / l, y: u.y / l, z: u.z / l };
  };
  /** Where the simulation was last told that the car is to go, and where the thumb points. */
  const told = (a: SimAdapter) => a.sim.player as unknown as { stickDir: V; thumbDir: V };

  it('leaves what the thumb points at alone, whatever the road makes of the steering', () => {
    const a = adapter();
    a.setControls('stick');
    const wall = { ms: 0 };
    play(a, 1, [], wall);
    // On the avenue, with the thumb 10° to the right: on the road that is hardly a turn at all.
    const f = newInputFrame();
    f.stick.x = Math.sin((10 * Math.PI) / 180);
    f.stick.y = Math.cos((10 * Math.PI) / 180);
    const { position, target } = a.rig.pose;
    const { up } = a.current;
    const fwd = { x: target.x - position.x, y: target.y - position.y, z: target.z - position.z };
    const lift = dot(fwd, up);
    const ahead = unit({ x: fwd.x - up.x * lift, y: fwd.y - up.y * lift, z: fwd.z - up.z * lift });
    wall.ms += 1000 / 60;
    a.advance(f, 1 / 60, wall.ms);
    const off = (d: V): number => (Math.acos(Math.min(1, dot(unit(d), ahead))) * 180) / Math.PI;
    expect(off(told(a).thumbDir)).toBeCloseTo(10, 1);
    expect(off(told(a).stickDir)).toBeLessThan(9);
  });

  /** On the road at (0, 12), its nose to `nose`, with a house 38 m high to the north; the thumb where the house is on the glass, and HAND. */
  function up(nose: number, x: number, y: number, held = 0.1): { a: SimAdapter; events: GameEvent[]; high: number } {
    const { east, south } = axes(0, 12);
    const p = at(0, 0.65, 12);
    const heading = { x: east.x * Math.cos(nose) - south.x * Math.sin(nose), y: east.y * Math.cos(nose) - south.y * Math.sin(nose), z: east.z * Math.cos(nose) - south.z * Math.sin(nose) };
    const a = new SimAdapter(openWorld([chartBox(-20, 20, 0, 38, -24, 0)]), { position: { x: p.x, y: p.y, z: p.z }, heading }, { ...DEFAULT_SETTINGS });
    a.setControls('stick');
    const events: GameEvent[] = [];
    let high = 0;
    for (let i = 1; i <= 60 * 5; i++) {
      const f = newInputFrame();
      const since = i / 60 - 0.5;
      const pushed = since >= -0.1 && since < 2.6;
      f.stick.x = pushed ? x : 0;
      f.stick.y = pushed ? y : 0;
      const time = (i * 1000) / 60;
      if (Math.abs(since) < 1e-6) f.actions = [{ kind: 'press', time: time - 5 }];
      else if (Math.abs(since - held) < 1e-6) f.actions = [{ kind: 'release', time: time - 5 }];
      f.action.down = since >= 0 && since < held;
      a.advance(f, 1 / 60, time);
      events.push(...a.events);
      high = Math.max(high, a.current.altitude);
    }
    return { a, events, high };
  }

  it('takes the car up a house ahead, beside it or behind it, though the view turns to that house on the way', () => {
    // The nose north, west, east and south, and the thumb at the house each time.
    for (const [nose, x, y] of [[90, 0, 1], [180, 1, 0], [0, -1, 0], [-90, 0, -1]] as const) {
      const { a, events, high } = up((nose * Math.PI) / 180, x, y);
      const name = `the nose at ${nose}°`;
      expect(events.filter((e) => e.type === 'haul'), name).toHaveLength(1);
      expect(high, name).toBeGreaterThan(38.5);
      expect(a.current.supported, name).toBe(true);
      expect(a.current.altitude, name).toBeGreaterThan(37);
    }
  });
});
