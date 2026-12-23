/**
 * The puppets' two programs: one lit like everything else in the city (render/litMaterial.ts) and
 * one that draws them into the sun's near shadow cascade. Both place every vertex from the puppet's
 * row of the pose and look textures (layout.ts), so the crowd, the named cast, the dogs and the
 * things people hold share them.
 *
 * Shade in a street at the golden hour is dark and blue, and people have to read there: the
 * fragment shader adds what a film crew would, a soft fill proportional to the light that is there
 * anyway, a rim from the sky, and a small highlight on glossy things.
 */
import { BackSide, DataTexture, FloatType, NearestFilter, RGBAFormat, ShaderMaterial, type IUniform, type Material, type Side, type Texture } from 'three';
import { createLitMaterial } from '../../../render/litMaterial';
import { COTTON_GLSL, FACE_GLSL, PRINT_GLSL } from './face.glsl';
import { MODE } from './geometry';
import { KIND, LOOK, LOOK_TEXELS, NODE, POSE_TEXELS, REST, T_FACE, T_HANDS, T_LIMBS, T_MISC, T_NODES, T_ROOT, T_SKIRT } from './layout';

const f = (x: number) => x.toFixed(5);

const PLACE_PARS = /* glsl */ `
uniform highp sampler2D uPose;
uniform highp sampler2D uLook;
uniform highp sampler2D uShapes;
/** Metres a pixel covers at a metre's distance, over the mesh's scale (0 in the shadow pass). */
uniform float uPixel;
attribute vec4 aPart;
attribute vec4 aSkin;
attribute float aRow;
attribute vec4 aPick;
#define PP_POSE(row, i) texelFetch(uPose, ivec2(i, row), 0)
#define PP_LOOK(row, i) texelFetch(uLook, ivec2(i, row), 0)

void ppAffine(int row, int i, inout vec3 p, inout vec3 n) {
  vec4 a = PP_POSE(row, i), b = PP_POSE(row, i + 1), c = PP_POSE(row, i + 2);
  vec4 q = vec4(p, 1.0);
  p = vec3(dot(a, q), dot(b, q), dot(c, q));
  n = vec3(dot(a.xyz, n), dot(b.xyz, n), dot(c.xyz, n));
}
// How far the build pushes the body out at a height, and its slope.
float ppGirthAt(float y, vec3 b) {
  vec3 off = (vec3(y) - vec3(0.84, 0.6, 0.42)) / vec3(0.17, 0.13, 0.12), w = exp(-off * off);
  return dot(w, b) / (w.x + w.y + w.z);
}
void ppHead(int row, inout vec3 p, inout vec3 n) {
  vec4 h = PP_LOOK(row, ${LOOK.head});
  vec3 q = p - vec3(0.0, ${f(REST.headUp)}, 0.0);
  float low = smoothstep(0.0, 1.0, -q.y / ${f(REST.headH)});
  vec3 s = vec3(h.x, h.y, h.z) * vec3(1.0 + h.w * 0.24 * low, 1.0, 1.0 + h.w * 0.16 * low);
  p = q * s + vec3(0.0, ${f(REST.headUp)} * h.y, 0.0);
  n = normalize(n / s);
}
struct Puppet { vec3 p; vec3 n; vec3 rest; int ink; int mode; float gloss; float ao; };

Puppet ppPlace(int row) {
  Puppet o;
  o.p = position;
  o.n = normal;
  o.rest = position;
  o.ink = int(aSkin.x + 0.5);
  o.mode = int(aSkin.y + 0.5);
  o.gloss = aSkin.z;
  o.ao = aSkin.w;
  int kind = int(aPart.x + 0.5);

  if (kind == ${KIND.hose}) {
    int li = ${T_LIMBS} + int(aPart.y + 0.5) * 4;
    vec4 A = PP_POSE(row, li), B = PP_POSE(row, li + 1), C = PP_POSE(row, li + 2), D = PP_POSE(row, li + 3);
    float zone = aPart.z, w = aPart.w, cut = D.w;
    float t = zone < 0.5 ? clamp(w, 0.0, 1.0) * cut : cut + min(w, 1.0) * (1.0 - cut);
    float u = 1.0 - t;
    vec3 P = A.xyz * (u * u * u) + B.xyz * (3.0 * u * u * t) + C.xyz * (3.0 * u * t * t) + D.xyz * (t * t * t);
    vec3 T = (B.xyz - A.xyz) * (u * u) + (C.xyz - B.xyz) * (2.0 * u * t) + (D.xyz - C.xyz) * (t * t);
    T = normalize(T + vec3(0.0, -1e-5, 0.0));
    // The curve's own plane gives a frame that never flips; a straight hose takes any.
    vec3 chord = D.xyz - A.xyz;
    // (And a hose of no length as well. Whoever leaves is a row of noughts for the rest of that frame, which
    // should come to nothing in one point: with a frame that is no number, their arms and legs were triangles
    // from nowhere to nowhere, and what a graphics card makes of those can lie across the whole screen.)
    vec3 ref = cross(chord, B.xyz + C.xyz - A.xyz - D.xyz);
    ref += (1e-3 * dot(chord, chord) + 1e-9) * vec3(0.3, 0.1, 1.0);
    ref -= T * dot(ref, T);
    float bent = dot(ref, ref);
    vec3 N1 = bent > 1e-30 ? ref * inversesqrt(bent) : normalize(cross(T, abs(T.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
    vec3 N2 = cross(T, N1);
    float r = mix(A.w, B.w, t);
    vec3 dir = N1 * position.x + N2 * position.y;
    o.n = dir;
    if (zone < 0.5) {
      vec4 cuts = PP_LOOK(row, ${LOOK.cuts});
      float flare = aPart.y < 1.5 ? cuts.x : cuts.y;
      r *= cut < 0.02 ? 0.0 : (w > 1.5 ? 0.92 : C.w * (1.0 + flare * w * max(w, 0.0)));
      if (w > 1.5) o.ao *= 0.72;
      if (w < 0.0) {
        P += T * r * sin(w * 1.5708);
        o.n = dir * cos(w * 1.5708) + T * sin(w * 1.5708);
        r *= cos(w * 1.5708);
      }
    } else if (w > 1.0) {
      float cap = (w - 1.0) * 1.5708;
      P += T * r * sin(cap);
      o.n = dir * cos(cap) + T * sin(cap);
      r *= cos(cap);
    }
    // Never thinner than a hair on the screen. (Whose metres are a good many of the body's own units if
    // that is small, and next to nothing of the Moon's.)
    vec4 root = PP_POSE(row, ${T_ROOT});
    vec4 far = modelViewMatrix * vec4(root.w, PP_POSE(row, ${T_ROOT + 1}).w, PP_POSE(row, ${T_ROOT + 2}).w, 1.0);
    if (r > 0.0) r = max(r, -far.z * uPixel * 0.62 / max(length(root.xyz), 1e-9));
    o.p = P + dir * r;
    o.rest = vec3(t, length(chord), zone);
    // Dark where the hose leaves the body.
    o.ao *= 1.0 - 0.35 * exp(-t * 14.0);
  } else if (kind == ${KIND.torso}) {
    vec4 body = PP_LOOK(row, ${LOOK.body});
    vec4 cuts = PP_LOOK(row, ${LOOK.cuts});
    float y = position.y, r0 = aPart.z;
    float g = ppGirthAt(y, body.xyz);
    float dg = (ppGirthAt(y + 0.01, body.xyz) - ppGirthAt(y - 0.01, body.xyz)) * 50.0;
    float nr = length(normal.xz);
    if (nr > 1e-3) o.n = vec3(normal.x, normal.y * g - nr * r0 * dg, normal.z);
    o.p.xz *= g;
    o.p.z *= body.w;
    o.n.z /= body.w;
    float belly = exp(-(y - 0.59) * (y - 0.59) / 0.0225);
    float ahead = r0 > 1e-4 ? smoothstep(-0.4, 1.0, position.z / r0) : 0.0;
    o.p.z += cuts.z * belly * ahead;
    o.n.y += cuts.z * ahead * belly * (y - 0.59) * 40.0 * max(0.0, o.n.z);
    vec3 p2 = o.p, n2 = o.n;
    float w = smoothstep(0.46, 0.82, y);
    ppAffine(row, ${T_NODES + NODE.hips * 3}, o.p, o.n);
    ppAffine(row, ${T_NODES + NODE.chest * 3}, p2, n2);
    o.p = mix(o.p, p2, w);
    o.n = mix(o.n, n2, w);
  } else if (kind == ${KIND.skirt}) {
    vec4 body = PP_LOOK(row, ${LOOK.body});
    vec4 cuts = PP_LOOK(row, ${LOOK.cuts});
    vec4 sk = PP_LOOK(row, ${LOOK.skirt});
    vec4 sway = PP_POSE(row, ${T_SKIRT});
    float s = aPart.z, lining = aPart.y;
    float waist = ${f(REST.waistY + 0.045)};
    if (sk.x < 0.01) {
      o.p = vec3(0.0, waist, 0.0);
    } else {
      float g = ppGirthAt(waist, body.xyz);
      vec2 dir = normalize(position.xz);
      float ang = atan(dir.x, dir.y);
      float flare = sk.y + sway.z;
      float r = aPart.w * 1.075 * g + flare * s * (1.25 - 0.25 * s) - lining * 0.014;
      float fold = cos(ang * 7.0) * 0.045 * flare * s * s * 2.2;
      r += fold;
      float depth = mix(body.w, 1.0, 0.5 * s);
      o.p = vec3(dir.x * r, waist - sk.x * s + sway.w * s * s, dir.y * r * depth + cuts.z * (1.0 - 0.55 * s) * smoothstep(-0.4, 1.0, dir.y));
      o.p.xz += sway.xy * s * s;
      o.n = normalize(vec3(dir.x * sk.x, flare, dir.y * sk.x)) * (lining > 0.5 ? -1.0 : 1.0);
      o.ink = int(sk.z + 0.5);
      o.rest = vec3(position.x, waist - sk.x * s, position.z);
      o.ao *= lining > 0.5 ? 0.6 : 0.78 + 0.22 * smoothstep(0.0, 0.25, s);
    }
    ppAffine(row, ${T_NODES + NODE.hips * 3}, o.p, o.n);
  } else if (kind == ${KIND.head}) {
    int which = int(aPart.y + 0.5);
    vec4 sizes = PP_LOOK(row, ${LOOK.sizes});
    if (o.mode == ${MODE.face}) o.rest = (position - vec3(0.0, ${f(REST.headUp)}, 0.0)) / vec3(${f(REST.headW)}, ${f(REST.headH)}, ${f(REST.headD)});
    else if (which == 2) {
      vec3 at = vec3(0.0, ${f(REST.headUp - 0.045)}, ${f(REST.headD * 0.985)});
      o.p = at + (position - at) * sizes.z;
    } else {
      vec3 at = vec3(sign(position.x) * ${f(REST.headW * 0.96)}, ${f(REST.headUp - 0.03)}, -0.012);
      o.p = at + (position - at) * sizes.w;
    }
    o.ao *= 1.0 - 0.30 * (1.0 - smoothstep(-0.02, 0.10, position.y));
    ppHead(row, o.p, o.n);
    ppAffine(row, ${T_NODES + NODE.head * 3}, o.p, o.n);
  } else if (kind == ${KIND.finger}) {
    int hand = int(aPart.y + 0.5), finger = int(aPart.z + 0.5);
    float s = aPart.w;
    vec4 h = PP_POSE(row, ${T_HANDS} + hand);
    vec3 at; float ang, curl;
    if (finger == 0) { at = vec3(0.046, 0.102, 0.002); ang = 0.07 + 0.34 * h.x; curl = h.y; }
    else if (finger == 1) { at = vec3(0.0, 0.116, 0.0); ang = 0.0; curl = h.z; }
    else if (finger == 2) { at = vec3(-0.046, 0.101, 0.002); ang = -0.07 - 0.36 * h.x; curl = h.z; }
    else { at = vec3(0.054, 0.042, 0.010); ang = 0.55 + 0.70 * h.x; curl = h.w; }
    // Bend towards the palm, then fan out.
    float cb = curl * (finger == 3 ? 1.25 : 2.0), cc = cos(cb), cs = sin(cb);
    o.p = vec3(o.p.x, o.p.y * cc - o.p.z * cs, o.p.y * cs + o.p.z * cc);
    o.n = vec3(o.n.x, o.n.y * cc - o.n.z * cs, o.n.y * cs + o.n.z * cc);
    float a = ang * s, ca = cos(a), sa = sin(a);
    o.p = vec3(o.p.x * ca + o.p.y * sa, o.p.y * ca - o.p.x * sa, o.p.z) + vec3(at.x * s, at.y, at.z);
    o.n = vec3(o.n.x * ca + o.n.y * sa, o.n.y * ca - o.n.x * sa, o.n.z);
    ppAffine(row, hand == 0 ? ${T_NODES + NODE.handL * 3} : ${T_NODES + NODE.handR * 3}, o.p, o.n);
  } else if (kind == ${KIND.slot}) {
    int slot = int(aPart.y + 0.5);
    vec4 slots = PP_LOOK(row, ${LOOK.slots});
    float variant = slot == 0 ? slots.x : slot == 1 ? slots.y : slot == 2 ? slots.z : aPick.x;
    ivec2 at = ivec2(int(aPart.z + 0.5), int(variant + 0.5));
    vec4 a = texelFetch(uShapes, at, 0), b = texelFetch(uShapes, at + ivec2(1, 0), 0);
    int code = int(a.w + 0.5);
    int node = code & 15;
    o.ink = (code >> 4) & 15;
    o.mode = code >> 8;
    o.p = a.xyz;
    o.n = b.xyz;
    o.rest = a.xyz;
    o.gloss = floor(b.w) * 0.1;
    o.ao = fract(b.w) * 1.02;
    if (slot > 2) {
      o.p *= aPick.z;
      if (aPick.y > -0.5) node = int(aPick.y + 0.5);
    }
    if (node == ${NODE.head}) ppHead(row, o.p, o.n);
    ppAffine(row, ${T_NODES} + node * 3, o.p, o.n);
  } else {
    int node = int(aPart.y + 0.5), other = int(aPart.z + 0.5);
    float w = aPart.w;
    if (node == ${NODE.head} && other == node) ppHead(row, o.p, o.n);
    vec3 p2 = o.p, n2 = o.n;
    ppAffine(row, ${T_NODES} + node * 3, o.p, o.n);
    if (w > 0.0) {
      ppAffine(row, ${T_NODES} + other * 3, p2, n2);
      o.p = mix(o.p, p2, w);
      o.n = mix(o.n, n2, w);
    }
  }
  ppAffine(row, ${T_ROOT}, o.p, o.n);
  o.n = normalize(o.n + vec3(0.0, 1e-6, 0.0));
  return o;
}
`;

const VERTEX_PARS = /* glsl */ `
varying vec3 vInkA;
varying vec3 vInkB;
varying vec3 vRest;
/** Gloss, baked darkness, print scale. */
varying vec3 vTone;
/** Mode, row, print. */
flat varying ivec3 vTag;
/** More fill light than everybody else, and a glow of its own. */
flat varying vec2 vOwn;
${PLACE_PARS}`;

const VERTEX_BODY = /* glsl */ `
int ppRow = int(aRow + 0.5);
Puppet pup = ppPlace(ppRow);
vec3 objectNormal = pup.n;
{
  vec4 ink = PP_LOOK(ppRow, pup.ink);
  vInkA = ink.rgb;
  vInkB = ink.rgb;
  vRest = pup.rest;
  vTone = vec3(pup.gloss + ink.a, pup.ao, 1.0);
  vOwn = PP_POSE(ppRow, ${T_MISC}).xy;
  int print = 0;
  vec4 prints = PP_LOOK(ppRow, ${LOOK.prints});
  bool lower = pup.mode == ${MODE.bottom} || (pup.mode == ${MODE.skirt} && pup.ink >= 3);
  if (pup.mode == ${MODE.top} || pup.mode == ${MODE.sleeve} || pup.mode == ${MODE.skirt} || lower) {
    bool leg = pup.mode == ${MODE.sleeve} && aPart.y > 1.5;
    lower = lower || leg;
    print = int((lower ? prints.z : prints.x) + 0.5);
    vTone.z = max(0.2, lower ? prints.w : prints.y);
    vInkB = PP_LOOK(ppRow, lower ? 4 : 2).rgb;
    // Along a hose a print that is made of blots needs something to go by.
    if (print == 16 && int(aPart.x + 0.5) == ${KIND.hose}) vRest = vec3(position.x * 0.12 + aPart.y * 1.7, pup.rest.x * pup.rest.y, position.y * 0.12);
    // Dungarees make the trousers.
    if (!lower && print == 5) vInkB = PP_LOOK(ppRow, 3).rgb;
  } else if (pup.mode == ${MODE.bare}) {
    vInkB = PP_LOOK(ppRow, 6).rgb;
    vTone.z = aPart.y > 1.5 && aPart.y < 3.5 ? PP_LOOK(ppRow, ${LOOK.slots}).w : 0.0;
  } else if (pup.mode == ${MODE.knit}) {
    vInkB = PP_LOOK(ppRow, pup.ink + 1).rgb;
    // Along a hose the wool is measured by the metre, on anything else by its height.
    if (int(aPart.x + 0.5) == ${KIND.hose}) vRest = vec3(atan(aPart.w > 1.0 ? 0.0 : position.y, position.x) * 0.06, pup.rest.x * pup.rest.y, 0.0);
  } else if (pup.mode == ${MODE.cotton}) {
    // A finger, the cuff, or the hand itself, whose lines are drawn for a right one.
    bool finger = int(aPart.x + 0.5) == ${KIND.finger};
    print = finger ? 1 : position.y < 0.008 ? 2 : 0;
    if (!finger && int(aPart.y + 0.5) == ${NODE.handL}) vRest.x = -vRest.x;
  }
  vTag = ivec3(pup.mode, ppRow, print);
}
#ifdef USE_TANGENT
  vec3 objectTangent = vec3(tangent.xyz);
#endif`;

const FRAGMENT_PARS = /* glsl */ `
uniform highp sampler2D uPose;
uniform highp sampler2D uLook;
uniform sampler2D uSigns;
/** Fill, rim, highlight, glow. */
uniform vec4 uStudio;
varying vec3 vInkA;
varying vec3 vInkB;
varying vec3 vRest;
varying vec3 vTone;
flat varying ivec3 vTag;
flat varying vec2 vOwn;
#define PP_POSE(row, i) texelFetch(uPose, ivec2(i, row), 0)
#define PP_LOOK(row, i) texelFetch(uLook, ivec2(i, row), 0)
#define PP_FACE ${T_FACE}
${FACE_GLSL}
${PRINT_GLSL}
${COTTON_GLSL}
`;

const FRAGMENT_COLOR = /* glsl */ `
#include <color_fragment>
float ppGlow = 0.0;
{
  vec3 c = vInkA;
  int mode = vTag.x;
  if (mode == ${MODE.face}) c = ppFace(vInkA, vRest, vTag.y);
  else if (mode == ${MODE.top} || mode == ${MODE.bottom} || mode == ${MODE.skirt}) c = ppPrint(vTag.z, vTone.z, vRest, vInkA, vInkB);
  else if (mode == ${MODE.sleeve}) {
    // Sleeves and trouser legs carry on the prints that make sense on a hose.
    if (vTag.z == 1) {
      float x = vRest.x * vRest.y / (0.105 * vTone.z);
      c = mix(vInkA, vInkB, ppBand(x + 0.25, fwidth(x)));
    } else if (vTag.z == 4) {
      float x = vRest.x * vRest.y / (0.0628 * vTone.z);
      c = mix(vInkA, vInkB, 0.25 + 0.5 * ppBand(x, fwidth(x)));
    } else if (vTag.z == 5 && vTone.z > 1.5) {
      vec2 g = vec2(vRest.x * vRest.y / 0.0785, 0.0);
      c *= mix(vec3(1.0), vec3(0.62, 0.5, 0.5), 0.25 + 0.5 * ppBand(g.x, fwidth(g.x)));
    }
  } else if (mode == ${MODE.bare}) {
    // Socks.
    float w = ppWide(vRest.x);
    c = mix(vInkA, vInkB, vTone.z > 0.0 ? smoothstep(-w, w, vRest.x - (1.0 - vTone.z)) : 0.0);
  } else if (mode == ${MODE.sign}) {
    vec4 cell = PP_LOOK(vTag.y, ${LOOK.sign});
    // The painted card is 0.6 by 0.4 m, its middle cell.z up the stick.
    vec2 uv = (cell.xy + clamp(vec2(vRest.x / 0.6, (vRest.y - cell.z) / 0.4) + 0.5, 0.004, 0.996)) / 8.0;
    vec4 ink = texture2D(uSigns, vec2(uv.x, 1.0 - uv.y));
    c = mix(vInkA, ink.rgb, ink.a);
  } else if (mode == ${MODE.glow}) ppGlow = 1.0;
  else if (mode == ${MODE.knit}) {
    // Two colours in broad stripes, and close up the stitches: rows of little Vs.
    float y = vRest.y / 0.15;
    c = mix(vInkA, vInkB, ppBand(y, fwidth(y)));
    vec2 st = vec2(vRest.x + vRest.z, vRest.y) / vec2(0.022, 0.018);
    st.y += abs(fract(st.x) - 0.5) * 1.1;
    float w = max(fwidth(st.x), fwidth(st.y));
    c *= 1.0 - 0.34 * (1.0 - smoothstep(0.15, 0.55, w)) * (1.0 - smoothstep(0.0, 0.3, min(abs(fract(st.y) - 0.5), abs(fract(st.x) - 0.02) * 1.4)));
  } else if (mode == ${MODE.cotton}) c *= ppCotton(vTag.z, vRest, length(vViewPosition) * length(dFdx(vRest)) / max(1e-9, length(dFdx(vViewPosition))));
  diffuseColor.rgb = c * vTone.y;
}`;

const FRAGMENT_STUDIO = /* glsl */ `
{
  vec3 V = normalize(vViewPosition);
  vec3 N = normalize(normal);
  vec3 albedo = max(diffuseColor.rgb, vec3(0.02));
  vec3 around = reflectedLight.indirectDiffuse / albedo;
  // The fill is a studio's, half way to white: under a blue sky skin would go grey.
  vec3 fill = mix(around, vec3(dot(around, vec3(0.2126, 0.7152, 0.0722))) * vec3(1.06, 1.0, 0.92), 0.6);
  vec3 sunny = reflectedLight.directDiffuse / albedo;
  float edge = 1.0 - max(dot(N, V), 0.0);
  float gloss = clamp(vTone.x, 0.0, 1.0);
  float rim = edge * edge * edge;
  outgoingLight += diffuseColor.rgb * fill * (uStudio.x + vOwn.x) * (0.55 + 0.45 * (1.0 - edge));
  outgoingLight += (fill * uStudio.y + sunny * 0.10) * rim * (0.35 + gloss);
  #ifdef SUN_SHADOWS
    // The light that casts the shadows: the sun, or the Moon in its place.
    vec3 H = normalize(V + (viewMatrix * vec4(uKeyDir, 0.0)).xyz);
    outgoingLight += sunny * pow(max(dot(N, H), 0.0), 48.0) * gloss * uStudio.z;
  #endif
  outgoingLight += vInkA * ppGlow * uStudio.w + diffuseColor.rgb * vOwn.y;
}
#include <opaque_fragment>`;

export interface PuppetUniforms {
  uPose: IUniform<DataTexture>;
  uLook: IUniform<DataTexture>;
  uShapes: IUniform<DataTexture>;
  uSigns: IUniform<Texture | null>;
  uPixel: IUniform<number>;
  uStudio: IUniform<{ x: number; y: number; z: number; w: number }>;
  [name: string]: IUniform;
}

export interface PuppetMaterials {
  readonly uniforms: PuppetUniforms;
  readonly lit: Material;
  /** Draws into the near shadow cascade (three's scene override is refused, see below). */
  readonly shadow: Material;
  /** How many times nearer the lens of the last picture brought everything than the one that is driven with (list.ts, measurePixel). */
  zoom: number;
  dispose(): void;
}

/** The studio lights: fill and rim over the sky's own light, the sun's highlight, and lamps' glow. */
export const STUDIO = { fill: 0.55, rim: 0.85, highlight: 0.55, glow: 1.6 };

export function createPuppetMaterials(pose: DataTexture, look: DataTexture, shapes: DataTexture, signs: Texture | null, name = 'puppet', side?: Side): PuppetMaterials {
  const uniforms: PuppetUniforms = {
    uPose: { value: pose },
    uLook: { value: look },
    uShapes: { value: shapes },
    uSigns: { value: signs },
    uPixel: { value: 0.001 },
    uStudio: { value: { x: STUDIO.fill, y: STUDIO.rim, z: STUDIO.highlight, w: STUDIO.glow } },
  };
  const lit = createLitMaterial({ name, side });
  lit.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERTEX_PARS}`)
      .replace('#include <beginnormal_vertex>', VERTEX_BODY)
      .replace('#include <begin_vertex>', 'vec3 transformed = pup.p;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAGMENT_PARS}`)
      .replace('#include <color_fragment>', FRAGMENT_COLOR)
      .replace('#include <opaque_fragment>', FRAGMENT_STUDIO);
  };
  const shadow = new ShaderMaterial({
    name: `${name}-shadow`,
    uniforms: { ...uniforms, uPixel: { value: 0 } },
    vertexShader: `${PLACE_PARS}\nvoid main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(ppPlace(int(aRow + 0.5)).p, 1.0); }`,
    fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
    colorWrite: false,
    side: BackSide,
    polygonOffset: true,
    polygonOffsetFactor: 1.5,
    polygonOffsetUnits: 2,
  });
  // The shadow pass draws the scene with an override material, which would cast everybody's rest pose.
  shadow.allowOverride = false;
  return {
    uniforms,
    zoom: 1,
    lit,
    shadow,
    dispose() {
      lit.dispose();
      shadow.dispose();
    },
  };
}

/** A float texture with a row for each puppet. */
export function rowTexture(texels: number, rows: number): { data: Float32Array; texture: DataTexture } {
  const data = new Float32Array(texels * rows * 4);
  const texture = new DataTexture(data, texels, rows, RGBAFormat, FloatType);
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return { data, texture };
}

export const poseTexture = (rows: number) => rowTexture(POSE_TEXELS, rows);
export const lookTexture = (rows: number) => rowTexture(LOOK_TEXELS, rows);

/** What a pixel covers (for `uPixel`): `scale` is the mesh's metres per world unit. */
export function pixelSize(fovDegrees: number, heightPixels: number, scale: number): number {
  return ((2 * Math.tan((fovDegrees * Math.PI) / 360)) / Math.max(1, heightPixels)) * scale;
}
