/**
 * The mountain road: thirteen metres of painted canvas on a batten.
 *
 * It is painted here with a brush, more or less the way a scenic artist would (sky first, wet; then
 * the hills from far to near; then the road; then too many pines), and it hangs as cloth: a grid of
 * points held together by springs that ropes hold up by its top edge. As long as nobody lets go of the
 * ropes nothing is worked out; when they do, it falls the way canvas falls, from one end.
 */
import * as THREE from 'three';
import { mulberry32 } from '../core/rng';
import { PaintedTexture, easel } from '../render/canvases';
import { LAMPS, LIGHT_GLSL, LIGHT_UNIFORMS, type StudioLight } from './light';

/** Its size (m), where its batten hangs, and the grid. */
export const CANVAS = { w: 13.2, h: 5.9, y: 6.05, z: -6.3 } as const;
const NU = 36;
const NV = 15;
const N = (NU + 1) * (NV + 1);

const VERT = /* glsl */ `
varying vec3 vAt;
varying vec3 vN;
varying vec2 vUv;
void main() {
  vUv = uv;
  vN = mat3(modelMatrix) * normal;
  vec4 at = modelMatrix * vec4(position, 1.0);
  vAt = at.xyz;
  gl_Position = projectionMatrix * viewMatrix * at;
}
`;

const FRAG = /* glsl */ `
varying vec3 vAt;
varying vec3 vN;
varying vec2 vUv;
uniform sampler2D uPaint;
uniform sampler2D uBack;
${LIGHT_UNIFORMS}
${LIGHT_GLSL}
void main() {
  vec3 N = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 front = texture2D(uPaint, vUv).rgb;
  vec3 color = front;
  if (!gl_FrontFacing) {
    // From behind: raw linen, a stencil, and the ghost of the picture soaked through.
    vec4 b = texture2D(uBack, vec2(1.0 - vUv.x, vUv.y));
    color = mix(vec3(0.42, 0.35, 0.25) * (0.8 + 0.35 * dot(front, vec3(0.333))), vec3(0.06, 0.05, 0.05), b.a);
  }
  vec3 light = uFill[0] * 0.5 + uFill[1] * 0.5, through = vec3(0.0), dir;
  for (int i = 0; i < ${LAMPS}; i++) {
    if (uLampLight[i].w * (uLampLight[i].r + uLampLight[i].g + uLampLight[i].b) < 1e-4) continue;
    light += lampOn(i, vAt, N, 0.25, dir) * carShadow(vAt, dir, 0.6);
    through += lampOn(i, vAt, -N, 0.1, dir);
  }
  light += uDawnLight * max(dot(N, uDawnDir), 0.0);
  through += uDawnLight * max(-dot(N, uDawnDir), 0.0);
  light += headsOn(vAt, N) * 0.7;
  gl_FragColor = sane(vec4(color * light + mix(front, vec3(0.8, 0.6, 0.4), 0.4) * through * 0.22, 1.0));
}
`;

export class Backdrop {
  readonly mesh: THREE.Mesh;
  /** The pole it hangs from, for whoever holds the ropes. */
  readonly material: THREE.ShaderMaterial;
  private readonly at = new Float32Array(N * 3);
  private readonly was = new Float32Array(N * 3);
  /** When each point of the top edge is let go (s after the fall began). */
  private readonly free = new Float32Array(NU + 1);
  private readonly links: Uint16Array;
  private readonly rest: Float32Array;
  private falling = -1;
  private spare = 0;
  /** Which way is down for it, in the platform's frame (m/s²). */
  readonly down = new THREE.Vector3(0, -9.8, 0);
  private readonly geometry: THREE.BufferGeometry;

  constructor(light: StudioLight, private readonly edge: { x: number; z: number }) {
    this.geometry = new THREE.PlaneGeometry(CANVAS.w, CANVAS.h, NU, NV);
    const paint = painting();
    const back = stencil();
    this.material = new THREE.ShaderMaterial({
      name: 'studio-canvas',
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: THREE.DoubleSide,
      toneMapped: false,
      uniforms: { ...(light as unknown as Record<string, THREE.IUniform>), uPaint: { value: paint }, uBack: { value: back } },
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'studio-canvas';
    this.mesh.frustumCulled = false;
    const links: number[] = [];
    const rest: number[] = [];
    const dx = CANVAS.w / NU;
    const dy = CANVAS.h / NV;
    const id = (i: number, j: number) => j * (NU + 1) + i;
    for (let j = 0; j <= NV; j++) {
      for (let i = 0; i <= NU; i++) {
        if (i < NU) links.push(id(i, j), id(i + 1, j)), rest.push(dx);
        if (j < NV) links.push(id(i, j), id(i, j + 1)), rest.push(dy);
        if (i < NU && j < NV) {
          links.push(id(i, j), id(i + 1, j + 1), id(i + 1, j), id(i, j + 1));
          rest.push(Math.hypot(dx, dy), Math.hypot(dx, dy));
        }
      }
    }
    this.links = Uint16Array.from(links);
    this.rest = Float32Array.from(rest);
    this.hang();
  }

  /** Back up, as if nothing had happened. */
  hang(): void {
    this.falling = -1;
    const { at, was } = this;
    for (let j = 0; j <= NV; j++) {
      for (let i = 0; i <= NU; i++) {
        const k = (j * (NU + 1) + i) * 3;
        const u = i / NU;
        const v = j / NV;
        // It hangs in shallow folds from its ropes, and its foot does not quite touch the boards.
        at[k] = (u - 0.5) * CANVAS.w * (1 - 0.008 * v);
        at[k + 1] = CANVAS.y - v * CANVAS.h - 0.035 * Math.sin(u * Math.PI * 9) ** 2 * (1 - v);
        at[k + 2] = CANVAS.z + (0.05 + 0.06 * v) * Math.sin(u * 31 + 1.2 * Math.sin(v * 3)) * (0.35 + 0.65 * v) + 0.05 * Math.sin(u * 11 + v * 2);
      }
    }
    was.set(at);
    this.write();
  }

  /** Let go of the ropes, one after another from one end (−1: its left, seen from the front). */
  drop(from = -1, seconds = 0.9): void {
    this.falling = 0;
    this.spare = 0;
    for (let i = 0; i <= NU; i++) {
      const u = from < 0 ? i / NU : 1 - i / NU;
      // (Nine ropes: each takes its stretch of canvas with it.)
      this.free[i] = (Math.floor(u * 8.99) / 8) ** 0.8 * seconds;
    }
  }

  update(dt: number): void {
    if (this.falling < 0 || this.falling > 14) return;
    this.spare = Math.min(this.spare + dt, 0.1);
    while (this.spare >= 1 / 60) {
      this.spare -= 1 / 60;
      this.falling += 1 / 60;
      this.step(1 / 60);
    }
    this.write();
  }

  private step(h: number): void {
    const { at, was, links, rest, down, edge } = this;
    const gx = down.x * h * h;
    const gy = down.y * h * h;
    const gz = down.z * h * h;
    for (let k = 0; k < N; k++) {
      const o = k * 3;
      const held = k <= NU && this.falling < this.free[k];
      if (held) continue;
      const on = at[o + 1] < 0.035 && Math.abs(at[o]) < edge.x && Math.abs(at[o + 2]) < edge.z;
      // Cloth is mostly air: it reaches a speed and keeps it.
      const drag = on ? 0.7 : 0.978;
      const vx = (at[o] - was[o]) * drag;
      const vy = (at[o + 1] - was[o + 1]) * drag;
      const vz = (at[o + 2] - was[o + 2]) * drag;
      was[o] = at[o];
      was[o + 1] = at[o + 1];
      was[o + 2] = at[o + 2];
      at[o] += vx + gx;
      at[o + 1] += vy + gy;
      at[o + 2] += vz + gz + Math.sin(k * 0.37 + this.falling * 5) * 0.0006;
    }
    for (let round = 0; round < 6; round++) {
      for (let l = 0; l < rest.length; l++) {
        const a = links[l * 2] * 3;
        const b = links[l * 2 + 1] * 3;
        const x = at[b] - at[a];
        const y = at[b + 1] - at[a + 1];
        const z = at[b + 2] - at[a + 2];
        const d = Math.sqrt(x * x + y * y + z * z) || 1e-6;
        // Canvas does not stretch, but it folds without a word.
        if (d <= rest[l]) continue;
        const heldA = a <= NU * 3 && this.falling < this.free[a / 3];
        const heldB = b <= NU * 3 && this.falling < this.free[b / 3];
        if (heldA && heldB) continue;
        const k = (d - rest[l]) / d;
        const ka = heldA ? 0 : heldB ? k : k * 0.5;
        const kb = heldB ? 0 : heldA ? k : k * 0.5;
        at[a] += x * ka;
        at[a + 1] += y * ka;
        at[a + 2] += z * ka;
        at[b] -= x * kb;
        at[b + 1] -= y * kb;
        at[b + 2] -= z * kb;
      }
      for (let o = 0; o < N * 3; o += 3) if (at[o + 1] < 0.03 && Math.abs(at[o]) < edge.x && Math.abs(at[o + 2]) < edge.z) at[o + 1] = 0.03 + 0.012 * ((o * 7) % 5);
    }
  }

  private write(): void {
    const p = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    (p.array as Float32Array).set(this.at);
    p.needsUpdate = true;
    this.geometry.computeVertexNormals();
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    (this.material.uniforms.uPaint.value as THREE.Texture).dispose();
    (this.material.uniforms.uBack.value as THREE.Texture).dispose();
  }
}

type Paint = CanvasRenderingContext2D;

function sheet(name: string, w: number, h: number, draw: (g: Paint) => void): THREE.Texture {
  // (Tests run without a document; there the canvas stays blank.)
  if (typeof document === 'undefined') {
    const t = new THREE.DataTexture(new Uint8Array([200, 190, 170, 255]), 1, 1);
    t.needsUpdate = true;
    return t;
  }
  const paint = (): HTMLCanvasElement => {
    const g = easel(w, h);
    draw(g);
    return g.canvas;
  };
  const t = new PaintedTexture(name, paint);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.give(paint());
  return t;
}

function stencil(): THREE.Texture {
  return sheet('studio-stencil', 1024, 460, (g) => {
    g.clearRect(0, 0, 1024, 460);
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.font = '900 92px Impact, "Arial Black", sans-serif';
    g.fillText('HILL No. 4', 512, 170);
    g.font = '700 40px "Arial Black", sans-serif';
    g.fillText('(HILLS 1 TO 3: SEE BILL)', 512, 236);
    g.fillText('THIS SIDE BACK', 512, 330);
  });
}

/** The picture itself. */
function painting(): THREE.Texture {
  const W = 1536;
  const H = 688;
  return sheet('studio-hill', W, H, (g) => {
    const rnd = mulberry32(41);
    const r = (a: number, b: number) => a + (b - a) * rnd();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${h}, ${s}%, ${l}%, ${a})`;
    const dab = (x: number, y: number, l: number, a: number, w: number, c: string, bow = 0.12) => {
      g.strokeStyle = c;
      g.lineWidth = w;
      g.beginPath();
      const dx = Math.cos(a) * l * 0.5;
      const dy = Math.sin(a) * l * 0.5;
      g.moveTo(x - dx, y - dy);
      g.quadraticCurveTo(x - dy * bow * 2, y + dx * bow * 2, x + dx, y + dy);
      g.stroke();
    };
    // Primer, then a sky from the top down while it is wet.
    g.fillStyle = '#d9c7a4';
    g.fillRect(0, 0, W, H);
    const skyAt = (t: number) => [204 - 172 * t ** 2.4, 62 + 16 * t, 48 + 30 * t] as const;
    for (let i = 0; i < 900; i++) {
      const t = (i / 900) ** 0.9;
      const [h, s, l] = skyAt(t);
      dab(r(-40, W + 40), t * H * 0.66 + r(-14, 14), r(120, 330), r(-0.06, 0.06), r(16, 34), hsl(h < 60 ? Math.max(h, 30) : h, s, l + r(-3.5, 3.5), 0.75));
    }
    // The sun, laid on thick, and its light in rings.
    const sx = W * 0.735;
    const sy = H * 0.3;
    for (let i = 14; i > 0; i--) {
      for (let k = 0; k < i * 5; k++) {
        const a = r(0, 6.283);
        const d = 40 + i * 11 + r(-6, 6);
        dab(sx + Math.cos(a) * d, sy + Math.sin(a) * d, r(26, 60), a + 1.57, r(7, 13), hsl(42, 92, 88 - i * 1.6, 0.28), 0.3);
      }
    }
    g.fillStyle = '#fff4cf';
    g.beginPath();
    g.arc(sx, sy, 42, 0, 7);
    g.fill();
    for (let i = 0; i < 40; i++) dab(sx + r(-22, 22), sy + r(-22, 22), r(14, 34), r(0, 3), 7, i % 3 ? '#fffbe9' : '#ffe9a8');
    // Clouds: three, all the same way up.
    for (const [cx, cy, k] of [[0.2, 0.2, 1], [0.47, 0.12, 0.7], [0.93, 0.17, 0.62]] as const) {
      for (let i = 0; i < 46; i++) {
        const u = r(-1, 1);
        const v = r(0, 1) * (1 - u * u) ** 0.5;
        dab(cx * W + u * 130 * k, cy * H - v * 62 * k + 18 * k, r(34, 70) * k, r(-0.25, 0.25), r(15, 26) * k, v < 0.22 ? 'rgba(186,196,222,0.6)' : `rgba(255,${246 + r(-6, 6)},${236 + r(-10, 8)},0.72)`, -0.25);
      }
    }
    // Ranges from far to near, each with its light side.
    const ridge = (base: number, amp: number, rough: number, seed: number) => (x: number) => {
      let y = 0;
      for (let o = 0; o < 5; o++) y += (Math.sin(x * rough * 2 ** o + seed * (o + 1.7)) * amp) / 1.9 ** o;
      return base - Math.abs(y);
    };
    const range = (f: (x: number) => number, hue: number, sat: number, light: number, snow: number, floor: number) => {
      g.fillStyle = hsl(hue, sat, light);
      g.beginPath();
      g.moveTo(-10, floor);
      for (let x = -10; x <= W + 10; x += 6) g.lineTo(x, f(x));
      g.lineTo(W + 10, floor);
      g.fill();
      for (let i = 0; i < 620; i++) {
        const x = r(0, W);
        const top = f(x);
        const y = top + r(4, 1) * 2 + r(0, 1) ** 1.6 * (floor - top);
        const slope = Math.atan2(f(x + 14) - f(x - 14), 28);
        const lit = slope < 0 ? -5 : 7;
        dab(x, y, r(18, 52), slope * 0.7 + r(-0.2, 0.2) + (slope < 0 ? -0.5 : 0.5), r(6, 13), hsl(hue + r(-6, 6), sat + r(-6, 6), light + lit + r(-3, 3), 0.55));
      }
      if (snow) for (let i = 0; i < 260; i++) {
        const x = r(0, W);
        const top = f(x);
        const y = top + r(2, snow);
        if (top > H * 0.4 || y > top + (H * 0.43 - top) * 0.7) continue;
        const slope = Math.atan2(f(x + 14) - f(x - 14), 28);
        dab(x, y, r(10, 26), slope + r(-0.15, 0.15), r(5, 9), slope < 0 ? 'rgba(214,222,244,0.8)' : 'rgba(255,250,240,0.92)');
      }
    };
    range(ridge(H * 0.56, 118, 0.0042, 2.1), 226, 30, 58, 46, H * 0.72);
    range(ridge(H * 0.62, 74, 0.0061, 5.3), 200, 28, 44, 0, H * 0.76);
    range(ridge(H * 0.67, 40, 0.0052, 8.8), 158, 34, 36, 0, H * 0.84);
    // The meadow this is all about.
    const hill = (x: number) => H * 0.755 - 62 * Math.sin((x / W) * Math.PI) ** 1.4 + 9 * Math.sin(x * 0.012);
    g.fillStyle = hsl(92, 44, 42);
    g.beginPath();
    g.moveTo(-10, H);
    for (let x = -10; x <= W + 10; x += 8) g.lineTo(x, hill(x));
    g.lineTo(W + 10, H);
    g.fill();
    for (let i = 0; i < 1700; i++) {
      const x = r(0, W);
      const t = r(0, 1);
      const y = hill(x) + 4 + t * (H - hill(x));
      dab(x, y, r(14, 40) * (0.6 + t), r(-0.35, 0.35) - 0.1, r(5, 12) * (0.5 + t * 0.8), hsl(r(76, 112), r(40, 58), 34 + 14 * (1 - t) + r(-6, 9), 0.62));
    }
    // The road: from the front of the car up over the hill, narrower as it goes, in three bends.
    const mid = (t: number) => W * (0.5 + 0.17 * Math.sin(t * 7.4) * t * (1.12 - t) * 1.7);
    const high = (t: number) => H * 1.02 - (H * 1.02 - hill(W * 0.5) - 3) * (1 - (1 - t) ** 1.75);
    const half = (t: number) => 172 * (1 - t) ** 2.1 + 4;
    const strip = (k0: number, k1: number, c: string) => {
      g.fillStyle = c;
      g.beginPath();
      for (let i = 0; i <= 60; i++) g.lineTo(mid(i / 60) + half(i / 60) * k0, high(i / 60));
      for (let i = 60; i >= 0; i--) g.lineTo(mid(i / 60) + half(i / 60) * k1, high(i / 60));
      g.fill();
    };
    strip(-1.16, 1.16, '#e8dcb8');
    strip(-1, 1, '#4a4c5c');
    for (let i = 0; i < 700; i++) {
      const t = r(0, 0.97);
      const k = r(-0.96, 0.96);
      dab(mid(t) + k * half(t), high(t), (16 + 60 * (1 - t) ** 2) * r(0.5, 1.2), r(-0.12, 0.12), 2 + 9 * (1 - t) ** 1.6, hsl(236, 10, 33 + r(-4, 7), 0.5));
    }
    for (let i = 0; i < 15; i++) {
      const t0 = 1 - (1 - i / 15) ** 1.25;
      const t1 = 1 - (1 - (i + 0.55) / 15) ** 1.25;
      g.fillStyle = '#ffd257';
      g.beginPath();
      const w = 0.032;
      g.moveTo(mid(t0) - half(t0) * w - 1, high(t0));
      g.lineTo(mid(t0) + half(t0) * w + 1, high(t0));
      g.lineTo(mid(t1) + half(t1) * w + 0.6, high(t1));
      g.lineTo(mid(t1) - half(t1) * w - 0.6, high(t1));
      g.fill();
    }
    // Pines, biggest in front, each in the same four strokes a side.
    const pines: [number, number, number][] = [];
    for (let i = 0; i < 64; i++) {
      const x = r(0, W);
      const t = r(0, 1) ** 1.5;
      const y = hill(x) + 6 + t * (H - hill(x)) * 0.8;
      if (Math.abs(x - W / 2) < 150 + 170 * t) continue;
      pines.push([x, y, 40 + 150 * t + r(-8, 14)]);
    }
    pines.sort((a, b) => a[1] - b[1]);
    for (const [x, y, h] of pines) {
      dab(x, y - h * 0.05, h * 0.14, 1.57, h * 0.06, '#4b3323', 0);
      for (let j = 0; j < 9; j++) {
        const t = j / 9;
        const w = h * 0.3 * (1 - t) + h * 0.03;
        const yy = y - h * (0.1 + 0.86 * t);
        for (const s of [-1, 1]) dab(x + s * w * 0.42, yy + w * 0.2, w, s * 0.5, h * 0.075, hsl(150 + r(-8, 10), 38, s > 0 ? 34 - 6 * t + r(-3, 3) : 22 + r(-3, 3), 0.94), s * 0.15);
      }
      dab(x, y - h, h * 0.1, 1.57, h * 0.03, hsl(150, 38, 30));
    }
    // Flowers. The client asked for flowers.
    for (let i = 0; i < 240; i++) {
      const x = r(0, W);
      const y = r(H * 0.86, H);
      if (Math.abs(x - mid(0.05)) < 250) continue;
      g.fillStyle = ['#ff6b57', '#fff3dc', '#ffc23d', '#ff9ac1'][Math.floor(r(0, 4))];
      g.beginPath();
      g.arc(x, y, r(2.5, 6), 0, 7);
      g.fill();
    }
    // Where the paint stops: bare canvas, pencil, eyelets, and somebody trying a brush.
    g.strokeStyle = 'rgba(217,199,164,0.95)';
    g.lineWidth = 34;
    g.strokeRect(0, 0, W, H);
    for (let i = 0; i < 260; i++) {
      const s = Math.floor(r(0, 4));
      const p = r(0, 1);
      const x = s < 2 ? p * W : s === 2 ? r(12, 26) : W - r(12, 26);
      const y = s === 0 ? r(12, 26) : s === 1 ? H - r(12, 26) : p * H;
      const k = g.getImageData(Math.min(W - 40, Math.max(40, x)), Math.min(H - 40, Math.max(40, y)), 1, 1).data;
      dab(x, y, r(10, 34), s < 2 ? r(-0.2, 0.2) : 1.57 + r(-0.2, 0.2), r(5, 11), `rgba(${k[0]},${k[1]},${k[2]},0.85)`);
    }
    g.fillStyle = '#6b5a3c';
    for (let i = 0; i < 19; i++) {
      g.beginPath();
      g.arc(((i + 0.5) / 19) * W, 9, 5, 0, 7);
      g.fill();
    }
  });
}
