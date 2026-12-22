/** Full-screen passes: one triangle, one camera, one mesh whose material changes. */
import * as THREE from 'three';

const VERT = /* glsl */ `
uniform mat3 uRays;
varying vec2 vUv;
varying vec3 vRay;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  vRay = uRays * vec3(position.xy, 1.0);
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/**
 * Noise and its cure, a pair. `tileNoise`: sixteen values spread over 0…1 in a 4×4 tile of pixels, the
 * far-apart ones two pixels from each other. `softly`: a small picture read with four bilinear taps two
 * texels apart, which sees every part of that tile alike: the noise a pass was marched with is gone, and
 * its texels do not show as steps when it is scaled up.
 */
export const TILE_GLSL = /* glsl */ `
float tileNoise(vec2 pixel) {
  vec2 a = floor(pixel), b = floor(a * 0.5);
  return fract(b.x * 0.5 + b.y * b.y * 0.75) + fract(a.x * 0.5 + a.y * a.y * 0.75) * 0.25 + 0.03125;
}
`;
export const SOFTLY_GLSL = /* glsl */ `
vec4 softly(sampler2D map, vec2 uv, vec2 texel) {
  return 0.25 * (textureLod(map, uv - texel, 0.0) + textureLod(map, uv + texel, 0.0)
    + textureLod(map, uv + texel * vec2(-1.0, 1.0), 0.0) + textureLod(map, uv + texel * vec2(1.0, -1.0), 0.0));
}
`;

/** A material for a full-screen pass. The fragment shader gets `vUv` and `vRay` (post/rays.ts). */
export function passMaterial(name: string, fragmentShader: string, uniforms: object, defines: Record<string, string | number> = {}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name,
    uniforms: uniforms as Record<string, THREE.IUniform>,
    defines: { ...defines },
    vertexShader: VERT,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    blending: THREE.NoBlending,
  });
}

/** A triangle that covers the screen in clip space (one triangle: no seam down the diagonal). */
export function screenTriangle(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  return g;
}

export class ScreenPass {
  readonly triangle = screenTriangle();
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly mesh: THREE.Mesh;

  constructor() {
    this.mesh = new THREE.Mesh(this.triangle);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.scene.matrixAutoUpdate = false;
    this.scene.matrixWorldAutoUpdate = false;
    this.scene.add(this.mesh);
  }

  /** Draw a material over the whole of a target (null: the canvas). */
  draw(renderer: THREE.WebGLRenderer, material: THREE.Material, target: THREE.WebGLRenderTarget | null): void {
    this.mesh.material = material;
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.triangle.dispose();
  }
}

export function renderTarget(name: string, type: THREE.TextureDataType = THREE.HalfFloatType, format: THREE.PixelFormat = THREE.RGBAFormat): THREE.WebGLRenderTarget {
  const rt = new THREE.WebGLRenderTarget(1, 1, {
    type,
    format,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
    stencilBuffer: false,
    generateMipmaps: false,
  });
  rt.texture.name = name;
  return rt;
}
