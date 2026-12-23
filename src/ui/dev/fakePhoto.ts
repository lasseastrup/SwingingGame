/** A camera with nothing in front of it but a photograph: what the app does for photo mode, for the workbench. */
import { DEFAULT_PHOTO, type PhotoState } from '../../contracts/meta';
import type { UI } from '../index';
import { drawPhotoFrame, PHOTO_INFO } from '../photo/frames';

export class FakeCamera {
  state: PhotoState = { ...DEFAULT_PHOTO };
  /** Seconds the app takes over a picture, and whether there is anything on it. */
  slow = 0.5;
  blank = false;
  taken = 0;
  private x = 0;
  private y = 0;
  private zoom = 1;

  constructor(
    private readonly ui: () => UI,
    private readonly stage: HTMLElement,
    private readonly photo: string | null,
  ) {}

  open(): void {
    this.state = { ...DEFAULT_PHOTO };
    this.x = this.y = 0;
    this.zoom = 1;
    this.ui().meta.photo(this.state);
  }

  change(patch: Partial<PhotoState>): void {
    Object.assign(this.state, patch);
    this.stage.style.filter = this.state.exposure === 1 ? '' : `brightness(${this.state.exposure})`;
    this.ui().meta.photo(this.state);
  }

  move(dx: number, dy: number, _pan: boolean, zoom: number): void {
    this.x += dx;
    this.y += dy;
    this.zoom = Math.min(4, Math.max(1, this.zoom * zoom));
    if (!this.photo) return;
    this.stage.style.backgroundPosition = `calc(50% + ${this.x}px) calc(50% + ${this.y}px)`;
    this.stage.style.backgroundSize = this.zoom === 1 ? 'cover' : `${this.zoom * 100}% auto`;
  }

  async take(): Promise<Blob | null> {
    this.taken++;
    await new Promise((r) => setTimeout(r, this.slow * 1000));
    if (this.blank) return null;
    const c = document.createElement('canvas');
    c.width = 1920;
    c.height = 1080;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#7fc4ee';
    ctx.fillRect(0, 0, c.width, c.height);
    if (this.photo) {
      const img = new Image();
      img.src = this.photo;
      await img.decode();
      const k = Math.max(c.width / img.width, c.height / img.height) * this.zoom;
      ctx.drawImage(img, (c.width - img.width * k) / 2, (c.height - img.height * k) / 2, img.width * k, img.height * k);
    }
    drawPhotoFrame(ctx, c.width, c.height, this.state.frame, PHOTO_INFO);
    return new Promise((done) => c.toBlob(done, 'image/jpeg', 0.9));
  }
}
