/**
 * Rain and snow in the air round the camera: one instanced draw. Every drop lives in a box that moves
 * with the camera and wraps round it, so there are always as many about, however fast one swings; where
 * it is follows from its number and the time, all in the vertex shader.
 *
 * Rain is streaks: a drop drawn out along the way it falls past the camera, lit by the sky and by
 * whatever lamps hang there. The last few of them are splashes instead: little crowns where the street
 * is. Snow is flakes, soft, tumbling, a few big ones close by.
 *
 * (The rings on wet ground are drawn by `post/wet.ts`; what the weather does to surfaces is
 * `shaders/light.ts`: `weatherOn`.)
 */
import * as THREE from 'three';
import { NOISE_GLSL } from '../vendor/tinyplanet/render/shaders/noise';
import { LIGHT_GLSL, type LightUniforms } from './shaders/light';
import { SANE_GLSL } from './shaders/sane';

const VERT = /* glsl */ `
${NOISE_GLSL}
${LIGHT_GLSL}
attribute float aIndex;
uniform float uCount;
uniform vec3 uDropUp;
// How the camera has moved, averaged (world units a second): what the streaks are drawn out by.
uniform vec3 uDropMove;
uniform vec3 uDropRight;
uniform vec3 uDropAhead;
// A pixel's width, a unit away.
uniform float uDropPixel;
varying vec2 vAt;
varying vec4 vTint;
varying float vKind;

vec3 hash31(float n) {
  vec3 p = fract(vec3(n) * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.xxy + p.yzz) * p.zyx);
}

void main() {
  float share = aIndex / uCount;
  vec3 h = hash31(aIndex + 1.0), k = hash31(aIndex * 1.37 + 91.7);
  float rain = uWeather.x, snow = uWeather.y;
  // Snow or rain, in the weather's own proportion, and as many as it asks for.
  bool flake = fract(aIndex * 0.6180340) < snow / max(rain + snow, 1e-4);
  float on = step(share, flake ? snow : 0.12 + 0.88 * rain);
  bool splash = !flake && mod(aIndex, 9.0) < 0.5;
  vec3 up = uDropUp;
  // The box: metres to each side of the camera, most of it ahead.
  float half2 = flake ? 13.0 : 17.0;
  vec3 fall = flake ? -up * (1.1 + 0.7 * k.x) + uWindVel / uMetre * 0.75 : -up * (15.0 + 5.0 * k.x) + uWindVel / uMetre * 1.1;
  vec3 a = uDropRight, b = cross(uDropAhead, uDropRight) , c = uDropAhead;
  // Where the drop is in the box: its own place, carried along by its fall, less the camera's.
  vec3 eye = cameraPosition / uMetre;
  vec3 p = (h - 0.5) * 2.0 * half2;
  vec3 east = normalize(cross(vec3(0.0, 1.0, 0.0), up)), south = cross(east, up);
  vec3 drift = fall * uTime;
  if (flake) drift += (sin(uTime * (0.7 + k.y) + k.z * 6.3) * east + cos(uTime * (0.6 + k.x) + k.y * 6.3) * south) * 0.6;
  vec3 local = p + vec3(dot(drift - eye, east), dot(drift - eye, up), dot(drift - eye, south));
  local = mod(local + half2, 2.0 * half2) - half2;
  vec3 at = cameraPosition + (east * local.x + up * local.y + south * local.z) * uMetre;
  vec2 corner = position.xy;
  vAt = corner;
  vKind = flake ? 1.0 : 0.0;
  vec3 toEye = normalize(cameraPosition - at);
  vec4 clip;
  float fade = 1.0;
  if (splash) {
    // On the street below, if the camera is near it: a crown that opens and is gone.
    float beat = uTime * (2.1 + k.x) + k.y;
    vec3 where = hash31(aIndex + floor(beat) * 7.31);
    float age = fract(beat);
    vec3 dir = normalize(cameraPosition + (east * (where.x - 0.5) + south * (where.y - 0.5)) * 26.0 * uMetre + uDropAhead * 9.0 * uMetre - uPlanetCenter);
    at = uPlanetCenter + dir * (uAirGround + 0.02 * uMetre);
    float size = (0.1 + 0.08 * k.z) * uMetre;
    vec3 side = normalize(cross(dir, cameraPosition - at));
    at += side * corner.x * size * (k.y > 0.5 ? 1.25 : -0.7) + dir * (corner.y * 0.5 + 0.5) * size * (0.6 + 0.8 * where.z);
    clip = projectionMatrix * viewMatrix * vec4(at, 1.0);
    fade = 1.0 - age * age;
    vKind = 2.0 + age;
  } else if (flake) {
    float dist = length(cameraPosition - at);
    // Never much under a pixel.
    float size = max((0.02 + 0.03 * k.z * k.z) * uMetre, dist * uDropPixel * 0.9);
    vec3 side = normalize(cross(up, toEye)), over = cross(toEye, side);
    at += (side * corner.x + over * corner.y) * size;
    clip = projectionMatrix * viewMatrix * vec4(at, 1.0);
    fade = 1.0 - smoothstep(0.75, 1.0, length(local) / half2);
    fade *= smoothstep(0.25, 0.9, dist / uMetre);
  } else {
    // A streak is what a drop does while the shutter is open, seen from a camera that moves too.
    vec3 seen = fall * uMetre - uDropMove;
    vec3 along = normalize(seen);
    float len = min(length(seen) / uMetre * 0.036, 1.7) * uMetre;
    vec3 side = normalize(cross(along, toEye));
    float dist = length(cameraPosition - at);
    float wide = max(0.0045 * uMetre, dist * uDropPixel * 1.1);
    fade = sqrt(0.0045 * uMetre / wide);
    at += side * corner.x * wide + along * corner.y * len * 0.5;
    clip = projectionMatrix * viewMatrix * vec4(at, 1.0);
    fade *= 1.0 - smoothstep(0.7, 1.0, length(local) / half2);
    fade *= smoothstep(0.5, 1.6, dist / uMetre);
  }
  gl_Position = on > 0.5 ? clip : vec4(2.0, 2.0, 2.0, 1.0);
  // Its light: the sky's all round, the sun's from behind, the lamps' where it falls through them.
  vec3 q = at - uPlanetCenter;
  float r = length(q);
  vec3 u = q / r;
  float mu = dot(u, uSunDir);
  float s = airSunSine(mu, airHorizon(r));
  vec3 sky = skyShade(u, u, mu, s);
  float ahead = pow(max(dot(-toEye, uKeyDir), 0.0), 6.0);
  vec3 light = sky * (flake ? 1.3 : 1.15) + uSunColor * airTransmittance(s) * (1.0 - 0.94 * uOvercast) * (0.12 + 0.9 * ahead);
  if (uCityOn.x > 0.0) light += cityGlow(textureLod(uCityMap, cityUv(u), 0.0), u, u, (r - uAirGround) / uMetre) * 3.2;
  vTint = vec4(light, fade);
}
`;

const FRAG = /* glsl */ `
${SANE_GLSL}
varying vec2 vAt;
varying vec4 vTint;
varying float vKind;
void main() {
  float a;
  if (vKind > 1.5) {
    // A splash: a few beads thrown up and out, and back.
    float age = vKind - 2.0;
    a = 0.0;
    for (float i = 0.0; i < 5.0; i++) {
      float out1 = (i - 2.0) * 0.42;
      vec2 at = vec2(out1 * (0.25 + 0.75 * age), 4.0 * (0.9 - abs(out1) * 0.55 + 0.2 * fract(i * 0.62)) * age * (1.0 - age) * 1.7 - 0.86);
      a = max(a, 1.0 - smoothstep(0.05, 0.15, length(vAt - at)));
    }
  } else if (vKind > 0.5) {
    a = 1.0 - smoothstep(0.15, 1.0, length(vAt));
  } else {
    a = (1.0 - vAt.x * vAt.x) * (1.0 - vAt.y * vAt.y) * 0.55;
  }
  gl_FragColor = sane(vec4(vTint.rgb, a * vTint.a));
}
`;

export class Precipitation {
  readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private readonly last = new THREE.Vector3();
  private readonly move = new THREE.Vector3();
  private readonly step = new THREE.Vector3();
  private started = false;

  constructor(private readonly light: LightUniforms, most = 6400) {
    const g = this.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const index = new Float32Array(most);
    // In an order that thins evenly: the first n of them are spread through every kind and place.
    for (let i = 0; i < most; i++) index[i] = i;
    g.setAttribute('aIndex', new THREE.InstancedBufferAttribute(index, 1));
    g.instanceCount = 0;
    this.material = new THREE.ShaderMaterial({
      name: 'Precipitation',
      uniforms: {
        ...(light as unknown as Record<string, THREE.IUniform>),
        uCount: { value: 1 },
        uDropUp: { value: new THREE.Vector3(0, 1, 0) },
        uDropMove: { value: this.move },
        uDropRight: { value: new THREE.Vector3(1, 0, 0) },
        uDropAhead: { value: new THREE.Vector3(0, 0, 1) },
        uDropPixel: { value: 0.002 },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = 'Precipitation';
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 900;
    this.mesh.visible = false;
    this.mesh.userData.castShadow = false;
  }

  /** Before a frame: `drops` the tier's most, `over` whether the camera is above the weather, `height` the picture's in pixels. */
  update(camera: THREE.PerspectiveCamera, height: number, drops: number, over: boolean, dt: number, cut: boolean): void {
    const w = this.light.uWeather.value;
    const on = !over && (w.x > 0.004 || w.y > 0.004);
    this.mesh.visible = on;
    const eye = camera.position;
    if (!this.started || cut || dt <= 0) this.move.set(0, 0, 0);
    else {
      // The camera's speed, smoothed: streaks should lean with a swing, not twitch with a footstep.
      this.step.copy(eye).sub(this.last).divideScalar(Math.max(dt, 1 / 240)).clampLength(0, 60 * this.light.uMetre.value);
      this.move.lerp(this.step, 1 - Math.exp(-dt * 9));
    }
    this.started = true;
    this.last.copy(eye);
    if (!on) return;
    const u = this.material.uniforms;
    this.geometry.instanceCount = drops;
    u.uCount.value = drops;
    u.uDropPixel.value = 2 / (camera.projectionMatrix.elements[5] * height);
    (u.uDropUp.value as THREE.Vector3).copy(eye).sub(this.light.uPlanetCenter.value).normalize();
    const m = camera.matrixWorld.elements;
    (u.uDropRight.value as THREE.Vector3).set(m[0], m[1], m[2]);
    (u.uDropAhead.value as THREE.Vector3).set(-m[8], -m[9], -m[10]);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
