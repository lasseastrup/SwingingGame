import { describe, expect, it } from 'vitest';
import type { GameEvent, Hand } from '../../src/contracts/game';
import { newPlayerSnapshot } from '../../src/contracts/game';
import { TutorialMachine, type TutorialStep } from '../../src/ui/tutorial';
import { standardTutorial } from '../../src/ui/tutorialScript';

const released = (hand: Hand, perfect = false, boost = 0): GameEvent => ({ type: 'lineReleased', hand, quality: 0.5, perfect, boost, streak: 0 });

function run(m: TutorialMachine, seconds: number, dt = 1 / 60): void {
  for (let t = 0; t < seconds; t += dt) m.update(dt);
}

describe('TutorialMachine', () => {
  it('walks prompt → praise → next prompt → done', () => {
    let flag = false;
    const finished: boolean[] = [];
    const phases: string[] = [];
    const steps: TutorialStep[] = [
      { id: 'one', side: 'right', icon: 'hold', text: 'One', check: () => flag },
      { id: 'two', side: 'left', icon: 'tap', text: 'Two', onEvent: (e) => e.type === 'zip' },
    ];
    const m = new TutorialMachine(steps, { onFinish: (s) => finished.push(s), onChange: (t) => phases.push(`${t.phase}:${t.index}`) });
    expect(m.phase).toBe('idle');
    m.start();
    expect(m.phase).toBe('prompt');
    expect(m.step?.id).toBe('one');
    run(m, 2);
    expect(m.phase).toBe('prompt'); // condition not met yet
    flag = true;
    m.update(1 / 60);
    expect(m.phase).toBe('praise');
    expect(m.praiseText).toBe('Nice!');
    run(m, 1);
    expect(m.step?.id).toBe('two');
    m.event({ type: 'zip', hand: 'left' });
    run(m, 0.7); // the event counts once the prompt has been up its minimum time
    expect(m.phase).toBe('praise');
    run(m, 1);
    expect(m.phase).toBe('done');
    expect(finished).toEqual([false]);
    expect(phases).toEqual(['prompt:0', 'praise:0', 'prompt:1', 'praise:1', 'done:1']);
  });

  it('keeps a prompt up for its minimum time even when already satisfied', () => {
    const m = new TutorialMachine([{ id: 'x', side: 'center', icon: 'info', text: 'x', check: () => true, minTime: 1 }]);
    m.start();
    run(m, 0.5);
    expect(m.phase).toBe('prompt');
    run(m, 0.6);
    expect(m.phase).toBe('praise');
  });

  it('needs a held condition to stay true for its whole hold time', () => {
    let on = true;
    const m = new TutorialMachine([{ id: 'h', side: 'right', icon: 'hold', text: 'h', check: () => on, hold: 0.5, minTime: 0 }]);
    m.start();
    run(m, 0.3);
    on = false;
    m.update(1 / 60); // let go early: the clock restarts
    on = true;
    run(m, 0.3);
    expect(m.phase).toBe('prompt');
    run(m, 0.3);
    expect(m.phase).toBe('praise');
  });

  it('moves on quietly after a step times out', () => {
    const finished: boolean[] = [];
    const m = new TutorialMachine(
      [
        { id: 'a', side: 'both', icon: 'turn', text: 'a', check: () => false, timeout: 2 },
        { id: 'b', side: 'both', icon: 'turn', text: 'b', check: () => false, timeout: 1 },
      ],
      { onFinish: (s) => finished.push(s) },
    );
    m.start();
    run(m, 1.9);
    expect(m.step?.id).toBe('a');
    run(m, 0.2);
    expect(m.step?.id).toBe('b');
    expect(m.phase).toBe('prompt');
    run(m, 1.1);
    expect(m.phase).toBe('done');
    expect(finished).toEqual([false]);
  });

  it('ignores events outside a prompt', () => {
    const m = new TutorialMachine([{ id: 'z', side: 'both', icon: 'tap', text: 'z', onEvent: (e) => e.type === 'zip', minTime: 0 }]);
    m.event({ type: 'zip', hand: 'left' }); // before start
    m.start();
    m.update(0.1);
    expect(m.phase).toBe('prompt');
  });

  it('can be skipped, once, and reports it', () => {
    const finished: boolean[] = [];
    const m = new TutorialMachine([{ id: 'a', side: 'left', icon: 'hold', text: 'a', check: () => false }], { onFinish: (s) => finished.push(s) });
    m.skip(); // not started: nothing to skip
    m.start();
    m.skip();
    m.skip();
    expect(m.phase).toBe('done');
    expect(m.skipped).toBe(true);
    expect(finished).toEqual([true]);
  });

  it('finishes straight away with no steps, and can restart after reset', () => {
    const finished: boolean[] = [];
    const m = new TutorialMachine([], { onFinish: (s) => finished.push(s) });
    m.start();
    expect(m.phase).toBe('done');
    expect(finished).toEqual([false]);
    m.reset();
    expect(m.phase).toBe('idle');
    expect(m.active).toBe(false);
  });

  it('resolves praise and celebration when the step is done', () => {
    let big = false;
    const m = new TutorialMachine(
      [{ id: 'p', side: 'center', icon: 'upswing', text: 'p', check: () => true, minTime: 0, praise: () => (big ? 'Perfect!' : 'Boost!'), celebrate: () => big }],
      { praiseTime: 1 },
    );
    big = true;
    m.start();
    m.update(0.01);
    expect(m.praiseText).toBe('Perfect!');
    expect(m.celebrating).toBe(true);
    run(m, 1.2);
    expect(m.phase).toBe('praise'); // a celebration lasts longer
    run(m, 0.6);
    expect(m.phase).toBe('done');
  });
});

describe('standard tutorial', () => {
  it('advances through every step on the expected player actions', () => {
    const snap = newPlayerSnapshot();
    const held = { left: false, right: false };
    const steps = standardTutorial({ snapshot: () => snap, held: (h) => held[h] });
    const m = new TutorialMachine(steps);
    m.start();
    const ids = () => m.step?.id;
    const settle = () => run(m, 1.6);

    expect(ids()).toBe('hold-right');
    snap.right.active = true;
    snap.right.phase = 'attached';
    settle();
    expect(ids()).toBe('let-go');
    snap.right.active = false;
    m.event(released('right'));
    settle();
    expect(ids()).toBe('hold-left');
    snap.left.active = true;
    snap.left.phase = 'attached';
    settle();
    expect(ids()).toBe('alternate');
    snap.left.active = false;
    m.event(released('left'));
    m.event(released('left')); // same side twice does not count
    m.event(released('right'));
    m.update(0.01);
    expect(m.phase).toBe('prompt');
    m.event(released('left'));
    settle();
    expect(ids()).toBe('upswing');
    m.event(released('right', false, 0)); // no boost: not yet
    run(m, 0.7);
    expect(m.phase).toBe('prompt');
    m.event(released('right', true, 6));
    m.update(0.01);
    expect(m.praiseText).toBe('Perfect!');
    expect(m.celebrating).toBe(true);
    run(m, 2);
    expect(ids()).toBe('zip');
    m.event({ type: 'zip', hand: 'right' });
    settle();
    expect(ids()).toBe('turn');
    // Up is +y, so the heading turns to the left from east (+x) toward −z.
    const face = (deg: number) => {
      const a = (deg * Math.PI) / 180;
      snap.heading.x = Math.cos(a);
      snap.heading.y = 0;
      snap.heading.z = -Math.sin(a);
    };
    face(0);
    // Turning left while holding right does not count; holding left from there does.
    held.right = true;
    for (let d = 0; d <= 80; d += 10) {
      face(d);
      m.update(0.05);
    }
    expect(m.phase).toBe('prompt');
    held.right = false;
    held.left = true;
    for (let d = 80; d <= 130; d += 10) {
      face(d);
      m.update(0.05);
    }
    expect(m.phase).toBe('prompt'); // 50° since the left hand went down: not yet
    for (let d = 130; d <= 150; d += 10) {
      face(d);
      m.update(0.05);
    }
    expect(m.phase).toBe('praise');
    run(m, 2);
    expect(m.phase).toBe('done');
    expect(m.skipped).toBe(false);
  });
});
