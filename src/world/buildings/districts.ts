/**
 * What each district builds (DESIGN §9.4): which of Storey's five facade presets, recoloured from the district's
 * palette, how tall, which roofs, setbacks and facade details. `buildingForLot` (lot.ts) turns a recipe into a
 * Storey building on the lot's outline.
 */
import type { DistrictId } from '../../contracts/city';
import type { Rng } from '../../core/rng';
import { STYLES, clone, type RoofKind, type StoreyStyle, type WindowKind } from '../../vendor/storey/storey.js';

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
 * Each district's palette per preset. Downtown is cool steel and blue glass, Midtown warm stone, the Old Town
 * terracotta, ochre and brick under red roofs, the Harbour weathered green, rust and navy, Residential soft
 * pastels and brick.
 */
export const DISTRICT_PALETTES: Record<BuiltDistrict, Partial<Record<PresetName, Colours>>> = {
  downtown: {
    glass: {
      wall: ['#C3CCD0', '#AEB9C1', '#D5DADF', '#8E9EAB', '#B9C4CF', '#9FB0BC'],
      trim: ['#33414A', '#22303A', '#4A5864', '#2C3A40', '#5B6670'],
      roof: ['#7F888D', '#6B7378', '#8A9095'],
      glass: ['#79A9C4', '#5E8FB0', '#6C9DB5', '#4F7F9F', '#7FB2C2', '#5A8C9C'],
    },
    concrete: {
      wall: ['#B8B4AB', '#A9AAA6', '#C9C6BF', '#9DA3A6', '#BFC3C4'],
      trim: ['#7F7B73', '#5E6266', '#3E474D', '#8C9196'],
      roof: ['#8C8E89', '#7A7F82'],
      glass: ['#88A7B5', '#6F94A8', '#7C9FB3'],
    },
    brick: {
      wall: ['#8C5A4A', '#7A4E44', '#9C7A66', '#6E5A52'],
      trim: ['#D9D4CA', '#C8C2B6', '#E6E1D6'],
      roof: ['#6E716B', '#5E6266'],
      glass: ['#7FA3B6', '#6C93A8'],
    },
  },
  midtown: {
    concrete: {
      wall: ['#C9B49A', '#B8B4AB', '#D7C7B0', '#BBAE9C', '#CFC6B8', '#A89A8A'],
      trim: ['#7F7B73', '#5A544C', '#8F8578', '#ECE5D8'],
      roof: ['#8C8E89', '#7A7570', '#8F8A82'],
      glass: ['#88A7B5', '#7FA0B0', '#8AA9B0'],
    },
    brick: {
      wall: ['#A0614A', '#8F5A44', '#B07256', '#9A4B38', '#87584A'],
      trim: ['#ECE5D8', '#E3D9C6', '#D6CDB9'],
      roof: ['#6E716B', '#7A7570'],
      glass: ['#8DB3C8', '#7FA6B8'],
    },
    glass: {
      wall: ['#CFC6B8', '#BDB5A8', '#C3CCD0', '#B4ADA2'],
      trim: ['#4A4540', '#33414A', '#5A544C'],
      roof: ['#7F888D', '#8C8E89'],
      glass: ['#6F9AA8', '#7FA0A8', '#89A9B5', '#6E8FA0'],
    },
    stucco: {
      wall: ['#D9C6A8', '#E0D2BD', '#CDB596', '#E4CDB0'],
      trim: ['#FBF4E8', '#F1E8D8'],
      roof: ['#8C8E89', '#A7725D'],
      glass: ['#9CC1CF', '#8DB3C8'],
    },
  },
  oldtown: {
    brick: {
      wall: ['#9A4B38', '#A85A40', '#8C4632', '#B0624A', '#7E4434', '#9C5545'],
      trim: ['#ECE5D8', '#F3E6CF', '#E8DCC4', '#FBF4E8'],
      roof: ['#6E716B', '#5D615C', '#7A5546', '#8E4F3A'],
      glass: ['#9CC1CF', '#8DB3C8', '#A5C3CC'],
    },
    stucco: {
      wall: ['#D98F6A', '#E6C08A', '#E8D7B5', '#E4B59B', '#D9A066', '#EBC9A0', '#C9846A', '#E3B77F', '#D7B48E'],
      trim: ['#FBF4E8', '#F3E6CF', '#FFF8EC', '#ECE5D8'],
      roof: ['#A7725D', '#8E4F3A', '#B5674D', '#9C5A44', '#6E716B'],
      glass: ['#9CC1CF', '#A8C8D2', '#8DB3C8'],
    },
  },
  harbour: {
    warehouse: {
      wall: ['#56645F', '#6F7D86', '#7A4A3A', '#4F6A7A', '#8E9AA3', '#B59A6A', '#5E6E5A', '#8A5A44'],
      trim: ['#E0DBCF', '#C9A36A', '#D8D2C2', '#1F2622'],
      roof: ['#4E5552', '#5E6266', '#7A4A3A', '#6A6F6C'],
      glass: ['#9BB4BE', '#8FA8B2'],
    },
    brick: {
      wall: ['#7A4A3A', '#8C5040', '#6E4236', '#93604C'],
      trim: ['#E0DBCF', '#D8D2C2', '#C9A36A'],
      roof: ['#4E5552', '#5E6266'],
      glass: ['#9BB4BE', '#8FA8B2'],
    },
  },
  residential: {
    brick: {
      wall: ['#9A4B38', '#A0614A', '#8F5A44', '#B07256', '#9C6B55'],
      trim: ['#ECE5D8', '#FBF4E8', '#E3D9C6'],
      roof: ['#6E716B', '#A7725D'],
      glass: ['#8DB3C8', '#9CC1CF'],
    },
    stucco: {
      wall: ['#E0D2BD', '#EAD9B8', '#E4B59B', '#D9C6A8', '#C8D3C0', '#E6D3C3', '#D6C7B0', '#BFD0CB'],
      trim: ['#FBF4E8', '#FFFFFF', '#F1E8D8'],
      roof: ['#6E716B', '#A7725D', '#8C8E89'],
      glass: ['#9CC1CF', '#8DB3C8'],
    },
    concrete: {
      wall: ['#C8B8A0', '#B7A58D', '#C9C6BF', '#B8B4AB', '#D2CCC0'],
      trim: ['#7F7B73', '#ECE5D8', '#5E6266'],
      roof: ['#8C8E89', '#7A7570'],
      glass: ['#88A7B5', '#8DB3C8'],
    },
  },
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
      st.details = { ac: rng.int(20, 45), vents: 12 };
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
      st.details = { ac: rng.int(15, 35), vents: 12 };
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
  st.wall = '#D5DADF';
  st.trim = '#22303A';
  st.glass = '#5E8FB0';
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
