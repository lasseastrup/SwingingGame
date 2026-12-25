/**
 * A graphics card that exists on paper: as much of WebGL 2 as three.js wants to see before it writes a shader
 * program out in full and hands it over. It draws nothing, but it keeps what it is handed, so that a test in Node
 * can read the very sources a real driver gets; its driver is as slow over them as a PC's (DESIGN §15.7), and
 * notes who did not wait for it; and it can be taken away and given back, as a browser does it (§15.8).
 */
import * as THREE from 'three';

export interface PaperProgram {
  /** The name of the material it was made for. */
  name: string;
  vertex: string;
  fragment: string;
}

export interface PaperCard {
  renderer: THREE.WebGLRenderer;
  /** Every program that has been linked on it, in order. */
  programs: PaperProgram[];
  /** Whoever wanted something of a program before the driver was finished with it: of which, and what. */
  waits: string[];
  /** The size of every picture it was handed as one (a canvas, a bitmap), in order. */
  pictures: { width: number; height: number }[];
  /** How many draws it has been asked for. */
  draws: number;
  lose(): void;
  restore(): void;
}

const LIMITS: Record<string, unknown> = {
  VERSION: 'WebGL 2.0 (on paper)',
  SHADING_LANGUAGE_VERSION: 'WebGL GLSL ES 3.00 (on paper)',
  VENDOR: 'Paper',
  RENDERER: 'Paper',
  MAX_TEXTURE_IMAGE_UNITS: 16,
  MAX_VERTEX_TEXTURE_IMAGE_UNITS: 16,
  MAX_COMBINED_TEXTURE_IMAGE_UNITS: 32,
  MAX_TEXTURE_SIZE: 16384,
  MAX_3D_TEXTURE_SIZE: 2048,
  MAX_ARRAY_TEXTURE_LAYERS: 2048,
  MAX_CUBE_MAP_TEXTURE_SIZE: 16384,
  MAX_VERTEX_ATTRIBS: 16,
  MAX_VERTEX_UNIFORM_VECTORS: 4096,
  MAX_VARYING_VECTORS: 30,
  MAX_FRAGMENT_UNIFORM_VECTORS: 1024,
  MAX_UNIFORM_BUFFER_BINDINGS: 24,
  MAX_SAMPLES: 4,
  SCISSOR_BOX: [0, 0, 844, 390],
  VIEWPORT: [0, 0, 844, 390],
};
const EXTENSIONS = new Set(['KHR_parallel_shader_compile', 'EXT_color_buffer_float', 'EXT_color_buffer_half_float', 'OES_texture_float_linear', 'EXT_texture_filter_anisotropic', 'WEBGL_multi_draw']);
/** KHR_parallel_shader_compile's one question, by the number three.js knows it by. */
const COMPLETION_STATUS = 0x91b1;

/** What the card knows of a program. */
interface Made extends PaperProgram {
  /** When it was linked (ms). */
  at: number;
  told: boolean;
}

/** @param driver how long its driver takes over a program (ms). */
export function paperCard({ driver = 0 } = {}): PaperCard {
  const programs: PaperProgram[] = [];
  const waits: string[] = [];
  const pictures: PaperCard['pictures'] = [];
  const count = { draws: 0 };
  const shaders = new WeakMap<object, { vertex: boolean; text: string }>();
  const made = new WeakMap<object, Made>();
  const heard = new Map<string, Set<(e: object) => void>>();
  let lost = false;

  // Every constant has a number of its own, and the number knows its name again.
  const numbers = new Map<string, number>();
  const names: string[] = [];
  const number = (name: string): number => {
    let n = numbers.get(name);
    if (n === undefined) {
      numbers.set(name, (n = 0x10000 + names.length));
      names.push(name);
    }
    return n;
  };
  const known = (n: number) => names[n - 0x10000] ?? '';

  const finished = (p: object) => performance.now() - (made.get(p)?.at ?? -Infinity) >= driver;
  const early = (p: object | null, what: string) => {
    const m = p && made.get(p);
    if (!m || m.told || finished(p)) return;
    m.told = true;
    waits.push(`${m.name}: ${what}`);
  };
  const asked = (what: string, answer: unknown) => (p: object) => (early(p, what), answer);

  const own: Record<string, unknown> = {
    drawingBufferWidth: 844,
    drawingBufferHeight: 390,
    getContextAttributes: () => ({ alpha: false, antialias: false, depth: true, stencil: false }),
    getExtension: (name: string) => (EXTENSIONS.has(name) ? card : null),
    getSupportedExtensions: () => [...EXTENSIONS],
    getParameter: (what: number) => LIMITS[known(what)] ?? 0,
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    isContextLost: () => lost,
    getError: () => 0,
    checkFramebufferStatus: () => number('FRAMEBUFFER_COMPLETE'),

    createShader: (type: number) => {
      const shader = {};
      shaders.set(shader, { vertex: type === number('VERTEX_SHADER'), text: '' });
      return shader;
    },
    shaderSource: (shader: object, text: string) => void (shaders.get(shader)!.text = text),
    getShaderInfoLog: () => '',
    createProgram: () => {
      const program = {};
      made.set(program, { name: '', vertex: '', fragment: '', at: Infinity, told: false });
      return program;
    },
    attachShader: (program: object, shader: object) => {
      const { vertex, text } = shaders.get(shader)!;
      made.get(program)![vertex ? 'vertex' : 'fragment'] = text;
    },
    linkProgram: (program: object) => {
      const m = made.get(program)!;
      // (What nobody has given a name goes by its kind.)
      m.name = /#define SHADER_NAME (\S+)/.exec(m.vertex)?.[1] ?? /#define SHADER_TYPE (\S+)/.exec(m.vertex)?.[1] ?? 'a program';
      m.at = performance.now();
      programs.push({ name: m.name, vertex: m.vertex, fragment: m.fragment });
    },
    // (It has nothing to say about uniforms and attributes: nothing is ever going to be drawn.)
    getProgramParameter: (program: object, what: number) => {
      if (what === COMPLETION_STATUS) return finished(program);
      early(program, `was asked for its ${known(what) || what}`);
      return /^ACTIVE_/.test(known(what)) ? 0 : true;
    },
    getProgramInfoLog: asked('was asked how it went', ''),
    getUniformLocation: asked('was asked where a uniform is', null),
    getAttribLocation: asked('was asked where an attribute is', -1),
    useProgram: asked('was drawn with', null),
    // (Numbers come with their width and height before them, a picture has its own.)
    texSubImage2D: (...a: unknown[]) => {
      const { width, height } = a[6] as { width: number; height: number };
      if (a.length === 7) pictures.push({ width, height });
    },
    drawArrays: () => void count.draws++,
    drawElements: () => void count.draws++,
    drawArraysInstanced: () => void count.draws++,
    drawElementsInstanced: () => void count.draws++,
  };
  const card: object = new Proxy(own, {
    get(target, name) {
      if (typeof name !== 'string' || name in target) return target[name as string];
      if (/^[A-Z][A-Z0-9_]*$/.test(name)) return number(name);
      // Whatever is made is some object; whatever is done is done.
      return (target[name] = /^create/.test(name) ? () => ({}) : () => null);
    },
  });

  const canvas = {
    width: 844,
    height: 390,
    style: {},
    getContext: () => card,
    addEventListener: (type: string, f: (e: object) => void) => void heard.set(type, (heard.get(type) ?? new Set()).add(f)),
    removeEventListener: (type: string, f: (e: object) => void) => void heard.get(type)?.delete(f),
  };
  const say = (type: string) => {
    for (const f of heard.get(type) ?? []) f({ type, preventDefault() {} });
  };
  return {
    renderer: new THREE.WebGLRenderer({ canvas: canvas as unknown as HTMLCanvasElement, context: card as WebGL2RenderingContext }),
    programs,
    waits,
    pictures,
    get draws() {
      return count.draws;
    },
    lose: () => {
      lost = true;
      say('webglcontextlost');
    },
    restore: () => {
      lost = false;
      say('webglcontextrestored');
    },
  };
}
