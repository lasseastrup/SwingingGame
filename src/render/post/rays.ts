/**
 * What a full-screen shader needs to know about the camera: for each pixel the ray through it, and how
 * far along that ray a depth is. One set of uniforms, refreshed once a frame and shared by the sky and
 * every pass of the post chain.
 */
import * as THREE from 'three';

export interface RayUniforms {
  /** The camera (world units). */
  uEye: THREE.IUniform<THREE.Vector3>;
  /** (x, y, 1) in clip space → the world-space ray through that pixel, one unit deep into the view. */
  uRays: THREE.IUniform<THREE.Matrix3>;
  /** near, far, and near·far, far − near: depth buffer ↔ distance into the view. */
  uRange: THREE.IUniform<THREE.Vector4>;
  /** World → clip, this frame and the last. */
  uViewProj: THREE.IUniform<THREE.Matrix4>;
  uViewProjLast: THREE.IUniform<THREE.Matrix4>;
}

export function rayUniforms(): RayUniforms {
  return {
    uEye: { value: new THREE.Vector3() },
    uRays: { value: new THREE.Matrix3() },
    uRange: { value: new THREE.Vector4(0.0001, 8, 0.0008, 7.9999) },
    uViewProj: { value: new THREE.Matrix4() },
    uViewProjLast: { value: new THREE.Matrix4() },
  };
}

export const RAYS_GLSL = /* glsl */ `
uniform vec3 uEye;
uniform mat3 uRays;
uniform vec4 uRange;
// Distance into the view (along the camera's axis, world units) of a depth-buffer value.
float viewDepth(float d) {
  return uRange.z / (uRange.y - d * uRange.w);
}
vec3 rayAt(vec2 uv) {
  return uRays * vec3(uv * 2.0 - 1.0, 1.0);
}
`;

/** Follow the camera. `cut`: there was no last frame to speak of (motion blur must not smear across a cut). */
export function updateRays(u: RayUniforms, camera: THREE.PerspectiveCamera, cut: boolean): void {
  const p = camera.projectionMatrix.elements;
  const m = camera.matrixWorld.elements;
  // A pixel's ray in the view is ((x + p₈)/p₀, (y + p₉)/p₅, −1): p₈ and p₉ hold the menu's sideways shift.
  const kx = 1 / p[0], ky = 1 / p[5];
  const sx = p[8] / p[0], sy = p[9] / p[5];
  u.uRays.value.set(
    m[0] * kx, m[4] * ky, m[0] * sx + m[4] * sy - m[8],
    m[1] * kx, m[5] * ky, m[1] * sx + m[5] * sy - m[9],
    m[2] * kx, m[6] * ky, m[2] * sx + m[6] * sy - m[10],
  );
  u.uEye.value.setFromMatrixPosition(camera.matrixWorld);
  const { near, far } = camera;
  u.uRange.value.set(near, far, near * far, far - near);
  u.uViewProjLast.value.copy(u.uViewProj.value);
  u.uViewProj.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  if (cut) u.uViewProjLast.value.copy(u.uViewProj.value);
}
