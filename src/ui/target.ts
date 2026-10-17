/**
 * Which presses belong to the UI rather than to the hands (DESIGN §2.1, §12).
 *
 * Every element a press may land on in the UI (buttons, menus, the rotate card, the loader) carries
 * the `data-ui` attribute; everything else is the play area, including the HUD's read-outs and hand
 * indicators, which let presses through to the game. Pass `isUiTarget` as `InputController`'s
 * `ignore` option.
 */

export const UI_ATTR = 'data-ui';
export const UI_SELECTOR = `[${UI_ATTR}]`;

interface ClosestCapable {
  closest(selector: string): unknown;
}

interface NodeLike {
  parentElement?: unknown;
}

/** True when a press on `target` must not reach the hands. Safe for any target, or null. */
export function isUiTarget(target: EventTarget | null): boolean {
  let el: unknown = target;
  // Text nodes and other non-elements: start from their parent element.
  if (el && typeof (el as ClosestCapable).closest !== 'function') el = (el as NodeLike).parentElement ?? null;
  if (!el || typeof (el as ClosestCapable).closest !== 'function') return false;
  return (el as ClosestCapable).closest(UI_SELECTOR) != null;
}
