/**
 * The last pass, onto the canvas: motion blur, focus, bloom, the film curve, the grade for the time of
 * day (`../grade.ts`), lens and grain, and a dither that keeps the skies free of steps. The photo filters
 * are a second build of the same shader, so they weigh nothing until somebody picks one.
 *
 * **The curve.** Straight through the middle, a soft toe, a long shoulder: colours keep their hue as they
 * brighten (most of the way: a flame still goes yellow, a neon tube still has a white heart) instead of
 * each channel clipping by itself, which turns golden light to lemon and blue neon to cyan.
 */
import * as THREE from 'three';
import type { PhotoFilter } from '../../contracts/meta';
import { FOCUS_GLSL } from './bokeh';
import { passMaterial } from './pass';
import { RAYS_GLSL, type RayUniforms } from './rays';

export const FILTERS: readonly PhotoFilter[] = ['none', 'advert', 'comic', 'noir', 'postcard', 'newspaper', 'toy', 'dream', 'vhs'];

const FRAG = /* glsl */ `
${RAYS_GLSL}
${FOCUS_GLSL}
varying vec2 vUv;
varying vec3 vRay;
uniform sampler2D uPicture;
uniform sampler2D uDepth;
uniform sampler2D uGlow;
uniform sampler2D uSoft; // the bokeh
uniform mat4 uViewProjLast;
uniform vec4 uSize; // pixels, and one over them
uniform float uTime;
uniform vec4 uMotion; // x: how much, y, z: the subject's distance (view depth) and how deep it is, w: the most taps
uniform vec4 uSubject; // where it is, from the eye, and how far round there all of it is (0: nobody)
uniform vec3 uDisc; // the same on the screen: the middle, and how large in heights of the picture
uniform float uBloom;
uniform vec3 uLift;
uniform vec3 uGamma;
uniform vec3 uGain;
uniform vec3 uShadowTone;
uniform vec3 uLightTone;
uniform vec4 uTone; // split, saturation, contrast, warmth
uniform vec4 uLens; // vignette, grain, fringe, sharpen
uniform int uFilter;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

float noise(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

vec3 curve(vec3 x) {
  // Uchimura's curve: toe, straight middle, shoulder. Peak 1, slope 1.06, middle from 0.2, 0.42 long.
  const float a = 1.06, m = 0.2, l = 0.42, c = 1.28;
  const float S0 = m + l, S1 = m + a * l, C2 = a / (1.0 - S1);
  vec3 w0 = 1.0 - smoothstep(0.0, m, x);
  vec3 w2 = step(S0, x);
  vec3 w1 = 1.0 - w0 - w2;
  vec3 T = m * pow(max(x, 1e-6) / m, vec3(c));
  vec3 S = 1.0 - (1.0 - S1) * exp(-C2 * (x - S0));
  vec3 L = m + a * (x - m);
  return T * w0 + L * w1 + S * w2;
}
vec3 film(vec3 x) {
  vec3 each = curve(x);
  // The same curve by brightness alone, the colour carried along and let go only near white.
  float b = max(x.r, max(x.g, x.b));
  float t = curve(vec3(b)).x;
  vec3 whole = x / max(b, 1e-5) * t;
  whole = mix(whole, vec3(t), smoothstep(1.4, 14.0, b) * 0.75);
  return mix(each, whole, 0.8);
}

vec3 picture(vec2 uv) {
  return textureLod(uPicture, uv, 0.0).rgb;
}

// How far what is drawn at a point is from the subject.
float apart(vec2 uv) {
  return distance(rayAt(uv) * viewDepth(textureLod(uDepth, uv, 0.0).r), uSubject.xyz);
}

vec3 exposed(vec2 uv) {
  vec3 c = picture(uv);
  float z = 0.0;
  if (uMotion.x > 0.0 || uFocus.z > 0.0) z = viewDepth(textureLod(uDepth, uv, 0.0).r);
  if (uLens.w > 0.0) {
    // Sharpen by what the four neighbours leave, less where there is contrast already (after AMD's CAS).
    vec3 n = picture(uv + vec2(0.0, uSize.w)), s = picture(uv - vec2(0.0, uSize.w));
    vec3 e = picture(uv + vec2(uSize.z, 0.0)), w = picture(uv - vec2(uSize.z, 0.0));
    vec3 lo = min(c, min(min(n, s), min(e, w))), hi = max(c, max(max(n, s), max(e, w)));
    float amount = sqrt(clamp(min(dot(lo, LUMA) / max(dot(hi, LUMA), 1e-4), 1.0), 0.0, 1.0)) * uLens.w * 0.2;
    c = max((c - (n + s + e + w) * amount * 0.25) / (1.0 - amount), lo * 0.8);
  }
  if (uMotion.x > 0.0) {
    // Where this point of the world was on the last frame's screen.
    vec3 here = rayAt(uv) * min(z, 6.0);
    vec4 was = uViewProjLast * vec4(uEye + here, 1.0);
    vec2 v = (uv - (was.xy / was.w * 0.5 + 0.5)) * uMotion.x;
    vec2 wide = vec2(uSize.x * uSize.w, 1.0);
    // What is about the subject streaks less than what goes by at the rim: one wants to see where one is
    // going. The subject itself moves with us, and is sharp wherever in the picture it is.
    float keep = mix(0.4, 1.0, max(smoothstep(uMotion.y + uMotion.z, uMotion.y + uMotion.z * 6.0, z), smoothstep(0.3, 0.75, length((uv - vec2(0.5, 0.44)) * wide))));
    if (uSubject.w > 0.0) keep *= smoothstep(uSubject.w, uSubject.w * 1.5, distance(here, uSubject.xyz));
    float len = length(v * uSize.xy) * keep;
    if (len > 1.0) {
      float most = uSize.y * 0.035;
      v *= keep * min(1.0, most / len);
      // A tap for every other pixel, as far as they go; what they leave out is noise.
      float taps = clamp(ceil(min(len, most) * 0.5), 3.0, uMotion.w);
      float j = noise(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5;
      // Where a streak could run across the subject, what is the subject's is left out of it.
      bool past = uSubject.w > 0.0 && length((uv - uDisc.xy) * wide) < uDisc.z + 0.02;
      // (Its outline is half street already, by the multisamples: streaked, it would be a staircase again.)
      if (past && min(min(apart(uv + vec2(uSize.z, 0.0)), apart(uv - vec2(uSize.z, 0.0))), min(apart(uv + vec2(0.0, uSize.w)), apart(uv - vec2(0.0, uSize.w)))) < uSubject.w) taps = 0.0;
      // (The point itself counts only where nothing else is left: more, and there is a sharp line in every streak.)
      vec3 sum = c * 0.02;
      float n = 0.02;
      for (float i = 0.0; i < taps; i++) {
        vec2 at = uv + v * ((i + 0.5 + j) / taps - 0.5);
        float w = 1.0;
        if (past) w = step(uSubject.w, apart(at));
        sum += picture(at) * w;
        n += w;
      }
      c = sum / n;
    }
  }
  if (uFocus.z > 0.0) {
    vec4 soft = textureLod(uSoft, uv, 0.0);
    float disc = max(abs(discAt(z, uv)), soft.a);
    c = mix(c, soft.rgb, smoothstep(0.02, 0.14, disc));
  }
  return c;
}

vec3 grade(vec3 c) {
  // No film has ever seen a lawn as green as a computer's: lean what is all green toward olive.
  float green = max(c.g - max(c.r, c.b), 0.0);
  c += vec3(0.3, -0.16, 0.03) * green;
  float l = dot(c, LUMA);
  // Two tones: the shadows lean one way, the lights the other, at the same brightness.
  vec3 dark = uShadowTone / dot(uShadowTone, LUMA), light = uLightTone / dot(uLightTone, LUMA);
  vec3 split = mix(dark, light, smoothstep(0.08, 0.72, l));
  c = mix(c, c * split, uTone.x);
  // Warmer, colder.
  c *= mix(vec3(1.0), uTone.w > 0.0 ? vec3(1.13, 1.0, 0.82) : vec3(0.86, 0.99, 1.16), abs(uTone.w));
  c = mix(vec3(dot(c, LUMA)), c, uTone.y);
  // Contrast about a middle grey, in display values.
  c = max(c, 0.0);
  c = pow(c, 1.0 / uGamma) * uGain + uLift * (1.0 - c);
  vec3 g = pow(max(c, 0.0), vec3(1.0 / 2.2));
  g = mix(vec3(0.45), g, uTone.z);
  return pow(max(g, 0.0), vec3(2.2));
}

vec3 display(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, c * 12.92, step(c, vec3(0.0031308)));
}

#ifdef FILTERS
// Ink where the depth or the light breaks.
float inkAt(vec2 uv, float wide) {
  vec2 t = uSize.zw * wide;
  float z = viewDepth(textureLod(uDepth, uv, 0.0).r);
  float a = viewDepth(textureLod(uDepth, uv + vec2(t.x, t.y), 0.0).r) + viewDepth(textureLod(uDepth, uv - vec2(t.x, t.y), 0.0).r) - 2.0 * z;
  float b = viewDepth(textureLod(uDepth, uv + vec2(t.x, -t.y), 0.0).r) + viewDepth(textureLod(uDepth, uv + vec2(-t.x, t.y), 0.0).r) - 2.0 * z;
  // Far things get a finer pen: their lines would run together.
  return smoothstep(0.012, 0.04, (abs(a) + abs(b)) / z) * (1.0 - 0.85 * smoothstep(0.12, 0.8, z) * step(z, 1.6));
}
// A printer's screen: dots of a size for the ink, at an angle.
float dots(vec2 px, float angle, float size, float ink) {
  float c = cos(angle), s = sin(angle);
  vec2 p = mat2(c, -s, s, c) * px / size;
  vec2 f = fract(p) - 0.5;
  float r = sqrt(clamp(ink, 0.0, 1.0)) * 0.72;
  return 1.0 - smoothstep(r - 0.9 / size, r + 0.9 / size, length(f));
}
vec3 filtered(vec3 c, vec2 uv, vec2 px, float unit) {
  float l = dot(c, LUMA);
  float g = pow(clamp(l, 0.0, 1.0), 1.0 / 2.2);
  if (uFilter == 1) {
    // The advert: everything is brighter, cleaner and slightly more delicious than it is.
    c = mix(vec3(l), c, 1.28);
    c = pow(max(c, 0.0), vec3(0.86, 0.88, 0.92)) * vec3(1.05, 1.02, 0.98);
    c += textureLod(uGlow, uv, 0.0).rgb * 0.2;
    return c;
  }
  if (uFilter == 2) {
    // The comic: flat inks, black lines, dots in the half-tones.
    c = max(mix(vec3(l), c, 1.6), 0.0);
    float b = max(max(c.r, c.g), max(c.b, 1e-4));
    vec3 hue = pow(c / b, vec3(1.0 / 2.2));
    // Five strengths of every colour, and dots of the next one down where it is between two.
    float v = pow(min(b, 1.0), 1.0 / 2.2) * 5.0 + 0.25;
    float tone = (floor(v) + 1.0 - dots(px, 0.6, 5.0 * unit, 1.0 - smoothstep(0.1, 0.62, fract(v)))) / 5.0;
    vec3 ink = mix(vec3(0.1, 0.08, 0.17), vec3(1.0, 0.985, 0.93) * hue, clamp(tone, 0.0, 1.0));
    ink *= 1.0 - 0.94 * inkAt(uv, 1.2 * unit);
    return pow(ink, vec3(2.2));
  }
  if (uFilter == 3) {
    // Noir: it was a dark night, and the car had arms.
    float n = dot(c, vec3(0.5, 0.42, 0.08));
    n = pow(clamp(n, 0.0, 1.0), 1.0 / 2.2);
    n = clamp((n - 0.07) * 1.08, 0.0, 1.0);
    n = mix(n, n * n * (3.0 - 2.0 * n), 0.85);
    // A pool of light in the middle, and the night all round.
    n *= 1.0 - 0.5 * smoothstep(0.3, 0.85, length((uv - 0.5) * vec2(1.1, 1.0)));
    return pow(vec3(n) * vec3(1.0, 0.985, 0.955), vec3(2.2));
  }
  if (uFilter == 4) {
    // The postcard: forty summers in a rack by the door.
    vec3 d = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
    d = mix(vec3(g), d, 1.12);
    d = vec3(0.13, 0.11, 0.15) + d * vec3(0.87, 0.83, 0.7);
    d.r = pow(d.r, 0.9);
    d += (noise(px * 0.5) - 0.5) * 0.02;
    float k = dots(px, 0.26, 2.6 * unit, 1.0 - g) * 0.05;
    d -= k;
    vec2 b = min(uv, 1.0 - uv) * vec2(uSize.x * uSize.w, 1.0);
    float edge = smoothstep(0.032, 0.034, min(b.x, b.y));
    d = mix(vec3(0.965, 0.94, 0.88) - 0.02 * noise(px), d, edge);
    return pow(d, vec3(2.2));
  }
  if (uFilter == 5) {
    // The Handover Herald: one ink, cheap paper.
    float n = smoothstep(0.02, 0.92, g);
    n = mix(n, n * n * (3.0 - 2.0 * n), 0.6);
    float ink = dots(px, 0.785, 3.9 * unit, 1.0 - n * 1.04);
    ink = max(ink, 0.85 * inkAt(uv, unit));
    vec3 paper = vec3(0.9, 0.87, 0.79) - 0.05 * noise(floor(px / unit * 0.7)) - 0.02 * noise(floor(px * 0.13));
    return pow(mix(paper, vec3(0.13, 0.125, 0.14), ink * 0.92), vec3(2.2));
  }
  if (uFilter == 6) {
    // The toy: sharp across the middle (uFocus.w does that), bright paint everywhere.
    c = mix(vec3(l), c, 1.42);
    return pow(max(c, 0.0), vec3(0.92)) * 1.06;
  }
  if (uFilter == 7) {
    // The dream: the light has gone soft and does not mind.
    vec3 soft = textureLod(uGlow, uv, 0.0).rgb;
    vec3 blur = vec3(0.0);
    for (float i = 0.0; i < 8.0; i++) {
      float a = i * 0.785;
      blur += clamp(picture(uv + vec2(cos(a) * uSize.y * uSize.z, sin(a)) * (0.008 + 0.008 * mod(i, 2.0))), 0.0, 2.0);
    }
    blur = film(blur / 8.0);
    c = 1.0 - (1.0 - clamp(c, 0.0, 1.0)) * (1.0 - blur * 0.55) + soft * 0.25;
    c = mix(vec3(dot(c, LUMA)), c, 0.92) * vec3(1.03, 0.97, 1.06);
    float o = length((uv - 0.5) * vec2(1.1, 1.0));
    return mix(c, vec3(1.0, 0.93, 0.98), smoothstep(0.38, 0.8, o) * 0.55);
  }
  // The tape.
  float line = floor(uv.y * 240.0);
  float t = floor(uTime * 30.0);
  vec3 d = pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2));
  float y = dot(d, vec3(0.299, 0.587, 0.114));
  // Colour lags behind brightness and smears to the right.
  vec3 late = vec3(0.0);
  for (float i = 0.0; i < 5.0; i++) late += pow(clamp(film(picture(uv - vec2(0.0035 * (i + 0.5), 0.0))), 0.0, 1.0), vec3(1.0 / 2.2));
  late /= 5.0;
  d = vec3(y) + (late - dot(late, vec3(0.299, 0.587, 0.114))) * 1.15;
  d = d * 0.93 + 0.045;
  d += (noise(vec2(line, t) + floor(uv.x * 320.0) * 7.0) - 0.5) * 0.05;
  d *= 0.95 + 0.05 * sin(uv.y * 480.0 * 3.14159);
  float tear = step(0.965, noise(vec2(floor(uv.y * 60.0), t))) * step(uv.y, 0.12);
  d = mix(d, vec3(0.85), tear * noise(vec2(uv.x * 80.0, t + line)));
  d *= vec3(1.02, 1.0, 1.05);
  return pow(max(d, 0.0), vec3(2.2));
}
#endif

void main() {
  vec2 uv = vUv;
  vec2 px = gl_FragCoord.xy;
#ifdef FILTERS
  float unit = max(uSize.y / 640.0, 1.0);
  if (uFilter == 8) {
    // The tape does not run quite straight.
    float t = floor(uTime * 30.0);
    float row = floor(uv.y * 240.0);
    uv.x += (noise(vec2(row, t)) - 0.5) * 0.0016 + 0.012 * exp(-uv.y * 26.0) * sin(uv.y * 90.0 + t) + 0.0008 * sin(uTime * 2.0 + uv.y * 9.0);
  }
#endif
  vec3 c = exposed(uv);
  if (uLens.z > 0.0) {
    // Colours come apart toward the edges.
    vec2 o = (uv - 0.5) * uLens.z * 0.022 * (0.35 + 1.3 * dot(uv - 0.5, uv - 0.5) * 2.0);
    vec3 here = picture(uv);
    c.r = max(c.r + picture(uv + o).r - here.r, 0.0);
    c.b = max(c.b + picture(uv - o).b - here.b, 0.0);
  }
  if (uBloom > 0.0) c += textureLod(uGlow, uv, 0.0).rgb * uBloom;
  c = film(c);
  c = grade(c);
#ifdef FILTERS
  c = filtered(c, uv, px, unit);
#endif
  // The lens darkens toward its corners, a little more to the sides than above and below.
  vec2 v = (uv - 0.5) * vec2(1.05, 0.9);
  float shade = dot(v, v) * 2.0;
  c *= 1.0 - uLens.x * smoothstep(0.12, 1.15, shade) * 1.25;
  c = display(c);
  float n0 = noise(px + fract(uTime * 7.13) * 113.0), n1 = noise(px.yx + fract(uTime * 5.41) * 57.0 + 19.0);
  // Grain sits in the middle tones; the dither, half a step either way, is always there.
  float mid = dot(c, LUMA);
  c += (n0 + n1 - 1.0) * uLens.y * 0.16 * (0.35 + 0.65 * (1.0 - abs(2.0 * mid - 1.0)));
  c += (n0 + n1 - 1.0) / 255.0;
  gl_FragColor = vec4(c, 1.0);
}
`;

export interface FilmUniforms {
  uFocus: THREE.IUniform<THREE.Vector4>;
  uPicture: THREE.IUniform<THREE.Texture | null>;
  uDepth: THREE.IUniform<THREE.Texture | null>;
  uGlow: THREE.IUniform<THREE.Texture | null>;
  uSoft: THREE.IUniform<THREE.Texture | null>;
  uSize: THREE.IUniform<THREE.Vector4>;
  uTime: THREE.IUniform<number>;
  uMotion: THREE.IUniform<THREE.Vector4>;
  uSubject: THREE.IUniform<THREE.Vector4>;
  uDisc: THREE.IUniform<THREE.Vector3>;
  uBloom: THREE.IUniform<number>;
  uLift: THREE.IUniform<THREE.Vector3>;
  uGamma: THREE.IUniform<THREE.Vector3>;
  uGain: THREE.IUniform<THREE.Vector3>;
  uShadowTone: THREE.IUniform<THREE.Vector3>;
  uLightTone: THREE.IUniform<THREE.Vector3>;
  uTone: THREE.IUniform<THREE.Vector4>;
  uLens: THREE.IUniform<THREE.Vector4>;
  uFilter: THREE.IUniform<number>;
}

/** The two builds of the last pass: the plain one, and the one with the photo filters. */
export function filmMaterials(rays: RayUniforms, focus: THREE.IUniform<THREE.Vector4>): { plain: THREE.ShaderMaterial; filters: THREE.ShaderMaterial; uniforms: FilmUniforms } {
  const v3 = (x = 0) => ({ value: new THREE.Vector3(x, x, x) });
  const uniforms: FilmUniforms = {
    uFocus: focus,
    uPicture: { value: null },
    uDepth: { value: null },
    uGlow: { value: null },
    uSoft: { value: null },
    uSize: { value: new THREE.Vector4(1, 1, 1, 1) },
    uTime: { value: 0 },
    uMotion: { value: new THREE.Vector4(0, 0.02, 0.006, 7) },
    uSubject: { value: new THREE.Vector4(0, 0, 0, 0) },
    uDisc: v3(),
    uBloom: { value: 0 },
    uLift: v3(),
    uGamma: v3(1),
    uGain: v3(1),
    uShadowTone: v3(0.5),
    uLightTone: v3(1),
    uTone: { value: new THREE.Vector4(0, 1, 1, 0) },
    uLens: { value: new THREE.Vector4(0.2, 0, 0, 0) },
    uFilter: { value: 0 },
  };
  const all = { ...rays, ...uniforms };
  return { plain: passMaterial('Film', FRAG, all), filters: passMaterial('FilmFilters', FRAG, all, { FILTERS: 1 }), uniforms };
}
