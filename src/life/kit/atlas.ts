/**
 * The pictures of one system on one texture: liveries, plates, signs, faces, painted on a canvas at
 * the start, piece by piece, so that no frame pays for all of them.
 *
 * Coordinates are for a 2048 atlas whatever its real size (phones get half): painters never ask.
 * Without a document (tests) there is a blank texture and nothing is painted.
 */
import * as THREE from 'three';
import type { Rect } from './toy';

/** The size the painters think in. */
export const ATLAS = 2048;

/** The game's own faces, roundest first (they are the system's: nothing is downloaded). */
const FACE = "ui-rounded, 'SF Pro Rounded', 'Arial Rounded MT Bold', 'Hiragino Maru Gothic ProN', Inter, 'Segoe UI', Roboto, system-ui, sans-serif";

export type Ink = CanvasRenderingContext2D;

export class Atlas {
  readonly texture: THREE.Texture;
  /** Keep the canvas after the upload, for an atlas that is painted again later. */
  keep = false;
  private readonly canvas: HTMLCanvasElement | null = null;
  private readonly ink: Ink | null = null;

  constructor(size: number, name: string) {
    if (typeof document === 'undefined') {
      this.texture = new THREE.DataTexture(new Uint8Array(4), 1, 1);
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    this.canvas = canvas;
    // Kept in main memory: it is painted once and uploaded once.
    this.ink = canvas.getContext('2d', { willReadFrequently: true });
    this.ink?.scale(size / ATLAS, size / ATLAS);
    const t = new THREE.CanvasTexture(canvas);
    t.name = name;
    // The shader reads the picture premultiplied and in sRGB, and takes it apart itself.
    t.premultiplyAlpha = true;
    t.colorSpace = THREE.NoColorSpace;
    t.flipY = false;
    t.anisotropy = 4;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture = t;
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

  /** All painted: hand it to the GPU, and let go of the canvas once it has been taken. */
  done(): void {
    const canvas = this.canvas;
    if (!canvas) return;
    this.texture.onUpdate = () => {
      this.texture.onUpdate = null;
      // A lost context would want it again; until then its megabytes are better used elsewhere.
      if (!this.keep) canvas.width = canvas.height = 1;
    };
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
    if (this.canvas) this.canvas.width = this.canvas.height = 0;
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
