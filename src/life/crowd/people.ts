/**
 * Who lives in Handover. A seed becomes a person: age, build, skin, hair, an outfit from a list put
 * together by hand (colours that go together, not dice), and sometimes a hat, glasses, a beard, a
 * cane. Nothing here is a costume of anybody's culture for a joke; people wear what people wear.
 *
 * The hero is the most saturated thing in the city and it is orange: nobody wears a lot of orange or
 * bright yellow.
 */
import { Rng, mixSeed } from '../../core/rng';
import { PRINT } from '../cast/puppet/layout';
import { baseLook, fitBuild, mixHex, type InkName, type Look } from '../cast/puppet/look';
import { styleId } from '../cast/puppet/wardrobe';
import { CARDS, SIGNS } from './signs';

export type Age = 'kid' | 'teen' | 'adult' | 'elder';

export interface Person {
  seed: number;
  age: Age;
  look: Look;
  /** Walking pace (m/s), and how much they bounce, sway and lean while at it (0–1). */
  pace: number;
  bounce: number;
  sway: number;
  stoop: number;
  /** 0 shy … 1 the first to wave. */
  bold: number;
  /** What they are carrying, by wardrobe name, or what they lean on. */
  carries: string | null;
  /** What they get about with. */
  aid: 'wheelchair' | 'rollator' | null;
  /** The sign they would hold up, and the colour of the card; −1 for people who do not make signs. */
  sign: number;
  card: number;
  /** How far the upper lids hang at rest. */
  lids: number;
  /** Height of the top of the head (m). */
  height: number;
}

const SKINS = [0xf7d5bd, 0xf0c3a0, 0xe3aa7f, 0xd2935f, 0xbb7a4c, 0x9d6240, 0x825034, 0x69402c];
const HAIRS = [0x2a2020, 0x3a2620, 0x53331f, 0x7b4a28, 0xa8632f, 0xd6a35a, 0x2a2020, 0x1f1a1d];
const GREYS = [0xd5cec4, 0xf1ede6, 0xb3aca4];
const DYES = [0xe67c9f, 0x58b4c4, 0x8d68c9, 0xd0503f, 0x7fbf7a];

const C = {
  coral: 0xe4604e, brick: 0xb1473a, rose: 0xee90a7, raspberry: 0xc23f69, plum: 0x77487a, lilac: 0xb79ed6,
  navy: 0x2b3e63, cobalt: 0x3b66bf, sky: 0x74b6dc, powder: 0xb5d5e5, teal: 0x1f978a, mint: 0xa6dcc5,
  sage: 0x90b488, forest: 0x3c6a4e, mustard: 0xc9973a, sand: 0xd9c49f, cream: 0xf4ebd8, white: 0xfbf8f2,
  stone: 0xa8a49c, charcoal: 0x3e424d, ink: 0x272832, chocolate: 0x5d3f34, denim: 0x4a6c9c, faded: 0x88a8cd,
  lime: 0xc3dc52, red: 0xcf3f3a, tan: 0xb98a5c, olive: 0x7a7f45,
} as const;

interface Outfit {
  top: number;
  top2?: number;
  print?: number;
  k?: number;
  bottom: number;
  bottom2?: number;
  bprint?: number;
  shoe: number;
  /** Socks and soles. */
  sole?: number;
  /** Sleeve and trouser length along the limb; how wide the cloth is. */
  sleeves?: number;
  legs?: number;
  wide?: number;
  /** Skirt, dress or coat below the hem: length, flare, ink. */
  skirt?: [number, number, InkName];
  hat?: number;
  hat2?: number;
  hood?: boolean;
  /** Bare legs under a skirt show tights in this colour. */
  tights?: number;
  who?: 'kid' | 'elder' | 'work';
}

const OUTFITS: Outfit[] = [
  { top: C.cream, top2: C.coral, print: PRINT.stripes, bottom: C.denim, shoe: C.white, hat: C.coral, hat2: C.navy },
  { top: C.cream, top2: C.navy, print: PRINT.stripes, k: 0.8, bottom: C.red, shoe: C.navy, hat: C.navy, hat2: C.cream },
  { top: C.coral, bottom: C.navy, shoe: C.cream, sleeves: 0.36, hat: C.cream, hat2: C.coral },
  { top: C.rose, print: PRINT.dungarees, bottom: C.denim, shoe: C.coral, sleeves: 0.38, hat: C.rose, hat2: C.denim },
  { top: C.cream, top2: C.teal, print: PRINT.dungarees, bottom: C.teal, shoe: C.chocolate, sleeves: 0.85, hat: C.teal, hat2: C.cream },
  { top: C.raspberry, top2: C.white, print: PRINT.dots, bottom: C.raspberry, shoe: C.ink, skirt: [0.24, 0.11, 'top'], tights: C.ink, sleeves: 0.3, hat: C.white, hat2: C.raspberry },
  { top: C.sage, top2: C.cream, print: PRINT.flowers, bottom: C.sage, shoe: C.tan, skirt: [0.3, 0.13, 'top'], sleeves: 0.28, hat: C.cream, hat2: C.sage },
  { top: C.navy, top2: C.white, print: PRINT.jacket, bottom: C.sand, shoe: C.chocolate, sleeves: 0.92, hat: C.sand, hat2: C.navy },
  { top: C.stone, top2: C.powder, print: PRINT.jacket, bottom: C.stone, shoe: C.ink, sleeves: 0.92, hat: C.ink, hat2: C.stone },
  { top: C.plum, top2: C.rose, print: PRINT.jacket, bottom: C.charcoal, shoe: C.ink, sleeves: 0.92, skirt: [0.2, 0.05, 'top'], hat: C.plum, hat2: C.rose },
  { top: C.lilac, bottom: C.charcoal, shoe: C.white, sleeves: 0.9, wide: 1.45, hood: true, hat: C.charcoal, hat2: C.lilac },
  { top: C.mint, top2: C.forest, print: PRINT.star, bottom: C.forest, shoe: C.white, sleeves: 0.36, legs: 0.42, hat: C.forest, hat2: C.mint },
  { top: C.lime, top2: C.white, print: PRINT.hivis, bottom: C.navy, shoe: C.tan, sleeves: 0.9, hat: C.white, hat2: C.lime, who: 'work' },
  { top: C.powder, top2: C.white, print: PRINT.gingham, bottom: C.chocolate, shoe: C.tan, sleeves: 0.9, hat: C.chocolate, hat2: C.powder },
  { top: C.brick, top2: C.sand, print: PRINT.gingham, bottom: C.denim, shoe: C.tan, sleeves: 0.6, hat: C.brick, hat2: C.sand },
  { top: C.forest, top2: C.cream, print: PRINT.chevron, bottom: C.sand, shoe: C.chocolate, sleeves: 0.92, hat: C.cream, hat2: C.forest },
  { top: C.cobalt, top2: C.rose, print: PRINT.chevron, k: 1.1, bottom: C.ink, shoe: C.rose, sleeves: 0.92, hat: C.rose, hat2: C.cobalt },
  { top: C.white, top2: C.red, print: PRINT.heart, bottom: C.faded, shoe: C.red, sleeves: 0.36, hat: C.red, hat2: C.white },
  { top: C.sky, top2: C.white, print: PRINT.dots, k: 1.2, bottom: C.white, shoe: C.sky, sleeves: 0.34, legs: 0.42, hat: C.white, hat2: C.sky },
  { top: C.red, bottom: C.red, shoe: C.ink, sleeves: 0.95, skirt: [0.17, 0.09, 'top'], wide: 1.4, tights: C.charcoal, hood: true, hat: C.red, hat2: C.cream },
  { top: C.teal, bottom: C.plum, shoe: C.ink, skirt: [0.31, 0.12, 'bottom'], sleeves: 0.9, hat: C.plum, hat2: C.teal },
  { top: C.cream, bottom: C.brick, top2: C.brick, bprint: PRINT.pinstripe, bottom2: C.sand, shoe: C.chocolate, skirt: [0.29, 0.13, 'bottom'], sleeves: 0.6, hat: C.brick, hat2: C.cream },
  { top: C.charcoal, top2: C.sky, print: PRINT.yoke, bottom: C.charcoal, shoe: C.sky, sleeves: 0.95, hat: C.sky, hat2: C.charcoal },
  { top: C.white, top2: C.forest, print: PRINT.apron, bottom: C.ink, shoe: C.ink, sleeves: 0.5, hat: C.forest, hat2: C.white, who: 'work' },
  { top: C.olive, top2: C.cream, print: PRINT.jacket, bottom: C.chocolate, shoe: C.tan, sleeves: 0.92, wide: 1.4, hat: C.olive, hat2: C.cream },
  { top: C.rose, top2: C.white, print: PRINT.stripes, k: 0.7, bottom: C.white, shoe: C.rose, skirt: [0.2, 0.14, 'bottom'], sleeves: 0.34, hat: C.white, hat2: C.rose, who: 'kid' },
  { top: C.cobalt, top2: C.white, print: PRINT.star, bottom: C.red, shoe: C.white, sleeves: 0.36, legs: 0.42, hat: C.red, hat2: C.cobalt, who: 'kid' },
  { top: C.sand, top2: C.brick, print: PRINT.argyle, bottom: C.brick, shoe: C.chocolate, sleeves: 0.92, hat: C.brick, hat2: C.sand, who: 'elder' },
  { top: C.lilac, top2: C.plum, print: PRINT.flowers, k: 0.9, bottom: C.plum, shoe: C.plum, skirt: [0.31, 0.09, 'top'], sleeves: 0.88, hat: C.plum, hat2: C.lilac, who: 'elder' },
  { top: C.mint, top2: C.white, print: PRINT.pinstripe, bottom: C.navy, shoe: C.white, sleeves: 0.5, hat: C.navy, hat2: C.mint },
  { top: C.sky, print: PRINT.dungarees, bottom: C.red, shoe: C.white, sleeves: 0.38, legs: 0.5, hat: C.red, hat2: C.sky, who: 'kid' },
  { top: C.ink, top2: C.raspberry, print: PRINT.sash, bottom: C.ink, shoe: C.raspberry, sleeves: 0.92, hat: C.raspberry, hat2: C.ink },
];

/** Builds: chest, belly, hip, depth, belly forward; legs, trunk (m); scale; limbs. Strong shapes: they are read from sixty metres. */
interface Shape {
  body: [number, number, number, number];
  belly: number;
  legs: number;
  trunk: number;
  scale: number;
  arm?: number;
  leg?: number;
  head?: [number, number, number, number];
}

const SHAPES: Shape[] = [
  { body: [1, 1, 1, 0.88], belly: 0.012, legs: 0.05, trunk: 0.02, scale: 1 },
  { body: [0.84, 0.76, 0.84, 0.88], belly: 0, legs: 0.2, trunk: 0.09, scale: 1.03, arm: 0.9, leg: 0.86, head: [0.94, 1.06, 0.98, -0.25] },
  { body: [0.86, 1.02, 1.3, 0.94], belly: 0.015, legs: 0.02, trunk: 0.03, scale: 0.98, leg: 1.18 },
  { body: [1.42, 1.18, 0.96, 0.86], belly: 0.02, legs: 0.0, trunk: 0.1, scale: 1.05, arm: 1.34, leg: 1.0, head: [0.98, 0.96, 0.98, 0.45] },
  { body: [1.14, 1.5, 1.36, 0.98], belly: 0.06, legs: -0.05, trunk: 0.05, scale: 1, arm: 1.14, leg: 1.2, head: [1.08, 0.97, 1.02, 0.5] },
  { body: [0.94, 0.94, 1.06, 0.9], belly: 0.0, legs: 0.09, trunk: 0.0, scale: 0.98, head: [1, 1, 1, -0.35] },
  { body: [1.16, 1.24, 1.16, 0.96], belly: 0.035, legs: -0.09, trunk: -0.05, scale: 0.94, leg: 1.12, head: [1.06, 0.98, 1.02, 0.2] },
  { body: [0.92, 0.88, 0.94, 0.88], belly: 0.0, legs: 0.13, trunk: 0.16, scale: 0.98, arm: 0.94, leg: 0.95, head: [0.96, 1.03, 1, 0.05] },
];

const HAIR_ANY = ['short', 'quiff', 'curls', 'afro', 'buzz', 'bob', 'bun', 'ponytail', 'long', 'spikes', 'mohawk'];
const HAIR_SOFT = ['bob', 'long', 'bun', 'puffs', 'ponytail', 'curls', 'afro', 'pigtails'];
const HAIR_KID = ['pigtails', 'puffs', 'spikes', 'short', 'bob', 'curls', 'ponytail'];
const HAIR_ELDER = ['monk', 'bun', 'curls', 'short', 'monk', 'bob', 'buzz'];
const HATS_ANY = ['beanie', 'pompom', 'cap', 'capBack', 'sunhat', 'beret', 'flatcap', 'bucket', 'headphones', 'boater'];
/** Hats that sit on top of whole hair, and the hair they go with. */
const HATS_OVER: Record<string, string[]> = {
  bow: ['bob', 'long', 'curls', 'afro', 'short', 'ponytail', 'pigtails'],
  party: ['bob', 'long', 'short', 'ponytail', 'pigtails', 'buzz'],
  flowers: ['bob', 'long', 'bun', 'ponytail', 'short'],
  headphones: ['short', 'buzz', 'long', 'ponytail', 'pigtails'],
  beret: ['bob', 'long', 'short', 'ponytail', 'pigtails', 'buzz'],
};
const CARRY = ['phone', 'coffee', 'bag', 'bag', 'groceries', 'backpack', 'backpack', 'satchel', 'satchel', 'bagel', 'icecream', 'balloon', 'newspaper', 'baguette', 'bouquet', 'camera', 'umbrella'];

/**
 * Dice make clusters: three people in the same coat side by side. Neighbouring seeds step through
 * each list by an irrational stride instead, so any handful of them is a mixture.
 */
const spread = (seed: number, stride: number, start: number): number => (((seed % 1e6) * stride + start) % 1 + 1) % 1;
const among = <T>(list: readonly T[], x: number): T => list[Math.min(list.length - 1, Math.floor(x * list.length))];

export function makePerson(seed: number, want?: Age): Person {
  const r = new Rng(mixSeed(seed, 0x9e09));
  const roll = spread(seed, 0.8191725134, 0.31);
  const age: Age = want ?? (roll < 0.17 ? 'kid' : roll < 0.27 ? 'teen' : roll < 0.84 ? 'adult' : 'elder');
  const l = baseLook();
  const s = among(SHAPES, spread(seed, 0.5698402910, 0.77));
  const kid = age === 'kid';
  const elder = age === 'elder';

  // Build.
  l.body = [...s.body];
  l.belly = s.belly;
  l.head = s.head ? [...s.head] : [1, 1, 1, r.range(-0.2, 0.25)];
  const b = l.build;
  b.scale = s.scale * r.range(0.965, 1.035);
  b.legs = s.legs + r.range(-0.02, 0.02);
  b.trunk = s.trunk;
  b.armR *= s.arm ?? 1;
  b.legR *= s.leg ?? 1;
  if (kid) {
    // Small, and mostly head.
    b.scale *= r.range(0.62, 0.72);
    b.legs = b.legs * 0.3 - 0.05;
    b.trunk = b.trunk * 0.3 - 0.05;
    l.body = [0.5 + 0.5 * s.body[0], 0.45 + 0.55 * s.body[1], 0.5 + 0.5 * s.body[2], 0.92];
    l.head = [1.2 * l.head[0], 1.16 * l.head[1], 1.2 * l.head[2], 0.2];
    b.handSize *= 1.12;
    b.shoeSize *= 1.14;
    b.armR *= 1.12;
    b.legR *= 1.12;
  } else if (age === 'teen') {
    b.scale *= r.range(0.86, 0.94);
    b.legs += 0.05;
    l.head = [1.06 * l.head[0], 1.05 * l.head[1], 1.06 * l.head[2], l.head[3]];
  } else if (elder) {
    b.scale *= r.range(0.9, 0.96);
    b.legs = b.legs * 0.4 - 0.03;
  }

  // Skin, hair, face.
  const tone = Math.min(SKINS.length - 1, Math.floor(spread(seed, 0.6180339887, 0.13) * SKINS.length));
  const skin = mixHex(SKINS[tone], SKINS[Math.min(SKINS.length - 1, tone + 1)], r.range(0, 0.6));
  l.ink.skin = skin;
  l.ink.palm = mixHex(skin, 0xffd2b8, 0.22 + 0.035 * tone);
  l.ink.mouth = mixHex(0xe0685f, skin, tone > 4 ? 0.28 : 0.12);
  const hair = elder ? r.pick(GREYS) : r.chance(0.09) && !kid ? r.pick(DYES) : HAIRS[tone > 4 ? r.pick([0, 1, 6, 7]) : r.int(0, HAIRS.length - 1)];
  l.ink.hair = hair;
  const soft = r.chance(0.5);
  let style = r.pick(kid ? HAIR_KID : elder ? HAIR_ELDER : soft ? HAIR_SOFT : HAIR_ANY);
  // Dots or cartoon whites: whites on dark skin, where dots would be lost, and on some of the others.
  const whites = tone > 4 || r.chance(0.3) ? 1 : 0;
  l.eyes = [r.range(0.096, 0.112), r.range(0.36, 0.43), r.range(-0.1, -0.04), whites];
  if (kid) l.eyes = [0.114, 0.43, -0.13, whites];
  if (whites) l.eyes[0] *= 0.86;
  l.nose = kid ? 0.6 : r.range(0.7, elder ? 1.35 : 1.15);
  l.ears = r.range(0.75, elder ? 1.25 : 1.05);
  const beard = !kid && age !== 'teen' && !soft && r.chance(0.42);
  l.paint = [elder ? (r.chance(0.6) ? r.int(1, 2) : 0) : r.chance(0.17) ? r.int(1, 3) : 0, beard ? r.pick([1, 1, 0.4]) : 0, r.chance(kid ? 0.35 : 0.14) ? 1 : 0, soft && !kid ? r.pick([0, 1, 1]) : 0];

  // Clothes.
  const fits = OUTFITS.filter((o) => (o.who === 'kid' ? kid || age === 'teen' : o.who === 'elder' ? elder : o.who === 'work' ? age === 'adult' : true));
  const o = among(fits, spread(seed, 0.7548776662, 0.41));
  l.ink.top = o.top;
  l.ink.top2 = o.top2 ?? C.cream;
  l.ink.bottom = o.bottom;
  l.ink.bottom2 = o.bottom2 ?? C.cream;
  l.ink.shoe = o.shoe;
  l.ink.sole = o.sole ?? (o.shoe === C.white ? C.stone : C.white);
  l.ink.hat = o.hat ?? C.navy;
  l.ink.hat2 = o.hat2 ?? C.cream;
  l.prints = [o.print ?? 0, o.k ?? 1, o.bprint ?? 0, 1];
  b.sleeveCut = o.sleeves ?? 0.36;
  b.sleeve = o.wide ?? 1.3;
  b.trouserCut = o.legs ?? 0.86;
  b.trouser = o.legs && o.legs < 0.6 ? 1.5 : 1.34;
  if (o.skirt) {
    l.skirt = [...o.skirt];
    // Bare legs or tights under it, no trousers.
    if (o.skirt[0] > 0.12 && (o.tights !== undefined || o.skirt[0] > 0.18)) {
      b.trouserCut = 0.0;
      l.socks = o.tights !== undefined ? 1 : r.pick([0.16, 0.45]);
      if (o.tights !== undefined) l.ink.sole = o.tights;
    }
  } else if (b.trouserCut < 0.6) l.socks = r.pick([0.18, 0.3]);

  // Something on the head.
  let hat = 0;
  const headgear = r.next();
  if (o.hood && r.chance(0.5)) style = 'hood';
  else if (o.who === 'work') {
    hat = styleId('hat', o.print === PRINT.hivis ? 'hardhat' : 'toque');
  } else if (!kid && soft && headgear < 0.09) style = 'hijab';
  else if (!kid && !soft && headgear < 0.07) {
    hat = styleId('hat', 'turban');
    style = '';
    if (r.chance(0.6)) l.paint[1] = 1;
  } else if (headgear < 0.36) {
    const name = kid ? r.pick(['bow', 'pompom', 'cap', 'capBack', 'helmet', 'party']) : elder ? r.pick(['flatcap', 'sunhat', 'bowler', 'beret', 'beanie']) : r.pick(HATS_ANY);
    hat = styleId('hat', name);
    const over = HATS_OVER[name];
    if (!over) style = soft ? 'longSides' : 'sides';
    else if (!over.includes(style)) style = r.pick(over);
  }
  if (hat && style !== 'sides' && style !== 'longSides' && o.who === 'work') style = 'sides';
  l.hat = hat;
  // Some people are simply bald, and look good.
  l.hair = style === '' || (!kid && !soft && !hat && r.chance(0.08)) ? 0 : styleId('hair', style);
  if (l.hair === 0 || style === 'monk') l.ears *= 1.1;
  if (style === 'hijab' || style === 'hood') l.ears = 0;

  let carries: string | null = r.chance(0.42) ? r.pick(CARRY) : null;
  if (kid && carries && !['icecream', 'balloon', 'backpack'].includes(carries)) carries = r.pick(['icecream', 'balloon', 'backpack', null]);
  if (elder && r.chance(0.4)) carries = r.pick(['cane', 'cane', 'whiteCane', 'bag']);
  if (o.who === 'work' && carries === 'balloon') carries = null;
  const things = [C.coral, C.teal, C.navy, C.cream, C.raspberry, C.mint, C.cobalt];
  l.ink.prop = carries === 'newspaper' ? 0xf3efe4 : carries === 'icecream' ? r.pick([0xf6d6de, 0xfaf0d8, 0xb7e2cc]) : r.pick(things);
  l.ink.prop2 = carries === 'baguette' || carries === 'bagel' || carries === 'icecream' ? 0xd29a55 : carries === 'groceries' ? 0xb9966b : carries === 'cane' ? C.chocolate : C.charcoal;
  l.prop = carries ? styleId('prop', carries) : 0;
  const aidRoll = r.next();
  const aid = kid ? null : aidRoll < 0.03 ? 'wheelchair' : elder && aidRoll < 0.2 ? 'rollator' : null;
  if (aid && carries && carries !== 'backpack' && carries !== 'phone') {
    carries = null;
    l.prop = 0;
  }
  if (aid) l.ink.prop2 = C.charcoal;
  const sign = r.chance(0.34) ? r.int(0, SIGNS.length - 1) : -1;

  fitBuild(l);
  const height = b.scale * (1.5 + b.legs + b.trunk) * 1.02;
  return {
    seed,
    age,
    look: l,
    pace: kid ? r.range(1.2, 1.9) : elder ? r.range(0.6, 0.95) : r.range(0.95, 1.65),
    bounce: kid ? r.range(0.7, 1) : elder ? r.range(0.05, 0.25) : r.range(0.2, 0.8),
    sway: r.range(0.1, 1),
    stoop: elder ? r.range(0.12, 0.3) : r.range(-0.04, 0.05),
    bold: kid ? r.range(0.5, 1) : r.next(),
    carries,
    aid,
    sign,
    card: r.pick(CARDS),
    // Cartoon whites look startled with nothing over them.
    lids: whites ? r.range(0.13, 0.24) : 0,
    height,
  };
}
