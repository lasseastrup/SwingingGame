/**
 * The hero's shader, in pieces of GLSL (hero/shader.ts puts them into a lit material).
 *
 * `HERO_SURFACE` answers "what is this pixel made of": it reads the vertex's kind and where the
 * pixel is on its part, and fills the struct `S`. Windows, door lines, the mouth, the pupils, paint
 * patterns and tread are drawn here from analytic shapes, so their edges are sharp at any distance
 * and cost no triangles and no textures (the one texture is the sheet of lettering).
 *
 * hero/shader.ts lights it: the diffuse light comes from the world's own lighting (so the car sits
 * in the city), and on top of it lie a base layer and a clear coat that mirror `heroEnv`: a sky, a
 * horizon with a blurred skyline on it, the ground, the sun. In the studio the same surface is lit
 * by the set's lamps instead, which brings its own `heroEnv`.
 */
import { CAR } from '../carModel';
import { ARCH, BELT, GUTTER, WHEEL_Y } from './body';
import { DECAL, decalHeights, decalRects } from './decals';
import { KIND, PART } from './mesh';
import { BONE } from './rig';
import { SHEET_RANGE } from './strokes';

export const glf = (v: number): string => {
  const s = String(Math.round(v * 1e6) / 1e6);
  return /[.e]/.test(s) ? s : `${s}.0`;
};
const f = glf;

const kinds = Object.entries(KIND)
  .map(([k, v]) => `#define K_${k.toUpperCase()} ${v}`)
  .join('\n');

// Which part of the car this program draws (mesh.ts) is in HERO_PART.
const parts = Object.entries(PART)
  .map(([k, v]) => `#define PART_${k.toUpperCase()} ${v}`)
  .join('\n');

const decals = Object.entries(DECAL)
  .map(([k, v]) => `#define D_${k.toUpperCase()} ${v}`)
  .join('\n');

/** The most noises a paint is made of (the galaxy: three clouds of three). */
export const MAX_GRAINS = 9;

/** Uniforms shared by both variants. */
const HERO_UNIFORMS = /* glsl */ `
uniform vec3 uPaint[4];
uniform vec3 uTrim;
uniform vec3 uIris;
uniform int uPattern;
uniform ivec3 uGrains;
uniform vec4 uGrain[${2 * MAX_GRAINS}];
uniform vec4 uFinish;
uniform vec4 uGaze;
uniform vec4 uLidL;
uniform vec4 uLidR;
uniform vec4 uEyeArt;
uniform vec4 uMouth;
uniform vec4 uMouth2;
uniform vec4 uTail;
uniform vec4 uCabin;
uniform vec4 uHose[2];
uniform vec4 uGlove;
uniform vec4 uArm;
uniform vec3 uSleeve[6];
uniform vec2 uKnit;
uniform vec4 uMisc;
uniform float uRoll;
uniform sampler2D uDecals;
`;

const HERO_VARYINGS = /* glsl */ `
varying vec3 vRest;
varying vec3 vRestN;
varying vec4 vTint;
varying vec4 vMat;
varying vec3 vToCam;
varying mat3 vToView;
`;

/** Vertex: what the fragment needs, and distant hands and arms kept from vanishing. */
export const HERO_VERTEX_DECL = /* glsl */ `
attribute vec4 aTint;
attribute vec4 aMat;
uniform vec3 uHandAt[2];
uniform float uPixelAngle;
${HERO_VARYINGS}
`;

export const HERO_VERTEX = /* glsl */ `
{
  #ifdef USE_SKINNING
    mat3 rig = mat3(skinMatrix);
  #else
    mat3 rig = mat3(1.0);
  #endif
  int kind = int(aMat.x + 0.5);
  float scale = length(modelMatrix[0].xyz);
  #ifdef USE_SKINNING
  // Hands and arms never get smaller than a few pixels, however far the line was thrown.
  float bone = skinIndex.x + 0.5;
  bool isHand = bone > ${f(BONE.handL)} && bone < ${f(BONE.armL)};
  if (kind == ${KIND.hose} || isHand) {
    vec3 c = isHand ? uHandAt[bone < ${f(BONE.handR)} ? 0 : 1] : skinMatrix[3].xyz;
    float size = isHand ? 0.2 : length(rig[0]) * ${f(CAR.armRadius)};
    float want = (isHand ? 5.0 : 1.25) * uPixelAngle * distance(cameraPosition, (modelMatrix * vec4(c, 1.0)).xyz) / scale;
    transformed = c + (transformed - c) * max(1.0, want / max(size, 1e-4));
  }
  #endif
  vRest = position;
  vRestN = normal;
  vTint = aTint;
  vMat = aMat;
  vToCam = ((cameraPosition - (modelMatrix * vec4(transformed, 1.0)).xyz) * mat3(modelMatrix)) * rig / (scale * scale);
  vToView = normalMatrix * rig;
}
`;

const LIB = /* glsl */ `
${kinds}
${parts}
${decals}
#define SQ(a) ((a) * (a))

struct Surface {
  vec3 color;     // of the base layer (linear)
  float metal;
  float gloss;    // of the base layer
  float coat;     // clear coat over it
  vec3 glow;      // light of its own
  vec3 inner;     // what is seen through glass (an albedo, lit by the light inside)
  float height;   // metres proud of the clay, for bumps (their slope is taken across the screen)
  vec3 tilt;      // how the height climbs, where that is known exactly (part's frame)
  float ao;
  float soft;     // light that wraps round and through (cloth, rubber, food)
  float flake;
};
Surface S;

float hash1(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float hash1(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
vec3 hash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
// (hash1 at the eight corners of p's cell, four of them at a time. Asked for one by one it is the same noise for
// four times the instructions.)
float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 w = fract(p);
  w = w * w * (3.0 - 2.0 * w);
  vec3 lo = fract(i * 0.1031);
  vec3 hi = fract((i + 1.0) * 0.1031);
  vec4 x = vec4(lo.x, hi.x, lo.x, hi.x);
  vec4 y = vec4(lo.yy, hi.yy);
  vec4 across_ = 2.0 * x + 31.32;
  vec4 level = y * y + 31.32 * (x + y);
  vec4 near_ = level + across_ * lo.z;
  vec4 far_ = level + across_ * hi.z;
  vec4 h = mix(fract((x + y + 2.0 * near_) * (lo.z + near_)), fract((x + y + 2.0 * far_) * (hi.z + far_)), w.z);
  h.xy = mix(h.xy, h.zw, w.y);
  return mix(h.x, h.y, w.x);
}

// Coverage of a shape from its signed distance, one pixel soft. (Only where every pixel comes by, as below.)
float cover(float d) { return clamp(0.5 - d / max(fwidth(d), 1e-6), 0.0, 1.0); }
float coverSoft(float d, float w) { return clamp(0.5 - d / max(fwidth(d), w), 0.0, 1.0); }
// Coverage of a line of width w (thinner than a pixel, it fades rather than breaks up).
float lineOf(float d, float w) {
  float px = max(fwidth(d), 1e-6);
  float half_ = max(w, px) * 0.5;
  return clamp(0.5 - (abs(d) - half_) / px, 0.0, 1.0) * min(1.0, w / px);
}
float smax(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return max(a, b) + h * h * k * 0.25;
}
float box2(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
// The same for three at a time, in x and in y. A shape next to another of its kind, or the same one a step to the
// side (for its slope), is hardly any more work that way, and hardly any more program.
vec3 smax(vec3 a, vec3 b, float k) {
  vec3 h = max(k - abs(a - b), 0.0) / k;
  return max(a, b) + h * h * k * 0.25;
}
vec3 box2(vec3 x, vec3 y, vec3 bx, vec3 by, vec3 r) {
  x = abs(x) - bx + r;
  y = abs(y) - by + r;
  vec3 ox = max(x, 0.0), oy = max(y, 0.0);
  return sqrt(ox * ox + oy * oy) + min(max(x, y), 0.0) - r;
}
mat2 turn(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }

// Metres of the part that a pixel covers. Slopes across the screen are only right outside branches,
// so it is measured first, for every pixel, and what is drawn inside one uses it instead.
float gFoot = 0.001;
// How far the normal turns from one pixel to the next by what is drawn on the metal (radians). The screen's
// own slopes only see every other step of that, and a rail a few pixels wide would glint in crumbs.
float gBend = 0.0;
// How a distance climbs along the surface (part's frame), from how it changes across the screen: dFdx(d) * gR1 +
// dFdy(d) * gR2. The slope of a groove is then its profile's slope times this, with no steps in it.
vec3 gR1, gR2;
// And the other way about: how far a pixel is, to the right and up, in the part's frame.
vec3 gPx, gPy;
void across(vec3 n) {
  gPx = dFdx(vRest);
  gPy = dFdy(vRest);
  gR1 = cross(gPy, n);
  gR2 = cross(n, gPx);
  float det = dot(gPx, gR1);
  float k = abs(det) > 1e-14 ? 1.0 / det : 0.0;
  gR1 *= k;
  gR2 *= k;
}
// The same tests as cover() and lineOf(), given the pixel's width.
float cov(float d, float w) { return clamp(0.5 - d / w, 0.0, 1.0); }
float lin(float d, float w, float px) { return clamp(0.5 - (abs(d) - max(w, px) * 0.5) / px, 0.0, 1.0) * min(1.0, w / px); }
vec4 lin(vec4 d, vec4 w, vec4 px) { return clamp(0.5 - (abs(d) - max(w, px) * 0.5) / px, 0.0, 1.0) * min(vec4(1.0), w / px); }

const vec4 DECALS[${decalRects().length}] = vec4[${decalRects().length}](${decalRects().map((r) => `vec4(${r.map(f).join(', ')})`).join(', ')});
const float DECAL_TALL[${decalRects().length}] = float[${decalRects().length}](${decalHeights().map(f).join(', ')});
// Coverage of a drawing from the sheet; uv in 0..1 over it, which is this many metres high.
float decal(int i, vec2 uv, float metres) {
  if (uv.x < -0.02 || uv.y < -0.05 || uv.x > 1.02 || uv.y > 1.05) return 0.0;
  vec4 r = DECALS[i];
  float texels = gFoot * DECAL_TALL[i] / metres;
  float d = textureLod(uDecals, r.xy + clamp(uv, -0.03, 1.03) * r.zw, log2(max(texels, 1.0))).r - 0.5;
  return clamp(0.5 + d / max(texels * ${f(1 / (2 * SHEET_RANGE))}, 0.02), 0.0, 1.0);
}
`;

const PAINTS = /* glsl */ `
// Leopard and craters: distance to the nearest of a scatter of points, with which one it was.
vec2 cells(vec3 p, out vec3 at) {
  vec3 i = floor(p);
  vec3 w = fract(p);
  vec2 best = vec2(9.0, 0.0);
  at = vec3(0.0);
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 o = vec3(x, y, z);
    vec3 h = hash3(i + o);
    vec3 d = o + 0.15 + 0.7 * h - w;
    float l = dot(d, d);
    if (l < best.x) { best = vec2(l, h.x); at = d; }
  }
  return vec2(sqrt(best.x), best.y);
}

// The car's paint at a point of its body: colour, and how the finish changes with it.
void paintAt(vec3 p, vec3 n, float roof) {
  vec3 base = mix(uPaint[0], uPaint[3], roof);
  S.metal = uFinish.x;
  S.gloss = 0.62;
  S.coat = uFinish.y;
  // (The roof is enamel. Flakes in cream look like sand.)
  S.flake = uFinish.z * (1.0 - roof);
  // Flames and rind run along the body in stripes, and their noise goes by those.
  float stripe = 0.0;
  if (uPattern == 5) stripe = (abs(n.x) > 0.6 ? p.y : p.x) * 9.0;
  else if (uPattern == 7) stripe = atan(p.x, p.y - 0.45) * 3.4;
  vec3 at = uPattern == 5 || uPattern == 7 ? vec3(p.z, stripe, 0.0) : p;
  // All the noise there is in this paint, in three sums (wardrobe.ts, GRAINS). (Every pattern used to fetch its own:
  // two dozen copies of the noise in the program, for the one or two that are ever looked at.)
  vec3 grain = vec3(0.0);
  for (int k = 0; k < uGrains.z; k++) {
    vec4 fine = uGrain[2 * k];
    vec4 from = uGrain[2 * k + 1];
    float much = from.w * vnoise(at * fine.xyz + from.xyz + fine.w * grain.x);
    if (k < uGrains.x) grain.x += much;
    else if (k < uGrains.y) grain.y += much;
    else grain.z += much;
  }
  // And what is lettered on its doors: a number, TAXI, this way up. mark: how wide and how tall, and how high up.
  float ink = 0.0;
  if (abs(n.x) > 0.45 && (uPattern == 4 || uPattern == 6 || uPattern == 9)) {
    vec3 mark = uPattern == 4 ? vec3(0.2, 0.23, 0.6) : uPattern == 6 ? vec3(0.36, 0.115, 0.47) : vec3(0.62, 0.3, 0.58);
    vec2 q = vec2(((uPattern == 4 ? 0.02 : 0.0) - p.z) * sign(p.x), p.y - mark.z);
    ink = decal(uPattern == 4 ? D_FIVE : uPattern == 6 ? D_TAXI : D_THISWAY, q / mark.xy + 0.5, mark.y);
  }
  if (uPattern == 1) {
    // Zebra: bands that lean with the body and fork.
    float a = p.z * 8.5 + p.y * 2.6 * sign(p.z + 0.1) + sin(p.y * 7.0 + p.x * 3.0) * 0.55 + (grain.x - 0.5) * 2.6;
    if (abs(n.y) > 0.7) a += abs(p.x) * 5.0;
    float w = 0.18 + 0.32 * grain.y;
    base = mix(uPaint[0], uPaint[1], coverSoft((abs(fract(a) - 0.5) - w) * 0.11, 0.002));
  } else if (uPattern == 2) {
    // Cow: a few big patches with a wobble in their edges.
    base = mix(uPaint[0], uPaint[1], coverSoft((0.575 - grain.x) * 0.35, 0.002));
  } else if (uPattern == 3 || uPattern == 10) {
    // Two paints of scattered points, and one place where they are looked for.
    bool moon = uPattern == 10;
    float h = 0.0;
    float shade = 1.0;
    float ringD = 0.0;
    for (int k = 0; k < (moon ? 2 : 1); k++) {
      vec2 c = cells(moon ? p * (k == 0 ? 3.3 : 7.5) + 5.0 * float(k) : p * 8.2 + grain.x * 0.5, at);
      if (moon) {
        // Moonrock: craters with rims.
        float x = c.x / (0.26 + 0.18 * c.y);
        float bowl = x < 1.0 ? x * x - 1.0 : 0.0;
        float rim = exp(-SQ((x - 1.0) * 5.0));
        h += (k == 0 ? 0.02 : 0.008) * (bowl * 0.8 + rim * 0.35);
        shade *= 1.0 + 0.16 * bowl + 0.1 * rim;
      } else {
        // Leopard: rosettes, open on one side, a darker coat within.
        float r = 0.33 + 0.1 * c.y;
        float gap = sin(atan(at.y + at.x, at.z) * 2.0 + c.y * 20.0);
        ringD = abs(c.x - r) - 0.085 - 0.05 * gap;
        shade = smoothstep(-0.95, -0.6, gap);
        base = mix(uPaint[0], uPaint[2], (1.0 - smoothstep(r - 0.05, r, c.x)) * 0.75);
      }
    }
    if (moon) {
      base = uPaint[0] * shade * (0.8 + 0.4 * grain.x);
      S.height += h + 0.002 * grain.y;
      S.gloss = 0.05;
    } else base = mix(base, uPaint[1], coverSoft(ringD * 0.12, 0.002) * shade);
  } else if (uPattern == 4) {
    // Racing: two stripes nose to tail.
    float s = abs(abs(p.x) - 0.125) - 0.062;
    float edge = abs(abs(p.x) - 0.125) - 0.074;
    float top = smoothstep(0.1, 0.35, max(n.y, abs(n.z)));
    base = mix(uPaint[0], uPaint[1], cover(s) * top);
    base = mix(base, uPaint[1], lineOf(edge, 0.006) * top);
    // A roundel on each door.
    if (abs(n.x) > 0.6) {
      base = mix(base, uPaint[1], cov(length(vec2(0.02 - p.z, p.y - 0.6)) - 0.165, gFoot));
      base = mix(base, vec3(0.012), ink);
    }
  } else if (uPattern == 5) {
    // Flames licking back from the nose and the front arches.
    float back = (0.92 - p.z) * 0.9;
    float lick = abs(fract(stripe * 0.5 + 0.2) - 0.5) * 2.0;
    float wob = (grain.x - 0.5) * 0.35;
    float reach = 0.32 + 0.75 * pow(lick, 1.6) * (0.55 + 0.45 * sin(floor(stripe * 0.5 + 0.2) * 2.4 + 1.0)) + wob * back;
    float d = back - reach;
    float body = step(p.y, 0.95);
    base = mix(base, uPaint[2], cover(d * 0.4) * body);
    base = mix(base, uPaint[1], coverSoft((d + 0.13) * 0.4, 0.03) * body);
    base = mix(base, vec3(1.0, 0.86, 0.32), coverSoft((d + 0.34) * 0.4, 0.05) * body);
    base = mix(base, vec3(0.9, 0.93, 1.0) * 0.6, lineOf((d - 0.014) * 0.4, 0.004) * body);
  } else if (uPattern == 6) {
    // Taxi: a chequered band along the doors.
    if (abs(n.x) > 0.45) {
      vec2 q = vec2(p.z, p.y - 0.655) / 0.052;
      vec2 e = abs(fract(q * 0.5) - 0.5) - 0.25;
      float ch = e.x * e.y * 4.0;
      float band = abs(p.y - 0.655) - 0.052;
      base = mix(base, mix(vec3(0.012), vec3(0.88), clamp(0.5 + ch / (gFoot / 0.052), 0.0, 1.0)), cov(band, gFoot));
      base = mix(base, vec3(0.012), ink);
    }
  } else if (uPattern == 7) {
    // Watermelon: a striped rind, and the roof cut open: red, white pith, pips.
    float d = abs(fract(stripe + (grain.x - 0.5) * 0.55) - 0.5) - 0.2 - 0.1 * grain.y;
    vec3 rind = mix(uPaint[0], uPaint[1], coverSoft(d * 0.2, 0.012));
    vec2 g = vec2(p.x, p.z + 0.25) * 9.0;
    vec2 id = floor(g);
    vec2 q = fract(g) - 0.5 + (vec2(hash1(id), hash1(id + 7.0)) - 0.5) * 0.45;
    q = turn(hash1(id + 3.0) * 6.28) * q;
    float pip = length(q * vec2(1.0, 0.6)) - 0.1 + q.y * 0.08;
    vec3 flesh = mix(uPaint[2], vec3(0.012, 0.006, 0.004), cover(pip * 0.1) * step(0.45, n.y));
    flesh = mix(vec3(0.62, 0.78, 0.42), flesh, smoothstep(${f(GUTTER)} + 0.012, ${f(GUTTER)} + 0.034, p.y));
    base = mix(rind, flesh, roof);
  } else if (uPattern == 8) {
    // Galaxy: gas, dust lanes, stars that do not move with the light.
    base = mix(uPaint[0], uPaint[1], smoothstep(0.35, 0.75, grain.y));
    base = mix(base, uPaint[2], smoothstep(0.55, 0.8, grain.z) * 0.8);
    float st = 0.0;
    for (int k = 0; k < 2; k++) {
      vec3 g = p * (k == 0 ? 26.0 : 11.0);
      vec3 h = hash3(floor(g) + float(k) * 17.0);
      float d = length(fract(g) - 0.3 - 0.4 * h);
      st += step(k == 0 ? 0.72 : 0.86, h.x) * (1.0 - smoothstep(0.0, k == 0 ? 0.13 : 0.1, d)) * (0.6 + 0.4 * sin(uMisc.x * (2.0 + 5.0 * h.y) + h.z * 40.0));
    }
    S.glow += vec3(0.8, 0.87, 1.0) * st * 1.5 + base * 0.28;
  } else if (uPattern == 9) {
    // Cardboard: flutes showing through, brown tape along the seams.
    float fl = sin((abs(n.x) > 0.6 ? p.z : p.x) * 260.0);
    base *= 0.93 + 0.05 * fl * (1.0 - smoothstep(0.003, 0.012, fwidth(p.x) + fwidth(p.z))) + 0.1 * (grain.x - 0.5);
    float tape = abs(p.x) - 0.05;
    float across = min(abs(p.z - 0.47), abs(p.z + 0.93)) - 0.045;
    float t = max(cover(tape), cover(across));
    base = mix(base, uPaint[1], t * 0.75);
    S.height += t * 0.0012;
    S.coat = 0.35 * t;
    S.gloss = 0.1 + 0.4 * t;
    S.soft = 0.3;
    if (abs(n.x) > 0.6) base = mix(base, vec3(0.05, 0.025, 0.012), 0.85 * ink);
  }
  S.color = base;
}

// What paintAt said, for those who wear paint in some places only: the shell and the lids of the eyes.
Surface paint;
void putOnPaint() {
  S.color = paint.color;
  S.metal = paint.metal;
  S.gloss = paint.gloss;
  S.coat = paint.coat;
  S.flake = paint.flake;
  S.soft = paint.soft;
  S.glow += paint.glow;
  S.height += paint.height;
}
`;

const FACE = /* glsl */ `
float heart(vec2 p) {
  p.x = abs(p.x);
  p.y += 0.55;
  if (p.y + p.x > 1.0) return length(p - vec2(0.25, 0.75)) - 0.3535;
  vec2 a = p - vec2(0.0, 1.0);
  vec2 b = p - 0.5 * max(p.x + p.y, 0.0);
  return sqrt(min(dot(a, a), dot(b, b))) * sign(p.x - p.y);
}
float star5(vec2 p, float r, float rf) {
  const vec2 k1 = vec2(0.809016994, -0.587785252);
  const vec2 k2 = vec2(-0.809016994, -0.587785252);
  p.x = abs(p.x);
  p -= 2.0 * max(dot(k1, p), 0.0) * k1;
  p -= 2.0 * max(dot(k2, p), 0.0) * k2;
  p.x = abs(p.x);
  p.y -= r;
  vec2 ba = rf * vec2(-k1.y, k1.x) - vec2(0, 1);
  float h = clamp(dot(p, ba) / dot(ba, ba), 0.0, r);
  return length(p - ba * h) * sign(p.y * ba.x - p.x * ba.y);
}

// (Their paint is for the whole eye if they show at all: its edges, and theirs, go by the pixels next door.)
bool lidsShow(float side) {
  vec4 lid = side > 0.0 ? uLidL : uLidR;
  return lid.x + lid.y + abs(lid.z) > 0.0;
}

// A headlight that looks back at you. q: over the lens, −1 … 1, x to the car's left.
void eye(vec3 p, float side) {
  vec2 q = p.xy / ${f(CAR.eyeRadius)};
  vec3 v = normalize(vToCam);
  vec4 lid = side > 0.0 ? uLidL : uLidR;
  // The reflector sits behind the glass.
  vec2 deep = q - v.xy / max(v.z, 0.4) * 0.16;
  float r = length(q);
  // Reflector: warm white, fluted near the rim, shaded by the bezel.
  vec3 white = mix(vec3(0.98, 0.95, 0.86), vec3(0.86, 0.77, 0.6), smoothstep(0.5, 1.05, length(deep)));
  white *= 1.0 - 0.22 * smoothstep(-0.1, 1.0, q.y);
  float flute = sin(deep.x * 34.0) * smoothstep(0.5, 0.95, r);
  white *= 1.0 + 0.05 * flute;
  white *= mix(1.0, 0.62, smoothstep(0.82, 1.02, r));
  vec3 col = white;
  float glow = uEyeArt.z;
  // Where it looks: both eyes turn together, and in a little towards each other.
  vec2 c = vec2(uGaze.x * 0.4 - side * uGaze.w, uGaze.y * 0.36);
  float size = uGaze.z;
  vec2 o = (deep - c) * vec2(1.0, 0.92);
  float d = length(o);
  int art = int(uEyeArt.x + 0.5);
  float dark = 0.0;
  if (art == 0) {
    float iris = 0.63 * size;
    float pupil = 0.47 * size;
    // The iris is lit from the far side, like any glass: dark above, bright in a crescent below.
    float low = 1.0 - smoothstep(-0.7, 0.5, o.y / iris);
    vec3 ringC = mix(uIris * 0.28, uIris * 1.5 + 0.06, low * smoothstep(pupil * 0.9, iris, d));
    ringC *= 0.9 + 0.16 * sin(atan(o.y, o.x) * 26.0);
    col = mix(col, ringC, coverSoft(d - iris, 0.03));
    col = mix(col, uIris * 0.05, lineOf(d - iris, 0.055));
    dark = coverSoft(d - pupil, 0.02);
    col = mix(col, vec3(0.006, 0.006, 0.01), dark);
    // Catchlights: they stay put while the eye turns under the glass.
    vec2 g = deep - c * 0.8;
    col = mix(col, vec3(1.0), coverSoft(length((g - vec2(0.15, 0.17) * size) * vec2(1.0, 1.1)) - 0.115 * size, 0.02));
    col = mix(col, vec3(0.8, 0.88, 1.0), 0.85 * coverSoft(length(g + vec2(0.13, 0.16) * size) - 0.05 * size, 0.02));
  } else if (art == 1) {
    float beat = 1.0 + 0.09 * sin(uMisc.x * 7.0);
    float h = heart((deep - c * 0.4 + vec2(0.0, 0.05)) / (1.15 * beat));
    dark = coverSoft(h, 0.03);
    col = mix(col, mix(vec3(0.86, 0.01, 0.05), vec3(1.0, 0.16, 0.2), smoothstep(-0.2, 0.5, deep.y)), dark);
    col = mix(col, vec3(1.0, 0.8, 0.8), coverSoft(length((deep - c * 0.4 - vec2(-0.22, 0.24)) * vec2(1.0, 1.5)) - 0.09, 0.02));
  } else if (art == 2) {
    // Dizzy: a spiral that turns, each eye its own way.
    float a = atan(deep.y, deep.x) * side;
    float s = fract(length(deep) * 2.6 - a / 6.2832 + uMisc.x * 1.1);
    dark = coverSoft((abs(s - 0.5) - 0.2) * 0.4, 0.03) * coverSoft(length(deep) - 0.86, 0.03);
    col = mix(col, vec3(0.02, 0.015, 0.03), dark);
  } else if (art == 3) {
    float s = star5(turn(sin(uMisc.x * 2.4) * 0.2) * deep, 0.72, 0.46);
    dark = coverSoft(s, 0.03);
    col = mix(col, vec3(1.0, 0.56, 0.02), dark);
    col = mix(col, vec3(1.0, 0.86, 0.35), coverSoft(s + 0.17, 0.05));
  }
  float asleep = uEyeArt.y;
  if (asleep > 0.0) {
    // Only a headlight: a bowl of chrome, a bulb in the middle of it, fluted glass in front.
    vec2 b = q - v.xy / max(v.z, 0.4) * 0.34;
    float rb = length(b);
    float bars = abs(fract(q.x * 6.5) - 0.5) * 2.0;
    vec3 bowl = mix(vec3(0.62, 0.65, 0.7), vec3(0.09, 0.1, 0.12), smoothstep(-0.75, 0.7, b.y + 0.25 * sin(rb * 9.0)));
    bowl *= mix(0.72, 1.18, bars) * mix(1.0, 0.5, smoothstep(0.8, 1.02, r));
    float bulb = coverSoft(rb - 0.2, 0.05);
    bowl = mix(bowl, vec3(0.75, 0.72, 0.66), bulb * 0.8);
    bowl *= 1.0 - 0.7 * lineOf(rb - 0.22, 0.05);
    col = mix(col, bowl, asleep);
    dark *= 1.0 - asleep;
    // Lit, it is brightest at the bulb, and every flute has a glint of it.
    float spokes = 0.72 + 0.28 * sin(atan(b.y, b.x) * 17.0 + 2.0 * sin(rb * 7.0));
    float lit = 6.0 * bulb + 2.4 * exp(-rb * rb * 9.0) + (0.5 * spokes * mix(0.55, 1.35, bars) + 0.14) * (1.0 - 0.8 * smoothstep(0.45, 1.0, r));
    glow *= mix(1.0, lit, asleep);
  }
  // Lids of body paint, their edge a soft fold. lid: how far the upper and the lower one are over
  // the glass, their tilt (cross … worried), and the bow of the line where they meet.
  float x = q.x * side;
  float bow = lid.w * (0.42 - q.x * q.x);
  float up = mix(1.25, -0.02 - 0.3 * lid.y, lid.x) + lid.z * x * 0.62 - 0.2 * q.x * q.x * (1.0 - lid.x) + bow * lid.x;
  float low = mix(-1.3, 0.0, lid.y) + 0.34 * (0.55 - q.x * q.x) * lid.y + bow * lid.y;
  float du = up - q.y;
  float dl = q.y - low;
  float open = min(du, dl);
  float shut = coverSoft(open, 0.02);
  // The shadow a lid throws on the glass.
  col *= 1.0 - 0.5 * (1.0 - smoothstep(0.0, 0.24, du)) * step(0.0, du);
  S.color = col;
  S.gloss = 0.5;
  S.coat = 1.0;
  S.glow = mix(col, vec3(0.8), asleep) * glow * (1.0 - 0.9 * dark) * vec3(1.0, 0.9, 0.66);
  Surface keep = S;
  float crease = 0.0, seam = 0.0;
  if (lidsShow(side)) {
    putOnPaint();
    // The fold, and a dark line where the lids meet the glass or each other.
    crease = max(lineOf(open + 0.02, 0.05), lineOf(open + 0.2, 0.03) * 0.35 * step(0.0, -open));
    seam = coverSoft(abs(q.y - up) - 0.045, 0.02) * step(up, low + 0.05);
  }
  if (shut <= 0.0) S = keep;
  else {
    S.color = mix(S.color, S.color * 0.2, max(crease, seam));
    S.color = mix(keep.color, S.color, shut);
    S.glow = mix(keep.glow, S.glow, shut);
    S.gloss = mix(keep.gloss, S.gloss, shut);
    S.metal *= shut;
    S.flake *= shut;
    S.coat = mix(1.0, S.coat, shut);
    // A lid is thickest along its edge and thins out behind it. (By its slope: worked out from pixel to
    // pixel, a lid that only just shows is a row of dots.)
    float k = clamp(-open / 0.22, 0.0, 1.0);
    vec2 rise = du < dl ? vec2(side * lid.z * 0.62 - q.x * (0.4 * (1.0 - lid.x) + 2.0 * lid.w * lid.x), -1.0) : vec2(q.x * (0.68 + 2.0 * lid.w) * lid.y, 1.0);
    S.tilt.xy += rise * (shut * 0.327 * k * (1.0 - k) / ${f(CAR.eyeRadius)});
  }
}

// The mouth: a grille in a chrome lip. How far four points are outside it (metres from its middle), and how high the
// upper lip is over each.
vec4 mouthD(vec4 x, vec4 y, out vec4 top) {
  float w = uMouth.z;
  vec4 uc = clamp(x / w, -1.0, 1.0);
  vec4 bend = uMouth.x * 0.085 * (uc * uc - 0.3) + uMouth.w * 0.045 * uc;
  vec4 arch = sqrt(max(1.0 - uc * uc, 0.0));
  float o = uMouth.y;
  // Shut it is a band of grille; opening, the jaw drops and the top stays nearly where it was.
  vec4 ends = max(arch, mix(0.2, 0.06, o));
  vec4 hUp = (0.03 + 0.02 * o) * mix(sqrt(ends), arch, uMouth2.z);
  vec4 hLow = (0.034 + 0.12 * o) * mix(pow(ends, vec4(0.7)), arch, uMouth2.z);
  vec4 half_ = (hUp + hLow) * 0.5;
  vec4 slope = uMouth.x * 0.17 * uc / w;
  // Its corners are round, with the lips meeting in them. (Leaning like the rest: a smile has no steps in it.)
  vec4 dx = max(abs(x) - w + half_, 0.0);
  vec4 dy = y - bend - (hUp - hLow) * 0.5;
  vec4 d = (sqrt(dx * dx + dy * dy) - half_) / sqrt(1.0 + slope * slope);
  // An O: a proper round one, whistling size to yawning size.
  vec2 e = vec2(w * 0.66, 0.022 + 0.092 * o);
  vec4 qx = (x - uMouth.w * 0.03) / e.x;
  vec4 qy = (y + 0.012) / e.y;
  vec4 k0 = sqrt(qx * qx + qy * qy);
  vec4 round_ = k0 * (k0 - 1.0) / max(sqrt(qx * qx / (e.x * e.x) + qy * qy / (e.y * e.y)), 1e-3);
  top = mix(bend + hUp, vec4(e.y - 0.012), uMouth2.z);
  return mix(d, round_, uMouth2.z);
}

void mouth(vec3 p, vec3 n) {
  vec2 q = vec2(p.x, p.y - ${f(CAR.mouth.y)});
  if (abs(q.x) > 0.42 || abs(q.y) > 0.2 || n.z < 0.25) return;
  vec3 v = normalize(vToCam);
  // Here, a step to the side and one up (for the slope of its lip), and a hand deep behind it.
  vec2 back = q - v.xy / max(v.z, 0.45) * 0.05;
  const float e = 0.001;
  vec4 tops;
  vec4 ds = mouthD(vec4(q.x, q.x + e, q.x, back.x), vec4(q.yy, q.y + e, back.y), tops);
  float d = ds.x;
  float top = tops.x;
  float lip = 0.017;
  // A soft dent round the lip.
  S.color *= 1.0 - 0.3 * (1.0 - smoothstep(0.012, 0.045, d)) * step(0.0, d);
  if (d < 0.0) {
    float o = uMouth.y;
    vec3 col = mix(vec3(0.16, 0.012, 0.018), vec3(0.028, 0.003, 0.006), 1.0 - smoothstep(-0.07, -0.01, ds.w));
    // Tongue.
    float tongue = length((back - vec2(uMouth.w * 0.03, top - 0.075 - 0.098 * o)) * vec2(0.62, 1.0)) - 0.062 * (0.35 + 0.65 * o);
    float tg = cov(tongue, max(gFoot, 0.004)) * smoothstep(0.15, 0.4, o) * uMouth2.y;
    vec3 tc = mix(vec3(0.86, 0.1, 0.13), vec3(0.6, 0.03, 0.06), (1.0 - smoothstep(0.0, 0.012, abs(back.x - uMouth.w * 0.03))) * 0.7);
    col = mix(col, tc, tg);
    // The grille: a row of upright teeth hanging from the upper lip.
    float len = 0.052 + 0.012 * o;
    float pitch = uMouth.z / 4.5;
    float cell = fract(q.x / pitch + 0.5) - 0.5;
    vec2 t = vec2(cell * pitch, q.y - top + 0.004 + len * 0.5);
    vec3 teeth = box2(vec3(t.x, t.x + e, t.x), vec3(t.yy, t.y + e), vec3(pitch * 0.455), vec3(len * 0.5 + 0.012), vec3(0.014));
    float tooth = teeth.x;
    float tk = cov(tooth, max(gFoot, 0.0015)) * uMouth2.x;
    S.color = mix(col, vec3(0.93, 0.91, 0.84) * (1.0 - 0.35 * smoothstep(0.2, 0.5, abs(cell)) - 0.25 * smoothstep(-0.012, 0.01, q.y - top + 0.03)), tk);
    S.metal = 0.0;
    S.gloss = mix(0.45, 0.75, tk);
    S.coat = mix(0.25 * tg, 0.8, tk);
    S.flake = 0.0;
    // (Somebody left the light on in there too.)
    S.glow = S.color * vec3(1.0, 0.86, 0.6) * uMisc.w * 0.3;
    S.ao *= mix(0.55, 0.9, tk);
    // (Pillowed. The slope of its edge is known; stepped from pixel to pixel it would crumble.)
    S.tilt -= vec3((teeth.yz - tooth) / e, 0.0) * (0.8 * tk * smoothstep(-0.014, -0.002, tooth) * (1.0 - smoothstep(0.002, 0.006, gFoot)));
  }
  if (abs(d) - lip < 2.0 * gFoot) {
    // A round rail: its slope from the distance's own. And as soft at its edge as a pixel is wide that way.
    vec2 g = (ds.yz - d) / e;
    float lipK = cov(abs(d) - lip, max(abs(dot(g, gPx.xy)) + abs(dot(g, gPy.xy)), 1e-6));
    float x = clamp(d / lip, -1.0, 1.0);
    S.color = mix(S.color, vec3(0.9, 0.91, 0.93), lipK);
    S.metal = mix(S.metal, 1.0, lipK);
    S.gloss = mix(S.gloss, 0.93, lipK);
    S.coat *= 1.0 - lipK;
    S.flake *= 1.0 - lipK;
    S.glow *= 1.0 - lipK;
    if (lipK > 0.0) S.tilt = vec3(g, 0.0) * clamp(-x / sqrt(max(1.0 - x * x, 0.06)), -3.0, 3.0) * lipK;
    // Within a pixel its rim turns right away from us.
    gBend = max(gBend, 2.4 * lipK * (1.0 - lipK) + 92.0 * gFoot * lipK);
    S.ao = mix(S.ao, 1.0, lipK * 0.6);
  }
}

// A tail lamp: it has moods too, since it is what the player looks at.
void tailLamp(vec3 p, float side) {
  vec2 q = vec2(p.x - side * ${f(CAR.tail.x)}, p.y - ${f(CAR.tail.y)}) / ${f(CAR.tail.r)};
  float r = length(q);
  // Red glass, with a hexagonal weave in it.
  vec2 h = q * 9.0;
  h.x += 0.5 * mod(floor(h.y / 0.866), 2.0);
  float weave = length(vec2(fract(h.x) - 0.5, (fract(h.y / 0.866) - 0.5) * 0.866));
  vec3 red = mix(vec3(0.62, 0.012, 0.016), vec3(0.24, 0.0, 0.006), smoothstep(0.2, 1.0, r));
  red *= 1.0 + 0.22 * (1.0 - smoothstep(0.1, 0.45, weave));
  // The lamp itself: a shape in light. x mirrors, so a pair makes a face.
  int art = int(uTail.y + 0.5);
  float x = q.x * side;
  float d;
  if (art == 1) d = heart(q / 1.15) * 1.15;
  else if (art == 2) {
    float s = fract(r * 2.4 - atan(q.y, q.x) * side / 6.2832 - uMisc.x);
    d = max(abs(s - 0.5) * 0.4 - 0.09, r - 0.8);
  } else if (art == 3) d = star5(q, 0.75, 0.46);
  else {
    // A round lamp with an upper lid (tilt: cross or worried) and a lower one (a smile).
    d = abs(r - 0.52) - 0.24;
    float up = q.y - (mix(1.0, -0.62, uTail.w) + uTail.z * x * 0.7);
    d = smax(d, up, 0.1);
    float low = (mix(-1.0, 0.3, uCabin.w) + 0.55 * (0.4 - x * x) * uCabin.w) - q.y;
    d = smax(d, low, 0.1);
  }
  float on = coverSoft(d, 0.05);
  float halo = exp(-max(d, 0.0) * 5.0);
  S.color = red;
  S.gloss = 0.6;
  S.coat = 1.0;
  S.glow = (vec3(1.0, 0.085, 0.04) * on + vec3(0.6, 0.012, 0.01) * halo * 0.35) * uTail.x;
  S.glow += vec3(1.0, 0.5, 0.35) * on * smoothstep(1.2, 3.0, uTail.x) * 0.9;
  // The reversing lamp, a little white eye in the middle.
  S.color = mix(S.color, vec3(0.85, 0.82, 0.78), coverSoft(r - 0.17, 0.05) * (art == 0 ? 0.65 : 0.0));
}
`;

const SHELL = /* glsl */ `
float frontZ(float y) { return 0.5 - 0.66 * (y - 0.86); }
float rearZ(float y) { return -0.955 + 0.36 * (y - 0.86); }

// How far a point is outside the windows: the sides' one long opening (as seen from there), the windscreen, the one
// at the back.
vec3 windows(vec3 p) {
  vec2 w = mix(vec2(0.535, 0.462), vec2(0.432, 0.402), clamp((p.y - vec2(0.9, 0.93)) / vec2(0.35, 0.3), 0.0, 1.0));
  float ends = smax((p.z - frontZ(p.y) + 0.118) * 0.835, (rearZ(p.y) + 0.14 - p.z) * 0.94, 0.05);
  vec3 sills = vec3(0.915, 0.9 + 0.05 * p.x * p.x, 0.94);
  return smax(vec3(ends, abs(p.x) - w), smax(p.y - vec3(1.232, 1.236, 1.232), sills - p.y, 0.05), 0.1);
}

// A seat's outline from ahead: back, neck and headrest.
float seatD(vec2 q) {
  vec3 d = box2(vec3(abs(q.x) - 0.235), q.y - vec3(0.83, 1.142, 1.09), vec3(0.175, 0.088, 0.045), vec3(0.25, 0.05, 0.03), vec3(0.09, 0.04, 0.004));
  return min(d.x, min(d.y, d.z));
}

// Two things in the cabin, by a ray that leaves it after far: their colour and how much of the pixel they fill.
// The wheel leans toward whoever is not sitting there.
vec4 wheelSeen(vec3 p, vec3 v, float far, float px) {
  const vec3 axle = vec3(0.0, 0.34, -0.94);
  const vec3 upward = vec3(0.0, 0.94, 0.34);
  vec3 c0 = vec3(0.235, 0.93, 0.2);
  float on = dot(axle, v);
  float s = dot(axle, c0 - p) / (abs(on) < 1e-3 ? 1e-3 : on);
  vec3 q = p + v * s - c0;
  vec2 b = vec2(q.x, dot(q, upward));
  float d = min(abs(length(b) - 0.13) - 0.013, max(abs(b.y) - 0.011, abs(b.x) - 0.13));
  d = min(d, length(b) - 0.035);
  float c = s > 0.0 && s < far + 0.03 ? clamp(0.5 - d / px, 0.0, 1.0) * smoothstep(0.06, 0.16, abs(on)) : 0.0;
  // Edge on it is a bar.
  float at = (c0.x - p.x) / (abs(v.x) < 1e-3 ? 1e-3 : v.x);
  if (at > 0.0 && at < far) {
    q = p + v * at - c0;
    c = max(c, clamp(0.5 - max(abs(dot(q, axle)) - 0.013, abs(dot(q, upward)) - 0.143) / px, 0.0, 1.0));
  }
  return vec4(vec3(0.02), c);
}

// The dog nods, and faces whoever looks.
vec4 dogSeen(vec3 p, vec3 v, float far) {
  vec2 to = v.xz / max(length(v.xz), 1e-3);
  float s = dot(vec2(-0.17, -0.74) - p.xz, to) / max(length(v.xz), 1e-3);
  if (s <= 0.0 || s > far + 0.03) return vec4(0.0);
  vec3 q = p + v * s;
  vec2 b = vec2(dot(q.xz - vec2(-0.17, -0.74), vec2(to.y, -to.x)), q.y - 0.955);
  vec2 hd = turn(uCabin.z * 0.22) * (b - vec2(0.0, 0.05)) - vec2(0.0, 0.03 + 0.012 * uCabin.z);
  float body = length(b * vec2(0.9, 0.8) + vec2(0.0, 0.015)) - 0.052;
  float head = length(hd * vec2(0.9, 1.05)) - 0.046;
  vec2 e = vec2(abs(hd.x) - 0.05, hd.y + 0.012 + 0.3 * abs(hd.x));
  float ear = length(e * vec2(1.5, 0.72)) - 0.023;
  float collar = max(abs(b.y - 0.034) - 0.007, abs(b.x) - 0.04);
  float earK = clamp(0.5 - ear / 0.003, 0.0, 1.0);
  float c = max(clamp(0.5 - body / 0.003, 0.0, 1.0), max(clamp(0.5 - head / 0.003, 0.0, 1.0), earK));
  vec3 fur = vec3(0.72, 0.36, 0.11) * (0.75 + 5.0 * clamp(b.x + b.y, -0.05, 0.08));
  fur = mix(fur, vec3(0.8, 0.02, 0.03), clamp(0.5 - collar / 0.003, 0.0, 1.0));
  return vec4(mix(fur, vec3(0.16, 0.06, 0.02), earK) * 1.7, c);
}

// The cabin seen through a window: seats, wheel, a nodding dog, and daylight out of the far side.
// p on the glass, v into the car. Returns an albedo; through is how much sky comes in at the far end.
// (Each thing is drawn flat, but has something to show from the side window too, where a card would be a
// hair of dots.)
vec3 insideCabin(vec3 p, vec3 v, out float through) {
  through = 0.0;
  vec3 lo = vec3(-0.53, 0.55, rearZ(1.05) + 0.02);
  vec3 hi = vec3(0.53, 1.325, frontZ(1.05) - 0.01);
  vec3 iv = vec3(1.0) / (abs(v) + 1e-4) * vec3(v.x < 0.0 ? -1.0 : 1.0, v.y < 0.0 ? -1.0 : 1.0, v.z < 0.0 ? -1.0 : 1.0);
  vec3 t = max((lo - p) * iv, (hi - p) * iv);
  float far = min(t.x, min(t.y, t.z));
  vec3 h = p + v * far;
  vec3 col;
  if (t.y <= min(t.x, t.z)) col = v.y > 0.0 ? vec3(0.5, 0.44, 0.34) : vec3(0.05, 0.035, 0.03);
  else {
    vec3 panes = windows(h);
    float g = t.x < t.z ? panes.x : v.z > 0.0 ? panes.y : panes.z;
    through = clamp(0.5 - g / 0.012, 0.0, 1.0);
    col = h.y < 0.9 ? vec3(0.17, 0.05, 0.045) : vec3(0.3, 0.26, 0.2);
  }
  float px = max(0.004, 1.5 * gFoot);
  float vz = abs(v.z) < 1e-3 ? 1e-3 : v.z;
  // Far things first: the wheel, the seats, the dog on the parcel shelf; or the other way about. (Which of the two
  // is asked of what comes out. A loop that did the three in turn had all three of them written out three times.)
  vec4 wheel = wheelSeen(p, v, far, px);
  vec4 dog = dogSeen(p, v, far);
  vec4 first = v.z > 0.0 ? wheel : dog;
  vec4 last = v.z > 0.0 ? dog : wheel;
  col = mix(col, first.rgb, first.a);
  through *= 1.0 - first.a;
  // The seats: their flanks, the far one first, as thick as a cushion and leaning back; then the backs.
  for (int i = 0; i < 3; i++) {
    bool back = i == 2;
    float mid = (i == 0) == (v.x > 0.0) ? 0.235 : -0.235;
    float s = back ? (-0.24 - p.z) / vz : (mid - p.x) / (abs(v.x) < 1e-3 ? 1e-3 : v.x);
    if (s <= 0.0 || s > far + (back ? 0.03 : 0.0)) continue;
    vec3 q = p + v * s;
    float d = seatD(back ? q.xy : vec2(mid, q.y));
    vec3 seat = uTrim * 0.75 + 0.02;
    float c;
    if (back) {
      // (All but edge on, a flat thing is a hair.)
      c = clamp(0.5 - d / px, 0.0, 1.0) * smoothstep(0.03, 0.12, abs(v.z));
      seat *= 0.82 + 0.18 * (1.0 - smoothstep(0.05, 0.35, abs(fract((abs(q.x) - 0.235) * 22.0) - 0.5)));
      seat *= 0.35 + 1.1 * smoothstep(0.75, 1.2, q.y);
      seat = mix(seat, uPaint[3] * 0.55, clamp(1.0 - abs(d + 0.016) / 0.005, 0.0, 1.0) * 0.8);
    } else {
      d = max(d, abs(q.z + 0.24 + 0.16 * (q.y - 0.85)) - 0.062 + 0.03 * smoothstep(1.03, 1.1, q.y));
      c = clamp(0.5 - d / px, 0.0, 1.0);
      seat *= 0.22 + 0.7 * smoothstep(0.75, 1.2, q.y);
      seat = mix(seat, uPaint[3] * 0.5, clamp(1.0 - abs(d + 0.014) / 0.005, 0.0, 1.0) * 0.6 * (1.0 - smoothstep(0.004, 0.008, px)));
    }
    col = mix(col, seat, c);
    through *= 1.0 - c;
  }
  col = mix(col, last.rgb, last.a);
  through *= 1.0 - last.a;
  return col;
}

// What the press left in the sides (z, y) and in the roof (x, z) (m), at three points at once.
vec3 pressedSide(vec3 z, vec3 y) {
  vec3 sw = y - 0.662 - 0.02 * z;
  vec3 swage = 0.0055 * smoothstep(-0.075, 0.0, sw) * (1.0 - smoothstep(0.0, 0.03, sw)) * (1.0 - smoothstep(0.55, 0.98, abs(z)));
  return swage - 0.007 * (1.0 - smoothstep(-0.035, 0.03, box2(z + 0.25, y - 0.79, vec3(0.062), vec3(0.034), vec3(0.034))));
}
vec3 pressedRoof(vec3 x, vec3 z) {
  vec3 r = min(abs(abs(x) - 0.13), abs(abs(x) - 0.27)) - 0.016;
  return 0.004 * (1.0 - smoothstep(-0.014, 0.018, smax(r, abs(z + 0.27) - 0.36, 0.03)));
}
// The slope into a panel gap, a finger's breadth either side of it.
vec4 groove_(vec4 d) {
  vec4 x = d / 0.0075;
  return 1.1 * x * exp(-x * x);
}

void chromeOver(float k, float gloss) {
  S.color = mix(S.color, vec3(0.9, 0.91, 0.93), k);
  S.metal = mix(S.metal, 1.0, k);
  S.gloss = mix(S.gloss, gloss, k);
  S.coat *= 1.0 - k;
  S.flake *= 1.0 - k;
  S.glow *= 1.0 - k;
}
// How much of a pixel is roof: all that is above the gutter.
float overGutter(float y) { return cov(${f(GUTTER)} - y, max(fwidth(y), 1e-6)); }

void shell(vec3 p, vec3 n) {
  float ax = abs(p.x);
  // Every distance first, for every pixel: slopes across the screen are only right outside branches.
  // (Round where the two panes' distances meet on the pillar: a ridge would have no slope to go by.)
  vec3 panes = windows(p);
  float opening = panes.x;
  float post = 0.02 - sqrt((p.z + 0.36) * (p.z + 0.36) + 0.00003);
  panes.x = max(opening, post);
  float hub = length(vec2(p.y - ${f(WHEEL_Y)}, abs(p.z) - ${f(CAR.wheelZ)}));
  float door = min(box2(vec2(p.z - 0.03, p.y - 0.6), vec2(0.4, 0.32), 0.12), max(opening - 0.034, -0.372 - p.z));
  door = smax(door, ${f(ARCH + 0.045)} - hub, 0.03);
  float flap = length(vec2(p.z + 0.7, p.y - 0.785)) - 0.058;
  float bonnet = smax(ax - (0.405 - 0.12 * smoothstep(0.6, 1.1, p.z)), p.z - 1.055 + 0.35 * p.x * p.x, 0.12);
  float boot = box2(vec2(p.x, p.y - 0.8), vec2(mix(0.318, 0.462, smoothstep(0.76, 0.93, p.y)) - 0.05 * smoothstep(0.95, 1.25, p.y), 0.4), 0.12);
  // The gaps round what opens: door, flap, bonnet, boot.
  vec4 gaps = vec4(door, flap, bonnet, boot);
  vec3 panesX = dFdx(panes), panesY = dFdy(panes);
  vec4 gapsX = dFdx(gaps), gapsY = dFdy(gaps);
  vec3 wPanes = max(abs(panesX) + abs(panesY), 1e-6);
  vec4 wGaps = max(abs(gapsX) + abs(gapsY), 1e-6);
  float wy = max(fwidth(p.y), 1e-6);
  // They are measured from the side, from above, from behind. Where the metal turns away from there they climb
  // slower than it runs, and a gap would gape: what counts is the way along the metal.
  vec4 lean = clamp(sqrt(gapsX * gapsX * dot(gR1, gR1) + 2.0 * gapsX * gapsY * dot(gR1, gR2) + gapsY * gapsY * dot(gR2, gR2)), 0.22, 1.0);
  float near_ = 1.0 - smoothstep(0.0016, 0.006, gFoot);
  float roof = overGutter(p.y);

  // Under the car.
  if (p.y < 0.262 && n.y < -0.35) {
    S.color = vec3(0.045, 0.047, 0.052);
    S.metal = 0.25;
    S.gloss = 0.38;
    float rib = abs(fract(p.z * 5.5) - 0.5) - 0.32;
    S.height = 0.012 * (1.0 - smoothstep(-0.05, 0.05, rib)) * step(0.3, p.x) * step(p.x, 0.55) * step(abs(p.z), 0.34);
    float t = decal(D_BELLY, -vec2(p.x - 0.03, p.z + 0.36) / vec2(0.62, 0.334) + 0.5, 0.334);
    S.color = mix(S.color, vec3(0.9, 0.82, 0.6), t * 0.9);
    S.metal *= 1.0 - t;
    return;
  }
  // Inside the arches.
  // (Nose and tail tuck under far enough to be as near to the axles there: but they look away from them.)
  bool tucked = ax < 0.45 && dot(n.yz, vec2(p.y - ${f(WHEEL_Y)}, p.z - sign(p.z) * ${f(CAR.wheelZ)})) > 0.5 * hub;
  if (ax > 0.33 && !tucked && (hub < ${f(ARCH - 0.012)} || (hub < ${f(ARCH + 0.008)} && (ax < 0.5 || abs(n.x) < 0.7)))) {
    S.color = vec3(0.012);
    S.gloss = 0.12;
    return;
  }
  putOnPaint();

  // --- Glass ---
  // (Whichever window is nearest: asking only which way the wall faces would leave a ragged seam.)
  float gFront = panes.y + (n.z > 0.2 ? 0.0 : 9.0);
  float gRear = panes.z + (n.z < -0.2 ? 0.0 : 9.0);
  float g = min(min(gFront, gRear), panes.x + (abs(n.x) > 0.3 ? 0.0 : 9.0));
  if (p.y > 0.86 && g < 0.08) {
    bool front = g == gFront;
    bool back = g == gRear;
    bool sides = !front && !back;
    vec3 which = front ? vec3(0.0, 1.0, 0.0) : back ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
    float w = dot(wPanes, which);
    float open = sides && p.z > -0.36 ? (p.x > 0.0 ? uCabin.x : uCabin.y) : 0.0;
    // (The post between the two panes is all rubber: a hair of paint or chrome in it would be a dotted line.)
    float rubber = sides && post > opening ? 1.0 : 0.0;
    float seal = max(cov(g - 0.017, w), rubber);
    chromeOver(lin(g - 0.0215, 0.009, w) * (1.0 - rubber), 0.9);
    S.color = mix(S.color, vec3(0.013), seal);
    S.metal *= 1.0 - seal;
    S.coat *= 1.0 - 0.75 * seal;
    S.flake *= 1.0 - seal;
    S.glow *= 1.0 - seal;
    // The rubber stands proud in a round bead, and the glass lies in it.
    S.tilt -= (dot(panesX, which) * gR1 + dot(panesY, which) * gR2) * (0.75 * sin(clamp((g - 0.004) / 0.021, 0.0, 1.0) * 6.2832) * near_);
    gBend = 180.0 * gFoot * smoothstep(-0.002, 0.004, g) * (1.0 - smoothstep(0.026, 0.034, g));
    float glass = cov(g, w);
    if (glass > 0.0) {
      float through;
      vec3 seen = insideCabin(p, -normalize(vToCam), through);
      // The pane winds down to let an arm out: above its edge there is no glass.
      float edge = p.y - mix(1.27, 0.93, open);
      float pane = sides ? cov(edge, max(wy, 0.002)) : 1.0;
      float rimK = lin(edge, 0.008, wy) * step(0.01, open);
      if (back) {
        // A sign on a sucker, in the corner.
        vec2 q = vec2(p.x + 0.275, p.y - 1.08);
        float d = (abs(q.x) + abs(q.y)) * 0.7071 - 0.066;
        float sign_ = cov(d, gFoot);
        seen = mix(seen, mix(vec3(0.95, 0.62, 0.03), vec3(0.02), max(decal(D_NOBODY, vec2(-q.x, q.y) / vec2(0.099, 0.075) + 0.5, 0.075), lin(d + 0.009, 0.004, gFoot))) * 1.5, sign_);
        through *= 1.0 - sign_;
      }
      S.inner = seen * glass;
      S.color = mix(S.color, vec3(0.0), glass);
      S.color = mix(S.color, vec3(0.35, 0.6, 0.56), rimK * glass);
      S.glow *= 1.0 - glass;
      S.metal *= 1.0 - glass;
      S.gloss = mix(S.gloss, 0.9, glass);
      S.coat = mix(S.coat, pane, glass);
      S.flake *= 1.0 - glass;
      S.ao = mix(S.ao, 1.0, glass * 0.8);
      gThrough = through * glass;
      gPane = pane;
      gGlass = glass;
      return;
    }
  }

  // --- Panel lines, handles' dimples ---
  float below = 1.0 - roof;
  // (The bonnet has a crease either side of it that faces sideways too: that is not the flank.)
  float onSide = step(0.5, abs(n.x)) * step(0.47, ax) * step(abs(p.z), 0.96) * below;
  float onNose = step(0.35, p.z) * step(-0.2, n.y) * step(ax, 0.47) * step(0.6, p.y) * step(p.y, 0.9) * (1.0 - onSide);
  float onTail = step(p.z, -0.75) * step(n.z, 0.35) * step(0.36, p.y) * step(p.y, 0.918) * (1.0 - onSide);
  vec4 there = vec4(onSide, onSide * step(p.x, 0.0), onNose, onTail);
  vec4 lines = lin(gaps, 0.0075 * lean, wGaps) * there;
  float gap = max(max(lines.x, lines.y), max(lines.z, lines.w));
  S.color *= 1.0 - 0.88 * gap;
  S.coat *= 1.0 - 0.8 * gap;
  S.flake *= 1.0 - gap;
  S.glow *= 1.0 - gap;
  S.metal *= 1.0 - gap;
  // Every gap has rolled edges, and catches a line of light along one of them.
  vec4 roll = near_ * there * groove_(gaps / lean) / lean;
  S.tilt += dot(roll, gapsX) * gR1 + dot(roll, gapsY) * gR2;
  // The swage along the flank, and a dimple behind the door's handle.
  float press = 1.0 - smoothstep(0.01, 0.03, gFoot);
  if (onSide > 0.0 && press > 0.0) {
    const float e = 0.003;
    vec3 h = pressedSide(vec3(p.zz, p.z + e), vec3(p.y, p.y + e, p.y));
    S.tilt += vec3(0.0, h.y - h.x, h.z - h.x) / e * press;
  }
  // Two rows of louvres in the bonnet.
  if (p.z > 0.35 && p.z < 0.75 && n.y > 0.5 && p.y < 0.9) {
    vec2 q = vec2(ax - 0.2, p.z - 0.6);
    float lv = abs(fract(q.y / 0.042) - 0.5) - 0.2;
    float in_ = 1.0 - smoothstep(-0.002, 0.002, box2(q, vec2(0.06, 0.084), 0.012));
    S.height += 0.006 * (1.0 - smoothstep(-0.2, 0.2, lv)) * in_;
    S.color *= 1.0 - 0.6 * in_ * (1.0 - smoothstep(-0.1, 0.02, lv));
  }
  // Pressed ribs along the roof.
  if (roof > 0.5 && n.y > 0.6) {
    const float e = 0.003;
    vec3 h = pressedRoof(vec3(p.x, p.x + e, p.x), vec3(p.zz, p.z + e));
    S.tilt += vec3(h.y - h.x, 0.0, h.z - h.x) / e * press;
  }
  // Belt rail in chrome, from the windscreen round the back.
  if (p.y < 0.93 && p.z < 0.5) {
    float rail = p.y - ${f(BELT + 0.012)};
    float on = smoothstep(0.3, 0.6, length(n.xz));
    chromeOver(lin(rail, 0.012, wy) * on, 0.9);
    // (A half round, on edge.)
    S.tilt += vec3(0.0, -1.5 * clamp(rail / 0.006, -1.0, 1.0) * lin(rail, 0.012, wy) * on * near_, 0.0);
    gBend = max(gBend, 200.0 * gFoot * on * (1.0 - smoothstep(0.007, 0.014, abs(rail))));
  }
  if (p.z > 0.8 && n.z > 0.2) {
    mouth(p, n);
    // Badge: a hand in a ring, over the mouth.
    vec2 q = vec2(p.x, p.y - ${f(CAR.badge.y)});
    float c = length(q) - ${f(CAR.badge.r)};
    if (c < max(0.01, gFoot)) {
      float disc = cov(c, gFoot);
      float rim = cov(abs(c + 0.006) - 0.006, gFoot);
      // The hand on it, and how that climbs: the drawing itself, and then a step to each of its four sides.
      float hand = 0.0;
      vec2 up = vec2(0.0);
      for (int k = 0; k < 5; k++) {
        vec2 way = k == 0 ? vec2(0.0) : k < 3 ? vec2(float(k) * 2.0 - 3.0, 0.0) : vec2(0.0, float(k) * 2.0 - 7.0);
        float ink = decal(D_HAND, vec2(-q.x, q.y) / ${f(CAR.badge.r * 1.45)} + 0.5 + 0.02 * way, ${f(CAR.badge.r * 1.45)});
        if (k == 0) hand = ink;
        up += ink * vec2(-way.x, way.y);
      }
      float m_ = max(rim, hand);
      S.color = mix(S.color, mix(uTrim, vec3(0.93, 0.94, 0.95), m_), disc);
      S.metal = mix(S.metal, m_, disc);
      S.gloss = mix(S.gloss, 0.92, disc);
      S.coat = mix(S.coat, 1.0 - m_, disc);
      S.flake *= 1.0 - disc;
      S.glow *= 1.0 - disc;
      // Struck like a coin: a rounded rim, and the hand standing up from the enamel.
      float close = (1.0 - smoothstep(0.001, 0.0024, gFoot)) * disc;
      S.tilt += vec3(q / max(length(q), 1e-4) * (-1.3 * sin(clamp((c + 0.012) / 0.012, 0.0, 1.0) * 3.14159 - 1.5708) * step(-0.013, c)) + up * 0.55, 0.0) * close;
      gBend = max(gBend, max(2.0 * disc * (1.0 - disc), 260.0 * gFoot * rim) + 1.6 * hand * (1.0 - hand));
    }
  }
}
`;

const REST = /* glsl */ `
// How much is seen of a pattern that goes round with a wheel, each piece half_ to either side of a whole
// number of x: by a pixel w wide or, which comes to the same, for as long as it takes w to go by.
float passing(float x, float half_, float w) {
  vec2 e = vec2(x + 0.5 * w, x - 0.5 * w);
  vec2 whole = floor(e + 0.5);
  vec2 sum = 2.0 * half_ * whole + clamp(e - whole, -half_, half_);
  return clamp((sum.x - sum.y) / w, 0.0, 1.0);
}

void tyre(vec3 p) {
  float r = length(p.yz);
  float a = atan(p.y, p.z);
  S.color = vec3(0.022, 0.022, 0.026);
  S.gloss = 0.28;
  S.soft = 0.15;
  // Tread: chevrons cut into the running face.
  float face = smoothstep(${f(CAR.wheelRadius - 0.03)}, ${f(CAR.wheelRadius - 0.012)}, r);
  float cut = passing(a / 6.28318 * 26.0 + abs(p.x) * 5.0 - 0.5, 0.1375, max(12.5 * gFoot, 4.138 * uRoll)) * step(0.035, abs(p.x));
  float centre = abs(abs(p.x) - 0.035) - 0.006;
  float groove = max(cut, coverSoft(centre, 0.003)) * face;
  S.color *= 1.0 - 0.75 * groove;
  S.height -= 0.012 * groove;
  // A white wall.
  float white = coverSoft(abs(r - 0.262) - 0.0125, 0.002) * step(0.05, p.x) * uMisc.y;
  S.color = mix(S.color, vec3(0.8, 0.77, 0.68), white);
  S.height += 0.003 * coverSoft(abs(r - 0.292) - 0.004, 0.003);
}

void disc(vec3 p, int which) {
  float r = length(p.yz);
  float a = atan(p.y, p.z);
  // At speed all that goes round runs together: what has no order in it into what it is on average.
  float smear = smoothstep(0.12, 0.9, uRoll);
  if (which == 0) {
    // Painted steel with round holes: each as long, on the way round, as its chord there.
    float k = a / 6.28318 * 9.0;
    vec2 q = vec2((fract(k) - 0.5) * 6.28318 / 9.0 * r, r - 0.142);
    float hole = length(q * vec2(1.0, 1.05)) - 0.0205;
    float pitch = 0.69813 * max(r, 0.02);
    float chord = sqrt(max(0.0205 * 0.0205 - 1.1025 * q.y * q.y, 0.0));
    float c = passing(k - 0.5, chord / pitch, max(gFoot / pitch, 1.4324 * uRoll)) * cov(1.05 * abs(q.y) - 0.0205, gFoot);
    S.color = mix(S.color, vec3(0.012), c);
    S.gloss = mix(S.gloss, 0.1, c);
    S.coat = 0.8 * (1.0 - c);
    S.height -= 0.008 * coverSoft(hole, 0.008) * (1.0 - smear);
  } else if (which == 1) {
    // Cheese: eyes in it.
    vec2 g = turn(0.4) * p.yz * 11.5 + 0.37;
    vec2 id = floor(g);
    float h = hash1(id + 3.0);
    float big = 0.09 + 0.3 * h * h;
    vec2 off = (vec2(hash1(id + 17.0), hash1(id + 29.0)) - 0.5) * 2.0 * (0.47 - big);
    float hole = (length(fract(g) - 0.5 - off) - big) / 11.5;
    float in_ = step(0.18, h) * step(r, 0.262);
    S.color *= 1.0 - 0.42 * mix(coverSoft(hole, 0.002) * in_, 0.24 * step(r, 0.262), smear);
    S.height -= 0.012 * coverSoft(hole, 0.008) * in_ * (1.0 - smear);
    S.soft = 0.5;
  } else if (which == 2) {
    // Doughnut icing: hundreds and thousands.
    vec2 uv = vec2(a / 6.28318 * 34.0, r * 34.0);
    vec2 id = floor(uv);
    vec2 q = fract(uv) - 0.5 + (vec2(hash1(id), hash1(id + 5.0)) - 0.5) * 0.4;
    q = turn(hash1(id + 9.0) * 3.14) * q;
    float d = length(vec2(max(abs(q.x) - 0.22, 0.0), q.y)) - 0.12;
    float c = coverSoft(d / 34.0, 0.001) * step(0.35, hash1(id + 2.0));
    vec3 bright = 0.5 + 0.5 * cos(6.28318 * (hash1(id + 11.0) + vec3(0.0, 0.33, 0.67)));
    S.color = mix(S.color, mix(bright, vec3(0.55), smear), mix(c, 0.22, smear));
    S.height += 0.004 * c * (1.0 - smear);
    S.soft = 0.35;
    S.coat = 0.6;
  } else if (which == 3 || which == 4) {
    // Cookie, dough: crumb. Wood: its grain.
    bool wood = which == 4;
    float n = mix(vnoise(p * (wood ? vec3(30.0, 90.0, 90.0) : vec3(60.0))), 0.5, smear);
    S.color *= wood ? 0.75 + 0.4 * n : 0.8 + 0.35 * n;
    S.height += (wood ? 0.0015 : 0.003) * n;
    S.soft = wood ? 0.0 : 0.3;
  } else if (which == 5) {
    // Watermelon, sliced: pips in two rings.
    S.color = mix(vec3(0.82, 0.06, 0.06), vec3(0.85, 0.88, 0.68), smoothstep(0.225, 0.25, r));
    S.color = mix(S.color, vec3(0.05, 0.22, 0.03), smoothstep(0.268, 0.274, r));
    for (int k = 0; k < 2; k++) {
      float n = k == 0 ? 11.0 : 7.0;
      float u = a / 6.28318 * n + float(k) * 0.4;
      float pitch = 6.28318 / n * max(r, 0.02);
      float dr = r - (k == 0 ? 0.175 : 0.105);
      float chord = sqrt(max(0.0145 * 0.0145 - dr * dr, 0.0)) / 1.7;
      S.color = mix(S.color, vec3(0.012), passing(u - 0.5, chord / pitch, max(gFoot / pitch, n / 6.28318 * uRoll)));
    }
    S.coat = 0.5;
    S.soft = 0.4;
  } else if (which == 6) {
    // Vinyl: grooves that catch the light along two rays, and a label.
    S.color = vec3(0.01);
    S.gloss = 0.72;
    S.coat = 0.9;
    S.height += 0.0004 * sin(r * 1900.0) * (1.0 - smoothstep(0.0003, 0.0012, fwidth(r)));
    S.glow += 0.02 * vec3(0.8, 0.9, 1.0) * pow(abs(cos(a + 0.6)), 24.0) * step(0.11, r);
    float label = coverSoft(r - 0.105, 0.001);
    S.color = mix(S.color, uTrim, label);
    S.color = mix(S.color, vec3(0.9, 0.82, 0.6), label * lineOf(r - 0.088, 0.004));
    S.color = mix(S.color, vec3(0.95, 0.9, 0.78), label * mix(decal(D_HAND, p.zy / 0.12 + 0.5, 0.12), 0.4 * (1.0 - smoothstep(0.02, 0.055, r)), smear));
    S.coat *= 1.0 - 0.7 * label;
  }
}

// Knitting: columns of Vs, two leaning strands to a stitch. x: stitches across, y: rows. Returns how
// proud the wool is (0 … 1) and the stitch it belongs to, so that a colour can change with a row.
float knit(vec2 q, out vec2 stitch) {
  float c = floor(q.x);
  float x = abs(q.x - c - 0.5) * 2.0;
  float y = q.y - x * 0.62;
  stitch = vec2(c, floor(y));
  float leg = (x - 0.52) / 0.5;
  float row = (y - stitch.y - 0.5) * 2.0;
  return (1.0 - 0.9 * leg * leg) * (1.0 - 0.72 * row * row);
}

// Stitches: their shape and their shadows, as long as they are big enough to see.
void stitched(float h, float near, float deep) {
  S.height += deep * h * near;
  S.color *= mix(1.0, 0.62 + 0.5 * clamp(h, 0.0, 1.0), near);
}

void glove(vec3 p, vec3 n) {
  int fabric = int(uGlove.x + 0.5);
  S.soft = 0.55;
  S.gloss = max(S.gloss, uGlove.y);
  S.coat = uGlove.z;
  S.metal = max(S.metal, uGlove.w);
  S.glow = S.color * uArm.a;
  // Three darts stitched on the back, as every good glove has.
  if (n.y > 0.1 && p.z > 0.03 && fabric == 0) {
    float zk = (p.z - 0.09) / 0.05;
    for (int k = -1; k <= 1; k++) {
      vec2 to = vec2(p.x - float(k) * (0.036 + 0.007 * zk), sign(p.z - 0.092) * max(abs(p.z - 0.092) - 0.036, 0.0));
      float d = length(to);
      S.color *= 1.0 - 0.72 * cov(d - 0.0042, max(gFoot, 0.0012));
      // Pulled in along the thread: its walls slope as a groove's do, exactly.
      float wall = clamp(d / 0.012, 0.0, 1.0);
      S.tilt += vec3(to.x, 0.0, to.y) / max(d, 1e-4) * (0.95 * sin(wall * 3.14159) * sin(wall * 3.14159) * (1.0 - smoothstep(0.002, 0.007, gFoot)));
    }
  }
  if (fabric == 1) {
    // Knitted: round the hand, whichever way it faces.
    vec2 q = vec2(mix(p.x, p.y, step(abs(n.y), abs(n.x))), p.z) * vec2(84.0, 104.0);
    vec2 stitch;
    float px = fwidth(p.x) + fwidth(p.y) + fwidth(p.z);
    float h = knit(q, stitch);
    if (uKnit.y > 0.5 && n.y > 0.15) {
      // A heart, one stitch at a time.
      vec2 c = (stitch + 0.5) / vec2(84.0, 104.0) - vec2(0.0, 0.103);
      if (heart(c / 0.098 * vec2(1.0, -1.0)) < 0.02) S.color = uSleeve[0];
    }
    stitched(h, 1.0 - smoothstep(0.005, 0.014, px), 0.0032);
  }
}

void hose(float u, float side) {
  // A ribbed rubber hose; stretched thin, the ribs flatten out.
  vec4 h = side > 0.0 ? uHose[0] : uHose[1];
  S.color = uArm.rgb;
  if (uKnit.x > 0.5) {
    // Knitted: stripes of four rows, in all its colours in turn, changing stitch by stitch.
    vec2 stitch;
    vec2 q = vec2((atan(vRest.y, vRest.x) / 6.28318 + 0.5) * 16.0, u * 52.0);
    float px = max(fwidth(q.y), length(fwidth(vRest.xy)) * 30.0);
    float h = knit(q, stitch);
    // From afar the edge between two stripes is where it is on average.
    float row = mix((q.y - 0.31) * 0.25, floor((stitch.y + 0.01) * 0.25) + 0.5, 1.0 - smoothstep(0.5, 0.9, px));
    S.color = uSleeve[int(mod(floor(row) + 60.0, uKnit.x) + 0.5)];
    stitched(h, 1.0 - smoothstep(0.3, 0.8, px), 0.005);
    S.gloss = 0.03;
    S.soft = 0.75;
    return;
  }
  S.gloss = 0.5;
  S.coat = 0.35;
  S.soft = 0.2;
  float k = u * ${f(23 * 3)};
  float ribs = 0.5 + 0.5 * cos(k * 6.28318);
  float fine = (1.0 - smoothstep(0.15, 0.45, fwidth(k))) * h.x;
  S.height += 0.0045 * ribs * fine;
  S.color *= 1.0 + fine * (0.56 * ribs - 0.28);
}

void cloth(vec3 p, int weave) {
  S.soft = 0.6;
  float px = fwidth(p.x) + fwidth(p.y) + fwidth(p.z);
  // (Fur's, and the pulp's that board is made of.)
  float n = 0.0;
  if (weave == 2 || weave == 5) n = vnoise(p * (weave == 2 ? vec3(150.0, 60.0, 150.0) : vec3(12.0)));
  if (weave == 1) {
    vec2 q = vec2(atan(p.x, p.z) * 14.0, p.y * 70.0);
    float st = sin((q.y + abs(fract(q.x) - 0.5) * 2.4) * 3.14159);
    float near = 1.0 - smoothstep(0.005, 0.016, px);
    S.height += 0.003 * st * near;
    S.color *= 1.0 + 0.16 * st * near;
  } else if (weave == 2) {
    float near = 1.0 - smoothstep(0.006, 0.02, px);
    S.color *= 0.9 + 0.25 * mix(0.5, n, near);
    S.height += 0.0025 * n * near;
  } else if (weave == 3) {
    float t = sin(atan(p.x, p.z) * 26.0 + step(0.5, fract(p.y * 26.0)) * 3.14159) * 0.5 + 0.5;
    S.color *= 0.6 + 0.5 * t;
    S.height += 0.004 * t;
  } else if (weave == 4) {
    vec2 e = abs(fract(vec2(p.x + p.z, p.x - p.z) * 19.0) - 0.5);
    float d = 0.5 - max(e.x, e.y);
    S.height += 0.006 * smoothstep(0.0, 0.35, d);
    S.color *= 0.78 + 0.22 * smoothstep(0.0, 0.08, d);
  } else if (weave == 6) {
    // Ribbing, round the wrist: two stitches in, two stitches out.
    float a = atan(p.y, p.x) * 11.0;
    float near = 1.0 - smoothstep(0.006, 0.02, px);
    float rib = 0.5 + 0.5 * cos(a);
    float st = 0.5 + 0.5 * cos(p.z * 560.0 + abs(sin(a * 0.5)) * 2.6);
    S.height += (0.006 * rib + 0.0016 * st) * near;
    S.color *= mix(0.88, 0.62 + 0.36 * rib + 0.08 * st, near);
    S.soft = 0.75;
  } else if (weave == 5) {
    float fl = sin((p.x + p.z) * 230.0) * (1.0 - smoothstep(0.004, 0.016, px));
    S.color *= 0.96 + 0.05 * fl + 0.08 * (n - 0.5);
    S.soft = 0.25;
  }
}

// Rain on what is polished: beads that sit where it lies flat and run down where it stands, and are
// somewhere else every time. (A toy's: a real one would be a pixel. Once they are pixels too, from
// further off, they are gone: a wet car shines, and only a dirty one has dots.) Water is clear, so a
// bead bends only what the clear coat mirrors, and the paint under it lies as flat as before; what
// makes it a bead is what a lens does: the light that comes in at its top gathers at its foot, and up
// there sits a glint. (Its shady side is only a little so: dark crescents on orange are not wet but dirty.)
void wet(vec3 p, vec3 n) {
  float near = 1.0 - smoothstep(0.0028, 0.006, gFoot);
  bool flat_ = abs(n.y) > 0.55;
  bool side = abs(n.x) > abs(n.z);
  vec2 q = flat_ ? p.xz : side ? p.zy : p.xy;
  vec2 up = flat_ ? -normalize(vToCam.xz + vec2(1e-4, 0.0)) : vec2(0.0, 1.0);
  for (int k = 0; k < 2; k++) {
    float size = k == 0 ? 0.062 : 0.034;
    vec2 g = q / size + 11.0 * float(k);
    float way = hash1(vec2(floor(g.x), 3.0 + float(k)));
    // Runs start and stop: they wait for company, then go.
    float run = uMisc.x * (0.8 + way) + way * 9.0;
    if (!flat_) g.y += 3.0 * (floor(run) + smoothstep(0.55, 1.0, fract(run)));
    vec3 h = hash3(vec3(floor(g), 7.0 + float(k)));
    float life = flat_ ? uMisc.x * (0.22 + 0.3 * h.z) + h.x * 7.0 : h.x;
    vec3 at = hash3(vec3(floor(g), floor(life) + 0.5));
    if (at.z > 0.35 + 0.5 * uMisc.z) continue;
    float age = flat_ ? fract(life) : 0.5;
    float r = (0.15 + 0.16 * h.y) * smoothstep(0.0, 0.05, age) * (1.0 - smoothstep(0.85, 1.0, age));
    vec2 d = fract(g) - 0.36 - 0.28 * at.xy;
    // A run has a tail, and nothing here is quite round.
    float tall = flat_ ? 0.8 + 0.4 * at.x : d.y > 0.0 ? 0.5 : 1.15;
    d.y *= tall;
    d /= max(r, 1e-4);
    float in_ = dot(d, d);
    float w = gFoot / (size * max(r, 1e-4));
    float k1 = near * cov(sqrt(in_) - 1.0, w);
    if (k1 <= 0.0) continue;
    vec2 slope = -1.15 * d * vec2(1.0, tall) * (0.45 + 0.55 * in_);
    gBead = k1 * (flat_ ? vec3(slope.x, 0.0, slope.y) : side ? vec3(0.0, slope.y, slope.x) : vec3(slope, 0.0));
    float t = dot(d, up);
    S.color *= mix(1.0, mix(1.6, 0.86, smoothstep(-0.8, 0.45, t)), k1);
    // (Not all of them as brightly: that would be snow.)
    gGlint = max(gGlint, k1 * (0.25 + 0.75 * h.z * h.z) * cov(length((d - 0.46 * up - vec2(0.12, 0.0)) * vec2(1.0, 1.3)) - 0.2, w));
    S.coat = max(S.coat, k1);
    S.flake *= 1.0 - k1;
  }
}

void surface() {
  int kind = int(vMat.x + 0.5);
  float param = vMat.w;
  float side = param < 0.5 ? 1.0 : -1.0;
  vec3 n = normalize(vRestN);
  gFoot = max(max(length(dFdx(vRest)), length(dFdy(vRest))), 1e-6);
  // (Clamped: at the edge of a triangle a varying can come out beyond what it is at every corner.)
  S.color = pow(clamp(vTint.rgb, 0.0, 1.0), vec3(2.2));
  S.gloss = clamp(vMat.y / 255.0, 0.0, 1.0);
  S.metal = clamp(vMat.z / 255.0, 0.0, 1.0);
  S.coat = 0.0;
  S.glow = vec3(0.0);
  S.inner = vec3(0.0);
  S.height = 0.0;
  S.tilt = vec3(0.0);
  S.ao = clamp(vTint.a, 0.0, 1.0);
  S.soft = 0.0;
  S.flake = 0.0;
#if HERO_PART == PART_BODY
  across(n);
  Surface bare = S;
  paintAt(vRest, n, overGutter(vRest.y));
  paint = S;
  S = bare;
  shell(vRest, n);
#elif HERO_PART == PART_FACE
  // An eye, or a lens of a pair of glasses with an eye in it: how much smaller it is drawn, and which one it is.
  bool lens = kind == K_LENS;
  bool looks = kind == K_EYE || lens;
  vec3 eyeP = lens ? vec3(vRest.xy / (param > 1.5 ? 1.36 : 1.0), vRest.z) : vRest;
  float eyeSide = lens ? (mod(param + 0.1, 2.0) < 1.0 ? 1.0 : -1.0) : side;
  // The body's paint, for the lids and for whatever else wears it.
  Surface bare = S;
  if (kind == K_PAINT || (looks && lidsShow(eyeSide))) {
    // (One call, not one for each: a call is a copy to the compiler behind a PC's browser, and this is a long one.)
    vec3 at = looks ? vec3(eyeSide * ${f(CAR.eye.x)} + eyeP.x, ${f(CAR.eye.y)} + eyeP.y, 1.0) : vRest + vec3(0.0, 0.6, 0.8);
    paintAt(at, looks ? vec3(0.0, 0.3, 0.95) : n, 0.0);
  }
  paint = S;
  S = bare;
  if (kind == K_PAINT) putOnPaint();
  else if (kind == K_TAIL) tailLamp(vRest, side);
  else {
    vec3 tint = S.color;
    eye(eyeP, eyeSide);
    if (lens) {
      S.color *= tint;
      S.glow *= tint;
      S.gloss = 0.95;
      S.metal = 0.0;
      S.flake = 0.0;
      S.height = 0.0;
      S.coat = 1.0;
    }
  }
#else
  float uvFoot = max(length(dFdx(vMat.yz)), length(dFdy(vMat.yz))) / 255.0;
  if (kind == K_TRIM) {
    S.color = uTrim;
    S.metal = uFinish.w;
    S.coat = 0.9;
  } else if (kind == K_PLATE) {
    vec2 q = vec2(-vRest.x, vRest.y + ${f(CAR.plate.half.y)}) / vec2(${f(CAR.plate.half.x * 2)}, ${f(CAR.plate.half.y * 2)});
    float t = decal(D_PLATE, q * vec2(1.06, 1.22) + 0.5, ${f((CAR.plate.half.y * 2) / 1.22)}) * step(n.z, -0.5);
    S.color = mix(vec3(0.93, 0.9, 0.8), vec3(0.02, 0.025, 0.05), t);
    // Its lamp, under the boot's handle.
    S.glow = S.color * vec3(1.0, 0.8, 0.5) * uMisc.w * (0.5 + 3.0 * max(vRest.y + 0.14, 0.0)) * step(n.z, -0.5);
    S.height += 0.003 * t;
    S.coat = 0.6;
  } else if (kind == K_TYRE) tyre(vRest);
  else if (kind == K_DISC) disc(vRest, int(param + 0.5));
  else if (kind == K_GLOVE) glove(vRest, n);
  else if (kind == K_HOSE) hose(vTint.r, side);
  else if (kind == K_CLOTH) cloth(vRest, int(param + 0.5));
  else if (kind == K_LIGHT) {
    float blink = param > 254.5 ? 1.0 : step(0.5, fract(uMisc.x * 1.9 + param / 255.0));
    S.glow = S.color * (0.25 + 2.6 * blink) * (0.4 + 0.6 * S.gloss);
    S.coat = 0.6;
  } else if (kind == K_DECAL) {
    // Lettering on a panel; where on the drawing rides in what is gloss and metal elsewhere.
    bool white = param > 127.5;
    float ink = decal(int(param + 0.5) - (white ? 128 : 0), vMat.yz / 255.0, gFoot / max(uvFoot, 1e-6));
    S.color = mix(S.color, white ? vec3(0.9) : vec3(0.016, 0.018, 0.03), ink);
    S.gloss = 0.05;
    S.metal = 0.0;
    S.soft = 0.5;
  } else if (kind == K_SOFT) {
    S.soft = 0.7;
    S.coat = 0.5 * S.gloss;
  }
#endif
  if (uMisc.z > 0.01 && S.coat > 0.3 && gFoot < 0.006) wet(vRest, n);
}
`;

/** Declarations for the fragment shader: the struct, and everything `surface()` needs. */
export const HERO_SURFACE = /* glsl */ `
${HERO_UNIFORMS}
${HERO_VARYINGS}
float gThrough = 0.0;
float gPane = 1.0;
float gGlass = 0.0;
// The slope of the water on the clear coat (rest frame), and the way the coat faces with it (view).
vec3 gBead = vec3(0.0);
vec3 gCoat = vec3(0.0);
// The glint on a bead of it (0 … 1).
float gGlint = 0.0;
${LIB}
${PAINTS}
${FACE}
${SHELL}
${REST}

// The pixel's normal with the surface's bumps in it, in the part's own frame: from how the height
// changes across the screen (Mikkelsen's method), so no part needs tangents or a bump map.
vec3 bumped(vec3 n, float h, vec3 tilt) {
  vec3 px = dFdx(vRest);
  vec3 py = dFdy(vRest);
  // Bumps smaller than a pixel would only sparkle.
  float foot = max(length(px), length(py));
  h *= (1.0 - smoothstep(0.0025, 0.008, foot));
  vec3 r1 = cross(py, n);
  vec3 r2 = cross(n, px);
  float det = dot(px, r1);
  // Steps in height (a masked edge) must not become spikes.
  float lim = 0.9 * foot;
  float dhx = clamp(dFdx(h), -lim, lim);
  float dhy = clamp(dFdy(h), -lim, lim);
  vec3 g = sign(det) * (dhx * r1 + dhy * r2);
  n = normalize(max(abs(det), 1e-14) * n - g);
  return normalize(n - (tilt - n * dot(tilt, n)));
}
`;
