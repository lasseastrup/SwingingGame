/**
 * Shader programs on their way through the graphics driver, and how to wait for them without standing in
 * everybody's way.
 *
 * three hands a program over and goes on, and where the browser can (KHR_parallel_shader_compile) the
 * driver makes it in the background. But whoever draws with it before it is finished, or asks it anything
 * but whether it is, waits until it is; and with them waits all that the browser wants of the graphics card.
 * On a phone that is a few frames. On Windows every program is translated and then compiled by Microsoft's
 * compiler, which takes seconds over a long one, and a browser that finds its graphics process standing still
 * for long enough shoots it: the picture goes, and a page it happened to twice within two minutes gets none
 * any more (docs/DESIGN.md §15.8).
 *
 * So whatever is going to be drawn goes through here first, a few programs at a time:
 *
 *   await programsOf(renderer).run(jobs)     each job compiles something and returns its programs
 *
 * and once that has resolved, all of it can be drawn without a wait.
 *
 * And without harm: a program that compiler will not have is called linked all the same, and whoever draws with it
 * loses the picture. What would be drawn with such a one is left out (`turnedDown`, docs/DESIGN.md §15.7).
 */
import * as THREE from 'three';
import { isMobileDevice } from './quality';

/** As much of three's `WebGLProgram` as matters here. */
export interface Program {
  /** The name of the material it was made for. */
  readonly name?: string;
  /** Whether the driver is finished with it. The one question that nobody waits for. */
  isReady(): boolean;
  /** Its first use: checks the link and reads the uniforms' locations. */
  getUniforms(): unknown;
  /** What the driver had to say about it, once it has been used and if there was anything. */
  readonly diagnostics?: { readonly runnable: boolean; readonly programLog: string };
}

/** Compiles something, and returns the programs it is drawn with (finished ones among them do no harm). */
export type Job = () => readonly Program[];

export interface RunOptions {
  /** Asked before every job: false, and the rest is left (what was to be drawn is gone). */
  alive?: () => boolean;
  /** Told after every job and every program: how much of it is behind us, 0 … 1. */
  progress?: (done: number) => void;
}

/** How often the driver is asked whether it is finished (ms). */
const ASK_EVERY = 16;
/** A driver that has not finished a program after this long (ms) is not going to: whoever needs it may as well stand there. */
const PATIENCE = 180_000;

interface Clock {
  now(): number;
  later(f: () => void, ms: number): void;
  frame(): Promise<void>;
}

/**
 * Work for a page that is to go on drawing: `await breath.take()` between two pieces of it, and a frame is let
 * through after every 10 ms or so. Where a frame takes long, as long again is worked before the next: what
 * takes a second is not to take ten on a slow phone.
 */
export class Breath {
  private since = 0;
  private work = LEAST;

  constructor(private readonly clock: Clock = pageClock) {}

  async take(): Promise<void> {
    const { clock } = this;
    const from = clock.now();
    if (from - this.since < this.work) return;
    await clock.frame();
    this.since = clock.now();
    this.work = Math.min(MOST, Math.max(LEAST, this.since - from));
  }
}
const LEAST = 10;
const MOST = 100;

export class ProgramLine {
  /**
   * How many may be on their way at a time. They are made side by side, so a few of them take as long as
   * the slowest; but each takes a core of the player's machine, which has a city to build meanwhile.
   */
  width: number;
  /** What the driver would not have, by name: whatever is drawn with it is not in the picture. */
  readonly refused = new Set<string>();
  /** Told when there is another of those. */
  onRefused: (() => void) | null = null;
  private readonly out = new WeakSet<Program>();
  /** Which are on their way, since when (ms). */
  private readonly under = new Map<Program, number>();
  private readonly used = new WeakSet<Program>();
  private readonly waiting: { ready: () => boolean; go: () => void }[] = [];
  private asking = false;
  /** How often the graphics card has come back, and who is waiting for it to. */
  private life = 0;
  private readonly longing: (() => void)[] = [];
  private readonly breath: Breath;

  constructor(
    private readonly renderer: Pick<THREE.WebGLRenderer, 'getContext' | 'extensions'>,
    private readonly clock: Clock = pageClock,
  ) {
    this.width = widthFor(renderer.extensions.has('KHR_parallel_shader_compile'));
    this.breath = new Breath(clock);
  }

  /** What the driver has in hand, by name. */
  get busy(): string[] {
    return [...this.under.keys()].map((p) => p.name || 'a program');
  }

  /**
   * The graphics card has been away and is back (DESIGN §15.8): whatever was on its way went with it. (To be
   * called before anything is compiled again: from the new context an old program gets no answer at all.)
   */
  forget(): void {
    this.under.clear();
    this.life++;
    for (const go of this.longing.splice(0)) go();
  }

  /** Resolves when there is a graphics card to compile for: at once, unless it is away just now. */
  there(): Promise<void> {
    return this.gone ? new Promise((go) => void this.longing.push(go)) : Promise.resolve();
  }

  /**
   * One job after the other, each as soon as there is room; resolves when all that they are drawn with is
   * finished. False: it is not, because nobody wants it any more, or because the graphics card went away over it
   * (then it is all to be done again, after `there`).
   */
  async run(jobs: readonly Job[], { alive = () => true, progress }: RunOptions = {}): Promise<boolean> {
    // (It may have gone and come back between two questions.)
    const { life } = this;
    const over = () => this.gone || this.life !== life || !alive();
    const all = new Set<Program>();
    let started = 0;
    const told = () => progress?.(Math.max(0, started - this.left(all)) / jobs.length);
    for (const job of jobs) {
      if (over()) return false;
      for (const p of job()) {
        all.add(p);
        this.take(p);
      }
      started++;
      await this.until(() => this.under.size < this.width);
      told();
      await this.breath.take();
    }
    for (let left = this.left(all); left > 0; left = this.left(all)) {
      await this.until(() => this.left(all) < left);
      told();
    }
    if (over()) return false;
    progress?.(1);
    return true;
  }

  private get gone(): boolean {
    return this.renderer.getContext().isContextLost();
  }

  private left(programs: ReadonlySet<Program>): number {
    let n = 0;
    for (const p of this.under.keys()) if (programs.has(p)) n++;
    return n;
  }

  private take(p: Program): void {
    // (Another material may come to it after it has been turned down.)
    if (this.out.has(p)) this.leaveOut(p);
    if (this.used.has(p) || this.under.has(p)) return;
    this.under.set(p, this.clock.now());
  }

  private leaveOut(p: Program): void {
    this.out.add(p);
    for (const m of drawnWith.get(p) ?? []) m.visible = false;
    const name = p.name || 'a program';
    if (this.refused.has(name)) return;
    this.refused.add(name);
    this.onRefused?.();
  }

  private until(ready: () => boolean): Promise<void> {
    return new Promise((go) => {
      this.waiting.push({ ready, go });
      if (!this.asking) this.ask();
    });
  }

  /**
   * Which are finished? Those are used once, here and now: on its first use three checks a program's link and
   * reads its uniforms, calls that wait for everything queued before them, and the first frame of a dive is no
   * place for that.
   */
  private ask(): void {
    this.asking = false;
    const lost = this.gone;
    const now = this.clock.now();
    for (const [p, since] of this.under) {
      // (What was under way when the picture went, went with it. Whoever paints it again compiles it again.)
      if (!lost && !p.isReady() && now - since < PATIENCE) continue;
      this.under.delete(p);
      if (lost) continue;
      p.getUniforms();
      this.used.add(p);
      if (turnedDown(p)) this.leaveOut(p);
    }
    for (let i = 0; i < this.waiting.length; ) {
      if (this.waiting[i].ready()) this.waiting.splice(i, 1)[0].go();
      else i++;
    }
    if (this.waiting.length > 0) {
      this.asking = true;
      this.clock.later(() => this.ask(), ASK_EVERY);
    }
  }
}

/**
 * Whether the driver will not have a program, whatever it says about the link. A browser on Windows translates it and
 * hands it to Microsoft's compiler; if that turns it down, the program is linked all the same, and it says so nowhere but
 * in the program's log. The first draw with it costs the page its picture. (The compiler is asked in several ways, one
 * after the other, and there is no harm in it if one of them goes well: only the last has no other to follow it.)
 */
export function turnedDown({ diagnostics }: Program): boolean {
  if (!diagnostics) return false;
  const tries = diagnostics.programLog.split('shader compilation failed with').slice(1);
  return !diagnostics.runnable || tries.some((after) => !/^[^\n]*\n?\s*Retrying with/.test(after));
}

/** Which materials of the world are drawn with a program. */
const drawnWith = new WeakMap<Program, Set<THREE.Material>>();

/**
 * Without the extension the first use of a program is the wait for it: one at a time then, with frames in
 * between. A phone keeps to two, for the memory they take while they are made; a computer has cores to spare,
 * but not all of them.
 */
function widthFor(parallel: boolean): number {
  if (!parallel) return 1;
  if (isMobileDevice()) return 2;
  const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
  return Math.min(6, Math.max(2, cores - 2));
}

const lines = new WeakMap<object, ProgramLine>();

/** The one line of a renderer: everybody who compiles ahead stands in it, or together they would be too many. */
export function programsOf(renderer: THREE.WebGLRenderer): ProgramLine {
  let line = lines.get(renderer);
  if (!line) lines.set(renderer, (line = new ProgramLine(renderer)));
  return line;
}

/** The programs these materials have so far, one for each kind of object they were compiled for. */
export function programsFor(renderer: THREE.WebGLRenderer, materials: Iterable<THREE.Material>): Program[] {
  const out: Program[] = [];
  for (const m of materials) {
    const p = renderer.properties.get(m) as { programs?: Map<string, Program> };
    if (p.programs) out.push(...p.programs.values());
  }
  return out;
}

function note(p: Program, m: THREE.Material): void {
  const all = drawnWith.get(p);
  if (all) all.add(m);
  else drawnWith.set(p, new Set([m]));
}

/** Compile `object` as it will be drawn in `scene`, into `target`; returns its programs. */
export function compileInto(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null, object: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene): Program[] {
  const before = renderer.getRenderTarget();
  try {
    // (Into a target is another program than onto the canvas: the colours are linear there.)
    renderer.setRenderTarget(target);
    const materials = renderer.compile(object, camera, scene) as Set<THREE.Material>;
    // (A pass over the whole picture is a scene of its own. There is nothing to see without it, so it is never left out.)
    if (object !== scene) for (const m of materials) for (const p of programsFor(renderer, [m])) note(p, m);
    return programsFor(renderer, materials);
  } finally {
    renderer.setRenderTarget(before);
  }
}

/**
 * What about an object, besides its material, makes another program of it (three's `WebGLPrograms.getParameters`):
 * the kind of thing it is, and what is known of its corners.
 */
function kindOf(o: THREE.Object3D): string {
  // (An instanced mesh calls itself a Mesh.)
  const { isInstancedMesh, instanceColor, morphTexture, geometry } = o as THREE.InstancedMesh;
  const { isBatchedMesh } = o as THREE.BatchedMesh;
  const is = [isInstancedMesh, instanceColor, morphTexture, isBatchedMesh, ...CORNERS.map((name) => geometry.getAttribute(name))];
  return `${o.type}:${is.map((x) => (x ? 1 : 0)).join('')}:${geometry.morphAttributes.position?.length ?? 0}:${geometry.getAttribute('color')?.itemSize ?? 0}`;
}
const CORNERS = ['position', 'normal', 'tangent', 'uv', 'uv1', 'uv2', 'uv3'];

/**
 * One drawable object for each material and kind of object under these roots: a program depends on both
 * (an instanced mesh and a plain one with one material are two programs).
 */
export function drawnOnce(...roots: THREE.Object3D[]): THREE.Object3D[] {
  const seen = new Set<string>();
  const out: THREE.Object3D[] = [];
  const look = (o: THREE.Object3D) => {
    const { material, geometry } = o as THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>;
    if (!material || !geometry) return;
    const ids = Array.isArray(material) ? material.map((m) => m.uuid).join(',') : material.uuid;
    const key = `${ids}:${kindOf(o)}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(o);
  };
  for (const r of roots) r.traverse(look);
  return out;
}

/**
 * One mesh for each kind of object under `root`, for the programs of the shadow maps' one material (a part
 * of the city just added is not on a shadow layer yet: every kind, whether it casts or not).
 */
export function castersOnce(root: THREE.Object3D): THREE.Mesh[] {
  const seen = new Set<string>();
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    const { isMesh, geometry } = o as THREE.Mesh;
    if (!isMesh || !geometry) return;
    const key = kindOf(o);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(o as THREE.Mesh);
  });
  return out;
}

const pageClock: Clock = {
  now: () => performance.now(),
  later: (f, ms) => void setTimeout(f, ms),
  frame: nextFrame,
};

/** Resolves with the page's next frame, or after a tenth of a second when it draws none (it is hidden). */
function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    const id = setTimeout(resolve, 100);
    requestAnimationFrame(() => {
      clearTimeout(id);
      resolve();
    });
  });
}
