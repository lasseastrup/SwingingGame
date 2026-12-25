/**
 * The city's signs as the game talks to them (README.md): put a photograph on the screens, say how famous the car is,
 * ask where the billboards are, and take one down when somebody has gone through it.
 */
import * as THREE from 'three';
import type { Vec3 } from '../../contracts/world';
import { easel } from '../../render/canvases';
import type { QualityTier } from '../../render/quality';
import type { DressingUniforms } from '../dressing/material';
import { BOARD_ASPECT, drawBoard } from './board';

/** A flat panel standing in the city, planet-local metres. */
export interface Panel {
  /** Its place in the list it came from. */
  id: number;
  /** The middle of its face; which way the face looks; up along it; right as one reads it. Unit vectors. */
  position: Vec3;
  normal: Vec3;
  up: Vec3;
  right: Vec3;
  /** Size of the face, m. */
  width: number;
  height: number;
  /** Which advert it carries (jokes.ts ADVERTS; of a mural, MURALS), and how famous the car must be for that to change. */
  advert: number;
  fame: number;
}

/** Where a billboard's face is in its mesh: what `hide` flattens. */
export interface PanelSpan {
  mesh: number;
  from: number;
  to: number;
}

export interface SignsData {
  billboards: Panel[];
  spans: PanelSpan[];
  screens: Panel[];
  murals: Panel[];
}

/** Side of the signs' atlas per tier. */
export const ATLAS_SIZE: Record<QualityTier, number> = { low: 1024, medium: 2048, high: 2048, ultra: 4096 };
/** From here on there is a statue on the plinth: the seventh of the eight fame levels, `Legend` (contracts/meta.ts). */
const LEGEND = 0.87;
const BOARD_WIDTH: Record<QualityTier, number> = { low: 512, medium: 512, high: 1024, ultra: 1024 };

/** The plinth in the old town's biggest square, planet-local metres. */
export interface Plinth {
  /** The middle of its top; up from there; the way whoever stands on it looks. */
  position: Vec3;
  up: Vec3;
  front: Vec3;
}

export class CitySigns {
  /** Billboards on roofs: paper on a frame. Nothing collides with their faces (their legs do), so they can be flown through. */
  readonly billboards: readonly Panel[];
  /** Video screens on walls: solid. */
  readonly screens: readonly Panel[];
  /** Whole walls painted; four of the six become the car's, one by one. */
  readonly murals: readonly Panel[];
  /** Where the statue stands, or is to stand: `fame(0.87)` and more unveils it. The plinth is solid, the statue is not. */
  readonly plinth: Readonly<Plinth> | null;

  private readonly spans: readonly PanelSpan[];
  private readonly kept = new Map<number, Float32Array>();
  private image: HTMLCanvasElement | null = null;
  private headline = '';
  private level = 0;

  constructor(
    data: SignsData,
    private readonly meshes: readonly THREE.Mesh[],
    private readonly uniforms: DressingUniforms,
    private tier: QualityTier,
    private readonly statue: (Plinth & { before: THREE.Object3D; after: THREE.Object3D }) | null = null,
  ) {
    this.plinth = statue && { position: statue.position, up: statue.up, front: statue.front };
    this.billboards = data.billboards;
    this.screens = data.screens;
    this.murals = data.murals;
    this.spans = data.spans;
    this.unveil();
    this.redraw();
  }

  /**
   * Put a photograph on the video screens (every other slide), and on a third of the billboards, with its headline;
   * the news strips run the headline first. `null` takes it down again. The canvas is copied: the caller may reuse it.
   */
  photo(image: HTMLCanvasElement | null, headline: string): void {
    this.image = image;
    this.headline = headline;
    // Which billboards show it is in their paint, 0…1 (place.ts); 1 never does.
    this.uniforms.uPhoto.value = image ? 0.34 : 0;
    this.redraw();
    this.image = null;
  }

  /** How famous the car is, 0…1: adverts, posters and murals change over to it one by one, and a legend gets a statue. */
  fame(level01: number): void {
    const v = Math.max(0, Math.min(1, level01));
    const before = this.level;
    this.level = v;
    this.uniforms.uFame.value = v;
    this.unveil();
    // The news has other things to say too, once people talk.
    if ((before > 0.1) !== (v > 0.1) || (before > 0.35) !== (v > 0.35)) if (!this.uniforms.uPhoto.value) this.redraw();
  }

  private unveil(): void {
    if (!this.statue) return;
    this.statue.after.visible = this.level >= LEGEND;
    this.statue.before.visible = !this.statue.after.visible;
  }

  /** Take a billboard's face down (its frame stays). */
  hide(id: number): void {
    const s = this.spans[id];
    if (!s || this.kept.has(id)) return;
    const attribute = this.meshes[s.mesh].geometry.getAttribute('position') as THREE.BufferAttribute;
    const a = attribute.array as Float32Array;
    this.kept.set(id, a.slice(s.from * 3, s.to * 3));
    for (let i = s.from; i < s.to; i++) a.copyWithin(i * 3, s.from * 3, s.from * 3 + 3);
    this.upload(attribute, s);
  }

  /** Paste it up again. */
  show(id: number): void {
    const s = this.spans[id], was = this.kept.get(id);
    if (!s || !was) return;
    this.kept.delete(id);
    const attribute = this.meshes[s.mesh].geometry.getAttribute('position') as THREE.BufferAttribute;
    (attribute.array as Float32Array).set(was, s.from * 3);
    this.upload(attribute, s);
  }

  setQuality(tier: QualityTier): void {
    this.tier = tier;
  }

  dispose(): void {
    this.uniforms.uBoard.value.dispose();
  }

  private upload(attribute: THREE.BufferAttribute, s: PanelSpan): void {
    attribute.addUpdateRange(s.from * 3, (s.to - s.from) * 3);
    attribute.needsUpdate = true;
  }

  private redraw(): void {
    if (typeof document === 'undefined') return;
    const w = BOARD_WIDTH[this.tier];
    const c = easel(w, Math.round(w * BOARD_ASPECT));
    drawBoard(c, w, this.image, this.image?.width ?? 1, this.image?.height ?? 1, this.headline, this.level);
    // Kept as numbers: should the graphics card want it again there is nobody to ask for the photograph
    // (render/canvases.ts).
    const picture = c.getImageData(0, 0, w, c.canvas.height);
    c.canvas.width = c.canvas.height = 0;
    const u = this.uniforms.uBoard;
    if ((u.value.image as { width: number }).width !== w) {
      u.value.dispose();
      const t = new THREE.Texture();
      t.name = 'board';
      t.colorSpace = THREE.SRGBColorSpace;
      // The shader counts down from the top, as the painter does.
      t.flipY = false;
      t.wrapS = THREE.RepeatWrapping;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.anisotropy = 4;
      u.value = t;
    }
    u.value.image = picture;
    u.value.needsUpdate = true;
  }
}
