/**
 * What each district builds (DESIGN §9.4): which of Storey's five facade presets, recoloured from the district's
 * palette, how tall, which roofs, setbacks and facade details. `buildingForLot` (lot.ts) turns a recipe into a
 * Storey building on the lot's outline.
 */
import type { DistrictId } from '../../contracts/city';
import type { Rng } from '../../core/rng';
import { STYLES, clone, type RoofKind, type StoreyStyle, type WindowKind } from '../../vendor/storey/storey.js';
import type { FacadeLook, Muntins, Roofing, WallMaterial } from './facade';

export type PresetName = 'brick' | 'glass' | 'stucco' | 'concrete' | 'warehouse';
export type BuiltDistrict = Exclude<DistrictId, 'park'>;

/** Colours (sRGB hex) a preset can take in a district. */
interface Colours {
  wall: string[];
  trim: string[];
  roof: string[];
  glass: string[];
}

/**
 * Each district's palette per preset (VISION §7): a district reads at a glance. Downtown is cream stone and
 * tinted glass with brass trims; Midtown brick, some of it painted; the Old Town pastel plaster under terracotta
 * roofs; the Harbour corrugated colour; Residential candy. The hero is orange-yellow, so no large surface is.
 */
export const DISTRICT_PALETTES: Record<BuiltDistrict, Partial<Record<PresetName, Colours>>> = {
  downtown: {
    glass: {
      wall: ['#EFE4CE', '#E3CFA8', '#F3EADB', '#E7CDB6', '#D9C6A2'],
      trim: ['#B08D4F', '#C2A264', '#F1E8D4', '#A98852', '#8C6A44'],
      roof: ['#A39A8B', '#988F81', '#B5AB99'],
      glass: ['#3A8489', '#3F6E98', '#4B8A78', '#8A6450', '#4C6496', '#4F92A4', '#8C7450'],
    },
    concrete: {
      wall: ['#F2DFBE', '#EBCBA4', '#E3B79C', '#DDD3B4', '#F4E8D2'],
      trim: ['#B9945A', '#FBF5E8', '#C6A873', '#A9794F'],
      roof: ['#A39A8B', '#9A9183'],
      glass: ['#3E7C8B', '#446C8E', '#4B8278'],
    },
    brick: {
      wall: ['#AC6A58', '#6F9F98', '#C08E78', '#8E5A50'],
      trim: ['#F4E6C8', '#EED9B0', '#FBF3E2'],
      roof: ['#8F857A', '#857B70'],
      glass: ['#33708C', '#326488'],
    },
  },
  midtown: {
    concrete: {
      wall: ['#ECCFA4', '#D3A591', '#A9BB97', '#9FBFCC', '#E6B9A2', '#F0E0C2'],
      trim: ['#FAF3E4', '#8C5B45', '#F4E4C6', '#41706C'],
      roof: ['#9B9184', '#938A7D', '#A89C8B'],
      glass: ['#3A7488', '#356E86', '#437C80'],
    },
    brick: {
      wall: ['#A85C46', '#9A5A44', '#B47560', '#D3AA8C', '#8C5846'],
      trim: ['#F5E8D0', '#F0DDBB', '#E9D6B8'],
      roof: ['#8D8377', '#93887B'],
      glass: ['#3F7488', '#3A6A82'],
    },
    glass: {
      wall: ['#F0E4CE', '#D6A28F', '#B9D3C8', '#E6CBA2'],
      trim: ['#6E4B3C', '#2F5A62', '#8A6B45', '#F4E9D2'],
      roof: ['#9A9287', '#A79D8E'],
      glass: ['#3F868C', '#4878A0', '#4C9082', '#966A56', '#5570A0'],
    },
    stucco: {
      wall: ['#DDA08E', '#9FC29A', '#93BAD6', '#F1D3A0', '#C9A3C4'],
      trim: ['#FFF8EA', '#FBF0DC'],
      roof: ['#9B9184', '#A98A78'],
      glass: ['#4A8298', '#40788E'],
    },
  },
  oldtown: {
    brick: {
      wall: ['#A65A46', '#B46C58', '#945242', '#C4866F', '#85493E', '#D9B596'],
      trim: ['#F7EBD5', '#FBF0DA', '#F1E2C6', '#FFF6E6'],
      roof: ['#A65C48', '#95503F', '#AF6B55', '#824A3D'],
      glass: ['#5C93A6', '#548A9E', '#659BAA'],
    },
    stucco: {
      wall: ['#F2AE94', '#F4D79C', '#F3EAD3', '#DB9A8A', '#A9D6B9', '#A5CCE8', '#E09BA2', '#F0C08F', '#C9B6E2'],
      trim: ['#FFF9EC', '#FBF1DD', '#FFFDF6', '#F4E8D2'],
      roof: ['#A85E48', '#9A5541', '#B4705A', '#A36350', '#8C4F40'],
      glass: ['#5C93A6', '#679FB0', '#548A9E'],
    },
  },
  harbour: {
    warehouse: {
      wall: ['#2B8785', '#B9655A', '#34598A', '#5EA48D', '#E9E2CF', '#8C4636', '#7FB0C4', '#B77F9A'],
      trim: ['#F2EBDA', '#E7C98F', '#F6F0E2', '#27403F'],
      roof: ['#6D8590', '#8C4A38', '#58727C', '#A5A79E'],
      glass: ['#5F8C98', '#567F8C'],
    },
    brick: {
      wall: ['#8B4938', '#9D5745', '#7B4139', '#AE705A'],
      trim: ['#F2EBDA', '#E8DCC2', '#E7C98F'],
      roof: ['#6D8590', '#7B7E79'],
      glass: ['#5F8C98', '#567F8C'],
    },
  },
  residential: {
    brick: {
      wall: ['#B2675C', '#E8DACA', '#C48E84', '#9B5650', '#D6B9A6'],
      trim: ['#FFF7E8', '#FFFDF6', '#F6E9D0'],
      roof: ['#4E6A84', '#A0604E'],
      glass: ['#5F97AB', '#69A1B2'],
    },
    stucco: {
      wall: ['#9CDABD', '#F4A9B0', '#98C8EA', '#F6DF9C', '#C6B1E6', '#F6BD98', '#FBF3E2', '#AFD694'],
      trim: ['#FFFDF6', '#FFFFFF', '#FFF6E4'],
      roof: ['#4E6A84', '#A2604C', '#7A5B50'],
      glass: ['#5F97AB', '#69A1B2'],
    },
    concrete: {
      wall: ['#F3CFB8', '#BFE0D2', '#F6E6C6', '#CEC8EC', '#F2B8A8'],
      trim: ['#FFFDF6', '#FFF6E4', '#5E7F8C'],
      roof: ['#9C9488', '#948C81'],
      glass: ['#5F97AB', '#5A8FA3'],
    },
  },
};

/** Shutters, doors, awnings and shop paint, by district (sRGB hex). */
export const DISTRICT_ACCENTS: Record<BuiltDistrict, string[]> = {
  downtown: ['#1F6F70', '#9C2F3A', '#22365C', '#B08D4F'],
  midtown: ['#1F7A78', '#B23A3F', '#2B4C80', '#3E7350', '#6B3A63'],
  oldtown: ['#2C7F7C', '#3F7F55', '#3C73A6', '#A33B42', '#F6EFDF', '#6D8F5A'],
  harbour: ['#E9E2CF', '#24505E', '#B8402F', '#2F7F78'],
  residential: ['#E4574F', '#2F8E8B', '#3E78B8', '#58975A', '#7D5AA6', '#D9698E'],
};

/** A preset recoloured from the district's palette. */
export function districtStyle(district: BuiltDistrict, preset: PresetName, rng: Rng): StoreyStyle {
  const st: StoreyStyle = { ...clone(STYLES[preset]), preset };
  const pal = DISTRICT_PALETTES[district][preset] ?? DISTRICT_PALETTES.midtown.concrete!;
  st.wall = rng.pick(pal.wall);
  st.trim = rng.pick(pal.trim);
  st.roof = rng.pick(pal.roof);
  st.glass = rng.pick(pal.glass);
  return st;
}

/** What each preset is made of, by district: more than one for variety. */
const MATERIALS: Record<BuiltDistrict, Partial<Record<PresetName, readonly WallMaterial[]>>> = {
  downtown: { glass: ['panel'], concrete: ['stone', 'stone', 'concrete'], brick: ['brick', 'tile'] },
  midtown: { glass: ['panel', 'tile'], concrete: ['stone', 'concrete', 'plaster'], brick: ['brick'], stucco: ['plaster', 'tile'] },
  oldtown: { brick: ['brick'], stucco: ['plaster'] },
  harbour: { warehouse: ['corrugated', 'corrugated', 'corrugated', 'plaster'], brick: ['brick'] },
  residential: { brick: ['brick'], stucco: ['siding', 'plaster', 'plaster'], concrete: ['plaster', 'siding'] },
};

const FLAT_ROOFS = ['#A69B8B', '#B3A28E', '#9B948A', '#AE9C8C'] as const;

/**
 * How a building of a recipe looks beyond Storey's style: what its walls and roof are made of, how its windows are
 * divided, what is behind them (facade.ts). Its own random stream, so a look never moves a wall.
 */
export function lookFor(district: BuiltDistrict, r: Recipe, rng: Rng): FacadeLook {
  const preset = (r.style.preset ?? 'concrete') as PresetName;
  const kind = r.style.windows;
  const pitched = r.roof !== 'flat';
  const material = rng.pick([...(MATERIALS[district][preset] ?? ['plaster'])] as WallMaterial[]);
  const dark = rng.chance(0.3);
  const muntins: Muntins =
    kind === 'curtain' ? (rng.chance(0.35) ? 'transom' : 'none')
    : kind === 'ribbon' ? 'none'
    : kind === 'tall' ? rng.pick<Muntins>(district === 'harbour' ? ['grid'] : ['transom', 'grid', 'casement', 'cross'])
    : rng.pick<Muntins>(['sash', 'cross', 'casement', 'sash']);
  const roofing: Roofing = pitched
    ? district === 'harbour' ? 'seam' : 'tiles'
    : district === 'downtown' ? rng.pick<Roofing>(['pavers', 'gravel', 'green', 'pavers'])
    : district === 'harbour' ? rng.pick<Roofing>(['seam', 'gravel'])
    : rng.pick<Roofing>(['gravel', 'gravel', 'pavers', 'green']);
  const masonry = material === 'brick' || material === 'stone' || material === 'plaster';
  // Clay is for tiles: where the roof is flat, the district's roofs are paved or graveled in the city's greys.
  if (!pitched && (district === 'oldtown' || district === 'residential')) r.style.roof = rng.pick(FLAT_ROOFS);
  return {
    material,
    roofing,
    muntins,
    rooms: district === 'harbour' ? 'workshop' : district === 'downtown' || (district === 'midtown' && preset !== 'brick' && preset !== 'stucco') ? 'office' : 'home',
    frame: kind === 'curtain' || kind === 'ribbon' ? r.style.trim : dark ? rng.pick(['#2D3A3F', '#3B2A24', '#24443F']) : '#FAF4E8',
    accent: rng.pick(DISTRICT_ACCENTS[district]),
    shutters: kind === 'punched' && (district === 'oldtown' ? rng.chance(0.7) : district === 'residential' ? rng.chance(0.5) : false),
    lintels: masonry && kind !== 'curtain' && kind !== 'ribbon' && rng.chance(0.85),
    quoins: material !== 'panel' && material !== 'corrugated' && material !== 'siding' && (district === 'oldtown' ? rng.chance(0.45) : district === 'downtown' ? rng.chance(0.3) : rng.chance(0.2)),
    mirror: kind === 'curtain' ? 0.16 + 0.26 * rng.next() : kind === 'ribbon' ? 0.14 + 0.1 * rng.next() : 0.055,
  };
}

/** Pick by weight. */
export function weighted<T>(rng: Rng, items: readonly (readonly [T, number])[]): T {
  const total = items.reduce((s, [, w]) => s + w, 0);
  let r = rng.next() * total;
  for (const [v, w] of items) {
    r -= w;
    if (r <= 0) return v;
  }
  return items[items.length - 1][0];
}

/** The footprint a recipe asks for, drawn on the lot's buildable quad (lot.ts). */
export type ShapeKind = 'lot' | 'rect' | 'L' | 'T' | 'U' | 'plaza';

/** Everything `buildingForLot` needs to know about a building beyond its lot. */
export interface Recipe {
  style: StoreyStyle;
  storeys: number;
  groundHeight: number;
  floorHeight: number;
  shape: ShapeKind;
  /** For 'plaza': the tower's largest side (m) and how far it stands back from the street (m). */
  maxSide?: number;
  plaza?: number;
  /** Setbacks: [fraction of the storeys where a tier starts, inset (m)], bottom up. */
  setbacks: [number, number][];
  /** Only the street side steps back (pushEdge on edge 0) instead of every side. */
  frontSetback?: boolean;
  roof: RoofKind;
  pitch?: number;
  eave?: number;
  /** Ground-floor awnings over the street front's openings, as t along it. */
  awnings: number[];
  /** A fire escape on the street front (edge 0) or a side (edge 1), at t along it. */
  escape: { edge: 'front' | 'side'; t: number } | null;
  /** Where the door goes along the street front. */
  doorT: number;
}

const between = (rng: Rng, a: number, b: number) => a + (b - a) * rng.next();

/** Storeys within the lot's range, leaning toward the middle of it. */
function storeysIn(rng: Rng, [lo, hi]: [number, number]): number {
  return Math.max(1, Math.round(lo + (hi - lo) * (rng.next() + rng.next()) * 0.5));
}

function windows(st: StoreyStyle, kind: WindowKind, winW?: number, bay?: number): void {
  st.windows = kind;
  if (winW !== undefined) st.winW = winW;
  if (bay !== undefined) st.bay = bay;
}

/** A recipe for an ordinary building of a district. */
export function recipeFor(district: BuiltDistrict, storeyRange: [number, number], rng: Rng): Recipe {
  const r: Recipe = {
    style: { ...clone(STYLES.concrete), preset: 'concrete' },
    storeys: storeysIn(rng, storeyRange),
    groundHeight: 4.0,
    floorHeight: 3.2,
    shape: 'lot',
    setbacks: [],
    roof: 'flat',
    awnings: [],
    escape: null,
    doorT: between(rng, 0.35, 0.65),
  };
  const N = r.storeys;
  switch (district) {
    case 'downtown': {
      const preset = weighted<PresetName>(rng, [['glass', 0.55], ['concrete', 0.3], ['brick', 0.15]]);
      const st = districtStyle(district, preset, rng);
      if (preset === 'glass' && rng.chance(0.3)) windows(st, 'ribbon', 1.4, between(rng, 2.4, 3.2));
      if (preset === 'glass') st.bay = between(rng, 1.5, 2.1);
      if (preset === 'brick') windows(st, 'tall', 1.2, between(rng, 2.2, 2.8));
      st.ground = rng.chance(0.55) ? 'storefront' : 'match';
      st.details = { ac: 0, vents: 4 };
      r.style = st;
      r.groundHeight = between(rng, 4.8, 6.0);
      r.floorHeight = preset === 'glass' ? between(rng, 3.5, 3.9) : between(rng, 3.3, 3.6);
      r.shape = 'plaza';
      r.maxSide = between(rng, 30, 46);
      r.plaza = rng.chance(0.5) ? between(rng, 0, 6) : 0;
      // Wedding-cake towers: up to three steps, each 2–4 m in, and the taller the tower the more of them.
      const steps = N >= 30 ? rng.int(1, 3) : N >= 18 ? rng.int(0, 2) : rng.chance(0.3) ? 1 : 0;
      const at = [[0.62], [0.45, 0.75], [0.35, 0.6, 0.82]][Math.max(0, steps - 1)];
      if (steps) r.setbacks = at.map((f) => [f + between(rng, -0.05, 0.05), between(rng, 2, 4)]);
      r.frontSetback = steps === 1 && rng.chance(0.3);
      break;
    }
    case 'midtown': {
      const preset = weighted<PresetName>(rng, [['concrete', 0.35], ['brick', 0.25], ['glass', 0.25], ['stucco', 0.15]]);
      const st = districtStyle(district, preset, rng);
      if (preset === 'glass' && rng.chance(0.5)) windows(st, 'ribbon', 1.4, between(rng, 2.6, 3.4));
      if (preset === 'concrete' && rng.chance(0.4)) windows(st, 'punched', between(rng, 1.4, 1.8), between(rng, 2.6, 3.2));
      if (preset === 'brick') windows(st, 'punched', 1.6, 2.9);
      st.ground = rng.chance(0.65) ? 'storefront' : 'match';
      st.details = { ac: rng.chance(0.5) ? 12 : 0, vents: 10 };
      r.style = st;
      r.groundHeight = between(rng, 4.2, 5.2);
      r.floorHeight = between(rng, 3.3, 3.7);
      r.shape = weighted<ShapeKind>(rng, [['lot', 0.55], ['L', 0.15], ['T', 0.15], ['plaza', 0.15]]);
      r.maxSide = between(rng, 40, 60);
      r.plaza = between(rng, 0, 4);
      if (N >= 12 && rng.chance(0.45)) {
        r.setbacks = [[between(rng, 0.6, 0.8), between(rng, 2, 3.5)]];
        r.frontSetback = rng.chance(0.5);
      }
      break;
    }
    case 'oldtown': {
      const preset = weighted<PresetName>(rng, [['brick', 0.45], ['stucco', 0.55]]);
      const st = districtStyle(district, preset, rng);
      if (rng.chance(0.25)) windows(st, preset === 'brick' ? 'tall' : 'punched', between(rng, 1.0, 1.3), between(rng, 2.2, 2.8));
      st.ground = rng.chance(0.8) ? 'storefront' : 'match';
      st.details = { ac: rng.int(10, 25), vents: 12 };
      st.bands = rng.chance(0.8);
      r.style = st;
      r.groundHeight = between(rng, 3.6, 4.2);
      r.floorHeight = between(rng, 3.0, 3.4);
      r.shape = weighted<ShapeKind>(rng, [['lot', 0.45], ['U', 0.3], ['L', 0.25]]);
      r.roof = weighted<RoofKind>(rng, [['hip', 0.4], ['gable', 0.4], ['flat', 0.2]]);
      if (r.roof !== 'flat') {
        r.pitch = rng.int(26, 40);
        r.eave = between(rng, 0.25, 0.55);
      }
      if (st.ground === 'storefront') {
        const n = rng.int(1, 3);
        const slots = [0.12, 0.25, 0.75, 0.88];
        r.awnings = slots.filter(() => rng.chance(n / slots.length + 0.1)).slice(0, n);
      }
      if (N >= 4 && rng.chance(0.55)) r.escape = rng.chance(0.5) ? { edge: 'front', t: rng.chance(0.5) ? 0.2 : 0.8 } : { edge: 'side', t: between(rng, 0.3, 0.7) };
      break;
    }
    case 'harbour': {
      const preset = weighted<PresetName>(rng, [['warehouse', 0.7], ['brick', 0.3]]);
      const st = districtStyle(district, preset, rng);
      if (preset === 'brick') {
        windows(st, 'tall', 1.4, between(rng, 3.0, 3.8));
        st.ground = 'solid';
        st.bands = false;
      }
      st.details = { ac: 5, vents: 20 };
      r.style = st;
      r.groundHeight = between(rng, 4.5, 6.0);
      r.floorHeight = between(rng, 4.0, 5.0);
      r.shape = 'rect';
      r.roof = weighted<RoofKind>(rng, [['shed', 0.55], ['gable', 0.25], ['flat', 0.2]]);
      if (r.roof === 'shed') r.pitch = rng.int(8, 14);
      if (r.roof === 'gable') r.pitch = rng.int(14, 24);
      r.eave = r.roof === 'flat' ? 0 : between(rng, 0.3, 0.6);
      if (N >= 3 && rng.chance(0.3)) r.escape = { edge: 'side', t: between(rng, 0.3, 0.7) };
      break;
    }
    case 'residential': {
      const preset = weighted<PresetName>(rng, [['brick', 0.35], ['stucco', 0.35], ['concrete', 0.3]]);
      const st = districtStyle(district, preset, rng);
      if (preset === 'concrete' && rng.chance(0.6)) windows(st, 'punched', between(rng, 1.3, 1.7), between(rng, 2.6, 3.0));
      if (preset === 'stucco' && rng.chance(0.4)) windows(st, 'punched', between(rng, 1.1, 1.4), between(rng, 2.4, 2.8));
      st.ground = rng.chance(0.4) ? 'storefront' : 'match';
      st.details = { ac: rng.int(8, 20), vents: 12 };
      r.style = st;
      r.groundHeight = between(rng, 3.6, 4.2);
      r.floorHeight = between(rng, 2.9, 3.15);
      r.shape = weighted<ShapeKind>(rng, [['lot', 0.4], ['L', 0.25], ['U', 0.2], ['T', 0.15]]);
      if (N <= 7 && rng.chance(0.3)) {
        r.roof = 'hip';
        r.pitch = rng.int(24, 34);
        r.eave = between(rng, 0.25, 0.5);
      } else if (N >= 9 && rng.chance(0.25)) {
        r.setbacks = [[(N - between(rng, 1, 2)) / N, between(rng, 2, 3)]];
      }
      if (preset === 'brick' && N >= 4 && rng.chance(0.35)) r.escape = { edge: 'side', t: between(rng, 0.3, 0.7) };
      break;
    }
  }
  return r;
}

/** The Needle (DESIGN §9.4): the tallest tower, a roof about 150 m up, stepping in three times. */
export function needleRecipe(rng: Rng): Recipe {
  const st = districtStyle('downtown', 'glass', rng);
  st.wall = '#F1E9D8';
  st.trim = '#B08D4F';
  st.glass = '#2B6F92';
  st.bay = 1.6;
  st.ground = 'storefront';
  st.details = { ac: 0, vents: 0 };
  return {
    style: st,
    storeys: 40,
    groundHeight: 6.0,
    floorHeight: 3.6,
    shape: 'plaza',
    maxSide: 34,
    plaza: 4,
    setbacks: [
      [0.4, 3],
      [0.65, 3],
      [0.85, 3],
    ],
    roof: 'flat',
    awnings: [],
    escape: null,
    doorT: 0.5,
  };
}

/** A building with a water tower on its roof: an old brick or warehouse block of three to five storeys. */
export function waterTowerRecipe(district: BuiltDistrict, rng: Rng): Recipe {
  const r = recipeFor(district === 'harbour' ? 'harbour' : 'oldtown', [3, 5], rng);
  r.roof = 'flat';
  r.style.parapet = true;
  r.setbacks = [];
  r.shape = 'rect';
  delete r.pitch;
  delete r.eave;
  return r;
}
