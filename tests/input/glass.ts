/** A phone's glass for `InputController`, in Node: as much of a page as it asks for, and fingers to put on it. */
import { vi } from 'vitest';
import { InputController } from '../../src/input';

const WIDTH = 844;
const HEIGHT = 390;

class Glass extends EventTarget {
  readonly style: Record<string, string> = {};
  readonly clientWidth = WIDTH;
  readonly clientHeight = HEIGHT;
  getBoundingClientRect() {
    return { left: 0, top: 0, width: WIDTH, height: HEIGHT };
  }
  setPointerCapture(): void {}
}

export const send = (to: EventTarget, type: string, o: Record<string, unknown> = {}): void => {
  const e = new Event(type, { cancelable: true });
  for (const [k, value] of Object.entries(o)) Object.defineProperty(e, k, { value });
  to.dispatchEvent(e);
};

/** A page with a controller on it that has the stick's controls. `lift` it when the test is over. */
export function page() {
  const glass = new Glass();
  const win = new EventTarget();
  const pads: unknown[] = [];
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
  vi.stubGlobal('navigator', { getGamepads: () => pads });
  const input = new InputController(glass as unknown as HTMLElement);
  input.setScheme('stick');
  return {
    glass,
    window: win,
    pads,
    input,
    lift(): void {
      input.dispose();
      vi.unstubAllGlobals();
    },
  };
}
