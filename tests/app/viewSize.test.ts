/** The canvas changes its size right before a frame is drawn, and at no other time (src/app/viewSize.ts). */
import { describe, expect, it } from 'vitest';
import { ViewSize } from '../../src/app/viewSize';

function screen(width: number, height: number, ratio = 2) {
  const container = { clientWidth: width, clientHeight: height };
  /** What was done to the canvas, in order. */
  const done: string[] = [];
  let now = ratio;
  const renderer = {
    getPixelRatio: () => now,
    setDrawingBufferSize: (w: number, h: number, r: number) => {
      now = r;
      done.push(`${w}x${h}@${r}`);
    },
  };
  const view = new ViewSize(container, renderer, () => done.push('follow'));
  return { container, view, done };
}

describe('the size of the canvas', () => {
  it('takes the container for its size at the first frame, and tells everybody', () => {
    const { view, done } = screen(844, 390);
    expect(done).toEqual([]);
    view.settle();
    expect(done).toEqual(['844x390@2', 'follow']);
    expect([view.width, view.height, view.ratio]).toEqual([844, 390, 2]);
  });

  it('leaves a canvas that was drawn alone until the next frame is about to be', () => {
    const { container, view, done } = screen(844, 390);
    view.settle();
    done.length = 0;
    // After the frame: Auto steps down, and a resize observer reports a container of another size.
    view.draw(1.75);
    container.clientWidth = 700;
    view.look();
    expect(view.due).toBe(true);
    expect(done).toEqual([]);
    expect([view.width, view.ratio]).toEqual([844, 2]);
    view.settle();
    // One change for both.
    expect(done).toEqual(['700x390@1.75', 'follow']);
  });

  it('does nothing to a canvas that has the right size, or gets it back before the next frame', () => {
    const { container, view, done } = screen(844, 390);
    view.settle();
    done.length = 0;
    view.look();
    view.draw(2);
    view.settle();
    container.clientHeight = 300;
    view.look();
    container.clientHeight = 390;
    view.look();
    view.draw(1.5);
    view.draw(2);
    view.settle();
    expect(done).toEqual([]);
  });
});
