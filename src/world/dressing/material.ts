/**
 * One program for everything put on the city's walls, roofs and yards, signs and screens included (VISION §8: few
 * programs, one atlas). It is the shared lit material with what builder.ts writes into its vertices in front of the
 * lighting: paint, the signs' atlas, leaves, turning fans, and whatever shines by itself.
 *
 * Which of these a triangle is (`KIND`) is the same for all its vertices, so a branch on it is taken by whole
 * triangles; textures are read with gradients taken before the branches.
 */
import * as THREE from 'three';
import { createLitMaterial, planetLighting } from '../../render/litMaterial';
import { windowUniforms } from '../buildings/windows';
import { groundTexture } from '../roads/view';
import { ATLAS_UNITS, PAD, SIGN_ATLAS } from '../signs/atlas';
import { FOLD_REACH, PETALS, SMALL, type DressArrays } from './builder';

const plainTexel = (r: number, g: number, b: number): THREE.DataTexture => {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
};

/** What every dressing mesh shares. */
export interface DressingUniforms {
  /** The signs' atlas; a plain texel until it is painted. */
  uSigns: THREE.IUniform<THREE.Texture>;
  /** The latest photograph over the news strip (signs/board.ts), and whether there is one. */
  uBoard: THREE.IUniform<THREE.Texture>;
  uPhoto: THREE.IUniform<number>;
  uFame: THREE.IUniform<number>;
  /** Where dressing begins and ends to fold away, m from the eye; where what is small does. */
  uFoldAt: THREE.IUniform<THREE.Vector4>;
}

export function dressingUniforms(): DressingUniforms {
  return {
    uSigns: { value: plainTexel(150, 140, 125) },
    uBoard: { value: plainTexel(30, 36, 70) },
    uPhoto: { value: 0 },
    uFame: { value: 0 },
    uFoldAt: { value: new THREE.Vector4(150, 205, 75, 102) },
  };
}

const f = (v: number) => v.toFixed(6);
const linear = (hex: number) => {
  const c = new THREE.Color(hex);
  return `vec3(${f(c.r)}, ${f(c.g)}, ${f(c.b)})`;
};
const A = SIGN_ATLAS;
const U = ATLAS_UNITS;

const VERTEX_DECLARE = /* glsl */ `
uniform float uTime;
uniform float uFame;
uniform vec4 uFoldAt;
attribute vec4 aPaint;
attribute vec2 aPic;
attribute vec4 aFold;
varying vec4 vPaint;
varying vec2 vPic;
varying vec3 vDress;
flat varying float vKind;
flat varying float vClock;`;

const VERTEX_MAIN = /* glsl */ `
{
  vKind = floor(aFold.w * 127.0 + 0.5);
  float small = step(${f(SMALL - 0.5)}, vKind);
  vKind -= small * ${f(SMALL)};
  vClock = uTime;
  float unit = length(modelMatrix[0].xyz);
  vec3 paint = mix(aPaint.rgb / 12.92, pow((aPaint.rgb + 0.055) / 1.055, vec3(2.4)), step(0.04045, aPaint.rgb));
  vPaint = vec4(abs(vKind - 10.0) < 0.5 ? aPaint.rgb : paint, aPaint.a);
  vPic = aPic;
  vDress = position;
  if (abs(vKind - 3.0) < 0.5) {
    // The famous twin of a poster or a mural lies a fixed step under it.
    vPic.y += step(aPaint.a, uFame) * (aPic.y > ${f(A.muralTop)} ? ${f(A.shift.mural)} : ${f(A.shift.poster)});
  }
  if (abs(vKind - 5.5) < 0.6) {
    float phase = dot(position, vec3(0.61, 0.83, 0.47));
    transformed += normal * (aPaint.a * (0.10 * sin(uTime * 1.7 + phase) + 0.05 * sin(uTime * 3.1 + phase * 2.3)));
  }
  float away = distance((modelMatrix * vec4(position, 1.0)).xyz, cameraPosition) / unit;
  vec2 foldAt = mix(uFoldAt.xy, uFoldAt.zw, small);
  transformed += aFold.xyz * (${f(FOLD_REACH)} * smoothstep(foldAt.x, foldAt.y, away));
}`;

const FRAGMENT_DECLARE = /* glsl */ `
uniform sampler2D uSigns;
uniform sampler2D uBoard;
uniform sampler2D uGround;
uniform float uPhoto;
uniform float uFame;
uniform float uWindowNight;
varying vec4 vPaint;
varying vec2 vPic;
varying vec3 vDress;
flat varying float vKind;
flat varying float vClock;
const vec3 DRESS_PETALS[8] = vec3[8](${PETALS.map(linear).join(', ')});
float dressHash(float a, float b) { return fract(sin(a * 12.9898 + b * 78.233) * 43758.5453); }
// The atlas, never so small that a sign is mixed with its neighbours.
vec3 dressSign(vec2 at, vec2 gx, vec2 gy) {
  float texel = max(length(gx), length(gy)) * ${f(U)};
  float k = min(1.0, 11.0 / max(texel, 0.001));
  return textureGrad(uSigns, at, gx * k, gy * k).rgb;
}
// Where on the atlas a point of an advert is, itself or its famous twin.
vec2 dressAdvert(float i, float famous, vec2 p) {
  vec2 cell = vec2(mod(i, 7.0), floor(i / 7.0));
  return vec2(${f(A.board.x)}, ${f(A.board.y)} + famous * ${f(A.shift.advert)}) + cell * vec2(${f(A.board.w)}, ${f(A.board.h)})
    + ${f(PAD / U)} + p * vec2(${f(A.board.w - (2 * PAD) / U)}, ${f(A.board.h - (2 * PAD) / U)});
}`;

const FRAGMENT_MAIN = /* glsl */ `
{
  int kind = int(vKind + 0.5);
  // (Held to what a corner can say: a thing thinner than a pixel is asked for its colour far beside itself.)
  vec4 own = clamp(vPaint, 0.0, 1.0);
  float glow = own.a;
  vec3 paint = own.rgb;
  vec3 shine = vec3(0.0);
  vec2 gx = dFdx(vPic), gy = dFdy(vPic);
#ifdef DRESS_SUN
  float night = clamp((0.03 - dot(normalize(vLitWorldPos - uPlanetCenter), uSunDir)) / 0.18, 0.0, 1.0);
#else
  float night = 0.0;
#endif
  if (uWindowNight >= 0.0) night = uWindowNight;
  if (kind == 0) {
    shine = paint * (glow * night * 1.3);
  } else if (kind <= 3) {
    vec3 pic = dressSign(vPic, gx, gy);
    if (kind == 2) {
      // Tubes: their colour squared up, so the dark board stays dark while they bloom.
      shine = pic * (0.55 + 5.5 * night * max(max(pic.r, pic.g), pic.b));
      paint = pic * 0.35;
    } else {
      paint *= pic;
      shine = paint * (night * (kind == 1 ? glow : 0.25));
    }
  } else if (kind == 10) {
    // A billboard: its advert, its famous twin, or the latest photograph; three lamps along its foot.
    bool photo = uPhoto > vPaint.b;
    vec2 at = photo ? vPic * vec2(1.0, 0.8) : dressAdvert(floor(vPaint.r * 255.0 + 0.5), step(vPaint.g, uFame), vPic);
    vec2 k = photo ? vec2(1.0, 0.8) : vec2(${f(A.board.w)}, ${f(A.board.h)});
    paint = photo ? textureGrad(uBoard, at, gx * k, gy * k).rgb : dressSign(at, gx * k, gy * k);
    float lamps = 0.55 + 0.45 * cos(vPic.x * 18.85 + 3.1416), foot = clamp(vPic.y, 0.0, 1.0);
    shine = paint * (night * (0.5 + 1.1 * lamps * foot * foot + 0.35 * foot));
  } else if (kind == 4 || kind == 11) {
    // Lights in a grid: the picture is one colour to a lamp, and close by the lamps can be seen.
    vec2 grid = kind == 4 ? vec2(176.0, 88.0) : vec2(glow * 64.0 * 14.0, 13.0);
    float fine = max(length(gx * grid), length(gy * grid));
    float close = 1.0 - smoothstep(0.18, 0.55, fine);
    vec2 lamp = vPic * grid;
    vec2 p = mix(vPic, (floor(lamp) + 0.5) / grid, close);
    vec3 pic;
    if (kind == 11) {
      float run = p.x * glow * 64.0 / 11.5 + vClock * 0.13;
      float row = floor(mod(run, 3.0));
      vec2 k = vec2(glow * 64.0 / 11.5, 0.2 / 3.0);
      pic = textureGrad(uBoard, vec2(fract(run), 0.8 + (row + p.y) * k.y), gx * k, gy * k).rgb;
    } else {
      // The programme: a photograph, an advert, a photograph; each wipes the last away.
      float t = vClock * 0.13 + glow * 64.0, slide = floor(t);
      slide += step(p.x, (fract(t) - 0.95) * 20.0);
      if (mod(slide, 2.0) < 0.5) {
        pic = textureGrad(uBoard, p * vec2(1.0, 0.8), gx * vec2(1.0, 0.8), gy * vec2(1.0, 0.8)).rgb;
      } else {
        float i = floor(dressHash(slide, glow) * 13.99);
        pic = dressSign(dressAdvert(i, step(0.15 + 0.8 * dressHash(slide, glow + 3.0), uFame), p), gx * vec2(${f(A.board.w)}, ${f(A.board.h)}), gy * vec2(${f(A.board.w)}, ${f(A.board.h)}));
      }
    }
    vec2 q = fract(lamp) - 0.5;
    pic *= mix(1.0, 0.25 + 1.5 * (1.0 - smoothstep(0.28, 0.5, length(q))), close);
    shine = pic * mix(1.7, 1.25, night) + 0.004;
    paint = vec3(0.012);
  } else if (kind == 5) {
    paint *= 0.94 + 0.12 * texture2D(uGround, vPic * 3.0).g;
  } else if (kind == 6) {
    vec4 l1 = texture2D(uGround, vDress.xy * 0.43 + vDress.z * 0.21), l2 = texture2D(uGround, vDress.zy * 0.47 + vDress.x * 0.17);
    paint *= 0.74 + 0.7 * (l1.a + l2.a) * 0.5 + 0.35 * (l1.g - 0.4);
    if (vPic.x > 0.004) {
      // Flowers: a dot to a hand's breadth, as many as are out; far off, their colour on the leaves.
      vec2 bed = vec2(vDress.x + vDress.z * 0.71, vDress.y * 1.1 + vDress.z * 0.36 - vDress.x * 0.23) * 6.2;
      float px = length(fwidth(bed));
      float h = dressHash(floor(bed.x), floor(bed.y));
      float bud = step(h, vPic.x) * (1.0 - smoothstep(0.40 - max(px, 0.06), 0.40, length(fract(bed) - 0.5 - 0.22 * vec2(h - 0.5, fract(h * 7.31) - 0.5))));
      bud = mix(bud, vPic.x * 0.42, smoothstep(0.6, 1.3, px));
      paint = mix(paint, DRESS_PETALS[int(vPic.y * 8.0)] * (0.8 + 0.4 * fract(h * 13.7)), bud);
    }
  } else if (kind == 7) {
    shine = paint * (0.25 + 5.5 * night) * glow;
  } else if (kind == 8) {
    // Five blades turning behind rings of wire.
    vec2 q = vPic * 2.0 - 1.0;
    float r = length(q), px = max(max(length(gx), length(gy)) * 2.0, 1e-4);
    float blade = 0.5 + 0.5 * cos((atan(q.y, q.x) + vClock * 5.0 + r * 0.9) * 5.0);
    float disc = 1.0 - smoothstep(0.86 - px, 0.86 + px, r);
    float wire = mix(0.35, smoothstep(0.42, 0.5, abs(fract(r * 7.0) - 0.5)), 1.0 - smoothstep(0.03, 0.12, px));
    vec3 inside = mix(vec3(0.02), vec3(0.24, 0.25, 0.25), smoothstep(0.45, 0.75, blade) * step(0.2, r));
    paint = mix(paint, mix(inside, paint * 0.7, wire * 0.6), disc);
  } else if (kind == 9) {
    vec4 w = texture2D(uGround, vPic * 4.0 + vec2(vClock * 0.021, vClock * 0.013)), v = texture2D(uGround, vPic * 6.0 - vec2(vClock * 0.017, vClock * 0.027));
    float caustic = 1.0 - smoothstep(0.0, 0.06, abs(w.g - v.g));
    paint *= 0.85 + 0.45 * caustic;
    // Lit from under the water, where it is lit; and the sky in it, the more so the flatter it is looked at.
    shine = paint * (0.12 * (1.0 - night) + 0.5 * night * glow);
#ifdef DRESS_SUN
    vec3 eye = normalize(vLitWorldPos - cameraPosition), up = normalize(vLitWorldPos - uPlanetCenter);
    vec3 face = normalize(inverseTransformDirection(normal, viewMatrix) + 0.22 * vec3(w.g - v.a, v.g - w.a, w.a - v.g));
    vec3 away = reflect(eye, face);
    float shy = 1.0 - max(-dot(eye, face), 0.0);
    float mirror = 0.03 + 0.75 * shy * shy * shy * shy;
    shine += skyRadiance(normalize(away + up * max(0.0, 0.05 - dot(away, up))), up, 0.0) * mirror;
    paint *= 1.0 - mirror;
#endif
  }
  diffuseColor.rgb = paint;
  totalEmissiveRadiance += shine;
}`;

export function createDressingMaterial(u: DressingUniforms): THREE.Material {
  const m = createLitMaterial({ name: 'dressing' });
  const ground = groundTexture();
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u, { uGround: ground, uWindowNight: windowUniforms.uWindowNight });
    const lit = !!planetLighting();
    if (!lit) shader.uniforms.uTime = { value: 0 };
    const sun = lit ? '#define DRESS_SUN\n' : '';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${sun}${VERTEX_DECLARE}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${sun}${FRAGMENT_DECLARE}`)
      .replace('#include <emissivemap_fragment>', FRAGMENT_MAIN);
  };
  return m;
}

/** A finished piece of dressing as a mesh, standing at its origin. */
export function dressingMesh(a: DressArrays, material: THREE.Material, name: string): THREE.Mesh {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(a.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(a.normal, 4, true));
  g.setAttribute('aPaint', new THREE.BufferAttribute(a.color, 4, true));
  g.setAttribute('aPic', new THREE.BufferAttribute(a.uv, 2, true));
  g.setAttribute('aFold', new THREE.BufferAttribute(a.fold, 4, true));
  g.setIndex(new THREE.BufferAttribute(a.index, 1));
  // What lod.ts leaves of it further off.
  g.userData.big = a.big;
  // Where on the ground its triangles stand, for whoever wants a corner of it (blocks.ts).
  g.userData.blocks = a.blocks;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(a.sphere[0], a.sphere[1], a.sphere[2]), a.sphere[3]);
  const mesh = new THREE.Mesh(g, material);
  mesh.name = name;
  mesh.position.set(a.origin[0], a.origin[1], a.origin[2]);
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // The near cascade only: the planet-wide shadow map is too coarse for any of it.
  mesh.userData.castShadow = 'cascade';
  return mesh;
}
