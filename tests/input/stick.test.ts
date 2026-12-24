/** The stick under a thumb (`InputController.stickView` and what the frame says of it). */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { STICK_RADIUS } from '../../src/input';
import { page, send } from './glass';

const thumb = (clientX: number, clientY: number, pointerId = 1) => ({ pointerType: 'touch', pointerId, button: 0, clientX, clientY });

let p: ReturnType<typeof page>;
beforeEach(() => void (p = page()));
afterEach(() => p.lift());

const land = (x: number, y: number) => send(p.glass, 'pointerdown', thumb(x, y));
/** What the game is told once the thumb is there: x right, y up. */
const slide = (x: number, y: number) => {
  send(p.glass, 'pointermove', thumb(x, y));
  return { ...p.input.poll().stick };
};

describe('the stick', () => {
  it('stays where the thumb landed, however far the thumb goes', () => {
    land(120, 280);
    for (const [x, y] of [[172, 280], [173, 280], [420, 280], [700, 30], [120, 5], [3, 280], [60, 385]]) {
      slide(x, y);
      const v = p.input.stickView;
      expect([v.baseX, v.baseY], `the thumb at ${x}, ${y}`).toEqual([120, 280]);
      expect(Math.hypot(v.dx, v.dy)).toBeLessThanOrEqual(STICK_RADIUS + 1e-9);
    }
  });

  it('is pushed all the way out there, in the direction of the thumb', () => {
    land(120, 280);
    expect(slide(420, 280)).toEqual({ x: expect.closeTo(1, 9), y: expect.closeTo(0, 9), keys: false });
    expect(slide(120, 20)).toEqual({ x: expect.closeTo(0, 9), y: expect.closeTo(1, 9), keys: false });
    const far = slide(320, 80);
    expect(far.x).toBeCloseTo(Math.SQRT1_2, 9);
    expect(far.y).toBeCloseTo(Math.SQRT1_2, 9);
    // Round the rim without a jump, and back in it is under the thumb again.
    let last = slide(320, 280);
    for (let a = 0; a < 2 * Math.PI; a += 0.05) {
      const now = slide(120 + 200 * Math.cos(a), 280 - 200 * Math.sin(a));
      expect(Math.hypot(now.x - last.x, now.y - last.y)).toBeLessThan(0.06);
      last = now;
    }
    slide(140, 270);
    expect(p.input.stickView).toMatchObject({ baseX: 120, baseY: 280, dx: 20, dy: -10 });
  });

  it('says when it is only keys, which know eight ways', () => {
    send(p.window, 'keydown', { code: 'KeyW' });
    expect(p.input.poll().stick).toEqual({ x: 0, y: 1, keys: true });
    send(p.window, 'keydown', { code: 'KeyA' });
    expect(p.input.poll().stick).toEqual({ x: expect.closeTo(-Math.SQRT1_2, 9), y: expect.closeTo(Math.SQRT1_2, 9), keys: true });
    // A thumb goes before them, and says so.
    land(120, 280);
    expect(slide(420, 280).keys).toBe(false);
    send(p.glass, 'pointerup', thumb(420, 280));
    expect(p.input.poll().stick.keys).toBe(true);
    for (const code of ['KeyW', 'KeyA']) send(p.window, 'keyup', { code });
    expect(p.input.poll().stick).toEqual({ x: 0, y: 0, keys: false });
  });

  it('lets go with the thumb, and is under the next one wherever that lands', () => {
    land(120, 280);
    slide(400, 280);
    send(p.glass, 'pointerup', thumb(400, 280));
    expect(p.input.poll().stick).toMatchObject({ x: 0, y: 0 });
    expect(p.input.stickView.active).toBe(false);
    land(200, 190);
    expect(p.input.stickView).toMatchObject({ active: true, baseX: 200, baseY: 190, dx: 0, dy: 0 });
  });
});
