/**
 * SWING: the terrain height as a pure function of direction, for point queries without a mesh
 * (where the coast is, how high a hill is, what the flattened city looks like from far away).
 *
 * It repeats generateTerrain's height stack (generator.ts: noise instances, continents, mountains,
 * hills, craters, terraces and the flatten mask) for one direction. The noise instances are created
 * in the same order from the same seed, so at a mesh vertex it returns that vertex's height
 * (MeshData.data.x) up to float32 rounding; tests/planet checks that. Keep the two in step.
 */
import { lerp, smoothMax, smoothMin, smoothstep } from '../core/math';
import { Simplex3 } from '../core/noise';
import { Rng, mixSeed } from '../core/rng';
import { flattenHeight, flattenWeight } from './flatten';
import { sizeFrequencyFactor, type ShapeParams } from './params';

/** Height in terrain units at a unit direction (x, y, z). */
export type HeightAt = (x: number, y: number, z: number) => number;

export function createHeightField(s: ShapeParams): HeightAt {
  const rng = new Rng(mixSeed(s.seed, 0x7e11a));
  const mk = () => new Simplex3(rng.next);
  const nWarpX = mk();
  const nWarpY = mk();
  const nWarpZ = mk();
  const nCont = mk();
  const nRidge = mk();
  const nMask = mk();
  const nHill = mk();
  // nTemp and nMoist follow in generateTerrain; heights do not use them.

  const sf = sizeFrequencyFactor(s.size);
  const cf = s.continentScale * sf;
  const warpAmt = s.warp * 0.45;
  const wf = (1.1 + s.continentScale * 0.6) * sf;
  const mf = s.mountainScale * 1.4 * sf;
  const maskF = 1.3 * sf;
  const hillF = 7 * sf;
  const hillAmt = 0.24 * s.roughness;
  const craters = s.craters > 0.001 ? makeCraters(s.craters, new Rng(mixSeed(s.seed, 0xc4a7e5)), 1 / Math.pow(sf, 0.7)) : null;
  const flatten = s.flatten;

  return (x: number, y: number, z: number): number => {
    let qx = x;
    let qy = y;
    let qz = z;
    if (warpAmt > 0) {
      qx += warpAmt * nWarpX.fbm(x * wf, y * wf, z * wf, 2);
      qy += warpAmt * nWarpY.fbm(x * wf, y * wf, z * wf, 2);
      qz += warpAmt * nWarpZ.fbm(x * wf, y * wf, z * wf, 2);
    }
    let c = nCont.fbm(qx * cf, qy * cf, qz * cf, 6, 2.0, 0.5) * 2.2;
    c = smoothMax(c, -0.85, 0.35);
    const land = c > 0 ? c * 0.6 : c;
    const inland = smoothstep(-0.04, 0.32, c);
    let mtn = 0;
    if (inland > 0 && s.mountainHeight > 0) {
      const rangeMask = smoothstep(-0.25, 0.3, nMask.fbm(x * maskF + 3.1, y * maskF - 1.7, z * maskF, 2));
      if (rangeMask > 0) {
        const r = nRidge.ridged(qx * mf, qy * mf, qz * mf, 5);
        mtn = Math.pow(r, 2.4) * 1.35 * rangeMask * inland * s.mountainHeight;
      }
    }
    const hills = hillAmt > 0 ? nHill.fbm(x * hillF, y * hillF, z * hillF, 4, 2.1, 0.5) * hillAmt * (0.35 + 0.65 * inland) : 0;
    // The generator stores heights in a Float32Array between passes; round the same way.
    let h = Math.fround(land + mtn + hills);
    if (craters) h = Math.fround(h + craters(x, y, z));
    if (s.terraces > 0.001) {
      const step = 0.12;
      const t = h / step;
      const fl = Math.floor(t);
      const stepped = (fl + smoothstep(0.38, 0.62, t - fl)) * step;
      h = Math.fround(lerp(h, stepped, s.terraces));
    }
    if (flatten) h = Math.fround(flattenHeight(h, flattenWeight(x, y, z, flatten), flatten));
    return h;
  };
}

/** The crater set of generator.ts applyCraters(), as a height offset at a direction. */
function makeCraters(amount: number, rng: Rng, sizeScale: number): HeightAt {
  const count = Math.round(Math.pow(amount, 1.4) * 260) + 3;
  const cx = new Float32Array(count);
  const cy = new Float32Array(count);
  const cz = new Float32Array(count);
  const cr = new Float32Array(count);
  const cosMax = new Float32Array(count);
  const floor = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const [x, y, z] = rng.unitVector();
    cx[i] = x;
    cy[i] = y;
    cz[i] = z;
    const r = (0.025 + Math.pow(rng.next(), 3.2) * 0.3) * sizeScale;
    cr[i] = r;
    cosMax[i] = Math.cos(Math.min(r * 1.9, Math.PI));
    floor[i] = rng.range(-0.7, -0.35);
  }
  const rimWidth = 0.75;
  const rimSteep = 0.45;
  const k = 0.3;
  return (x, y, z) => {
    let dh = 0;
    for (let i = 0; i < count; i++) {
      const d = x * cx[i] + y * cy[i] + z * cz[i];
      if (d < cosMax[i]) continue;
      const r = cr[i];
      const t = Math.sqrt(Math.max(0, 2 - 2 * d)) / r;
      const cavity = t * t - 1;
      const rimX = Math.min(t - 1 - rimWidth, 0);
      const rim = rimSteep * rimX * rimX;
      let shape = smoothMax(cavity, floor[i], k);
      shape = smoothMin(shape, rim, k);
      dh += shape * (0.12 + r * 1.6);
    }
    return smoothMax(dh, -0.9, 0.3);
  };
}
