/**
 * The light on a set.
 *
 * Nobody lights a car. They light what the car mirrors: great white boxes, hung so that their
 * reflections draw its lines. So the studio's lamps are rectangles with a place, a size and a soft
 * edge, and every glossy surface mirrors each of them from where it stands, exactly, which is what
 * makes a strip light run along a wing as one clean line and bend over the bonnet. No shadow maps, no
 * environment maps: a handful of rectangles, a beam of moonlight, a sun, and the shadow of one car,
 * all worked out per pixel from uniforms that are cheap to move.
 *
 * `StudioLight` holds those uniforms; `LIGHT_GLSL` the functions that read them, shared by the car's
 * paint, the set, the floor, the canvas and the air.
 */
import * as THREE from 'three';
import { SANE_GLSL } from '../render/shaders/sane';

/** Softboxes on a set. */
export const LAMPS = 6;

/** A softbox as a gaffer would describe it. */
export interface Lamp {
  /** Where it hangs and what it points at (m, the set's frame). */
  at: readonly [number, number, number];
  aim: readonly [number, number, number];
  /** Its width and height (m), and a turn about where it points (rad). */
  w: number;
  h: number;
  roll?: number;
  /** sRGB, and how bright its cloth looks (1 is a white card in good light). */
  color: number;
  power: number;
  /** How soft its edges are, of its half-width: 0 … 1. */
  soft?: number;
  /** How it fades from one side to the other (−1 … 1 across, −1 … 1 up). */
  fade?: readonly [number, number];
  /** How much it lights things, against how much it only shines in them (default 1). */
  spill?: number;
}

const X = new THREE.Vector3();
const Y = new THREE.Vector3();
const N = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const quads = (n: number): THREE.Vector4[] => Array.from({ length: n }, () => new THREE.Vector4());

/** One softbox, as numbers that can be blended. */
export class LampState {
  readonly at = new THREE.Vector4();
  readonly x = new THREE.Vector4(1, 0, 0, 0);
  readonly y = new THREE.Vector4(0, 0, 1, 0);
  readonly light = new THREE.Vector4();

  set(l: Lamp | null): this {
    if (!l) {
      this.light.set(0, 0, 0, 0);
      return this;
    }
    N.set(l.aim[0] - l.at[0], l.aim[1] - l.at[1], l.aim[2] - l.at[2]).normalize();
    X.crossVectors(Math.abs(N.y) > 0.98 ? Y.set(0, 0, -Math.sign(N.y)) : UP, N).normalize();
    X.applyAxisAngle(N, l.roll ?? 0);
    Y.crossVectors(N, X);
    this.at.set(l.at[0], l.at[1], l.at[2], l.soft ?? 0.12);
    this.x.set(X.x, X.y, X.z, 0).multiplyScalar(l.w / 2);
    this.y.set(Y.x, Y.y, Y.z, 0).multiplyScalar(l.h / 2);
    this.x.w = l.fade?.[0] ?? 0;
    this.y.w = l.fade?.[1] ?? 0;
    color.set(l.color);
    this.light.set(color.r * l.power, color.g * l.power, color.b * l.power, l.spill ?? 1);
    return this;
  }

  copy(o: LampState): this {
    this.at.copy(o.at);
    this.x.copy(o.x);
    this.y.copy(o.y);
    this.light.copy(o.light);
    return this;
  }

  /** Between two states. A lamp that is off in one of them only fades: it does not fly in. */
  mix(a: LampState, b: LampState, t: number): this {
    const from = dark(a) ? b : a;
    const to = dark(b) ? a : b;
    this.at.lerpVectors(from.at, to.at, t);
    this.x.lerpVectors(from.x, to.x, t);
    this.y.lerpVectors(from.y, to.y, t);
    this.light.lerpVectors(a.light, b.light, t);
    this.light.w = from.light.w + (to.light.w - from.light.w) * t;
    return this;
  }
}
const color = new THREE.Color();
const dark = (s: LampState): boolean => s.light.x + s.light.y + s.light.z < 1e-5;

/** Everything a surface has to know about the light, shared by every material on a set. */
export class StudioLight {
  /** Softboxes: middle and edge softness; half-axes, each with how it fades along it; light and spill. */
  readonly uLampAt = { value: quads(LAMPS) };
  readonly uLampX = { value: quads(LAMPS) };
  readonly uLampY = { value: quads(LAMPS) };
  readonly uLampLight = { value: quads(LAMPS) };
  /** What there is where no lamp is: overhead, level, underfoot (linear light). */
  readonly uFill = { value: [new THREE.Color(0), new THREE.Color(0), new THREE.Color(0)] };
  /** The beam through the skylight: where it comes in and its half-width; the way it goes; its light; one side of the window. */
  readonly uBeamAt = { value: new THREE.Vector4(0, 9, 0, 1.6) };
  readonly uBeamDir = { value: new THREE.Vector3(0, -1, 0) };
  readonly uBeamLight = { value: new THREE.Color(0) };
  readonly uBeamSide = { value: new THREE.Vector3(1, 0, 0) };
  /** The morning outside, once there is an outside: towards it, and its light. */
  readonly uDawnDir = { value: new THREE.Vector3(-0.5, 0.2, -0.84).normalize() };
  readonly uDawnLight = { value: new THREE.Color(0) };
  /** World to the car's own frame, for its shadow; how dark that is. */
  readonly uCarInverse = { value: new THREE.Matrix4() };
  readonly uCarShade = { value: 1 };
  /** The car's own headlights: where they are, the way they shine, their light. */
  readonly uHeadAt = { value: [new THREE.Vector3(), new THREE.Vector3()] };
  readonly uHeadDir = { value: new THREE.Vector3(0, 0, 1) };
  readonly uHeadLight = { value: new THREE.Color(0) };
  readonly uSetTime = { value: 0 };

  lamp(i: number, s: LampState): void {
    this.uLampAt.value[i].copy(s.at);
    this.uLampX.value[i].copy(s.x);
    this.uLampY.value[i].copy(s.y);
    this.uLampLight.value[i].copy(s.light);
  }

  /** The moonbeam: from a window at `at`, to a point on the floor. */
  beam(at: THREE.Vector3, to: THREE.Vector3, half: number): void {
    this.uBeamAt.value.set(at.x, at.y, at.z, half);
    const d = this.uBeamDir.value.subVectors(to, at).normalize();
    this.uBeamSide.value.set(1, 0, 0.25).addScaledVector(d, -(d.x + 0.25 * d.z)).normalize();
  }
}

export const LIGHT_UNIFORMS = /* glsl */ `
uniform vec4 uLampAt[${LAMPS}];
uniform vec4 uLampX[${LAMPS}];
uniform vec4 uLampY[${LAMPS}];
uniform vec4 uLampLight[${LAMPS}];
uniform vec3 uFill[3];
uniform vec4 uBeamAt;
uniform vec3 uBeamDir;
uniform vec3 uBeamLight;
uniform vec3 uBeamSide;
uniform vec3 uDawnDir;
uniform vec3 uDawnLight;
uniform mat4 uCarInverse;
uniform float uCarShade;
uniform vec3 uHeadAt[2];
uniform vec3 uHeadDir;
uniform vec3 uHeadLight;
uniform float uSetTime;
`;

/** What the lamps do; P in the set's metres, directions unit and in the world. */
export const LIGHT_GLSL = /* glsl */ `
${SANE_GLSL}
// The room itself, the way a surface this rough mirrors it.
vec3 roomAt(vec3 d, float rough) {
  vec3 c = mix(uFill[1], uFill[0], smoothstep(-0.1, 0.75, d.y));
  c = mix(uFill[2], c, smoothstep(-0.1 - 0.4 * rough, 0.05 + 0.4 * rough, d.y));
  float s = max(dot(d, uDawnDir), 0.0);
  return c + uDawnLight * (0.12 * s * s * s + 0.5 * pow(s, 24.0));
}

// A softbox in a mirror this rough.
vec3 lampSeen(int i, vec3 P, vec3 d, float rough) {
  vec4 l = uLampLight[i];
  if (l.r + l.g + l.b < 1e-4) return vec3(0.0);
  vec3 x = uLampX[i].xyz, y = uLampY[i].xyz;
  vec3 n = cross(x, y);
  float f = dot(d, n);
  vec3 to = uLampAt[i].xyz - P;
  float t = dot(to, n) / f;
  if (f > -1e-5 || t < 0.0) return vec3(0.0);
  vec3 h = d * t - to;
  vec2 size = vec2(dot(x, x), dot(y, y));
  vec2 u = vec2(dot(h, x), dot(h, y)) / size;
  vec2 s = max(uLampAt[i].w + rough * t * 0.8 / sqrt(size), vec2(1e-4));
  // Spread over more than its own size, it is that much weaker.
  vec2 k = (1.0 - smoothstep(1.0 - min(s, vec2(1.0)), 1.0 + s, abs(u))) / max(vec2(1.0), 0.45 + 0.6 * s);
  // Hot in the middle, and dimmer to one side if it was hung that way.
  vec2 side = mix(vec2(1.0), clamp(0.5 + 0.5 * u * sign(vec2(uLampX[i].w, uLampY[i].w)), 0.0, 1.0), abs(vec2(uLampX[i].w, uLampY[i].w)));
  float hot = 1.0 - 0.3 * min(dot(u, u), 1.0);
  return l.rgb * (k.x * k.y * side.x * side.y * hot);
}

// What a white card at P facing N shows of it; \`wrap\` lets it round the edge.
vec3 lampOn(int i, vec3 P, vec3 N, float wrap, out vec3 dir) {
  vec4 l = uLampLight[i];
  vec3 to = uLampAt[i].xyz - P;
  float d2 = dot(to, to);
  dir = to * inversesqrt(d2);
  vec3 n = cross(uLampX[i].xyz, uLampY[i].xyz);
  float half_ = length(n);
  float from = max(-dot(dir, n) / half_, 0.0);
  float w = wrap + min(0.35 * sqrt(half_ / d2), 0.4);
  float on = max((dot(N, dir) + w) / (1.0 + w), 0.0);
  return l.rgb * (l.w * half_ * 4.0 * from * on / (3.14159 * (d2 + half_)));
}

// The moonbeam: a square of window with a cross in it, softer the farther it has come.
float beamAt(vec3 P) {
  vec3 q = P - uBeamAt.xyz;
  float t = dot(q, uBeamDir);
  if (t < 0.0) return 0.0;
  vec3 r = q - uBeamDir * t;
  vec2 u = vec2(dot(r, uBeamSide), dot(r, cross(uBeamDir, uBeamSide))) / (uBeamAt.w * (1.0 + 0.016 * t));
  float soft = 0.03 + 0.012 * t;
  vec2 e = 1.0 - smoothstep(1.0 - soft, 1.0 + soft, abs(u));
  vec2 bar = smoothstep(0.035 - soft * 0.4, 0.035 + soft * 0.75, abs(u));
  return e.x * e.y * mix(0.35, 1.0, bar.x * bar.y);
}

// The headlights' light at a point c metres from one of them: a bright core, a wide skirt.
float headAt(vec3 c) {
  float d2 = dot(c, c);
  float a = dot(c, uHeadDir) * inversesqrt(max(d2, 1e-6));
  return (smoothstep(0.9, 0.995, a) + 0.22 * smoothstep(0.55, 0.95, a)) / (0.35 + d2);
}
// On a white card facing N.
vec3 headsOn(vec3 P, vec3 N) {
  if (uHeadLight.r < 1e-4) return vec3(0.0);
  float sum = 0.0;
  for (int k = 0; k < 2; k++) {
    vec3 c = P - uHeadAt[k];
    sum += headAt(c) * max(-dot(N, normalize(c)), 0.0);
  }
  return uHeadLight * sum;
}

// The car, as two eggs, in the way of light from l; \`wide\` is how big the lamp looks from here.
float carShadow(vec3 P, vec3 l, float wide) {
  vec3 p = (uCarInverse * vec4(P, 1.0)).xyz;
  vec3 d = mat3(uCarInverse) * l;
  float open = 1.0;
  for (int k = 0; k < 2; k++) {
    vec3 c = k == 0 ? vec3(0.0, 0.52, 0.0) : vec3(0.0, 1.0, -0.24);
    vec3 r = k == 0 ? vec3(0.86, 0.4, 1.42) : vec3(0.6, 0.36, 0.86);
    vec3 q = (p - c) / r, v = d / r;
    float far = -dot(q, v) / dot(v, v);
    vec3 near_ = q + v * max(far, 0.0);
    float s = wide * max(far, 0.0) * 0.9 + 0.05;
    open *= smoothstep(-s, s, length(near_) - 1.0);
  }
  return mix(1.0, open, uCarShade);
}
`;
