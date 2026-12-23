/**
 * The Moon in the sky (VISION §4): the story's slow joke, drawn by the sky dome as a sphere of its own.
 *
 * One function, `moonAt(dir, …)`, answers for a direction: what light comes from the Moon there and how
 * much of the sky behind it is covered. Everything is worked out on the sphere itself, so it is as
 * crisp filling a quarter of the sky as it is at six degrees.
 *
 * - **Craters** at four sizes, lit by the real sun, so the phase is right for where the two stand.
 * - **Seas**: two of them have always been about where eyes would be. `face` 0 is geology; from about
 *   0.05 one begins to wonder; at 1 it is a face: black oval eyes with a cut of light in them, a small
 *   uncertain mouth, cheeks that blush, all turned to look at you. `eyes` opens and shuts the lids.
 * - **Arms** (after the ending): two rubber hoses in white gloves, waving, slowly, because they are
 *   several hundred kilometres long.
 *
 * It is light added to the sky, as the real one is: by day the dark side is simply sky.
 *
 * Nobody covers a face one is meant to look at: as it comes, clouds, cirrus and haze make way for it
 * (`moonWay`), and by day a soft shade behind it lifts it off a bright sky.
 */

/** Where the Moon stands, and what the clouds leave open for it: for the dome and for the clouds. */
export const MOON_WAY_GLSL = /* glsl */ `
// Toward the Moon, and its right and up as seen from the city.
uniform vec3 uMoonDir;
uniform vec3 uMoonRight;
uniform vec3 uMoonUp;
// x: how much they make way (0…1); y, z: the angles from its middle up to which all of them are gone, and
// from which on they are all there (radians); w: the same sideways, where its arms are, is so much less.
uniform vec4 uMoonWay;

// How far the clouds have drawn back in direction dir: 1 before its face … 0.
float moonWay(vec3 dir) {
  if (uMoonWay.x <= 0.0) return 0.0;
  vec2 at = vec2(dot(dir, uMoonRight), dot(dir, uMoonUp));
  float off = acos(clamp(dot(dir, uMoonDir), -1.0, 1.0)) * length(at * vec2(uMoonWay.w, 1.0)) / max(length(at), 1e-5);
  return uMoonWay.x * (1.0 - smoothstep(uMoonWay.y, uMoonWay.z, off));
}
`;

export const MOON_GLSL = /* glsl */ `
${MOON_WAY_GLSL}
// x: sine of its angular radius, y: the face, z: the eyes, w: the arms.
uniform vec4 uMoon;
// How large a pixel is there (radians).
uniform float uPixel;

vec3 moonHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

// Craters of one size about n: the slope they give the ground (xyz) and how bright their floors are (w).
vec4 moonCraters(vec3 n, float scale, float amount) {
  vec3 p = n * scale;
  vec3 base = floor(p - 0.5);
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 8; i++) {
    vec3 cell = base + vec3(float(i & 1), float((i >> 1) & 1), float(i >> 2));
    vec3 h = moonHash(cell + 17.0);
    if (h.z > amount) continue;
    vec3 to = p - (cell + 0.5 + (h - 0.5) * 0.5);
    // Distance across the ground, not through it.
    to -= n * dot(to, n);
    float size = 0.16 + 0.3 * h.x * h.x;
    float d = length(to) / size;
    if (d > 1.7) continue;
    // A bowl with a raised rim, and a skirt that dies away.
    float slope = d < 1.0 ? 2.1 * d * d * d - 0.55 * d * (1.0 - d) * step(d, 0.4) : -1.9 * exp(-(d - 1.0) * 5.0);
    sum.xyz += to / max(length(to), 1e-4) * slope;
    sum.w += (d < 1.0 ? -0.1 + 0.05 * h.y : 0.24 * exp(-(d - 1.0) * 3.2)) * (0.5 + h.y);
  }
  return sum;
}

float moonStroke(vec2 p, vec2 a, vec2 b, vec2 c) {
  // Distance to the bow from a by b to c, walked in straight pieces: only the arms' own pixels get here.
  float d = 9.0;
  vec2 last = a;
  for (int i = 1; i <= 14; i++) {
    float t = float(i) / 14.0;
    vec2 next = mix(mix(a, b, t), mix(b, c, t), t);
    vec2 pa = p - last, ba = next - last;
    d = min(d, length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)));
    last = next;
  }
  return d;
}
float moonBlob(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
float moonFinger(vec2 p, vec2 a, vec2 b, float r) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)) - r;
}
// A white glove, palm toward us, at the end of an arm: x inside (negative), y the creases on its back.
vec2 moonGlove(vec2 p) {
  float d = length(p * vec2(1.0, 0.92)) - 0.2;
  d = moonBlob(d, moonFinger(p, vec2(-0.1, 0.12), vec2(-0.17, 0.38), 0.072), 0.05);
  d = moonBlob(d, moonFinger(p, vec2(0.0, 0.14), vec2(0.0, 0.43), 0.075), 0.05);
  d = moonBlob(d, moonFinger(p, vec2(0.1, 0.12), vec2(0.17, 0.37), 0.072), 0.05);
  d = moonBlob(d, moonFinger(p, vec2(-0.14, -0.02), vec2(-0.33, 0.12), 0.068), 0.06);
  // The rolled cuff.
  d = min(d, moonFinger(p, vec2(-0.12, -0.21), vec2(0.12, -0.21), 0.058));
  float crease = min(moonFinger(p, vec2(-0.07, 0.0), vec2(-0.075, 0.09), 0.008), moonFinger(p, vec2(0.0, 0.0), vec2(0.0, 0.1), 0.008));
  crease = min(crease, moonFinger(p, vec2(0.07, 0.0), vec2(0.075, 0.09), 0.008));
  return vec2(d, crease);
}

// The light of the Moon in direction dir (rgb), and how much of what lies behind it is covered (a).
vec4 moonAt(vec3 dir, float night) {
  float c = dot(dir, uMoonDir);
  float R = uMoon.x;
  vec4 result = vec4(0.0);
  // (Of no size at all it is not there: one is standing on it.)
  if (c <= 0.0 || R < 0.001) return result;
  float reach = uMoon.w > 0.001 ? 2.7 : 1.16;
  vec2 flat2 = vec2(dot(dir, uMoonRight), dot(dir, uMoonUp)) / (c * R / sqrt(1.0 - R * R));
  if (dot(flat2, flat2) > reach * reach) return result;
  float px = uPixel / R;

  float inside = c * c - (1.0 - R * R);
  if (inside > 0.0) {
    // Where the ray meets a sphere of radius R a unit away.
    vec3 hit = dir * (c - sqrt(inside)) - uMoonDir;
    vec3 N = hit / R;
    vec3 n = vec3(dot(N, uMoonRight), dot(N, uMoonUp), -dot(N, uMoonDir));
    float limb = n.z;
    float face = uMoon.y;
    vec2 f = n.xy;

    // The ground: craters lean the normal, seas darken it.
    vec4 cr = moonCraters(n, 2.3, 0.62) * vec4(vec3(0.34), 1.0);
    cr += moonCraters(n.zxy + 4.0, 5.1, 0.7) * vec4(vec3(0.28), 0.8);
    float fine = 1.0 - smoothstep(0.0012, 0.0035, px);
    cr += moonCraters(n.yzx + 9.0, 11.0, 0.75) * vec4(vec3(0.24), 0.65) * (1.0 - smoothstep(0.012, 0.03, px));
    if (fine > 0.0) cr += moonCraters(n.zyx + 2.0, 27.0, 0.8) * vec4(vec3(0.2), 0.5) * fine;
    // (As coarse as a pixel is wide here, wider toward the limb: beyond it the pixel next door is sky.)
    float level = log2(max(px * 64.0 / max(n.z, 0.05), 1e-3));
    float broad = textureLod(uNoise, n * 0.24 + 0.31, level - 2.06).a, ragged = textureLod(uNoise, n * 0.62 + 0.7, level - 0.69).a;
    float shore = (broad - 0.5) * 0.5 + (ragged - 0.5) * 0.35;
    // The ordinary seas, and the two that are where eyes would be.
    float sea = smoothstep(0.1, 0.34, shore + 0.16 * n.x - 0.1 * n.y);
    vec2 e = vec2(abs(f.x) - 0.335, f.y - 0.115);
    float lean = mix(1.0, 0.0, smoothstep(0.1, 0.7, face));
    float eyeSea = length(e / vec2(0.2, 0.235)) + shore * 1.5 * lean;
    float eyes = 1.0 - smoothstep(0.75, 1.15, eyeSea);
    // As the face comes, the other seas ebb away and these two darken.
    sea = max(sea * (1.0 - 0.75 * smoothstep(0.05, 0.8, face)), eyes * (0.55 + 0.45 * smoothstep(0.0, 0.3, face)));
    float smile = smoothstep(0.12, 0.6, face);
    cr *= mix(1.0, 0.55, smile * (1.0 - smoothstep(0.55, 0.95, length(f))));

    vec3 grey = mix(vec3(0.93, 0.9, 0.84), vec3(0.42, 0.43, 0.48), sea * 0.85);
    grey *= 1.0 + cr.w + (ragged - 0.5) * 0.16;

    vec3 bent = normalize(n - (cr.xyz - n * dot(cr.xyz, n)) * 0.42);
    vec3 sun = vec3(dot(uSunDir, uMoonRight), dot(uSunDir, uMoonUp), -dot(uSunDir, uMoonDir));
    // The Moon's dust sends light back the way it came: full, it is a flat bright disc to its very edge.
    float lit = pow(max(dot(bent, sun), 0.0), 0.62) * smoothstep(-0.02, 0.12, dot(n, sun));
    // Once it has a face, it turns enough of it to the light to be seen.
    lit = mix(lit, max(lit, 0.58 + 0.3 * n.y), 0.85 * smile);
    // Earthshine: the little planet's own light on the dark side.
    vec3 light = vec3(1.0, 0.97, 0.9) * lit + vec3(0.032, 0.045, 0.075) * (0.45 + 0.55 * limb) * (0.35 + 0.65 * night);
    vec3 col = grey * light;

    if (face > 0.2) {
      float drawn = smoothstep(0.35, 0.95, face);
      float soft = max(px * 1.4, 0.012 + 0.12 * (1.0 - drawn));
      // Lids: a shade paler than the ground, coming down from above.
      float open = uMoon.z;
      float oval = length(e / vec2(0.148, 0.2)) - 1.0;
      float lidLine = mix(-0.055, 0.24, open) + 0.05 * (1.0 - open) * cos(e.x * 9.0) - e.x * e.x * 1.2;
      float ink = (1.0 - smoothstep(-soft * 5.0, soft * 5.0, oval)) * (1.0 - smoothstep(-soft, soft, e.y - lidLine));
      // Shut, the eye is a curved line.
      float shut = (1.0 - smoothstep(0.012, 0.012 + soft, abs(e.y + 0.05 - 0.9 * e.x * e.x * (1.0 - open)))) * (1.0 - smoothstep(0.13, 0.15, abs(e.x))) * (1.0 - smoothstep(0.1, 0.35, open));
      vec3 lid = vec3(0.96, 0.93, 0.87) * (0.35 + 0.65 * lit);
      float lidded = (1.0 - smoothstep(-soft * 5.0, soft * 5.0, length(e / vec2(0.17, 0.225)) - 1.0)) * smoothstep(-soft, soft, e.y - lidLine);
      col = mix(col, lid, drawn * lidded * smoothstep(0.5, 0.85, face) * 0.9);
      col = mix(col, vec3(0.012, 0.012, 0.03), drawn * max(ink, shut * 0.85));
      // A cut of light in each eye, up and to the left, and a small one below: it is looking at you.
      vec2 g = vec2(f.x - (f.x > 0.0 ? 0.335 : -0.335), e.y);
      float glint = 1.0 - smoothstep(0.052, 0.052 + soft, length((g - vec2(-0.045, 0.075)) * vec2(1.0, 0.85)));
      glint = max(glint, 0.7 * (1.0 - smoothstep(0.022, 0.022 + soft, length(g - vec2(0.055, -0.085)))));
      col += vec3(1.0, 0.98, 0.94) * 1.1 * drawn * smoothstep(0.55, 0.9, face) * glint * ink;
      // Brows, a little anxious.
      vec2 b = vec2(abs(f.x) - 0.33, f.y - 0.42);
      float brow = 1.0 - smoothstep(0.016, 0.016 + soft * 1.4, abs(b.y + 0.2 * b.x + 0.9 * b.x * b.x) + 0.35 * max(abs(b.x) - 0.1, 0.0));
      col = mix(col, col * 0.42, drawn * brow * 0.8);
      // Cheeks.
      vec2 k = vec2(abs(f.x) - 0.56, f.y + 0.155);
      col *= mix(vec3(1.0), vec3(1.05, 0.66, 0.64), drawn * 0.75 * exp(-dot(k, k) * 42.0));
      // A small mouth that is not sure about this.
      vec2 mo = f - vec2(0.0, -0.33);
      float curve = abs(mo.y - 1.7 * mo.x * mo.x + 0.012 * sin(mo.x * 34.0) * (1.0 - drawn * 0.6));
      float mouth = (1.0 - smoothstep(0.015, 0.015 + soft, curve)) * (1.0 - smoothstep(0.12, 0.15, abs(mo.x)));
      mouth = max(mouth, 0.7 * (1.0 - smoothstep(0.02, 0.02 + soft, length(vec2(abs(mo.x) - 0.142, mo.y - 0.036)))));
      col = mix(col, vec3(0.05, 0.035, 0.06), drawn * mouth * 0.88);
    }
    // Against a bright sky a ball wants a darker rim.
    float rim = 1.0 - limb;
    col *= 1.0 - 0.34 * (1.0 - night) * uMoonWay.x * rim * rim;
    float edge = 1.0 - smoothstep(1.0 - 1.6 * px, 1.0, length(f));
    result = vec4(col * edge, edge);
  }
  // And behind it, by day, a soft shade.
  result.a = max(result.a, 0.42 * (1.0 - night) * uMoonWay.x * (1.0 - smoothstep(0.98, 1.15, length(flat2))));

  if (uMoon.w > 0.001) {
    // The arms, in the plane the Moon is seen in, in units of its radius. One hand waves, the other
    // rests on what would be its hip and thinks better of it now and then.
    float up = uMoon.w;
    for (int side = 0; side < 2; side++) {
      float sgn = side == 0 ? 1.0 : -1.0;
      vec2 p = flat2 * vec2(sgn, 1.0);
      if (p.x < 0.3) continue;
      float t = uTime * (side == 0 ? 0.9 : 0.55) + float(side) * 1.9;
      float wave = sin(t) * (side == 0 ? 0.2 : 0.09);
      vec2 hand = mix(vec2(1.25, -1.05), vec2(1.62 + wave * 0.9, 0.86 + (side == 0 ? 0.12 : -0.3) - abs(wave) * 0.25), smoothstep(0.0, 1.0, up));
      vec2 elbow = vec2(1.62 + 0.12 * sin(t * 0.7), mix(-0.75, -0.42, up));
      float hose = moonStroke(p, vec2(0.86, -0.3), elbow, hand) - 0.075;
      float lean = 0.35 * sin(t + 0.6) * (side == 0 ? 1.0 : 0.4) + 0.12;
      mat2 turn = mat2(cos(lean), -sin(lean), sin(lean), cos(lean));
      vec2 g = moonGlove(turn * (p - hand - vec2(0.0, 0.16)) / 1.25) * 1.25;
      float aa = px * 1.2;
      vec3 armLight = vec3(1.0, 0.97, 0.9) * (0.72 + 0.28 * clamp(p.y - hand.y + 0.5, 0.0, 1.0));
      // A dark outline keeps them readable against any sky.
      float hoseIn = 1.0 - smoothstep(-aa, aa, hose);
      vec3 hoseCol = mix(vec3(0.05, 0.05, 0.09), vec3(0.3, 0.31, 0.4) * armLight, smoothstep(0.012, 0.05, -hose));
      vec4 arm = vec4(hoseCol * hoseIn, hoseIn);
      float gloveIn = 1.0 - smoothstep(-aa, aa, g.x - 0.018);
      vec3 gloveCol = mix(vec3(0.05, 0.05, 0.09), vec3(1.02, 1.0, 0.96) * armLight, 1.0 - smoothstep(-0.004 - 2.0 * aa, -0.004, g.x));
      gloveCol = mix(gloveCol, vec3(0.2, 0.2, 0.28), (1.0 - smoothstep(0.0, 2.0 * aa, g.y)) * 0.8);
      arm = mix(arm, vec4(gloveCol, 1.0), gloveIn);
      // The shoulders are behind the Moon.
      arm *= smoothstep(0.0, 0.3, up) * (1.0 - result.a);
      result.rgb += arm.rgb;
      result.a += arm.a;
    }
  }
  return result;
}

// The glow round it in the night air.
vec3 moonGlow(vec3 dir, float night) {
  float R = uMoon.x;
  float off = max(acos(clamp(dot(dir, uMoonDir), -1.0, 1.0)) - asin(R), 0.0);
  float near = exp(-off / (0.02 + 0.35 * R)), wide = exp(-off / (0.1 + 0.9 * R));
  return vec3(0.62, 0.74, 1.0) * ((0.03 * near + 0.012 * wide) * night * smoothstep(0.0, 0.01, R));
}
`;
