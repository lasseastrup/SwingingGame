/** The sky's tables as volume textures. three keeps their data, so they come back after a lost context by themselves. */
import * as THREE from 'three';
import { SHADE_SIZE, SKY_SIZE } from '../air';
import type { SkyTables } from './bake';
import { FLOW_SIZE, SHAPES_SIZE } from './noise';

export interface SkyTextures {
  sky: THREE.Data3DTexture;
  shade: THREE.Data3DTexture;
  shapes: THREE.Data3DTexture;
  /** `shapes` once more (1.2 MB), read one level at a time, for who looks into it dozens of times a pixel. */
  heaps: THREE.Data3DTexture;
  flow: THREE.Data3DTexture;
}

function air(data: Float32Array, size: readonly [number, number, number], name: string): THREE.Data3DTexture {
  const half = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) half[i] = THREE.DataUtils.toHalfFloat(Math.min(data[i], 60000));
  const t = new THREE.Data3DTexture(half, size[0], size[1], size[2]);
  t.name = name;
  t.format = THREE.RGBAFormat;
  t.type = THREE.HalfFloatType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

function noise(data: Uint8Array, size: number, name: string, blended = true): THREE.Data3DTexture {
  const t = new THREE.Data3DTexture(data as Uint8Array<ArrayBuffer>, size, size, size);
  t.name = name;
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  // Far away the noise averages out to its middle instead of sparkling.
  t.minFilter = blended ? THREE.LinearMipmapLinearFilter : THREE.LinearMipmapNearestFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

export function skyTextures(t: SkyTables): SkyTextures {
  return {
    sky: air(t.air.sky, SKY_SIZE, 'air-sky'),
    shade: air(t.air.shade, SHADE_SIZE, 'air-shade'),
    shapes: noise(t.shapes, SHAPES_SIZE, 'noise-shapes'),
    heaps: noise(t.shapes, SHAPES_SIZE, 'noise-heaps', false),
    flow: noise(t.flow, FLOW_SIZE, 'noise-flow'),
  };
}
