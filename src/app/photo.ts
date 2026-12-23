/**
 * Photo mode (VISION §5): the world holds still and the camera does not. It moves the camera, writes
 * what the picture should look like into the renderer's `LookState`, and has the car hold a pose;
 * everything is put back the way it was afterwards. The interface draws the frames.
 */
import type { PlayerSnapshot, TimeOfDay } from '../contracts/game';
import type { LookState } from '../contracts/look';
import { DEFAULT_PHOTO, type PhotoFrame, type PhotoState } from '../contracts/meta';
import type { WorldQuery } from '../contracts/world';
import type { HeroActs } from '../play/acting';
import { Orbit } from './orbit';
import type { CameraPose } from './runtime';

/** The hour each setting means for a picture; `cycle` leaves the sun where it is. */
const HOURS: Record<TimeOfDay, number | null> = { morning: 7.6, day: 12.5, golden: 18.4, night: 22.5, cycle: null };

/** How large a picture is kept (px): enough for a print, small enough for a phone's memory. */
const PICTURE = { width: 1920, height: 1080 } as const;

export interface PhotoWorld {
  look: LookState;
  photograph(width: number, height: number): Promise<HTMLCanvasElement>;
}

/** Draws a frame over a picture (the interface's, `ui/photo/frames.ts`). */
export type FrameArtist = (ctx: CanvasRenderingContext2D, width: number, height: number, frame: PhotoFrame, info: { title: string; line: string; date: string }) => void;

export class PhotoMode {
  readonly state: PhotoState = { ...DEFAULT_PHOTO };
  readonly orbit: Orbit;
  /** The look as it was, to be put back. */
  private readonly before: Pick<LookState, 'hour' | 'exposure' | 'blur' | 'focus' | 'focusRange' | 'filter' | 'vignette' | 'motionBlur'>;

  constructor(
    private readonly world: PhotoWorld,
    private readonly acts: HeroActs,
    query: WorldQuery,
    hero: PlayerSnapshot,
    from: CameraPose,
    timeOfDay: TimeOfDay,
  ) {
    const l = world.look;
    this.before = { hour: l.hour, exposure: l.exposure, blur: l.blur, focus: l.focus, focusRange: l.focusRange, filter: l.filter, vignette: l.vignette, motionBlur: l.motionBlur };
    this.state.timeOfDay = timeOfDay;
    this.state.fov = Math.round(from.fov);
    this.orbit = new Orbit(query);
    this.orbit.from(hero, from);
    this.apply(true);
  }

  change(patch: Partial<PhotoState>): void {
    const hour = this.state.timeOfDay;
    Object.assign(this.state, patch);
    if ('gesture' in patch) this.acts.gesture(patch.gesture ?? null, 0);
    this.apply(this.state.timeOfDay !== hour);
  }

  move(dx: number, dy: number, pan: boolean, zoom: number): void {
    this.orbit.drag(dx, dy, pan, zoom);
  }

  pose(hero: PlayerSnapshot, out: CameraPose): CameraPose {
    this.orbit.pose(hero, out);
    // Sharp where the car is, however far that has got.
    this.world.look.focus = out.position.distanceTo(out.target);
    this.world.look.focusRange = Math.max(1.5, this.world.look.focus * 0.3);
    return out;
  }

  private apply(hour: boolean): void {
    const l = this.world.look, s = this.state;
    this.orbit.fov = s.fov;
    this.orbit.roll = (s.roll * Math.PI) / 180;
    l.exposure = s.exposure;
    l.blur = s.blur;
    l.filter = s.filter;
    l.motionBlur = 0;
    if (hour) l.hour = HOURS[s.timeOfDay] ?? this.before.hour;
    l.snap = true;
  }

  /** The picture, with its frame. */
  async take(frame: FrameArtist | null, info: { title: string; line: string; date: string }): Promise<Blob | null> {
    const canvas = await this.world.photograph(PICTURE.width, PICTURE.height);
    const ctx = canvas.getContext('2d');
    if (ctx && this.state.frame !== 'none') frame?.(ctx, canvas.width, canvas.height, this.state.frame, info);
    return new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.92));
  }

  /** The car looks into the camera in this one. */
  selfie(hero: PlayerSnapshot, pose: CameraPose): boolean {
    const dx = pose.position.x - hero.position.x, dy = pose.position.y - hero.position.y, dz = pose.position.z - hero.position.z;
    const d = Math.hypot(dx, dy, dz) || 1;
    return d < 9 && (dx * hero.heading.x + dy * hero.heading.y + dz * hero.heading.z) / d > 0.6;
  }

  close(): void {
    Object.assign(this.world.look, this.before, { snap: true });
    this.acts.gesture(null);
  }
}
