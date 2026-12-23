/**
 * What may go into the picture: a number, not below nothing, and no brighter than anything that shines.
 *
 * Where a triangle covers only part of a pixel, the GPU works its colour out at the pixel's middle, which
 * lies beside the triangle: whatever is interpolated is carried on past its corners there, and what a
 * formula makes of that can be anything, or no number at all (a root of something negative, a direction
 * without a length). On its own such a pixel would be a speck. But the glow is made of ever smaller copies
 * of the picture, and in the smallest of them one pixel is an eighth of the screen: a single bad one comes
 * out as a black square over everything, for a frame, on the cards that hand such values on. The software
 * renderer the pictures are checked with does not, which is why nobody had seen it here
 * (`tools/device/strictGl.js` is a card that does, `tools/scripts/invalid.mjs` looks for such pixels).
 *
 * So everything that draws into the scene ends in `gl_FragColor = sane(…)` (tests/render/sane.test.ts holds
 * them to it), and whoever reads the finished scene asks once more.
 *
 * It looks at the bits: a compiler may take it that there are no such numbers, and leave `isnan` out.
 */
export const SANE_GLSL = /* glsl */ `
#ifndef SANE_GLSL
#define SANE_GLSL
vec4 sane(vec4 c) {
  const uint endless = 0x7f800000u;
  uvec4 e = floatBitsToUint(c) & uvec4(endless);
  if (e.x == endless || e.y == endless || e.z == endless || e.w == endless) return vec4(0.0);
  return vec4(clamp(c.rgb, 0.0, 200.0), clamp(c.a, 0.0, 1.0));
}
#endif
`;
