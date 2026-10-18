/**
 * The first-run tutorial (DESIGN §12.5) played start to finish on the real city: the UI's own state
 * machine and step script (src/ui/tutorial.ts, tutorialScript.ts) fed by the real simulation, with a
 * scripted player doing what each prompt asks, from the content's tutorial start.
 *
 * Every step can be done from the start on midtown's avenue, the last ("hold one side longer to
 * turn") by swinging on one side until the hero has curved round. On `tutorial.turnSpot` (a roof with
 * nothing to swing from) holding a side turns the hero on the spot, and that does it too.
 */
import { describe, expect, it } from 'vitest';
import type { Hand } from '../../src/contracts/game';
import { Simulation } from '../../src/sim/simulation';
import { TutorialMachine } from '../../src/ui/tutorial';
import { standardTutorial } from '../../src/ui/tutorialScript';
import { generateContent } from '../../src/world/content/generate';
import type { Placement } from '../../src/world/content/types';
import { CITY_SEED, realCity } from './helpers';

const city = realCity();
const content = generateContent({ seed: CITY_SEED, layout: city.layout, query: city.query });
const DEG = Math.PI / 180;

interface Played {
  done: string[];
  skippedByTimeout: string[];
  seconds: number;
  finished: boolean;
}

/** Play the tutorial from `start`; with `turnSpot`, move the hero there when the turn step comes up. */
function play(start: Placement, turnSpot: Placement | null): Played {
  const sim = new Simulation(city.query, { spawn: start });
  const held = { left: false, right: false };
  const press = (hand: Hand) => {
    if (held[hand]) return;
    held[hand] = true;
    sim.pushInput({ hand, kind: 'press', time: sim.inputClockNow() });
  };
  const release = (hand: Hand) => {
    if (!held[hand]) return;
    held[hand] = false;
    sim.pushInput({ hand, kind: 'release', time: sim.inputClockNow() });
  };
  const done: string[] = [];
  const timedOut: string[] = [];
  let finished = false;
  const machine = new TutorialMachine(standardTutorial({ snapshot: () => sim.snapshot, held: (h) => held[h] }), {
    onFinish: () => (finished = true),
  });
  machine.start();
  let stepId = '';
  let stepStart = 0;
  let pressedAt = -1;
  let side: Hand = 'right';
  let zipHand: Hand = 'left';
  let moved = false;
  for (let i = 0; i < 120 * 90 && !finished; i++) {
    const s = sim.snapshot;
    const id = machine.phase === 'prompt' ? (machine.step?.id ?? '') : '';
    if (id !== stepId) {
      stepId = id;
      stepStart = sim.time;
      pressedAt = -1;
    }
    const since = sim.time - stepStart;
    const rope = (h: Hand) => (h === 'left' ? s.left : s.right);
    const attached = (h: Hand) => rope(h).active && rope(h).phase === 'attached';
    switch (id) {
      case 'hold-right':
      case 'hold-left': {
        // Press that side when it has an anchor; if the press found none, let go and try again.
        const h: Hand = id === 'hold-right' ? 'right' : 'left';
        if (!held[h] && (h === 'left' ? s.targetLeft : s.targetRight).valid) {
          press(h);
          pressedAt = sim.time;
        } else if (held[h] && !rope(h).active && sim.time - pressedAt > 0.3) release(h);
        break;
      }
      case 'let-go':
        release('right');
        break;
      case 'alternate':
      case 'upswing': {
        // Swing one side, let go in the sweet spot, then the other side.
        const h: Hand = held.left ? 'left' : held.right ? 'right' : side;
        if (!held[h]) {
          if ((h === 'left' ? s.targetLeft : s.targetRight).valid && since > 0.15) {
            press(h);
            pressedAt = sim.time;
          }
        } else if (attached(h) && sim.time - pressedAt > 0.4 && s.swingAngle > 38 * DEG) {
          release(h);
          side = h === 'left' ? 'right' : 'left';
        } else if (sim.time - pressedAt > 2.5) {
          release(h);
          side = h === 'left' ? 'right' : 'left';
        }
        break;
      }
      case 'zip': {
        // A tap on whichever side has an anchor.
        if (pressedAt < 0 && (held.left || held.right)) {
          release('left');
          release('right');
        } else if (pressedAt < 0 && (s.targetLeft.valid || s.targetRight.valid)) {
          zipHand = s.targetLeft.valid ? 'left' : 'right';
          press(zipHand);
          pressedAt = sim.time;
        }
        if (held[zipHand] && sim.time - pressedAt > 0.08) release(zipHand);
        break;
      }
      case 'turn':
        if (turnSpot && !moved) {
          release('left');
          release('right');
          sim.spawn(turnSpot.position, turnSpot.heading);
          moved = true;
        } else press('left');
        break;
      default:
        // Between prompts (the praise): carry on as you were, as a player would.
        break;
    }
    const before = machine.index;
    const phase = machine.phase;
    sim.step();
    for (const e of sim.events) machine.event(e);
    sim.clearEvents();
    machine.update(1 / 120);
    if (machine.index !== before || machine.phase !== phase) {
      if (phase === 'prompt' && machine.phase === 'praise') done.push(machine.steps[before].id);
      else if (phase === 'prompt' && machine.phase !== 'praise' && before >= 0) timedOut.push(machine.steps[before].id);
    }
  }
  return { done, skippedByTimeout: timedOut, seconds: sim.time, finished };
}

describe('the tutorial on the real city', () => {
  it('does every step from the tutorial start, turning by holding one side of a swing', () => {
    const r = play(content.tutorial.start, null);
    console.info(`tutorial from the start: done ${r.done.join(', ')}; timed out ${r.skippedByTimeout.join(', ')}; ${r.seconds.toFixed(1)} s`);
    expect(r.finished).toBe(true);
    expect(r.done).toEqual(['hold-right', 'let-go', 'hold-left', 'alternate', 'upswing', 'zip', 'turn']);
    expect(r.skippedByTimeout).toEqual([]);
  }, 60000);

  it('does the turn step on the ground too, where there is nothing to swing from', () => {
    const r = play(content.tutorial.start, content.tutorial.turnSpot);
    console.info(`tutorial with the turn spot: done ${r.done.join(', ')}; ${r.seconds.toFixed(1)} s`);
    expect(r.finished).toBe(true);
    expect(r.done).toEqual(['hold-right', 'let-go', 'hold-left', 'alternate', 'upswing', 'zip', 'turn']);
  }, 60000);
});
