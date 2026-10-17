import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, newInputFrame, type GameEvent, type Hand, type InputEvent, type InputFrame } from '../../src/contracts/game';
import { SimAdapter } from '../../src/app/sim';
import { CITY_LOOP_START, chartSpawn } from '../../src/sim';
import { buildPlaceholderWorld } from '../../src/world/placeholder';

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
