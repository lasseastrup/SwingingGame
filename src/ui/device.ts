/**
 * What the player plays with, so that a hint shows a button they have: thumbs on glass, a keyboard (and
 * the mouse beside it), or a gamepad. It only looks on; every press still reaches the game.
 */
import type { InputDevice } from './hud/controls';

/** How often a gamepad is looked at (ms): it has no events of its own. */
const LOOK = 160;

/** Before anything has been pressed: a machine without a touch screen is played with keys. */
export const likelyDevice = (touchPoints: number, coarse: boolean): InputDevice => (touchPoints > 0 || coarse ? 'touch' : 'keys');

/** Somebody is holding a button, or a stick well away from its middle. */
export function padInUse(p: Pick<Gamepad, 'mapping' | 'buttons' | 'axes'>): boolean {
  if (p.buttons.some((b) => b.pressed)) return true;
  // Only the standard layout promises that a stick at rest reads nought.
  return p.mapping === 'standard' && p.axes.slice(0, 4).some((a) => Math.abs(a) > 0.5);
}

/** Say what it is now, and every time it turns out to be something else. Returns how to stop. */
export function watchDevice(say: (d: InputDevice) => void): () => void {
  let now = likelyDevice(navigator.maxTouchPoints ?? 0, typeof matchMedia === 'function' && matchMedia('(any-pointer: coarse)').matches);
  let timer = 0;
  const is = (d: InputDevice) => {
    if (d === now) return;
    now = d;
    say(d);
  };
  const pointer = (e: PointerEvent) => is(e.pointerType === 'mouse' ? 'keys' : 'touch');
  // The menus turn a pad's cross into arrow keys: those are not the player's.
  const key = (e: KeyboardEvent) => void (e.isTrusted && is('keys'));
  const look = () => {
    for (const p of navigator.getGamepads()) if (p?.connected && padInUse(p)) return is('pad');
  };
  const pads = () => {
    const any = typeof navigator.getGamepads === 'function' && navigator.getGamepads().some((p) => p?.connected);
    if (any && !timer) timer = window.setInterval(look, LOOK);
    else if (!any) timer = (window.clearInterval(timer), 0);
  };
  const quiet = { capture: true, passive: true };
  window.addEventListener('pointerdown', pointer, quiet);
  window.addEventListener('keydown', key, quiet);
  window.addEventListener('gamepadconnected', pads);
  window.addEventListener('gamepaddisconnected', pads);
  pads();
  say(now);
  let on = true;
  return () => {
    // Asked for every frame, by an app that would rather say it itself.
    if (!on) return;
    on = false;
    window.clearInterval(timer);
    window.removeEventListener('pointerdown', pointer, quiet);
    window.removeEventListener('keydown', key, quiet);
    window.removeEventListener('gamepadconnected', pads);
    window.removeEventListener('gamepaddisconnected', pads);
  };
}
