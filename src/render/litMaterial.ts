/**
 * The material factory every city, prop and hero mesh is made from (PLAN §3).
 *
 * This is the **stand-in**: plain Lambert shading lit by the stand-in lights below, so the
 * workstreams can build before the planet's lighting exists. Workstream A replaces the insides with
 * the planet's own lighting (sunlight through the atmosphere, sky light by the local up, the shadow
 * maps) and keeps these signatures, so nothing that calls them has to change.
 */
import * as THREE from 'three';

export interface LitMaterialOptions {
  name?: string;
  /** Base colour, multiplied with vertex colours when those are on. Default white. */
  color?: THREE.ColorRepresentation;
  vertexColors?: boolean;
  map?: THREE.Texture | null;
  emissive?: THREE.ColorRepresentation;
  emissiveIntensity?: number;
  flatShading?: boolean;
  side?: THREE.Side;
  transparent?: boolean;
  opacity?: number;
}

export function createLitMaterial(o: LitMaterialOptions = {}): THREE.Material {
  const m = new THREE.MeshLambertMaterial({
    color: o.color ?? 0xffffff,
    vertexColors: o.vertexColors ?? false,
    map: o.map ?? null,
    emissive: o.emissive ?? 0x000000,
    emissiveIntensity: o.emissiveIntensity ?? 1,
    flatShading: o.flatShading ?? false,
    side: o.side ?? THREE.FrontSide,
    transparent: o.transparent ?? false,
    opacity: o.opacity ?? 1,
  });
  if (o.name) m.name = o.name;
  return m;
}

/**
 * Stand-in lights for sandboxes and early integration: a sun and an even fill. A hemisphere light
 * would be wrong on a planet (its "up" is the world's, not the ground's), so the fill is ambient.
 */
export class StandInLights {
  readonly group = new THREE.Group();
  readonly sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
  readonly fill = new THREE.AmbientLight(0xb8c8ff, 0.9);

  constructor() {
    this.group.name = 'stand-in-lights';
    this.group.add(this.sun, this.sun.target, this.fill);
    this.setSun(new THREE.Vector3(0.55, 0.65, 0.5));
  }

  /** Direction *toward* the sun, in the frame of the group's parent. */
  setSun(towardSun: THREE.Vector3): void {
    this.sun.position.copy(towardSun).normalize().multiplyScalar(5000);
    this.sun.target.position.set(0, 0, 0);
  }
}
