/**
 * Many small static meshes drawn as a few (DESIGN §16: at most 150 draws). The city's 128 m building
 * cells are about 20 draws at street level and well over a hundred from orbit, of a few hundred
 * triangles each, every one paying the CPU cost of a draw. `mergeBySector` copies meshes that share
 * one material into one mesh per sector of longitude round the planet's axis (and per band north
 * and south), each mesh's offset baked into its positions (planet-local metres: float32 keeps them
 * to a tenth of a millimetre). The sources stay (the planet-wide shadow map draws them); the copies
 * cost their memory once more.
 *
 * Only translation is baked (the cells are placed by position alone); every attribute is copied
 * as it is, so a material that reads per-vertex data (the massing's facade and state slots, its
 * windows' seeds) draws the copies exactly as it draws the cells.
 */
import * as THREE from 'three';

/**
 * Merge `meshes` (one material, translated only) into one mesh per sector of longitude, and per
 * band (with `bands` 2: north and south of the equator).
 */
export function mergeBySector(meshes: readonly THREE.Mesh[], sectors: number, bands: 1 | 2, name: string): THREE.Mesh[] {
  const bySector: THREE.Mesh[][] = Array.from({ length: sectors * bands }, () => []);
  const c = new THREE.Vector3();
  for (const m of meshes) {
    const g = m.geometry;
    if (!g.index || !g.getAttribute('position')) continue;
    if (!g.boundingSphere) g.computeBoundingSphere();
    c.copy(g.boundingSphere!.center).add(m.position);
    const lon = Math.atan2(-c.z, c.x);
    const k = Math.min(sectors - 1, Math.floor(((lon / (2 * Math.PI) + 1) % 1) * sectors));
    bySector[k * bands + (bands === 2 && c.y < 0 ? 1 : 0)].push(m);
  }
  const out: THREE.Mesh[] = [];
  bySector.forEach((list, k) => {
    if (list.length === 0) return;
    const merged = mergeTranslated(list);
    const mesh = new THREE.Mesh(merged, list[0].material);
    mesh.name = `${name}-${k}`;
    mesh.matrixAutoUpdate = false;
    out.push(mesh);
  });
  return out;
}

function mergeTranslated(list: readonly THREE.Mesh[]): THREE.BufferGeometry {
  const first = list[0].geometry;
  const names = Object.keys(first.attributes);
  let vertices = 0;
  let indices = 0;
  for (const m of list) {
    vertices += m.geometry.getAttribute('position').count;
    indices += m.geometry.index!.count;
  }
  const g = new THREE.BufferGeometry();
  for (const n of names) {
    const a = first.getAttribute(n) as THREE.BufferAttribute;
    const Ctor = a.array.constructor as new (n: number) => THREE.TypedArray;
    const arr = new Ctor(vertices * a.itemSize);
    let o = 0;
    for (const m of list) {
      const src = m.geometry.getAttribute(n) as THREE.BufferAttribute;
      if (n === 'position') {
        const p = m.position;
        const s = src.array;
        for (let i = 0; i < src.count; i++) {
          arr[(o + i) * 3] = s[i * 3] + p.x;
          arr[(o + i) * 3 + 1] = s[i * 3 + 1] + p.y;
          arr[(o + i) * 3 + 2] = s[i * 3 + 2] + p.z;
        }
      } else arr.set((src.array as THREE.TypedArray).subarray(0, src.count * a.itemSize), o * a.itemSize);
      o += src.count;
    }
    g.setAttribute(n, new THREE.BufferAttribute(arr, a.itemSize, a.normalized));
  }
  const index = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  let base = 0;
  let o = 0;
  for (const m of list) {
    const src = m.geometry.index!.array;
    for (let i = 0; i < src.length; i++) index[o + i] = src[i] + base;
    o += src.length;
    base += m.geometry.getAttribute('position').count;
  }
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.computeBoundingSphere();
  return g;
}
