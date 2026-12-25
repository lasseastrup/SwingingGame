/**
 * The facade shader: every wall, window, shopfront and roof of the city, at two metres and at two kilometres
 * (VISION §7). One program for all of it, on the massing geometry alone (material.ts hooks it into the lit
 * material), so nothing about a wall changes as the car comes closer.
 *
 * What a facade is, per fragment: `aFac` gives metres along the wall and up from the base of its run of storeys (on
 * the rim of a flat roof, how thin it is instead: massing.ts), the run's parameter row (`FACADE_TEXELS` below, `uParams`) gives the storey height, the window's rectangle and
 * the look: wall material, window style, frame and accent colours. From those the shader ray-casts, in the wall's
 * own frame (x along, y up, z in):
 *
 * - the **reveal**: the window sits back in the wall, so the ray crosses the opening and lands on its side, its
 *   sill or the glass; the sun's shadow of the opening's edge falls on frame and curtain;
 * - the **room** behind the glass: a box per window (or per two), its back wall a picture from the rooms atlas
 *   (rooms.ts), furniture or somebody standing in front of it, curtains and blinds at the glass, daylight falling
 *   off with depth, the sun's patch on the floor, and at night the lamp of windows.ts, which says which are lit;
 * - the **glass**: a reflection of the planet's own sky with its clouds and the glow round the sun, and of a
 *   made-up street across the way (a plane at street width with houses on it, so it slides as the car moves), by
 *   Fresnel, each pane tilted a hair on its own, and the sun's glint where the sun reaches the wall.
 *
 * Wall materials are patterns filtered by the pixel's footprint in metres (`fcLines` integrates a line pattern over
 * the pixel), and everything small fades to its own average before it is smaller than a pixel: nothing shimmers,
 * and nothing is discarded.
 *
 * The lit material does the lighting. The facade hands it an albedo and a normal, and keeps what the lighting works
 * out about the sun (whether it is in shadow here) by standing in front of the function the lighting calls for it;
 * reflections, glints and sun patches in rooms are added with that at the end.
 */
import { windowHash } from './windows';

/** Wall materials, `FacadeLook.material`. */
export const WALLS = ['plaster', 'brick', 'stone', 'concrete', 'corrugated', 'siding', 'tile', 'panel'] as const;
export type WallMaterial = (typeof WALLS)[number];
/** Roof materials, `FacadeLook.roofing`. */
export const ROOFINGS = ['gravel', 'tiles', 'seam', 'pavers', 'green'] as const;
export type Roofing = (typeof ROOFINGS)[number];
/** How a window is divided, `FacadeLook.muntins`. */
export const MUNTINS = ['none', 'casement', 'sash', 'cross', 'grid', 'transom'] as const;
export type Muntins = (typeof MUNTINS)[number];
/** What is behind the windows, `FacadeLook.rooms`. */
export const ROOMS = ['office', 'home', 'workshop'] as const;
export type RoomKind = (typeof ROOMS)[number];

/** How a building's facades look beyond Storey's style (districts.ts picks one per building). */
export interface FacadeLook {
  material: WallMaterial;
  roofing: Roofing;
  muntins: Muntins;
  rooms: RoomKind;
  /** sRGB hex: window frames; shutters, doors and shop paint. */
  frame: string;
  accent: string;
  shutters: boolean;
  /** Stone lintels over windows and sills under them, in the trim's colour. */
  lintels: boolean;
  /** Alternating corner stones in the trim's colour. */
  quoins: boolean;
  /** The glass's reflectance looking straight at it: 0.05 a house's … 0.45 a mirror tower's. */
  mirror: number;
}

export const DEFAULT_LOOK: FacadeLook = {
  material: 'plaster',
  roofing: 'gravel',
  muntins: 'casement',
  rooms: 'home',
  frame: '#F4EFE6',
  accent: '#3F7F78',
  shutters: false,
  lintels: false,
  quoins: false,
  mirror: 0.06,
};

/** An sRGB hex colour as one float the shader unpacks (24 bits: exact in float32). */
export function packHex(hex: string): number {
  return parseInt(hex.slice(1), 16);
}

/**
 * The two texels of a parameter row that Storey leaves free, for a run whose base is `base` metres above the
 * ground and whose storeys are shopfronts or not.
 *   6: wall material, style bits, frame colour, accent colour
 *   7: base (m above the ground), ground floor (0 no, 1 shops, 2 lobby, 3 roller doors), roofing, mirror
 */
export function lookTexels(l: FacadeLook, base: number, ground: 0 | 1 | 2 | 3, wideRooms: boolean): number[] {
  const bits =
    MUNTINS.indexOf(l.muntins) |
    (l.shutters ? 8 : 0) |
    (l.lintels ? 16 : 0) |
    (l.quoins ? 32 : 0) |
    (ROOMS.indexOf(l.rooms) << 6) |
    (wideRooms ? 256 : 0);
  return [WALLS.indexOf(l.material), bits, packHex(l.frame), packHex(l.accent), base, ground, ROOFINGS.indexOf(l.roofing), l.mirror];
}

/** Columns and rows of the rooms atlas, and which tiles are what (rooms.ts draws them). */
export const ROOM_ATLAS = {
  cols: 8,
  rows: 8,
  /** First tile and count: back walls per kind of room, shop displays, lobbies, and things standing in rooms. */
  office: [0, 8],
  home: [8, 16],
  workshop: [24, 4],
  lobby: [28, 4],
  shop: [32, 16],
  things: [48, 16],
} as const;

/** What a shop has in its window, in the order of the atlas's shop tiles: the sign over it is chosen to go with it. */
export const DISPLAYS = [
  'hats', 'bread', 'fruit', 'books', 'shoes', 'screens', 'flowers', 'fish',
  'cakes', 'toys', 'guitars', 'barber', 'laundry', 'tins', 'lamps', 'cheese',
] as const;
export type Display = (typeof DISPLAYS)[number];

/**
 * The shops along a run of ground floor: two or three bays each (`bays`), and for each its display (an index into
 * DISPLAYS) and its paint (0…7). The shader does the same sums on the same hash, so signs, awnings and windows agree.
 */
export const shopBays = (seed: number): 2 | 3 => (windowHash(seed, 0, 254) < 0.55 ? 2 : 3);
export function shopLook(seed: number, unit: number): { display: number; paint: number } {
  const k = windowHash(seed, 0, 128 + unit) * DISPLAYS.length;
  return { display: Math.floor(k), paint: Math.floor((k % 1) * 7.99) };
}

const R = ROOM_ATLAS;
const range = (r: readonly [number, number]) => `vec2(${r[0].toFixed(1)}, ${r[1].toFixed(1)})`;

/** Declarations for the fragment stage: after `common`, the planet lighting's own and `WINDOW_GLSL`. */
export const FACADE_GLSL = /* glsl */ `
uniform highp sampler2D uParams;
uniform sampler2D uRooms;
uniform float uFacadeDetail;   // 0 no rooms (Low), 1 rooms, 2 finer walls too
varying vec4 vFac; varying vec2 vFac2; varying float vSlot;
varying vec3 vFacP;            // planet-local metres
flat varying vec3 vFacUp; flat varying vec3 vFacFront;

vec4 sParam(int i) { int t = int(vSlot + 0.5) * 8 + i; return texelFetch(uParams, ivec2(t % 256, t / 256), 0); }

#ifdef WINDOW_SUN
  #define FC_SUN uSunDir
#else
  #define FC_SUN vec3(0.557, 0.658, 0.506)
#endif

// What the facade hands on: its normal for the lighting (world), light of its own, and its glass.
vec3 fcN; vec3 fcEmit;
float fcGlass;                 // the share of this pixel that is glass
vec3 fcGlassN; float fcMirror; // its normal (world), its reflectance head on
vec3 fcTint;                   // the colour a coated pane gives what it reflects
vec3 fcSunBehind;              // what the sun lights behind the glass: times the sunlight, at the end
vec2 fcAt;                     // metres along the wall, metres above the ground (for the street in the glass)
float fcFoot;                  // the pixel's footprint on the wall (m)
// What the lighting tells back: the share of the sun that reaches a point set back in the wall, and then its answer.
float fcSunIn; float fcSunVis;

float fcKeepShadow(float s) { fcSunVis = s; return s * fcSunIn; }

float fcHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
// (fcHash at the four corners of p's cell, all at once: the same noise for a quarter of the instructions. There are
// sixteen of these in here, and the compiler behind a PC's browser writes every one of them out.)
float fcNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec4 x = fract(vec4(i.x, i.x + 1.0, i.x, i.x + 1.0) * 0.1031), y = fract(vec4(i.yy, i.yy + 1.0) * 0.1031);
  vec4 d = x * (x + 2.0 * y + 66.66) + 33.33 * y;
  vec4 h = fract((x + y + 2.0 * d) * (x + d));
  h.xy = mix(h.xy, h.zw, f.y);
  return mix(h.x, h.y, f.x);
}
vec3 fcHex(float v) {
  float r = floor(v / 65536.0), g = floor(mod(v / 256.0, 256.0)), b = mod(v, 256.0);
  vec3 c = vec3(r, g, b) / 255.0;
  return c * (c * (c * 0.305306011 + 0.682171111) + 0.012522878);
}
// Lines of width w every period, centred on its multiples: the share of the pixel (f metres) they cover.
float fcLines(float x, float period, float w, float f) {
  float a = (x + 0.5 * w - 0.5 * f) / period, b = (x + 0.5 * w + 0.5 * f) / period, r = w / period;
  return clamp(((floor(b) * r + min(fract(b), r)) - (floor(a) * r + min(fract(a), r))) * period / f, 0.0, 1.0);
}
// 1 inside [-a, a], with a pixel's soft edge.
float fcBox(float x, float a, float f) { return clamp((a - abs(x)) / f + 0.5, 0.0, 1.0); }
// Not nought, and never the other way round: something to divide by.
float fcNz(float x) { return (x < 0.0 ? -1.0 : 1.0) * max(abs(x), 1e-4); }
// How much of a pixel at x lies inside [a, b], whichever of the two is the smaller.
float fcSpan(float x, float a, float b, float f) { return clamp((min(b, x + 0.5 * f) - max(a, x - 0.5 * f)) / f, 0.0, 1.0); }
float fcIn(float x, float a, float b, float f) { return clamp((x - a) / f + 0.5, 0.0, 1.0) * clamp((b - x) / f + 0.5, 0.0, 1.0); }

// ------------------------------------------------------------------------------------------------ walls

// A wall's surface at q (metres along, metres up): scales its colour and leans its normal (x along, y up).
void fcWall(int mat, vec2 q, vec2 f, inout vec3 c, inout vec2 lean) {
  float big = fcNoise(q * vec2(0.31, 0.23));
  c *= 0.93 + 0.14 * big;
  if (mat == 1) {
    // Bricks, a size up from life: this is a toy city.
    const float H = 0.15, L = 0.44, J = 0.022;
    float sharp = clamp(H / f.y * 0.25 - 0.35, 0.0, 1.0) * clamp(L / f.x * 0.25 - 0.35, 0.0, 1.0);
    float row = floor(q.y / H);
    float x = q.x + mod(row, 2.0) * 0.5 * L;
    float bed = fcLines(q.y, H, J, f.y), head = fcLines(x, L, J, f.x);
    float joint = max(bed, head * (1.0 - bed));
    vec2 id = vec2(floor(x / L), row);
    float r = fcHash(id);
    vec3 brick = c * (1.0 + sharp * (0.42 * (r - 0.5) - (r > 0.93 ? 0.2 : 0.0)));
    c = mix(brick, c * 0.62 + vec3(0.10, 0.09, 0.08), joint * 0.62);
    float fy = fract(q.y / H) - 0.5, fx = fract(x / L) - 0.5;
    lean += sharp * vec2(sign(fx) * smoothstep(0.42, 0.5, abs(fx)), sign(fy) * smoothstep(0.30, 0.5, abs(fy))) * 0.55;
  } else if (mat == 2) {
    // Dressed stone: big blocks in courses, a thin joint, each block its own shade.
    const float H = 0.62, L = 1.24;
    float row = floor(q.y / H), x = q.x + mod(row, 2.0) * 0.5 * L;
    float sharp = clamp(H / f.y * 0.15 - 0.3, 0.0, 1.0);
    float joint = max(fcLines(q.y, H, 0.03, f.y), fcLines(x, L, 0.03, f.x));
    c *= 1.0 + sharp * 0.16 * (fcHash(vec2(floor(x / L), row)) - 0.5);
    c *= 1.0 - 0.34 * joint;
    float fy = fract(q.y / H) - 0.5;
    lean.y += sharp * sign(fy) * smoothstep(0.44, 0.5, abs(fy)) * 0.5;
  } else if (mat == 3) {
    // Cast concrete: panels with their tie holes, streaked by rain.
    vec2 id = floor(q / vec2(2.6, 1.3)), g = fract(q / vec2(2.6, 1.3));
    float sharp = clamp(1.3 / f.y * 0.12 - 0.4, 0.0, 1.0);
    c *= 1.0 + sharp * 0.10 * (fcHash(id) - 0.5);
    c *= 1.0 - 0.28 * max(fcLines(q.x, 2.6, 0.03, f.x), fcLines(q.y, 1.3, 0.03, f.y));
    vec2 h = (abs(g - 0.5) - vec2(0.34, 0.26)) * vec2(2.6, 1.3);
    c *= 1.0 - 0.35 * sharp * (1.0 - smoothstep(0.03, 0.03 + max(f.x, 0.012), length(h)));
    c *= 0.95 + 0.08 * fcNoise(vec2(q.x * 3.1, q.y * 0.21));
  } else if (mat == 4) {
    // Corrugated sheet: ribs, seams, rust creeping up from the seams.
    const float P = 0.30;
    float sharp = clamp(P / f.x * 0.22 - 0.35, 0.0, 1.0);
    float a = q.x / P * 6.2831853;
    lean.x += sharp * sin(a) * 0.75;
    c *= 1.0 + sharp * 0.10 * cos(a);
    float seam = fcLines(q.y, 2.9, 0.05, f.y);
    c *= 1.0 - 0.35 * seam;
    c *= 1.0 + 0.10 * (fcHash(vec2(floor(q.x / 2.4), floor(q.y / 2.9))) - 0.5);
    float rust = smoothstep(0.62, 0.9, fcNoise(q * vec2(1.7, 0.45)) * 0.7 + 0.42 * (1.0 - fract(q.y / 2.9)));
    c = mix(c, vec3(0.27, 0.105, 0.04), rust * 0.5);
  } else if (mat == 5) {
    // Clapboard: each board leans out over the one below.
    const float H = 0.24;
    float sharp = clamp(H / f.y * 0.25 - 0.4, 0.0, 1.0);
    float g = fract(q.y / H);
    c *= 1.0 - 0.42 * fcLines(q.y, H, 0.035, f.y);
    c *= 1.0 + sharp * 0.07 * (fcHash(vec2(floor(q.x / 3.7 + 0.37 * floor(q.y / H)), floor(q.y / H))) - 0.5);
    lean.y += sharp * (g < 0.16 ? -0.5 : 0.10);
  } else if (mat == 6) {
    // Glazed tiles, one in eight a shade lighter.
    const float S = 0.30;
    float sharp = clamp(S / max(f.x, f.y) * 0.22 - 0.35, 0.0, 1.0);
    vec2 id = floor(q / S), g = fract(q / S) - 0.5;
    float r = fcHash(id);
    c *= 1.0 + sharp * (0.20 * (r - 0.5) + (r > 0.875 ? 0.25 : 0.0));
    c = mix(c, c * 0.55 + 0.10, max(fcLines(q.x, S, 0.022, f.x), fcLines(q.y, S, 0.022, f.y)) * 0.7);
    lean += sharp * sign(g) * smoothstep(0.40, 0.5, abs(g)) * 0.4;
  } else if (mat == 7) {
    // Metal panels: wide, flat, with a shadow gap.
    vec2 id = floor(q / vec2(1.5, 0.9));
    float sharp = clamp(0.9 / f.y * 0.12 - 0.4, 0.0, 1.0);
    c *= 1.0 + sharp * 0.07 * (fcHash(id) - 0.5);
    c *= 1.0 - 0.42 * max(fcLines(q.x, 1.5, 0.028, f.x), fcLines(q.y, 0.9, 0.028, f.y));
    lean += sharp * 0.02 * (vec2(fcHash(id + 3.1), fcHash(id + 7.7)) - 0.5);
  } else {
    // Painted plaster: trowel marks close by, clouds of older paint further off.
    float fine = clamp(0.08 / max(f.x, f.y) - 0.3, 0.0, 1.0);
    if (fine > 0.0 && uFacadeDetail > 1.5) {
      float n = fcNoise(q * vec2(5.0, 9.0));
      c *= 1.0 + fine * 0.09 * (n - 0.5);
      lean += fine * 0.10 * (vec2(n, fcNoise(q * 7.0 + 11.0)) - 0.5);
    }
    c *= 0.96 + 0.09 * smoothstep(0.35, 0.75, fcNoise(q * 0.9 + 4.0));
  }
}

// A roof's surface at q (metres, two ways across it).
void fcRoof(int mat, vec2 q, float f, inout vec3 c, inout vec2 lean) {
  float big = fcNoise(q * 0.17), mid = fcNoise(q * 0.9 + 9.0);
  if (mat == 1) {
    // Clay tiles in rows down the slope.
    const float H = 0.36, L = 0.28;
    float sharp = clamp(L / f * 0.25 - 0.35, 0.0, 1.0);
    float row = floor(q.y / H), g = fract(q.y / H), x = q.x / L, id = fcHash(vec2(floor(x), row));
    c *= 1.0 + sharp * 0.42 * (id - 0.5);
    c *= 0.88 + 0.22 * big;
    c *= 1.0 - 0.45 * fcLines(q.y, H, 0.045, f);
    float a = (fract(x) - 0.5) * 2.0;
    lean += sharp * vec2(a * 0.75, 0.18);
    c *= 1.0 - sharp * 0.32 * smoothstep(0.72, 1.0, abs(a));
    c = mix(c, vec3(0.09, 0.12, 0.05), smoothstep(0.72, 0.95, mid) * 0.35);
  } else if (mat == 2) {
    const float P = 0.62;
    c *= 0.9 + 0.2 * big;
    c *= 1.0 - 0.38 * fcLines(q.x, P, 0.05, f);
    float sharp = clamp(P / f * 0.2 - 0.4, 0.0, 1.0), g = fract(q.x / P) - 0.5;
    lean.x += sharp * sign(g) * smoothstep(0.40, 0.5, abs(g)) * 0.8;
    c = mix(c, vec3(0.25, 0.10, 0.045), smoothstep(0.7, 0.95, mid) * 0.35);
  } else if (mat == 3) {
    const float S = 0.9;
    float sharp = clamp(S / f * 0.15 - 0.35, 0.0, 1.0);
    c *= 1.0 + sharp * 0.16 * (fcHash(floor(q / S)) - 0.5);
    c *= 1.0 - 0.3 * max(fcLines(q.x, S, 0.03, f), fcLines(q.y, S, 0.03, f));
    c *= 0.93 + 0.12 * mid;
  } else if (mat == 4) {
    // A planted roof: sedum in trays, each a shade of its own, one in seven in flower, a gravel edge to every bay.
    const float S = 1.8;
    vec2 tray = floor(q / S);
    float n = fcNoise(q * 2.3), id = fcHash(tray), sharp = clamp(S / f * 0.12 - 0.3, 0.0, 1.0);
    c = mix(vec3(0.105, 0.185, 0.062), vec3(0.165, 0.235, 0.080), 0.5 + sharp * (0.45 * (id - 0.5) + 0.7 * (n - 0.5)) + 0.5 * (big - 0.5));
    c = mix(c, vec3(0.42, 0.24, 0.26), sharp * step(0.86, id) * smoothstep(0.35, 0.75, n) * 0.6);
    c *= 1.0 - 0.32 * sharp * max(fcLines(q.x, S, 0.07, f), fcLines(q.y, S, 0.07, f));
    lean += clamp(0.2 / f - 0.3, 0.0, 1.0) * 0.4 * (vec2(n, fcNoise(q * 2.9 + 5.0)) - 0.5);
  } else {
    // Felt under gravel: strips, patches where it was mended, puddle marks.
    float fine = clamp(0.05 / f - 0.25, 0.0, 1.0);
    c *= 0.90 + 0.20 * big;
    c *= 1.0 - 0.20 * fcLines(q.x, 1.9, 0.07, f);
    vec2 pid = floor(q / vec2(3.8, 5.7)), pg = fract(q / vec2(3.8, 5.7));
    float pr = fcHash(pid + 0.5);
    float patchy = step(0.8, pr) * fcIn(pg.x, 0.2, 0.2 + 0.6 * fract(pr * 7.0), f / 3.8) * fcIn(pg.y, 0.25, 0.8, f / 5.7);
    c *= 1.0 + patchy * (fract(pr * 13.0) > 0.5 ? 0.16 : -0.20);
    c *= 1.0 - 0.13 * smoothstep(0.60, 0.72, mid);
    if (fine > 0.0) c *= 1.0 + fine * (0.30 * (fcNoise(q * 19.0) - 0.5) + 0.22 * (fcNoise(q * 43.0 + 3.0) - 0.5));
  }
}

// ------------------------------------------------------------------------------------------------ rooms

// A picture from the rooms atlas: rgb, and in a how much of it keeps its own colour (0: painted with the room's).
vec4 fcPicture(float tile, vec2 uv, float texel) {
  uv = clamp(uv, 0.004, 0.996);
  vec2 at = vec2(mod(tile, ${R.cols.toFixed(1)}), floor(tile / ${R.cols.toFixed(1)}));
  return textureLod(uRooms, vec2(at.x + uv.x, at.y + 1.0 - uv.y) / vec2(${R.cols.toFixed(1)}, ${R.rows.toFixed(1)}), texel);
}
float fcTile(vec2 r, float h) { return r.x + min(floor(h * r.y), r.y - 1.0); }

const vec3 FC_PAINTS[8] = vec3[8](
  vec3(0.70, 0.62, 0.48), vec3(0.62, 0.30, 0.22), vec3(0.24, 0.42, 0.38), vec3(0.66, 0.46, 0.17),
  vec3(0.36, 0.47, 0.62), vec3(0.72, 0.68, 0.62), vec3(0.52, 0.55, 0.36), vec3(0.64, 0.42, 0.44));
// Shop paint: teal, cherry, navy, bottle green, plum, cream, coral, slate.
const vec3 FC_SHOPS[8] = vec3[8](
  vec3(0.040, 0.20, 0.20), vec3(0.25, 0.045, 0.05), vec3(0.028, 0.055, 0.15), vec3(0.03, 0.13, 0.07),
  vec3(0.13, 0.045, 0.11), vec3(0.60, 0.51, 0.38), vec3(0.50, 0.17, 0.12), vec3(0.09, 0.11, 0.13));

/**
 * The room behind the glass. o: where the ray enters (x from the room's middle, y above its floor); v: the ray
 * (x along, y up, z in); size: the room's width, height and depth; win: the window's half width, sill and head in the
 * room's frame, with cx its middle; s: towards the sun, z outward. Returns its light; adds the sun's patch to
 * fcSunBehind.
 */
vec3 fcRoom(vec2 o, vec3 v, vec3 size, vec4 win, vec3 s, float h1, float h2, float back, float thing, vec3 lamp, float day, float lod, float weight) {
  float tx = ((v.x < 0.0 ? -0.5 : 0.5) * size.x - o.x) / fcNz(v.x);
  float ty = ((v.y < 0.0 ? 0.0 : size.y) - o.y) / fcNz(v.y);
  float tz = size.z / v.z;
  // (A pane may reach higher than the ceiling: a level look at that strip must not end behind the glass, where the
  // daylight below would grow without bounds, a line of white fire along every tower at the height of the eye.)
  float t = max(min(tz, min(tx, ty)), 0.0);
  vec3 p = vec3(o, 0.0) + v * t;
  vec3 paint = FC_PAINTS[int(h1 * 7.99)];
  vec3 a;
  float glow = 0.0;
  if (t >= tz) {
    vec4 pic = fcPicture(back, vec2(p.x / size.x + 0.5, p.y / size.y), lod);
    a = mix(paint * pic.rgb, pic.rgb, pic.a);
  } else if (tx < ty && size.z < 3.0) {
    // A shop's shelves go on round the corner: seen along the street, its window is all side.
    vec4 pic = fcPicture(back, vec2(0.5 + sign(v.x) * (0.5 - (size.z - p.z) / size.x), p.y / size.y), lod);
    a = mix(paint * pic.rgb, pic.rgb, pic.a) * (0.55 + 0.35 * p.z / size.z);
  } else if (tx < ty) {
    a = paint * 0.86;
    // A picture on the side wall, or a door in it.
    float dz = p.z - size.z * 0.55;
    float f = 0.02 + 0.01 * exp2(lod);
    if (h2 > 0.45) a = mix(a, vec3(0.75, 0.7, 0.62) * (0.4 + 0.6 * fract(h2 * 9.0)), fcBox(dz, 0.45, f) * fcIn(p.y, 1.25, 2.0, f));
    else a = mix(a, vec3(0.28, 0.17, 0.09), fcBox(dz, 0.42, f) * (1.0 - smoothstep(2.0, 2.0 + f, p.y)));
  } else if (v.y >= 0.0) {
    a = vec3(0.78, 0.76, 0.72);
    // The ceiling light.
    vec2 c = vec2(p.x, p.z - size.z * 0.42);
    glow = 1.0 - smoothstep(0.30, 0.36 + 0.02 * exp2(lod), abs(c.x) + 0.35 * abs(c.y));
  } else {
    float wood = fract(h2 * 5.0);
    a = mix(vec3(0.34, 0.19, 0.09), vec3(0.30, 0.30, 0.32), step(0.6, wood));
    a *= 0.86 + 0.14 * step(0.5, fract(p.x * 2.6 + floor(p.z * 0.8) * 0.4));
    // A rug.
    a = mix(a, FC_PAINTS[int(fract(h1 * 5.3) * 7.99)] * 0.9, step(0.4, h1) * fcBox(p.x, size.x * 0.28, 0.05) * fcIn(p.z, 0.8, 2.4, 0.05));
  }
  // Somebody or something standing in the room, in front of what is behind it.
  float near = p.z;
  if (thing >= 0.0) {
    float zs = 0.55 + 1.3 * fract(h2 * 17.0), wide = 1.5;
    vec3 q = vec3(o, 0.0) + v * (zs / v.z);
    float xs = (fract(h1 * 29.0) - 0.5) * max(size.x - wide, 0.0);
    vec2 uv = vec2((q.x - xs) / wide + 0.5, q.y / wide);
    if (zs < p.z && uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
      vec4 pic = fcPicture(thing, uv, lod + 0.4);
      a = mix(a, pic.rgb / max(pic.a, 0.05), pic.a);
      glow *= 1.0 - pic.a;
      near = mix(near, zs, pic.a);
      p = mix(p, q, pic.a);
    }
  }
  // Daylight from the window falls off into the room; the lamp hangs in the middle of it.
  vec3 dl = vec3(p.x, p.y - size.y + 0.4, p.z - size.z * 0.42);
  float bulb = 1.9 / (1.0 + 0.42 * dot(dl, dl));
  vec3 lit = a * (day * vec3(0.30, 0.34, 0.40) * exp(-0.42 * near) + lamp * bulb) + lamp * glow * 2.6;
  // The sun's patch: back along the sun's direction to the window's plane, and inside the opening there.
  if (s.z > 0.04 && weight > 0.0) {
    vec2 w = p.xy + s.xy * (p.z / s.z);
    float f = 0.03 + 0.03 * p.z;
    fcSunBehind += a * (0.30 * weight * fcBox(w.x - win.w, win.x, f) * fcIn(w.y, win.y, win.z, f));
  }
  return lit;
}

// ------------------------------------------------------------------------------------------------ the facade

// The roof's colour here, on a surface facing N (a pitched roof's side, or up); its normal goes to fcN.
vec3 fcRoofed(vec3 N, float roofing, float f) {
  vec3 T = abs(dot(N, vFacUp)) > 0.985 ? vFacFront : normalize(cross(N, vFacUp)), S = cross(T, N), c = sParam(3).rgb;
  vec2 lean = vec2(0.0);
  fcRoof(int(roofing + 0.5), vec2(dot(vFacP, T), dot(vFacP, S)), f, c, lean);
  fcN = normalize(N + T * lean.x + S * lean.y);
  return c;
}

/** The colour the lighting gets, for a fragment with normal N seen along V (both unit, world). */
vec3 facadeShade(vec3 N, vec3 V) {
  fcN = N; fcEmit = vec3(0.0); fcGlass = 0.0; fcGlassN = N; fcMirror = 0.0; fcSunBehind = vec3(0.0);
  fcSunIn = 1.0; fcSunVis = 1.0; fcTint = vec3(1.0);
  // Derivatives first: they need every fragment of a quad.
  vec2 f = max(fwidth(vFac.xy), 1e-4);
  vec3 dx = dFdx(vFacP), dy = dFdy(vFacP);
  float foot = max(sqrt(max(length(dx) * length(dy), 1e-10)), 1e-4);
  float wide = max(max(length(dx), length(dy)), 1e-4), grain = max(wide * 0.6, 1e-4);
  fcFoot = foot;
  float kind = vFac2.y;                    // 1 facade, 2 roof, 3 trim, 4 plain wall
  vec4 look = sParam(6), more = sParam(7);
  int mat = int(look.x + 0.5), bits = int(look.y + 0.5);
  float night = windowNight(), day = 1.0 - night;
  float high = length(vFacP) - 700.0;      // above the ground, nearly: enough for grime
  vec2 lean = vec2(0.0);
  vec3 U = vFacUp;
  vec3 wall = sParam(0).rgb, trim = sParam(1).rgb;
  bool facade = kind < 1.5, roof = !facade && kind < 2.5, plain = kind > 3.5;
  bool flatTop = !facade && abs(dot(N, U)) > 0.985;
  vec3 T = flatTop ? vFacFront : normalize(cross(N, U)), S = cross(T, N);

  // Roofs, and a flat roof's rim once it is thinner than a pixel: whether one of a pixel's samples lands on that is
  // chance, and from orbit the edges of all the city's roofs blinked. By then it is part of the roof.
  float rim = !facade && !roof && vFac.x > 0.0 ? 1.0 - smoothstep(0.5, 1.5, vFac.x / wide) : 0.0;
  vec3 above = vec3(0.0);
  if (roof || rim > 0.0) above = fcRoofed(roof ? N : U, more.z, grain);
  if (roof) return above;

  vec4 sp = sParam(4), run = sParam(5);    // window: gap (<0: fixed width), width, sill, head; run: storey, bands, height, parapet
  // Under multisampling a fragment at a quad's edge can lie beside it, by many metres where the wall is seen from above:
  // that is not the storey underneath, nor anything over the top (1.1 m of parapet, or a curb of 0.3).
  float v = clamp(vFac.y, 0.0, run.z + (run.w > 1.5 ? 0.3 : 1.1));
  // From afar that top is less than a pixel, and a pixel on it now and then would blink: it is one with the storey below.
  if (f.y > 1.2) v = min(v, run.z - 0.01);
  float u = vFac.x, uS = vFac.z, uE = vFac.w, bay = vFac2.x, h = run.x;
  float H = more.x + v;                    // metres above the ground
  bool top = facade && v >= run.z;

  // What the wall is made of, for every kind of wall there is. (One place that asks: it is the longest function of
  // them all, and three calls of it were three copies in the program.) Trim is bare paint.
  vec2 q = vec2(dot(vFacP, T), dot(vFacP, S));
  vec3 c = plain || (facade && !(top && run.w > 1.5)) ? wall : trim;
  if (facade || (plain && !flatTop)) fcWall(mat, facade ? vec2(u, top ? v : H) : q, facade ? f : vec2(grain), c, lean);
  if (!facade) {
    if (plain) c *= 1.0 - 0.34 * exp(-max(high, 0.0) * 1.3);
    else c *= 0.94 + 0.12 * fcNoise(q * 0.8);
    vec3 n = normalize(N + T * lean.x + S * lean.y);
    fcN = rim > 0.0 ? normalize(mix(n, fcN, rim)) : n;
    return mix(c, above, rim);
  }

  fcAt = vec2(u, H);
  // Dirt gathers where the wall meets the street, and the street is darker than the roofs.
  float shade = (1.0 - 0.36 * exp(-max(H, 0.0) * 1.2)) * mix(0.86, 1.0, smoothstep(0.0, 20.0, H));
  float fl = floor(v / h), lv = v - fl * h;
  if (top) {
    // The parapet above the last storey: the wall goes on, with its coping.
    float up = v - run.z, coping = run.w > 1.5 ? 0.0 : fcSpan(up, 1.0, 1.1, f.y);
    c *= 1.0 - 0.45 * smoothstep(0.62, 1.0, up) * fcSpan(up, 0.62, 1.0, f.y);
    c = mix(c, trim, coping);
    lean *= 1.0 - coping;
    fcN = normalize(N + T * lean.x + U * lean.y);
    return c * shade;
  }

  c *= shade;
  // Corner stones.
  if ((bits & 32) != 0) {
    float e = min(u - uS, uE - u) + 0.30;
    float odd = step(0.5, fract(H / 0.92));
    float stone = 1.0 - smoothstep(0.0, f.x, e - mix(0.36, 0.60, odd));
    c = mix(c, trim * shade * (0.96 - 0.3 * fcLines(H, 0.46, 0.03, f.y)), stone);
  }

  bool shops = more.y > 0.5 && more.y < 1.5, gates = more.y > 2.5;
  float ww = sp.x >= 0.0 ? bay - sp.x : min(sp.y, bay - 0.5);
  bool windows = bay > 0.0 && sp.w > sp.z + 0.4 && ww >= 0.45 && u > uS - 0.4 && u < uE + 0.4;
  float pxBay = bay / f.x, pxStorey = h / f.y;
  float bi = clamp(floor((u - uS) / max(bay, 0.1)), 0.0, max(floor((uE - uS) / max(bay, 0.1) + 0.5) - 1.0, 0.0));
  float cx = uS + (bi + 0.5) * bay;
  float x = u - cx;                         // from the window's middle
  float hw = ww * 0.5, y0 = sp.z, y1 = sp.w;
  bool curtain = sp.x >= 0.0 && sp.x < 0.12;

  if (windows) {
    vec3 frame = fcHex(look.z), accent = fcHex(look.w);
    float seed = vWinSeed;
    float r1 = windowHash(seed, fl, bi), r2 = fract(r1 * 97.31), r3 = fract(r1 * 1543.7);
    float inU = step(uS - 0.001, u) * step(u, uE + 0.001);
    float mu = fcBox(x, hw, f.x) * inU, mv = fcIn(lv, y0, y1, f.y);
    float cover = (ww / bay) * (y1 - y0) / h;
    float near = smoothstep(3.0, 8.0, min(pxBay, pxStorey));
    float open = mix(cover * inU, mu * mv, near);   // sub-pixel windows fade to their average

    // Shop paint: pilasters, stall riser and fascia, one colour to a shop of two or three bays.
    float unit = 0.0, unitHash = 0.0, display = 0.0, bays = 1.0, inUnit = 0.0;
    if (shops) {
      bays = 2.0 + step(0.55, windowHash(seed, 0.0, 254.0));
      unit = floor(bi / bays);
      inUnit = bi - unit * bays;
      unitHash = windowHash(seed, 0.0, 128.0 + unit) * ${DISPLAYS.length.toFixed(1)};
      display = ${R.shop[0].toFixed(1)} + floor(unitHash);
      unitHash = fract(unitHash);
      vec3 paint = FC_SHOPS[int(unitHash * 7.99)];
      float board = fcIn(lv, 0.0, h - 0.24, f.y) * inU;
      vec3 p = paint * (0.92 + 0.16 * fcNoise(vec2(u * 0.7, v * 6.0)));
      // Panels under the window, a moulding over it.
      p *= 1.0 - 0.35 * fcIn(lv, y0 - 0.05, y0, f.y) - 0.30 * fcLines(lv - y1 - 0.10, 40.0, 0.05, f.y);
      p *= 1.0 - 0.25 * (1.0 - fcBox(x, hw - 0.12, f.x)) * fcIn(lv, 0.10, y0 - 0.08, f.y);
      c = mix(c, p * shade, board * near);
      lean *= 1.0 - board * near;          // paint fills the joints
      frame = paint * 0.8 + 0.02;
    } else {
      float close = smoothstep(8.0, 20.0, min(pxBay, pxStorey));
      if ((bits & 16) != 0) {
        // Lintel and sill in dressed stone, and the shadow the sill throws.
        float lint = fcBox(x, hw + 0.16, f.x) * fcIn(lv, y1, y1 + 0.24, f.y);
        float sill = fcBox(x, hw + 0.12, f.x) * fcIn(lv, y0 - 0.13, y0, f.y);
        float under = fcBox(x, hw + 0.12, f.x) * fcIn(lv, y0 - 0.27, y0 - 0.13, f.y);
        c = mix(c, trim * shade, max(lint, sill) * inU * near);
        c *= 1.0 - 0.38 * under * close;
        lean.y += close * sill * smoothstep(y0 - 0.06, y0, lv) * 0.8;
      }
      if ((bits & 8) != 0) {
        // Shutters: slats in the accent's colour; one window in nine has them closed.
        float sw = min(0.46, (bay - ww) * 0.5 - 0.06);
        float out1 = fcIn(abs(x), hw + 0.03, hw + 0.03 + sw, f.x) * fcIn(lv, y0 - 0.02, y1 + 0.02, f.y) * inU;
        if (sw > 0.2) {
          vec3 s = accent * shade * (1.0 - 0.35 * fcLines(lv, 0.11, 0.035, f.y));
          s *= 1.0 - 0.3 * (1.0 - fcIn(abs(x), hw + 0.08, hw - 0.02 + sw, f.x));
          c = mix(c, s, out1 * near);
          c *= 1.0 - 0.22 * close * fcIn(abs(x), hw + 0.03 + sw, hw + 0.10 + sw, f.x) * fcIn(lv, y0 - 0.06, y1, f.y);
        }
      }
      // Rain has run off the sills for years.
      if (uFacadeDetail > 0.5 && close > 0.0 && !curtain) {
        float below = y0 - 0.13 - lv;
        float streak = smoothstep(0.35, 0.85, fcNoise(vec2(u * 6.0, floor(H / 40.0)))) * fcBox(x, hw + 0.05, f.x);
        c *= 1.0 - close * 0.20 * streak * smoothstep(0.0, 0.05, below) * exp(-max(below, 0.0) * 1.6);
      }
    }

    if (open > 0.0) {
      // The ray in the wall's frame.
      vec3 vr = vec3(dot(V, T), dot(V, U), max(-dot(V, N), 0.03));
      vec3 s = vec3(dot(FC_SUN, T), dot(FC_SUN, U), dot(FC_SUN, N));
      // A shop front is seen along its street more than from across it, so it keeps its depth for longer.
      float detail = smoothstep(shops ? 5.0 : 9.0, shops ? 13.0 : 24.0, min(pxBay, pxStorey)) * step(0.5, uFacadeDetail);
      float deep = max(curtain ? 0.07 : (shops ? 0.24 : 0.22), 0.01) * max(detail, 0.02);
      vec2 g = vec2(x, lv) + vr.xy * (deep / vr.z);
      float fx = f.x * 1.2, fy = f.y * 1.2;
      float gx = hw - abs(g.x), gy = min(g.y - y0, y1 - g.y);
      float back = detail > 0.0 ? clamp(gx / fx + 0.5, 0.0, 1.0) * clamp(gy / fy + 0.5, 0.0, 1.0) : 1.0;
      back = mix(1.0, back, detail);        // 1: the ray reaches the frame's plane; 0: it lands on the reveal
      vec3 w = vec3(0.0);
      vec3 wn = N;

      // Frame and glazing bars on the frame's plane.
      bool door = shops && inUnit < 0.5;
      float bar = curtain ? 0.035 : 0.07;
      float bars = 1.0 - clamp((min(gx, gy) - bar) / max(max(f.x, f.y), 0.004) + 0.5, 0.0, 1.0);
      int cut = bits & 7;
      float my = g.y - y0, wh = y1 - y0;
      if (door) {
        bars = max(bars, fcBox(g.x, 0.045, f.x));
        bars = max(bars, fcIn(g.y, 2.32, 2.42, f.y));
        bars = max(bars, 1.0 - smoothstep(0.55, 0.55 + f.y, g.y));
      } else if (shops) {
        bars = max(bars, fcIn(g.y, y1 - 0.62, y1 - 0.56, f.y));
      } else if (gates) {
        bars = 0.0;
      } else if (cut == 1) bars = max(bars, fcBox(g.x, 0.035, f.x));
      else if (cut == 2) bars = max(bars, fcBox(my - wh * 0.52, 0.04, f.y));
      else if (cut == 3) bars = max(bars, max(fcBox(g.x, 0.03, f.x), fcBox(my - wh * 0.62, 0.03, f.y)));
      else if (cut == 4) bars = max(bars, max(fcLines(g.x, ww / 3.0, 0.045, f.x), fcLines(my, wh / 4.0, 0.045, f.y)));
      else if (cut == 5) bars = max(bars, fcIn(my, wh * 0.74, wh * 0.74 + 0.07, f.y));
      bars *= shops ? near : detail;
      vec3 roller = frame;
      if (gates) {
        // Roller doors: most of them down, some up, one or two stuck half way.
        float lip = y0 + wh * (r1 < 0.24 ? 0.88 : (r1 < 0.34 ? 0.42 : 0.0));
        bars = mix(0.78, clamp((g.y - lip) / f.y + 0.5, 0.0, 1.0), detail);
        roller = (r2 < 0.45 ? mix(vec3(dot(accent, vec3(0.3, 0.5, 0.2))), accent, 0.8) * 0.66 : (r2 < 0.75 ? trim * 0.92 : wall * 0.75)) * (0.80 + 0.26 * fcNoise(vec2(u * 1.3, lv * 2.0)));
        roller *= 1.0 - detail * (0.42 * fcLines(g.y, 0.17, 0.035, f.y) + 0.5 * fcBox(g.y - lip - 0.05, 0.05, f.y));
        lean.y += detail * bars * 0.35 * (fract(g.y / 0.17) - 0.5);
      }

      // The sun on the frame's plane, past the opening's edge.
      vec2 sh = g + s.xy * (deep / max(s.z, 0.05));
      float sunny = mix(1.0, fcBox(sh.x, hw, 0.02 + fx) * fcIn(sh.y, y0, y1, 0.02 + fy), detail);

      // Glass, and what is behind it.
      float glass = back * (1.0 - bars);
      float share = windowShare(night);
      // Offices have their lights on long before the sun is gone: on the shady side of a tower they show all afternoon.
      int kindOf = (bits >> 6) & 3;
      if (kindOf == 0 && !shops) share = max(share, 0.15 * (1.0 - smoothstep(0.16, 0.62, dot(U, FC_SUN))) * smoothstep(0.02, 0.1, more.w));
      vec3 dim = sParam(2).rgb;
      vec3 seen;
      bool wide = (bits & 256) != 0 && !shops;
      float room = wide ? floor(bi * 0.5) : (shops ? unit : bi);
      float hr = shops ? unitHash : windowHash(seed, fl, room), hq = fract(hr * 611.3);
      float value = windowHash(seed, fl, room) / windowOccupancy(seed, fl);
      float px = sqrt(pxBay * ww / bay * pxStorey * (y1 - y0) / h);
      vec3 lamp = windowLight(value, share, px);
      float sharpU = smoothstep(0.6, 1.8, pxBay), sharpV = smoothstep(0.6, 1.8, pxStorey);
      // From afar a window is one colour: dark by day, its lamp at night.
      float occ = windowOccupancy(seed, fl);
      vec3 farLamp = mix(windowMean(share), mix(windowMean(share * occ), lamp, sharpU), sharpV);
      if (shops) { lamp = vec3(1.0, 0.72, 0.42) * (0.20 + 0.58 * night) * (0.75 + 0.5 * hq); farLamp = lamp * 0.75; }
      vec3 farSeen = dim * (0.10 + 0.14 * day) * (0.7 + 0.6 * r3) + farLamp * 0.95;
      if (!shops) {
        // Blinds and curtains, as much of each window as they cover (below): what tells one from the next in a wall of glass.
        float drawn = kindOf == 0 ? (r2 < 0.55 ? 0.0 : fract(r2 * 7.0) * 0.72) : (r2 < 0.16 ? 0.25 + 4.0 * r2 : (r2 < 0.80 ? 0.30 : 0.0));
        vec3 fabric = kindOf == 0 ? vec3(0.72, 0.70, 0.64) : FC_PAINTS[int(r3 * 7.99)] * 0.55 + 0.33;
        farSeen = mix(farSeen, fabric * (day * vec3(0.30, 0.33, 0.38) + farLamp * 0.62), drawn * min(sharpU, sharpV));
      } else {
        // From afar the display is a flat picture of itself: every shop keeps its own colours down the whole street.
        float over = (x + (inUnit + 0.5 - 0.5 * bays) * bay) / (bays * bay) + 0.5;
        float blur = clamp(log2(max(f.x / (bays * bay), f.y / h) * 128.0), 0.0, 5.0);
        vec4 pic = fcPicture(display, vec2(over, lv / (h - 0.3)), blur);
        farSeen = mix(FC_PAINTS[int(hr * 7.99)] * pic.rgb, pic.rgb, pic.a) * (day * vec3(0.16, 0.18, 0.21) + farLamp);
      }
      if (detail > 0.0 && glass > 0.0) {
        float bigW = shops ? bays * bay : (wide ? 2.0 * bay : bay);
        float mid = shops ? (inUnit + 0.5 - 0.5 * bays) * bay : (wide ? (mod(bi, 2.0) - 0.5) * bay : 0.0);
        vec2 tiles = shops ? vec2(display, 1.0) : (more.y > 1.5 && !gates ? ${range(R.lobby)} : (kindOf == 0 ? ${range(R.office)} : (kindOf == 1 ? ${range(R.home)} : ${range(R.workshop)})));
        float depth = shops ? 2.3 : (more.y > 1.5 && !gates ? 6.5 : (kindOf == 0 ? 5.0 : 3.6));
        vec3 size = vec3(bigW, h - 0.3, depth);
        float lod = max(log2(foot / max(-dot(V, N), 0.25) * ${(128).toFixed(1)} / max(size.x, size.y)), 0.0);
        float thing = -1.0;
        if (!shops && fract(hr * 37.0) < 0.42) thing = fcTile(${range(R.things)}, fract(hr * 353.0));
        vec3 dayLamp = lamp + (kindOf == 0 && hq > 0.55 ? vec3(0.10, 0.105, 0.10) * day : vec3(0.0));
        seen = fcRoom(vec2(g.x + mid, g.y), vr, size, vec4(hw, y0, y1, mid), s, hr, hq, fcTile(tiles, fract(hr * 83.0)), thing, dayLamp, day, lod, glass * open * detail * 1.0);
        // Curtains, a roller blind, slats: at the glass, glowing with the lamp behind them.
        if (!shops && more.y < 1.5) {
          float cloth = 0.0, folds = 1.0;
          vec3 fabric = FC_PAINTS[int(r3 * 7.99)] * 0.55 + 0.33;
          if (kindOf == 0) {
            float drop = r2 < 0.55 ? 0.0 : fract(r2 * 7.0) * 0.85;
            cloth = smoothstep(0.0, f.y + 0.01, g.y - (y1 - wh * drop)) * (0.35 + 0.65 * (1.0 - fcLines(g.y, 0.09, 0.03, f.y * 1.5)));
            fabric = vec3(0.72, 0.70, 0.64);
          } else if (r2 < 0.16) {
            cloth = smoothstep(0.0, f.y + 0.01, g.y - (y1 - wh * (0.25 + 4.0 * r2)));
          } else if (r2 < 0.80) {
            float part = r2 < 0.24 ? 0.5 : 0.14 + 0.20 * fract(r2 * 11.0);
            float hem = 0.03 * sin(g.y * 2.0 + r3 * 6.0);
            cloth = smoothstep(-0.01 - f.x, 0.01 + f.x, abs(g.x) - (ww * (0.5 - part) + hem));
            folds = 1.0 + 0.22 * sin((abs(g.x) + 0.05 * g.y) * 52.0) * clamp(0.02 / f.x - 0.2, 0.0, 1.0);
          }
          vec3 lit = fabric * folds * (day * vec3(0.30, 0.33, 0.38) + lamp * 0.62);
          seen = mix(seen, lit, cloth);
          fcSunBehind = mix(fcSunBehind, fabric * folds * 0.5 * sunny * glass * open * detail, cloth);
        }
        seen = mix(farSeen, seen, detail);
      } else seen = farSeen;

      // Put the window together: reveal, frame, glass.
      vec3 paint = gates ? roller : frame * 0.97;
      vec3 rc = wall * 0.92;
      if (detail > 0.0 && back < 1.0) {
        float side = ((vr.x < 0.0 ? -hw : hw) - x) / fcNz(vr.x);
        float upd = ((vr.y < 0.0 ? y0 : y1) - lv) / fcNz(vr.y);
        bool level = upd < side;
        float inAt = clamp(min(side, upd) * vr.z / deep, 0.0, 1.0);
        wn = level ? (vr.y > 0.0 ? -U : U) : (vr.x > 0.0 ? -T : T);
        if (level && vr.y < 0.0) rc = trim;
        if (shops) rc = frame;
        rc *= (1.0 - 0.45 * inAt) * shade;
        // The opening's own shade on its sides.
        fcSunIn = mix(fcSunIn, 0.75, open);
      }
      float solid = back * bars;
      w = rc * (1.0 - back) + paint * shade * solid;
      c = mix(c, w, open);
      fcN = normalize(mix(N + T * lean.x + U * lean.y, wn, open * (1.0 - back)));
      fcSunIn = mix(1.0, sunny, open * back);
      fcEmit = seen * (glass * open);
      fcGlass = glass * open;
      // Every pane hangs a hair out of true: the street breaks up from one to the next.
      vec2 tilt = vec2(r2, r3) - 0.5;
      if (cut == 1 && !shops) tilt += (g.x > 0.0 ? 0.35 : -0.35) * vec2(1.0, 0.4);
      float wob = clamp(min(pxBay, pxStorey) * 0.12 - 0.1, 0.0, 1.0);
      fcGlassN = normalize(N + (T * tilt.x + U * tilt.y) * (curtain ? 0.022 : 0.03) * wob);
      fcMirror = shops ? 0.05 : more.w;
      fcTint = mix(vec3(1.0), dim / max(max(dim.r, max(dim.g, dim.b)), 1e-3), 0.34 * smoothstep(0.08, 0.2, fcMirror)) * 1.12;
    } else fcN = normalize(N + T * lean.x + U * lean.y);
  } else fcN = normalize(N + T * lean.x + U * lean.y);

  // The string course at a storey's head, over everything, and its shadow.
  if (fl < run.y - 0.5) {
    float band = fcLines(v + 0.11, h, 0.22, f.y);
    float under = fcIn(lv, h - 0.40, h - 0.22, f.y) * smoothstep(3.0, 9.0, pxStorey);
    c = mix(c * (1.0 - 0.30 * under), trim * shade * (0.94 + 0.10 * fcNoise(vec2(u * 0.9, fl))), band);
    fcEmit *= (1.0 - band) * (1.0 - 0.3 * under);
    fcSunBehind *= 1.0 - band;
    fcGlass *= 1.0 - band;
    fcSunIn = mix(fcSunIn, 1.0, band);
    fcN = normalize(mix(fcN, N + U * (0.55 * smoothstep(h - 0.07, h, lv) * clamp(0.07 / f.y - 0.4, 0.0, 1.0)), band));
  }
  // By night a shop's own light falls on its front (the street's is the lighting's affair).
  if (shops) fcEmit += c * vec3(1.0, 0.60, 0.30) * (night * (1.0 - fcGlass) * 0.24);
  return c;
}

// ------------------------------------------------------------------------------------------------ the glass

/** What the glass shows of the world: the sky, the street across the way, the sun. sun: its light here. */
vec3 facadeGlass(vec3 V, vec3 up, vec3 sun) {
  // How far the view turns from one pixel to the next: asked while every pixel is still here.
  float turn = max(length(dFdx(V)), length(dFdy(V)));
  if (fcGlass <= 0.002) return vec3(0.0);
  vec3 N = fcGlassN;
  float m = 1.0 - clamp(-dot(V, N), 0.0, 1.0), m2 = m * m;
  vec3 fres = mix(fcMirror * fcTint, vec3(1.0), m2 * m2 * m);
  vec3 r = reflect(V, N);
  float sunUp = dot(up, FC_SUN), y = dot(r, up);
  float day = smoothstep(-0.16, 0.22, sunUp);
  // The sky the ray meets once it has cleared the roofs. Steeper than life, and more so the higher the pane: a flat
  // wall far off reflects one spot of the sky, which would leave it one flat blue from its foot to its head.
  float lift = smoothstep(4.0, 120.0, fcAt.y);
  vec3 d = normalize(r + up * (0.5 * max(y, 0.0) + max(0.03 - y, 0.0) + 0.55 * lift * lift));
#ifdef WINDOW_SUN
  float high = airHorizon(length(vLitWorldPos - uPlanetCenter)), s = airSunSine(sunUp, high);
  vec3 sky = skyAt(d, up, skyHeight(d, up, high), sunUp, s) + sunHaze(d, max(y, 0.0), s) * 1.6;
  vec3 shade = skyShade(-N, up, sunUp, s);
  // Coated glass takes some of the blue out of it; and while the sun is low its light hangs in the haze all round.
  sky = mix(vec3(dot(sky, vec3(0.3, 0.5, 0.2))), sky, 0.72);
  float low = (1.0 - smoothstep(0.12, 0.55, sunUp)) * smoothstep(-0.12, 0.03, sunUp) * (1.0 - uOvercast);
  sky += sun * (low * 0.26 * exp(-3.4 * max(dot(d, up), 0.0)));
#else
  vec3 sky = mix(vec3(0.70, 0.86, 1.02), vec3(0.10, 0.25, 0.60), pow(clamp(dot(d, up), 0.0, 1.0), 0.55));
  vec3 shade = vec3(0.24, 0.27, 0.33);
#endif
  if (uFacadeDetail > 0.5) {
    vec3 U = vFacUp, T = normalize(cross(N, U));
    float rt = dot(r, T), rz = max(dot(r, N), 0.05);
#ifdef WINDOW_SUN
    // The clouds that are up there: they slide across a tower as the car goes by. Lit on the side the sun is.
    if (y > 0.0 && uCloudShade.y > 0.001) {
      vec3 q = vLitWorldPos - uPlanetCenter;
      float b = dot(q, d), far = sqrt(max(b * b - dot(q, q) + uCloudShade.x * uCloudShade.x, 0.0)) - b;
      vec3 at = normalize(q + d * far);
      // As coarse as a pixel is wide up there (96 texels of the field to a radian). Left to the GPU, which goes by the
      // pixels next door, every pane had an edge of its own making: beside it there is wall, or another sky.
      float level = log2(max(turn * (length(vLitWorldPos - cameraPosition) + far) / uCloudShade.x * 96.0, 1e-3));
      float cloud = smoothstep(0.0, 0.55, cloudField(at, level)) * smoothstep(0.0, 0.12, y);
      vec3 white = shade * 1.15 + sun * (0.16 + 0.30 * max(dot(d, FC_SUN), 0.0));
      sky = mix(sky, white, cloud * 0.85);
    }
#endif
    // The street across the way: houses on a plane at the street's width.
    const float WIDE = 27.0;
    float t = WIDE / rz;
    vec2 p = fcAt + vec2(rt, dot(r, U)) * t;
    float foot = fcFoot * 1.6 / rz + 0.10;
    float plot = floor(p.x / 21.0), ph = fcHash(vec2(plot, 3.7));
    float tall = 10.0 + 26.0 * ph * ph + 3.0 * step(0.5, fract(ph * 31.0)) * (1.0 - abs(fract(p.x / 21.0) - 0.5) * 2.0);
    float there = smoothstep(-foot, foot, tall - p.y) * smoothstep(0.0, foot + 0.2, 9.8 - abs(fract(p.x / 21.0) - 0.5) * 21.0);
    if (there > 0.0) {
      float lit = max(-dot(FC_SUN, N), 0.0);
      vec3 paint = mix(vec3(0.58, 0.40, 0.29), vec3(0.44, 0.47, 0.46), fract(ph * 9.0));
      vec3 wall = paint * (sun * lit * 0.65 + shade * 0.75);
      vec2 cell = vec2(p.x / 2.6, p.y / 3.4), g = fract(cell) - 0.5;
      float sharp = clamp(1.2 / foot - 0.6, 0.0, 1.0);
      float pane = fcBox(g.x, 0.24, foot / 2.6 + 0.04) * fcBox(g.y, 0.26, foot / 3.4 + 0.04);
      float on = step(0.78, fcHash(floor(cell) + 0.5));
      vec3 inside = wall * 0.45 + vec3(1.0, 0.58, 0.27) * (0.62 * on * (1.0 - day) * (1.0 - day));
      sky = mix(sky, mix(wall, inside, mix(0.25, pane, sharp)), there);
    }
    // Below the street's level: the road, sunlit or not, and by night the lamps along it.
    sky = mix(sky, sun * max(sunUp, 0.0) * 0.12 + shade * 0.3 + vec3(0.09, 0.05, 0.022) * (1.0 - day), 1.0 - smoothstep(-foot, foot, p.y));
  } else sky = mix(sky, shade * 0.4, 1.0 - smoothstep(-0.15, 0.05, y));
  float glint = max(dot(r, FC_SUN), 0.0);
  vec3 star = sun * (pow(glint, 1800.0) * 30.0 + pow(glint, 120.0) * 0.9) * fcSunVis;
  return (sky * fres + star * (0.12 + 0.88 * fres)) * fcGlass;
}
`;
