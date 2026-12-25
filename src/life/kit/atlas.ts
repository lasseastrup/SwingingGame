/**
 * The pictures of one system on one texture: liveries, plates, signs, faces, painted on a canvas at
 * the start, piece by piece, so that no frame pays for all of them (and all at once behind the loader
 * if the graphics card has lost them: render/canvases.ts).
 *
 * Coordinates are for a 2048 atlas whatever its real size (phones get half): painters never ask.
 * Without a document (tests) there is a blank texture and nothing is painted.
 */
import * as THREE from 'three';
import { PaintedTexture, easel, wipes } from '../../render/canvases';
import type { Rect } from './toy';

/** The size the painters think in. */
export const ATLAS = 2048;

/** The game's own faces, roundest first (they are the system's: nothing is downloaded). */
const FACE = "ui-rounded, 'SF Pro Rounded', 'Arial Rounded MT Bold', 'Hiragino Maru Gothic ProN', Inter, 'Segoe UI', Roboto, system-ui, sans-serif";

export type Ink = CanvasRenderingContext2D;

export class Atlas {
  readonly texture: THREE.Texture;
  private readonly painted: PaintedTexture | null = null;
  /** The canvas it is being painted on, as long as it is. */
  private ink: Ink | null = null;

  /** @param painter paints everything there is on it, a piece at a time (`paint`). */
  constructor(
    private readonly size: number,
    name: string,
    private readonly painter: (atlas: Atlas) => Generator<void>,
  ) {
    if (typeof document === 'undefined') {
      this.texture = new THREE.DataTexture(new Uint8Array(4), 1, 1);
      return;
    }
    const t = (this.painted = new PaintedTexture(name, () => {
      const ink = this.begin();
      for (const _ of painter(this)) void _;
      this.ink = null;
      return ink.canvas;
    }));
    // The shader reads the picture premultiplied and in sRGB, and takes it apart itself.
    t.premultiplyAlpha = true;
    t.colorSpace = THREE.NoColorSpace;
    t.flipY = false;
    t.anisotropy = 4;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture = t;
  }

  private begin(): Ink {
    const ink = (this.ink = easel(this.size, this.size));
    ink.scale(this.size / ATLAS, this.size / ATLAS);
    return ink;
  }

  /** Paints it piece by piece, and hands it to the GPU. */
  *make(): Generator<void> {
    const since = wipes();
    const ink = this.painted && this.begin();
    yield* this.painter(this);
    this.ink = null;
    if (ink) this.painted?.give(ink.canvas, since);
  }

  /** Paints one piece: `fn` draws in a box of w × h with its corner at 0, 0, and cannot leave it. */
  paint(x: number, y: number, w: number, h: number, fn: (ink: Ink, w: number, h: number) => void): void {
    const ink = this.ink;
    if (!ink) return;
    ink.save();
    ink.beginPath();
    ink.rect(x, y, w, h);
    ink.clip();
    ink.translate(x, y);
    fn(ink, w, h);
    ink.restore();
  }

  dispose(): void {
    this.texture.dispose();
    if (this.ink) this.ink.canvas.width = this.ink.canvas.height = 0;
    this.ink = null;
  }
}

/** A piece of the atlas as a rectangle of texture coordinates, in by a hair so its neighbours do not show. */
export function rect(x: number, y: number, w: number, h: number, inset = 2): Rect {
  return [(x + inset) / ATLAS, (y + inset) / ATLAS, (x + w - inset) / ATLAS, (y + h - inset) / ATLAS];
}

/** A line of lettering centred in a width, made smaller until it fits. Returns the size it took. */
export function letter(ink: Ink, text: string, x: number, y: number, width: number, size: number, o: { color?: string; weight?: number; outline?: string; line?: number; align?: CanvasTextAlign; spacing?: number; italic?: boolean } = {}): number {
  let s = size;
  const font = (): void => {
    ink.font = `${o.italic ? 'italic ' : ''}${o.weight ?? 900} ${s}px ${FACE}`;
    ink.letterSpacing = `${(o.spacing ?? 0) * s}px`;
  };
  font();
  const w = ink.measureText(text).width;
  if (w > width) {
    s = Math.floor((s * width) / w);
    font();
  }
  ink.textAlign = o.align ?? 'center';
  ink.textBaseline = 'middle';
  ink.lineJoin = 'round';
  if (o.outline) {
    ink.strokeStyle = o.outline;
    ink.lineWidth = o.line ?? s * 0.24;
    ink.strokeText(text, x, y);
  }
  ink.fillStyle = o.color ?? '#fff';
  ink.fillText(text, x, y);
  return s;
}

/** A rounded rectangle's path. */
export function pill(ink: Ink, x: number, y: number, w: number, h: number, r: number): void {
  ink.beginPath();
  ink.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}
