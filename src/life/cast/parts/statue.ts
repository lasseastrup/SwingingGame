/**
 * A living statue: anybody at all, gone over with stone. It stands the way statues do, and whoever
 * looks at it for long enough sees it blink; its eyes are a little too interested as well. Told to do
 * something it does it, which is what people throw coins for.
 */
import type { Human, Style } from '../human';
import type { Player } from '../player';
import { GESTURES, borrow, mood, type Cue } from '../puppet/acting';
import { BASE_INKS, mixHex, type InkName, type Look } from '../puppet/look';
import { P } from '../puppet/rig';

const { max, min } = Math;

/** The darkest and the lightest stone there is. */
const DARK = 0x4f4b47;
const LIGHT = 0xd6d1c4;

/** All of it cut from one block: the pattern of a shirt is still there, chiselled, and no more than that. */
function stone(ink: Look['ink']): Look['ink'] {
  const out: Look['ink'] = {};
  for (const name of Object.keys(BASE_INKS) as InkName[]) {
    const c = ink[name] ?? BASE_INKS[name];
    const l = (0.3 * (c >> 16) + 0.59 * ((c >> 8) & 255) + 0.11 * (c & 255)) / 255;
    out[name] = mixHex(DARK, LIGHT, 0.45 + 0.5 * l);
  }
  // It has painted all of itself but its eyes.
  out.line = 0x35322f;
  out.light = 0xf2efe6;
  return out;
}

/** How it stands, one of these for good: the thinker, the one with the plan, the one who was right, the one who made peace. */
const POSES = [GESTURES.think, GESTURES.point, GESTURES.handsOnHips, GESTURES.openArms];

export function statue(s: Style): Style {
  s.look.ink = stone(s.look.ink);
  s.look.shine = {};
  s.look.paint[3] = 0;
  const seed = s.seed ?? 0.5;
  const stand = POSES[Math.floor(seed * 3.999)];
  let still = false;
  let yaw = 0, pitch = 0, roll = 0;
  return {
    ...s,
    gait: { bounce: 0, sway: 0.2, stoop: 0 },
    mood: 'neutral',
    moodK: 1,
    lids: 0.08,
    own: {
      ...s.own,
      idle(p: Float32Array, a: number, c: Cue) {
        // The same moment for ever.
        const q = borrow(c, seed, 3);
        q.t = 9;
        q.yaw = 0.35;
        q.pitch = -0.3;
        stand(p, a, q);
        mood(p, a, 'neutral');
        p[a + P.blush] = 0;
        yaw = p[a + P.headYaw];
        pitch = p[a + P.headPitch];
        roll = p[a + P.headRoll];
        still = true;
      },
    },
    tweak(p: Float32Array, h: Human, pl: Player, dt: number) {
      s.tweak?.(p, h, pl, dt);
      p[P.blush] = 0;
      if (!still) return;
      still = false;
      p[P.headYaw] = yaw;
      p[P.headPitch] = pitch;
      p[P.headRoll] = roll;
      // Only its eyes follow.
      p[P.lookX] = max(-1, min(1, (pl.yaw - yaw) * 1.4)) * pl.heed;
      p[P.lookY] = max(-1, min(1, -pl.pitch * 1.4)) * pl.heed;
    },
  };
}
