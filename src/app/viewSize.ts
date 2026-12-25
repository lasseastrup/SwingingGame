/**
 * The size of the canvas, changed at one moment only: right before a frame is drawn.
 *
 * A canvas that is given a size is wiped. When that happens after the frame was drawn, the wiped canvas
 * is what the browser puts on the screen: one black frame under the interface. It is easily done. Auto
 * used to judge a frame once it was over, and step the resolution there and then; and a resize observer
 * is called after the frame's own callbacks, just before the browser takes the picture. So whoever learns
 * of a new size or wants a new resolution says so here, at any time, and the canvas hears of it in `settle`.
 */
import type * as THREE from 'three';

export class ViewSize {
  /** The container's CSS size the canvas is fitted to (reading it from the page every frame could force a layout). */
  width = 0;
  height = 0;
  /** Drawn pixels to a CSS pixel. */
  ratio: number;
  private nextWidth = 0;
  private nextHeight = 0;
  private nextRatio: number;

  /**
   * @param follow told after each change: the camera's shape, and everything drawn to a picture of its own.
   * @param fit how many pixels to a CSS pixel a picture of this size is drawn with (`QualityControl.fit`).
   */
  constructor(
    private readonly container: Pick<HTMLElement, 'clientWidth' | 'clientHeight'>,
    private readonly renderer: Pick<THREE.WebGLRenderer, 'getPixelRatio' | 'setDrawingBufferSize'>,
    private readonly follow: () => void,
    private readonly fit: (width: number, height: number) => number,
  ) {
    this.ratio = this.nextRatio = renderer.getPixelRatio();
    this.look();
  }

  /** The container may have changed its size. */
  look(): void {
    const { clientWidth, clientHeight } = this.container;
    if (clientWidth === this.nextWidth && clientHeight === this.nextHeight) return;
    this.nextWidth = clientWidth;
    this.nextHeight = clientHeight;
    this.nextRatio = this.fit(clientWidth, clientHeight);
  }

  /** This many pixels to a CSS pixel, from the next frame on. */
  draw(pixelRatio: number): void {
    this.nextRatio = pixelRatio;
  }

  /** Whether the next frame will have another size than the last. */
  get due(): boolean {
    return this.nextWidth !== this.width || this.nextHeight !== this.height || Math.abs(this.nextRatio - this.ratio) > 1e-3;
  }

  /** Right before a frame is drawn, and at no other time: whatever has come up since the last one. */
  settle(): void {
    if (!this.due) return;
    this.width = this.nextWidth;
    this.height = this.nextHeight;
    this.ratio = this.nextRatio;
    // Ratio and size in one go: set one after the other, each would be a new canvas.
    this.renderer.setDrawingBufferSize(this.width, this.height, this.ratio);
    this.follow();
  }
}
