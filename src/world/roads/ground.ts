/**
 * What the ground is made of: one shader for every road, footway, square, yard and lawn of the city.
 *
 * Each vertex says which ground it is (`GROUND`), where it is on that ground in metres (`aAt`: along
 * the street and across it from its middle, or across a yard in the yard's own frame) and how much
 * lamplight and open sky reach it. The fragment shader lays the pattern: wheel tracks, tar seams,
 * patches, manholes and drains on asphalt; flags, squares, setts and kerbstones on the footways;
 * inlaid stone downtown, bricks in midtown, cobbles in arcs in the old town, cast slabs in the
 * harbour, mown stripes on the lawns.
 *
 * **Nothing shimmers.** Joints are area-filtered (`gLines` is the exact share of a pixel a set of lines
 * covers), tones that repeat faster than the pixels fade to their mean, and everything irregular comes
 * out of one small tiling texture (`groundNoise`), which the hardware filters.
 *
 * **Lamplight.** Everything near a lamp, a shop or a neon sign is lit by the city's light map
 * (render/cityGlow.ts), the ground too. On top of it the paving's own vertices hold a little more (`light.ts`):
 * a brighter middle under each lamp, and light spilt at the foot of shop windows, finer than the map draws
 * them. The shader brings both up as the sun goes down where the fragment is, as the lamps' heads do
 * (`furniture.ts`).
 */
import type { DistrictId } from '../../contracts/city';
import type { RoadClassId } from '../layout/params';

/** The kinds of ground, as the shader knows them. */
export const GROUND = {
  asphalt: 0,
  street: 1,
  avenue: 2,
  boulevard: 3,
  lane: 4,
  flags: 5,
  squares: 6,
  setts: 7,
  cast: 8,
  kerb: 9,
  inlay: 10,
  bricks: 11,
  cobbles: 12,
  lawn: 13,
  gravel: 14,
  compass: 15,
  paint: 16,
} as const;

export type GroundKind = (typeof GROUND)[keyof typeof GROUND];
export type Rgb = [number, number, number];

/** The carriageway of each road class. */
export const CARRIAGEWAY: Record<RoadClassId, GroundKind> = {
  avenue: GROUND.avenue,
  street: GROUND.street,
  lane: GROUND.lane,
  boulevard: GROUND.boulevard,
};

/** The footways of each district: what they are laid with, and its colour (sRGB). */
export const FOOTWAY: Record<DistrictId, { kind: GroundKind; color: Rgb }> = {
  downtown: { kind: GROUND.flags, color: [184, 170, 150] },
  park: { kind: GROUND.flags, color: [186, 168, 136] },
  midtown: { kind: GROUND.squares, color: [170, 158, 146] },
  residential: { kind: GROUND.squares, color: [182, 168, 152] },
  harbour: { kind: GROUND.cast, color: [152, 150, 146] },
  oldtown: { kind: GROUND.setts, color: [174, 142, 120] },
};

export const KERB_COLOR: Rgb = [178, 170, 160];
export const LAWN_COLOR: Rgb = [82, 128, 58];

const COMMON = /* glsl */ `
uniform sampler2D uGround;
varying vec2 vAt;
varying vec2 vShade;
flat varying vec2 vKind;

float gHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

/** The share of a window \`w\` wide round x that lines \`width\` wide at every multiple of \`period\` cover. */
float gLines(float x, float period, float width, float w) {
  float a = x + 0.5 * (width - w), b = a + w;
  float ca = floor(a / period), cb = floor(b / period);
  // (Held to what a share can be: where a pixel's middle lies far off the triangle's edge, what is left of
  // the digits is divided by next to nothing.)
  return clamp(((cb - ca) * width + min(b - cb * period, width) - min(a - ca * period, width)) / w, 0.0, 1.0);
}

/** 1 inside |x| < half, filtered over w. */
float gBand(float x, float halfWidth, float w) {
  return clamp((halfWidth - abs(x)) / w + 0.5, 0.0, 1.0);
}

/**
 * Stones \`size\` big in rows, each row shifted by \`bond\` of a stone from the last. Returns how much of
 * the pixel is joint; \`id\` is the stone, \`q\` where in it this is (m from its middle).
 */
float gStones(vec2 p, vec2 size, float bond, float joint, vec2 w, out vec2 id, out vec2 q) {
  float row = floor(p.y / size.y);
  float x = p.x + bond * size.x * row;
  id = vec2(floor(x / size.x), row);
  q = vec2(x, p.y) - (id + 0.5) * size;
  float rows = gLines(p.y, size.y, joint, w.y);
  // Rows thinner than a pixel: their own joints average out.
  float fine = smoothstep(0.35, 0.9, w.y / size.y);
  float ends = mix(gLines(x, size.x, joint, w.x), joint / size.x, fine);
  return rows + ends - rows * ends;
}
`;

const SHADE = /* glsl */ `
/** The ground here: its colour from the vertex colour, and how its normal leans (along x and y of vAt). */
vec3 groundShade(vec3 base, out vec2 tilt) {
  vec2 p = vAt;
  vec2 dx = dFdx(p), dy = dFdy(p);
  vec2 w = max(vec2(length(vec2(dx.x, dy.x)), length(vec2(dx.y, dy.y))), vec2(1e-4));
  float px = max(w.x, w.y);
  int kind = int(vKind.x + 0.5);
  // The statue's square: cobbles beyond the compass's last hoop (yards.ts paveSquare).
  if (kind == 15 && vKind.y > 0.5 && dot(vAt, vAt) > 408.0) kind = 12;
  float seed = vKind.y;
  tilt = vec2(0.0);
  vec4 fine = texture2D(uGround, p / 2.3);
  vec4 mid = texture2D(uGround, p / 11.0 + 0.37);
  vec4 wide = texture2D(uGround, vec2(p.y, -p.x) / 67.0 + seed);
  float mottle = (mid.g - 0.5) * 0.30 + (wide.g - 0.5) * 0.34;
  vec3 col = base;
  float close = 1.0 - smoothstep(0.012, 0.05, px);

  if (kind <= 4) {
    // Asphalt: aggregate, stains, cracks where it is old.
    float tone = 1.0 + (fine.r - 0.5) * 0.42 + mottle * 0.8;
    tone -= (1.0 - smoothstep(0.02, 0.24, mid.b)) * smoothstep(0.60, 0.78, wide.g) * 0.26;
    float side = abs(p.y);
    float iron = 0.0, dark = 0.0;
    if (kind >= 1) {
      // The lanes: how far their first line is from the middle, how wide they are, and the kerb.
      vec3 lane = kind == 1 ? vec3(0.0, 3.25, 3.75) : kind == 2 ? vec3(0.0, 3.5, 7.4) : kind == 3 ? vec3(2.0, 3.5, 9.4) : vec3(0.0, 3.0, 3.35);
      float a = side - lane.x;
      float n = floor(a / lane.y);
      float u = a - (n + 0.5) * lane.y;
      float inLane = step(0.0, a) * (1.0 - smoothstep(lane.z - lane.x - 0.7, lane.z - lane.x - 0.3, a));
      // Tyres polish two tracks a lane, and drip between them.
      float rut = (abs(u) - 0.8) / 0.27, track = exp(-rut * rut);
      tone -= inLane * (track * 0.10 * (0.5 + mid.g) + exp(-u * u / 0.09) * 0.10 * smoothstep(0.35, 0.75, mid.g));
      tone -= gLines(p.x + seed * 9.0, 16.5, 0.05, w.x) * 0.30;
      // Somebody dug a hole and filled it in again. Somebody always does.
      vec2 lot = vec2(floor(p.x / 9.0), n * 2.0 + step(0.0, p.y));
      float h = gHash(lot + seed * 57.0);
      if (h < 0.20) {
        vec2 half2 = vec2(0.9 + h * 12.0, 0.5 + gHash(lot + 7.7) * 0.8);
        vec2 c = vec2(p.x - (lot.x + 0.5) * 9.0 - (gHash(lot + 3.1) - 0.5) * 2.0, u);
        float in2 = gBand(c.x, half2.x, w.x) * gBand(c.y, half2.y, w.y) * inLane;
        float in1 = gBand(c.x, half2.x - 0.07, w.x) * gBand(c.y, half2.y - 0.07, w.y) * inLane;
        tone = mix(tone, h < 0.12 ? tone * 0.78 : tone * 1.13, in1);
        tone -= (in2 - in1) * 0.36;
      }
      // Manholes, off the middle of a lane.
      float cell = floor(p.x / 23.0);
      vec2 mc = vec2(p.x - (cell + 0.2 + 0.6 * gHash(vec2(cell, n * 2.0 + step(0.0, p.y)) + seed)) * 23.0, u - 0.25);
      if (gHash(vec2(cell, n + seed * 31.0)) < 0.55) {
        float r = length(mc);
        float rim = clamp((0.47 - r) / px + 0.5, 0.0, 1.0) * inLane;
        iron = clamp((0.36 - r) / px + 0.5, 0.0, 1.0) * inLane;
        dark = (rim - iron) * 0.6;
        float studs = gLines(mc.x, 0.09, 0.045, w.x) * gLines(mc.y, 0.09, 0.045, w.y);
        dark += iron * (gBand(r - 0.31, 0.012, px) * 0.5 - studs * 0.5);
      }
      // The gutter: dirt, leaves, and a drain now and then.
      float gutter = smoothstep(lane.z - 0.55, lane.z - 0.1, side);
      tone -= gutter * (0.10 + 0.22 * smoothstep(0.45, 0.8, mid.g));
      float gx = p.x - (floor(p.x / 21.0) + 0.5) * 21.0;
      float grate = gBand(gx, 0.34, w.x) * gBand(side - lane.z + 0.30, 0.19, w.y);
      iron = max(iron, grate);
      dark = max(dark, grate * gLines(gx, 0.085, 0.045, w.x) * 0.8);
    }
    col = base * tone;
    col = mix(col, vec3(0.105, 0.098, 0.10) * (1.0 + (fine.g - 0.5) * 0.5), iron);
    col *= 1.0 - dark;
    tilt = (fine.ra - 0.5) * 0.16 * close;
  } else if (kind == 13) {
    // A lawn, mown in stripes; daisies when you kneel.
    float stripe = gLines(p.x, 5.2, 2.6, w.x);
    col = base * (0.90 + 0.17 * stripe + mottle * 0.9 + (fine.r - 0.5) * 0.55);
    col = mix(col, col * vec3(1.18, 1.05, 0.72), smoothstep(0.55, 0.8, wide.g) * 0.5);
    float daisy = smoothstep(0.80, 0.90, fine.a) * smoothstep(0.50, 0.62, mid.g);
    col = mix(col, vec3(0.86, 0.84, 0.74), daisy * 0.75);
    tilt = (fine.rg - 0.5) * 0.5 * close;
  } else if (kind == 14) {
    col = base * (1.0 + (fine.a - 0.5) * 0.7 + (fine.r - 0.5) * 0.3 + mottle * 0.7);
    tilt = (fine.ar - 0.5) * 0.5 * close;
  } else if (kind == 16) {
    // Paint wears through where tyres and feet are.
    float worn = smoothstep(0.50, 0.80, mid.g * 0.6 + fine.g * 0.35 + wide.g * 0.25);
    col = mix(base * (1.0 + (fine.r - 0.5) * 0.18), vec3(0.075, 0.069, 0.074), worn * 0.72);
  } else {
    // Something laid: stones of one size or another.
    vec2 size = vec2(1.2, 0.8), q, id;
    float bond = 0.5, joint = 0.022, uneven = 0.16, relief = 0.30;
    if (kind == 6) { size = vec2(1.5, 1.5); bond = 0.0; joint = 0.030; uneven = 0.11; relief = 0.22; }
    else if (kind == 7) { size = vec2(0.42, 0.28); joint = 0.026; uneven = 0.30; relief = 0.5; }
    else if (kind == 8) { size = vec2(4.0, 4.0); bond = 0.0; joint = 0.045; uneven = 0.14; relief = 0.16; }
    else if (kind == 9) { size = vec2(1.0, 40.0); bond = 0.0; joint = 0.020; uneven = 0.14; relief = 0.2; }
    else if (kind == 12) {
      // Laid in arcs, a fan as wide as the paver can reach. Where a course climbs, a pixel sees more of them.
      float fanX = p.x - (floor(p.x / 3.2) + 0.5) * 3.2, rise = sqrt(7.0 - fanX * fanX);
      p.y += rise;
      w.y += abs(fanX) / rise * w.x;
      size = vec2(0.29, 0.24); joint = 0.045; uneven = 0.46; relief = 1.1;
    }
    float gap;
    if (kind == 11) {
      // Basket weave: bricks in pairs, every other pair turned.
      vec2 basket = floor(p / 0.48);
      bool turned = mod(basket.x + basket.y, 2.0) > 0.5;
      vec2 b = turned ? p.yx : p;
      vec2 bw = turned ? w.yx : w;
      gap = gStones(b, vec2(0.48, 0.24), 0.0, 0.022, bw, id, q);
      if (turned) { q = q.yx; id = id.yx + 91.0; }
      size = turned ? vec2(0.24, 0.48) : vec2(0.48, 0.24);
      uneven = 0.34; relief = 0.45; joint = 0.022;
    } else if (kind == 15) {
      // Round the Needle: rings of flags, and a compass rose for a planet that has lost its way before.
      float r = max(length(p), 0.01), ang = atan(p.y, p.x);
      float ring = floor(r / 1.3);
      float n = max(6.0, floor(4.8 * ring + 3.0));
      float arc = 6.2831853 / n;
      vec2 polar = vec2((ang + 3.1415927) * (ring + 0.5) * 1.3 + ring * 0.7, r);
      float aw = max(px, 1e-4);
      size = vec2(arc * (ring + 0.5) * 1.3, 1.3);
      gap = gStones(polar, size, 0.0, 0.024, vec2(aw), id, q);
      q = vec2(0.0);
      float fold = abs(mod(ang + 0.3926991, 0.7853982) - 0.3926991);
      bool cardinal = mod(floor((ang + 0.3926991) / 0.7853982), 2.0) < 0.5;
      float reach = cardinal ? 17.0 : 11.5;
      float across = r * sin(fold), alongRay = r * cos(fold);
      float ray = clamp((0.20 * (reach - alongRay) - across) / aw + 0.5, 0.0, 1.0) * step(alongRay, reach);
      bool lit = fract((ang + 0.3926991) / 0.7853982) > 0.5;
      vec3 rose = cardinal ? vec3(0.56, 0.17, 0.13) : vec3(0.10, 0.30, 0.30);
      col = mix(col, lit ? rose : rose * 0.55 + 0.02, ray);
      float hoop = gBand(r - 18.4, 0.45, aw) + gBand(r - 20.0, 0.14, aw) + gBand(r - 5.2, 0.16, aw) * (1.0 - ray);
      col = mix(col, vec3(0.115, 0.17, 0.19), clamp(hoop, 0.0, 1.0));
      uneven = 0.14;
    } else {
      gap = gStones(p, size, bond, joint, w, id, q);
    }
    float seen = 1.0 - smoothstep(0.35, 1.1, max(w.x / size.x, w.y / size.y));
    float h = gHash(id + seed * 13.0);
    col *= 1.0 + (h - 0.5) * uneven * seen + mottle * 0.62 + (fine.r - 0.5) * 0.16;
    if (kind == 12 || kind == 11 || kind == 7) {
      // Fired and quarried things are never one colour.
      float h2 = gHash(id.yx + 5.3);
      col = mix(col, col * (h2 > 0.5 ? vec3(1.10, 0.95, 0.88) : vec3(0.86, 0.96, 1.06)), abs(h2 - 0.5) * 1.5 * seen);
    }
    if (kind == 10) {
      // Downtown's squares: bands of dark stone, a chequer, or diamonds.
      float which = floor(seed * 3.0);
      vec2 o = vAt;
      vec3 inlaid = seed * 3.0 - which < 0.5 ? vec3(0.34, 0.17, 0.13) : vec3(0.13, 0.22, 0.23);
      float at = 0.0, spot = 0.0;
      if (which < 0.5) {
        float bx = gLines(o.x, 7.2, 0.8, w.x), by = gLines(o.y, 7.2, 0.8, w.y);
        at = max(bx, by);
        spot = bx * by;
      } else if (which < 1.5) {
        float cx = gLines(o.x, 7.2, 3.6, w.x), cy = gLines(o.y, 7.2, 3.6, w.y);
        at = (cx + cy - 2.0 * cx * cy) * 0.42;
      } else {
        vec2 d = vec2(o.x + o.y, o.x - o.y) * 0.7071;
        vec2 dw = vec2(px);
        float bx = gLines(d.x, 6.0, 0.5, dw.x), by = gLines(d.y, 6.0, 0.5, dw.y);
        at = max(bx, by) * 0.8;
        spot = bx * by;
      }
      col = mix(col, inlaid * (1.0 + (h - 0.5) * 0.3), at * 0.72);
      col = mix(col, vec3(0.62, 0.50, 0.26), spot * 0.85);
    } else if (kind == 8) {
      // Working ground: oil, rust, tyre marks.
      col *= 1.0 - smoothstep(0.60, 0.80, mid.g) * 0.26;
      col = mix(col, vec3(0.36, 0.19, 0.11), smoothstep(0.66, 0.84, wide.g) * 0.30);
      col *= 1.0 - (1.0 - smoothstep(0.08, 0.34, mid.b)) * smoothstep(0.46, 0.60, wide.g) * 0.30;
    } else if (kind <= 7) {
      // Footways get walked on: gum, and the odd replaced flag.
      col *= 1.0 - smoothstep(0.86, 0.93, fine.a) * 0.22;
      col *= 1.0 - step(0.94, h) * 0.14 * seen;
    }
    // Joints: dark, and mossy in the shade of the cobbles.
    vec3 joined = kind == 12 ? col * vec3(0.44, 0.47, 0.36) : col * 0.42;
    col = mix(col, joined, clamp(gap, 0.0, 1.0) * 0.85);
    // Edges worn round.
    vec2 inX = size * 0.5 - abs(q);
    float round1 = kind == 12 ? 0.13 : 0.05;
    vec2 worn = (1.0 - smoothstep(vec2(0.0), vec2(round1), inX)) * sign(q);
    tilt = worn * relief * (1.0 - smoothstep(0.3 * round1, 1.4 * round1, px)) + (fine.rg - 0.5) * 0.14 * close;
    tilt += (vec2(gHash(id + 1.7), gHash(id + 9.2)) - 0.5) * 0.05 * seen * relief;
  }
  return max(col, vec3(0.0));
}
`;

/** GLSL the road materials splice into the lit material (`view.ts`). */
export const GROUND_VERTEX = {
  declare: /* glsl */ `
attribute vec2 aAt;
attribute vec4 aGround;
varying vec2 vAt;
varying vec2 vShade;
flat varying vec2 vKind;`,
  main: /* glsl */ `
vAt = aAt;
vKind = vec2(aGround.x, aGround.w / 255.0);
vShade = aGround.yz / 255.0;`,
};

export const GROUND_FRAGMENT = {
  declare: COMMON + SHADE,
  /** In place of the emissive map: the colour, the normal, the lamplight. */
  main: /* glsl */ `
{
  vec2 gTilt;
  // (Held to what they are at the corners: seen along the street a triangle is thinner than a pixel, whose
  // middle then lies far beside it, and there the lamplight came out ten thousand times as bright.)
  vec2 shade = clamp(vShade, 0.0, 1.0);
  diffuseColor.rgb = groundShade(clamp(diffuseColor.rgb, 0.0, 1.0), gTilt) * shade.y;
  // The pattern's axes on the bent ground, from how it moves across the screen.
  vec3 gx = -dFdx(vViewPosition), gy = -dFdy(vViewPosition);
  vec2 gs = dFdx(vAt), gt = dFdy(vAt);
  float gDet = gs.x * gt.y - gs.y * gt.x;
  if (abs(gDet) > 1e-12) {
    vec3 gU = (gx * gt.y - gy * gs.y) / gDet, gV = (gy * gs.x - gx * gt.x) / gDet;
    gU /= max(length(gU), 1e-9);
    gV /= max(length(gV), 1e-9);
    normal = normalize(normal + gU * gTilt.x + gV * gTilt.y);
  }
  #ifdef GROUND_NIGHT
    vec3 gUp = normalize(vLitWorldPos - uPlanetCenter);
    float gNight = 1.0 - smoothstep(-0.15, 0.05, dot(gUp, uSunDir));
    vec3 gLamp = vec3(1.0, 0.60, 0.29);
    if (vKind.x > 12.5 && vKind.x < 13.5) {
      // Lit like the paving, a lawn would glow lime under a warm lamp: by night grass gives back little of its red.
      diffuseColor.rgb *= mix(vec3(1.0), vec3(0.40, 0.66, 0.76), gNight);
      gLamp = vec3(0.16, 0.24, 0.16);
    } else if (vKind.x < 4.5 || vKind.x > 15.5) {
      // Asphalt is dull from above and gives back the sky at a low angle: a street is gold toward the evening
      // sun. By night it is never quite black: one can see where it goes.
      vec3 gEye = normalize(vViewPosition);
      float gLow = 1.0 - clamp(dot(normal, gEye), 0.0, 1.0);
      gLow *= gLow;
      gLow *= gLow;
      vec3 gBack = normalize((vec4(reflect(-gEye, normal), 0.0) * viewMatrix).xyz);
      gBack = normalize(gBack + gUp * max(0.0, 0.04 - dot(gBack, gUp)));
      totalEmissiveRadiance += skyRadiance(gBack, gUp, 0.0) * (gLow * mix(0.08, 0.42, gNight) + 0.2 * gNight);
      // And the lamps, shops and signs ahead, drawn out towards whoever looks: their light is on the map (render/
      // cityGlow.ts) where a sightline that bounces here comes past them, lamps up on their poles, windows lower down.
      if (uCityOn.x > 0.0 && gNight > 0.0) {
        float gRise = max(dot(gBack, gUp), 0.07);
        vec3 gWay = (gBack - gUp * gRise) * (uMetre / gRise);
        vec3 gHigh = textureLod(uCityMap, cityUv(normalize(vLitWorldPos + gWay * 5.0 - uPlanetCenter)), 0.0).rgb;
        vec3 gNear = textureLod(uCityMap, cityUv(normalize(vLitWorldPos + gWay * 1.8 - uPlanetCenter)), 0.0).rgb;
        totalEmissiveRadiance += (gHigh * gHigh + gNear * gNear) * (lampsOn(gUp) * uCityOn.z * (0.02 + 0.12 * sqrt(gLow)));
      }
    }
    totalEmissiveRadiance += diffuseColor.rgb * gLamp * (shade.x * shade.x * 0.45 * gNight);
  #endif
}`,
};

// ---------------------------------------------------------------------------------------------
// The texture

/** Side of the noise tile, texels. */
export const GROUND_NOISE_SIZE = 256;

/**
 * The tiling noise the ground is worn with, 256² RGBA: **r** aggregate (per-texel grain), **g** blotches (four
 * octaves), **b** distance to the nearest crack (0 on it, 1 well away), **a** pebbles. A generator, so a
 * main thread can take it a few rows at a time.
 */
export function* groundNoise(data: Uint8Array): Generator<void, void, void> {
  const N = GROUND_NOISE_SIZE;
  let state = 0x2f6e2b1;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const lattices = [8, 16, 32, 64].map((n) => ({ n, v: Float32Array.from({ length: n * n }, random) }));
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const fbm = (x: number, y: number): number => {
    let sum = 0, amp = 0.5;
    for (const { n, v } of lattices) {
      const fx = (x / N) * n, fy = (y / N) * n;
      const ix = Math.floor(fx), iy = Math.floor(fy);
      const tx = smooth(fx - ix), ty = smooth(fy - iy);
      const x0 = ix % n, x1 = (ix + 1) % n, y0 = (iy % n) * n, y1 = ((iy + 1) % n) * n;
      sum += amp * ((v[y0 + x0] * (1 - tx) + v[y0 + x1] * tx) * (1 - ty) + (v[y1 + x0] * (1 - tx) + v[y1 + x1] * tx) * ty);
      amp *= 0.5;
    }
    return sum / 0.9375;
  };
  // Crack cells: a jittered 7 × 7 grid; pebbles: a jittered 32 × 32 one.
  const C = 7, P = 32;
  const cx = Float32Array.from({ length: C * C }, random), cy = Float32Array.from({ length: C * C }, random);
  const px = Float32Array.from({ length: P * P }, random), py = Float32Array.from({ length: P * P }, random), pr = Float32Array.from({ length: P * P }, random);
  const grain = Float32Array.from({ length: N * N }, random);
  for (let y = 0; y < N; y++) {
    if (y % 24 === 23) yield;
    for (let x = 0; x < N; x++) {
      const o = (y * N + x) * 4;
      // Grain with a little body: a texel and half its right and lower neighbours.
      const g = (grain[y * N + x] * 2 + grain[y * N + ((x + 1) % N)] + grain[((y + 1) % N) * N + x]) / 4;
      data[o] = 255 * Math.min(1, Math.max(0, (g - 0.5) * 1.5 + 0.5));
      const f = fbm(x, y);
      data[o + 1] = 255 * Math.min(1, Math.max(0, (f - 0.5) * 1.9 + 0.5));
      // Distance to the edge between the two nearest cells, bent by the blotches so no crack is straight.
      const ux = ((x + (f - 0.5) * 34) / N) * C, uy = ((y + (fbm(y + 91, x + 17) - 0.5) * 34) / N) * C;
      const ix = Math.floor(ux), iy = Math.floor(uy);
      let d1 = 9, d2 = 9;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const k = (((iy + j) % C) + C) % C * C + ((((ix + i) % C) + C) % C);
          const d = Math.hypot(ix + i + cx[k] - ux, iy + j + cy[k] - uy);
          if (d < d1) {
            d2 = d1;
            d1 = d;
          } else if (d < d2) d2 = d;
        }
      }
      data[o + 2] = 255 * Math.min(1, (d2 - d1) * 5);
      // Pebbles: each a soft dot of its own size.
      const vx = (x / N) * P, vy = (y / N) * P;
      const jx = Math.floor(vx), jy = Math.floor(vy);
      let peb = 0;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const k = (((jy + j) % P) + P) % P * P + ((((jx + i) % P) + P) % P);
          const r = 0.12 + 0.34 * pr[k];
          const d = Math.hypot(jx + i + px[k] - vx, jy + j + py[k] - vy);
          peb = Math.max(peb, Math.min(1, Math.max(0, (r - d) * 5 + 0.35)) * (0.45 + 0.55 * pr[(k * 7 + 3) % (P * P)]));
        }
      }
      data[o + 3] = 255 * peb;
    }
  }
}
