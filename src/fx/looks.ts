/**
 * What the effects' particles look like: every one is a single quad, and what is on it is drawn by the
 * fragment shader from a distance field, so a pizza slice is as crisp in the lens as it is across the
 * street, and nothing has to be painted, loaded or uploaded.
 *
 * The first ten are light, air and water: they fade. The rest are things: they cover what is behind
 * them, take the light of the place they are in, and shrink away at the end rather than turn to ghosts.
 */
import { SANE_GLSL } from '../render/shaders/sane';

export const LOOK = {
  puff: 0,
  spark: 1,
  glow: 2,
  flame: 3,
  drop: 4,
  ring: 5,
  /** The star of a comic's POW, hollowing out from the middle. */
  burst: 6,
  /** Strokes flying apart from a point. */
  rays: 7,
  bubble: 8,
  twinkle: 9,
  star: 10,
  heart: 11,
  question: 12,
  note: 13,
  confetti: 14,
  petal: 15,
  leaf: 16,
  feather: 17,
  paper: 18,
  pizza: 19,
  nut: 20,
  glass: 21,
  splinter: 22,
  melon: 23,
  chunk: 24,
  splat: 25,
  coin: 26,
} as const;

export type Look = (typeof LOOK)[keyof typeof LOOK];

/**
 * The ones with an outline, as printed: they hide what is behind them, and are drawn first, into the depth
 * too, so that the lens treats them as the things they are (no motion blur over a high five).
 */
const { ring, burst, rays, star, heart, question, note, confetti, petal, leaf, feather, paper, pizza, nut, splinter, melon, chunk, coin } = LOOK;
export const PRINTED = [ring, burst, rays, star, heart, question, note, confetti, petal, leaf, feather, paper, pizza, nut, splinter, melon, chunk, coin].reduce((bits, look) => bits | (1 << look), 0);

/** How a particle's quad is held. */
export const POSE = {
  /** Faces the camera, drawn out along its way by `stretch`. */
  faces: 0,
  /** Turns over and over in the air, and lies down when it lands. */
  tumbles: 1,
  /** Lies on the ground. */
  lies: 2,
  /** Stands still, square to the way it was thrown: a hoop. */
  hoop: 3,
  /** Goes round the hero's head: its place is (how far out, how high, 0). */
  orbits: 4,
} as const;

export type Pose = (typeof POSE)[keyof typeof POSE];

export const LOOKS_FRAGMENT = /* glsl */ `
${SANE_GLSL}
uniform float uPrinted;
varying vec2 vUv;
flat varying vec4 vInk;     // colour, opacity (its fading in it)
flat varying vec4 vWhat;    // look, age 0…1, seed 0…1, how much of its light is its own
flat varying vec3 vKey;     // the sun's light on it (none for flat things: it is in the fill)
flat varying vec3 vFill;    // all other light
flat varying vec3 vToKey;   // toward the sun, in the quad's own frame
flat varying vec4 vGlint;   // a flat thing's flash, 1 when its back is seen, own light's strength, hot light's strength

float sat(float x) { return clamp(x, 0.0, 1.0); }
float dot2(vec2 v) { return dot(v, v); }
float chance(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float lumps(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(chance(i), chance(i + vec2(1.0, 0.0)), f.x), mix(chance(i + vec2(0.0, 1.0)), chance(i + vec2(1.0, 1.0)), f.x), f.y);
}
float segment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * sat(dot(pa, ba) / dot(ba, ba)));
}
float box(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}
float star5(vec2 p, float r, float rf) {
  const vec2 k1 = vec2(0.809016994, -0.587785252);
  const vec2 k2 = vec2(-0.809016994, -0.587785252);
  p.x = abs(p.x);
  p -= 2.0 * max(dot(k1, p), 0.0) * k1;
  p -= 2.0 * max(dot(k2, p), 0.0) * k2;
  p.x = abs(p.x);
  p.y -= r;
  vec2 ba = rf * vec2(0.587785252, 0.809016994) - vec2(0.0, 1.0);
  float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}
float heart(vec2 p) {
  p.x = abs(p.x);
  if (p.y + p.x > 1.0) return length(p - vec2(0.25, 0.75)) - 0.353553;
  return sqrt(min(dot2(p - vec2(0.0, 1.0)), dot2(p - 0.5 * max(p.x + p.y, 0.0)))) * sign(p.x - p.y);
}
float questionMark(vec2 q) {
  vec2 c = q - vec2(0.0, 0.33);
  float an = atan(c.y, c.x);
  // The hook is open at its lower left.
  float d = an > -1.05 ? abs(length(c) - 0.33) : min(length(c + vec2(0.33, 0.0)), length(c - 0.33 * vec2(0.4976, -0.8674)));
  d = min(d, segment(q, vec2(0.164, 0.044), vec2(0.0, -0.2)));
  return min(d, length(q - vec2(0.0, -0.62)) - 0.035) - 0.15;
}

void main() {
  int look = int(vWhat.x + 0.5);
  float t = vWhat.y, seed = vWhat.z, own = vWhat.w;
  vec2 q = vUv;
  float px = max(fwidth(q.x), fwidth(q.y)) * 0.75 + 1e-4;
  float r = length(q);
  // (What lies on the ground is seen at a slant: round things are as sharp as the slant is outward.)
  float pr = fwidth(r) * 0.75 + 1e-4;
  vec3 ink = vInk.rgb;
  vec3 rgb = ink;
  float a = 0.0;       // how much of what is behind it covers
  float light = 0.0;   // how much of it is light added on top instead
  float turned = 0.55; // how much of the sun it catches
  float gloss = 0.0;

  if (look == ${LOOK.puff}) {
    // A ball of dust or smoke: lit from the sun's side, coming apart in holes as it goes.
    float n = lumps(q * 2.1 + seed * 31.0) * 0.65 + lumps(q * 4.7 + seed * 17.0 + t) * 0.35;
    float body = r + (n - 0.5) * (0.45 + 0.75 * t);
    a = 1.0 - smoothstep(0.42 - 0.3 * t, 0.98, body);
    a *= 1.0 - smoothstep(0.86, 1.0, r);
    vec3 nrm = normalize(vec3(q + (n - 0.5) * 0.9 * q, sqrt(max(1.0 - r * r, 0.0)) + 0.3));
    turned = 0.12 + 0.62 * sat(dot(nrm, vToKey) * 0.62 + 0.38);
    rgb *= 0.86 + 0.28 * (n * 0.6 + 0.4 * nrm.y);
  } else if (look == ${LOOK.spark}) {
    float d = sat(1.0 - r);
    a = d * d;
    // (It covers a little of what is behind it, or its colour would drown in a bright sky.)
    rgb = mix(ink, vec3(dot(ink, vec3(0.4)) + 0.6), smoothstep(0.5, 1.0, d));
    light = 0.8;
  } else if (look == ${LOOK.glow}) {
    float d = sat(1.0 - r);
    a = d * d * d;
    light = 1.0;
  } else if (look == ${LOOK.flame}) {
    float n = lumps(q * 2.0 + vec2(seed * 29.0, seed * 7.0 - t * 2.5));
    float body = 1.0 - smoothstep(0.1, 0.95, r + (n - 0.5) * 0.8 + t * 0.3);
    rgb = mix(ink, vec3(1.0, 0.86, 0.5) * 1.5, smoothstep(0.55, 1.0, body * (1.25 - 0.6 * t)));
    a = body;
    light = 0.9;
  } else if (look == ${LOOK.drop}) {
    a = 1.0 - smoothstep(0.7, 1.0, r);
    // Water is what is behind it, turned over, with a window in it.
    rgb = ink * (0.72 + 0.5 * sat(q.y + 0.4));
    gloss = 1.0 - smoothstep(0.12, 0.34, length(q - vec2(-0.3, 0.36)));
    a *= 0.86;
  } else if (look == ${LOOK.ring}) {
    // Thick when it starts, a thread when it ends; soft on the inside, as if it had wiped the air.
    float w = mix(0.17, 0.018, pow(max(t, 0.0), 0.45));
    float outer = 1.0 - smoothstep(1.0 - 2.5 * pr - 0.01, 1.0, r);
    float line_ = smoothstep(1.0 - 1.5 * w - pr, 1.0 - w, r);
    a = outer * (0.85 * line_ + 0.13 * smoothstep(1.0 - 4.0 * w, 1.0 - w, r));
    light = own * 0.85;
  } else if (look == ${LOOK.burst}) {
    // Twelve or so points, no two alike, and a hole that eats it from the middle.
    float n = 11.0 + floor(seed * 3.0);
    float an = atan(q.y, q.x) / 6.2831853 + seed;
    float cell = floor(an * n);
    float zig = 1.0 - abs(fract(an * n) - 0.5) * 2.0;
    float tip = 0.78 + 0.22 * chance(vec2(mod(cell, n), floor(seed * 91.0)));
    float rim = mix(0.5 * tip, tip, zig * zig * 0.35 + zig * 0.65);
    float hole = smoothstep(0.32, 1.0, t) * 1.02;
    float s = px * 1.5;
    float whole = (1.0 - smoothstep(rim - s, rim + s, r)) * smoothstep(hole - s, hole + s, r / max(rim, 0.01));
    // Printed in three: a paper rim, the ink, and a pale star within.
    float fill = 1.0 - smoothstep(rim * 0.86 - s, rim * 0.86 + s, r + 0.02);
    float in_ = 1.0 - smoothstep(rim * 0.62 - s, rim * 0.62 + s, r + 0.02);
    rgb = mix(vec3(1.1, 1.06, 0.96), ink, fill);
    rgb = mix(rgb, vec3(1.15, 1.0, 0.55), in_);
    a = whole;
  } else if (look == ${LOOK.rays}) {
    float n = 13.0 + floor(seed * 5.0);
    float an = atan(q.y, q.x) / 6.2831853 + seed;
    float cell = mod(floor(an * n), n);
    float off = (fract(an * n) - 0.5) * 6.2831853 / n * r;
    float h = chance(vec2(cell, floor(seed * 57.0) + 3.0));
    float go = 1.0 - (1.0 - t) * (1.0 - t);
    float r1 = (0.34 + 0.62 * go) * (0.72 + 0.28 * h);
    float r0 = mix(0.2, r1, smoothstep(0.1, 1.0, t * (0.85 + 0.3 * h)));
    float along = sat((r - r0) / max(r1 - r0, 0.01));
    float wide = 0.05 * (0.55 + 0.6 * h) * (1.0 - t * 0.7) * sqrt(along) * (r1 - r0 > 0.02 ? 1.0 : 0.0);
    a = (1.0 - smoothstep(wide - px, wide + px, abs(off))) * step(r0, r) * (1.0 - smoothstep(r1 - 2.0 * px, r1 + px, r + wide * 0.4));
    rgb = mix(ink, vec3(1.15), 0.55 * along);
    light = 0.35;
  } else if (look == ${LOOK.bubble}) {
    // It bursts at the very end: a ring of itself, gone.
    float skin = smoothstep(0.62, 0.95, r) * (1.0 - smoothstep(0.97 - px, 0.97 + px, r));
    float film = 6.0 * r + 1.8 * atan(q.y, q.x) + seed * 6.3 + t * 5.0;
    vec3 oil = 0.62 + 0.38 * cos(film + vec3(0.0, 2.1, 4.2));
    float shine = 1.0 - smoothstep(0.1, 0.2, length((q - vec2(-0.42, 0.46)) * vec2(1.0, 1.5)));
    shine += 0.6 * (1.0 - smoothstep(0.04, 0.12, length(q - vec2(0.44, -0.46))));
    rgb = mix(oil, vec3(1.25), sat(shine));
    a = (0.05 * step(r, 0.97) + 0.62 * skin * skin + 0.9 * sat(shine)) * (t > 0.94 ? skin * 0.8 : 1.0);
    light = 0.35;
    turned = 0.35;
  } else if (look == ${LOOK.twinkle}) {
    // A glint: four thin points and a hot middle.
    vec2 p = abs(q);
    float cross_ = max(exp(-p.x * 26.0 / max(1.0 - p.y, 0.02)) * (1.0 - p.y), exp(-p.y * 26.0 / max(1.0 - p.x, 0.02)) * (1.0 - p.x));
    float core = sat(1.0 - r * 2.2);
    a = sat(cross_ + core * core);
    rgb = mix(ink, vec3(1.25), sat(core * 1.4));
    light = 0.9;
  } else if (look == ${LOOK.star}) {
    float d = star5(q * 1.06, 0.92, 0.5) - 0.06;
    a = 1.0 - smoothstep(-px, px, d);
    float in_ = 1.0 - smoothstep(-px, px, d + 0.13);
    rgb = mix(ink * vec3(0.55, 0.36, 0.3), ink, in_);
    rgb += ink * 0.35 * in_ * smoothstep(-0.2, 0.7, q.y - q.x * 0.4);
  } else if (look == ${LOOK.heart}) {
    float d = heart(q * 0.6 + vec2(0.0, 0.52)) / 0.6 - 0.02;
    a = 1.0 - smoothstep(-px, px, d);
    float in_ = 1.0 - smoothstep(-px, px, d + 0.11);
    rgb = mix(ink * vec3(0.5, 0.3, 0.42), ink, in_);
    rgb = mix(rgb, vec3(1.0), 0.75 * in_ * (1.0 - smoothstep(0.1, 0.17, length((q - vec2(-0.4, 0.34)) * vec2(1.0, 0.8)))));
  } else if (look == ${LOOK.question}) {
    float d = questionMark(q);
    a = 1.0 - smoothstep(-px, px, d - 0.07);
    rgb = mix(ink * vec3(0.24, 0.2, 0.34), ink, 1.0 - smoothstep(-px, px, d));
  } else if (look == ${LOOK.note}) {
    vec2 h = q - vec2(-0.14, -0.55);
    h = vec2(h.x * 0.88 + h.y * 0.47, -h.x * 0.47 + h.y * 0.88);
    float d = (length(h * vec2(1.0, 1.45)) - 0.31) * 0.8;
    d = min(d, segment(q, vec2(0.13, -0.45), vec2(0.13, 0.75)) - 0.06);
    d = min(d, segment(q, vec2(0.13, 0.72), vec2(0.52, 0.28)) - 0.1 + 0.05 * q.x);
    a = 1.0 - smoothstep(-px, px, d);
  } else if (look == ${LOOK.confetti}) {
    float d = seed < 0.22 ? r - 0.7 : box(q, seed < 0.6 ? vec2(0.92, 0.5) : vec2(0.72, 0.72));
    a = 1.0 - smoothstep(-px, px, d);
    rgb *= vGlint.y > 0.5 ? 0.62 : 1.0;
    gloss = vGlint.x * 0.8;
  } else if (look == ${LOOK.petal}) {
    float y = (q.y + 0.1) / 0.9;
    float d = abs(q.x) - 0.62 * sqrt(max(1.0 - y * y, 0.0)) * (0.82 + 0.18 * q.y);
    d = max(d, 0.2 - length(q - vec2(0.0, 0.98)));
    a = 1.0 - smoothstep(-px, px, d);
    rgb = mix(mix(ink, vec3(1.0, 0.95, 0.9), 0.65), ink, smoothstep(-0.8, 0.3, q.y)) * (vGlint.y > 0.5 ? 0.86 : 1.0);
  } else if (look == ${LOOK.leaf}) {
    float w = 0.5 * (1.0 - q.y * q.y) * (1.0 - 0.25 * q.y);
    a = 1.0 - smoothstep(-px, px, abs(q.x) - w);
    float vein = 1.0 - smoothstep(0.015, 0.05 + px, min(abs(q.x), abs(fract(q.y * 3.0 - abs(q.x) * 1.8) - 0.5) * 0.33 + 0.02));
    rgb *= (vGlint.y > 0.5 ? 1.16 : 0.92) * (1.0 + 0.3 * vein);
    gloss = vGlint.x * 0.3;
  } else if (look == ${LOOK.feather}) {
    // Bowed along its shaft; the barbs part here and there.
    float x = q.x - 0.16 * (1.0 - q.y * q.y);
    float body = sqrt(max(1.0 - pow(abs(q.y * 0.94 - 0.1), 3.0), 0.0));
    float w = 0.36 * body * smoothstep(-1.0, -0.45, q.y);
    float part = step(0.88, fract(q.y * 3.1 + seed * 5.0 - abs(x) * 1.5)) * step(0.1, abs(x));
    a = (1.0 - smoothstep(-px, px, abs(x) - w)) * (1.0 - part);
    float shaft = 1.0 - smoothstep(0.015, 0.03 + px, abs(x));
    a = max(a, shaft * step(-0.98, q.y) * step(q.y, 0.8));
    rgb = mix(rgb * (0.94 + 0.1 * fract(q.y * 14.0 - abs(x) * 9.0)), rgb * 0.7, shaft);
  } else if (look == ${LOOK.paper}) {
    // A form of the Department's: a red heading, and lines of small print nobody has read.
    a = 1.0 - smoothstep(-px, px, box(q, vec2(0.68, 0.94)));
    float row = q.y * 5.5 + 0.2;
    float lines_ = step(0.42, fract(row)) * step(fract(row), 0.7) * step(abs(q.x + 0.06), 0.36 + 0.14 * chance(vec2(floor(row), floor(seed * 40.0))));
    vec3 print = mix(vec3(0.97, 0.94, 0.86), vec3(0.36, 0.38, 0.46), lines_ * step(q.y, 0.42) * step(-0.8, q.y) * 0.75);
    print = mix(print, vec3(0.8, 0.13, 0.12), step(0.56, q.y) * step(q.y, 0.76) * step(abs(q.x), 0.5));
    rgb = ink * (vGlint.y > 0.5 ? vec3(0.9, 0.87, 0.8) : print);
  } else if (look == ${LOOK.pizza}) {
    // Tip down, crust up, and three rounds of pepperoni.
    vec2 p = q - vec2(0.0, -0.9);
    float far = length(p);
    float d = max(abs(p.x) * 0.9 - p.y * 0.44, far - 1.72);
    a = 1.0 - smoothstep(-px, px, d - 0.04);
    float s = px * 1.5;
    rgb = mix(vec3(0.98, 0.62, 0.12), vec3(1.0, 0.76, 0.26), lumps(q * 5.0));
    float meat = min(min(length(q - vec2(-0.16, 0.36)), length(q - vec2(0.24, 0.16))), length(q - vec2(-0.02, -0.26)));
    rgb = mix(rgb, vec3(0.62, 0.09, 0.05) * (0.8 + 0.5 * lumps(q * 9.0)), 1.0 - smoothstep(0.15 - s, 0.15 + s, meat));
    rgb = mix(rgb, vec3(0.75, 0.16, 0.05), smoothstep(1.42 - s, 1.42 + s, far));
    rgb = mix(rgb, vec3(0.72, 0.4, 0.14) * (0.8 + 0.4 * lumps(q * 7.0)), smoothstep(1.48 - s, 1.48 + s, far));
    if (vGlint.y > 0.5) rgb = vec3(0.66, 0.4, 0.17);
    gloss = vGlint.x * 0.25;
  } else if (look == ${LOOK.nut}) {
    // Half of them nuts, the other half the bolts they belong to.
    if (seed < 0.5) {
      vec2 p = abs(q);
      float d = max(p.x * 0.866 + p.y * 0.5, p.y) - 0.8;
      d = max(d, 0.36 - r);
      a = 1.0 - smoothstep(-px, px, d);
      rgb = ink * (0.72 + 0.5 * step(0.52, r) * sat(0.4 + q.y - q.x) + 0.3 * smoothstep(-0.14, 0.0, d));
    } else {
      float head = box(q - vec2(0.0, 0.62), vec2(0.46, 0.26));
      float shank = box(q + vec2(0.0, 0.25), vec2(0.2, 0.66));
      a = 1.0 - smoothstep(-px, px, min(head, shank) - 0.03);
      rgb = ink * (head < shank ? 0.75 + 0.45 * step(abs(q.x), 0.2) : 0.62 + 0.4 * step(0.5, fract(q.y * 6.0 + q.x)));
    }
    gloss = 0.35 * vGlint.x + 0.25;
  } else if (look == ${LOOK.glass}) {
    float a1 = seed * 6.28, a2 = a1 + 1.7 + seed, a3 = a2 + 1.9;
    float d = max(max(dot(q, vec2(cos(a1), sin(a1))) - 0.34, dot(q, vec2(cos(a2), sin(a2))) - 0.5), dot(q, vec2(cos(a3), sin(a3))) - 0.42);
    float whole = 1.0 - smoothstep(-px, px, max(d, r - 0.98));
    float brim = whole * smoothstep(-0.16, -0.04, d);
    a = whole * 0.34 + brim * 0.6;
    rgb = ink * (0.8 + 0.6 * brim);
    gloss = vGlint.x * 2.2 * whole;
  } else if (look == ${LOOK.splinter}) {
    float w = 0.21 * (1.0 - pow(abs(q.y), 2.4)) + 0.07 * step(0.0, q.x) * step(-0.4, q.y) * step(q.y, 0.5);
    a = 1.0 - smoothstep(-px, px, abs(q.x) - w);
    rgb = ink * (0.78 + 0.4 * lumps(vec2(q.x * 22.0, q.y * 2.0 + seed * 9.0)));
  } else if (look == ${LOOK.melon}) {
    // A wedge: rind below, seeds above.
    vec2 p = q - vec2(0.0, 0.42);
    float far = length(p);
    a = 1.0 - smoothstep(-px, px, max(far - 1.0, p.y));
    float s = px * 1.5;
    rgb = mix(vec3(0.94, 0.14, 0.16), vec3(1.0, 0.3, 0.26), lumps(q * 6.0));
    float an = atan(p.x, -p.y);
    vec2 pip = vec2((fract(an * 2.2 + 0.5) - 0.5) * far * 0.45, far - 0.56);
    rgb = mix(rgb, vec3(0.07, 0.03, 0.03), 1.0 - smoothstep(0.75, 1.0, length(pip / vec2(0.045, 0.085))));
    rgb = mix(rgb, vec3(0.95, 0.96, 0.82), smoothstep(0.76 - s, 0.76 + s, far));
    rgb = mix(rgb, vec3(0.45, 0.72, 0.25), smoothstep(0.85 - s, 0.85 + s, far));
    rgb = mix(rgb, vec3(0.06, 0.3, 0.1), smoothstep(0.91 - s, 0.91 + s, far));
  } else if (look == ${LOOK.chunk}) {
    float an = atan(q.y, q.x);
    float rim = 0.72 + 0.15 * sin(an * 3.0 + seed * 20.0) + 0.08 * sin(an * 5.0 + seed * 47.0);
    a = 1.0 - smoothstep(-px, px, r - rim);
    // Faceted, like something that has just come off something.
    float facet = dot(normalize(vec2(cos(floor(an * 0.955 + seed * 6.0) * 1.047), sin(floor(an * 0.955 + seed * 6.0) * 1.047))), vec2(-0.5, 0.86));
    rgb = ink * (0.84 + 0.3 * facet * smoothstep(0.1, 0.5, r));
  } else if (look == ${LOOK.splat}) {
    float an = atan(q.y, q.x) + seed * 6.28;
    float lobes = lumps(vec2(an * 2.6, seed * 50.0));
    float rim = 0.4 + 0.5 * lobes * lobes + 0.08 * sin(an * 2.0);
    float d = r - rim;
    vec2 cell = floor(q * 4.0 + seed * 13.0);
    vec2 bead = fract(q * 4.0 + seed * 13.0) - 0.5 - (vec2(chance(cell), chance(cell + 7.0)) - 0.5) * 0.5;
    d = min(d, max(length(bead) * 0.25 - 0.055 * step(0.7, chance(cell + 3.0)), r - 0.95));
    float s = pr * 1.5;
    a = 1.0 - smoothstep(-s, s, d);
    gloss = 0.3 * smoothstep(0.0, 0.08, -d) * (1.0 - smoothstep(0.08, 0.2, -d)) * step(0.0, q.y - q.x);
  } else {
    // A coin.
    a = 1.0 - smoothstep(-px, px, r - 0.92);
    float rim = smoothstep(0.7 - px, 0.7 + px, r);
    float mark = 1.0 - smoothstep(0.12 - px, 0.12 + px, min(abs(r - 0.36), abs(q.x)) + step(0.62, abs(q.y)));
    rgb = ink * (0.86 + 0.3 * rim + 0.22 * mark);
    gloss = 0.4 * vGlint.x + 0.12;
  }

  vec3 lit = vFill + vKey * turned;
  vec3 mine = vec3(mix(vGlint.z, vGlint.w, light));
  // What is lit gives back what falls on it; what glows gives its own.
  vec3 col = rgb * mix(lit, mine, max(own, light));
  col += (vFill * 0.5 + vKey + vec3(vGlint.z) * own) * gloss;
  a *= vInk.a;
  // What is written into the depth ends where it is seen to end.
  if (uPrinted > 0.5 && a < 0.12) discard;
  gl_FragColor = sane(vec4(col * a, a * (1.0 - light)));
}
`;
