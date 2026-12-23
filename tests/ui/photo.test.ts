import { describe, expect, it } from 'vitest';
import { DEFAULT_PHOTO, type PhotoFilter, type PhotoFrame } from '../../src/contracts/meta';
import { CAMERA, FILTER_NAMES, FRAME_COPY, FRAME_NAMES, HOURS, POSES, PRINTS } from '../../src/ui/copy/photo';
import { glyphFor } from '../../src/ui/lettering/glyphs';
import { DIAL_KEYS, DIALS, finder, fovOf, lens, passed, settle } from '../../src/ui/photo/dials';
import { drawPhotoFrame, PHOTO_INFO } from '../../src/ui/photo/frames';
import { goneSvg, poseSvg } from '../../src/ui/photo/poses';
import { applyFilter } from '../../src/ui/photo/scene';

describe('the rings of the lens', () => {
  it('read back what was dialled', () => {
    for (const key of DIAL_KEYS) {
      const d = DIALS[key];
      for (const at of [0, d.length * 0.21, d.length * 0.5, d.length * 0.83, d.length]) expect(Math.abs(d.at(d.value(at)) - at), key).toBeLessThan(0.12);
    }
  });
  it('have every number on them, in order, and room between', () => {
    for (const key of DIAL_KEYS) {
      const { marks, length } = DIALS[key];
      for (let i = 0; i < marks.length; i++) {
        expect(marks[i].at).toBeGreaterThanOrEqual(-1e-6);
        expect(marks[i].at).toBeLessThanOrEqual(length + 0.3);
        if (i) expect(marks[i].at - marks[i - 1].at, `${key} ${marks[i].text}`).toBeGreaterThan(2.4);
      }
    }
  });
  it('start within reach of what the game starts with', () => {
    for (const key of DIAL_KEYS) {
      const at = DIALS[key].at(DEFAULT_PHOTO[key]);
      expect(at).toBeGreaterThan(0);
      expect(at).toBeLessThan(DIALS[key].length);
      expect(Math.abs(at - DIALS[key].home), key).toBeLessThan(1);
    }
  });
  it('say it as a photographer would', () => {
    expect(DIALS.fov.read(fovOf(24))).toBe('24 mm');
    expect(Math.round(lens(fovOf(50)))).toBe(50);
    expect(DIALS.roll.read(0)).toBe('level');
    expect(DIALS.roll.read(-12)).toBe('−12°');
    expect(DIALS.blur.read(0)).toBe('f/22');
    expect(DIALS.blur.read(0.5)).toBe('high f/5');
    expect(DIALS.blur.read(1)).toBe('f/1.4');
    expect(DIALS.exposure.read(1)).toBe('as it is');
    expect(DIALS.exposure.read(2)).toBe('+1.0');
  });
  it('click into place, and count the numbers that go by', () => {
    const d = DIALS.roll;
    expect(settle(d, d.home + 0.5)).toBe(d.home);
    expect(settle(d, d.home + 1.5)).toBe(d.home + 1.5);
    expect(settle(d, -4)).toBe(0);
    expect(settle(d, 400)).toBe(d.length);
    expect(passed(d, 29, 31)).toBe(true);
    expect(passed(d, 31, 33)).toBe(false);
  });
});

describe('the finder', () => {
  it('is the middle of the screen, sixteen by nine', () => {
    for (const [w, h] of [[844, 390], [1280, 640], [1920, 1080], [1024, 768], [667, 375]]) {
      const f = finder(w, h);
      expect(f.w / f.h).toBeCloseTo(16 / 9, 5);
      expect(f.w <= w + 1e-6 && f.h <= h + 1e-6).toBe(true);
      expect(f.w > w - 1e-6 || f.h > h - 1e-6).toBe(true);
      expect(f.x * 2 + f.w).toBeCloseTo(w, 5);
      expect(f.y * 2 + f.h).toBeCloseTo(h, 5);
    }
  });
});

describe('what it says on them', () => {
  it('has a name for everything, short enough for its place, and no two alike', () => {
    for (const names of [Object.values(FILTER_NAMES), Object.values(FRAME_NAMES), HOURS.map((o) => o.name), [...POSES.map((p) => p.name), CAMERA.gone]]) {
      expect(new Set(names).size).toBe(names.length);
      for (const n of names) expect(n.length, n).toBeLessThanOrEqual(12);
    }
    expect(new Set(POSES.map((p) => p.id)).size).toBe(POSES.length);
    expect(new Set(PRINTS).size).toBe(PRINTS.length);
    for (const p of PRINTS) {
      expect(p.length, p).toBeLessThanOrEqual(52);
      // They are written by hand, letter by letter.
      for (const ch of p.toUpperCase()) if (ch !== ' ') expect(glyphFor(ch), `${ch} in ${p}`).not.toBeNull();
    }
    for (const f of FRAME_COPY.fine) expect(f.length, f).toBeLessThanOrEqual(124);
    for (const s of [CAMERA.touch, CAMERA.mouse, CAMERA.keys, CAMERA.pad]) expect(s.length).toBeLessThanOrEqual(70);
  });
  it('has a drawing of its own for every pose', () => {
    const all = [...POSES.map((p) => poseSvg(p.id)), goneSvg()];
    expect(new Set(all).size).toBe(all.length);
  });
});

describe('filters', () => {
  it('each make something else of the same picture, and leave it whole', () => {
    const w = 32, h = 18;
    const plain = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) plain.set([(i * 7) % 256, (i * 3) % 256, 255 - ((i * 5) % 256), 255], i * 4);
    const seen = new Set<string>();
    for (const id of Object.keys(FILTER_NAMES) as PhotoFilter[]) {
      const px = plain.slice();
      applyFilter(px, w, h, id);
      seen.add(px.join());
      expect(px.every((v, i) => i % 4 !== 3 || v === 255)).toBe(true);
      expect(id === 'none').toBe(px.every((v, i) => v === plain[i]));
    }
    expect(seen.size).toBe(Object.keys(FILTER_NAMES).length);
  });
});

describe('frames', () => {
  /** A canvas that only counts. */
  function counting() {
    let depth = 0;
    let calls = 0;
    let lowest = 0;
    const ctx = new Proxy({} as Record<string | symbol, unknown>, {
      get(bag, key) {
        if (key in bag) return bag[key];
        if (key === 'measureText') return (s: string) => ({ width: s.length * 12 });
        if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop() {} });
        return () => {
          calls++;
          if (key === 'save') depth++;
          if (key === 'restore') lowest = Math.min(lowest, --depth);
        };
      },
      set(bag, key, v) {
        bag[key] = v;
        return true;
      },
    });
    return { ctx: ctx as unknown as CanvasRenderingContext2D, get depth() { return depth; }, get calls() { return calls; }, get lowest() { return lowest; } };
  }
  it('put the canvas back as it was, whatever is in them, and draw nothing for none', () => {
    (globalThis as Record<string, unknown>).Path2D ??= class {
      addPath(): void {}
    };
    for (const id of Object.keys(FRAME_NAMES) as PhotoFrame[]) {
      for (const info of [PHOTO_INFO, { title: 'A CAR.', line: 'CAR WITH ARMS RETURNS EVERYTHING IT TOOK, INCLUDING THE CRANE', date: 'YESTERDAY, EARLY' }]) {
        const c = counting();
        drawPhotoFrame(c.ctx, 1920, 1080, id, info);
        expect(c.depth, id).toBe(0);
        expect(c.lowest, id).toBe(0);
        expect(c.calls > 40, id).toBe(id !== 'none');
      }
    }
  });
});
