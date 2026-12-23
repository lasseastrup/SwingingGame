/**
 * What the actors have in common: the rows of the pose and look textures, the two puppet materials,
 * and the wardrobe trunk with everybody's geometry in it.
 *
 * A *model* is a character's shape at two levels of detail. All actors of a model (six cows) are one
 * draw, and one more into the shadow map. Models are built when nobody is looking: one at a time, a
 * few frames apart, from the moment the city stands, so that an actor who is asked for has usually
 * been ready for minutes; whoever is needed before that is built on the spot.
 */
import { Group, type Camera, type InstancedBufferGeometry, type Texture, type WebGLRenderer } from 'three';
import { CASCADE_LAYER } from '../../world/planet/PlanetWorld';
import { signAtlas } from '../crowd/signs';
import { Blobs, RowList, measurePixel, sharing } from './puppet/list';
import { LOOK_TEXELS, POSE_TEXELS } from './puppet/layout';
import { createPuppetMaterials, lookTexture, poseTexture, type PuppetMaterials } from './puppet/material';
import { wardrobe } from './puppet/wardrobe';

/** How many of one kind can be on at once. */
const ROOM = 24;

export interface ModelSource {
  key: string;
  build(near: boolean, instances: number): InstancedBufferGeometry;
}

export class Model {
  near: RowList | null = null;
  far: RowList | null = null;
  casters: RowList | null = null;
  constructor(readonly source: ModelSource) {}
  get ready(): boolean {
    return this.casters !== null;
  }
}

export class Troupe {
  readonly root = new Group();
  pose = poseTexture(32);
  look = lookTexture(32);
  readonly materials: PuppetMaterials;
  readonly blobs = new Blobs(64, 'cast-blobs');
  private readonly models = new Map<string, Model>();
  private readonly queue: Model[] = [];
  private readonly free: number[] = [];
  private rows = 32;
  private readonly signs: Texture;
  private wait = 0;
  /** Longest it took to build a geometry (ms), for the budget. */
  slowest = 0;

  constructor(first: readonly ModelSource[]) {
    this.root.name = 'cast';
    this.signs = signAtlas();
    this.materials = createPuppetMaterials(this.pose.texture, this.look.texture, wardrobe().texture, this.signs, 'puppet');
    for (let i = this.rows - 1; i >= 0; i--) this.free.push(i);
    this.root.add(this.blobs.mesh);
    for (const m of first) this.queue.push(this.model(m));
  }

  /** A row of the textures for one more actor (or mark). */
  row(): number {
    if (this.free.length === 0) this.grow();
    return this.free.pop()!;
  }

  release(row: number): void {
    // Whatever is still drawn from this row this frame is drawn nowhere.
    this.pose.data.fill(0, row * POSE_TEXELS * 4, (row + 1) * POSE_TEXELS * 4);
    this.free.push(row);
  }

  private grow(): void {
    const pose = poseTexture(this.rows * 2);
    const look = lookTexture(this.rows * 2);
    pose.data.set(this.pose.data);
    look.data.set(this.look.data);
    this.pose.texture.dispose();
    this.look.texture.dispose();
    this.pose = pose;
    this.look = look;
    this.materials.uniforms.uPose.value = pose.texture;
    this.materials.uniforms.uLook.value = look.texture;
    for (let i = this.rows * 2 - 1; i >= this.rows; i--) this.free.push(i);
    this.rows *= 2;
  }

  /** The look row was written to. */
  dressed(): void {
    this.look.texture.needsUpdate = true;
  }

  model(source: ModelSource): Model {
    let m = this.models.get(source.key);
    if (!m) this.models.set(source.key, (m = new Model(source)));
    return m;
  }

  private make(m: Model): void {
    if (m.ready) return;
    const t0 = typeof performance === 'undefined' ? 0 : performance.now();
    if (!m.far) {
      const g = m.source.build(false, ROOM);
      m.far = new RowList(g, this.materials.lit, `cast-${m.source.key}-far`, ROOM);
      this.add(m.far);
    } else {
      const g = m.source.build(true, ROOM);
      m.near = new RowList(g, this.materials.lit, `cast-${m.source.key}`, ROOM);
      this.add(m.near);
      m.casters = new RowList(sharing(m.far.geometry, ROOM), this.materials.shadow, `cast-${m.source.key}-shadow`, ROOM);
      m.casters.mesh.layers.set(CASCADE_LAYER);
      this.add(m.casters);
    }
    if (typeof performance !== 'undefined') this.slowest = Math.max(this.slowest, performance.now() - t0);
  }

  private add(l: RowList): void {
    l.mesh.onBeforeRender = (renderer, _scene, camera) => measurePixel(this.materials, l.mesh, renderer as WebGLRenderer, camera as Camera);
    l.mesh.visible = false;
    this.root.add(l.mesh);
  }

  begin(): void {
    for (const m of this.models.values()) if (m.ready) m.near!.count = m.far!.count = m.casters!.count = 0;
    this.blobs.begin();
  }

  /** Draw a row as this model: in full, or as seen from down the road; with a shadow or without. */
  draw(m: Model, row: number, near: boolean, shadow: boolean, lit = true): void {
    while (!m.ready) this.make(m);
    if (lit && !(near && m.near!.add(row) >= 0)) m.far!.add(row);
    if (shadow) m.casters!.add(row);
  }

  /** Send what was drawn. Was there anything left to sew meanwhile? */
  end(): boolean {
    for (const m of this.models.values()) {
      if (!m.ready) continue;
      for (const l of [m.near!, m.far!, m.casters!]) {
        // An empty instanced draw still costs a call.
        l.mesh.visible = l.count > 0;
        if (l.count > 0) l.flush();
      }
    }
    this.blobs.end();
    this.blobs.mesh.visible = this.blobs.length > 0;
    this.pose.texture.needsUpdate = true;
    if (this.queue.length === 0) return false;
    // Nothing to do: sew something.
    if (--this.wait <= 0) {
      const m = this.queue[0];
      this.make(m);
      if (m.ready) this.queue.shift();
      this.wait = 4;
    }
    return true;
  }

  get triangles(): number {
    let n = this.blobs.length * 2;
    for (const m of this.models.values()) if (m.ready) for (const l of [m.near!, m.far!, m.casters!]) n += (l.geometry.index!.count / 3) * l.count;
    return n;
  }

  get calls(): number {
    let n = this.blobs.length > 0 ? 1 : 0;
    for (const m of this.models.values()) if (m.ready) for (const l of [m.near!, m.far!, m.casters!]) n += l.count > 0 ? 1 : 0;
    return n;
  }

  get looks(): Float32Array {
    return this.look.data;
  }

  get poses(): Float32Array {
    return this.pose.data;
  }

  /** Everybody's triangles, near and far, for the budget. */
  sizes(): Record<string, [number, number]> {
    const out: Record<string, [number, number]> = {};
    for (const m of this.models.values()) {
      while (!m.ready) this.make(m);
      out[m.source.key] = [m.near!.geometry.index!.count / 3, m.far!.geometry.index!.count / 3];
    }
    return out;
  }

  dispose(): void {
    for (const m of this.models.values()) for (const l of [m.near, m.far, m.casters]) l?.geometry.dispose();
    this.blobs.release();
    this.blobs.material.dispose();
    this.materials.dispose();
    this.pose.texture.dispose();
    this.look.texture.dispose();
    this.signs.dispose();
    this.root.removeFromParent();
  }
}

export { LOOK_TEXELS };
