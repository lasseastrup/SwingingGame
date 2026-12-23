/**
 * The Moon's skin: dust, and a face drawn into it.
 *
 * The face is the one the sky's Moon has (`render/sky/moon.ts`): the same places, proportions and
 * colours, for one is cut to the other. What it can do beyond that one is act: each eye opens, looks
 * and is wide or narrow for itself; its brows, its mouth and the colour in its cheeks are the acting's
 * (`parts/moon.ts`). Everything is worked out from the direction from its middle, so it is as crisp
 * under the wheels of a car as from the next world.
 *
 * Lit like everything else (`createLitMaterial`), with the sky's exception: once it has a face, enough
 * of it is turned to the light to be seen.
 */
import { Vector2, Vector4, type IUniform, type Material, type Texture } from 'three';
import { createLitMaterial } from '../../../../render/litMaterial';
import { FACE } from '../../moonShape';

export interface MoonFace {
  /** Its left eye (on the right for whoever looks at it) and its right one: how open, where it looks (x to the right of the picture, y up), how large the pupil. */
  uEyeL: IUniform<Vector4>;
  uEyeR: IUniform<Vector4>;
  /** Brows: how high and how worried, left and right. */
  uBrows: IUniform<Vector4>;
  /** The mouth: how it curves, half its width, how open, how round. */
  uMouth: IUniform<Vector4>;
  /** Blush, lower lids pushed up by a smile, tears that are not cried, how askew the mouth is. */
  uMood: IUniform<Vector4>;
  /** How far each eyeball stands out of the ground when it is open (radii). */
  uPop: IUniform<Vector2>;
  uDust: IUniform<Texture | null>;
  /** Over which place the car is (a direction), and how much of a shade it leaves there; the way it points, and what makes its lengths metres. */
  uGuest: IUniform<Vector4>;
  uAhead: IUniform<Vector4>;
  [name: string]: IUniform;
}

export function moonFace(dust: IUniform<Texture | null>): MoonFace {
  return {
    uEyeL: { value: new Vector4(0, 0, 0, 1) },
    uEyeR: { value: new Vector4(0, 0, 0, 1) },
    uBrows: { value: new Vector4(0, 0.2, 0, 0.2) },
    uMouth: { value: new Vector4(1.7, 0.14, 0, 0) },
    uMood: { value: new Vector4(1, 0, 0, 0) },
    uPop: { value: new Vector2(0, 0) },
    uDust: dust,
    uGuest: { value: new Vector4(0, 0, 1, 0) },
    uAhead: { value: new Vector4(0, 1, 0, 60) },
  };
}

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
const CHEEK_Z = Math.sqrt(1 - FACE.cheek[0] ** 2 - FACE.cheek[1] ** 2);
const EYE = `vec2(${f(FACE.eye[0])}, ${f(FACE.eye[1])})`;
/** An eyeball under the ground, half width and height. */
const BALL = 'vec2(0.19, 0.25)';

const VERTEX_PARS = /* glsl */ `
attribute vec2 aTone;
uniform vec2 uPop;
varying vec3 vMoon;
varying vec3 vGround;
varying vec2 vTone;`;

const VERTEX_NORMAL = /* glsl */ `
vec3 objectNormal = normal;
vec3 moonAt = position;
{
  vec3 d = normalize(position);
  vMoon = d;
  vTone = aTone;
  if (d.z > 0.2) {
    // An eye that opens stands out a little: from the tip of its nose there is something to see.
    float side = d.x > 0.0 ? 1.0 : -1.0;
    vec2 e = (vec2(abs(d.x), d.y) - ${EYE}) / ${BALL};
    float q = 1.0 - dot(e, e);
    if (q > 0.0) {
      float pop = side > 0.0 ? uPop.x : uPop.y;
      moonAt += d * (pop * q * q);
      vec3 g = vec3(vec2(side, 1.0) * e / ${BALL}, 0.0) * (-4.0 * q * pop);
      objectNormal = normalize(objectNormal - (g - d * dot(g, d)));
    }
  }
  vGround = objectNormal;
}`;

const FRAGMENT_PARS = /* glsl */ `
uniform sampler2D uDust;
uniform vec4 uEyeL;
uniform vec4 uEyeR;
uniform vec4 uBrows;
uniform vec4 uMouth;
uniform vec4 uMood;
uniform vec4 uGuest;
uniform vec4 uAhead;
uniform mat3 normalMatrix;
varying vec3 vMoon;
varying vec3 vGround;
varying vec2 vTone;

// Dust, laid on from three sides: the slope it gives the ground (xyz) and how light it is (w).
vec4 moonDust(vec3 p, vec3 w) {
  vec3 x = texture2D(uDust, p.zy).rgb - 0.5, y = texture2D(uDust, p.xz + 0.37).rgb - 0.5, z = texture2D(uDust, p.xy + 0.71).rgb - 0.5;
  return vec4(vec3(0.0, x.y, x.x) * w.x + vec3(y.x, 0.0, y.y) * w.y + vec3(z.xy, 0.0) * w.z, w.x * x.z + w.y * y.z + w.z * z.z);
}

// 1 where x is below a, with an edge of soft.
float under(float x, float a, float soft) {
  return 1.0 - smoothstep(a - soft, a + soft, x);
}

// Which way the ground looks here, dust and all, in its own frame.
vec3 moonNormal;

struct Moon {
  vec3 colour;
  vec3 slope;
  // How much of it is an eye, wet, and how much it is lit from within (so little that nobody notices).
  float wet;
  float glint;
};

Moon moonSkin(vec3 d) {
  Moon m;
  float px = max(length(dFdx(d)), length(dFdy(d)));
  // ---- Ground
  vec3 w = pow(abs(d), vec3(5.0));
  w /= w.x + w.y + w.z;
  vec4 broadly = moonDust(d * 1.9, w), dust = moonDust(d * 6.3 + 0.2, w), grain = moonDust(d * 24.0 + 0.5, w);
  // From far off it is a ball, not a heap of small things.
  broadly *= mix(1.0, 0.4, smoothstep(0.0035, 0.012, px));
  dust *= mix(1.0, 0.26, smoothstep(0.0006, 0.0034, px));
  float front = smoothstep(-0.1, 0.45, d.z);
  float shore = 0.0, ragged = 0.5;
  #ifdef SUN_SHADOWS
    // The seas of the sky's Moon, which ebb away where there is a face.
    ragged = texture(uNoise, d * 0.62 + 0.7).a;
    shore = (texture(uNoise, d * 0.24 + 0.31).a - 0.5) * 0.5 + (ragged - 0.5) * 0.35;
  #endif
  float sea = smoothstep(0.1, 0.34, shore + 0.16 * d.x - 0.1 * d.y) * (1.0 - 0.75 * front);

  vec2 p = d.xy;
  float side = p.x > 0.0 ? 1.0 : -1.0;
  vec4 eye = side > 0.0 ? uEyeL : uEyeR;
  vec2 e = vec2(abs(p.x), p.y) - ${EYE};
  float facing = smoothstep(0.2, 0.4, d.z);
  // Two that have always been about where eyes would be.
  sea = max(sea, facing * (1.0 - smoothstep(0.75, 1.15, length(e / vec2(0.2, 0.235)))));
  vec3 col = mix(vec3(0.93, 0.9, 0.84), vec3(0.42, 0.43, 0.48), sea * 0.85);
  float plain = 1.0;
  float light = 1.0 + (vTone.x + (ragged - 0.5) * 0.16);
  m.wet = m.glint = 0.0;

  if (d.z > 0.15) {
    float soft = max(px * 1.2, 0.0025);
    float happy = uMood.y;
    // The nose: a button, light on top, with a shade under it and somewhat pink, as noses are up there.
    float r = length(p);
    float away = (length(p + vec2(0.0, 0.022)) - 0.128) / 0.042;
    light *= 1.0 - 0.24 * exp(-away * away) * (1.0 - smoothstep(-0.11, 0.06, p.y));
    light *= 1.0 + 0.1 * exp(-dot(p + vec2(0.025, -0.05), p + vec2(0.025, -0.05)) * 260.0);
    col *= mix(vec3(1.0), vec3(1.04, 0.84, 0.81), 0.55 * uMood.x * (1.0 - smoothstep(0.05, 0.15, r)));

    // ---- Eyes. Shut they are a line that hangs a little; the upper lid comes down to it, and the lower one the last bit up.
    float open = eye.x;
    // (A lid is drawn over something round: heavy as it is, its edge is a bow until it is as good as down.)
    float shut = -0.07 + 2.2 * e.x * e.x;
    float upper = mix(-0.07, 0.25, open) + mix(2.2, -1.3, smoothstep(0.0, 0.5, open)) * e.x * e.x;
    float lower = mix(-0.26, shut, 1.0 - smoothstep(0.0, 0.34, open));
    // A smile pushes the lower ones up until there is only a bow left.
    float bow = 0.045 - 2.6 * e.x * e.x;
    lower = max(lower, mix(-0.26, bow - 0.02, happy));
    upper = mix(upper, min(upper, bow + 0.028), happy);
    float oval = length(e / vec2(${f(FACE.eye[2])}, ${f(FACE.eye[3])}));
    float inside = under(oval, 1.0, soft * 7.0);
    float hole = inside * under(e.y, upper, soft) * under(lower, e.y, soft) * smoothstep(0.01, 0.09, open);
    float hood = under(length(e / vec2(0.172, 0.228)), 1.0, soft * 9.0 + 0.012);
    // The lids: paler, and round, for there is something under them.
    float over = length(e / vec2(0.172, 0.228));
    vec3 lid = vec3(0.97, 0.93, 0.86) * clamp(1.0 - 0.4 * over * over * over + 0.6 * e.y, 0.0, 1.1);
    float lids = hood * (1.0 - hole) * facing;
    col = mix(col, lid, lids * 0.95);
    plain *= 1.0 - 0.75 * lids;
    float size = eye.w;
    vec2 g = vec2(p.x - side * ${f(FACE.eye[0])}, e.y) - eye.yz;
    float pr = length(g / (vec2(${f(FACE.eye[2])}, ${f(FACE.eye[3])}) * size));
    float pupil = under(pr, 1.0, soft * 7.0 / size);
    vec3 white = vec3(0.98, 0.96, 0.92) * (1.0 - 0.4 * (1.0 - smoothstep(0.0, 0.09, upper - e.y))) * (1.0 - 0.3 * smoothstep(0.5, 1.0, oval));
    vec3 deep = mix(vec3(0.014, 0.014, 0.034), vec3(0.055, 0.08, 0.21), 0.8 * smoothstep(0.2, 1.0, pr) * (1.0 - smoothstep(-0.17 * size, 0.02, g.y)));
    // (Of eyes that are shut with joy nothing is left to see but the bow.)
    vec3 ball = mix(mix(white, deep, pupil), vec3(0.035, 0.03, 0.055), smoothstep(0.5, 0.85, happy));
    // A cut of light up and to the left, a small one below; more of it when something moves it.
    float tears = uMood.z;
    float glint = under(length((g + vec2(0.045, -0.075) * size) * vec2(1.0, 0.85)) / (1.0 + 0.18 * tears), 0.056 * size, soft);
    glint = max(glint, 0.7 * under(length(g + vec2(-0.055, 0.085) * size) / (1.0 + 0.8 * tears), 0.025 * size, soft));
    glint = max(glint, 0.8 * tears * under(length(g + vec2(0.05, 0.1) * size), 0.014, soft));
    glint *= pupil * (1.0 - smoothstep(0.5, 0.9, happy));
    hole *= facing;
    col = mix(col, ball, hole);
    plain *= 1.0 - hole;
    light = mix(light, 1.0, hole);
    m.wet = hole;
    m.glint = glint * hole;
    // The edge of the lid, and the line where the two meet.
    float edge = under(abs(e.y - upper), 0.0045, soft) * inside * smoothstep(0.0, 0.1, open) * (1.0 - smoothstep(0.93, 1.0, open) * (1.0 - happy));
    float line = under(abs(e.y - shut), 0.0135, soft) * under(abs(e.x), 0.14, 0.01) * (1.0 - smoothstep(0.02, 0.12, open));
    col = mix(col, vec3(0.06, 0.05, 0.075), max(edge * 0.75, line * 0.92) * facing);

    // ---- Brows, a little anxious.
    vec2 b = vec2(abs(p.x) - ${f(FACE.brow[0])}, p.y - ${f(FACE.brow[1])} - (side > 0.0 ? uBrows.x : uBrows.z));
    float brow = under(abs(b.y + (side > 0.0 ? uBrows.y : uBrows.w) * b.x + 0.9 * b.x * b.x) + 0.35 * max(abs(b.x) - 0.09, 0.0), 0.021, soft * 1.4);
    col *= 1.0 - 0.47 * brow * facing;

    // ---- Cheeks, round where they are and not only from in front.
    vec3 k = vec3(abs(d.x), d.yz) - normalize(vec3(${f(FACE.cheek[0])}, ${f(FACE.cheek[1])} + 0.03 * happy, ${f(CHEEK_Z)}));
    float blush = min(1.0, 0.8 * uMood.x * exp(-dot(k, k) * 38.0)) * facing;
    col *= mix(vec3(1.0), vec3(1.05, 0.62, 0.6), blush);
    light = mix(light, 1.0, 0.8 * blush);

    // ---- A small mouth that is not sure about this.
    float wide = uMouth.y * (1.0 - 0.6 * uMouth.w), gape = uMouth.z;
    vec2 o = vec2(p.x, p.y - ${f(FACE.mouth[1])} - uMood.w * p.x);
    float t = clamp(o.x / wide, -1.0, 1.0);
    float arc = sqrt(1.0 - t * t);
    float middle = uMouth.x * o.x * o.x - 0.005 * sin(o.x * 34.0) * (1.0 - min(1.0, gape * 6.0));
    float top = middle + 0.32 * gape * arc, bottom = middle - 0.68 * gape * arc;
    float mouth = under(o.y, top, soft) * under(bottom, o.y, soft) * under(abs(o.x), wide, soft) * min(1.0, gape * 40.0);
    float tongue = under(length(vec2(o.x / (wide * 0.62), (o.y - middle + 0.72 * gape) / (0.42 * gape + 0.001))), 1.0, soft * 12.0) * smoothstep(0.02, 0.06, gape);
    col = mix(col, mix(vec3(0.17, 0.05, 0.075), vec3(0.85, 0.36, 0.36), tongue), mouth * facing);
    float lip = under(min(abs(o.y - top), abs(o.y - bottom)), 0.017, soft) * step(abs(o.x), wide);
    // The corners, a little deeper than the rest of it.
    float corner = length(vec2(abs(o.x) - wide, o.y - uMouth.x * wide * wide));
    lip = max(lip, under(corner, 0.018, soft));
    light *= 1.0 - 0.13 * exp(-corner * corner * 900.0);
    col = mix(col, vec3(0.05, 0.035, 0.06), lip * 0.88 * facing);
    plain *= 1.0 - max(mouth, lip) * facing;
    light = mix(light, 1.0, max(mouth, lip) * facing);
    // On its nose somebody has been sitting for a long time.
    plain *= 1.0 - 0.45 * (1.0 - smoothstep(0.09, 0.2, r));
  }

  light *= 1.0 + plain * (0.75 * broadly.w + 0.95 * dust.w + 0.8 * grain.w);
  m.colour = max(col * light, 0.0);
  m.slope = plain * (broadly.xyz * 0.5 + dust.xyz * 0.95 + grain.xyz * 0.9);
  if (vTone.y > 0.5) {
    m.colour = vec3(0.72, 0.7, 0.68) * (1.0 + vTone.x + grain.w);
    m.slope = grain.xyz;
  }
  return m;
}`;

/** How bright the dust is: what the sky draws, against a sun that is twice as bright as white. */
const ALBEDO = 0.5;

const FRAGMENT_COLOR = /* glsl */ `
#include <color_fragment>
Moon moon = moonSkin(normalize(vMoon));
diffuseColor.rgb = moon.colour * ${f(ALBEDO)};`;

const FRAGMENT_NORMAL = /* glsl */ `
#include <normal_fragment_maps>
{
  vec3 n = normalize(vGround);
  moonNormal = normalize(n - (moon.slope - n * dot(moon.slope, n)));
  normal = normalize(normalMatrix * moonNormal);
}`;

const FRAGMENT_OUT = /* glsl */ `
{
  vec3 albedo = max(diffuseColor.rgb, vec3(0.01));
  vec3 light = outgoingLight / albedo;
  vec3 d = normalize(vMoon);
  #ifdef SUN_SHADOWS
    // Dust sends light back the way it came: full, it is a flat bright disc to its very edge.
    float full = max(uSunColor.r, 0.001);
    vec3 level = light / full;
    light *= mix(1.0, pow(clamp(dot(level, vec3(0.3333)), 0.02, 1.0), -0.22), 0.8);
    // But this one is a toy as well, and round: seen whole, it darkens a little towards its edge.
    {
      vec3 V = cameraPosition - vLitWorldPos;
      float far = length(V);
      float rim = 1.0 - max(dot(normalize((vec4(normal, 0.0) * viewMatrix).xyz), V / far), 0.0);
      light *= 1.0 - 0.34 * rim * rim * rim * smoothstep(40.0, 110.0, far / uMetre);
    }
    // Once it has a face, it turns enough of it to the light to be seen (render/sky/moon.ts).
    vec3 least = vec3(1.0, 0.97, 0.9) * (full * (0.5 + 0.3 * d.y));
    light = mix(light, max(light, least), 0.85 * smoothstep(0.0, 0.5, d.z));
    // Behind its head there is starlight, and that comes in low: from one side wherever one stands, so
    // that every dent has a bright edge and a dark one, and whoever drives there sees what on.
    float behind = 1.0 - smoothstep(-0.25, 0.2, d.z);
    vec3 low = normalize(d * 0.4 + normalize(vec3(-d.y, d.x, 0.0) + 1e-4));
    float rake = max(dot(moonNormal, low), 0.0);
    vec3 stars = vec3(0.52, 0.64, 1.0) * (full * (0.035 + 0.62 * rake * rake) * (1.0 + 1.4 * vTone.x));
    // By day it gives a hand as well, for whoever is near enough to have use of an edge; not in its face.
    float by = 1.0 - smoothstep(35.0, 120.0, length(cameraPosition - vLitWorldPos) / uMetre);
    light *= mix(1.0, clamp(0.5 + 1.35 * rake, 0.45, 1.5) * (1.0 + 0.9 * vTone.x), by * (1.0 - 0.75 * smoothstep(0.3, 0.75, d.z)));
    light = max(light, stars * behind);
    if (uGuest.w > 0.0) {
      vec3 off = (d - uGuest.xyz) * uAhead.w;
      float along = dot(off, uAhead.xyz), across = length(off - uAhead.xyz * along);
      light *= 1.0 - 0.62 * uGuest.w * (1.0 - smoothstep(0.35, 1.0, length(vec2(along / 2.5, across / 1.45))));
    }
    outgoingLight = albedo * light;
    // Eyes are wet: they have home in them.
    if (moon.wet > 0.01) {
      vec3 N = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
      vec3 V = normalize(cameraPosition - vLitWorldPos);
      float edge = 1.0 - max(dot(N, V), 0.0);
      vec3 mirror = reflect(-V, N);
      vec3 seen = uAway.w > 0.0 ? skyOut(mirror, N) * 2.4 : vec3(0.02, 0.03, 0.06);
      outgoingLight += moon.wet * seen * (0.25 + 0.75 * edge * edge);
      outgoingLight = mix(outgoingLight, vec3(1.0, 0.98, 0.94) * (full * 0.62), moon.glint);
    }
  #else
    outgoingLight = mix(outgoingLight, vec3(1.0, 0.98, 0.94), moon.glint);
  #endif
}
#include <opaque_fragment>`;

export function moonSkin(face: MoonFace): Material {
  const m = createLitMaterial({ name: 'moon' });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, face);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <beginnormal_vertex>', VERTEX_NORMAL)
      .replace('#include <begin_vertex>', 'vec3 transformed = moonAt;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
      .replace('#include <color_fragment>', FRAGMENT_COLOR)
      .replace('#include <normal_fragment_maps>', FRAGMENT_NORMAL)
      .replace('#include <opaque_fragment>', FRAGMENT_OUT);
  };
  return m;
}
