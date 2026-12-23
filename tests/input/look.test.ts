/** Looking round (`InputController.look`): the pad's right stick, a mouse with its right button held, C. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InputController } from '../../src/input';

/** As much of a page as the controller asks for. */
class Glass extends EventTarget {
  readonly style: Record<string, string> = {};
  readonly clientWidth = 844;
  readonly clientHeight = 390;
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 844, height: 390 };
  }
  setPointerCapture(): void {}
}

const send = (to: EventTarget, type: string, o: Record<string, unknown> = {}): void => {
  const e = new Event(type, { cancelable: true });
  for (const [k, value] of Object.entries(o)) Object.defineProperty(e, k, { value });
  to.dispatchEvent(e);
};
const mouse = (o: Record<string, unknown>) => ({ pointerType: 'mouse', pointerId: 1, clientX: 400, clientY: 200, ...o });

let glass: Glass;
let page: EventTarget;
let pads: unknown[];
let input: InputController;

beforeEach(() => {
  glass = new Glass();
  page = new EventTarget();
  pads = [];
  vi.stubGlobal('window', page);
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  vi.stubGlobal('navigator', { getGamepads: () => pads });
  input = new InputController(glass as unknown as HTMLElement);
  input.setScheme('stick');
});
afterEach(() => {
  input.dispose();
  vi.unstubAllGlobals();
});

describe('looking round', () => {
  it('follows the mouse while its right button is held, and lets go with it', () => {
    send(glass, 'pointerdown', mouse({ button: 2 }));
    send(glass, 'pointermove', mouse({ clientX: 520, clientY: 140 }));
    input.poll();
    expect(input.look.x).toBeCloseTo(0.5, 5);
    expect(input.look.y).toBeCloseTo(0.25, 5);
    // However far the hand goes, the head turns only so far.
    send(glass, 'pointermove', mouse({ clientX: 4000, clientY: 200 }));
    input.poll();
    expect(input.look.x).toBe(1);
    send(glass, 'pointerup', mouse({ button: 2 }));
    input.poll();
    expect(input.look).toMatchObject({ x: 0, y: 0, behind: false });
  });

  it('is no hand: the right button drives nothing', () => {
    send(glass, 'pointerdown', mouse({ button: 2, clientX: 700 }));
    const f = input.poll();
    expect(f.action.down || f.slap.down).toBe(false);
    expect(f.actions.length + f.slaps.length).toBe(0);
    expect(f.stick).toMatchObject({ x: 0, y: 0 });
  });

  it('looks behind for as long as C is held', () => {
    send(page, 'keydown', { code: 'KeyC' });
    input.poll();
    expect(input.look.behind).toBe(true);
    send(page, 'keyup', { code: 'KeyC' });
    input.poll();
    expect(input.look.behind).toBe(false);
    // And whoever leaves the page with it held down does not come back facing the wrong way.
    send(page, 'keydown', { code: 'KeyC' });
    send(page, 'blur');
    input.poll();
    expect(input.look.behind).toBe(false);
  });

  it('starts from nothing at the edge of the right stick’s dead zone', () => {
    const pad = { index: 0, connected: true, timestamp: 1, axes: [0, 0, 0.1, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    pads = [pad];
    send(page, 'gamepadconnected', { gamepad: pad });
    input.poll();
    expect(input.look.x).toBe(0);
    pad.axes[2] = 0.16;
    input.poll();
    expect(input.look.x).toBeGreaterThan(0);
    expect(input.look.x).toBeLessThan(0.05);
    // Up is up.
    pad.axes[2] = 0;
    pad.axes[3] = -1;
    input.poll();
    expect(input.look.y).toBeCloseTo(1, 5);
    pad.buttons[11].pressed = true;
    input.poll();
    expect(input.look.behind).toBe(true);
  });
});
