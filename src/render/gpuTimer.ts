/**
 * How long the GPU works on a frame, where the browser tells: EXT_disjoint_timer_query_webgl2, which
 * Chrome and Edge have on desktops. Frame times cannot say how much *faster* a frame could have been: the
 * screen's refresh hides it. Auto climbs to Ultra by this (`app/quality.ts`).
 *
 * One query runs from one call of `tick` to the next, over everything sent to the GPU in between, every
 * now and then; its answer is picked up some frames later, without waiting for it.
 */
import type * as THREE from 'three';

interface TimerExt {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

/** Frames between two measurements. */
const EVERY = 12;

export class GpuTimer {
  /** The latest answer (ms), and how many there have been. */
  ms = 0;
  samples = 0;
  private open: WebGLQuery | null = null;
  private readonly waiting: WebGLQuery[] = [];
  private readonly free: WebGLQuery[] = [];
  private wait = EVERY;

  private constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly ext: TimerExt,
  ) {}

  /** A timer for this renderer, or null where nobody tells. */
  static of(renderer: THREE.WebGLRenderer): GpuTimer | null {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExt | null;
    return ext ? new GpuTimer(gl, ext) : null;
  }

  /** Once a frame, always at the same point of it. */
  tick(): void {
    const { gl, ext } = this;
    if (gl.isContextLost()) {
      // Queries go down with their context.
      this.open = null;
      this.waiting.length = this.free.length = 0;
      return;
    }
    if (this.open) {
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      this.waiting.push(this.open);
      this.open = null;
    }
    const q = this.waiting[0];
    if (q && gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) {
      this.waiting.shift();
      this.free.push(q);
      // (Disjoint: the clock was changed under way, by a laptop saving power, say.)
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) {
        this.ms = (gl.getQueryParameter(q, gl.QUERY_RESULT) as number) / 1e6;
        this.samples++;
      }
    }
    if (--this.wait <= 0 && this.waiting.length < 3) {
      this.wait = EVERY;
      this.open = this.free.pop() ?? gl.createQuery();
      if (this.open) gl.beginQuery(ext.TIME_ELAPSED_EXT, this.open);
    }
  }
}
