/**
 * The hero's body, built in code from rounded primitives (DESIGN §10): lofted torso sections,
 * tapered capsule limbs, a big round head with goggles, mitten gloves, boots and a long scarf.
 *
 * Every part is rigid and belongs to one bone. Parts that share a material are merged into one
 * skinned mesh with single-bone (rigid) skinning, so the whole hero is one draw call for the suit
 * and one for the trim that glows at night. Vertices are stored in their bone's own frame and the
 * skeleton's bone inverses are identities: a bone's matrix places its parts directly, and there is
 * no bind pose to keep in sync.
 *
 * The suit is an original design: coral and teal with charcoal gloves and boot soles, a golden
 * scarf, big goggles, and glove cuffs in the hand colours of the HUD (left cyan, right magenta), so
 * the hand that fires a line is the hand the player sees light up.
 */
import * as THREE from 'three';
import { createLitMaterial } from '../render/litMaterial';
import { DIM, J, JOINT_COUNT, SCARF_LINKS } from './rig';

/** Suit colours (sRGB). */
export const HERO_COLORS = {
  coral: 0xff6a55,
  coralDeep: 0xe2513f,
  teal: 0x13a89c,
  tealDeep: 0x0c7f78,
  charcoal: 0x272c38,
  cream: 0xfff3dc,
  scarf: 0xffc23a,
  scarfStripe: 0xff6a55,
  lens: 0xc8fbff,
  /** The hand colours (DESIGN §12.2, §7: they differ in shape on the HUD as well). */
  left: 0x22d3ee,
  right: 0xff3fa4,
  /** What the trim glows at night. */
  glow: 0x9ffcf0,
} as const;

/** Bone index of scarf point k (0 at the knot, SCARF_LINKS at the tip). */
export const SCARF_BONE0 = JOINT_COUNT;
export const BONE_COUNT = JOINT_COUNT + SCARF_LINKS + 1;

type ColorFn = (p: THREE.Vector3, out: THREE.Color) => void;

const tmpP = new THREE.Vector3();
const tmpN = new THREE.Vector3();
const tmpC = new THREE.Color();

/** Accumulates rigid parts into one skinned geometry. */
export class PartBuilder {
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];
  private readonly col: number[] = [];
  private readonly bone: number[] = [];
  private readonly idx: number[] = [];

  /** Add `g` (in the bone's frame after `matrix`) to bone `boneIndex`, coloured by `color`. */
  add(g: THREE.BufferGeometry, boneIndex: number, color: THREE.ColorRepresentation | ColorFn, matrix?: THREE.Matrix4): this {
    const geo = g;
    if (matrix) geo.applyMatrix4(matrix);
    if (!geo.getAttribute('normal')) geo.computeVertexNormals();
    const p = geo.getAttribute('position');
    const n = geo.getAttribute('normal');
    const base = this.pos.length / 3;
    const fixed = typeof color === 'function' ? null : new THREE.Color(color);
    for (let i = 0; i < p.count; i++) {
      tmpP.fromBufferAttribute(p, i);
      tmpN.fromBufferAttribute(n, i);
      this.pos.push(tmpP.x, tmpP.y, tmpP.z);
      this.nrm.push(tmpN.x, tmpN.y, tmpN.z);
      if (fixed) tmpC.copy(fixed);
      else (color as ColorFn)(tmpP, tmpC);
      this.col.push(tmpC.r, tmpC.g, tmpC.b);
      this.bone.push(boneIndex);
    }
    if (geo.index) for (let i = 0; i < geo.index.count; i++) this.idx.push(base + geo.index.getX(i));
    else for (let i = 0; i < p.count; i++) this.idx.push(base + i);
    g.dispose();
    return this;
  }

  /** Add a geometry whose vertices belong to different bones (the scarf), with per-vertex colours. */
  addMultiBone(g: THREE.BufferGeometry, bones: number[], colors: number[]): this {
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const base = this.pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.nrm.push(n.getX(i), n.getY(i), n.getZ(i));
      this.col.push(colors[i * 3], colors[i * 3 + 1], colors[i * 3 + 2]);
      this.bone.push(bones[i]);
    }
    const index = g.index!;
    for (let i = 0; i < index.count; i++) this.idx.push(base + index.getX(i));
    g.dispose();
    return this;
  }

  get vertexCount(): number {
    return this.pos.length / 3;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    const n = this.pos.length / 3;
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    const si = new Uint16Array(n * 4);
    const sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      si[i * 4] = this.bone[i];
      sw[i * 4] = 1;
    }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    // Bounds are meaningless for bone-space vertices; the meshes are never frustum-culled.
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    return g;
  }
}

// ---------------------------------------------------------------------------------------------
// Primitives

export interface Ring {
  y: number;
  rx: number;
  rz: number;
  cx?: number;
  cz?: number;
}

/**
 * A closed loft along +Y through superellipse rings (exponent `p`: 2 is an ellipse, higher is
 * boxier), capped at both ends. The sculpted torso, pelvis and boots are lofts.
 */
export function loft(rings: Ring[], segments = 24, p = 2): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const e = 2 / p;
  for (const r of rings) {
    for (let s = 0; s < segments; s++) {
      const a = (s / segments) * Math.PI * 2;
      const c = Math.cos(a);
      const sn = Math.sin(a);
      const x = Math.sign(c) * Math.abs(c) ** e;
      const z = Math.sign(sn) * Math.abs(sn) ** e;
      pos.push((r.cx ?? 0) + r.rx * x, r.y, (r.cz ?? 0) + r.rz * z);
    }
  }
  for (let i = 0; i + 1 < rings.length; i++) {
    for (let s = 0; s < segments; s++) {
      const a = i * segments + s;
      const b = i * segments + ((s + 1) % segments);
      const c = a + segments;
      const d = b + segments;
      idx.push(a, c, b, b, c, d);
    }
  }
  const first = rings[0];
  const last = rings[rings.length - 1];
  const bottom = pos.length / 3;
  pos.push(first.cx ?? 0, first.y, first.cz ?? 0);
  const top = bottom + 1;
  pos.push(last.cx ?? 0, last.y, last.cz ?? 0);
  const lastRing = (rings.length - 1) * segments;
  for (let s = 0; s < segments; s++) {
    idx.push(bottom, s, (s + 1) % segments);
    idx.push(top, lastRing + ((s + 1) % segments), lastRing + s);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * A tapered capsule hanging down −Y from the origin: radius r0 at the top, r1 at y = −length,
 * rounded ends. Limbs are these.
 */
export function taperedCapsule(r0: number, r1: number, length: number, radial = 16, cap = 6): THREE.BufferGeometry {
  // The side is tangent to both end spheres: a cone-sphere. sinφ = (r0 − r1) / length.
  const sinPhi = Math.max(-0.95, Math.min(0.95, (r0 - r1) / length));
  const phi = Math.asin(sinPhi);
  const pts: THREE.Vector2[] = [];
  // Bottom cap: from the bottom pole up to the tangent latitude.
  for (let i = 0; i <= cap; i++) {
    const a = -Math.PI / 2 + ((Math.PI / 2 + phi) * i) / cap;
    pts.push(new THREE.Vector2(Math.max(1e-4, r1 * Math.cos(a)), -length + r1 * Math.sin(a)));
  }
  // Top cap: from the tangent latitude to the top pole.
  for (let i = 0; i <= cap; i++) {
    const a = phi + ((Math.PI / 2 - phi) * i) / cap;
    pts.push(new THREE.Vector2(Math.max(1e-4, r0 * Math.cos(a)), r0 * Math.sin(a)));
  }
  pts[0].x = 0;
  pts[pts.length - 1].x = 0;
  const g = new THREE.LatheGeometry(pts, radial);
  return toIndexedSmooth(g);
}

/** A tapered capsule between two points (bone frame). */
export function capsuleBetween(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, radial = 12, cap = 4): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = taperedCapsule(r0, r1, len, radial, cap);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), b.clone().sub(a).normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(a, q, new THREE.Vector3(1, 1, 1)));
  return g;
}

export function ellipsoid(rx: number, ry: number, rz: number, w = 20, h = 14): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, w, h);
  g.scale(rx, ry, rz);
  return toIndexedSmooth(g);
}

/** Merge coincident vertices (lathe and sphere seams) and recompute smooth normals. */
function toIndexedSmooth(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const map = new Map<string, number>();
  const out: number[] = [];
  const remap: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const k = `${Math.round(pos.getX(i) * 1e5)},${Math.round(pos.getY(i) * 1e5)},${Math.round(pos.getZ(i) * 1e5)}`;
    let j = map.get(k);
    if (j === undefined) {
      j = out.length / 3;
      map.set(k, j);
      out.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    }
    remap.push(j);
  }
  const idx: number[] = [];
  const src = g.index;
  const n = src ? src.count : pos.count;
  for (let i = 0; i < n; i += 3) {
    const a = remap[src ? src.getX(i) : i];
    const b = remap[src ? src.getX(i + 1) : i + 1];
    const c = remap[src ? src.getX(i + 2) : i + 2];
    if (a !== b && b !== c && a !== c) idx.push(a, b, c);
  }
  g.dispose();
  const r = new THREE.BufferGeometry();
  r.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  r.setIndex(idx);
  r.computeVertexNormals();
  return r;
}

function m4(x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(s, s, s));
}

function c(hex: number): THREE.Color {
  return new THREE.Color(hex);
}

// ---------------------------------------------------------------------------------------------
// The hero

export interface HeroGeometry {
  suit: THREE.BufferGeometry;
  trim: THREE.BufferGeometry;
}

/** Build the suit and trim geometries, in bone frames. */
export function buildHeroGeometry(): HeroGeometry {
  const suit = new PartBuilder();
  const trim = new PartBuilder();
  const K = HERO_COLORS;
  const coral = c(K.coral);
  const teal = c(K.teal);
  const charcoal = c(K.charcoal);

  // --- Pelvis: charcoal trunks with a teal belt, so the legs read as starting at the hips.
  suit.add(
    loft(
      [
        { y: -0.13, rx: 0.02, rz: 0.02, cz: -0.005 },
        { y: -0.115, rx: 0.1, rz: 0.075, cz: -0.005 },
        { y: -0.075, rx: 0.154, rz: 0.107, cz: -0.012 },
        { y: -0.02, rx: 0.166, rz: 0.114, cz: -0.016 },
        { y: 0.04, rx: 0.158, rz: 0.108, cz: -0.014 },
        { y: 0.1, rx: 0.144, rz: 0.102, cz: -0.012 },
        { y: 0.12, rx: 0.08, rz: 0.06, cz: -0.012 },
      ],
      24,
      2.4,
    ),
    J.pelvis,
    charcoal,
  );
  suit.add(
    loft(
      [
        { y: 0.035, rx: 0.165, rz: 0.115, cz: -0.014 },
        { y: 0.078, rx: 0.157, rz: 0.11, cz: -0.013 },
      ],
      24,
      2.4,
    ),
    J.pelvis,
    teal,
  );
  trim.add(new THREE.BoxGeometry(0.066, 0.046, 0.022), J.pelvis, K.cream, m4(0, 0.057, 0.097));

  // --- Abdomen.
  suit.add(
    loft(
      [
        { y: -0.08, rx: 0.136, rz: 0.097, cz: -0.004 },
        { y: 0.0, rx: 0.14, rz: 0.1, cz: 0 },
        { y: 0.07, rx: 0.143, rz: 0.102, cz: 0.004 },
        { y: 0.12, rx: 0.14, rz: 0.1, cz: 0.005 },
        { y: 0.15, rx: 0.12, rz: 0.085, cz: 0.005 },
      ],
      24,
      2.4,
    ),
    J.spine1,
    coral,
  );

  // --- Chest: a V-shaped sculpted torso.
  suit.add(
    loft(
      [
        { y: -0.12, rx: 0.12, rz: 0.085, cz: 0.002 },
        { y: -0.09, rx: 0.15, rz: 0.106, cz: 0.004 },
        { y: 0.0, rx: 0.162, rz: 0.116, cz: 0.012 },
        { y: 0.08, rx: 0.185, rz: 0.123, cz: 0.016 },
        { y: 0.14, rx: 0.198, rz: 0.119, cz: 0.01 },
        { y: 0.185, rx: 0.188, rz: 0.109, cz: 0.0 },
        { y: 0.215, rx: 0.148, rz: 0.09, cz: -0.006 },
        { y: 0.235, rx: 0.075, rz: 0.058, cz: -0.012 },
        { y: 0.242, rx: 0.02, rz: 0.02, cz: -0.012 },
      ],
      28,
      2.6,
    ),
    J.spine2,
    coral,
  );
  // Chest emblem: a chevron, glowing trim at night.
  trim.add(chevron(), J.spine2, K.cream, m4(0, 0.075, 0.128, -0.12, 0, 0));

  // --- Scarf knot round the neck (on the chest bone, so it stays put when the head turns).
  suit.add(new THREE.TorusGeometry(0.078, 0.034, 10, 24), J.spine2, K.scarf, m4(0, 0.225, -0.005, Math.PI / 2 + 0.25, 0, 0));
  suit.add(ellipsoid(0.05, 0.045, 0.03, 12, 8), J.spine2, K.scarf, m4(0, 0.21, -0.09, 0.3, 0, 0));

  // --- Neck and head.
  suit.add(capsuleBetween(new THREE.Vector3(0, -0.02, 0), new THREE.Vector3(0, 0.11, 0.01), 0.05, 0.05, 12, 3), J.neck, coral);
  const headC = new THREE.Vector3(0, 0.118, 0.016);
  suit.add(ellipsoid(0.128, 0.138, 0.13, 28, 20), J.head, (p, out) => {
    // A darker coral lower face reads as a mask without needing a face.
    out.setHex(p.y < 0.07 && p.z > 0.05 ? K.coralDeep : K.coral);
  }, m4(headC.x, headC.y, headC.z));
  // Goggles: a charcoal strap, rims, and big pale lenses (the lenses glow at night).
  suit.add(new THREE.TorusGeometry(0.131, 0.016, 8, 32), J.head, charcoal, m4(0, 0.13, 0.014, Math.PI / 2 - 0.08, 0, 0));
  for (const sx of [1, -1]) {
    const lens = new THREE.Vector3(0.052 * sx, 0.138, 0.128);
    const yaw = 0.36 * sx;
    suit.add(new THREE.TorusGeometry(0.047, 0.013, 8, 20), J.head, charcoal, m4(lens.x, lens.y, lens.z, -0.06, yaw, 0));
    trim.add(ellipsoid(0.044, 0.044, 0.02, 16, 10), J.head, K.lens, m4(lens.x + 0.004 * sx, lens.y, lens.z + 0.006, -0.06, yaw, 0));
    // Teal ear discs where the strap meets the head.
    suit.add(new THREE.CylinderGeometry(0.034, 0.034, 0.02, 14), J.head, teal, m4(0.128 * sx, 0.125, 0.0, 0, 0, Math.PI / 2));
  }
  // A small crest gives the head a front and a back from any angle.
  suit.add(ellipsoid(0.022, 0.05, 0.075, 10, 8), J.head, teal, m4(0, 0.245, -0.01, -0.35, 0, 0));

  // --- Arms: teal upper arms with round shoulder caps, coral forearms, and mittens in the hand
  // colours (left cyan, right magenta), so the hand that fires a line is the one that lights up.
  for (const side of [1, -1] as const) {
    const sh = side > 0 ? J.shoulderL : J.shoulderR;
    const el = side > 0 ? J.elbowL : J.elbowR;
    const wr = side > 0 ? J.wristL : J.wristR;
    const glove = side > 0 ? K.left : K.right;
    suit.add(ellipsoid(0.078, 0.074, 0.078, 16, 12), sh, teal, m4(0.008 * side, -0.004, 0));
    suit.add(taperedCapsule(0.064, 0.053, DIM.upperArm, 14, 5), sh, teal);
    suit.add(ellipsoid(0.055, 0.055, 0.055, 12, 8), el, coral);
    suit.add(taperedCapsule(0.054, 0.045, DIM.forearm - 0.01, 14, 5), el, coral);
    suit.add(new THREE.TorusGeometry(0.047, 0.016, 8, 16), wr, charcoal, m4(0, 0.006, 0, Math.PI / 2, 0, 0));
    // Mitten: palm toward the body's midline, thumb forward.
    suit.add(ellipsoid(0.034, 0.064, 0.052, 12, 10), wr, glove, m4(0, -0.06, 0.0));
    suit.add(capsuleBetween(new THREE.Vector3(-0.004 * side, -0.026, 0.034), new THREE.Vector3(-0.012 * side, -0.064, 0.064), 0.019, 0.017, 8, 3), wr, glove);
  }

  // --- Legs: teal thighs and shins, coral boots with charcoal soles.
  for (const side of [1, -1] as const) {
    const hip = side > 0 ? J.hipL : J.hipR;
    const knee = side > 0 ? J.kneeL : J.kneeR;
    const ankle = side > 0 ? J.ankleL : J.ankleR;
    suit.add(taperedCapsule(0.097, 0.07, DIM.thigh, 16, 5), hip, teal);
    suit.add(ellipsoid(0.07, 0.07, 0.072, 12, 8), knee, teal);
    suit.add(taperedCapsule(0.068, 0.054, DIM.shin - 0.1, 14, 5), knee, teal);
    // Boot shaft from mid-shin to the ankle, then the boot itself.
    suit.add(capsuleBetween(new THREE.Vector3(0, -0.24, 0.0), new THREE.Vector3(0, -DIM.shin + 0.005, 0), 0.064, 0.06, 14, 4), knee, coral);
    suit.add(new THREE.TorusGeometry(0.065, 0.013, 8, 18), knee, K.cream, m4(0, -0.235, 0, Math.PI / 2, 0, 0));
    suit.add(boot(), ankle, (p, out) => out.setHex(p.y < -0.062 ? K.charcoal : K.coral));
  }

  // --- Scarf tail: a ribbon skinned to the scarf bones, one cross-section per bone.
  addScarfTail(suit);

  return { suit: suit.build(), trim: trim.build() };
}

function chevron(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.07, 0.035);
  s.lineTo(0, -0.03);
  s.lineTo(0.07, 0.035);
  s.lineTo(0.07, 0.0);
  s.lineTo(0, -0.065);
  s.lineTo(-0.07, 0.0);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2 });
  g.deleteAttribute('uv');
  return g;
}

/** A rounded boot, ankle at the origin, sole at y = −ankleHeight, toe forward along +Z. */
function boot(): THREE.BufferGeometry {
  const sole = -DIM.ankleHeight;
  // Rings along the foot (built along +Y, then turned so +Y becomes +Z).
  const rings: Ring[] = [
    { y: -0.075, rx: 0.02, rz: 0.02, cz: sole + 0.04 },
    { y: -0.062, rx: 0.046, rz: 0.042, cz: sole + 0.045 },
    { y: -0.035, rx: 0.056, rz: 0.06, cz: sole + 0.058 },
    { y: 0.02, rx: 0.06, rz: 0.06, cz: sole + 0.058 },
    { y: 0.08, rx: 0.06, rz: 0.048, cz: sole + 0.046 },
    { y: 0.14, rx: 0.056, rz: 0.038, cz: sole + 0.036 },
    { y: 0.185, rx: 0.044, rz: 0.03, cz: sole + 0.03 },
    { y: 0.205, rx: 0.02, rz: 0.018, cz: sole + 0.026 },
  ];
  const g = loft(rings, 20, 2.6);
  // The loft runs along +Y with its height in z: swap them so the foot runs along +Z, height up +Y.
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    pos.setXYZ(i, x, z, y);
  }
  // Swapping two axes mirrors the mesh: flip the winding back.
  const index = g.index!;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, a);
  }
  g.computeVertexNormals();
  return g;
}

/** Width of the scarf at point k (m). */
export function scarfWidth(k: number): number {
  return 0.17 - 0.04 * (k / SCARF_LINKS);
}

function addScarfTail(builder: PartBuilder): void {
  // Each bone's frame: +X across the scarf, +Y back toward the knot, +Z the face normal. A thin
  // closed cross-section (two faces and two edges) so it reads from both sides with back faces
  // culled.
  const t = 0.012;
  const pos: number[] = [];
  const bones: number[] = [];
  const cols: number[] = [];
  const idx: number[] = [];
  const profile: [number, number][] = [
    [-0.5, 0],
    [-0.35, t],
    [0.35, t],
    [0.5, 0],
    [0.35, -t],
    [-0.35, -t],
  ];
  const P = profile.length;
  const stripe = new THREE.Color(HERO_COLORS.scarfStripe);
  const base = new THREE.Color(HERO_COLORS.scarf);
  for (let k = 0; k <= SCARF_LINKS; k++) {
    const w = scarfWidth(k);
    const isStripe = k === SCARF_LINKS - 2 || k === SCARF_LINKS - 1;
    for (const [u, v] of profile) {
      pos.push(u * w, 0, v);
      bones.push(SCARF_BONE0 + k);
      const cc = isStripe ? stripe : base;
      cols.push(cc.r, cc.g, cc.b);
    }
  }
  for (let k = 0; k < SCARF_LINKS; k++) {
    for (let s = 0; s < P; s++) {
      const a = k * P + s;
      const b = k * P + ((s + 1) % P);
      const c2 = a + P;
      const d = b + P;
      idx.push(a, b, c2, b, d, c2);
    }
  }
  // Close the tip.
  const tip = SCARF_LINKS * P;
  idx.push(tip, tip + 2, tip + 1, tip, tip + 3, tip + 2, tip, tip + 4, tip + 3, tip, tip + 5, tip + 4);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  builder.addMultiBone(g, bones, cols);
}

// ---------------------------------------------------------------------------------------------
// Meshes

export interface HeroMeshes {
  suit: THREE.SkinnedMesh;
  trim: THREE.SkinnedMesh;
  skeleton: THREE.Skeleton;
  bones: THREE.Bone[];
  trimMaterial: THREE.Material;
}

/**
 * The hero's two skinned meshes and the flat list of bones they share. The bones are plain
 * children of `parent`, each placed directly in the parent's frame by the pose solver.
 */
export function buildHeroMeshes(parent: THREE.Object3D): HeroMeshes {
  const geo = buildHeroGeometry();
  const bones: THREE.Bone[] = [];
  for (let i = 0; i < BONE_COUNT; i++) {
    const b = new THREE.Bone();
    b.name = i < JOINT_COUNT ? `hero-${i}` : `hero-scarf-${i - JOINT_COUNT}`;
    parent.add(b);
    bones.push(b);
  }
  const inverses = bones.map(() => new THREE.Matrix4());
  const skeleton = new THREE.Skeleton(bones, inverses);
  const suitMaterial = createLitMaterial({ name: 'hero-suit', vertexColors: true });
  const trimMaterial = createLitMaterial({ name: 'hero-trim', vertexColors: true, emissive: HERO_COLORS.glow, emissiveIntensity: 0 });
  const suit = new THREE.SkinnedMesh(geo.suit, suitMaterial);
  const trim = new THREE.SkinnedMesh(geo.trim, trimMaterial);
  for (const m of [suit, trim]) {
    m.name = m === suit ? 'hero-suit' : 'hero-trim';
    m.frustumCulled = false;
    // The trim (lenses, chevron, buckle) lies on the suit's surface: its shadow would add a draw
    // call to every shadow pass and nothing to the shadow.
    m.castShadow = m === suit;
    m.bind(skeleton, new THREE.Matrix4());
    parent.add(m);
  }
  return { suit, trim, skeleton, bones, trimMaterial };
}
