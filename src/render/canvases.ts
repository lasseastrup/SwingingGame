/**
 * Pictures that come by way of a 2D canvas, and what becomes of them when the graphics card goes.
 *
 * Shop signs, liveries, the cards people hold up, the hill behind the commercial: all of it is painted with
 * the browser's own brush and handed to the card as a texture. A card that comes back (docs/DESIGN.md §15.8)
 * wants every texture again, and one would think the canvas still had it. So it does if only the context
 * went. But when the browser's graphics process dies, which is how it goes on a PC, every 2D canvas of the
 * page is empty afterwards, and every ImageBitmap too, wherever they were kept. (Measured, by killing it.)
 * What the page has in its own memory as numbers is all that is still there.
 *
 * So nobody relies on a canvas that was painted a while ago. A picture is let go of as soon as the card has
 * it, which saves its megabytes as well, and is painted once more should the card ever want it again.
 */
import * as THREE from 'three';

/** A finished picture: a canvas that nobody else needs, or what a worker has made of one. */
export type Picture = HTMLCanvasElement | ImageBitmap;

let wiped = 0;

/** How often the canvases of this page may have been wiped: a picture is good for as long as this is what it was when it was begun. */
export const wipes = (): number => wiped;

/** The graphics card has gone, or is back. To be said both times: there may be somebody painting in between. */
export function noteWipe(): void {
  wiped++;
}

/** Something to paint a texture on. In main memory: it is painted once and read once, and the card has other things to do. */
export function easel(width: number, height: number, alpha = true): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas.getContext('2d', { alpha, willReadFrequently: true })!;
}

/** A texture with a painted picture. Until it is given one there is nothing on it, and nothing is uploaded. */
export class PaintedTexture extends THREE.Texture<Picture | null> {
  /** What the card is to have next, and how often the canvases had been wiped when that was begun. */
  private picture: Picture | null = null;
  private since = -1;

  /** @param paint paints the whole of it in one go, for a card that has lost it. */
  constructor(
    name: string,
    private readonly paint: () => Picture,
  ) {
    super(null);
    this.name = name;
    this.onUpdate = () => this.letGo();
  }

  /**
   * Here is the picture: painted over many frames, or by a worker, or just now. It belongs to the texture from
   * here on. `since`: `wipes()` when it was begun; if there has been one after that it is not looked at.
   */
  give(picture: Picture, since = wiped): void {
    this.letGo();
    this.picture = picture;
    this.since = since;
    this.needsUpdate = true;
  }

  /** What three asks for when it is about to hand it to the card, and only then. */
  override get image(): Picture | null {
    if (!this.picture || this.since !== wiped) {
      this.letGo();
      this.since = wiped;
      this.picture = this.paint();
    }
    return this.picture;
  }

  override dispose(): void {
    this.letGo();
    super.dispose();
  }

  private letGo(): void {
    const { picture } = this;
    this.picture = null;
    if (!picture) return;
    if ('close' in picture) picture.close();
    // (Safari gives a canvas's memory back when it has no size any more, and not much before.)
    else picture.width = picture.height = 0;
  }
}

/**
 * What the renderer has just drawn, for a 2D canvas to copy; to be called in the same task. Chrome hands out
 * black for a WebGL canvas that was copied before the graphics process died and is copied again after, though
 * the screen shows the right picture: once the card has been away, this reads it back pixel by pixel.
 */
export function drawn(renderer: THREE.WebGLRenderer): HTMLCanvasElement {
  const { domElement } = renderer;
  if (wiped === 0) return domElement;
  const { width, height } = domElement;
  const gl = renderer.getContext();
  const rows = new Uint8Array(width * height * 4);
  renderer.setRenderTarget(null);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, rows);
  const g = easel(width, height);
  g.putImageData(new ImageData(upright(rows, width, height), width, height), 0, 0);
  return g.canvas;
}

/** WebGL counts the rows of a picture from the bottom, and everybody else from the top. */
export function upright(rows: Uint8Array, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const row = width * 4;
  const out = new Uint8ClampedArray(rows.length);
  for (let y = 0; y < height; y++) out.set(rows.subarray(y * row, (y + 1) * row), (height - 1 - y) * row);
  return out;
}
