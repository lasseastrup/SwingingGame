/**
 * Rebuild scheduling.
 *
 * Every edit marks work dirty rather than rebuilding inline, and the scheduler
 * coalesces everything into a single rebuild per animation frame. Dragging a
 * control point fires pointermove far faster than we can retessellate, so
 * without coalescing the editor would queue up work it can never finish.
 *
 * `quality` lets a drag request the cheap version: while the pointer is down we
 * rebuild at reduced resolution and skip markings and props, then do one full
 * build on release.
 */

export type BuildQuality = 'draft' | 'full';

export class RebuildScheduler {
  private handle: number | null = null;
  private pending = false;
  private quality: BuildQuality = 'full';
  private readonly listeners = new Set<(q: BuildQuality) => void>();

  /**
   * The default must stay wrapped in an arrow rather than passing
   * `requestAnimationFrame` directly: stored as a field and invoked as
   * `this.raf(...)`, the browser sees a receiver that is not `window` and
   * throws "Illegal invocation".
   */
  constructor(private readonly raf: (cb: () => void) => number = (cb) => requestAnimationFrame(cb)) {}

  onRebuild(fn: (q: BuildQuality) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /**
   * Request a rebuild. A `full` request always wins over a pending `draft` —
   * the pointer-up full build must never be downgraded by a stale draft
   * request that was queued in the same frame.
   */
  request(quality: BuildQuality = 'full'): void {
    if (quality === 'full') this.quality = 'full';
    else if (!this.pending) this.quality = 'draft';

    if (this.pending) return;
    this.pending = true;
    this.handle = this.raf(() => this.flush());
  }

  /** Run any pending rebuild immediately (used by tests and by save/export). */
  flush(): void {
    if (!this.pending) return;
    this.pending = false;
    this.handle = null;
    const q = this.quality;
    this.quality = 'full';
    for (const fn of this.listeners) fn(q);
  }

  dispose(): void {
    if (this.handle !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.handle);
    }
    this.pending = false;
    this.listeners.clear();
  }
}

/**
 * Tracks which entities need regenerating.
 *
 * `allDirty` is the escape hatch for edits with network-wide reach (changing
 * global resolution, loading a file). Anything narrower goes through `mark`,
 * and the graph layer widens that set to include touched junctions and their
 * neighbouring arms.
 */
export class DirtySet {
  private readonly ids = new Set<string>();
  private everything = false;

  get allDirty(): boolean {
    return this.everything;
  }

  markAll(): void {
    this.everything = true;
  }

  mark(id: string): void {
    this.ids.add(id);
  }

  markMany(ids: Iterable<string>): void {
    for (const id of ids) this.ids.add(id);
  }

  has(id: string): boolean {
    return this.everything || this.ids.has(id);
  }

  get size(): number {
    return this.everything ? Infinity : this.ids.size;
  }

  values(): string[] {
    return [...this.ids];
  }

  clear(): void {
    this.ids.clear();
    this.everything = false;
  }
}
