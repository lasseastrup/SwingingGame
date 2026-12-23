/**
 * The studio's lens: what is out of focus opens into discs of light. Three steps, all in the program
 * that draws the air (picture.ts), because a commercial may have but so many programs: the picture is
 * halved, the discs are gathered from that, and laid over the sharp picture.
 *
 * Everything in the halved picture weighs as much as it is out of focus. So what is sharp is not in it at
 * all and cannot leak into the blur round it: a white glove against dark smoke has an edge, not a halo.
 */
import { FOCUS_GLSL } from '../render/post/bokeh';

/** The largest disc's radius, as a share of the picture's height, and how many samples it is made of. */
const DISC = 0.03;
const TAPS = 56;

/**
 * Of a picture so many pixels wide and high, blurred so strongly: the largest disc's radius (uv), and
 * which of the smaller pictures a sample is read from, so that between them they miss nothing.
 */
export function discs(out: { set(x: number, y: number, z: number, w: number): unknown }, width: number, height: number, blur: number): void {
  const radius = DISC * blur;
  const each = (Math.PI * (radius * height * 0.5) ** 2) / TAPS;
  out.set((radius * height) / width, radius, Math.max(0, 0.5 * Math.log2(Math.max(each, 1e-3)) - 0.3), TAPS);
}

/** Expects `vUv`, `uScene` (the sharp picture), `uDepth` and rays.ts; offers `nearest`, `halved`, `gathered`, `focused`. */
export const LENS_GLSL = /* glsl */ `
${FOCUS_GLSL}
uniform sampler2D uSoft; // the halved picture for gathered(), the discs for focused()
uniform vec4 uDiscs; // of discs()
uniform vec2 uPixel;

float depthAt(vec2 uv) { return viewDepth(textureLod(uDepth, uv, 0.0).r); }
// The nearest thing in a pixel or the four beside it. Depth knows one thing for each pixel, and an edge
// is two: whichever it knows, the nearer one's word keeps an outline as smooth as it was drawn.
float nearest(vec2 uv) {
  vec2 x = vec2(uPixel.x, 0.0), y = vec2(0.0, uPixel.y);
  return min(depthAt(uv), min(min(depthAt(uv + x), depthAt(uv - x)), min(depthAt(uv + y), depthAt(uv - y))));
}

vec4 halved() {
  vec2 a = uPixel * 0.5, b = vec2(a.x, -a.y);
  float z = min(min(nearest(vUv + a), nearest(vUv - a)), min(nearest(vUv + b), nearest(vUv - b)));
  float much = abs(discAt(z, vUv));
  return vec4(textureLod(uScene, vUv, 0.0).rgb * much, much);
}

vec4 gathered() {
  float own = abs(discAt(depthAt(vUv), vUv));
  vec4 sum = textureLod(uSoft, vUv, 0.0);
  float before = 0.0, wide = 0.0;
  for (float i = 0.5; i < uDiscs.w; i++) {
    float r = sqrt(i / uDiscs.w), a = i * 2.39996323;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * r * uDiscs.xy;
    vec4 s = textureLod(uSoft, uv, uDiscs.z);
    bool front = discAt(depthAt(uv), uv) < 0.0;
    // What is behind spreads no wider than this pixel's own disc does; what is in front, over everything.
    float reach = (front ? s.a : min(s.a, own)) / uFocus.z;
    float w = smoothstep(-0.08, 0.08, reach - r);
    if (front) {
      before += w;
      wide += w * reach * reach;
    }
    // Bright points win their disc, as they do through glass. (Where nothing reaches, a pixel gets what
    // is about it all the same: it is sharp and will not show it, but the ones beside it look here too.)
    vec3 c = s.rgb / max(s.a, 1e-4);
    sum += s * max(w, 1e-3) * (1.0 + min(max(c.r, max(c.g, c.b)), 6.0) * 0.6);
  }
  // How much of this pixel's view is taken by what is blurred in front: of its disc, half at the edge.
  float cover = before * before / max(uDiscs.w * wide, 1e-4);
  return vec4(mix(textureLod(uScene, vUv, 0.0).rgb, sum.rgb / max(sum.a, 1e-5), step(1e-4, sum.a)), min(cover * 2.0, 1.0));
}

vec3 focused() {
  vec4 soft = textureLod(uSoft, vUv, 0.0);
  float own = abs(discAt(nearest(vUv), vUv));
  return mix(textureLod(uScene, vUv, 0.0).rgb, soft.rgb, max(smoothstep(0.02, 0.14, own), soft.a));
}
`;
