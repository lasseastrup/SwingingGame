/** One loader, and more than one who may want it. */
import { describe, expect, it } from 'vitest';
import { Curtain } from '../../src/app/curtain';

function loader() {
  const seen = { up: false, label: '', done: 0 };
  const curtain = new Curtain({
    show: (label = '') => Object.assign(seen, { up: true, label, done: 0 }),
    progress: (done: number, label?: string) => Object.assign(seen, { done, label: label ?? seen.label }),
    hide: () => void (seen.up = false),
  });
  return { seen, curtain };
}

describe('the curtain', () => {
  it('is down while somebody needs it, and says how far that is', () => {
    const { seen, curtain } = loader();
    curtain.begin('world', 'Shaping the planet');
    expect(seen).toEqual({ up: true, label: 'Shaping the planet', done: 0 });
    curtain.progress('world', 0.4, 'Raising the city');
    expect(seen).toEqual({ up: true, label: 'Raising the city', done: 0.4 });
    curtain.open('world');
    expect(seen.up).toBe(false);
    // The rest of the way is nobody's business, until somebody has to wait for it.
    curtain.progress('world', 0.7, 'Painting the car');
    expect(seen.up).toBe(false);
    expect(seen.done).toBe(0.4);
    curtain.close('world');
    expect(seen).toEqual({ up: true, label: 'Painting the car', done: 0.7 });
  });

  it('tells of the picture first, and goes on with the city from where that has got to', () => {
    const { seen, curtain } = loader();
    curtain.begin('world', 'Raising the city');
    curtain.progress('world', 0.3);
    curtain.begin('picture', 'Painting it all again');
    expect(seen).toEqual({ up: true, label: 'Painting it all again', done: 0 });
    curtain.progress('world', 0.6, 'Painting the car');
    curtain.progress('picture', 0.5);
    expect(seen).toEqual({ up: true, label: 'Painting it all again', done: 0.5 });
    curtain.open('picture');
    expect(seen).toEqual({ up: true, label: 'Painting the car', done: 0.6 });
    curtain.open('world');
    expect(seen.up).toBe(false);
  });

  it('stays where it is when somebody opens it who had not closed it', () => {
    const { seen, curtain } = loader();
    curtain.begin('picture', 'Painting it all again');
    curtain.open('world');
    expect(seen).toEqual({ up: true, label: 'Painting it all again', done: 0 });
    curtain.open('picture');
    curtain.open('picture');
    expect(seen.up).toBe(false);
  });
});
