/**
 * How puppets are drawn: an instanced draw is a list of rows, filled anew every frame, and under
 * everybody's feet lies a soft dark patch (one draw for all of them), because a shadow map is too
 * coarse to say that somebody is standing on the ground.
 */
import { BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, type Camera, type PerspectiveCamera, Vector2, type WebGLRenderer } from 'three';
import { SANE_GLSL } from '../../../render/shaders/sane';
import type { PuppetMaterials } from './material';

const DYNAMIC = 35048;

/** An instanced list being filled. */
export class RowList {
  count = 0;
  readonly mesh: Mesh<InstancedBufferGeometry>;
  readonly rows: InstancedBufferAttribute;
  constructor(readonly geometry: InstancedBufferGeometry, material: Mesh['material'], name: string, readonly room: number) {
    this.mesh = new Mesh(geometry, material as never) as Mesh<InstancedBufferGeometry>;
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.rows = geometry.getAttribute('aRow') as InstancedBufferAttribute;
  }
  add(row: number): number {
    if (this.count >= this.room) return -1;
    (this.rows.array as Float32Array)[this.count] = row;
    return this.count++;
  }
  flush(): void {
    this.geometry.instanceCount = this.count;
    this.rows.needsUpdate = true;
  }
}

/** The same vertices with a list of their own. */
export function sharing(g: InstancedBufferGeometry, room: number): InstancedBufferGeometry {
  const out = new InstancedBufferGeometry();
  for (const name of ['position', 'normal', 'aPart', 'aSkin']) out.setAttribute(name, g.getAttribute(name));
  out.setIndex(g.index);
  const row = new InstancedBufferAttribute(new Float32Array(room), 1);
  row.setUsage(DYNAMIC);
  out.setAttribute('aRow', row);
  out.instanceCount = 0;
  return out;
}

const size = new Vector2();
/** The lens that levels of detail were chosen through (60° from top to bottom, much as one drives), as in a projection matrix. */
const DRIVING = 1 / Math.tan(Math.PI / 6);

/**
 * What a picture is taken with, for `onBeforeRender`: how big a pixel is, for the puppet shader (hoses never
 * get thinner than a hair on the screen), and how long the lens is, for whoever chooses levels of detail.
 */
export function measurePixel(materials: PuppetMaterials, mesh: Mesh, renderer: WebGLRenderer, camera: Camera): void {
  const target = renderer.getRenderTarget();
  const h = target ? target.height : renderer.getDrawingBufferSize(size).y;
  const e = mesh.matrixWorld.elements;
  const metre = Math.sqrt(e[0] * e[0] + e[1] * e[1] + e[2] * e[2]) || 1;
  const lens = (camera as PerspectiveCamera).projectionMatrix.elements[5];
  materials.uniforms.uPixel.value = 2 / (lens * Math.max(1, h)) / metre;
  materials.zoom = Math.max(1, lens / DRIVING);
}

const BLOB_VERTEX = /* glsl */ `
attribute vec4 aBlob;
attribute float aShade;
varying vec3 vAt;
void main() {
  vAt = vec3(position.xy, aShade);
  // Flat on the ground: up is away from the planet's centre (where nobody stands, except who has not been put anywhere yet).
  vec3 up = normalize(aBlob.xyz + vec3(0.0, 1e-6, 0.0));
  vec3 side = normalize(cross(up, abs(up.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 p = aBlob.xyz + (side * position.x + cross(up, side) * position.y) * aBlob.w;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const BLOB_FRAGMENT = /* glsl */ `
${SANE_GLSL}
varying vec3 vAt;
void main() {
  float d = length(vAt.xy);
  float a = vAt.z * (1.0 - smoothstep(0.25, 1.0, d));
  if (a < 0.004) discard;
  gl_FragColor = sane(vec4(0.0, 0.0, 0.0, a));
}`;

/** The dark patches under feet, hooves and paws. */
export class Blobs {
  readonly mesh: Mesh<InstancedBufferGeometry>;
  private readonly at: InstancedBufferAttribute;
  private readonly shade: InstancedBufferAttribute;
  private count = 0;

  constructor(room: number, name: string, material?: ShaderMaterial) {
    const disc = new InstancedBufferGeometry();
    disc.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    disc.setIndex([0, 1, 2, 0, 2, 3]);
    this.at = new InstancedBufferAttribute(new Float32Array(room * 4), 4);
    this.shade = new InstancedBufferAttribute(new Float32Array(room), 1);
    disc.setAttribute('aBlob', this.at.setUsage(DYNAMIC));
    disc.setAttribute('aShade', this.shade.setUsage(DYNAMIC));
    disc.instanceCount = 0;
    this.mesh = new Mesh(disc, material ?? new ShaderMaterial({
      name: 'puppet-blob', vertexShader: BLOB_VERTEX, fragmentShader: BLOB_FRAGMENT, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    }));
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 1;
  }

  get material(): ShaderMaterial {
    return this.mesh.material as ShaderMaterial;
  }

  get length(): number {
    return this.count;
  }

  begin(): void {
    this.count = 0;
  }

  add(x: number, y: number, z: number, radius: number, shade: number): void {
    const i = this.count;
    if (i * 4 >= this.at.array.length) return;
    this.count++;
    const a = this.at.array as Float32Array;
    a[i * 4] = x;
    a[i * 4 + 1] = y;
    a[i * 4 + 2] = z;
    a[i * 4 + 3] = radius;
    (this.shade.array as Float32Array)[i] = shade;
  }

  end(): void {
    this.mesh.geometry.instanceCount = this.count;
    this.at.needsUpdate = true;
    this.shade.needsUpdate = true;
  }

  /** The geometry only: the material may live on in another list. */
  release(): void {
    this.mesh.geometry.dispose();
    this.mesh.removeFromParent();
  }
}
