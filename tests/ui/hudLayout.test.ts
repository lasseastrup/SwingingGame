import { describe, expect, it } from 'vitest';
import { arrowZones, besideCard, besideFives, newArrowPlacement, placeAngle } from '../../src/ui/arrow';
import { buttonAt, chainBox, controlsLayout, giveWay, STICK_TRAVEL, unit } from '../../src/ui/hud/layout';
import { INSET_PRESETS } from '../../src/ui/safeArea';
import { STICK_RADIUS } from '../../src/input';

const SCREENS: [number, number][] = [[667, 375], [844, 390], [932, 430], [1024, 768], [1280, 640], [1920, 1080]];

describe('the touch controls', () => {
  it('has a unit of 10 px on a phone and never grows as fast as the screen', () => {
    expect(unit(844, 390)).toBeCloseTo(10);
    expect(unit(667, 375)).toBeLessThan(10);
    expect(unit(1688, 780)).toBeCloseTo(15);
    expect(unit(8000, 4000)).toBe(16.4);
  });

  it('is big enough for thumbs, on the screen, and nothing overlaps', () => {
    for (const [w, h] of SCREENS) {
      for (const insets of Object.values(INSET_PRESETS)) {
        const l = controlsLayout(w, h, insets);
        for (const s of [l.stick, l.hand, l.slap]) {
          expect(s.r * 2).toBeGreaterThanOrEqual(68);
          expect(s.x - s.r).toBeGreaterThan(0);
          expect(s.x + s.r).toBeLessThan(w);
          expect(s.y + s.r).toBeLessThan(h);
        }
        expect(Math.hypot(l.hand.x - l.slap.x, l.hand.y - l.slap.y)).toBeGreaterThan(l.hand.r + l.slap.r + 8);
        expect(l.stick.x + l.stick.r).toBeLessThan(w / 2);
        expect(l.slap.x - l.slap.r).toBeGreaterThan(w / 2);
      }
    }
  });

  it('gives a touch to the nearer button, and moves the stick as far as the input layer does', () => {
    const l = controlsLayout(844, 390, INSET_PRESETS.notch);
    expect(buttonAt(l, l.hand.x + 20, l.hand.y - 90)).toBe('hand');
    expect(buttonAt(l, l.slap.x - 60, l.slap.y + 10)).toBe('slap');
    expect(STICK_TRAVEL).toBe(STICK_RADIUS);
  });
});

describe('the points of a chain', () => {
  it('stand along the top, right of the middle, over the car and clear of the controls', () => {
    for (const [w, h] of SCREENS) {
      for (const insets of Object.values(INSET_PRESETS)) {
        const b = chainBox(w, h, insets);
        const l = controlsLayout(w, h, insets);
        expect(b.x0).toBeLessThan(w / 2);
        expect((b.x0 + b.x1) / 2).toBeGreaterThan(w / 2);
        expect(b.y1).toBeLessThan(h * 0.35);
        for (const s of [l.stick, l.hand, l.slap]) expect(b.y1).toBeLessThan(s.y - s.r);
      }
    }
    expect(chainBox(844, 390, INSET_PRESETS.none)).toEqual({ x0: 358, y0: 0, x1: 538, y1: 90 });
  });
});

describe('pins that meet', () => {
  /** One frame of pins at [x, y, metres], on a phone. */
  const frame = (pins: [number, number, number][], gives = new Uint8Array(10)) => {
    giveWay(pins.length, pins.map((p) => p[0]), pins.map((p) => p[1]), pins.map((p) => p[2]), 10, gives);
    return gives;
  };
  const who = (g: Uint8Array, n: number) => [...g.slice(0, n)];

  it('lets the nearer of two do the talking, and leaves the others alone', () => {
    expect(who(frame([[100, 300, 1200], [130, 302, 110], [700, 300, 5]]), 3)).toEqual([1, 0, 0]);
    // Under one another there is room for both.
    expect(who(frame([[100, 300, 1200], [100, 330, 110]]), 2)).toEqual([0, 0]);
    expect(who(frame([[100, 300, 1200], [168, 300, 110]]), 2)).toEqual([0, 0]);
  });

  it('settles a tie, and nobody changes places over a metre or two', () => {
    const g = new Uint8Array(10);
    expect(who(frame([[100, 300, 50], [110, 300, 50]], g), 2)).toEqual([0, 1]);
    expect(who(frame([[100, 300, 50], [110, 300, 47]], g), 2)).toEqual([0, 1]);
    expect(who(frame([[100, 300, 50], [110, 300, 43]], g), 2)).toEqual([1, 0]);
    expect(who(frame([[100, 300, 50], [110, 300, 47]], g), 2)).toEqual([1, 0]);
    expect(who(frame([[100, 300, 50], [400, 300, 47]], g), 2)).toEqual([0, 0]);
  });

  it('leaves exactly one of a crowd talking', () => {
    const crowd = Array.from({ length: 8 }, (_, i): [number, number, number] => [200 + ((i * 13) % 9), 200, 80 - ((i * 7) % 11)]);
    expect(who(frame(crowd), 8).filter((v) => v === 0)).toHaveLength(1);
  });
});

describe('a hand counting high fives at the left edge', () => {
  it('has the pins beside it, still left of the middle, and they get there without a jump', () => {
    for (const [w, h] of SCREENS) {
      for (const insets of Object.values(INSET_PRESETS)) {
        const z = arrowZones(w, h, insets);
        const free = z.left;
        z.left = besideFives(z);
        expect(z.left).toBeGreaterThan(free);
        expect(z.left).toBeLessThan(w * 0.36);
        // Right round the clock: no two neighbours are far apart, but for the hero's place at the bottom.
        const p = newArrowPlacement();
        let worst = 0;
        let last = placeAngle(Math.PI * 0.6, z, { ...p });
        for (let a = Math.PI * 0.6; a < Math.PI * 1.9; a += 0.004) {
          const at = placeAngle(a, z, { ...p });
          if (at.y < z.bottom - 1 && last.y < z.bottom - 1) worst = Math.max(worst, Math.hypot(at.x - last.x, at.y - last.y));
          last = at;
        }
        // Twice what `arrow.test.ts` allows, for steps twice as large.
        expect(worst, `${w}x${h}`).toBeLessThan(28);
      }
    }
  });
});

describe("a sticker's card at the right edge", () => {
  /** The widest and the narrowest there are (`.ms`): from 11 to 21.4 rem below the top. */
  const cards = (w: number, h: number, right: number, top: number) =>
    [25.5, 18].map((wide) => ({ left: w - (Math.max(right * 0.8, 0.8 * unit(w, h)) + (1.2 + wide) * unit(w, h)), top: top + 11 * unit(w, h), bottom: top + 21.4 * unit(w, h) }));

  it('has the pins go round it, never over the car and never with a leap', () => {
    for (const [w, h] of SCREENS) {
      for (const insets of Object.values(INSET_PRESETS)) {
        for (const c of cards(w, h, insets.right, insets.top)) {
          const z = arrowZones(w, h, insets);
          const name = `${w}x${h} ${JSON.stringify(insets)}`;
          const before = placeAngle(-0.1, z, newArrowPlacement()).x;
          const to = besideCard(z, c.left, c.bottom);
          expect(before, name).toBe(z.right);
          expect(to, name).toBeLessThan(z.right);
          // On its way over, and there.
          for (const x0 of [(z.right + to) / 2, to]) {
            z.card.x0 = x0;
            let last = placeAngle(-Math.PI / 2, z, newArrowPlacement());
            for (let a = -Math.PI / 2; a < Math.PI / 2 - 0.05; a += 0.002) {
              const p = placeAngle(a, z, newArrowPlacement());
              if (p.y < z.bottom - 1 && last.y < z.bottom - 1) expect(Math.hypot(p.x - last.x, p.y - last.y), `${name} at ${a}`).toBeLessThan(14);
              last = p;
              if (x0 !== to) continue;
              // Beside it or below it; on the smallest phone the car comes first, and the widest card has to bear it.
              const clear = p.x + z.reach <= Math.max(c.left, z.cx + z.heroClear + z.reach) + 0.5 || p.y - z.reach >= c.bottom - 0.5 || p.y + z.reach <= c.top;
              expect(clear, `${name}: ${p.x.toFixed(0)},${p.y.toFixed(0)} under ${JSON.stringify(c)}`).toBe(true);
            }
          }
        }
      }
    }
  });

  it('is out of the way again afterwards', () => {
    const z = arrowZones(1280, 640, INSET_PRESETS.none);
    const there = placeAngle(0.05, z, newArrowPlacement());
    besideCard(z, 900, 270);
    z.card.x0 = z.right;
    expect(placeAngle(0.05, z, newArrowPlacement())).toEqual(there);
  });
});
