/** What the stage furniture is made of. `own` takes the colour of the piece it is on. */
import { ART, GLOW, stuff, type Toy } from '../../life/kit/toy';

export const M = {
  own: stuff(0xffffff, { paint: 1, gloss: 0.56 }),
  ownDark: stuff(0xc4c4c4, { paint: 1, gloss: 0.5 }),
  ownCloth: stuff(0xffffff, { paint: 1, gloss: 0.12 }),
  white: stuff(0xfaf6ec, { gloss: 0.45 }),
  cream: stuff(0xfff0d2, { gloss: 0.4 }),
  night: stuff(0x242a5c, { gloss: 0.5 }),
  ink: stuff(0x1f1e2a, { gloss: 0.6 }),
  coral: stuff(0xff6b57, { gloss: 0.5 }),
  mustard: stuff(0xffc23d, { gloss: 0.5 }),
  teal: stuff(0x2fc4b2, { gloss: 0.5 }),
  sky: stuff(0x6cc5ff, { gloss: 0.5 }),
  pink: stuff(0xff9ac1, { gloss: 0.5 }),
  red: stuff(0xe2382e, { gloss: 0.62 }),
  yellow: stuff(0xffbf1c, { gloss: 0.56 }),
  steel: stuff(0x9aa2ab, { gloss: 0.8 }),
  chrome: stuff(0xd9dde1, { gloss: 1 }),
  brass: stuff(0xd9a441, { gloss: 0.95 }),
  rubber: stuff(0x2a292e, { gloss: 0.16 }),
  dark: stuff(0x34333c, { gloss: 0.3 }),
  black: stuff(0x151419, { gloss: 0.1 }),
  beige: stuff(0xe0d5b8, { gloss: 0.45 }),
  beigeDark: stuff(0xb9ad8d, { gloss: 0.4 }),
  wood: stuff(0xb98352, { gloss: 0.3 }),
  woodDark: stuff(0x81562f, { gloss: 0.3 }),
  whitewash: stuff(0xf4eee0, { gloss: 0.12 }),
  grass: stuff(0x83b85c, { gloss: 0.04 }),
  grassDark: stuff(0x74aa50, { gloss: 0.04 }),
  leaf: stuff(0x4a8a45, { gloss: 0.08 }),
  leafLight: stuff(0x62a552, { gloss: 0.08 }),
  hedge: stuff(0x508f4a, { gloss: 0.08 }),
  soil: stuff(0x7a5638, { gloss: 0.04 }),
  stone: stuff(0xcfc6b8, { gloss: 0.12 }),
  stoneDark: stuff(0xa89f92, { gloss: 0.12 }),
  brick: stuff(0xb8654c, { gloss: 0.12 }),
  tile: stuff(0xe07a53, { gloss: 0.26 }),
  tileDark: stuff(0xc9623f, { gloss: 0.26 }),
  wall: stuff(0xfff1d8, { gloss: 0.1 }),
  wicker: stuff(0xc9985a, { gloss: 0.2 }),
  wickerDark: stuff(0xa87940, { gloss: 0.2 }),
  leather: stuff(0x7c4a2b, { gloss: 0.4 }),
  hay: stuff(0xe6c05c, { gloss: 0.06 }),
  carpet: stuff(0xcf3540, { gloss: 0.05 }),
  wool: { coral: stuff(0xff6b57, { gloss: 0.02 }), mustard: stuff(0xffc23d, { gloss: 0.02 }), teal: stuff(0x2fc4b2, { gloss: 0.02 }), sky: stuff(0x6cc5ff, { gloss: 0.02 }), pink: stuff(0xff9ac1, { gloss: 0.02 }), cream: stuff(0xfff3dc, { gloss: 0.02 }) },
  cotton: stuff(0xfdfaf2, { gloss: 0.16 }),
  hose: stuff(0x2b2a33, { gloss: 0.6 }),
  picture: stuff(0xffffff, { gloss: 0.3, art: ART.atlas }),
  /** A picture with light behind it: a lamplit room. */
  lit: stuff(0xffffff, { gloss: 0.1, art: ART.atlas, glow: GLOW.sign }),
  /** Lamps, by the levels of the instance they are on. */
  lamp: stuff(0xfff2cf, { gloss: 0.6, glow: GLOW.head }),
  alarm: stuff(0xd8362c, { gloss: 0.7, glow: GLOW.tail }),
  beacon: stuff(0xf09a36, { gloss: 0.7, glow: GLOW.beacon }),
  flame: stuff(0xffd9a0, { gloss: 0.1, glow: GLOW.head }),
  glint: stuff(0xe8f1ff, { gloss: 0.1, glow: GLOW.head }),
  lens: stuff(0x15151d, { gloss: 0.86 }),
} as const;

/** The story's colours in a row, for what comes in many. */
export const COLOURS = [0xff6b57, 0xffc23d, 0x2fc4b2, 0x6cc5ff, 0xff9ac1, 0xfff0d2] as const;
export const WOOLS = [M.wool.coral, M.wool.cream, M.wool.teal, M.wool.mustard, M.wool.pink, M.wool.sky] as const;

/** A post from the ground up, round, with a cap. */
export function post(t: Toy, x: number, z: number, y0: number, y1: number, r: number, s: Parameters<Toy['box']>[7]): void {
  t.put(x, 0, z, () => t.turn([[r, y0], [r, y1 - r * 0.5], [r * 0.7, y1 - r * 0.12], [0, y1]], t.seg(10, 5), s));
}

/** An eye that has seen a lot: a white ball, a pupil looking a little inwards, and a heavy lid. */
export function eye(t: Toy, r: number, o: { lid?: Parameters<Toy['box']>[7]; heavy?: number; look?: readonly [number, number] } = {}): void {
  t.ball(0, 0, 0, r, r, r * 0.8, M.white, { segments: 14, rings: 9 });
  if (t.detail > 1) return;
  const [lx, ly] = o.look ?? [0, 0];
  t.put(0, 0, 0, () => t.turn([[r * 0.46, r * 0.69], [r * 0.3, r * 0.8], [0, r * 0.845]], t.seg(12, 7), M.ink, { axis: 'z' }), { yaw: lx, pitch: -ly });
  if (o.heavy) {
    // The lid: a cap a hair larger than the eye, pulled down over it.
    const q = r * 1.07;
    t.put(0, 0, 0, () => t.ball(0, 0, 0, q, q, q * 0.84, o.lid ?? M.own, { segments: 14, rings: 6, from: 0 }), { pitch: -0.35 + o.heavy });
  }
}
