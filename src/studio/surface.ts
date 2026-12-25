/**
 * The car's surface under the studio's lamps, and that of everything built for a set: the same paint,
 * chrome, glass, cloth and lettering as in the city (character/hero/glsl.ts decides what a pixel is
 * made of), lit by softboxes instead of a sun. The car and the whole set share its programs, one for each part.
 */
import * as THREE from 'three';
import { PART } from '../character/hero/mesh';
import { type HeroUniforms, patchHero, swap } from '../character/hero/shader';
import { LAMPS, LIGHT_GLSL, LIGHT_UNIFORMS, type StudioLight } from './light';

const SHADE = /* glsl */ `
${LIGHT_UNIFORMS}
uniform vec4 uOnSet;
varying vec3 vAt;
${LIGHT_GLSL}

vec3 mirrored(vec3 P, vec3 R, float rough) {
  vec3 c = roomAt(R, rough);
  for (int i = 0; i < ${LAMPS}; i++) c += lampSeen(i, P, R, rough);
  return c;
}

vec3 studioPaint(vec3 n, vec3 P) {
  vec3 N = normalize((vec4(n, 0.0) * viewMatrix).xyz);
  vec3 V = normalize(cameraPosition - P);
  float nov = clamp(dot(N, V), 0.0, 1.0);
  vec3 R = reflect(-V, N);
  // A strip of chrome a few pixels wide bends through half the room from one of them to the next. Asked
  // for one direction each, they would answer lamp, dark, lamp, dark: a row of dots that crawls when
  // anything moves. So every pixel mirrors all of what it covers.
  float spread = min(max(0.75 * max(length(dFdx(R)), length(dFdy(R))), gBend), 1.5);
  // (Where a round bar of it turns away from us, all of the room is in the last pixel.)
  spread = max(spread, 0.6 * (1.0 - smoothstep(mix(0.0, 0.08, S.metal), mix(0.14, 0.3, S.metal), nov)));
  float graze = pow(1.0 - nov, 5.0);
  float ao = S.ao;
  float open = clamp(ao * 1.25 - 0.12, 0.0, 1.0);

  // What a white card here would show.
  float up = N.y * 0.5 + 0.5;
  vec3 room = mix(uFill[2] + uFill[1] * 0.35, uFill[0] * 0.55 + uFill[1] * 0.45, up);
  vec3 light = room * ao;
  vec3 round_ = light;
  vec3 dir;
  float nook = mix(ao, 1.0, 0.35);
  // (Things on a set stand in the car's shadow; the car does not stand in its own.)
  bool shaded = uOnSet.x > 0.5;
  for (int i = 0; i < ${LAMPS}; i++) {
    if (uLampLight[i].w * (uLampLight[i].r + uLampLight[i].g + uLampLight[i].b) < 1e-4) continue;
    vec3 e = lampOn(i, P, N, 0.0, dir);
    float s = nook;
    if (shaded) s *= carShadow(P, dir, 0.35);
    light += e * s;
    if (S.soft > 0.0) round_ += lampOn(i, P, N, 0.55, dir) * s;
  }
  float beam = beamAt(P);
  if (beam > 0.0) {
    float s = shaded ? carShadow(P, -uBeamDir, 0.03) : 1.0;
    vec3 b = uBeamLight * beam * s;
    light += b * max(-dot(N, uBeamDir), 0.0);
    round_ += b * max(0.3 - 0.7 * dot(N, uBeamDir), 0.0);
  }
  float low = dot(uDawnLight, vec3(0.333));
  float dawn = low > 1e-4 ? (shaded ? carShadow(P, uDawnDir, 0.05) : 1.0) * nook : 0.0;
  light += uDawnLight * max(dot(N, uDawnDir), 0.0) * dawn;
  round_ += uDawnLight * max(0.3 + 0.7 * dot(N, uDawnDir), 0.0) * dawn;

  if (shaded) {
    vec3 h = headsOn(P, N) * nook;
    light += h;
    round_ += h;
  }

  vec3 c = S.color * (1.0 - S.metal) * mix(light, round_, S.soft * 0.75);
  c += S.soft * S.color * pow(1.0 - nov, 2.5) * round_ * 0.35 * ao;

  // The room in its base layer, in all its flakes together and in its clear coat: one place in the program that
  // looks into it, and nobody looks who has none of the last two.
  float rough = 1.0 - S.gloss;
  vec3 deep = vec3(0.0), haze = vec3(0.0), top = vec3(0.0);
  for (int k = 0; k < 3; k++) {
    if ((k == 1 && S.flake <= 0.0) || (k == 2 && S.coat <= 0.0)) continue;
    vec3 seen = mirrored(P, R, k == 0 ? max(rough, spread) : k == 1 ? 0.55 : spread);
    if (k == 0) deep = seen;
    else if (k == 1) haze = seen;
    else top = seen;
  }

  // The base layer.
  vec3 f0 = mix(vec3(0.035), S.color, S.metal);
  vec3 f1 = f0 + (max(vec3(S.gloss * S.gloss), f0) - f0) * graze;
  c += deep * open * f1 * mix(S.gloss, 1.0, S.metal);
  vec3 spark = vec3(0.0);
  float dull = sqrt(max(rough, min(spread * spread, 1.0)));
  if (beam > 0.0) spark += uBeamLight * beam * pow(max(-dot(R, uBeamDir), 0.0), mix(900.0, 7.0, dull)) * mix(14.0, 0.7, dull);
  if (low > 1e-4) spark += uDawnLight * dawn * pow(max(dot(R, uDawnDir), 0.0), mix(900.0, 7.0, dull)) * mix(14.0, 0.7, dull);
  c += spark * f1 * mix(S.gloss, 1.0, S.metal);

  // Flakes, each catching a lamp of its own.
  if (S.flake > 0.0) {
    float seen = 1.0 - smoothstep(0.0008, 0.0032, gFoot);
    vec3 cell = vRest * 520.0;
    vec3 fl = hash3(floor(cell)) - 0.5;
    seen *= (1.0 - smoothstep(0.3, 0.62, length(fract(cell) - 0.5 - 0.4 * fl)));
    vec3 rf = reflect(-V, normalize(N + fl * 0.5));
    vec3 lit = lampSeen(0, P, rf, 0.12) + lampSeen(1, P, rf, 0.12) + roomAt(rf, 0.3) * 0.5;
    c += S.flake * (seen * min(lit, vec3(7.0)) * 0.042 + 0.02 * haze) * mix(vec3(1.0), S.color * 1.6, 0.7);
  }

  // Behind glass it is dark, but for what falls in.
  if (gGlass > 0.0) {
    vec3 inLight = room * 0.5 + light * 0.22 + uOnSet.z * vec3(0.3, 0.19, 0.1);
    vec3 beyond = roomAt(-V, 0.3) * 0.45;
    c = mix(c, mix(S.inner * inLight, beyond, gThrough) * mix(1.0, 0.75, gPane), gGlass);
    // A drawn shine, where the set is not pretending to be a photograph.
    if (uOnSet.y > 0.0) {
      float g = (abs(vRestN.x) > 0.6 ? -vRest.z * sign(vRestN.x) : vRest.x * sign(vRestN.z)) * 0.8 + vRest.y - (V.x + V.z) * 0.55;
      float shine = smoothstep(0.0, 0.03, abs(fract(g * 0.9) - 0.5) - 0.36) + 0.7 * smoothstep(0.0, 0.03, 0.03 - abs(abs(fract(g * 0.9) - 0.5) - 0.3));
      c += shine * gGlass * gPane * uOnSet.y * (uFill[0] + uFill[1]) * 0.35;
    }
  }

  // The clear coat, which is where a car lives.
  float fc = (mix(0.075, 0.07, gGlass) + 0.8 * graze) * S.coat;
  c = c * (1.0 - fc) + (top * open + spark * 2.0) * fc;
  // The cloth of a lamp that is on the set shows what the lamp is doing.
  if (int(vMat.x + 0.5) == K_LIGHT && vMat.w > 239.5 && vMat.w < 246.5) S.glow = min(uLampLight[int(vMat.w - 239.5)].rgb, vec3(1.9)) * S.color;
  // (A hair of chrome brighter than any film can hold would be a row of dots once it is a pixel wide.)
  return min(c, vec3(mix(3.5, 0.6, smoothstep(0.15, 0.6, spread)))) + S.glow;
}
`;

const COMPOSE = /* glsl */ `
  outgoingLight = studioPaint(normal, vAt);`;

/** `x`: it stands on the set (and in the car's shadow), `y`: cartoon shine on glass, `z`: a light on in the cabin. */
export type OnSet = THREE.IUniform<THREE.Vector4>;

/** The materials of a set, by `PART`: for the car, given its uniforms; for the things on the set, given theirs. */
export function studioMaterials(uniforms: HeroUniforms, light: StudioLight, onSet: OnSet, name: string): THREE.Material[] {
  return Object.entries(PART).map(([part, k]) => studioMaterial(uniforms, light, onSet, `${name}-${part}`, k));
}

function studioMaterial(uniforms: HeroUniforms, light: StudioLight, onSet: OnSet, name: string, part: number): THREE.Material {
  const material = new THREE.MeshLambertMaterial({ name });
  material.defines = { HERO_PART: part };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, light, { uOnSet: onSet });
    patchHero(shader, SHADE, COMPOSE);
    shader.fragmentShader = swap(shader.fragmentShader, '#include <tonemapping_fragment>', 'gl_FragColor = sane(gl_FragColor);\n#include <tonemapping_fragment>');
    shader.vertexShader = swap(swap(shader.vertexShader, '#include <common>', 'varying vec3 vAt;\n#include <common>'), '#include <project_vertex>', '#include <project_vertex>\n  vAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  };
  material.customProgramCacheKey = () => 'studio-surface';
  return material;
}
