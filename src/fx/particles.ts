/**
 * The effects' particles: dust, sparks, confetti, pizza. All of them are one buffer, drawn twice: first what
 * is printed (it hides what is behind it, and the lens has to know where it is: `PRINTED` in `looks.ts`),
 * then what is soft or shines.
 *
 * **They fly by themselves.** A particle's whole life follows from how it was thrown, so it is written
 * into the buffer once, at its birth, and the vertex shader works out where it is now: drag, gravity
 * toward the middle of whichever world it is on, wind, swaying, bouncing, lying down. The processor's
 * part of a frame is what is thrown in that frame, and nothing at all when nothing is.
 *
 * The buffer is a ring: when it is full, the oldest go first, which nobody has ever noticed. What each
 * one looks like is in `looks.ts`; how handfuls of them are thrown is in `bursts.ts`.
 *
 * **They stand in the light of the place** (`render/shaders/light.ts`): smoke is lit from the sun's side
 * and golden at sunset, confetti flashes as it turns, and at night dust is dark. What glows by itself is
 * as bright as the hour's exposure wants it.
 *
 * **They keep out of the lens.** The chase camera flies through the air the hero has just left, and so
 * into whatever the hero kicks up. Two guards: soft things fade as they come nearer the camera than
 * `nearFade` (set each frame from how far away the hero is), and nothing small may grow beyond
 * `uMaxSize` of the view.
 *
 * Colours are premultiplied, which lets paint and light share the draw: a spark adds, a pizza covers.
 */
import * as THREE from 'three';
import { type PlanetLighting, planetLighting } from '../render/litMaterial';
import { LIGHT_GLSL } from '../render/shaders/light';
import { NOISE_GLSL } from '../vendor/tinyplanet/render/shaders/noise';
import { LOOK, LOOKS_FRAGMENT, POSE, PRINTED } from './looks';

/** How many there can be at once. */
export const MAX_PARTICLES = 1024;
/** Numbers for each in the buffer. */
const STRIDE = 24;
/** The clock is put back this often (s), if there is never a moment with nothing in the air. */
const LONG = 600;

/** What is thrown. Take one from `Particles.fresh()`, which is back to its defaults, fill in the rest. */
export interface Spawn {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Half its width at the start and at the end (m). */
  size0: number;
  size1: number;
  life: number;
  /** Seconds until it appears. */
  delay: number;
  /** Linear colour and opacity. */
  r: number;
  g: number;
  b: number;
  a: number;
  /**
   * Gravity (m/s²; negative rises) and the air's hold (1/s): it comes down at gravity/drag. A hold below 0:
   * it hangs where it is and is only drawn out by its speed, like a mote one flies past.
   */
  gravity: number;
  drag: number;
  /** Drawn out along its way: metres for each m/s. */
  stretch: number;
  look: number;
  pose: number;
  /** Turning (rad/s). */
  spin: number;
  /** How much of its light is its own, 0…1. */
  own: number;
  /** Metres down to what it lands on; negative: nothing there. */
  floor: number;
  /** How much of its speed it keeps when it lands; 0: it lies down. */
  bounce: number;
  /** How far it sails from side to side (m), and how much the wind has of it. */
  sway: number;
  seed: number;
  /** It may fill more of the view than small things may: a cloud somebody meant to be large. */
  large: boolean;
  /** There is only one of it: not to be thinned for reduce motion. */
  always: boolean;
}

const VERTEX = /* glsl */ `
#ifdef PLANET
${NOISE_GLSL}
${LIGHT_GLSL}
uniform highp sampler2DShadow uShadowMapNear;
uniform mat4 uShadowMatrixMid;
uniform float uShadowNearOn;
uniform vec3 uShadowBias;
#endif
attribute vec4 pAt;    // where it was born, when
attribute vec4 pGo;    // how it was thrown, how long it lives
attribute vec4 pHow;   // half-width at both ends, gravity, drag
attribute vec4 pInk;
attribute vec4 pLook;  // look + 64 * pose, spin, stretch, own light
attribute vec4 pEnd;   // the floor below, bounce, sway, seed
uniform float uNow;
uniform float uPrinted;
uniform vec2 uNearFade;
uniform float uMaxSize;
uniform vec3 uWind;
uniform vec3 uRide;    // how fast whoever watches is going
uniform vec3 uHero;    // whose head stars go round
uniform vec3 uHeroUp;
uniform vec4 uUpright; // a set of the studio's: its straight up, and 1; in the world, 0
uniform vec3 uSetKey, uSetFill, uSetToKey;
varying vec2 vUv;
flat varying vec4 vInk;
flat varying vec4 vWhat;
flat varying vec3 vKey;
flat varying vec3 vFill;
flat varying vec3 vToKey;
flat varying vec4 vGlint;

vec3 about(vec3 v, vec3 axis, float a) {
  float c = cos(a), s = sin(a);
  return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
}

#ifdef PLANET
// Whether the sun gets to it: one lookup in the map round the hero. (Not by \`textureLod\`, though a corner of a triangle has
// no level but the first: for a shadow map, Direct3D has that in pixels only. Windows' compiler turned the whole program
// down, and with the first puff of smoke the browser dropped the picture: docs/DESIGN.md §15.7.)
float reaches(vec3 p) {
  if (uShadowNearOn < 0.5) return 1.0;
  vec3 q = (uShadowMatrixMid * vec4(p, 1.0)).xyz;
  if (max(abs(q.x), abs(q.y)) > 0.98 || abs(q.z) > 1.0) return 1.0;
  return texture(uShadowMapNear, vec3(q.x * 0.25 + 0.75, q.y * 0.5 + 0.5, q.z * 0.5 + 0.5 - uShadowBias.y));
}
#endif

void main() {
  float age = uNow - pAt.w;
  float t = age / pGo.w;
  float pose = floor(pLook.x / 64.0);
  float look = pLook.x - pose * 64.0;
  // (Asked this way round, one that was never thrown, with no life to divide by, is not there either.)
  if (!(age >= 0.0 && t < 1.0) || float((${PRINTED} >> int(look + 0.5)) & 1) != uPrinted) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  bool soft_ = look < ${LOOK.star}.0 || look > ${LOOK.chunk}.5 && look < ${LOOK.splat}.5;
  bool orbits = pose > ${POSE.hoop}.5;
  vec3 home = orbits ? uHero : pAt.xyz;
  vec3 up = orbits ? uHeroUp : uUpright.w > 0.5 ? uUpright.xyz : normalize(home);
  vec3 e1 = normalize(cross(up, abs(up.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 e2 = cross(up, e1);
  float seed = pEnd.w;

  // ---- Where it is by now
  float g = pHow.z, k = pHow.w, floor_ = pEnd.x;
  float held = exp(-k * age);
  float go = k > 1e-3 ? (1.0 - held) / k : age;
  float climb = dot(pGo.xyz, up);
  vec3 along = pGo.xyz - up * climb;
  float h = climb * go - g * (k > 1e-3 ? (age - go) / k : 0.5 * age * age);
  vec3 v = along * held + up * (climb * held - g * go);
  if (k < 0.0) {
    // It hangs in the air.
    go = h = 0.0;
    v = pGo.xyz + uRide;
  }
  float busy = age;   // for how long it has been turning and swaying
  float lie = 0.0;
  float slide = go;
  if (floor_ >= 0.0 && pEnd.y > 0.0) {
    // It bounces: each hop a share of the one before. The air is left out of its ups and downs.
    float gg = max(g, 0.5);
    float vb = sqrt(climb * climb + 2.0 * gg * floor_);
    float hit = (climb + vb) / gg;
    if (age < hit) {
      h = climb * age - 0.5 * gg * age * age;
      v = along * held + up * (climb - gg * age);
    } else {
      float e = pEnd.y;
      float a = age - hit;
      vb *= e;
      float hop = 2.0 * vb / gg;
      float last = hit + hop * (1.0 + e + e * e + e * e * e);
      for (int i = 0; i < 4; i++) {
        if (a < hop) break;
        a -= hop;
        vb *= e;
        hop *= e;
      }
      bool still_ = age > last;
      h = still_ ? -floor_ : -floor_ + vb * a - 0.5 * gg * a * a;
      busy = min(age, last);
      // Every touch takes some of its way from it.
      float there = k > 1e-3 ? (1.0 - exp(-k * hit)) / k : hit;
      slide = there + (min(go, k > 1e-3 ? (1.0 - exp(-k * last)) / k : last) - there) * 0.55;
      v = still_ ? vec3(0.0) : along * held * 0.55 + up * (vb - gg * a);
      lie = smoothstep(last - 0.12, last, age);
    }
  } else if (floor_ >= 0.0) {
    // It comes down as fast as the air lets it, and there it stays.
    float down = k > 1e-3 ? (k * floor_ + climb) / max(g, 0.05) + 1.0 / k : (climb + sqrt(climb * climb + 2.0 * g * floor_)) / max(g, 0.05);
    busy = min(age, down);
    lie = smoothstep(down - 0.3, down, age);
    if (h < -floor_ || age > down) {
      h = -floor_;
      v = vec3(0.0);
    }
  }
  vec3 p = home + along * slide + up * h;
  float sway = pEnd.z;
  if (sway > 0.0) {
    float w = 2.3 + 2.4 * fract(seed * 7.13);
    float ramp = min(busy * 1.6, 1.0) * sway * 0.5;
    p += (e1 * sin(busy * w + seed * 6.3) + e2 * cos(busy * w * 0.83 + seed * 17.0)) * ramp;
    p += uWind * (busy - (k > 1e-3 ? (1.0 - exp(-k * busy)) / k : 0.0)) * min(sway * 2.0, 1.0);
  }
  if (orbits) {
    float a = seed * 6.2831853 + pLook.y * age;
    p = home + up * (pAt.y + 0.07 * sin(age * 9.0 + seed * 12.0)) + (e1 * cos(a) + e2 * sin(a)) * pAt.x * min(t * 6.0, 1.0);
  }

  // ---- How it is held
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  // Sizes are metres in the particle's own frame: scaled as the frame is.
  float unit = length(modelViewMatrix[0].xyz);
  float dist = -mv.z / max(unit, 1e-9);
  bool big = look > ${LOOK.drop}.5 && look < ${LOOK.rays}.5 || look > ${LOOK.spark}.5 && look < ${LOOK.glow}.5;
  float grow = soft_ ? 1.0 - (1.0 - t) * (1.0 - t) : t;
  if (big) grow = 1.0 - (1.0 - t) * (1.0 - t) * (1.0 - t);
  float size = mix(pHow.x, pHow.y, grow);
  if (!soft_) {
    // Things pop up a little too large, and shrink away.
    float in_ = min(age / 0.13, 1.0);
    size *= in_ * (1.0 + 0.9 * (1.0 - in_)) * (1.0 - smoothstep(0.84, 1.0, t));
  } else if (look > ${LOOK.rays}.5 && look < ${LOOK.bubble}.5) {
    size *= min(age / 0.2, 1.0) * (1.0 + 0.35 * smoothstep(0.94, 1.0, t));
  } else if (look > ${LOOK.bubble}.5 && look < ${LOOK.twinkle}.5) {
    size *= sin(3.14159265 * sqrt(t));
  }
  size = min(size, (big ? 0.55 : pEnd.y < 0.0 ? 0.3 : uMaxSize) * max(dist, 0.0));
  float turn = seed * 6.2831853 + pLook.y * busy;
  vec2 c = position.xy;
  vUv = c;
  vec3 nrm = up;
  float back = 0.0;
  vec2 ax = vec2(1.0, 0.0);
  if (pose < 0.5 || orbits) {
    // (A streak is what a thing leaves on the picture: by its way past the camera, not past the street.)
    vec2 sv = (modelViewMatrix * vec4(v - uRide, 0.0)).xy / max(unit, 1e-9) * pLook.z;
    float sl = length(sv);
    if (pLook.z > 0.0) ax = sl > 1e-4 ? sv / sl : ax;
    else if (look > ${LOOK.puff}.5 && look != ${LOOK.bubble}.0) {
      // Pictures stand up, and rock a little; the rest may lie any way round.
      float tip = look > ${LOOK.twinkle}.5 && look < ${LOOK.note}.5 ? sin(turn) * 0.45 : look == ${LOOK.twinkle}.0 ? 0.0 : turn;
      ax = vec2(cos(tip), sin(tip));
    }
    vec2 ay = vec2(-ax.y, ax.x);
    mv.xy += (ax * c.x * (size + sl) + ay * c.y * size) * unit;
    // The comic's star stands behind the hands, its strokes and glints before them.
    mv.z += unit * (look == ${LOOK.burst}.0 ? -0.35 : look > ${LOOK.puff}.5 && look < ${LOOK.star}.0 ? min(size, 0.25) : 0.0);
    // Dust is a ball and not a card: it is as near as its near side, or the road would cut it off flat.
    if (look < ${LOOK.puff}.5) mv.xyz *= 1.0 - min(size, 0.3 * max(dist, 0.0)) / max(dist, 1e-6);
  } else {
    vec3 A, B;
    if (pose < 1.5) {
      vec3 axis = normalize(vec3(fract(seed * 13.7), fract(seed * 29.3), fract(seed * 47.1)) - 0.5 + vec3(1e-3));
      A = about(e1, axis, turn);
      B = about(e2, axis, turn);
      // Down on the ground it lies, whichever way it came.
      vec3 fa = e1 * cos(turn) + e2 * sin(turn);
      float side = dot(cross(A, B), up) < 0.0 ? -1.0 : 1.0;
      A = normalize(mix(A, fa, lie) + 1e-4);
      B = normalize(mix(B, cross(up, fa) * side, lie) + 1e-4);
      B = normalize(B - A * dot(A, B) + 1e-5);
      p += up * (0.012 + 0.012 * seed + size * 0.25 * (1.0 - lie) * step(0.0, floor_) * step(h, -floor_ + size));
    } else {
      vec3 n = pose < 2.5 ? up : normalize(pGo.xyz);
      vec3 a0 = pose < 2.5 ? e1 : normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
      if (pose > 2.5) p = home;
      A = a0 * cos(turn) + cross(n, a0) * sin(turn);
      B = cross(n, A);
      p += pose < 2.5 ? up * 0.03 : vec3(0.0);
    }
    p += (A * c.x + B * c.y) * size;
    // As high above the ground at its corners as in its middle: small worlds curve.
    if (pose > 1.5 && pose < 2.5 && uUpright.w < 0.5) p *= length(home) / length(p);
    mv = modelViewMatrix * vec4(p, 1.0);
    // Off the paving, toward the eye, so that no paint fights it.
    if (pose > 1.5 && pose < 2.5 || lie > 0.5) mv.xyz *= 1.0 - 0.02 * unit / max(length(mv.xyz), 1e-9);
    nrm = cross(A, B);
  }
  gl_Position = projectionMatrix * mv;

  // ---- What light there is
  vec3 wn = normalize(mat3(modelMatrix) * nrm);
  vec3 world = (modelMatrix * vec4(p, 1.0)).xyz;
  vec3 eye = normalize(cameraPosition - world);
  if (pose > 0.5 && !orbits && dot(wn, eye) < 0.0) {
    wn = -wn;
    back = 1.0;
  }
  vec3 key = uSetKey, fill = uSetFill, toKey = uSetToKey;
  float mine = 1.0, hot = 2.0;
#ifdef PLANET
  if (uUpright.w < 0.5) {
    Light l = lightAt(world, wn, reaches(world));
    vec3 wup = groundUp(world);
    key = l.key;
    toKey = l.toKey;
    fill = l.fill + l.other * max(dot(wn, l.toOther), 0.0);
    // As bright as the hour's exposure (render/grade.ts) wants a thing that glows.
    float noon = uAway.w > 0.0 ? 0.55 : smoothstep(-0.12, 0.62, dot(wup, uSunDir));
    mine = mix(0.46, 1.35, noon);
    hot = mix(1.0, 4.2, noon);
  }
#endif
  float glint = 0.0;
  if (pose > 0.5 && !orbits) {
    // A flat thing: its whole face is as light as it is turned, and a little of the sun comes through.
    float d = dot(wn, toKey);
    glint = pow(max(dot(reflect(-eye, wn), toKey), 0.0), 24.0);
    fill += key * (max(d, 0.0) * 0.8 + max(-d, 0.0) * 0.32);
    vKey = key * glint * 2.0;
    vToKey = vec3(0.0, 0.0, 1.0);
  } else {
    vKey = key;
    vec3 kv = (viewMatrix * vec4(toKey, 0.0)).xyz;
    vToKey = vec3(dot(kv.xy, ax), dot(kv.xy, vec2(-ax.y, ax.x)), kv.z);
  }
  vFill = fill;
  vGlint = vec4(glint, back, mine, hot);
  float a = pInk.a;
  if (soft_) {
    a *= min(age / 0.05, 1.0);
    // (The comic's star does not fade: it is eaten from the middle.)
    if (look != ${LOOK.burst}.0) a *= 1.0 - smoothstep(0.55, 1.0, t);
    if (!big) a *= smoothstep(uNearFade.x, uNearFade.y, dist);
  } else a *= smoothstep(0.5, 1.1, dist);
  vInk = vec4(pInk.rgb, a);
  vWhat = vec4(look, t, seed, pLook.w);
}
`;

const FIELDS = ['pAt', 'pGo', 'pHow', 'pInk', 'pLook', 'pEnd'] as const;

export class Particles {
  /** What is printed; what is soft hangs under it, so that this one is all there is to add or hide. */
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  private readonly soft: THREE.ShaderMaterial;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly data = new Float32Array(MAX_PARTICLES * STRIDE);
  private readonly buffer: THREE.InstancedInterleavedBuffer;
  /** What has been written and not uploaded: two stretches at most, as the ring comes round. */
  private readonly ranges = [{ start: 0, count: 0 }, { start: 0, count: 0 }];
  private head = 0;
  private used = 0;
  private fresh_ = 0;
  private now = 0;
  /** When the last of them is gone. */
  private over = 0;
  private lighting: PlanetLighting | null = null;
  /** Its program is not compiled before it is drawn: so it is drawn, empty, the first time it can be. */
  private cold = true;
  private skip = 0;
  private salt = 1;
  /** Spawns are thinned by this factor (reduce motion). */
  density = 1;
  /** Soft things nearer the camera than x metres are gone, beyond y fully there (see the header). */
  readonly nearFade: THREE.Vector2;
  /** The wind (m/s, planet-local): what sways goes with it. */
  readonly wind: THREE.Vector3;
  /** How fast the camera goes (m/s, planet-local), more or less: streaks are drawn along the way past it. */
  readonly ride: THREE.Vector3;
  /** Whose head the stars go round, and which way is up there. */
  readonly hero: THREE.Vector3;
  readonly heroUp: THREE.Vector3;
  private readonly scratch: Spawn = {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size0: 0, size1: 0, life: 1, delay: 0, r: 1, g: 1, b: 1, a: 1,
    gravity: 0, drag: 0, stretch: 0, look: 0, pose: 0, spin: 0, own: 0, floor: -1, bounce: 0, sway: 0, seed: 0, large: false, always: false,
  };

  constructor() {
    const g = this.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.data, STRIDE, 1).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedInterleavedBuffer;
    this.buffer.onUpload(() => {
      this.fresh_ = 0;
    });
    FIELDS.forEach((name, i) => g.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
    g.instanceCount = 0;
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
    this.material = new THREE.ShaderMaterial({
      name: 'particles',
      vertexShader: VERTEX,
      fragmentShader: LOOKS_FRAGMENT,
      uniforms: {
        uNow: { value: 0 },
        uPrinted: { value: 1 },
        uNearFade: { value: new THREE.Vector2(1.2, 2.5) },
        // At most about 7° across: at the feet of a hero 7 m away, under a metre.
        uMaxSize: { value: 0.06 },
        uWind: { value: new THREE.Vector3() },
        uRide: { value: new THREE.Vector3() },
        uHero: { value: new THREE.Vector3() },
        uHeroUp: { value: new THREE.Vector3(0, 1, 0) },
        uUpright: { value: new THREE.Vector4(0, 1, 0, 0) },
        // Without the planet's light: the stand-in sun of the sandboxes.
        uSetKey: { value: new THREE.Color(1.5, 1.42, 1.3) },
        uSetFill: { value: new THREE.Color(0.55, 0.6, 0.72) },
        uSetToKey: { value: new THREE.Vector3(0.557, 0.658, 0.506) },
      },
      transparent: true,
      toneMapped: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      // The scene's alpha says how much of its light is fill (render/litMaterial.ts): none of ours.
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    });
    const u = this.material.uniforms;
    this.nearFade = u.uNearFade.value as THREE.Vector2;
    this.wind = u.uWind.value as THREE.Vector3;
    this.ride = u.uRide.value as THREE.Vector3;
    this.hero = u.uHero.value as THREE.Vector3;
    this.heroUp = u.uHeroUp.value as THREE.Vector3;
    this.soft = this.material.clone();
    this.soft.depthWrite = false;
    this.soft.uniforms = { ...u, uPrinted: { value: 0 } };
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = 'particles';
    const soft = new THREE.Mesh(g, this.soft);
    soft.name = 'particles-soft';
    this.mesh.add(soft);
    this.mesh.renderOrder = 4;
    soft.renderOrder = 4.5;
    this.mesh.frustumCulled = soft.frustumCulled = false;
    // (Its program is the light's: known by now, or by the time it is first drawn, whichever is sooner.
    // Drawn in the wrong light once, it would be compiled twice.)
    this.mesh.onBeforeRender = () => this.follow();
    soft.onAfterRender = () => {
      this.cold = false;
    };
    this.follow();
  }

  /**
   * On a set of the studio's: straight up is one way everywhere, and the light is what the set says
   * (the same program does both).
   */
  onSet(key: THREE.Color, fill: THREE.Color, toKey: THREE.Vector3): void {
    const u = this.material.uniforms;
    (u.uUpright.value as THREE.Vector4).set(0, 1, 0, 1);
    u.uSetKey.value = key;
    u.uSetFill.value = fill;
    u.uSetToKey.value = toKey;
  }

  /** How many are about, or about to be. (Counted: for tests and measurements.) */
  get count(): number {
    let n = 0;
    for (let i = 0; i < this.used; i++) {
      const k = i * STRIDE;
      if (this.now - this.data[k + 3] < this.data[k + 7]) n++;
    }
    return n;
  }

  /** What goes to the graphics card, `stride` numbers for each (for tests). */
  get numbers(): Float32Array {
    return this.data;
  }

  get stride(): number {
    return STRIDE;
  }

  /** The one to fill in and `spawn`: as if nobody had touched it. */
  fresh(): Spawn {
    const s = this.scratch;
    s.vx = s.vy = s.vz = 0;
    s.size0 = s.size1 = 0.1;
    s.life = 1;
    s.delay = 0;
    s.r = s.g = s.b = s.a = 1;
    s.gravity = s.drag = s.stretch = 0;
    s.look = s.pose = 0;
    s.spin = s.own = 0;
    s.floor = -1;
    s.bounce = s.sway = 0;
    s.large = s.always = false;
    // A cheap even spread: every one its own, and the same in every replay.
    this.salt = (this.salt + 0.6180339887) % 1;
    s.seed = this.salt;
    return s;
  }

  spawn(s: Spawn): void {
    // Thinning for reduce motion: keep every so-many-th.
    if (this.density < 1 && !s.always) {
      this.skip += this.density;
      if (this.skip < 1) return;
      this.skip -= 1;
    }
    const d = this.data;
    const k = this.head * STRIDE;
    const life = Math.max(0.05, s.life);
    d[k] = s.x;
    d[k + 1] = s.y;
    d[k + 2] = s.z;
    d[k + 3] = this.now + s.delay;
    d[k + 4] = s.vx;
    d[k + 5] = s.vy;
    d[k + 6] = s.vz;
    d[k + 7] = life;
    d[k + 8] = s.size0;
    d[k + 9] = s.size1;
    d[k + 10] = s.gravity;
    d[k + 11] = s.drag;
    d[k + 12] = s.r;
    d[k + 13] = s.g;
    d[k + 14] = s.b;
    d[k + 15] = s.a;
    d[k + 16] = s.look + 64 * s.pose;
    d[k + 17] = s.spin;
    d[k + 18] = s.stretch;
    d[k + 19] = s.own;
    d[k + 20] = s.floor;
    d[k + 21] = s.large ? -1 : s.bounce;
    d[k + 22] = s.sway;
    d[k + 23] = s.seed;
    this.head = (this.head + 1) % MAX_PARTICLES;
    this.used = Math.max(this.used, this.head === 0 ? MAX_PARTICLES : this.head);
    this.fresh_ = Math.min(MAX_PARTICLES, this.fresh_ + 1);
    this.over = Math.max(this.over, this.now + s.delay + life);
  }

  /** All gone, now: the clock jumps past the end of them. */
  clear(): void {
    this.now = Math.max(this.now, this.over);
    this.settle();
  }

  update(dt: number): void {
    this.now += dt;
    this.settle();
    if (this.now > LONG) this.rewind();
    const u = this.material.uniforms;
    u.uNow.value = this.now;
    this.follow();
    this.geometry.instanceCount = this.used > 0 ? this.used : 1;
    this.mesh.visible = this.used > 0 || this.cold;
    if (this.fresh_ > 0) this.upload();
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.soft.dispose();
  }

  /** With nobody left, the ring and the clock start over, so that neither ever runs long. */
  private settle(): void {
    if (this.used === 0 || this.now < this.over) return;
    this.now = this.over = 0;
    this.head = this.used = this.fresh_ = 0;
    // (The slot that is drawn when nothing is: long dead.)
    this.data[3] = -1e6;
  }

  /** The clock put back, for everybody at once: seconds counted for hours are no use to a shader. */
  private rewind(): void {
    for (let i = 0; i < this.used; i++) this.data[i * STRIDE + 3] -= LONG;
    this.now -= LONG;
    this.over -= LONG;
    this.fresh_ = this.used;
    if (this.used === MAX_PARTICLES) return;
    this.head = this.used;
  }

  /** What was written since the last upload: the stretch before the head, and its part round the corner. */
  private upload(): void {
    const b = this.buffer;
    const [a, c] = this.ranges;
    b.updateRanges.length = 0;
    const from = this.head - this.fresh_;
    a.start = Math.max(0, from) * STRIDE;
    a.count = this.head * STRIDE - a.start;
    if (a.count > 0) b.updateRanges.push(a);
    if (from < 0) {
      c.start = (MAX_PARTICLES + from) * STRIDE;
      c.count = -from * STRIDE;
      b.updateRanges.push(c);
    }
    b.needsUpdate = true;
  }

  /** When the world has another light (or none): the program is made against that light's own uniforms. */
  private follow(): void {
    const light = planetLighting();
    if (light === this.lighting) return;
    this.lighting = light;
    for (const m of [this.material, this.soft]) {
      if (light) {
        for (const [name, u] of Object.entries(light.uniforms)) if (!(name in OWN)) m.uniforms[name] = u;
        m.defines = { PLANET: 1 };
      } else m.defines = {};
      m.needsUpdate = true;
    }
    this.cold = true;
  }
}

/** Uniforms of the particles' own, which the light's may not replace. */
const OWN: Record<string, true> = { uNow: true, uPrinted: true, uNearFade: true, uMaxSize: true, uWind: true, uRide: true, uHero: true, uHeroUp: true, uUpright: true, uSetKey: true, uSetFill: true, uSetToKey: true };
