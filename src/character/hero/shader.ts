/**
 * The hero's material: a lit material (render/litMaterial.ts, so the planet's sun, sky and
 * shadow maps light it like the city) whose surface is drawn by hero/glsl.ts and finished here with
 * reflections: a base layer (metal, rubber, enamel) and a clear coat over it, both mirroring an
 * analytic world: the sky, a warm horizon, a blurred skyline that slides by as the car drives, the
 * ground under it, and the sun. No environment map is rendered or sampled.
 *
 * It comes as three, one for each part a hero mesh is made of (mesh.ts, `PART`): the same shader with
 * only that part's kinds of surface in it. Every hero mesh shares them and their three programs. The
 * uniforms (`HeroUniforms`) are what the wardrobe, the face and the pose write.
 */
import * as THREE from 'three';
import { createLitMaterial, planetLighting } from '../../render/litMaterial';
import { heroDecals } from './decals';
import { HERO_SURFACE, HERO_VERTEX, HERO_VERTEX_DECL, MAX_GRAINS } from './glsl';
import { PART } from './mesh';

/** Everything the hero's shader is told; one set per car. */
export class HeroUniforms {
  /** Base coat, second and third colour of the pattern, roof (linear). */
  readonly uPaint = { value: [new THREE.Color(), new THREE.Color(), new THREE.Color(), new THREE.Color()] };
  /** Bumpers, mirror cherries, seats, hub caps' enamel. */
  readonly uTrim = { value: new THREE.Color() };
  readonly uIris = { value: new THREE.Color(0x0fa3b8) };
  /** Which pattern the paint has (glsl.ts, paintAt). */
  readonly uPattern = { value: 0 };
  /** The noises that pattern is made of, two vectors each, and where each of its three sums of them ends (wardrobe.ts, GRAINS). */
  readonly uGrain = { value: Array.from({ length: 2 * MAX_GRAINS }, () => new THREE.Vector4()) };
  readonly uGrains = { value: new THREE.Vector3(0, 0, 0) };
  /** Metal of the base coat, clear coat, flakes, metal of the trim. */
  readonly uFinish = { value: new THREE.Vector4(0, 1, 0, 0) };
  /** Where the eyes look (−1 … 1: car's left, up), the pupils' size, how far they turn in. */
  readonly uGaze = { value: new THREE.Vector4(0, 0, 1, 0.06) };
  /** Lids of each eye: upper (0 open … 1 shut), lower, tilt (+ worried, − cross), bow of the shut line. */
  readonly uLidL = { value: new THREE.Vector4(0, 0, 0, 0) };
  readonly uLidR = { value: new THREE.Vector4(0, 0, 0, 0) };
  /** What is drawn in the eyes (0 pupils, 1 hearts, 2 spirals, 3 stars), spare, headlight glow, spare. */
  readonly uEyeArt = { value: new THREE.Vector4(0, 0, 0, 0) };
  /** Smile (−1 … 1), how far open (0 … 1), half-width (m), skew. */
  readonly uMouth = { value: new THREE.Vector4(0.55, 0, 0.27, 0) };
  /** Teeth, tongue, roundness (an O), spare. */
  readonly uMouth2 = { value: new THREE.Vector4(1, 1, 0, 0) };
  /** Tail lamps: brightness, shape (0 lamp, 1 heart, 2 spiral, 3 star), tilt, upper lid. */
  readonly uTail = { value: new THREE.Vector4(0.6, 0, 0, 0) };
  /** Side windows down (left, right), the dog's nod, the tail lamps' smile. */
  readonly uCabin = { value: new THREE.Vector4(0, 0, 0, 0) };
  /** Each arm: how much of its ribbing shows (1 at rest … 0 stretched), spare. */
  readonly uHose = { value: [new THREE.Vector4(1, 0, 0, 0), new THREE.Vector4(1, 0, 0, 0)] };
  /** Gloves: weave (0 cotton, 1 knit, 2 none), gloss, coat, metal. */
  readonly uGlove = { value: new THREE.Vector4(0, 0.2, 0, 0) };
  /** The arms' colour (linear) and the gloves' own light. */
  readonly uArm = { value: new THREE.Vector4(0.018, 0.017, 0.023, 0) };
  /** The stripes of a knitted sleeve in turn; how many there are (0: a rubber hose), a heart on each glove. */
  readonly uSleeve = { value: Array.from({ length: 6 }, () => new THREE.Color()) };
  readonly uKnit = { value: new THREE.Vector2(0, 0) };
  /** The hero's own clock (s), white walls on the tyres, rain on the paint, night (0 … 1). */
  readonly uMisc = { value: new THREE.Vector4(0, 1, 0, 0) };
  /** How far the wheels turn while a picture is taken (rad): what is drawn on them runs together. */
  readonly uRoll = { value: 0 };
  /** Where the gloves are (car frame), for keeping distant ones big enough to see. */
  readonly uHandAt = { value: [new THREE.Vector3(), new THREE.Vector3()] };
  /** The angle of one pixel (rad); set by the view before drawing. */
  readonly uPixelAngle = { value: 0.0015 };
  readonly uDecals = { value: heroDecals().texture };
}

/**
 * The world the car mirrors, and how the light the world gave (`sunE`, `skyE`: what a white card
 * facing the same way would show) turns into paint. Shared by the planet's lighting and the stand-in.
 */
const WORLD = /* glsl */ `
// (part: how much of the sun there really is the hero goes by.)
struct World { vec3 up; vec3 toSun; vec3 sun; float part; vec3 sky; float s; float night; float lamp; vec3 at; vec3 ex; vec3 ez; } W;

// What a pixel covers of the world it mirrors (rad): window lights finer than that only sparkle.
float gSpread = 0.0;

vec3 heroEnv(vec3 d, float rough) {
  float e = dot(d, W.up);
  float day = max(W.s, 0.0);
  float low = 1.0 - smoothstep(0.08, 0.5, W.s);
  // (A ring of chrome has the whole horizon in two pixels: it is as wide as they are, or a row of dashes.)
  float haze_ = 0.22 * rough + min(0.6 * gSpread, 0.6);
  float toSun = max(dot(d, W.toSun), 0.0);
  // Sky: deep overhead, bright and hazy at the horizon, glowing round the sun.
  float h = clamp(e, 0.0, 1.0);
  vec3 zenith = W.sky * vec3(0.6, 0.88, 1.32);
  vec3 haze = W.sky * vec3(1.65, 1.62, 1.55) + W.sun * 0.1;
  vec3 c = mix(haze, zenith, smoothstep(0.0, 0.62, sqrt(h)));
  c += W.sun * (0.16 * toSun * toSun * toSun + 0.3 * pow(toSun, 14.0));
  c += vec3(0.035, 0.05, 0.1) * W.night;
  // The city: a ring of blocks, sunlit on the side away from the sun, sliding past as the car moves.
  vec2 a = vec2(dot(d, W.ex), dot(d, W.ez));
  float flat_ = length(a);
  vec2 dirH = a / max(flat_, 1e-4);
  float col = atan(dirH.y, dirH.x) * 4.4563 + dot(W.at, W.ex) * 0.045 + dot(W.at, W.ez) * 0.031;
  float id = floor(col);
  float u = col - id;
  float ha = hash1(vec2(mod(id, 28.0), 3.0));
  float hb = hash1(vec2(mod(id + 1.0, 28.0), 3.0));
  float tone = mix(ha, hb, smoothstep(0.55 - 0.4 * rough, 1.0, u));
  // (Low, soft and all but level: a clean dark line between sky and street says paint; a skyline with
  // steps in it runs down a pale roof like tears.)
  float roofline = 0.1 + 0.055 * tone * tone;
  vec2 sunH = vec2(dot(W.toSun, W.ex), dot(W.toSun, W.ez));
  float lit = max(-dot(dirH, sunH), 0.0);
  vec3 wall = mix(vec3(0.42, 0.33, 0.27), vec3(0.5, 0.48, 0.46), fract(tone * 7.3)) * (W.sun * lit * 0.75 + W.sky * 0.75);
  // Lit floors at night, run together into warm streaks.
  float storey = e * 11.0 + 2.0 * tone;
  float panes = (1.0 - smoothstep(0.12, 0.4, abs(fract(storey) - 0.5))) * smoothstep(0.35, 0.8, hash1(vec2(floor(storey), mod(id, 28.0) + 5.0))) * smoothstep(0.0, 0.18, u) * (1.0 - smoothstep(0.82, 1.0, u));
  panes = mix(panes, 0.2, max(smoothstep(0.012, 0.05, gSpread), smoothstep(0.05, 0.3, rough)));
  wall += W.night * vec3(1.0, 0.6, 0.24) * (0.07 + 0.62 * panes);
  c = mix(wall, c, smoothstep(roofline - 0.06 - haze_, roofline + 0.06 + haze_, e));
  // The ground, dark where the car's own shadow lies.
  vec3 road = vec3(0.17, 0.165, 0.165) * (W.sun * day + W.sky) + W.night * vec3(0.03, 0.026, 0.03);
  road *= 0.3 + 0.7 * smoothstep(-0.98, -0.3, e);
  c = mix(road, c, smoothstep(-0.05 - haze_, 0.04 + haze_, e));
  return c;
}

// The sun's mark on a surface this rough (a normalised lobe, so a sharp one is bright and small), and no
// sharper than the pixel can tell: a gutter two pixels wide would wear it as a row of dots. And the more
// of the world a pixel mirrors the less of it the sun can fill, or the edge of a ring of chrome is a row of
// white dots as well: a quarter of a pixel is white already if the mark is that bright.
vec3 heroSun(vec3 r, float rough) {
  float tight = 1.0 / (gSpread * gSpread + 1e-6);
  float p = max(min(mix(1500.0, 7.0, sqrt(rough)), 3.0 * tight), 4.0);
  return W.sun * min(pow(max(dot(r, W.toSun), 0.0), p) * (p + 2.0) * 0.5, min(60.0, 0.08 * tight));
}

// n: the surface's normal in view space; sunE, skyE: the light a white card there would show.
vec3 heroLight(vec3 n, vec3 sunE, vec3 skyE) {
  vec3 N = normalize((vec4(n, 0.0) * viewMatrix).xyz);
  vec3 V = normalize((vec4(normalize(vViewPosition), 0.0) * viewMatrix).xyz);
  float facing = dot(N, V);
  float nov = clamp(facing, 0.0, 1.0);
  vec3 R = reflect(-V, N);
  gSpread = max(max(length(dFdx(R)), length(dFdy(R))), gBend);
  // Everything mirrors like glass where it turns away from us. On something thin that is the last sliver
  // of the last pixel, and what it covers shows it alone: a string of white dots round every brow. So a
  // pixel shines as all it spans does, not as its very edge.
  float graze = pow(1.0 - max(nov, min(0.8 * fwidth(facing), 0.7)), 5.0);
  float ndl = max(dot(N, W.toSun), 0.0);
  const vec3 third = vec3(0.3333);
  // (In the darkest street the hero is still seen: a little light of its own, more from above.)
  skyE += vec3(1.0, 0.82, 0.6) * (W.lamp * (0.55 + 0.45 * dot(N, W.up)));
  // Blue skylight turns warm paint to mud. A painter keeps the hue in the shade, and so does this:
  // the more colour a surface has of its own, the less of the sky's it takes.
  float most = max(S.color.r, max(S.color.g, S.color.b));
  float vivid = (most - min(S.color.r, min(S.color.g, S.color.b))) / max(most, 1e-3);
  float warm = clamp((S.color.r - S.color.b) / max(most, 1e-3), 0.0, 1.0);
  skyE = mix(skyE, dot(skyE, third) * mix(vec3(1.0), vec3(1.16, 0.98, 0.84), warm), 0.75 * vivid);
  // How much of the sun gets here. Where a thing has all but turned from it the world lets go of its shadow
  // maps, and a car in the shade had a thin line of sunlight over its every curve: that is taken out again.
  float use = smoothstep(0.0, 0.12, ndl);
  float got = clamp(W.part * dot(sunE, third) / max(dot(W.sun, third) * ndl, 1e-4), 0.0, 1.0);
  float shown = clamp((got - 1.0 + use) / max(use, 0.02), 0.0, 1.0);
  sunE = max(sunE - W.sun * (ndl * (got - shown) / W.part), 0.0);
  // (On the last pixel of a rim the normal has turned past the edge already: what shines there is not seen.)
  shown *= smoothstep(-0.4, 0.0, facing - min(fwidth(facing), 0.7));
  float ao = S.ao;
  // A crevice mirrors other bodywork, not sky.
  float open = clamp(ao * 1.25 - 0.12, 0.0, 1.0);
  // In a crease of white cloth the light goes on from fold to fold, and in one of orange paint it comes out
  // deeper orange: the paler a thing is, the less its corners darken.
  vec3 nook = ao / (vec3(1.0) - S.color * ((1.0 - S.metal) * 0.85 * (1.0 - ao)));
  vec3 light = sunE + skyE * nook;
  // (And dim orange is brown: by night what is colourful gets a little more light than it should.)
  light *= 1.0 + 0.7 * W.night * vivid;

  // Cloth and rubber: light wraps round the edge and glows through a little.
  float wrap = smoothstep(-0.55, 0.75, dot(N, W.toSun));
  light += S.soft * (W.sun * 0.1 * wrap * wrap + skyE * 0.22) * nook;
  vec3 c = S.color * (1.0 - S.metal) * light;
  c += S.soft * S.color * pow(1.0 - nov, 2.5) * (skyE * 0.7 + W.sun * 0.12 * wrap) * nook;

  // Water on the clear coat: it mirrors by the bead's own slope.
  float drop = 0.0;
  vec3 coatR = R;
  float coatEdge = 0.0;
  if (dot(gBead, gBead) > 1e-5) {
    vec3 coatN = normalize((vec4(gCoat, 0.0) * viewMatrix).xyz);
    coatR = reflect(-V, coatN);
    coatEdge = pow(1.0 - clamp(dot(coatN, V), 0.0, 1.0), 4.0);
    drop = 0.05;
  }

  // What three rays meet out there: the base layer's, the one that leaves by the far window, the clear coat's.
  // (In one loop, for the program's sake: the world written out three times was a third of all this. And what has
  // no glass or no coat has no use for theirs.)
  float rough = 1.0 - S.gloss;
  vec3 mirrored = vec3(0.0), beyond = vec3(0.0), shine = vec3(0.0);
  for (int k = 0; k < 3; k++) {
    if ((k == 1 && gGlass <= 0.0) || (k == 2 && S.coat <= 0.0)) continue;
    vec3 seen = heroEnv(k == 0 ? R : k == 1 ? -V : coatR, k == 0 ? rough : k == 1 ? 0.25 : 0.02 + drop);
    if (k == 0) mirrored = seen;
    else if (k == 1) beyond = seen;
    else shine = seen;
  }

  // Base layer.
  vec3 f0 = mix(vec3(0.035), S.color, S.metal);
  vec3 f1 = f0 + (max(vec3(S.gloss * S.gloss), f0) - f0) * graze;
  float body = mix(S.gloss, 1.0, S.metal);
  // (Gold mirrors a golden world: a blue sky in it would come out olive.)
  // (And it is never brown: it finds some light to shine in wherever it is.)
  float golden = S.metal * vivid;
  mirrored = mix(mirrored, vec3(dot(mirrored, third)) * 1.4 + W.sky * 0.34 + W.sun * 0.1, 0.8 * golden);
  c += (mirrored * open + heroSun(R, rough) * shown) * f1 * body;

  // Flakes in the paint: tiny mirrors, each its own way, too small to see from afar.
  if (S.flake > 0.0) {
    // (One to a pixel is grain, not glitter.)
    float seen = 1.0 - smoothstep(0.0007, 0.0019, gFoot);
    vec3 cell = vRest * 520.0;
    vec3 fl = hash3(floor(cell)) - 0.5;
    // (Round ones, each somewhere in its cell: a grid of them shows.)
    seen *= (1.0 - smoothstep(0.3, 0.62, length(fract(cell) - 0.5 - 0.4 * fl)));
    vec3 rf = reflect(-V, normalize(N + fl * 0.55));
    float s = min(pow(max(dot(rf, W.toSun), 0.0), 60.0) * 9.0, 5.0) * shown + pow(max(dot(rf, W.up), 0.0), 12.0) * 0.5;
    c += S.flake * seen * s * (W.sun * 0.35 + W.sky * 0.4) * mix(vec3(1.0), S.color * 1.6, 0.75);
    // From afar they are a glow round the highlight.
    c += S.flake * S.color * heroSun(R, 0.42) * shown * 0.35;
  }

  // Behind glass: what the cabin holds, by the light that gets in, and the daylight beyond it.
  if (gGlass > 0.0) {
    // By night somebody has left the light on in there.
    vec3 inLight = skyE * 0.5 + W.sun * (0.12 * max(W.s, 0.0)) + W.night * vec3(0.3, 0.19, 0.1);
    c = mix(c, mix(S.inner * inLight, 0.5 * beyond, gThrough) * mix(1.0, 0.8, gPane), gGlass);
    // The slanting shine every drawn window has, sliding over the pane as it turns.
    float g = (abs(vRestN.x) > 0.6 ? -vRest.z * sign(vRestN.x) : vRest.x * sign(vRestN.z)) * 0.8 + vRest.y - dot(V, W.ex) * 0.55 - dot(V, W.ez) * 0.55;
    float slant = smoothstep(0.0, 0.03, abs(fract(g * 0.9) - 0.5) - 0.36) + 0.7 * smoothstep(0.0, 0.03, 0.03 - abs(abs(fract(g * 0.9) - 0.5) - 0.3));
    c += slant * gGlass * gPane * (W.sky * 0.2 + W.sun * 0.012);
  }

  // Clear coat.
  float fc = (drop > 0.0 ? mix(0.07, 0.42, coatEdge) : mix(0.075, 0.065, gGlass) + 0.68 * graze) * S.coat;
  // (A blue sky over orange paint makes pink. Painters of cars leave it white, and so does this.)
  shine = mix(shine, vec3(dot(shine, third)) * vec3(1.05, 1.0, 0.94), 0.75 * vivid * warm);
  c = c * (1.0 - fc) + (shine * open + heroSun(coatR, 0.03 + drop) * shown) * fc;
  c += gGlint * (W.sky + W.sun * 0.14 + W.night * vec3(0.2, 0.16, 0.12));
  return c + S.glow;
}
`;

/** What the lighting in use knows, put into `W`. */
const PLANET_WORLD = /* glsl */ `
  W.up = groundUp(vLitWorldPos);
  // Whatever casts the shadows makes the highlights: the sun, or the Moon once it is dark.
  W.toSun = uKeyDir;
  W.s = dot(W.up, uSunDir);
  W.part = 0.86;
  W.sun = (uKeyMoon > 0.5 ? uMoonlight : uSunColor * sunTransmittance(vLitWorldPos)) * (W.part * (1.0 - 0.94 * uOvercast));
  W.sky = skyLight(W.up, W.up, W.s);
  W.night = 1.0 - smoothstep(-0.2, 0.08, W.s);
  W.lamp = uHeroLamp;
  W.at = (vLitWorldPos - uPlanetCenter) / max(length(modelScale), 1e-9);
`;
const STANDIN_WORLD = /* glsl */ `
  W.up = vec3(0.0, 1.0, 0.0);
  W.toSun = vec3(0.0, 1.0, 0.0);
  W.sun = vec3(0.0);
  W.part = 1.0;
  #if NUM_DIR_LIGHTS > 0
    W.toSun = normalize((vec4(directionalLights[0].direction, 0.0) * viewMatrix).xyz);
    W.sun = directionalLights[0].color * RECIPROCAL_PI;
  #endif
  W.sky = ambientLightColor * RECIPROCAL_PI;
  W.s = W.toSun.y;
  W.night = uMisc.w;
  W.lamp = 0.0;
  W.at = vec3(0.0);
`;

type Shader = THREE.WebGLProgramParametersWithUniforms;

/** Swap a chunk in, saying so if a three.js update has moved it. */
export function swap(src: string, chunk: string, by: string): string {
  if (!src.includes(chunk)) throw new Error(`hero shader: ${chunk} is not in the stock shader`);
  return src.replace(chunk, by);
}

/** The parts of the patch every variant of the hero's material shares: vertex, surface, normal. */
export function patchHero(shader: Shader, light: string, compose: string): void {
  shader.vertexShader = swap(swap(shader.vertexShader, '#include <common>', `#include <common>\n${HERO_VERTEX_DECL}`), '#include <project_vertex>', `${HERO_VERTEX}\n#include <project_vertex>`);
  let fs = swap(shader.fragmentShader, '#include <common>', `#include <common>\n${HERO_SURFACE}`);
  fs = swap(fs, '#include <lights_lambert_pars_fragment>', `#include <lights_lambert_pars_fragment>\n${light}`);
  fs = swap(
    fs,
    '#include <normal_fragment_maps>',
    /* glsl */ `
  surface();
  normal = normalize(vToView * bumped(normalize(vRestN), S.height, S.tilt));
  gCoat = normal;
  if (dot(gBead, gBead) > 1e-5) {
    vec3 rn = normalize(vRestN);
    gCoat = normalize(vToView * (rn - (gBead - rn * dot(gBead, rn))));
  }
  // The lights are measured on a white card; the paint comes after.
  diffuseColor.rgb = vec3(1.0);`,
  );
  fs = swap(fs, '#include <opaque_fragment>', `${compose}\n#include <opaque_fragment>`);
  shader.fragmentShader = fs;
}

/** The materials of hero meshes, by `PART`, reading `uniforms`. Their programs are shared by all that are made here. */
export function createHeroMaterials(uniforms: HeroUniforms, name = 'hero'): THREE.Material[] {
  return Object.entries(PART).map(([part, k]) => heroMaterial(uniforms, `${name}-${part}`, k));
}

function heroMaterial(uniforms: HeroUniforms, name: string, part: number): THREE.Material {
  const material = createLitMaterial({ name });
  material.defines = { HERO_PART: part };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    const planet = planetLighting() !== null;
    const compose = /* glsl */ `
  {
    ${planet ? PLANET_WORLD.replace('length(modelScale)', 'vScale') : STANDIN_WORLD}
    vec3 ref = abs(W.up.y) < 0.98 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    W.ex = normalize(cross(ref, W.up));
    W.ez = cross(W.up, W.ex);
    outgoingLight = heroLight(normal, reflectedLight.directDiffuse, reflectedLight.indirectDiffuse);
    // What the post chain darkens in corners is the fill's share of a pixel, and it takes that from here. It
    // was measured on a white card: this is the paint's, and less of it, for clay has shaded its own corners.
    reflectedLight.indirectDiffuse *= S.color * ((1.0 - S.metal) * S.ao * 0.4);
  }`;
    patchHero(shader, WORLD, compose);
    shader.vertexShader = shader.vertexShader.replace('varying vec3 vRest;', 'varying float vScale;\nvarying vec3 vRest;').replace('vRest = position;', 'vScale = scale;\n  vRest = position;');
    shader.fragmentShader = shader.fragmentShader.replace('varying vec3 vRest;', 'varying float vScale;\nvarying vec3 vRest;');
  };
  return material;
}
