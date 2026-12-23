/**
 * The carpenters' kit: boxes, rods, turned parts and lettering, put together into one mesh that hangs
 * on a skeleton of its own. The pieces take the same material as the car (KIND, hero/mesh.ts), so a
 * whole set full of things is one draw call, and anything that has to swing or topple is a bone.
 *
 * (Bones 0–37 and 58–105 only: the car's shader takes the others for gloves.)
 */
import * as THREE from 'three';
import { HeroMesh, KIND, type Look, type LookAt, type Profile, placed } from '../character/hero/mesh';
import { smoothStroke, textStrokes } from '../character/hero/strokes';

export type P3 = readonly [number, number, number];
const V = (p: P3): THREE.Vector3 => new THREE.Vector3(p[0], p[1], p[2]);

/** Things a workshop is made of. */
export const STUFF = {
  steel: { color: 0xc9ced4, gloss: 0.72, metal: 1 },
  black: { color: 0x17181c, gloss: 0.42, metal: 0 },
  matt: { color: 0x0e0f12, gloss: 0.08, metal: 0 },
  rubber: { color: 0x141519, gloss: 0.22, metal: 0 },
  timber: { color: 0xb98a55, gloss: 0.16, metal: 0 },
  ply: { color: 0xcaa06a, gloss: 0.12, metal: 0 },
  white: { color: 0xf1ede2, gloss: 0.3, metal: 0 },
  brass: { color: 0xe0ad4c, gloss: 0.7, metal: 1 },
} satisfies Record<string, Look>;

/** The glowing cloth of one of the studio's lamps (light.ts): it shows what that lamp is doing. */
export const glowOf = (lamp: number): Look => ({ kind: KIND.light, color: 0xffffff, gloss: 1, param: 240 + lamp });
/** A light with nothing behind it: a sign, a pilot lamp. */
export const glow = (color: number, much = 1): Look => ({ kind: KIND.light, color, gloss: much, param: 255 });

export class Kit {
  readonly m = new HeroMesh();
  /** The bone the next pieces hang on, and where their prop stands in its frame. */
  bone = 0;
  private readonly stand = new THREE.Matrix4();
  private readonly tmp = new THREE.Matrix4();

  /** The pieces from here on belong to a thing that stands there, turned by `ry`. */
  at(bone: number, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0, k = 1): this {
    this.bone = bone;
    this.stand.copy(placed(x, y, z, rx, ry, rz, k));
    return this;
  }

  /** Where something is in the bone's frame, given where it is on the prop. */
  placedAt(m: THREE.Matrix4): THREE.Matrix4 {
    return this.stand.clone().multiply(m);
  }

  private place(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 {
    return this.tmp.copy(this.stand).multiply(placed(x, y, z, rx, ry, rz));
  }

  /** A block by its size and its middle. */
  box(w: number, h: number, d: number, x: number, y: number, z: number, look: Look | LookAt, rx = 0, ry = 0, rz = 0): this {
    this.m.stock(new THREE.BoxGeometry(w, h, d), this.bone, look, this.place(x, y, z, rx, ry, rz));
    return this;
  }

  /** A pole from here to there. */
  rod(a: P3, b: P3, r: number, look: Look | LookAt, sides = 8, r2 = r): this {
    this.m.tube([V(a), V(b)], [r, r2], sides, this.bone, look, { matrix: this.tmp.copy(this.stand) });
    return this;
  }

  tube(points: readonly P3[], r: number | readonly number[], look: Look | LookAt, sides = 6, o: { closed?: boolean; caps?: boolean; flatten?: number } = {}): this {
    this.m.tube(points.map(V), r, sides, this.bone, look, { ...o, matrix: this.tmp.copy(this.stand) });
    return this;
  }

  /** A cable that hangs or lies in curves through these points. */
  cable(points: readonly P3[], r: number, look: Look, steps = 6): this {
    const curve = new THREE.CatmullRomCurve3(points.map(V));
    this.m.tube(curve.getPoints((points.length - 1) * steps), r, 5, this.bone, look, { matrix: this.tmp.copy(this.stand), caps: false });
    return this;
  }

  /** Something turned on a lathe, its axis up (before it is tipped). */
  turned(profile: Profile, x: number, y: number, z: number, look: Look | LookAt, segments = 18, rx = 0, ry = 0, rz = 0): this {
    this.m.lathe(profile, segments, this.bone, look, this.place(x, y, z, rx, ry, rz));
    return this;
  }

  /** A flat card, seen from +z. `both` sides if asked. */
  card(w: number, h: number, x: number, y: number, z: number, look: Look | LookAt, rx = 0, ry = 0, rz = 0, both = false): this {
    this.m.sheet((u, v, o) => o.set((u - 0.5) * w, (v - 0.5) * h, 0), 1, 1, this.bone, look, { both, matrix: this.place(x, y, z, rx, ry, rz) });
    return this;
  }

  /** A shape cut out of a board: an outline (counterclockwise, seen from +z), `d` thick. */
  cut(outline: readonly (readonly [number, number])[], d: number, x: number, y: number, z: number, face: Look | LookAt, edge: Look, rx = 0, ry = 0, rz = 0): this {
    const shape = new THREE.Shape(outline.map(([px, py]) => new THREE.Vector2(px, py)));
    const at = this.place(x, y, z, rx, ry, rz).clone();
    const front = new THREE.ShapeGeometry(shape);
    this.m.stock(front.clone(), this.bone, face, at.clone().multiply(placed(0, 0, d / 2)));
    this.m.stock(front, this.bone, edge, at.clone().multiply(placed(0, 0, -d / 2, 0, 0, 0, 1, 1, -1)));
    const p: number[] = [];
    const n: number[] = [];
    const idx: number[] = [];
    outline.forEach(([ax, ay], i) => {
      const [bx, by] = outline[(i + 1) % outline.length];
      const l = Math.hypot(bx - ax, by - ay) || 1;
      const k = p.length / 3;
      p.push(ax, ay, -d / 2, bx, by, -d / 2, bx, by, d / 2, ax, ay, d / 2);
      for (let c = 0; c < 4; c++) n.push((by - ay) / l, -(bx - ax) / l, 0);
      idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    });
    this.m.add(p, n, idx, null, this.bone, edge, at);
    return this;
  }

  /** Lettering, painted on something that faces +z (or bent out of glass tube: `tube`). */
  text(text: string, height: number, pen: number, x: number, y: number, z: number, look: Look, rx = 0, ry = 0, rz = 0, o: { align?: 'centre' | 'left'; tube?: boolean } = {}): this {
    const at = this.place(x, y, z, rx, ry, rz).clone();
    const p: number[] = [];
    const n: number[] = [];
    const idx: number[] = [];
    const r = pen / 2;
    for (const s of textStrokes(text, height, o.align ?? 'centre')) {
      if (o.tube) {
        const pts = smoothStroke(s, 2).map(([px, py]) => new THREE.Vector3(px, py, 0));
        if (pts.length > 1) this.m.tube(pts, r, 7, this.bone, look, { matrix: at });
        continue;
      }
      // A round pen, flat on the board: a strip for each stretch, a dot at each corner.
      s.forEach(([ax, ay], i) => {
        const c = p.length / 3;
        for (let q = 0; q < 8; q++) p.push(ax + r * Math.cos((q / 4) * Math.PI), ay + r * Math.sin((q / 4) * Math.PI), 0), n.push(0, 0, 1);
        for (let q = 1; q < 7; q++) idx.push(c, c + q, c + q + 1);
        if (i + 1 >= s.length) return;
        const [bx, by] = s[i + 1];
        const l = Math.hypot(bx - ax, by - ay) || 1;
        const nx = (-(by - ay) / l) * r;
        const ny = ((bx - ax) / l) * r;
        const e = p.length / 3;
        p.push(ax - nx, ay - ny, 0, bx - nx, by - ny, 0, bx + nx, by + ny, 0, ax + nx, ay + ny, 0);
        for (let q = 0; q < 4; q++) n.push(0, 0, 1);
        idx.push(e, e + 1, e + 2, e, e + 2, e + 3);
      });
    }
    if (p.length) this.m.add(p, n, idx, null, this.bone, look, at);
    return this;
  }

  build(name: string): THREE.BufferGeometry {
    return this.m.build(name);
  }
}
