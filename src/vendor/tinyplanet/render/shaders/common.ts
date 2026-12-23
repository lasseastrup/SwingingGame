/**
 * Shared GLSL: uniforms common to all planet materials plus helpers for atmospheric
 * transmittance, and shadows from the sun shadow maps.
 * Requires NOISE_GLSL to be included first.
 *
 * SWING: the light (sun, sky, shadow maps, weather) is the game's own, shared with the lit material:
 * src/render/shaders/light.ts. Rings, moons' shadows, the layer clouds and storms, which the game's
 * planet never has, are gone: every program of the city and the planet includes this.
 */
import { LIGHT_GLSL } from '../../../../render/shaders/light'; // SWING

export const COMMON_GLSL = /* glsl */ `
${LIGHT_GLSL}
uniform float uDetailBoost;

// climate
uniform float uSeaLevel;
uniform float uHasOcean;
uniform float uTempOffset;
uniform float uHumidOffset;
uniform float uSnowLine;

// Face normal from screen-space derivatives, robust for (nearly) edge-on triangles.
vec3 faceNormal(vec3 worldPos, vec3 fallback) {
  vec3 c = cross(dFdx(worldPos), dFdy(worldPos));
  float len = length(c);
  if (len < 1e-12) return fallback;
  c /= len;
  return dot(c, fallback) < 0.0 ? -c : c;
}

// Bump mapping without tangents (Mikkelsen 2010), height in world units.
vec3 perturbNormal(vec3 pos, vec3 n, float height) {
  vec3 dpdx = dFdx(pos);
  vec3 dpdy = dFdy(pos);
  vec3 r1 = cross(dpdy, n);
  vec3 r2 = cross(n, dpdx);
  float det = dot(dpdx, r1);
  float dhx = dFdx(height);
  float dhy = dFdy(height);
  vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
  // SWING: a triangle seen from the very side can have no size at all for the card: nothing changes from pixel to
  // pixel, and there is no direction to lean in. At the planet's rim that comes round once in a while as it turns.
  vec3 leant = abs(det) * n - grad;
  return dot(leant, leant) > 0.0 ? normalize(leant) : n;
}
`;
