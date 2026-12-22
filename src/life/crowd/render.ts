/**
 * How the crowd is drawn: everybody near, everybody else, the big things and dogs, who casts a
 * shadow, and a soft dark patch under each pair of feet. Five instanced draws on the puppet shaders,
 * whatever the number of people; the lists of who is in which are rebuilt every frame.
 */
import { BufferAttribute, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial, Vector2, type PerspectiveCamera, type Texture, type WebGLRenderer } from 'three';
import { CASCADE_LAYER } from '../../world/planet/PlanetWorld';
import { PuppetGeometryBuilder } from '../cast/puppet/geometry';
import { createPuppetMaterials, lookTexture, poseTexture, type PuppetMaterials } from '../cast/puppet/material';
import { personGeometry } from '../cast/puppet/person';
import { SLOT_GRID, SLOT_INDEX, wardrobe } from '../cast/puppet/wardrobe';

/** An instanced list being filled. */
class List {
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
function sharing(g: InstancedBufferGeometry, room: number): InstancedBufferGeometry {
  const out = new InstancedBufferGeometry();
  for (const name of ['position', 'normal', 'aPart', 'aSkin']) out.setAttribute(name, g.getAttribute(name));
  out.setIndex(g.index);
  const row = new InstancedBufferAttribute(new Float32Array(room), 1);
  row.setUsage(35048);
  out.setAttribute('aRow', row);
  out.instanceCount = 0;
  return out;
}

const BLOB_VERTEX = /* glsl */ `
attribute vec4 aBlob;
attribute float aShade;
varying vec3 vAt;
void main() {
  vAt = vec3(position.xy, aShade);
  // Flat on the ground: up is away from the planet's centre.
  vec3 up = normalize(aBlob.xyz);
  vec3 side = normalize(cross(up, abs(up.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 p = aBlob.xyz + (side * position.x + cross(up, side) * position.y) * aBlob.w;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const BLOB_FRAGMENT = /* glsl */ `
varying vec3 vAt;
void main() {
  float d = length(vAt.xy);
  float a = vAt.z * smoothstep(1.0, 0.25, d);
  if (a < 0.004) discard;
  gl_FragColor = vec4(0.0, 0.0, 0.0, a);
}`;

const size = new Vector2();

export class CrowdRenderer {
  readonly root: Group;
  readonly pose: ReturnType<typeof poseTexture>;
  readonly look: ReturnType<typeof lookTexture>;
  readonly materials: PuppetMaterials;
  private readonly near: List;
  private readonly far: List;
  private readonly extras: List;
  private readonly casters: List;
  private readonly picks: InstancedBufferAttribute;
  private readonly blobs: Mesh<InstancedBufferGeometry>;
  private readonly blobAt: InstancedBufferAttribute;
  private readonly blobShade: InstancedBufferAttribute;
  private blobCount = 0;

  /**
   * `rows` people and dogs; at most `near` in full detail. With an `old` renderer, this one takes its
   * place: the same group, and the same materials, so nothing has to be compiled again.
   */
  constructor(rows: number, near: number, extras: number, signs: Texture, old?: CrowdRenderer) {
    this.root = old?.root ?? new Group();
    this.root.name = 'crowd';
    this.pose = poseTexture(rows);
    this.look = lookTexture(rows);
    const w = wardrobe();
    this.materials = old?.materials ?? createPuppetMaterials(this.pose.texture, this.look.texture, w.texture, signs, 'puppet');
    this.materials.uniforms.uPose.value = this.pose.texture;
    this.materials.uniforms.uLook.value = this.look.texture;
    old?.release();
    this.near = new List(personGeometry(true, near), this.materials.lit, 'crowd-near', near);
    const far = personGeometry(false, rows);
    this.far = new List(far, this.materials.lit, 'crowd-far', rows);
    this.casters = new List(sharing(far, rows), this.materials.shadow, 'crowd-shadow', rows);
    this.casters.mesh.layers.set(CASCADE_LAYER);
    const [segments, rings] = SLOT_GRID.extra[0];
    const big = new PuppetGeometryBuilder().slot(SLOT_INDEX.extra, w.column('extra', 0), segments, rings).build(extras, true);
    this.extras = new List(big, this.materials.lit, 'crowd-extras', extras);
    this.picks = big.getAttribute('aPick') as InstancedBufferAttribute;

    const disc = new InstancedBufferGeometry();
    disc.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    disc.setIndex([0, 1, 2, 0, 2, 3]);
    this.blobAt = new InstancedBufferAttribute(new Float32Array(rows * 4), 4);
    this.blobShade = new InstancedBufferAttribute(new Float32Array(rows), 1);
    disc.setAttribute('aBlob', this.blobAt.setUsage(35048));
    disc.setAttribute('aShade', this.blobShade.setUsage(35048));
    disc.instanceCount = 0;
    const shade = old ? (old.blobs.material as ShaderMaterial) : new ShaderMaterial({
      name: 'crowd-blob', vertexShader: BLOB_VERTEX, fragmentShader: BLOB_FRAGMENT, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    this.blobs = new Mesh(disc, shade);
    this.blobs.name = 'crowd-blobs';
    this.blobs.frustumCulled = false;
    this.blobs.matrixAutoUpdate = false;
    this.blobs.renderOrder = 1;

    // Hoses never get thinner than a hair on the screen: how big a pixel is.
    this.near.mesh.onBeforeRender = this.far.mesh.onBeforeRender = (renderer, _scene, camera) => this.measurePixel(renderer as WebGLRenderer, camera as PerspectiveCamera);
    this.root.add(this.near.mesh, this.far.mesh, this.extras.mesh, this.casters.mesh, this.blobs);
  }

  private measurePixel(renderer: WebGLRenderer, camera: PerspectiveCamera): void {
    const target = renderer.getRenderTarget();
    const h = target ? target.height : renderer.getDrawingBufferSize(size).y;
    const e = this.far.mesh.matrixWorld.elements;
    const metre = Math.sqrt(e[0] * e[0] + e[1] * e[1] + e[2] * e[2]) || 1;
    this.materials.uniforms.uPixel.value = 2 / (camera.projectionMatrix.elements[5] * Math.max(1, h)) / metre;
  }

  begin(): void {
    this.near.count = this.far.count = this.extras.count = this.casters.count = this.blobCount = 0;
  }

  /** Draw a person; false when there is no more room among the near ones. */
  person(row: number, near: boolean): boolean {
    if (near && this.near.add(row) >= 0) return true;
    this.far.add(row);
    return false;
  }

  cast(row: number): void {
    this.casters.add(row);
  }

  /** Draw one of the big things on a row's nodes. */
  extra(row: number, variant: number): void {
    const i = this.extras.add(row);
    if (i < 0) return;
    const a = this.picks.array as Float32Array;
    a[i * 4] = variant;
    a[i * 4 + 1] = -1;
    a[i * 4 + 2] = 1;
    a[i * 4 + 3] = 0;
  }

  blob(x: number, y: number, z: number, radius: number, shade: number): void {
    const i = this.blobCount;
    if (i * 4 >= this.blobAt.array.length) return;
    this.blobCount++;
    const a = this.blobAt.array as Float32Array;
    a[i * 4] = x;
    a[i * 4 + 1] = y;
    a[i * 4 + 2] = z;
    a[i * 4 + 3] = radius;
    (this.blobShade.array as Float32Array)[i] = shade;
  }

  end(): void {
    this.near.flush();
    this.far.flush();
    this.casters.flush();
    this.extras.flush();
    this.picks.needsUpdate = true;
    this.blobs.geometry.instanceCount = this.blobCount;
    this.blobAt.needsUpdate = true;
    this.blobShade.needsUpdate = true;
    this.pose.texture.needsUpdate = true;
  }

  /** Triangles in the lists now (for the budget). */
  get triangles(): number {
    const t = (l: List) => (l.geometry.index!.count / 3) * l.count;
    return t(this.near) + t(this.far) + t(this.extras) + t(this.casters) + this.blobCount * 2;
  }

  /** Give up everything but the group and the materials. */
  private release(): void {
    for (const m of [this.near.mesh, this.far.mesh, this.extras.mesh, this.casters.mesh, this.blobs]) {
      m.geometry.dispose();
      m.removeFromParent();
    }
    this.pose.texture.dispose();
    this.look.texture.dispose();
  }

  dispose(): void {
    this.release();
    (this.blobs.material as ShaderMaterial).dispose();
    this.materials.dispose();
    this.root.removeFromParent();
  }
}
