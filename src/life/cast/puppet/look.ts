/** What a puppet looks like: its inks, build, prints and wardrobe, and how that is written to its row. */
import { Color } from 'three';
import { INK, LOOK, LOOK_TEXELS } from './layout';
import { DEFAULT_BUILD, type Build } from './rig';

export type InkName = keyof typeof INK;

export interface Look {
  /** sRGB colours. Missing ones fall back to `BASE_INKS`. */
  ink: Partial<Record<InkName, number>>;
  /** Extra gloss of an ink, 0–1 (vinyl boots, lips, a polished hat). */
  shine?: Partial<Record<InkName, number>>;
  /** Chest, belly and hip girth; depth. */
  body: [number, number, number, number];
  /** How far the belly leads (m). */
  belly: number;
  /** Width, height, depth of the head; jaw (−1 pointed … 1 heavy). */
  head: [number, number, number, number];
  /** Skirt or coat tails: length below the waist (m, 0 none), flare at the hem (m), ink. */
  skirt: [number, number, InkName];
  /** Print and scale on the top, print and scale below. */
  prints: [number, number, number, number];
  /** Wardrobe: hair, hat, held or worn thing (0 none). */
  hair: number;
  hat: number;
  prop: number;
  /** Sock length up the leg, 0–1. */
  socks: number;
  /** Eyes: size, spacing, height (head radii), whites (0 dots … 1 cartoon). */
  eyes: [number, number, number, number];
  /** Glasses (0–3), beard (0–1; 2 is an animal's muzzle), freckles, lashes. */
  paint: [number, number, number, number];
  nose: number;
  ears: number;
  /** Flare of the cuffs: sleeves, trousers. */
  cuffs: [number, number];
  /** Sign atlas cell and the scale from the board to the cell. */
  sign: [number, number, number, number];
  /** Gap between the front teeth, slit pupils (0–1); brows: thickness, and how far to the line's ink from the hair's. */
  odd: [number, number, number, number];
  build: Build;
}

export const BASE_INKS: Record<InkName, number> = {
  skin: 0xe6b089,
  top: 0x2a9d8f,
  top2: 0xf6eeda,
  bottom: 0x34476b,
  bottom2: 0x5b74a6,
  shoe: 0x3a2f2c,
  sole: 0xf3ead6,
  hair: 0x4a2f22,
  hat: 0xe0584c,
  hat2: 0x2f3444,
  prop: 0xf3ead6,
  prop2: 0x3b3f4a,
  line: 0x241a1c,
  mouth: 0xd9685f,
  palm: 0xf4c9a8,
  light: 0xffffff,
};

export function baseLook(): Look {
  return {
    ink: {},
    body: [1, 1, 1, 0.86],
    belly: 0.01,
    head: [1, 1, 1, 0],
    skirt: [0, 0, 'bottom'],
    prints: [0, 1, 0, 1],
    hair: 0,
    hat: 0,
    prop: 0,
    socks: 0.14,
    eyes: [0.104, 0.4, -0.07, 0],
    paint: [0, 0, 0, 0],
    nose: 0.8,
    ears: 0.9,
    cuffs: [0.08, 0.06],
    sign: [0, 0, 1, 1],
    odd: [0, 0, 1, 0.35],
    build: { ...DEFAULT_BUILD },
  };
}

const c = new Color();

export function writeLook(out: Float32Array, row: number, look: Look): void {
  const o = row * LOOK_TEXELS * 4;
  const put = (texel: number, x: number, y: number, z: number, w: number) => {
    out[o + texel * 4] = x;
    out[o + texel * 4 + 1] = y;
    out[o + texel * 4 + 2] = z;
    out[o + texel * 4 + 3] = w;
  };
  for (const name of Object.keys(INK) as InkName[]) {
    c.set(look.ink[name] ?? BASE_INKS[name]);
    put(INK[name], c.r, c.g, c.b, look.shine?.[name] ?? 0);
  }
  const b = look.build;
  put(LOOK.body, ...look.body);
  put(LOOK.head, ...look.head);
  put(LOOK.limbs, b.armR, b.legR, b.sleeveCut, b.trouserCut);
  put(LOOK.skirt, look.skirt[0], look.skirt[1], INK[look.skirt[2]], 0);
  put(LOOK.prints, ...look.prints);
  put(LOOK.slots, look.hair, look.hat, look.prop, look.socks);
  put(LOOK.eyes, ...look.eyes);
  put(LOOK.paint, ...look.paint);
  put(LOOK.sizes, b.handSize, b.shoeSize, look.nose, look.ears);
  put(LOOK.cuts, look.cuffs[0], look.cuffs[1], look.belly, 0);
  put(LOOK.sign, ...look.sign);
  put(LOOK.odd, ...look.odd);
}

/** Keep the CPU's build in step with the look (shoulders, hips, head). */
export function fitBuild(look: Look): Look {
  look.build.chest = look.body[0];
  look.build.hips = look.body[2];
  look.build.headW = look.head[0];
  look.build.headH = look.head[1];
  look.build.headD = look.head[2];
  return look;
}

/** Mix two sRGB colours (in linear light). */
export function mixHex(a: number, b: number, t: number): number {
  const x = new Color(a);
  return x.lerp(new Color(b), t).getHex();
}
