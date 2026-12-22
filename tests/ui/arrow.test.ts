import { describe, expect, it } from 'vitest';
import { ARROW_GEOMETRY as G, arrowZones, newArrowPlacement, placeArrow, type ArrowZones } from '../../src/ui/arrow';
import { unit } from '../../src/ui/hud/layout';
import { INSET_PRESETS, type Insets } from '../../src/ui/safeArea';

// iPhone SE / 8 (667×375), 14 (844×390) and 15 Pro Max (932×430), landscape, with and without a notch.
const VIEWS: [number, number, Insets][] = [
  [667, 375, INSET_PRESETS.none],
  [667, 375, INSET_PRESETS.notch],
  [844, 390, INSET_PRESETS.none],
  [844, 390, INSET_PRESETS.notch],
  [932, 430, INSET_PRESETS.island],
  [1024, 768, INSET_PRESETS.none],
  [1280, 640, INSET_PRESETS.none],
];

const out = newArrowPlacement();

/** A target in front of the camera, at screen angle `a` (rad) and `r` px from the middle. */
function front(z: ArrowZones, a: number, r: number) {
  return { show: true, x: z.cx + Math.cos(a) * r, y: z.cy + Math.sin(a) * r, behind: false };
}

/**
 * A target behind the camera at bearing `b` off straight behind (rad, + to the right), `up` px of
 * height, as the app hands it over: its projection mirrored through the middle.
 */
function behind(z: ArrowZones, b: number, up = 60) {
  const dx = (Math.tan(b) * 2 * z.cy) / (2 * G.tanHalfFov);
  return { show: true, x: z.cx - dx, y: z.cy + up, behind: true };
}

describe('objective arrow', () => {
  it('hides while the objective is on screen, and when there is none', () => {
    const z = arrowZones(844, 390, INSET_PRESETS.none);
    expect(placeArrow(front(z, 0.3, 120), z, out).show).toBe(false);
    expect(placeArrow({ show: false, x: 0, y: 0, behind: false }, z, out).show).toBe(false);
    expect(placeArrow({ show: true, x: Number.NaN, y: 10, behind: false }, z, out).show).toBe(false);
  });

  it('puts an objective straight behind at the bottom edge, pointing down, beside the hero', () => {
    for (const [w, h, ins] of VIEWS) {
      const z = arrowZones(w, h, ins);
      // Mirrored, a point behind and above lands below the middle; the arrow must not follow it up.
      const p = placeArrow(behind(z, 0, -80), z, out);
      expect(p.show).toBe(true);
      expect(p.angle).toBeCloseTo(Math.PI / 2, 5);
      expect(z.heroClear).toBeGreaterThanOrEqual(50);
      expect(p.x).toBeCloseTo(w / 2 + z.heroClear, 5);
      expect(p.y).toBeCloseTo(h - ins.bottom - z.reach - G.gap, 5);
      // Just to the left of dead behind, it stands on the left of the hero.
      expect(placeArrow(behind(z, -0.02), z, out).x).toBeCloseTo(w / 2 - z.heroClear, 5);
    }
  });

  it('never stands on the hero: the middle of the bottom edge stays clear', () => {
    for (const [w, h, ins] of VIEWS) {
      const z = arrowZones(w, h, ins);
      for (let a = 0.2; a < Math.PI - 0.2; a += 0.01) {
        for (const p of [placeArrow(front(z, a, 5000), z, out), placeArrow(behind(z, a - Math.PI / 2), z, out)]) {
          if (p.y > h - ins.bottom - z.reach - G.gap - 1) expect(Math.abs(p.x - w / 2)).toBeGreaterThanOrEqual(z.heroClear - 1e-6);
        }
      }
    }
  });

  it('moves round toward the nearer side as the objective behind moves off centre', () => {
    const z = arrowZones(844, 390, INSET_PRESETS.notch);
    let lastAngle = Math.PI / 2;
    for (let deg = 10; deg < 90; deg += 10) {
      const right = placeArrow(behind(z, (deg * Math.PI) / 180), z, out);
      expect(right.x).toBeGreaterThan(z.cx);
      expect(right.angle).toBeLessThan(lastAngle);
      lastAngle = right.angle;
      const left = placeArrow(behind(z, (-deg * Math.PI) / 180), z, out);
      expect(left.x).toBeLessThan(z.cx);
      expect(left.angle).toBeGreaterThan(Math.PI / 2);
    }
    // Nearly abeam: on the side edge, level with the middle or just below it.
    const abeam = placeArrow(behind(z, (89 * Math.PI) / 180), z, out);
    expect(abeam.x).toBeCloseTo(z.right, 0);
    expect(abeam.y).toBeGreaterThanOrEqual(z.cy - 1);
  });

  it('clamps an objective off to one side to that edge', () => {
    for (const [w, h, ins] of VIEWS) {
      const z = arrowZones(w, h, ins);
      const r = placeArrow(front(z, -0.05, 2000), z, out);
      expect(r.x).toBeCloseTo(z.right, 5);
      expect(r.angle).toBeCloseTo(-0.05, 5);
      const l = placeArrow(front(z, -Math.PI + 0.05, 2000), z, out);
      expect(l.x).toBeCloseTo(z.left, 5);
    }
  });

  it('keeps clear of the chips, pause button and meter at the top', () => {
    for (const [w, h, ins] of VIEWS) {
      const z = arrowZones(w, h, ins);
      for (let a = -Math.PI; a < 0; a += 0.01) {
        const p = placeArrow(front(z, a, 5000), z, out);
        // The pointer may reach up `reach` px: never into the top row's card or pause button.
        const s = unit(w, h) / 10;
        expect(p.y - z.reach).toBeGreaterThanOrEqual(ins.top + G.chipsBottom * s - 1e-6);
        // Nor anywhere into the cluster's box.
        const mx0 = w - ins.right - (G.meterRight + G.meterWidth) * s;
        if (p.x + z.reach > mx0) expect(p.y - z.reach).toBeGreaterThanOrEqual(ins.top + G.meterBottom * s - 1e-6);
      }
      // Straight up: centred under the chips.
      const up = placeArrow(front(z, -Math.PI / 2, 5000), z, out);
      expect(up.x).toBeCloseTo(w / 2, 5);
    }
  });

  it('never covers the stick or a button and stays inside the safe area', () => {
    for (const [w, h, ins] of VIEWS) {
      const z = arrowZones(w, h, ins);
      for (let a = -Math.PI; a < Math.PI; a += 0.005) {
        for (const p of [placeArrow(front(z, a, 5000), z, out), placeArrow(behind(z, Math.max(-1.55, Math.min(1.55, a))), z, out)]) {
          // The badge is a little over half the arrow's reach; only the tip of its pointer may come nearer.
          for (const c of z.controls) expect(Math.hypot(p.x - c.x, p.y - c.y)).toBeGreaterThanOrEqual(c.r + z.reach * 0.6);
          expect(p.x - z.reach).toBeGreaterThanOrEqual(ins.left);
          expect(p.x + z.reach).toBeLessThanOrEqual(w - ins.right);
          expect(p.y + z.reach).toBeLessThanOrEqual(h - ins.bottom);
        }
      }
    }
  });

  it('moves continuously as the objective swings round in front', () => {
    const z = arrowZones(667, 375, INSET_PRESETS.notch);
    let prev = placeArrow(front(z, -Math.PI, 5000), z, newArrowPlacement());
    const p = newArrowPlacement();
    let jumps = 0;
    for (let a = -Math.PI + 0.002; a < Math.PI; a += 0.002) {
      placeArrow(front(z, a, 5000), z, p);
      // A step of 0.002 rad (a tenth of a degree) never moves it far, corners and cut-backs included,
      // except once: across the hero, straight down.
      if (Math.hypot(p.x - prev.x, p.y - prev.y) >= 14) {
        jumps++;
        expect(Math.abs(prev.x - p.x)).toBeCloseTo(2 * z.heroClear, 0);
      }
      prev = { ...p };
    }
    expect(jumps).toBe(1);
  });
});
