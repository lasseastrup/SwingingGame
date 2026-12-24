/**
 * The city's tree and its street lamp, as toys: a crown of a few soft round blobs, lit from above by its
 * own paint, on a stout trunk in a ring of stones; a lamp with a bent neck and a hat. Every tree in the
 * city is one geometry (`FurnitureView` draws them instanced), so its shape can afford some care.
 */
import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { planetLighting } from '../../render/litMaterial';
import { OPEN_GLSL, SIGHT } from '../closeTrees';

/** Crown blobs: centre and radius for a tree of scale 1 whose crown is a ball of 3.2 m, 6.2 m up. */
const BLOBS: readonly [x: number, y: number, z: number, r: number][] = [
  [0, 6.5, 0, 2.35],
  [1.35, 5.75, 0.55, 1.75],
  [-1.15, 5.95, 0.95, 1.7],
  [-0.35, 5.6, -1.5, 1.75],
  [0.55, 7.75, -0.35, 1.55],
];
const CROWN: readonly [number, number, number] = [0, 6.2, 0];
/** The middle of its crown can be pushed this far (m at scale 1). */
const LEAN = 0.95;

/** `detail` 1 for a tree beside you, 0 for one across the park. */
export function crownGeometry(detail: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), mid = new THREE.Vector3(), n = new THREE.Vector3(), out = new THREE.Vector3();
  BLOBS.forEach(([bx, by, bz, r], k) => {
    // A coarser ball is a little bigger, so it fills the same outline.
    const ball = new THREE.IcosahedronGeometry(detail ? r : r * 1.1, detail);
    ball.rotateY(k * 1.7);
    ball.rotateX(k * 0.9);
    const p = ball.getAttribute('position');
    // A little lumpy: the same nudge wherever the same corner comes up.
    const lump = (v: THREE.Vector3) => {
      const h = Math.sin(v.x * 12.9 + v.y * 78.2 + v.z * 37.7 + k) * 43758.5;
      return v.multiplyScalar(0.94 + 0.13 * (h - Math.floor(h)));
    };
    const round = (v: THREE.Vector3) => lump(v.set(+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3))).add(mid.set(bx, by, bz));
    for (let i = 0; i < p.count; i += 3) {
      round(a.fromBufferAttribute(p, i));
      round(b.fromBufferAttribute(p, i + 1));
      round(c.fromBufferAttribute(p, i + 2));
      // Inside another blob, nobody will ever see it: with all its corners behind the other's flattest face, that is.
      // One corner sticking out would be missed as a hole one can see the sky through.
      if (BLOBS.some(([ox, oy, oz, or], j) => j !== k && [a, b, c].every((v) => Math.hypot(v.x - ox, v.y - oy, v.z - oz) < or * (detail ? 0.86 : 0.8)))) continue;
      for (const v of [a, b, c]) {
        pos.push(v.x, v.y, v.z);
        // Between the blob's own roundness and the whole crown's: lumps that belong together.
        n.set(v.x - bx, v.y - by, v.z - bz).normalize();
        out.set(v.x - CROWN[0], v.y - CROWN[1], v.z - CROWN[2]).normalize();
        n.lerp(out, 0.35).normalize();
        nrm.push(n.x, n.y, n.z);
        // Painted: deep and cool underneath and where the blobs meet, sunny on top.
        const up = THREE.MathUtils.smoothstep(v.y, 4.0, 8.9);
        const deep = Math.min(1, Math.hypot(v.x, (v.y - 6.2) * 0.9, v.z) / 3.1);
        const l = (0.5 + 0.62 * up) * (0.62 + 0.38 * deep * deep);
        col.push(l * (0.86 + 0.2 * up), l, l * (0.98 - 0.22 * up));
      }
    }
    ball.dispose();
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** Trunk, two boughs, and the ring of stones the tree is planted in. Not tinted by the crown's colour (`aBark`). */
function trunkGeometry(detail: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tube = (from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number, sides: number, hex: number) => {
    const d = to.clone().sub(from);
    const g = new THREE.CylinderGeometry(r1, r0, d.length(), sides, 1, true).toNonIndexed();
    g.translate(0, d.length() / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
    g.translate(from.x, from.y, from.z);
    paint(g, hex);
    parts.push(g);
  };
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  if (!detail) {
    tube(v(0, -0.2, 0), v(0, 4.9, 0), 0.30, 0.2, 4, 0x6b4a35);
    parts[0].deleteAttribute('uv');
    return parts[0];
  }
  tube(v(0, -0.2, 0), v(0.05, 1.0, 0), 0.40, 0.25, 8, 0x5b3f2e);
  tube(v(0.05, 1.0, 0), v(0, 4.9, 0.05), 0.25, 0.19, 8, 0x6b4a35);
  tube(v(0.02, 3.4, 0), v(1.0, 5.2, 0.4), 0.13, 0.08, 5, 0x6b4a35);
  tube(v(0.02, 3.1, 0), v(-0.9, 5.0, 0.6), 0.12, 0.08, 5, 0x6b4a35);
  // The bed: a kerb of stones with earth in it.
  const kerb = new THREE.CylinderGeometry(0.98, 1.05, 0.34, 10, 1, true).toNonIndexed();
  kerb.translate(0, 0.02, 0);
  paint(kerb, 0xb3a792);
  const top = new THREE.RingGeometry(0.8, 0.98, 10, 1).toNonIndexed();
  top.rotateX(-Math.PI / 2);
  top.translate(0, 0.19, 0);
  paint(top, 0xc4b9a4);
  const earth = new THREE.CircleGeometry(0.82, 10).toNonIndexed();
  earth.rotateX(-Math.PI / 2);
  earth.translate(0, 0.17, 0);
  paint(earth, 0x4a3426);
  parts.push(kerb, top, earth);
  for (const g of parts) g.deleteAttribute('uv');
  return BufferGeometryUtils.mergeGeometries(parts)!;
}

function paint(g: THREE.BufferGeometry, hex: number): void {
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

/** The whole tree, coloured by vertex; `aBark` is 1 where the instance's colour does not apply. */
export function treeGeometry(detail = 1): THREE.BufferGeometry {
  const crown = crownGeometry(detail);
  const trunk = trunkGeometry(detail);
  const mark = (g: THREE.BufferGeometry, v: number) => g.setAttribute('aBark', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(v), 1));
  mark(crown, 0);
  mark(trunk, 1);
  const g = BufferGeometryUtils.mergeGeometries([crown, trunk])!;
  crown.dispose();
  trunk.dispose();
  return g;
}

/**
 * The tree's own touches on the lit material: leaves out of the ground's noise tile, a crown that sways
 * (the planet's clock, so a recording and a replay sway alike), and in some crowns little lamps, by night.
 *
 * With `TREE_CLOSE` defined it is the tree one is driving through as well (`../closeTrees.ts`): pushed
 * over, shivering, open round the car, and thinned out where it would hide it.
 */
export function treeCompile(noise: { value: THREE.Texture | null }): (shader: THREE.WebGLProgramParametersWithUniforms) => void {
  return (shader) => {
    shader.uniforms.uGround = noise;
    Object.assign(shader.uniforms, SIGHT);
    if (!planetLighting()) shader.uniforms.uTime = { value: 0 };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
attribute float aBark;
varying vec4 vLeaf;
flat varying float vStrung;
#ifdef TREE_CLOSE
// How far it leans along its own x and z (1: ${LEAN} m in the middle of the crown at scale 1), how much its leaves shiver.
attribute vec4 aBend;
uniform vec3 uHero;
varying vec3 vAt;
vec3 upright;
#endif`,
      )
      // It is lit where it hangs when the tree stands still: what casts its shadow does not lean, and behind that a
      // tree pushed away from the sun would be as dark as a cellar. (The light asks for `transformed` after this.)
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
#if defined(TREE_CLOSE) && defined(USE_INSTANCING)
  transformed = upright;
#endif`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vLeaf = vec4(position, aBark);
#ifdef USE_INSTANCING
  // Each tree in its own time; the crown leans, its edges flutter.
  float phase = dot(instanceMatrix[3].xyz, vec3(0.071, 0.113, 0.093));
  float reach = max(position.y - 1.5, 0.0);
  vec2 gust = vec2(sin(uTime * 0.9 + phase), sin(uTime * 0.73 + phase * 1.7));
  transformed.xz += gust * reach * reach * 0.0016 * (1.0 - 0.6 * aBark);
  transformed.y += (1.0 - aBark) * 0.05 * sin(uTime * 2.3 + phase + position.x * 1.7 + position.z * 1.3);
  #ifdef TREE_CLOSE
  upright = transformed;
  // Rocking: the trunk bends like a rod held at its foot, and what leans comes down a little.
  float rod = reach * reach / 25.0;
  vec2 lean = aBend.xy * ${LEAN};
  transformed.xz += lean * rod;
  transformed.y -= dot(lean, lean) * rod * 0.07;
  transformed += (1.0 - aBark) * aBend.z * 0.085 * sin(uTime * vec3(31.0, 26.0, 35.0) + position.yzx * vec3(4.1, 3.3, 4.7));
  // Open round the car: what would be in it is pushed out of it, and what is behind that a little less, so nothing folds.
  float size2 = dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz);
  vec3 off = transformed - (uHero - instanceMatrix[3].xyz) * mat3(instanceMatrix) / size2;
  transformed += (1.0 - aBark) * off * 1.15 * exp(-0.42 * size2 * dot(off, off));
  vAt = (instanceMatrix * vec4(transformed, 1.0)).xyz;
  #elif defined(USE_INSTANCING_COLOR)
  // Drawn as one of the close ones just now (cityGrove.ts): here it shrinks to a point.
  transformed *= step(instanceColor.g, 1.5);
  #endif
#endif`,
      )
      // The instance's colour is the leaves' alone, and with two more in its blue it says that the tree is strung with lamps.
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
vStrung = 0.0;
#ifdef USE_INSTANCING_COLOR
  vec3 leaves = instanceColor.rgb;
  vStrung = step(1.5, leaves.b);
  leaves.b -= 2.0 * vStrung;
  vColor.rgb = color.rgb * mix(leaves, vec3(1.0), aBark);
#endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
${planetLighting() ? '#define TREE_NIGHT\n' : ''}uniform sampler2D uGround;
varying vec4 vLeaf;
flat varying float vStrung;
#ifdef TREE_CLOSE
varying vec3 vAt;
${OPEN_GLSL}
#endif`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `{
  // Clumps of leaves, light on dark, from two sides so no side is smeared.
  vec4 l1 = texture2D(uGround, vec2(vLeaf.x + vLeaf.z * 0.6, vLeaf.y) * 0.21);
  vec4 l2 = texture2D(uGround, vec2(vLeaf.z - vLeaf.x * 0.6, vLeaf.y) * 0.19 + 0.5);
  float leaf = (l1.a + l2.a) * 0.5, clump = (l1.g + l2.g) * 0.5;
#ifdef TREE_CLOSE
  // The single leaves of its edge stand in the opening.
  if (openAt(vAt, vLeaf.w) > 0.12 + 0.5 * clump + 0.9 * leaf) discard;
#endif
  float leaves = 0.80 + 0.62 * (leaf - 0.35) + 0.55 * (clump - 0.5);
  diffuseColor.rgb *= mix(leaves, 0.82 + 0.36 * l1.g, vLeaf.w);
#ifdef TREE_NIGHT
  if (vStrung > 0.5) {
    float dark = clamp((0.03 - dot(normalize(vLitWorldPos - uPlanetCenter), uSunDir)) / 0.18, 0.0, 1.0);
    // A lamp somewhere in every block of leaves this size: those near the skin of the crown show. Further off than
    // they can be told apart they spread out and fade, so nothing sparkles that should not.
    vec3 q = vLeaf.xyz / 0.58, cell = floor(q);
    float h = fract(sin(dot(cell, vec3(12.99, 78.23, 37.72))) * 43758.55);
    float seen = length(fwidth(q)), r = clamp(seen, 0.17, 0.5);
    float lamp = (1.0 - smoothstep(r * 0.3, r, distance(q - cell, 0.32 + 0.36 * fract(h * vec3(17.3, 57.1, 113.7))))) * min(1.0, 0.03 / (r * r)) * (1.0 - vLeaf.w);
    lamp *= 0.85 + 0.15 * sin(uTime * 1.9 + h * 40.0);
    totalEmissiveRadiance += (vec3(1.0, 0.62, 0.26) * (6.5 * lamp) + diffuseColor.rgb * vec3(1.0, 0.68, 0.36) * 0.30) * dark;
  }
#endif
}`,
      );
  };
}

/**
 * A street lamp: a pole on a foot with a bent neck (one geometry), the light under its hat (another, which glows), and
 * the pole again with as few corners as its shadow can do with a street away, where a texel is as wide as it is.
 */
export function lampGeometries(height: number, reach: number): { pole: THREE.BufferGeometry; head: THREE.BufferGeometry; plain: THREE.BufferGeometry } {
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry) => {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute('uv');
    parts.push(n);
  };
  const foot = new THREE.CylinderGeometry(0.13, 0.19, 0.75, 8, 1);
  foot.translate(0, 0.27, 0);
  add(foot);
  const collar = new THREE.CylinderGeometry(0.15, 0.15, 0.08, 8, 1);
  collar.translate(0, 0.68, 0);
  add(collar);
  const bendAt = height - 0.95;
  const pole = new THREE.CylinderGeometry(0.065, 0.095, bendAt, 8, 1, true);
  pole.translate(0, bendAt / 2, 0);
  add(pole);
  // The neck: a quarter turn from up to out, then straight to the hat.
  const path: [number, number][] = [];
  const r = 0.85;
  for (let i = 0; i <= 4; i++) {
    const a = (i / 4) * (Math.PI / 2);
    path.push([r - r * Math.cos(a), bendAt + r * Math.sin(a)]);
  }
  path.push([reach - 0.1, bendAt + r - 0.02]);
  for (let i = 0; i + 1 < path.length; i++) {
    const [x0, y0] = path[i], [x1, y1] = path[i + 1];
    const l = Math.hypot(x1 - x0, y1 - y0);
    const seg = new THREE.CylinderGeometry(0.05, 0.058, l * 1.06, 6, 1, true);
    seg.rotateZ(-Math.atan2(x1 - x0, y1 - y0));
    seg.translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
    add(seg);
  }
  // The hat.
  const hat = new THREE.CylinderGeometry(0.10, 0.44, 0.24, 10, 1, true);
  hat.translate(reach - 0.1, height - 0.2, 0);
  add(hat);
  const cap = new THREE.CylinderGeometry(0.06, 0.1, 0.09, 8, 1);
  cap.translate(reach - 0.1, height - 0.04, 0);
  add(cap);
  const merged = BufferGeometryUtils.mergeGeometries(parts)!;
  // The bulb under it, a flat dome.
  const head = new THREE.SphereGeometry(0.37, 10, 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
  head.scale(1, 0.55, 1);
  head.translate(reach - 0.1, height - 0.31, 0);
  head.deleteAttribute('uv');
  return { pole: merged, head: head.toNonIndexed(), plain: plainLamp(height, reach, bendAt, r) };
}

function plainLamp(height: number, reach: number, bendAt: number, r: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rod = (x0: number, y0: number, x1: number, y1: number, thick: number) => {
    const l = Math.hypot(x1 - x0, y1 - y0), g = new THREE.CylinderGeometry(thick, thick, l, 3, 1, true);
    g.rotateZ(-Math.atan2(x1 - x0, y1 - y0));
    g.translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
    parts.push(g);
  };
  const bent = r * Math.SQRT1_2;
  rod(0, 0, 0, bendAt, 0.1);
  rod(0, bendAt, r - bent, bendAt + bent, 0.07);
  rod(r - bent, bendAt + bent, reach - 0.1, bendAt + r, 0.07);
  const hat = new THREE.CylinderGeometry(0.1, 0.44, 0.24, 6, 1, true);
  hat.translate(reach - 0.1, height - 0.2, 0);
  parts.push(hat);
  const g = BufferGeometryUtils.mergeGeometries(parts)!;
  g.deleteAttribute('uv');
  return g;
}
