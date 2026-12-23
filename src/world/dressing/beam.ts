/**
 * The lighthouse's light: two beams going round over the harbour once the sun is down, and the flash as one passes
 * over whoever looks. Each beam is a strip that turns its flat side to the eye wherever that is, so it looks as round as
 * a real one from the quay and from the roofs, and it costs one draw of sixty triangles. By day all of it is folded
 * into the lamp.
 */
import * as THREE from 'three';
import { planetLighting } from '../../render/litMaterial';
import { SANE_GLSL } from '../../render/shaders/sane';
import type { V3 } from './builder';

/** How far a beam can be seen, m, and how wide it has become there. */
const REACH = 130;
const WIDE = 15;
const STEPS = 12;

const VERT = /* glsl */ `
/** Along the beam 0…1, across it −1…1; which: 0 and 1 the beams, 2 the flash. */
attribute float aWhich;
uniform float uTime;
uniform vec3 uSunDir;
varying vec2 vAt;
varying float vGain;
void main() {
  vec3 up = normalize(modelMatrix[1].xyz);
  float metre = length(modelMatrix[1].xyz);
  vec3 lamp = modelMatrix[3].xyz;
  float on = clamp((0.05 - dot(up, uSunDir)) * 5.0, 0.0, 1.0);
  // Once round in fourteen seconds. The other beam looks the other way.
  float turn = uTime * 0.449 + (aWhich < 0.5 ? 0.0 : 3.1415927);
  vec3 way = normalize(modelMatrix[0].xyz) * cos(turn) + normalize(modelMatrix[2].xyz) * sin(turn);
  vec3 toEye = cameraPosition - lamp;
  float far = length(toEye);
  vec3 p = lamp;
  vAt = position.xy;
  if (aWhich < 1.5) {
    float s = position.x * ${REACH.toFixed(1)};
    p += way * (s * metre);
    vec3 across = cross(way, cameraPosition - p);
    p += across / max(length(across), 1e-6) * (position.y * (0.55 + s * ${(WIDE / REACH).toFixed(4)}) * 0.5 * metre);
    // Looking towards the lamp, one looks along more of it.
    vGain = on * (0.24 + 0.5 * pow(max(dot(way, toEye / far), 0.0), 5.0));
  } else {
    // Whichever beam comes by: the lamp itself, for a moment, as large as a house.
    float by = abs(dot(way, normalize(toEye - up * dot(toEye, up))));
    float flash = pow(by, 90.0);
    vec3 side = normalize(cross(up, toEye)), over = cross(toEye / far, side);
    float size = (1.6 + 5.0 * flash) * metre + far * 0.004;
    p += (side * (position.x * 2.0 - 1.0) + over * position.y) * size + toEye / far * (1.4 * metre);
    vGain = -on * (0.35 + 2.6 * flash);
  }
  gl_Position = on > 0.0 ? projectionMatrix * viewMatrix * vec4(p, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

const FRAG = /* glsl */ `
${SANE_GLSL}
varying vec2 vAt;
varying float vGain;
void main() {
  float a;
  if (vGain >= 0.0) {
    float across = max(1.0 - vAt.y * vAt.y, 0.0);
    a = across * across * exp(-vAt.x * 3.2) * (1.0 - vAt.x) * smoothstep(0.0, 0.02, vAt.x);
  } else {
    float r = length(vec2(vAt.x * 2.0 - 1.0, vAt.y));
    a = max(1.0 - r, 0.0);
    a *= a * a;
  }
  gl_FragColor = sane(vec4(vec3(1.0, 0.86, 0.60) * abs(vGain), a));
}
`;

/** The beams, standing at the lamp (planet-local metres) with their axis along `up`; null without the planet's sun. */
export function lighthouseBeam(at: Readonly<V3>, up: Readonly<V3>): THREE.Mesh | null {
  const light = planetLighting();
  if (!light) return null;
  const position: number[] = [], which: number[] = [], index: number[] = [];
  for (const beam of [0, 1]) {
    for (let i = 0; i <= STEPS; i++) {
      // Closer together near the lamp, where the light falls off.
      const t = (i / STEPS) ** 1.6, base = position.length / 3;
      for (const side of [-1, 1]) {
        position.push(t, side, 0);
        which.push(beam);
      }
      if (i) index.push(base - 2, base, base + 1, base - 2, base + 1, base - 1);
    }
  }
  const base = position.length / 3;
  for (const [x, y] of [[0, -1], [1, -1], [1, 1], [0, 1]]) {
    position.push(x, y, 0);
    which.push(2);
  }
  index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('aWhich', new THREE.Float32BufferAttribute(which, 1));
  g.setIndex(index);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), REACH + WIDE);
  const m = new THREE.Mesh(
    g,
    new THREE.ShaderMaterial({
      name: 'lighthouse-beam',
      uniforms: { uTime: light.uniforms.uTime, uSunDir: light.uniforms.uSunDir },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
      // Light on top of what is there; what the picture keeps in alpha (post/PostChain.ts) stays as it is.
      blending: THREE.CustomBlending,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    }),
  );
  m.name = 'lighthouse-beam';
  m.matrixAutoUpdate = false;
  m.position.set(at[0], at[1], at[2]);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(up[0], up[1], up[2]));
  m.updateMatrix();
  m.userData.castShadow = false;
  m.renderOrder = 6;
  return m;
}
