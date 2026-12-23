/**
 * What was behind the backdrop all along: early morning, a long way up, with a small planet in it.
 * A dome round the camera, drawn first and behind everything; and the dust that hangs in the moonbeam.
 */
import * as THREE from 'three';
import { mulberry32 } from '../core/rng';
import { SANE_GLSL } from '../render/shaders/sane';
import { LIGHT_GLSL, LIGHT_UNIFORMS, type StudioLight } from './light';

/** The planet as seen from the set: where its middle is and how big it is (m). */
export const PLANET = { x: 150, y: -960, z: -1130, r: 700 } as const;

const SKY = /* glsl */ `
${SANE_GLSL}
varying vec3 vDir;
uniform float uDay; // 0: not lit yet … 1
uniform vec4 uPlanet;
uniform vec3 uDawnDir;
uniform float uSetTime;
float h3(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float n3(vec3 p) {
  vec3 i = floor(p), w = fract(p);
  w = w * w * (3.0 - 2.0 * w);
  return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), w.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), w.x), w.y),
    mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), w.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), w.x), w.y), w.z);
}
float f3(vec3 p) { return n3(p) * 0.52 + n3(p * 2.03 + 7.0) * 0.27 + n3(p * 4.1 + 3.0) * 0.14 + n3(p * 8.3) * 0.07; }
void main() {
  vec3 d = normalize(vDir);
  float s = max(dot(d, uDawnDir), 0.0);
  float up = d.y;
  // Night overhead, morning where the sun is about to be, and all the colours on the way.
  vec3 zenith = vec3(0.035, 0.075, 0.24), mid_ = vec3(0.15, 0.27, 0.58), low = vec3(0.92, 0.42, 0.24), under = vec3(0.075, 0.105, 0.27);
  float side = 0.35 + 0.65 * pow(max(0.5 + 0.5 * dot(normalize(d.xz + 1e-4), normalize(uDawnDir.xz)), 0.0), 1.5);
  vec3 c = mix(mid_, zenith, smoothstep(0.1, 0.6, up));
  c = mix(c, mix(vec3(0.42, 0.3, 0.55), low, side), (1.0 - smoothstep(0.06, 0.34, abs(up - 0.01))) * 0.8);
  c = mix(c, low * vec3(1.05, 1.15, 1.1), (1.0 - smoothstep(0.0, 0.13, abs(up - 0.01))) * side);
  c = mix(c, under, 1.0 - smoothstep(-0.35, -0.04, up));
  c += vec3(1.0, 0.62, 0.32) * (0.5 * pow(s, 6.0) + 1.1 * pow(s, 60.0)) + vec3(1.0, 0.86, 0.62) * smoothstep(0.9992, 0.9996, s) * 9.0;
  // The last stars.
  vec3 g = d * 150.0;
  vec3 cell = floor(g);
  float star = (1.0 - smoothstep(0.0, 0.22, length(fract(g) - 0.5 - 0.3 * (vec3(h3(cell), h3(cell + 9.0), h3(cell + 17.0)) - 0.5)))) * step(0.985, h3(cell + 3.0));
  c += star * smoothstep(0.05, 0.5, up) * 0.7 * (0.7 + 0.3 * sin(uSetTime * 3.0 + 40.0 * h3(cell)));
  // Clouds in long bars, lit from underneath.
  if (up > -0.25) {
    vec2 q = d.xz / (up + 0.32);
    float n = f3(vec3(q.x * 1.6, q.y * 3.4, 0.3) + vec3(0.02 * uSetTime, 0.0, 0.0));
    float k = smoothstep(0.52, 0.74, n) * smoothstep(-0.2, 0.1, up) * (1.0 - smoothstep(0.2, 0.75, up));
    c = mix(c, mix(vec3(0.42, 0.36, 0.56), vec3(1.0, 0.62, 0.46), side * (1.2 - n)) * 1.05, k * 0.75);
  }
  // The planet, with the city on it still asleep.
  vec3 o = uPlanet.xyz;
  float b = dot(o, d), D = b * b - dot(o, o) + uPlanet.w * uPlanet.w;
  float miss = sqrt(max(dot(o, o) - b * b, 0.0)) - uPlanet.w;
  // (The air goes on behind the edge, or there would be a dark line where the planet begins.)
  if (b > 0.0) c += vec3(0.35, 0.6, 1.0) * exp(-max(miss, 0.0) / 34.0) * (0.35 + 0.75 * side);
  if (b > 0.0 && D > 0.0) {
    vec3 P = d * (b - sqrt(D)) - o;
    vec3 n = P / uPlanet.w;
    float sun = dot(n, uDawnDir);
    float land = f3(n * 2.6 + 4.0) + 0.13 * f3(n * 9.0) + 0.1 * smoothstep(0.75, 0.95, dot(n, normalize(vec3(-0.1, 0.72, 0.68))));
    float shore = smoothstep(0.565, 0.58, land);
    vec3 sea = mix(vec3(0.015, 0.13, 0.27), vec3(0.05, 0.42, 0.48), smoothstep(0.47, 0.565, land));
    vec3 ground = mix(vec3(0.72, 0.6, 0.36), mix(vec3(0.16, 0.36, 0.09), vec3(0.09, 0.24, 0.08), smoothstep(0.62, 0.75, land)), smoothstep(0.582, 0.605, land));
    // Streets, from up here: a grid of warm crumbs on the biggest island.
    vec3 t = n * 150.0;
    vec3 tc = floor(t);
    float town = smoothstep(0.78, 0.9, dot(n, normalize(vec3(-0.1, 0.72, 0.68)))) * shore;
    vec2 e = abs(fract(t.xz) - 0.5);
    town *= 0.35 + 0.65 * smoothstep(0.42, 0.6, n3(n * 26.0 + 2.0));
    ground = mix(ground, vec3(0.36, 0.32, 0.34) * (0.6 + 0.7 * h3(tc)), town * 0.7);
    vec3 albedo = mix(sea, ground, shore);
    float lit = smoothstep(-0.12, 0.65, sun);
    vec3 col = albedo * (vec3(1.0, 0.8, 0.62) * lit * 1.5 + vec3(0.17, 0.24, 0.42));
    col += vec3(1.0, 0.72, 0.34) * town * step(0.8, h3(tc + 5.0)) * (1.0 - smoothstep(0.1, 0.36, length(e))) * 0.75 * (1.0 - 0.6 * lit);
    vec3 r = reflect(d, n);
    col += vec3(1.0, 0.75, 0.5) * (1.0 - shore) * pow(max(dot(r, uDawnDir), 0.0), 40.0) * 0.9;
    float cl = smoothstep(0.55, 0.72, f3(n * 4.6 + vec3(0.012 * uSetTime, 2.0, 0.0)));
    col = mix(col, vec3(1.0, 0.86, 0.78) * (0.42 + 0.8 * lit), cl * 0.85);
    float rim = pow(1.0 - clamp(-dot(d, n), 0.0, 1.0), 3.0);
    col = mix(col, vec3(0.5, 0.68, 1.0) * (0.5 + 0.6 * side), clamp(rim * 1.1 + 0.12, 0.0, 0.9));
    c = mix(c, col, smoothstep(0.0, 3.0, -miss));
  }
  gl_FragColor = sane(vec4(c * uDay, 1.0));
}
`;

export class Sky {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly uDay = { value: 0 };
  private readonly uPlanet = { value: new THREE.Vector4(PLANET.x, PLANET.y, PLANET.z, PLANET.r) };

  constructor(light: StudioLight) {
    this.material = new THREE.ShaderMaterial({
      name: 'studio-sky',
      vertexShader: /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 at = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = at.xyww;
}
`,
      fragmentShader: SKY,
      side: THREE.BackSide,
      depthWrite: false,
      toneMapped: false,
      uniforms: { uDay: this.uDay, uPlanet: this.uPlanet, uDawnDir: light.uDawnDir, uSetTime: light.uSetTime },
    });
    this.mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(10, 3), this.material);
    this.mesh.name = 'studio-sky';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/** Dust in the moonbeam: specks that drift, and glitter as they turn. */
export class Dust {
  readonly points: THREE.Points;
  readonly material: THREE.ShaderMaterial;
  readonly uMuch = { value: 0 };

  constructor(light: StudioLight, count = 420) {
    const rnd = mulberry32(77);
    const at = new Float32Array(count * 3);
    const turn = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      // In a column one unit wide and one long; the shader puts it in the beam.
      const r = Math.sqrt(rnd()) * 1.25;
      const a = rnd() * 6.2832;
      at.set([Math.cos(a) * r, rnd(), Math.sin(a) * r], i * 3);
      turn.set([rnd(), rnd(), rnd(), rnd()], i * 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(at, 3));
    g.setAttribute('aTurn', new THREE.BufferAttribute(turn, 4));
    this.material = new THREE.ShaderMaterial({
      name: 'studio-dust',
      vertexShader: /* glsl */ `
attribute vec4 aTurn;
varying float vOn;
uniform float uMuch;
uniform float uTall;
${LIGHT_UNIFORMS}
${LIGHT_GLSL}
void main() {
  float t = uSetTime;
  float along = fract(position.y - t * (0.008 + 0.016 * aTurn.x));
  vec3 side2 = cross(uBeamDir, uBeamSide);
  float len = 9.4;
  vec3 at = uBeamAt.xyz + uBeamDir * along * len
    + uBeamSide * (position.x * uBeamAt.w + 0.14 * sin(t * (0.3 + aTurn.y) + aTurn.z * 40.0))
    + side2 * (position.z * uBeamAt.w + 0.14 * sin(t * (0.26 + aTurn.z) + aTurn.y * 40.0));
  float in_ = beamAt(at) * smoothstep(0.0, 0.08, along) * (1.0 - smoothstep(0.94, 1.0, along));
  // A flat flake turning over: mostly dim, for a moment as bright as a star.
  float flash = pow(abs(sin(t * (0.6 + 1.6 * aTurn.w) + aTurn.x * 60.0)), 26.0);
  vOn = uMuch * in_ * (0.25 + 3.2 * flash);
  vec4 v = viewMatrix * vec4(at, 1.0);
  gl_Position = projectionMatrix * v;
  gl_PointSize = clamp((0.006 + 0.007 * aTurn.z + 0.006 * flash) * projectionMatrix[1][1] * uTall / -v.z, 1.0, 14.0);
}
`,
      fragmentShader: /* glsl */ `
${SANE_GLSL}
varying float vOn;
uniform vec3 uBeamLight;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float d = dot(q, q);
  gl_FragColor = sane(vec4((uBeamLight * 0.5 + 0.12 * dot(uBeamLight, vec3(0.333))) * vOn * max(1.0 - d, 0.0), 1.0));
}
`,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
      depthWrite: false,
      transparent: true,
      toneMapped: false,
      uniforms: { ...(light as unknown as Record<string, THREE.IUniform>), uMuch: this.uMuch, uTall: { value: 600 } },
    });
    this.points = new THREE.Points(g, this.material);
    this.points.name = 'studio-dust';
    this.points.frustumCulled = false;
    this.points.onBeforeRender = (renderer) => {
      const t = renderer.getRenderTarget();
      this.material.uniforms.uTall.value = t ? t.height : renderer.domElement.height;
    };
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.material.dispose();
  }
}
