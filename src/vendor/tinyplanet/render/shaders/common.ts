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

// Soft shadow from a sphere (c, r) for a point p lit along uSunDir.
float sphereShadow(vec3 p, vec3 c, float r, float softness) {
  vec3 oc = c - p;
  float tca = dot(oc, uSunDir);
  if (tca <= 0.0) return 1.0;
  float d = sqrt(max(dot(oc, oc) - tca * tca, 0.0));
  float pen = softness + tca * 0.012;
  return smoothstep(r - pen, r + pen, d);
}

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
  return normalize(abs(det) * n - grad);
}
`;
