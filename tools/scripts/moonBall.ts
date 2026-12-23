/**
 * A stand-in for the giant the story's last mission is played on, for `moon.mjs`: a ball of dust with
 * craters, two dark seas for eyes and a bump for a nose, lit like everything else. It lets the light,
 * the sky and the planet in it be looked at without the cast.
 */
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Rng } from '../../src/core/rng';
import { createLitMaterial } from '../../src/render/litMaterial';

export function moonBall(radius: number, seed = 5): THREE.Mesh {
  const pieces = new THREE.IcosahedronGeometry(1, 90);
  pieces.deleteAttribute('uv');
  pieces.deleteAttribute('normal');
  const g = mergeVertices(pieces, 1e-5);
  const rng = new Rng(seed);
  const craters = Array.from({ length: 90 }, () => {
    const z = rng.next() * 2 - 1, a = rng.next() * Math.PI * 2, s = Math.sqrt(1 - z * z);
    const size = 0.035 + 0.16 * rng.next() ** 3;
    return { x: s * Math.cos(a), y: s * Math.sin(a), z, size };
  });
  const p = g.attributes.position as THREE.BufferAttribute;
  const colour = new Float32Array(p.count * 3);
  const dust = new THREE.Color(0xd8d3c6), sea = new THREE.Color(0x5a5c68), c = new THREE.Color();
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let h = 1, floor = 0;
    for (const k of craters) {
      const d = Math.acos(Math.min(1, v.x * k.x + v.y * k.y + v.z * k.z)) / k.size;
      if (d > 2) continue;
      const depth = 0.18 * k.size;
      h += d < 1 ? depth * (d * d * 1.35 - 1) : depth * 0.35 * Math.exp(-(d - 1) * 4);
      if (d < 1) floor = Math.max(floor, 0.35 * (1 - d * d));
    }
    // Its face looks along +z, the top of its head is +y.
    const eye = Math.hypot((Math.abs(v.x) - 0.34) / 0.17, (v.y - 0.2) / 0.22);
    const dark = v.z > 0 ? 1 - THREE.MathUtils.smoothstep(eye, 0.85, 1.1) : 0;
    c.copy(dust).lerp(sea, Math.max(dark, floor));
    c.toArray(colour, i * 3);
    // Down at the nose the ground is where the game thinks it is: exactly the radius.
    const nose = THREE.MathUtils.smoothstep(v.z, 0.93, 0.98);
    v.multiplyScalar(THREE.MathUtils.lerp(h, 1, nose) * radius);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colour, 3));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, createLitMaterial({ name: 'moon-ball', vertexColors: true }));
  mesh.castShadow = true;
  return mesh;
}
