/** Wheels: a tyre and a face for each design in the catalogue. In the axle's frame: x out of the car. */
import type { WheelsId } from '../../contracts/cosmetics';
import { CAR } from '../carModel';
import { HeroMesh, KIND, type Look, type Profile, placed, rounded } from './mesh';

const R = CAR.wheelRadius;
const H = CAR.wheelWidth / 2;
/** The lathe turns round y; the axle is x, out of the car. */
const AXLE = placed(0, 0, 0, 0, 0, -Math.PI / 2);

const chrome: Look = { color: 0xf2f4f6, gloss: 0.94, metal: 1 };

function tyre(m: HeroMesh, bone: number, S: number, look: Look = { kind: KIND.tyre, gloss: 0.28 }): void {
  const p: Profile = [[0.2, -H + 0.035], [0.236, -H + 0.004], [0.286, -H], [0.322, -H + 0.03], [R, -H + 0.075], [R, H - 0.075], [0.322, H - 0.03], [0.286, H], [0.236, H - 0.004], [0.2, H - 0.035]];
  m.lathe(rounded(p, 0.022, 2), 32 * S, bone, look, AXLE);
  // The back of the wheel, never looked at for long.
  m.lathe([[0, -H + 0.04], [0.2, -H + 0.035]], 14, bone, { color: 0x15161a, gloss: 0.2 }, AXLE);
}

/** Add one wheel's parts to `m`, all on `bone`. */
export function buildWheel(m: HeroMesh, id: WheelsId, bone: number, fine = false): void {
  const S = fine ? 2 : 1;
  tyre(m, bone, S);
  switch (id) {
    default: {
      // Pressed steel in cream, a chrome beauty ring and a cap you could see your face in.
      m.lathe(rounded([[0.214, H - 0.03], [0.206, H - 0.012], [0.193, H - 0.018], [0.186, H - 0.045]], 0.006, 2), 30 * S, bone, chrome, AXLE);
      m.lathe(rounded([[0.188, H - 0.045], [0.165, H - 0.062], [0.12, H - 0.052], [0.1, H - 0.03], [0.09, H - 0.03]], 0.012, 2), 30 * S, bone, { kind: KIND.disc, param: 0, color: 0xfdf0d0, gloss: 0.6 }, AXLE);
      m.lathe(rounded([[0.094, H - 0.034], [0.088, H - 0.008], [0.06, H + 0.012], [0, H + 0.018]], 0.02, 3), 24 * S, bone, chrome, AXLE);
      m.lathe([[0.034, H + 0.014], [0.03, H + 0.021], [0, H + 0.0225]], 14 * S, bone, { kind: KIND.trim, gloss: 0.9 }, AXLE);
    }
  }
}
