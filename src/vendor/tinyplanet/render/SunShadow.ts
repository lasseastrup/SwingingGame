import * as THREE from 'three';

/** Objects on this layer cast sun shadows (terrain, props, puffy clouds). */
export const SHADOW_LAYER = 2;
/** SWING: objects on this layer also cast into the near cascade round the hero (drawn every frame). */
export const CASCADE_LAYER = 3;

/**
 * A directional shadow map for the sun: an orthographic depth render of the shadow casters,
 * sampled with hardware PCF (sampler2DShadow) by the planet shaders via `sunShadowMap()`.
 */
export class SunShadow {
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 4);
  /** World → shadow clip space. */
  readonly matrix = new THREE.Matrix4();
  private target: THREE.WebGLRenderTarget;
  /** Depth-only caster material; the slope-scaled offset keeps surfaces from shadowing themselves. */
  private readonly depthOnly = new THREE.MeshBasicMaterial({
    colorWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: 1.5,
    polygonOffsetUnits: 2,
  });
  private size: number;

  constructor(size: number, layer = SHADOW_LAYER) {
    this.size = size;
    this.target = SunShadow.createTarget(size);
    this.camera.layers.set(layer); // SWING: the near cascade draws its own layer
  }

  private static createTarget(size: number): THREE.WebGLRenderTarget {
    // Only the depth texture is used; keep the (required) colour buffer as small as possible.
    const target = new THREE.WebGLRenderTarget(size, size, {
      format: THREE.RedFormat,
      type: THREE.UnsignedByteType,
      generateMipmaps: false,
    });
    const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
    depth.format = THREE.DepthFormat;
    depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = THREE.LinearFilter;
    depth.magFilter = THREE.LinearFilter;
    target.depthTexture = depth;
    return target;
  }

  get texture(): THREE.DepthTexture {
    return this.target.depthTexture!;
  }

  /** SWING: the material every caster is drawn with (the game compiles its programs ahead). */
  get casterMaterial(): THREE.Material {
    return this.depthOnly;
  }

  get mapSize(): number {
    return this.size;
  }

  setSize(size: number): void {
    if (size === this.size) return;
    this.size = size;
    this.target.depthTexture?.dispose();
    this.target.dispose();
    this.target = SunShadow.createTarget(size);
  }

  /** World units covered by one shadow-map texel. */
  get texelWorld(): number {
    return (this.camera.right - this.camera.left) / this.size;
  }

  /** SWING: world units between the near and far planes (to turn a world bias into a depth bias). */
  get depthRange(): number {
    return this.camera.far - this.camera.near;
  }

  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpCenter = new THREE.Vector3();

  /**
   * SWING: render the casters in a square column round `focus` (half-size `halfSize` across the
   * sun, reaching `back` towards the sun and `halfSize` past the focus). The column snaps to whole
   * texels across the sun, so shadow edges hold still while the focus moves.
   */
  renderFocused(renderer: THREE.WebGLRenderer, scene: THREE.Scene, focus: THREE.Vector3, sunDir: THREE.Vector3, halfSize: number, back: number): void {
    const cam = this.camera;
    cam.left = -halfSize;
    cam.right = halfSize;
    cam.top = halfSize;
    cam.bottom = -halfSize;
    cam.near = 0;
    cam.far = back + halfSize * 2;
    // Basis across the sun: the same for every focus while the sun holds still.
    cam.up.set(0, 1, 0);
    if (Math.abs(sunDir.y) > 0.99) cam.up.set(1, 0, 0);
    const right = this.tmpRight.crossVectors(cam.up, sunDir).normalize();
    const up = this.tmpUp.crossVectors(sunDir, right);
    const texel = (2 * halfSize) / this.size;
    const u = Math.round(focus.dot(right) / texel) * texel;
    const v = Math.round(focus.dot(up) / texel) * texel;
    const c = this.tmpCenter.copy(sunDir).multiplyScalar(focus.dot(sunDir)).addScaledVector(right, u).addScaledVector(up, v);
    cam.position.copy(c).addScaledVector(sunDir, back);
    cam.lookAt(c);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    this.matrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.draw(renderer, scene);
  }

  /**
   * Render the casters as seen from the sun.
   * @param radius radius around `center` that holds every caster
   */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, center: THREE.Vector3, sunDir: THREE.Vector3, radius: number): void {
    const cam = this.camera;
    cam.left = -radius;
    cam.right = radius;
    cam.top = radius;
    cam.bottom = -radius;
    cam.near = 0.01;
    cam.far = radius * 2 + 0.2;
    cam.up.set(0, 1, 0);
    if (Math.abs(sunDir.y) > 0.99) cam.up.set(1, 0, 0);
    cam.position.copy(center).addScaledVector(sunDir, radius + 0.1);
    cam.lookAt(center);
    cam.updateMatrixWorld();
    cam.updateProjectionMatrix();
    this.matrix.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.draw(renderer, scene);
  }

  private draw(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
    const cam = this.camera;
    const prevTarget = renderer.getRenderTarget();
    const prevOverride = scene.overrideMaterial;
    const prevAutoClear = renderer.autoClear;
    scene.overrideMaterial = this.depthOnly;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.target);
    renderer.clear(false, true, false);
    renderer.render(scene, cam);
    renderer.setRenderTarget(prevTarget);
    renderer.autoClear = prevAutoClear;
    scene.overrideMaterial = prevOverride;
  }

  dispose(): void {
    this.target.depthTexture?.dispose();
    this.target.dispose();
    this.depthOnly.dispose();
  }
}
