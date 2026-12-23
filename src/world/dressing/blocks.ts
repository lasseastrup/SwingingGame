/**
 * A cell's triangles sorted by the ground they stand on, so that whoever needs a corner of a cell can have it.
 *
 * The picture draws a cell whole. The sharp square of the shadow map round the hero (render/shade.ts) is a third of a
 * cell wide, and drew eight cells for the sake of three corners. So the index of a finished piece is put in order: what is
 * big first, what is small after it (builder.ts), and each of the two block by block, up and down the rows, so that blocks side by side
 * tend to be neighbours in the index too.
 *
 * No three.js and no DOM: this runs in a worker, and in Node.
 */

/** A block's side on the ground, m. */
export const BLOCK = 32;

/**
 * Numbers to a block: the middle of the box round it (relative to the piece's origin), half that box's size along the
 * piece's three `axesAt`, then where its triangles are in the index: what is big, from and how many, and what is small.
 */
export const BLOCK_STRIDE = 10;
const BIG = 6;
const LITTLE = 8;

/** A piece's own axes, given where it stands: two along the ground, and up. Nine numbers. */
export function axesAt(x: number, y: number, z: number): Float64Array {
  const l = Math.hypot(x, y, z);
  // (A piece in a frame of its own, in a sandbox, stands on its own floor.)
  const ux = l > 1 ? x / l : 0, uy = l > 1 ? y / l : 1, uz = l > 1 ? z / l : 0;
  // Which two along the ground does not matter, as long as they are the same for all of the piece.
  let ax = uz, ay = 0, az = -ux;
  if (Math.abs(uy) > 0.9) [ax, ay, az] = [0, uz, -uy];
  const al = Math.hypot(ax, ay, az);
  ax /= al; ay /= al; az /= al;
  return Float64Array.of(ax, ay, az, uy * az - uz * ay, uz * ax - ux * az, ux * ay - uy * ax, ux, uy, uz);
}

/**
 * Sorts `index` (whose first `big` indices are the big things') in place and returns the table of its blocks.
 * `position` is relative to `origin`, planet-local metres: the ground lies across `origin`.
 */
export function sortIntoBlocks(position: Float32Array, index: Uint16Array | Uint32Array, big: number, origin: readonly [number, number, number]): Float32Array {
  const axes = axesAt(origin[0], origin[1], origin[2]);
  const [ax, ay, az, bx, by, bz] = axes;

  // Which block each triangle's middle is in.
  const n = index.length / 3;
  const across = new Int32Array(n), along = new Int32Array(n);
  let a0 = Infinity, a1 = -Infinity, b0 = Infinity;
  for (let t = 0; t < n; t++) {
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < 3; k++) {
      const v = index[t * 3 + k] * 3;
      x += position[v]; y += position[v + 1]; z += position[v + 2];
    }
    const a = Math.floor((x * ax + y * ay + z * az) / 3 / BLOCK), b = Math.floor((x * bx + y * by + z * bz) / 3 / BLOCK);
    across[t] = a;
    along[t] = b;
    a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b);
  }
  const wide = a1 - a0 + 1;
  const keys = new Int32Array(n), order: number[] = [], places = new Map<number, number>();
  for (let t = 0; t < n; t++) {
    const row = along[t] - b0, a = across[t] - a0;
    // Every other row runs back the way the last one came.
    const key = row * wide + (row & 1 ? wide - 1 - a : a);
    keys[t] = key;
    if (!places.has(key)) {
      places.set(key, 0);
      order.push(key);
    }
  }
  order.sort((p, q) => p - q);
  order.forEach((key, i) => places.set(key, i));

  const blocks = new Float32Array(order.length * BLOCK_STRIDE);
  const sorted = index.slice();
  for (const [part, from, to] of [[BIG, 0, big / 3], [LITTLE, big / 3, n]] as const) {
    for (let t = from; t < to; t++) blocks[places.get(keys[t])! * BLOCK_STRIDE + part + 1] += 3;
    let at = from * 3;
    for (let i = part; i < blocks.length; i += BLOCK_STRIDE) {
      blocks[i] = at;
      at += blocks[i + 1];
    }
    const next = Float64Array.from({ length: order.length }, (_, i) => blocks[i * BLOCK_STRIDE + part]);
    for (let t = from; t < to; t++) {
      const i = places.get(keys[t])!;
      sorted[next[i]] = index[t * 3];
      sorted[next[i] + 1] = index[t * 3 + 1];
      sorted[next[i] + 2] = index[t * 3 + 2];
      next[i] += 3;
    }
  }
  index.set(sorted);

  const low = new Float64Array(3), high = new Float64Array(3);
  for (let i = 0; i < blocks.length; i += BLOCK_STRIDE) {
    low.fill(Infinity);
    high.fill(-Infinity);
    for (const part of [BIG, LITTLE]) {
      const from = blocks[i + part], to = from + blocks[i + part + 1];
      for (let j = from; j < to; j++) {
        const v = index[j] * 3;
        for (let k = 0; k < 3; k++) {
          const d = position[v] * axes[k * 3] + position[v + 1] * axes[k * 3 + 1] + position[v + 2] * axes[k * 3 + 2];
          low[k] = Math.min(low[k], d);
          high[k] = Math.max(high[k], d);
        }
      }
    }
    for (let k = 0; k < 3; k++) {
      const middle = (low[k] + high[k]) / 2;
      for (let c = 0; c < 3; c++) blocks[i + c] += middle * axes[k * 3 + c];
      blocks[i + 3 + k] = (high[k] - low[k]) / 2;
    }
  }
  return blocks;
}
