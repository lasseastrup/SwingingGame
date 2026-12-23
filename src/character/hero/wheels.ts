/** Wheels: a tyre and a face for each design in the catalogue. In the axle's frame: x out of the car. */
import * as THREE from 'three';
import type { WheelsId } from '../../contracts/cosmetics';
import { CAR } from '../carModel';
import { HeroMesh, KIND, type Look, type Profile, placed, rounded } from './mesh';

const R = CAR.wheelRadius;
const H = CAR.wheelWidth / 2;
/** The lathe turns round y; the axle is x, out of the car. */
const AXLE = placed(0, 0, 0, 0, 0, -Math.PI / 2);

const chrome: Look = { color: 0xf2f4f6, gloss: 0.94, metal: 1 };

/** Bigger than the arches were made for: the monster wheels lift the car with them. */
export const MONSTER = { radius: 0.47, half: 0.19, out: 0.06, lift: 0.2 } as const;

/** How big the wheels of a design are (radius, m), how far out they stand and how far they lift the body. */
export const wheelSize = (id: WheelsId): { radius: number; out: number; lift: number } => (id === 'monster' ? MONSTER : { radius: R, out: 0, lift: 0 });

const rubber: Look = { kind: KIND.tyre, gloss: 0.28 };

function tyre(m: HeroMesh, bone: number, S: number, look: Look = rubber): void {
  const p: Profile = [[0.2, -H + 0.035], [0.236, -H + 0.004], [0.286, -H], [0.322, -H + 0.03], [R, -H + 0.075], [R, H - 0.075], [0.322, H - 0.03], [0.286, H], [0.236, H - 0.004], [0.2, H - 0.035]];
  m.lathe(S > 1 ? rounded(p, 0.022, 2) : p, S > 1 ? 56 : 30, bone, look, AXLE, 0, 2 * Math.PI, 0.3);
  // The back of the wheel, never looked at for long.
  m.lathe([[0, -H + 0.04], [0.2, -H + 0.035]], 12, bone, { color: 0x15161a, gloss: 0.2 }, AXLE);
}

/** A hub cap in the bumpers' colour, so every design still belongs to the car. */
function cap(m: HeroMesh, bone: number, S: number, r: number, x: number, look: Look = chrome): void {
  m.lathe(rounded([[r, x - 0.025], [r * 0.94, x], [r * 0.6, x + 0.018], [0, x + 0.024]], 0.012, S), 14 * S, bone, look, AXLE);
}

/** Add one wheel's parts to `m`, all on `bone`. */
export function buildWheel(m: HeroMesh, id: WheelsId, bone: number, fine = false): void {
  const S = fine ? 2 : 1;
  const n = fine ? 3 : 1;
  switch (id) {
    case 'gold': {
      tyre(m, bone, S);
      const gold: Look = { color: 0xf6b83a, gloss: 0.9, metal: 1 };
      m.lathe(rounded([[0.222, H - 0.02], [0.214, H + 0.004], [0.196, H - 0.004], [0.186, H - 0.09]], 0.008, n), 26 * S, bone, gold, AXLE);
      m.lathe([[0.19, H - 0.095], [0, H - 0.1]], 16 * S, bone, { color: 0x1a1208, gloss: 0.2 }, AXLE);
      // Five spokes, each a blade.
      for (let k = 0; k < 5; k++) {
        const g = new THREE.BoxGeometry(0.045, 0.165, 0.062, 1, 2, 1);
        const p = g.getAttribute('position');
        for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.05) p.setZ(i, p.getZ(i) * 1.45);
        g.computeVertexNormals();
        m.stock(g, bone, gold, placed(H - 0.022, 0, 0, (k * 2 * Math.PI) / 5, 0, 0).multiply(placed(0, 0.115, 0, 0, 0, 0.1)));
      }
      cap(m, bone, S, 0.062, H + 0.016, gold);
      m.stock(new THREE.OctahedronGeometry(0.03, 0), bone, { color: 0xe0203a, gloss: 0.96, metal: 0.35 }, placed(H + 0.04, 0, 0, 0, 0, 0, 0.6, 1, 1));
      break;
    }
    case 'cheese': {
      // A whole gouda with a wedge out of it, so you can see it go round.
      const from = 0.34;
      const to = 2 * Math.PI - 0.34;
      const rind: Look = { color: 0xf08a1c, gloss: 0.5 };
      const paste: Look = { kind: KIND.disc, param: 1, color: 0xffd257, gloss: 0.35 };
      m.lathe(rounded([[0.262, H - 0.002], [0.306, H - 0.014], [R, H - 0.06], [R, -H + 0.06], [0.306, -H + 0.014], [0.2, -H]].reverse() as [number, number][], 0.02, n), 28 * S, bone, rind, AXLE, from, to);
      m.lathe([[0.264, H - 0.004], [0, H + 0.004]], 26 * S, bone, paste, AXLE, from, to);
      m.lathe([[0.264, -H + 0.004], [0, -H]].reverse() as [number, number][], 14, bone, rind, AXLE, from, to);
      for (const a of [from, to]) {
        const s = a === from ? -1 : 1;
        m.sheet((u, v, o) => {
          const r = u * (R - 0.006);
          o.set(Math.sin(a) * r, -H + 0.01 + v * (2 * H - 0.02), Math.cos(a) * r);
        }, 3, 3, bone, paste, { matrix: s > 0 ? AXLE : AXLE, both: true });
      }
      cap(m, bone, S, 0.058, H + 0.012, { kind: KIND.trim, gloss: 0.8 });
      break;
    }
    case 'donut': {
      const dough: Look = { kind: KIND.soft, color: 0xe0a050, gloss: 0.3 };
      const ring: [number, number][] = [];
      const k = fine ? 18 : 11;
      for (let i = 0; i <= k; i++) {
        const a = (i / k) * 2 * Math.PI;
        ring.push([0.203 + 0.127 * Math.cos(a), -0.015 - 0.118 * Math.sin(a) * -1]);
      }
      m.lathe(ring, 30 * S, bone, dough, AXLE, 0, 2 * Math.PI, -1);
      // Icing down over the edge, in drips.
      m.sheet((u, v, o) => {
        const a = u * 2 * Math.PI;
        const drip = 0.16 * Math.sin(a * 7) + 0.1 * Math.sin(a * 4 + 1);
        const q = 0.12 + drip * 0.5 + v * (Math.PI - 0.24 - drip * 0.2);
        const r = 0.203 + 0.133 * Math.cos(q);
        o.set(Math.sin(a) * r, -0.015 + 0.13 * Math.sin(q), Math.cos(a) * r);
      }, 42 * S, 6 * S, bone, { kind: KIND.disc, param: 2, color: 0xff7fb6, gloss: 0.62 }, { matrix: AXLE, both: false });
      m.lathe([[0.09, -0.05], [0, -0.05]], 10, bone, { color: 0x2a1a10, gloss: 0.1 }, AXLE);
      cap(m, bone, S, 0.05, 0.0, { kind: KIND.trim, gloss: 0.8 });
      break;
    }
    case 'cookie': {
      const dough: Look = { kind: KIND.disc, param: 3, color: 0xd99a4e, gloss: 0.15 };
      m.lathe([[0, -H + 0.03], [0.24, -H + 0.03], [0.306, -H + 0.05], [R, -H + 0.1], [R, H - 0.1], [0.306, H - 0.045], [0.24, H - 0.02], [0.12, H - 0.008], [0, H]], 30 * S, bone, dough, AXLE, 0, 2 * Math.PI, 0.3);
      const chips = [[0, 0.09], [1.1, 0.2], [1.9, 0.13], [2.7, 0.23], [3.5, 0.16], [4.2, 0.25], [4.9, 0.12], [5.6, 0.22], [0.5, 0.26], [3.1, 0.06]];
      chips.forEach(([a, r], i) => m.stock(new THREE.SphereGeometry(0.032 + 0.007 * (i % 3), 8 * S, 5 * S), bone, { kind: KIND.soft, color: 0x3a1d10, gloss: 0.45 }, placed(H - 0.012 - 0.16 * Math.max(0, r - 0.2), Math.sin(a) * r, Math.cos(a) * r, a, 0, 0, 0.62, 1, 1.15)));
      // Bitten, once, to check.
      break;
    }
    case 'wagon': {
      const wood: Look = { kind: KIND.disc, param: 4, color: 0xa86a34, gloss: 0.3 };
      const iron: Look = { color: 0x3c4048, gloss: 0.6, metal: 0.9 };
      m.lathe([[0.312, -0.05], [R, -0.052], [R, 0.052], [0.312, 0.05]], 32 * S, bone, iron, AXLE);
      m.lathe([[0.268, 0.045], [0.264, -0.045]], 28 * S, bone, wood, AXLE);
      m.lathe([[0.312, 0.046], [0.268, 0.046]], 28 * S, bone, wood, AXLE);
      m.lathe([[0.268, -0.046], [0.312, -0.046]], 28 * S, bone, wood, AXLE);
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * 2 * Math.PI;
        m.tube([v3(0, Math.sin(a) * 0.05, Math.cos(a) * 0.05), v3(0, Math.sin(a) * 0.17, Math.cos(a) * 0.17), v3(0, Math.sin(a) * 0.272, Math.cos(a) * 0.272)], [0.022, 0.026, 0.02], 6 * S, bone, wood, { caps: false });
      }
      m.lathe(rounded([[0, -0.1], [0.055, -0.1], [0.082, -0.05], [0.082, 0.05], [0.055, 0.12], [0.045, 0.16], [0, 0.165]], 0.012, n), 14 * S, bone, wood, AXLE);
      for (const x of [-0.045, 0.045]) m.lathe([[0.085, x - 0.012], [0.09, x - 0.01], [0.09, x + 0.01], [0.085, x + 0.012]], 14 * S, bone, iron, AXLE);
      break;
    }
    case 'monster': {
      const M = MONSTER;
      const h = M.half;
      const p: Profile = [[0.22, -h + 0.05], [0.29, -h], [0.4, -h + 0.005], [M.radius - 0.02, -h + 0.05], [M.radius - 0.02, h - 0.05], [0.4, h - 0.005], [0.29, h], [0.22, h - 0.05]];
      m.lathe(p, 30 * S, bone, { color: 0x1c1c21, gloss: 0.3 }, AXLE, 0, 2 * Math.PI, 0.3);
      // Lugs like a tractor's.
      const lugs = 14;
      for (let k = 0; k < lugs; k++) {
        for (const s of [-1, 1]) {
          const a = ((k + (s > 0 ? 0.5 : 0)) / lugs) * 2 * Math.PI;
          m.stock(new THREE.BoxGeometry(h * 1.02, 0.05, 0.075), bone, { color: 0x1c1c21, gloss: 0.32 }, placed(0, 0, 0, a, 0, 0).multiply(placed(s * h * 0.5, M.radius - 0.022, 0, 0, s * 0.42, 0)));
        }
      }
      m.lathe([[0, -h + 0.04], [0.22, -h + 0.05]], 12, bone, { color: 0x15161a, gloss: 0.2 }, AXLE);
      m.lathe(rounded([[0.232, h - 0.055], [0.222, h - 0.02], [0.2, h - 0.03], [0.18, h - 0.09], [0.08, h - 0.075], [0.075, h - 0.02], [0, h - 0.012]], 0.01, n), 22 * S, bone, chrome, AXLE);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * 2 * Math.PI;
        m.stock(new THREE.CylinderGeometry(0.0145, 0.0145, 0.025, 6).rotateZ(Math.PI / 2), bone, { kind: KIND.trim, gloss: 0.8 }, placed(h - 0.07, Math.sin(a) * 0.135, Math.cos(a) * 0.135));
      }
      break;
    }
    case 'melon': {
      // Half a melon each: the cut face outwards.
      m.lathe([[0.02, -H - 0.07], [0.15, -H - 0.045], [0.25, -H + 0.02], [0.31, -H + 0.1], [R, 0.045], [R - 0.004, H - 0.04]], 34 * S, bone, { color: 0x2f8f3a, gloss: 0.5 }, AXLE, 0, 2 * Math.PI, -1);
      m.sheet((u, v, o) => {
        // Dark stripes, laid on.
        const k = Math.floor(u * 9 + 1e-6);
        const a = ((k + 0.5 + (u * 9 - k - 0.5) * (0.34 + 0.12 * Math.sin(v * 9 + k))) / 9) * 2 * Math.PI + 0.05 * Math.sin(v * 7 + k * 2);
        const q = Math.PI * 0.5 * v;
        o.set(Math.sin(a) * (R + 0.002) * Math.cos(q * 0.93), 0.045 - (H + 0.115) * Math.sin(q), Math.cos(a) * (R + 0.002) * Math.cos(q * 0.93));
      }, 9, 7 * S, bone, { color: 0x14491f, gloss: 0.5 }, { matrix: AXLE, both: true });
      m.lathe([[R - 0.004, H - 0.04], [R - 0.012, H - 0.03], [0.27, H - 0.022], [0, H - 0.016]], 34 * S, bone, { kind: KIND.disc, param: 5, color: 0xffffff, gloss: 0.6 }, AXLE);
      break;
    }
    case 'vinyl': {
      const black: Look = { kind: KIND.disc, param: 6, color: 0x111114, gloss: 0.75 };
      // A stack of records, the label out.
      for (let k = 0; k < 5; k++) {
        const x = H - 0.02 - k * 0.05;
        const last = k === 0;
        m.lathe([[R - 0.012, x - 0.014], [R, x - 0.009], [R, x + 0.003], [R - 0.012, x + 0.008]], 34 * S, bone, { color: 0x101013, gloss: 0.7 }, AXLE);
        if (last) m.lathe([[R - 0.012, x + 0.008], [0.2, x + 0.008], [0, x + 0.0085]], 34 * S, bone, black, AXLE);
      }
      m.lathe([[0, -H + 0.03], [0.24, -H + 0.03], [0.24, H - 0.03]], 16, bone, { color: 0x101013, gloss: 0.3 }, AXLE);
      cap(m, bone, S, 0.02, H + 0.004);
      break;
    }
    default: {
      tyre(m, bone, S);
      // Pressed steel in cream, a chrome beauty ring and a cap you could see your face in.
      m.lathe(rounded([[0.214, H - 0.03], [0.206, H - 0.012], [0.193, H - 0.018], [0.186, H - 0.045]], 0.006, n), (fine ? 60 : 26), bone, chrome, AXLE);
      m.lathe(rounded([[0.188, H - 0.045], [0.165, H - 0.062], [0.12, H - 0.052], [0.1, H - 0.03], [0.09, H - 0.03]], 0.012, n), (fine ? 60 : 24), bone, { kind: KIND.disc, param: 0, color: 0xfdf0d0, gloss: 0.6 }, AXLE);
      m.lathe(rounded([[0.094, H - 0.034], [0.088, H - 0.008], [0.06, H + 0.012], [0, H + 0.018]], 0.02, n), (fine ? 48 : 18), bone, chrome, AXLE);
      m.lathe([[0.034, H + 0.014], [0.03, H + 0.021], [0, H + 0.0225]], fine ? 28 : 12, bone, { kind: KIND.trim, gloss: 0.9 }, AXLE);
    }
  }
}

const v3 = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
