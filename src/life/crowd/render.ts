/**
 * How the crowd is drawn: everybody near, everybody across the street, everybody at the end of it, the
 * big things and dogs, who casts a shadow, and a soft dark patch under each pair of feet. Six instanced
 * draws on the puppet shaders, whatever the number of people; the lists of who is in which are rebuilt
 * every frame.
 */
import { Group, type Camera, type InstancedBufferAttribute, type Texture, type WebGLRenderer } from 'three';
import { CASCADE_LAYER } from '../../world/planet/PlanetWorld';
import { PuppetGeometryBuilder } from '../cast/puppet/geometry';
import { Blobs, RowList, measurePixel, sharing } from '../cast/puppet/list';
import { createPuppetMaterials, lookTexture, poseTexture, type PuppetMaterials } from '../cast/puppet/material';
import { figureGeometry, personGeometry } from '../cast/puppet/person';
import { SLOT_GRID, SLOT_INDEX, wardrobe, type Lod } from '../cast/puppet/wardrobe';

export class CrowdRenderer {
  readonly root: Group;
  readonly pose: ReturnType<typeof poseTexture>;
  readonly look: ReturnType<typeof lookTexture>;
  readonly materials: PuppetMaterials;
  private readonly near: RowList;
  private readonly far: RowList;
  private readonly figures: RowList;
  private readonly extras: RowList;
  private readonly casters: RowList;
  private readonly picks: InstancedBufferAttribute;
  private readonly blobs: Blobs;

  /**
   * `rows` people and dogs; at most `near` in full detail, and `casters` with a shadow. With an `old`
   * renderer, this one takes its place: the same group, and the same materials, so nothing has to be
   * compiled again.
   */
  constructor(rows: number, near: number, extras: number, casters: number, signs: Texture, old?: CrowdRenderer) {
    this.root = old?.root ?? new Group();
    this.root.name = 'crowd';
    this.pose = poseTexture(rows);
    this.look = lookTexture(rows);
    const w = wardrobe();
    this.materials = old?.materials ?? createPuppetMaterials(this.pose.texture, this.look.texture, w.texture, signs, 'puppet');
    this.materials.uniforms.uPose.value = this.pose.texture;
    this.materials.uniforms.uLook.value = this.look.texture;
    old?.release();
    this.near = new RowList(personGeometry(true, near), this.materials.lit, 'crowd-near', near);
    this.far = new RowList(personGeometry(false, rows), this.materials.lit, 'crowd-far', rows);
    const figure = figureGeometry(rows);
    this.figures = new RowList(figure, this.materials.lit, 'crowd-figures', rows);
    this.casters = new RowList(sharing(figure, casters), this.materials.shadow, 'crowd-shadow', casters);
    this.casters.mesh.layers.set(CASCADE_LAYER);
    const [segments, rings] = SLOT_GRID.extra[0];
    const big = new PuppetGeometryBuilder().slot(SLOT_INDEX.extra, w.column('extra', 0), segments, rings).build(extras, true);
    this.extras = new RowList(big, this.materials.lit, 'crowd-extras', extras);
    this.picks = big.getAttribute('aPick') as InstancedBufferAttribute;
    this.blobs = new Blobs(rows, 'crowd-blobs', old?.blobs.material);

    const measure = (renderer: unknown, _scene: unknown, camera: unknown) => measurePixel(this.materials, this.far.mesh, renderer as WebGLRenderer, camera as Camera);
    this.near.mesh.onBeforeRender = this.far.mesh.onBeforeRender = this.figures.mesh.onBeforeRender = measure;
    this.root.add(this.near.mesh, this.far.mesh, this.figures.mesh, this.extras.mesh, this.casters.mesh, this.blobs.mesh);
  }

  begin(): void {
    this.near.count = this.far.count = this.figures.count = this.extras.count = this.casters.count = 0;
    this.blobs.begin();
  }

  /** Draw a person in so much detail (0 near … 2 a figure in the distance), or in less when there is no more room among the near ones. */
  person(row: number, lod: Lod): void {
    if (lod === 0 && this.near.add(row) >= 0) return;
    (lod === 2 ? this.figures : this.far).add(row);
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
    this.blobs.add(x, y, z, radius, shade);
  }

  end(): void {
    this.near.flush();
    this.far.flush();
    this.figures.flush();
    this.casters.flush();
    this.extras.flush();
    this.picks.needsUpdate = true;
    this.blobs.end();
    this.pose.texture.needsUpdate = true;
  }

  /** Triangles in the lists now (for the budget). */
  get triangles(): number {
    const t = (l: RowList) => (l.geometry.index!.count / 3) * l.count;
    return t(this.near) + t(this.far) + t(this.figures) + t(this.extras) + t(this.casters) + this.blobs.length * 2;
  }

  /** Give up everything but the group and the materials. */
  private release(): void {
    for (const m of [this.near.mesh, this.far.mesh, this.figures.mesh, this.extras.mesh, this.casters.mesh]) {
      m.geometry.dispose();
      m.removeFromParent();
    }
    this.blobs.release();
    this.pose.texture.dispose();
    this.look.texture.dispose();
  }

  dispose(): void {
    this.release();
    this.blobs.material.dispose();
    this.materials.dispose();
    this.root.removeFromParent();
  }
}
