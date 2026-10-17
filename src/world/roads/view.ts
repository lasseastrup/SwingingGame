/**
 * Road chunks as Three.js meshes (DESIGN §15.7): one paving mesh and one paint mesh per chunk, both
 * coloured per vertex with materials from the lit material factory, and paint hidden beyond
 * `paintDistance` from the camera, chunk by chunk.
 *
 * Everything is in planet-local metres; add `group` to the game group.
 */
import * as THREE from 'three';
import { createLitMaterial } from '../../render/litMaterial';
import type { MeshArrays, RoadChunkData } from './chunks';

export interface RoadMaterials {
  surface: THREE.Material;
  paint: THREE.Material;
}

/**
 * Two materials for the whole road network: paving and paint, both lit by the factory and coloured
 * by their vertices. Paint is pulled toward the camera in depth so it never fights the road it lies
 * 12 mm above, even at a grazing angle.
 */
export function createRoadMaterials(): RoadMaterials {
  const surface = createLitMaterial({ name: 'road-surface', vertexColors: true });
  const paint = createLitMaterial({ name: 'road-paint', vertexColors: true });
  paint.polygonOffset = true;
  paint.polygonOffsetFactor = -1;
  paint.polygonOffsetUnits = -4;
  return { surface, paint };
}

export function chunkGeometry(arrays: MeshArrays): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(arrays.positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(arrays.normals, 3, true));
  g.setAttribute('color', new THREE.BufferAttribute(arrays.colors, 3, true));
  g.setIndex(new THREE.BufferAttribute(arrays.index, 1));
  const [x, y, z, r] = arrays.bounds;
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, y, z), r);
  return g;
}

export class RoadsView {
  readonly group = new THREE.Group();
  /** Paint farther than this from the camera (to the nearest point of its chunk) is not drawn. */
  paintDistance = 250;
  private readonly paints: THREE.Mesh[] = [];
  private readonly tmp = new THREE.Vector3();

  constructor(
    chunks: readonly RoadChunkData[],
    readonly materials: RoadMaterials = createRoadMaterials(),
  ) {
    this.group.name = 'roads';
    for (const chunk of chunks) {
      if (chunk.surface) {
        const mesh = new THREE.Mesh(chunkGeometry(chunk.surface), materials.surface);
        mesh.name = `roads:${chunk.index}`;
        mesh.matrixAutoUpdate = false;
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }
      if (chunk.paint) {
        const mesh = new THREE.Mesh(chunkGeometry(chunk.paint), materials.paint);
        mesh.name = `paint:${chunk.index}`;
        mesh.matrixAutoUpdate = false;
        mesh.receiveShadow = true;
        // Drawn after the paving it lies on.
        mesh.renderOrder = 1;
        this.paints.push(mesh);
        this.group.add(mesh);
      }
    }
  }

  /**
   * Hide paint chunks the camera is too far from. `cameraPosition` is in the group's frame
   * (planet-local metres).
   */
  update(cameraPosition: THREE.Vector3): void {
    for (const mesh of this.paints) {
      const s = mesh.geometry.boundingSphere!;
      mesh.visible = this.tmp.copy(s.center).distanceTo(cameraPosition) - s.radius < this.paintDistance;
    }
  }

  dispose(): void {
    for (const child of this.group.children) (child as THREE.Mesh).geometry.dispose();
    this.materials.surface.dispose();
    this.materials.paint.dispose();
  }
}
