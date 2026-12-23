/**
 * What the city's small standing things draw into the two squares of the shadow map round the hero (shadows.ts).
 *
 * The picture is drawn in pieces as big as a street: there a draw call costs more than the triangles that turn out to
 * lie outside it. The squares are small, and such pieces are wasted on them: on the start roof the sharp one was sent a
 * quarter of a million triangles, of which five thousand lay in it, and the two together had more of them than the
 * picture. So for them the city is taken apart further. Of the dressing the sharp square gets the blocks that stand in
 * its column of light (world/dressing/blocks.ts); of the lamp posts and the trees each square gets those that do, in
 * one draw. The wide square, whose texels are as big as a hand, does without what is no bigger than a chair, and its
 * lamp posts and trees are the plain ones.
 *
 * What has been chosen is kept until the column has moved by a few metres.
 */
import * as THREE from 'three';
import { SHARP_LAYER, WIDE_LAYER } from '../vendor/tinyplanet/render/SunShadow';
import { BLOCK_STRIDE, axesAt } from '../world/dressing/blocks';

/** How far a column may move across the light before what stands in it is chosen again, m. */
const SLACK = 3;
/** How far up the light the squares look (shadows.ts `REACH`), m: a light that has turned has moved the column's far end the most. */
const FAR = 700;
/** Triangles between two blocks that are cheaper to draw along than to leave out with a draw of their own. */
const GAP = 400;

/** One of the squares. */
export type Square = 0 | 1;
const LAYER = [SHARP_LAYER, WIDE_LAYER] as const;

/** The column of light a square looks down, in the frame of what stands in it. */
export class Column {
  /** Its middle, where the hero is. */
  readonly at = new THREE.Vector3();
  readonly right = new THREE.Vector3();
  readonly up = new THREE.Vector3();
  /** Towards the light. */
  readonly light = new THREE.Vector3();
  /** Half its width. */
  half = 0;

  /** `back`: from the camera to the middle, in the camera's units. `into`: from its world to the frame wanted. */
  aim(camera: THREE.OrthographicCamera, back: number, into: THREE.Matrix4): this {
    const e = camera.matrixWorld.elements, scale = into.getMaxScaleOnAxis();
    this.light.set(e[8], e[9], e[10]).normalize();
    this.at.set(e[12], e[13], e[14]).addScaledVector(this.light, -back).applyMatrix4(into);
    this.light.transformDirection(into);
    this.right.set(e[0], e[1], e[2]).transformDirection(into);
    this.up.set(e[4], e[5], e[6]).transformDirection(into);
    this.half = camera.right * scale;
    return this;
  }

  /** Whether something round this point stands in it, or just outside. It is `r` big, or `across` this way, `along` that and `r` down the light. */
  holds(x: number, y: number, z: number, r: number, across = r, along = r): boolean {
    const { at, right, up, light } = this, wide = this.half + 2 * SLACK;
    x -= at.x;
    y -= at.y;
    z -= at.z;
    if (Math.abs(x * right.x + y * right.y + z * right.z) > wide + across || Math.abs(x * up.x + y * up.y + z * up.z) > wide + along) return false;
    const towards = x * light.x + y * light.y + z * light.z;
    return towards < FAR + r && towards > -2 * this.half - r;
  }

  /** Whether what was chosen for `was` will do for this one. */
  isNear(was: Column): boolean {
    const dx = this.at.x - was.at.x, dy = this.at.y - was.at.y, dz = this.at.z - was.at.z;
    return this.half === was.half && dx * dx + dy * dy + dz * dz < SLACK * SLACK && this.light.distanceToSquared(was.light) < (SLACK / FAR) ** 2;
  }

  copy(c: Column): void {
    this.at.copy(c.at);
    this.right.copy(c.right);
    this.up.copy(c.up);
    this.light.copy(c.light);
    this.half = c.half;
  }
}

/** Many of one thing, each where it stands. */
export interface Standing {
  name: string;
  /** Sixteen numbers each: where it stands. */
  matrices: Float32Array;
  /** The ball round each: x, y, z, radius. */
  balls: Float32Array;
  /** What throws the shadow in each of the squares. */
  geometry: readonly [THREE.BufferGeometry, THREE.BufferGeometry];
  material: THREE.Material;
}

/** Those of them that stand in a square's column. */
class Few {
  readonly mesh: THREE.InstancedMesh;

  constructor(private readonly of: Standing, square: Square) {
    this.mesh = new THREE.InstancedMesh(of.geometry[square], of.material, of.balls.length / 4);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    hidden(this.mesh, `${of.name}-shade-${square ? 'wide' : 'sharp'}`, square);
    // They are chosen by where they stand already.
    this.mesh.frustumCulled = false;
  }

  choose(c: Column): void {
    const { balls, matrices } = this.of, a = this.mesh.instanceMatrix, to = a.array as Float32Array;
    let n = 0;
    for (let i = 0; i < balls.length; i += 4) {
      if (!c.holds(balls[i], balls[i + 1], balls[i + 2], balls[i + 3])) continue;
      for (let k = 0, p = i * 4, q = n * 16; k < 16; k++) to[q + k] = matrices[p + k];
      n++;
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (!n) return;
    a.clearUpdateRanges();
    a.addUpdateRange(0, n * 16);
    a.needsUpdate = true;
  }
}

/** The blocks of a piece that stand in the sharp square's column. */
class Corner {
  readonly mesh: THREE.Mesh;
  private any = false;
  private readonly hit: Uint8Array;
  private readonly axes: Float64Array;
  private readonly groups: { start: number; count: number; materialIndex: number }[] = [];

  constructor(readonly of: THREE.Mesh, private readonly blocks: Float32Array) {
    this.hit = new Uint8Array(blocks.length / BLOCK_STRIDE);
    this.axes = axesAt(of.position.x, of.position.y, of.position.z);
    this.mesh = new THREE.Mesh(sharing(of.geometry), [of.material as THREE.Material]);
    standLike(this.mesh, of);
    hidden(this.mesh, `${of.name}-shade-sharp`, 0);
    this.mesh.frustumCulled = false;
  }

  choose(c: Column): void {
    const { blocks, hit, of, axes: a } = this, o = of.position, s = of.geometry.boundingSphere!;
    this.any = false;
    if (c.holds(o.x + s.center.x, o.y + s.center.y, o.z + s.center.z, s.radius)) {
      // How much of each of the piece's axes lies across the column, one way and the other.
      const { right: q, up: p } = c;
      const q0 = Math.abs(q.x * a[0] + q.y * a[1] + q.z * a[2]), q1 = Math.abs(q.x * a[3] + q.y * a[4] + q.z * a[5]), q2 = Math.abs(q.x * a[6] + q.y * a[7] + q.z * a[8]);
      const p0 = Math.abs(p.x * a[0] + p.y * a[1] + p.z * a[2]), p1 = Math.abs(p.x * a[3] + p.y * a[4] + p.z * a[5]), p2 = Math.abs(p.x * a[6] + p.y * a[7] + p.z * a[8]);
      for (let i = 0, b = 0; b < hit.length; i += BLOCK_STRIDE, b++) {
        const h0 = blocks[i + 3], h1 = blocks[i + 4], h2 = blocks[i + 5];
        hit[b] = c.holds(o.x + blocks[i], o.y + blocks[i + 1], o.z + blocks[i + 2], h0 + h1 + h2, h0 * q0 + h1 * q1 + h2 * q2, h0 * p0 + h1 * p1 + h2 * p2) ? 1 : 0;
        if (hit[b]) this.any = true;
      }
    }
    if (!this.any) return;
    const g = this.mesh.geometry.groups;
    g.length = 0;
    let end = -Infinity;
    for (let part = 6; part < BLOCK_STRIDE; part += 2) {
      for (let i = part, b = 0; b < hit.length; i += BLOCK_STRIDE, b++) {
        const from = blocks[i], count = blocks[i + 1];
        if (!hit[b] || !count) continue;
        if (from - end <= GAP * 3) g[g.length - 1].count = from + count - g[g.length - 1].start;
        else {
          const one = (this.groups[g.length] ??= { start: 0, count: 0, materialIndex: 0 });
          one.start = from;
          one.count = count;
          g.push(one);
        }
        end = from + count;
      }
    }
  }

  /** What is not drawn throws no shadow. */
  show(): void {
    this.mesh.visible = this.any && this.of.visible;
  }
}

export class Shade {
  private readonly few: [Few[], Few[]] = [[], []];
  private readonly corners: Corner[] = [];
  /** Pieces without what is small, and the piece each is of. */
  private readonly rough: { mesh: THREE.Mesh; of: THREE.Mesh }[] = [];
  private readonly now = new Column();
  private readonly was: [Column, Column] = [new Column(), new Column()];
  private readonly into = new THREE.Matrix4();

  /** `frame`: what the matrices, the balls and the pieces are measured in (planet-local metres). */
  constructor(private readonly frame: THREE.Object3D) {}

  /** Take over the shadows of many of one thing round the hero. The meshes that throw them go into `group`. */
  stand(things: Standing, group: THREE.Object3D): void {
    if (!things.balls.length) return;
    for (const square of [0, 1] as const) {
      const few = new Few(things, square);
      this.few[square].push(few);
      group.add(few.mesh);
      this.was[square].half = 0;
    }
  }

  /** Take over the shadow of a piece whose index lies in `blocks`; the first `big` of it is what the wide square gets. */
  take(piece: THREE.Mesh, blocks: Float32Array, big: number, group: THREE.Object3D): void {
    piece.userData.castShadow = false;
    const corner = new Corner(piece, blocks);
    this.corners.push(corner);
    group.add(corner.mesh);
    if (big > 0) {
      const g = sharing(piece.geometry);
      g.setDrawRange(0, big);
      const mesh = standLike(new THREE.Mesh(g, piece.material), piece);
      hidden(mesh, `${piece.name}-shade-wide`, 1);
      this.rough.push({ mesh, of: piece });
      group.add(mesh);
    }
    this.was[0].half = 0;
  }

  /** What `camera` is about to draw into `square` (`SunShadows.choose`). */
  choose(square: Square, camera: THREE.OrthographicCamera, back: number): void {
    const now = this.now.aim(camera, back, this.into.copy(this.frame.matrixWorld).invert()), was = this.was[square];
    if (!now.isNear(was)) {
      was.copy(now);
      for (const f of this.few[square]) f.choose(now);
      if (!square) for (const c of this.corners) c.choose(now);
    }
    if (square) for (const r of this.rough) r.mesh.visible = r.of.visible;
    else for (const c of this.corners) c.show();
  }
}

/** The same shape on the GPU under another object: a shadow needs its corners, no more. */
function sharing(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', g.getAttribute('position'));
  out.setIndex(g.index);
  out.boundingSphere = g.boundingSphere;
  return out;
}

function standLike(mesh: THREE.Mesh, of: THREE.Mesh): THREE.Mesh {
  mesh.position.copy(of.position);
  mesh.quaternion.copy(of.quaternion);
  mesh.scale.copy(of.scale);
  mesh.updateMatrix();
  return mesh;
}

/** On no layer but the square's: neither the picture nor the planet's map draws it. */
function hidden(mesh: THREE.Mesh, name: string, square: Square): void {
  mesh.name = name;
  mesh.userData.castShadow = false;
  mesh.matrixAutoUpdate = false;
  mesh.layers.set(LAYER[square]);
}
