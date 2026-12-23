/**
 * The blimp's running text: a board of bulbs on each flank, 46 columns by nine, that scrolls whatever
 * it is told, a column at a time like the real thing. One small texture holds the text, a texel a
 * bulb, and is written again only when the text changes; everything that moves is a uniform.
 *
 * `Speaker` decides what it says: the story's words first, then remarks about what has just happened,
 * and its own material the rest of the time.
 */
import * as THREE from 'three';
import { createLitMaterial } from '../../render/litMaterial';
import { typeset } from './font';
import { EARLY, IDLE, LATE, type Item } from './lines';
import { BLIMP, signSurface } from './models';

const COLUMNS = BLIMP.sign.columns;
const ROWS = BLIMP.sign.rows;
/** The longest text (bulbs across). */
const WIDTH = 1024;
/** Columns a second: a comfortable read, and a whole number of frames each. */
const SPEED = 15;
/** Texts this short stand still. */
const STILL = COLUMNS - 2;
/** A pause between two texts (s). */
const PAUSE = 0.7;

export const INK = { cream: 0xffe9c0, mint: 0x7ff0cf, coral: 0xff7a5e, pink: 0xff8fb8, sky: 0x8fd4ff } as const;

const VERTEX = /* glsl */ `#include <uv_pars_vertex>
varying vec2 vBulb;`;
const FRAGMENT = /* glsl */ `#include <color_pars_fragment>
varying vec2 vBulb;
uniform sampler2D uText;
uniform vec3 uInk;
uniform vec4 uRun;`;
/** uRun: how far the text has run (columns), how long it is, the light, how much of it is on. */
const GLOW = /* glsl */ `#include <emissivemap_fragment>
{
  vec2 cell = vBulb * vec2(${COLUMNS.toFixed(1)}, ${ROWS.toFixed(1)});
  vec2 wide = fwidth(cell);
  float w = max(max(wide.x, wide.y), 1e-4);
  vec2 id = floor(cell);
  float column = id.x + floor(uRun.x);
  float on = column >= 0.0 && column < uRun.y ? texelFetch(uText, ivec2(int(column), int(id.y)), 0).r : 0.0;
  float d = length(cell - id - 0.5);
  float bulb = 1.0 - smoothstep(0.4 - w, 0.4 + w, d);
  // From far away the bulbs run together, and the letters are the picture itself, softened.
  float at = (cell.x + floor(uRun.x)) / ${WIDTH.toFixed(1)};
  // (Looked up for every bulb, and then not used beyond its ends: how coarse it is goes by the pixels next door.)
  float soft = texture2D(uText, vec2(at, vBulb.y)).r * step(0.0, at) * step(at, 1.0);
  float away = smoothstep(0.3, 0.75, w);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.075, 0.085, 0.16), bulb * (1.0 - away) * 0.8);
  float near = on * (bulb * (1.15 - 0.5 * d) + 0.3 * exp(-9.0 * d * d));
  totalEmissiveRadiance += uInk * uRun.z * uRun.w * mix(near, soft * 0.78, away);
}`;

export class Ticker {
  readonly mesh: THREE.Mesh;
  /** The text as it is set, a byte a column. */
  readonly columns = new Uint8Array(WIDTH);
  length = 0;
  private readonly picture = new Uint8Array(WIDTH * ROWS);
  private readonly texture: THREE.DataTexture;
  private readonly run = new THREE.Vector4(0, 0, 0, 1);
  private readonly ink = new THREE.Color(INK.cream);
  private shift = 0;
  private shown = 0;
  /** Seconds until this text has been read. */
  private left = 0;

  constructor() {
    const t = new THREE.DataTexture(this.picture, WIDTH, ROWS, THREE.RedFormat, THREE.UnsignedByteType);
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.needsUpdate = true;
    this.texture = t;
    const s = signSurface();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(s.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(s.normal, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(s.uv, 2));
    g.setIndex(new THREE.BufferAttribute(s.index, 1));
    const m = createLitMaterial({ name: 'blimp-text', color: 0x0c1026 });
    const uniforms = { text: { value: t }, ink: { value: this.ink }, run: { value: this.run } };
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uText = uniforms.text;
      shader.uniforms.uInk = uniforms.ink;
      shader.uniforms.uRun = uniforms.run;
      shader.vertexShader = shader.vertexShader.replace('#include <uv_pars_vertex>', VERTEX).replace('#include <begin_vertex>', '#include <begin_vertex>\n  vBulb = uv;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_pars_fragment>', FRAGMENT).replace('#include <emissivemap_fragment>', GLOW);
    };
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.name = 'blimp-text';
    this.mesh.matrixAutoUpdate = false;
    this.mesh.userData.castShadow = false;
    this.mesh.raycast = () => {};
  }

  /** Puts a text up. Returns the seconds it takes to read. */
  show(text: string, ink: number): number {
    this.length = typeset(text, this.columns);
    this.picture.fill(0);
    for (let x = 0; x < this.length; x++) for (let y = 0; y < 7; y++) if ((this.columns[x] >> y) & 1) this.picture[(y + 1) * WIDTH + x] = 255;
    this.texture.needsUpdate = true;
    this.ink.set(ink);
    this.shown = 0;
    // A long one starts with its first word up already, so nobody waits for it to arrive.
    this.shift = this.length <= STILL ? -Math.floor((COLUMNS - this.length) / 2) : -Math.floor(COLUMNS * 0.55);
    this.left = this.length <= STILL ? 3 : (this.length - this.shift) / SPEED;
    return this.left;
  }

  /** Has it been read? */
  get done(): boolean {
    return this.left <= 0;
  }

  update(dt: number, night: number): void {
    this.shown += dt;
    this.left -= dt;
    // Half a second to see where it begins, then off it goes.
    if (this.length > STILL && this.shown > 0.5) this.shift += dt * SPEED;
    this.run.x = this.shift;
    this.run.y = this.length;
    // Against the sun it needs all it has; by night the eye is open.
    this.run.z = 3.6 - 2.7 * night;
    this.run.w = Math.min(1, this.shown * 5) * Math.max(0, Math.min(1, (this.left + 0.25) * 4));
  }

  /** The text that can be read now, for tests and the harness: rows of bulbs, `#` for the ones that are on. */
  reading(): string {
    let out = '';
    for (let y = 0; y < 7; y++) {
      for (let x = 0; x < COLUMNS; x++) {
        const c = x + Math.floor(this.shift);
        out += c >= 0 && c < this.length && (this.columns[c] >> y) & 1 ? '#' : ' ';
      }
      out += '\n';
    }
    return out;
  }

  dispose(): void {
    this.texture.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** What outranks what. */
export const RANK = { idle: 0, trifle: 1, remark: 2, news: 3, fame: 4, story: 5 } as const;

/** A remark of the same weight waits until this one has been up so long (s). */
const POLITE = 7;

export class Speaker {
  /** What is up now. */
  text = '';
  rank = 0;
  private since = 0;
  private pause = 0;
  /** Seconds a story's text still has, over and over; and how long it takes to read once. */
  private hold = 0;
  private once = 0;
  private ink: number = INK.cream;
  private readonly bag: Item[] = [];
  private set: readonly string[] = [];
  private at = 0;
  private late = false;
  private begun = false;

  constructor(
    private readonly ticker: Ticker,
    private readonly random: () => number,
  ) {}

  /** Says `text` unless something weightier is up. */
  say(text: string, rank: number, ink: number = INK.mint): boolean {
    if (rank < this.rank || (rank === this.rank && this.since < POLITE)) return false;
    this.put(text, rank, ink);
    this.hold = 0;
    return true;
  }

  /** The story's own words: for about `seconds`, but never cut off in the middle; or read out twice. */
  tell(text: string, seconds?: number): void {
    this.once = this.put(text, RANK.story, INK.cream);
    this.hold = seconds ?? (this.ticker.length > STILL ? this.once * 2 + PAUSE : 6);
  }

  update(dt: number, night: number): void {
    this.late = night > 0.55;
    this.since += dt;
    this.hold -= dt;
    this.ticker.update(dt, night);
    if (!this.ticker.done && this.begun) return;
    this.pause += dt;
    if (this.pause < PAUSE && this.begun) return;
    // Once more, if there is time for most of it.
    if (this.rank === RANK.story && this.hold > this.once * 0.4) {
      this.put(this.text, RANK.story, this.ink);
      return;
    }
    this.put(this.next(), RANK.idle, INK.cream);
  }

  private put(text: string, rank: number, ink: number): number {
    this.text = text;
    this.rank = rank;
    this.ink = ink;
    this.since = this.pause = 0;
    this.begun = true;
    return this.ticker.show(text, ink);
  }

  /** The next of its own lines: every one of them once before any of them again. */
  private next(): string {
    if (this.at < this.set.length) return this.set[this.at++];
    if (this.bag.length === 0) {
      this.bag.push(...IDLE, ...(this.late ? LATE : EARLY));
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = Math.floor(this.random() * (i + 1));
        const x = this.bag[i];
        this.bag[i] = this.bag[j];
        this.bag[j] = x;
      }
    }
    const item = this.bag.pop()!;
    // It has got dark, or light, since the bag was filled.
    if ((this.late ? EARLY : LATE).includes(item)) return this.next();
    if (typeof item === 'string') return item;
    this.set = item;
    this.at = 1;
    return item[0];
  }
}
