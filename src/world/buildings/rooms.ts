/**
 * The pictures behind the city's windows (facade.ts, `fcRoom`): one atlas of back walls of offices, homes, workshops,
 * lobbies and shops, and of people and things that stand in rooms. Drawn with rectangles and circles at load, off the
 * main thread where that is possible (signs/worker.ts), so nothing is downloaded.
 *
 * A tile is a back wall seen square on, the room's whole width by its whole height. Red, green and blue are the
 * picture; alpha says how much of a pixel keeps its own colour: where it is 0 the shader paints the wall in the room's
 * colour (times the picture's, so wallpaper and shading survive), which makes a few dozen tiles into thousands of
 * rooms. A canvas premultiplies its alpha, so the two are drawn on canvases of their own and put together here.
 */
import { Rng } from '../../core/rng';
import { DISPLAYS, ROOM_ATLAS, type Display } from './facade';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Pixels along a tile's side. */
export const ROOM_TILE = 128;

/** A pen for one tile: 0…1 across, 0…1 up from the floor. `wall` paints wallpaper (the room's colour still shows). */
class Pen {
  constructor(
    private readonly rgb: Ctx,
    private readonly mask: Ctx,
    private readonly s: number,
    readonly rng: Rng,
  ) {}
  private at(c: Ctx, x: number, y: number, w: number, h: number): void {
    c.fillRect(x * this.s, (1 - y - h) * this.s, w * this.s, h * this.s);
  }
  wall(x: number, y: number, w: number, h: number, colour: string): void {
    this.rgb.fillStyle = colour;
    this.at(this.rgb, x, y, w, h);
  }
  r(x: number, y: number, w: number, h: number, colour: string): this {
    this.rgb.fillStyle = colour;
    this.at(this.rgb, x, y, w, h);
    this.mask.fillStyle = '#fff';
    this.at(this.mask, x, y, w, h);
    return this;
  }
  /** A box with a lighter top edge and a darker foot: reads as solid at a few pixels. */
  box(x: number, y: number, w: number, h: number, colour: string): this {
    this.r(x, y, w, h, colour);
    this.r(x, y + h - 0.012, w, 0.012, 'rgba(255,255,255,0.35)');
    this.r(x, y, w, 0.014, 'rgba(0,0,0,0.35)');
    return this;
  }
  o(x: number, y: number, rx: number, colour: string, ry = rx): this {
    for (const [c, f] of [[this.rgb, colour], [this.mask, '#fff']] as const) {
      c.fillStyle = f;
      c.beginPath();
      c.ellipse(x * this.s, (1 - y) * this.s, rx * this.s, ry * this.s, 0, 0, Math.PI * 2);
      c.fill();
    }
    return this;
  }
  p(points: readonly (readonly [number, number])[], colour: string): this {
    for (const [c, f] of [[this.rgb, colour], [this.mask, '#fff']] as const) {
      c.fillStyle = f;
      c.beginPath();
      points.forEach(([x, y], i) => (i ? c.lineTo(x * this.s, (1 - y) * this.s) : c.moveTo(x * this.s, (1 - y) * this.s)));
      c.fill();
    }
    return this;
  }
  l(points: readonly (readonly [number, number])[], w: number, colour: string): this {
    for (const [c, f] of [[this.rgb, colour], [this.mask, '#fff']] as const) {
      c.strokeStyle = f;
      c.lineWidth = w * this.s;
      c.lineCap = c.lineJoin = 'round';
      c.beginPath();
      points.forEach(([x, y], i) => (i ? c.lineTo(x * this.s, (1 - y) * this.s) : c.moveTo(x * this.s, (1 - y) * this.s)));
      c.stroke();
    }
    return this;
  }
  /** A framed picture of something abstract, and the shade it throws. */
  art(x: number, y: number, w: number, h: number): this {
    const { rng } = this;
    this.wall(x + 0.012, y - 0.018, w, h, 'rgba(0,0,0,0.25)');
    this.r(x, y, w, h, rng.pick(['#3a2a1e', '#e9e0cc', '#8c6a3c']));
    this.r(x + 0.012, y + 0.012, w - 0.024, h - 0.024, rng.pick(PALE));
    this.r(x + 0.012, y + 0.012, w - 0.024, (h - 0.024) * rng.range(0.25, 0.5), rng.pick(BRIGHT));
    return this.o(x + w * rng.range(0.3, 0.7), y + h * 0.62, Math.min(w, h) * 0.16, rng.pick(BRIGHT));
  }
  shelf(x: number, y: number, w: number, colour = '#6b4a2e'): this {
    this.wall(x, y - 0.03, w, 0.02, 'rgba(0,0,0,0.3)');
    return this.r(x, y - 0.014, w, 0.016, colour);
  }
  /** A row of things on a shelf at y. */
  row(x: number, y: number, w: number, each: number, h: [number, number], colours: readonly string[], gap = 0.15): this {
    const { rng } = this;
    for (let q = x; q < x + w - each * 0.5; q += each) if (!rng.chance(gap)) this.r(q, y, each * 0.84, rng.range(h[0], h[1]), rng.pick(colours));
    return this;
  }
  plant(x: number, y: number, size: number, pot = '#c86a48'): this {
    const { rng } = this;
    for (let i = 0; i < 9; i++) this.o(x + rng.range(-0.5, 0.5) * size, y + size * rng.range(0.55, 1.35), size * rng.range(0.16, 0.3), rng.pick(['#2f6b3a', '#3f8546', '#27562f', '#5a9a4a']));
    return this.p([[x - size * 0.24, y + size * 0.42], [x + size * 0.24, y + size * 0.42], [x + size * 0.17, y], [x - size * 0.17, y]], pot);
  }
  lampOn(x: number, y: number, h: number): this {
    this.r(x - 0.006, y, 0.012, h, '#2b2b2b');
    return this.p([[x - 0.06, y + h], [x + 0.06, y + h], [x + 0.036, y + h + 0.09], [x - 0.036, y + h + 0.09]], '#fff0c4');
  }
  screen(x: number, y: number, w: number, h: number, colour: string): this {
    this.r(x - 0.012, y - 0.012, w + 0.024, h + 0.024, '#15181d');
    return this.r(x, y, w, h, colour);
  }
}

const BRIGHT = ['#d8503f', '#2b8c8a', '#3f74b8', '#e2b64a', '#6aa35a', '#b7568c', '#f0ece0', '#27405e'] as const;
const PALE = ['#f3ead6', '#cfe0e6', '#f0d3c0', '#d7e3c8', '#e6dcef'] as const;
const BOOKS = ['#7c2f2a', '#2f5a6b', '#8a6a35', '#3c5a3a', '#5a3a5e', '#c8b48a', '#27344f', '#a34a35'] as const;

type Tile = (p: Pen) => void;

const desk = (p: Pen, x: number, w = 0.26): void => {
  p.box(x, 0.24, w, 0.03, '#b58a5a').r(x + 0.01, 0, 0.02, 0.24, '#4a4a4a').r(x + w - 0.03, 0, 0.02, 0.24, '#4a4a4a');
  p.screen(x + w * 0.3, 0.3, w * 0.42, 0.11, p.rng.pick(['#9fd0e6', '#d6ecf4', '#8fc7a8']));
  p.r(x + w * 0.48, 0.27, 0.02, 0.03, '#333').box(x + w * 0.3, 0.02, w * 0.36, 0.2, '#39424c');
};

const OFFICES: Tile[] = [
  (p) => {
    // A meeting room whose chart is going the wrong way.
    p.r(0.2, 0.42, 0.6, 0.34, '#f6f6f2').l([[0.26, 0.7], [0.38, 0.64], [0.48, 0.66], [0.6, 0.52], [0.74, 0.46]], 0.014, '#d8503f');
    p.box(0.12, 0.22, 0.76, 0.035, '#8a5f3a');
    for (const x of [0.16, 0.34, 0.52, 0.7]) p.box(x, 0.08, 0.11, 0.24, '#2f4a5a');
  },
  (p) => {
    desk(p, 0.06);
    desk(p, 0.4);
    desk(p, 0.74, 0.22);
    p.art(0.1, 0.55, 0.16, 0.2).art(0.62, 0.55, 0.24, 0.18);
  },
  (p) => {
    for (const y of [0.14, 0.32, 0.5, 0.68]) p.shelf(0.05, y, 0.6).row(0.06, y, 0.57, 0.034, [0.1, 0.13], ['#d8d2c4', '#d8503f', '#3f74b8', '#e8e4da', '#2b8c8a'], 0.08);
    p.plant(0.82, 0, 0.22, '#e8e4da');
  },
  (p) => {
    // The server room.
    for (const x of [0.08, 0.3, 0.52, 0.74]) {
      p.box(x, 0.02, 0.17, 0.74, '#1c222b');
      for (let y = 0.08; y < 0.72; y += 0.05) p.r(x + 0.02, y, 0.13, 0.03, '#2c3542').r(x + 0.03 + 0.1 * p.rng.next(), y + 0.01, 0.012, 0.012, p.rng.pick(['#7cf0a0', '#ffd36a', '#7cd0ff']));
    }
  },
  (p) => {
    // Cabinets, a clock, a poster with a mountain on it.
    for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) p.box(0.06 + i * 0.11, 0.02 + j * 0.14, 0.1, 0.13, '#8d9aa0').r(0.095 + i * 0.11, 0.08 + j * 0.14, 0.03, 0.012, '#4a555c');
    p.o(0.2, 0.72, 0.075, '#2b2b2b').o(0.2, 0.72, 0.062, '#f6f3ea').l([[0.2, 0.72], [0.2, 0.765]], 0.01, '#222').l([[0.2, 0.72], [0.235, 0.71]], 0.01, '#222');
    p.r(0.66, 0.42, 0.26, 0.34, '#22364f').p([[0.68, 0.5], [0.79, 0.7], [0.9, 0.5]], '#e8eef2').r(0.68, 0.44, 0.22, 0.03, '#f6f3ea');
  },
  (p) => {
    // The kitchenette nobody cleans.
    p.box(0.06, 0, 0.6, 0.28, '#e9e2d2').r(0.06, 0.28, 0.6, 0.02, '#5a5148').box(0.06, 0.52, 0.6, 0.2, '#e9e2d2');
    for (const x of [0.21, 0.36, 0.51]) p.r(x, 0, 0.006, 0.28, '#b9ae9a').r(x, 0.52, 0.006, 0.2, '#b9ae9a');
    p.box(0.1, 0.3, 0.09, 0.14, '#2b2b2b').box(0.48, 0.3, 0.12, 0.09, '#d8d8d8');
    p.box(0.74, 0, 0.2, 0.72, '#c23b36').r(0.77, 0.26, 0.11, 0.4, '#1b2026').row(0.775, 0.3, 0.1, 0.02, [0.03, 0.04], BRIGHT).row(0.775, 0.42, 0.1, 0.02, [0.03, 0.04], BRIGHT).row(0.775, 0.54, 0.1, 0.02, [0.03, 0.04], BRIGHT);
  },
  (p) => {
    // A corner office with a very large painting of a very small boat.
    p.r(0.2, 0.4, 0.6, 0.38, '#8c6a3c').r(0.22, 0.42, 0.56, 0.34, '#9fc4d8').r(0.22, 0.42, 0.56, 0.12, '#2f6a86').p([[0.48, 0.545], [0.54, 0.545], [0.53, 0.525], [0.49, 0.525]], '#7a3a2a').p([[0.51, 0.55], [0.51, 0.61], [0.545, 0.55]], '#fff');
    p.box(0.24, 0.02, 0.52, 0.24, '#5a3a26').box(0.42, 0.26, 0.16, 0.2, '#3a2420').plant(0.1, 0, 0.2);
  },
  (p) => {
    for (const y of [0.0, 0.2]) for (const x of [0.04, 0.29, 0.54, 0.79]) p.box(x, y, 0.2, 0.17, '#6f8791').r(x + 0.02, y + 0.03, 0.16, 0.1, '#8aa2ac');
    p.r(0.1, 0.5, 0.8, 0.24, '#cfd8d8').r(0.12, 0.52, 0.76, 0.2, '#f2f5f3');
    for (let i = 0; i < 14; i++) p.r(0.14 + 0.7 * p.rng.next(), 0.54 + 0.14 * p.rng.next(), 0.035, 0.035, p.rng.pick(['#f7e27a', '#f2a0a6', '#a8d8c0']));
  },
];

const sofa = (p: Pen, x: number, w: number, colour: string): void => {
  p.box(x, 0.06, w, 0.16, colour).box(x + 0.02, 0.18, w - 0.04, 0.16, colour).box(x - 0.03, 0.06, 0.05, 0.22, colour).box(x + w - 0.02, 0.06, 0.05, 0.22, colour);
  p.r(x + w * 0.12, 0.2, 0.09, 0.08, p.rng.pick(BRIGHT)).r(x + w * 0.7, 0.2, 0.09, 0.08, p.rng.pick(BRIGHT));
};

const HOMES: Tile[] = [
  (p) => {
    sofa(p, 0.2, 0.5, '#3f7f86');
    p.art(0.3, 0.5, 0.3, 0.22).lampOn(0.86, 0, 0.44);
  },
  (p) => {
    // A kitchen.
    p.box(0.04, 0, 0.66, 0.28, '#6d9a86').r(0.04, 0.28, 0.66, 0.022, '#efe8d8').box(0.04, 0.54, 0.4, 0.22, '#6d9a86');
    for (const x of [0.17, 0.3, 0.43, 0.56]) p.r(x, 0, 0.006, 0.28, '#4f7565');
    p.box(0.5, 0.3, 0.12, 0.05, '#2b2b2b').r(0.48, 0.62, 0.16, 0.1, '#c9ced0').box(0.76, 0, 0.18, 0.62, '#eef0ee').r(0.78, 0.36, 0.012, 0.12, '#8a8f92').row(0.08, 0.302, 0.34, 0.05, [0.04, 0.09], BRIGHT, 0.4);
  },
  (p) => {
    // A bedroom.
    p.box(0.22, 0.04, 0.56, 0.2, '#e8ddd0').box(0.22, 0.2, 0.56, 0.18, '#7a5236').r(0.27, 0.2, 0.2, 0.08, '#fff').r(0.53, 0.2, 0.2, 0.08, '#fff').r(0.22, 0.08, 0.56, 0.08, p.rng.pick(BRIGHT));
    p.art(0.38, 0.5, 0.24, 0.18).lampOn(0.12, 0.16, 0.14).box(0.06, 0, 0.12, 0.16, '#7a5236').lampOn(0.88, 0.16, 0.14).box(0.82, 0, 0.12, 0.16, '#7a5236');
  },
  (p) => {
    for (const y of [0.05, 0.21, 0.37, 0.53, 0.69]) p.shelf(0.04, y, 0.92, '#5a3c26').row(0.05, y, 0.88, 0.024, [0.09, 0.125], BOOKS, 0.1);
    p.r(0.03, 0.03, 0.014, 0.8, '#5a3c26').r(0.956, 0.03, 0.014, 0.8, '#5a3c26').r(0.49, 0.03, 0.014, 0.8, '#5a3c26');
  },
  (p) => {
    // Television.
    p.box(0.2, 0.06, 0.6, 0.12, '#4a3526').screen(0.26, 0.26, 0.48, 0.27, '#4aa3d8').r(0.26, 0.26, 0.48, 0.09, '#3f9a52').o(0.44, 0.36, 0.018, '#fff').plant(0.1, 0, 0.17).art(0.8, 0.5, 0.14, 0.18);
  },
  (p) => {
    // Dinner for four.
    p.box(0.22, 0.24, 0.56, 0.03, '#9a6a40').r(0.28, 0, 0.03, 0.24, '#7a5230').r(0.69, 0, 0.03, 0.24, '#7a5230');
    for (const x of [0.12, 0.78]) p.box(x, 0, 0.1, 0.2, '#c8563f').box(x, 0.2, 0.03 + 0.07 * Number(x > 0.5) * 0, 0.2, '#c8563f');
    p.l([[0.5, 1], [0.5, 0.66]], 0.008, '#222').p([[0.4, 0.58], [0.6, 0.58], [0.54, 0.67], [0.46, 0.67]], '#d8503f').o(0.5, 0.58, 0.04, '#fff3cc').row(0.3, 0.27, 0.4, 0.1, [0.03, 0.07], ['#f6f3ea', '#e2b64a', '#6aa35a']).art(0.06, 0.52, 0.2, 0.2);
  },
  (p) => {
    // A child's room, with a planet over the bunk.
    p.box(0.06, 0.04, 0.44, 0.1, '#e2b64a').box(0.06, 0.4, 0.44, 0.08, '#e2b64a').r(0.06, 0, 0.03, 0.62, '#b98a2f').r(0.47, 0, 0.03, 0.62, '#b98a2f').r(0.09, 0.14, 0.38, 0.06, '#3f74b8').r(0.09, 0.48, 0.38, 0.06, '#d8503f');
    p.o(0.74, 0.66, 0.085, '#e08a5a').l([[0.62, 0.62], [0.86, 0.7]], 0.014, '#f3ead6').box(0.6, 0, 0.3, 0.16, '#f3ead6').row(0.61, 0.16, 0.28, 0.05, [0.04, 0.1], BRIGHT);
  },
  (p) => {
    // An upright piano and the sheet music it is waiting for.
    p.box(0.22, 0, 0.52, 0.46, '#33201a').r(0.2, 0.2, 0.56, 0.05, '#1c100c').r(0.23, 0.215, 0.5, 0.02, '#f6f3ea').r(0.4, 0.3, 0.16, 0.1, '#f6f3ea').box(0.38, 0, 0.2, 0.13, '#5a3526').art(0.06, 0.5, 0.12, 0.16).art(0.8, 0.52, 0.13, 0.2).plant(0.68, 0.46, 0.09);
  },
  (p) => {
    // More aquarium than room.
    p.box(0.1, 0, 0.8, 0.2, '#3a2a20').r(0.1, 0.2, 0.8, 0.46, '#14526e').r(0.12, 0.22, 0.76, 0.42, '#2b98b8').r(0.12, 0.22, 0.76, 0.05, '#d8c08a');
    for (let i = 0; i < 9; i++) {
      const x = p.rng.range(0.18, 0.8), y = p.rng.range(0.32, 0.6), c = p.rng.pick(['#ff9a3c', '#ffd84a', '#f2f2f2', '#e8505a']);
      p.o(x, y, 0.024, c, 0.014).p([[x + 0.02, y], [x + 0.045, y + 0.016], [x + 0.045, y - 0.016]], c);
    }
    for (const x of [0.2, 0.5, 0.78]) p.l([[x, 0.25], [x + 0.02, 0.36], [x - 0.01, 0.46]], 0.014, '#2f8a4a');
  },
  (p) => {
    p.box(0.08, 0, 0.42, 0.74, '#8a6040').r(0.286, 0, 0.008, 0.74, '#5a3c26').o(0.26, 0.36, 0.01, '#e2c27a').o(0.32, 0.36, 0.01, '#e2c27a');
    p.r(0.62, 0.08, 0.24, 0.62, '#8c6a3c').r(0.64, 0.1, 0.2, 0.58, '#cfe0e6').p([[0.64, 0.4], [0.84, 0.6], [0.84, 0.68], [0.64, 0.48]], '#eef6f8');
  },
  (p) => {
    // A painter's room. Every canvas is of the same car.
    for (const [x, y, w] of [[0.06, 0.44, 0.26], [0.38, 0.5, 0.2], [0.66, 0.42, 0.28]] as const) {
      p.r(x, y, w, w * 0.8, '#f6efe0').r(x + w * 0.2, y + w * 0.24, w * 0.6, w * 0.2, '#f0a030').r(x + w * 0.34, y + w * 0.42, w * 0.32, w * 0.14, '#f0a030').o(x + w * 0.34, y + w * 0.22, w * 0.07, '#222').o(x + w * 0.66, y + w * 0.22, w * 0.07, '#222');
      p.l([[x + w * 0.22, y + w * 0.36], [x + w * 0.08, y + w * 0.6]], w * 0.05, '#222').l([[x + w * 0.78, y + w * 0.36], [x + w * 0.92, y + w * 0.6]], w * 0.05, '#222');
    }
    p.box(0.1, 0, 0.3, 0.22, '#7a5a3a').row(0.12, 0.22, 0.26, 0.035, [0.05, 0.09], BRIGHT).r(0.56, 0, 0.36, 0.05, '#cfc6b4');
  },
  (p) => {
    // The jungle.
    p.shelf(0.04, 0.4, 0.92).shelf(0.04, 0.64, 0.92);
    for (const [x, y, s] of [[0.12, 0, 0.26], [0.42, 0, 0.32], [0.78, 0, 0.3], [0.14, 0.4, 0.13], [0.36, 0.4, 0.14], [0.6, 0.4, 0.12], [0.86, 0.4, 0.14], [0.24, 0.64, 0.12], [0.5, 0.64, 0.13], [0.74, 0.64, 0.12]] as const) p.plant(x, y, s, p.rng.pick(['#c86a48', '#e8e0d0', '#2b8c8a']));
  },
  (p) => {
    // Washing that will not dry in time.
    p.l([[0.06, 0.66], [0.94, 0.66]], 0.008, '#ddd');
    for (const x of [0.1, 0.26, 0.42, 0.58, 0.74]) p.r(x, 0.66 - p.rng.range(0.18, 0.3), 0.12, 0.28, p.rng.pick(BRIGHT));
    p.box(0.3, 0, 0.24, 0.28, '#f0f0ee').o(0.42, 0.14, 0.08, '#8a9aa2').o(0.42, 0.14, 0.062, '#3a4a55');
  },
  (p) => {
    // A disco, population one.
    for (let i = 0; i < 40; i++) p.o(p.rng.range(0.03, 0.97), p.rng.range(0.08, 0.96), 0.018, p.rng.pick(['#ff5ab0', '#5ae0ff', '#ffe05a', '#9a6aff']));
    p.l([[0.5, 1], [0.5, 0.82]], 0.008, '#ccc').o(0.5, 0.74, 0.085, '#dfe8f0');
    for (let i = 0; i < 12; i++) p.r(0.44 + (i % 4) * 0.032, 0.69 + Math.floor(i / 4) * 0.035, 0.02, 0.02, p.rng.pick(['#8aa6c0', '#fff', '#bcd0e0']));
    p.box(0.08, 0, 0.2, 0.3, '#1c1c22').o(0.18, 0.1, 0.06, '#33333c').o(0.18, 0.22, 0.04, '#33333c').box(0.72, 0, 0.2, 0.3, '#1c1c22').o(0.82, 0.1, 0.06, '#33333c').o(0.82, 0.22, 0.04, '#33333c');
  },
  (p) => {
    // Somebody who likes to know the time.
    for (let i = 0; i < 13; i++) {
      const x = 0.1 + (i % 5) * 0.2 + (Math.floor(i / 5) % 2) * 0.06, y = 0.32 + Math.floor(i / 5) * 0.2, r = p.rng.range(0.05, 0.08), a = p.rng.next() * 6.28;
      p.o(x, y, r, p.rng.pick(['#5a3c26', '#d8503f', '#2b8c8a', '#c9a24a'])).o(x, y, r * 0.8, '#f8f4e8').l([[x, y], [x + r * 0.6 * Math.cos(a), y + r * 0.6 * Math.sin(a)]], 0.008, '#222').l([[x, y], [x + r * 0.4 * Math.cos(a * 2), y + r * 0.4 * Math.sin(a * 2)]], 0.01, '#222');
    }
    p.box(0.62, 0, 0.16, 0.28, '#5a3c26');
  },
  (p) => {
    // The gnome collection.
    for (const y of [0.1, 0.32, 0.54]) {
      p.shelf(0.05, y, 0.9);
      for (let x = 0.1; x < 0.92; x += 0.115) p.r(x - 0.022, y, 0.044, 0.05, p.rng.pick(['#3f74b8', '#6aa35a', '#b7568c'])).o(x, y + 0.062, 0.021, '#f2c8a4').p([[x - 0.026, y + 0.07], [x + 0.026, y + 0.07], [x, y + 0.14]], '#d8402f').o(x, y + 0.046, 0.018, '#fff');
    }
  },
];

const WORKSHOPS: Tile[] = [
  (p) => {
    // The tool wall.
    p.r(0.08, 0.36, 0.84, 0.4, '#b99a6a').box(0.06, 0.2, 0.88, 0.05, '#6a4a2e').r(0.1, 0, 0.05, 0.2, '#4a3420').r(0.85, 0, 0.05, 0.2, '#4a3420');
    for (let i = 0; i < 9; i++) {
      const x = 0.14 + i * 0.09;
      p.r(x, 0.48, 0.016, 0.16, '#d8503f').r(x - 0.018, 0.62, 0.052, 0.03, '#8a939a');
    }
    p.row(0.12, 0.25, 0.7, 0.08, [0.04, 0.09], BRIGHT, 0.3);
  },
  (p) => {
    for (const y of [0.02, 0.26, 0.5]) p.shelf(0.04, y, 0.92, '#7f8a90').row(0.05, y, 0.9, 0.15, [0.12, 0.2], ['#b98a55', '#a87a48', '#c89a62', '#2b8c8a'], 0.12);
  },
  (p) => {
    // A boat that will not fit through the door.
    p.p([[0.06, 0.34], [0.94, 0.38], [0.8, 0.14], [0.2, 0.14]], '#d8503f').p([[0.06, 0.34], [0.94, 0.38], [0.92, 0.32], [0.08, 0.29]], '#f3ead6').r(0.26, 0, 0.04, 0.15, '#7a5a3a').r(0.7, 0, 0.04, 0.15, '#7a5a3a').r(0.48, 0.37, 0.02, 0.4, '#a87a48').box(0.34, 0.36, 0.14, 0.12, '#f3ead6');
  },
  (p) => {
    for (const [x, c] of [[0.08, '#2b8c8a'], [0.26, '#c23b36'], [0.44, '#e2b64a'], [0.62, '#2b8c8a'], [0.8, '#3f74b8']] as const) p.box(x, 0, 0.14, 0.24, c).r(x, 0.08, 0.14, 0.012, 'rgba(0,0,0,0.3)').r(x, 0.16, 0.14, 0.012, 'rgba(0,0,0,0.3)');
    p.l([[0.2, 1], [0.2, 0.62], [0.24, 0.56]], 0.014, '#e2b64a').box(0.56, 0.4, 0.34, 0.26, '#5a646c').o(0.73, 0.53, 0.09, '#2b3036').o(0.73, 0.53, 0.02, '#8a939a');
  },
];

const LOBBIES: Tile[] = [
  (p) => {
    p.r(0, 0, 1, 1, '#d9cbb0').r(0.2, 0.36, 0.6, 0.36, '#8a6a44').box(0.24, 0, 0.52, 0.2, '#f2ece0').r(0.24, 0.2, 0.52, 0.02, '#5a4632').o(0.5, 0.54, 0.09, '#e8c878').o(0.5, 0.54, 0.06, '#8a6a44').plant(0.1, 0, 0.2, '#f2ece0').plant(0.9, 0, 0.2, '#f2ece0');
  },
  (p) => {
    p.r(0, 0, 1, 1, '#cdbfa6');
    for (const x of [0.08, 0.38, 0.68]) p.r(x, 0, 0.24, 0.5, '#8c7a58').r(x + 0.015, 0, 0.1, 0.48, '#c9b27c').r(x + 0.125, 0, 0.1, 0.48, '#c9b27c').r(x + 0.08, 0.54, 0.08, 0.035, '#1c1c1c').r(x + 0.1, 0.547, 0.02, 0.02, '#ff6a4a');
  },
  (p) => {
    p.r(0, 0, 1, 1, '#b9c9c4').r(0.12, 0.3, 0.76, 0.46, '#f3ead6');
    for (let i = 0; i < 12; i++) p.o(p.rng.range(0.2, 0.8), p.rng.range(0.38, 0.68), p.rng.range(0.02, 0.07), p.rng.pick(BRIGHT));
    sofa(p, 0.18, 0.26, '#2f4f5a');
    sofa(p, 0.58, 0.26, '#2f4f5a');
  },
  (p) => {
    p.r(0, 0, 1, 1, '#e4d6bd');
    for (let x = 0; x < 1; x += 0.125) p.r(x, 0, 0.05, 1, '#cbb893');
    p.p([[0.36, 0.1], [0.64, 0.1], [0.58, 0.02], [0.42, 0.02]], '#5a4632').l([[0.5, 0.1], [0.44, 0.34], [0.52, 0.5], [0.46, 0.7]], 0.04, '#b0743c').o(0.46, 0.72, 0.09, '#c98a4a').o(0.6, 0.5, 0.05, '#c98a4a');
  },
];

const stands = (p: Pen, draw: (x: number, y: number) => void, rows: readonly number[] = [0.1, 0.36, 0.6]): void => {
  for (const y of rows) {
    p.shelf(0.04, y, 0.92, '#8a6440');
    for (let x = 0.12; x < 0.95; x += 0.15) draw(x + p.rng.range(-0.01, 0.01), y);
  }
};

const SHOPS: Record<Display, Tile> = {
  hats: (p) => stands(p, (x, y) => {
    const c = p.rng.pick(BRIGHT);
    p.r(x - 0.006, y, 0.012, 0.06, '#c9b27c').o(x, y + 0.07, 0.056, c, 0.014).r(x - 0.03, y + 0.07, 0.06, p.rng.range(0.04, 0.1), c).r(x - 0.03, y + 0.075, 0.06, 0.012, '#222');
  }),
  bread: (p) => stands(p, (x, y) => p.o(x, y + 0.035, 0.055, p.rng.pick(['#d89a4a', '#c07a34', '#e2b46a']), 0.034).l([[x - 0.02, y + 0.05], [x - 0.005, y + 0.03]], 0.008, '#8a5424').l([[x + 0.01, y + 0.055], [x + 0.025, y + 0.035]], 0.008, '#8a5424')),
  fruit: (p) => stands(p, (x, y) => {
    const c = p.rng.pick(['#d8402f', '#e8b83a', '#6aa838', '#e07a2a', '#7a3a7a', '#f2d84a']);
    p.box(x - 0.06, y, 0.12, 0.05, '#a87a48');
    for (let i = 0; i < 5; i++) p.o(x - 0.044 + i * 0.022, y + 0.056 + (i % 2) * 0.014, 0.015, c);
  }),
  books: (p) => { for (const y of [0.04, 0.2, 0.36, 0.52, 0.68]) p.shelf(0.03, y, 0.94, '#6b4a2e').row(0.04, y, 0.9, 0.026, [0.08, 0.125], [...BOOKS, ...BRIGHT], 0.06); },
  shoes: (p) => stands(p, (x, y) => {
    const c = p.rng.pick(BRIGHT);
    for (const d of [-0.028, 0.02]) p.p([[x + d - 0.02, y], [x + d + 0.028, y], [x + d + 0.028, y + 0.014], [x + d + 0.004, y + 0.03], [x + d - 0.004, y + 0.06], [x + d - 0.02, y + 0.06]], c);
  }, [0.08, 0.26, 0.44, 0.62]),
  screens: (p) => { for (const y of [0.1, 0.36, 0.62]) for (const x of [0.06, 0.37, 0.68]) p.screen(x, y, 0.26, 0.18, p.rng.pick(['#4aa3d8', '#ff8a5a', '#6ad08a', '#e8e0ff', '#ffd84a'])).o(x + 0.13, y + 0.09, 0.04, '#fff').r(x + 0.02, y + 0.02, 0.22, 0.03, 'rgba(0,0,0,0.35)'); },
  flowers: (p) => {
    for (const [y, s] of [[0.0, 0.16], [0.28, 0.12], [0.52, 0.12]] as const) {
      if (y) p.shelf(0.04, y, 0.92, '#4f7565');
      for (let x = 0.1; x < 0.95; x += 0.14) {
        p.plant(x, y, s, p.rng.pick(['#8a939a', '#c86a48', '#f3ead6']));
        for (let i = 0; i < 5; i++) p.o(x + p.rng.range(-0.5, 0.5) * s, y + s * p.rng.range(0.7, 1.4), 0.015, p.rng.pick(['#ff6a8a', '#ffd84a', '#fff', '#b06ae0', '#ff8a4a']));
      }
    }
  },
  fish: (p) => {
    // Fish, on ice, looking surprised.
    p.box(0.04, 0, 0.92, 0.3, '#d8e4e8').p([[0.04, 0.3], [0.96, 0.3], [0.92, 0.42], [0.08, 0.42]], '#f4fafc');
    for (let i = 0; i < 11; i++) {
      const x = 0.12 + (i % 6) * 0.14 + Math.floor(i / 6) * 0.05, y = 0.33 + Math.floor(i / 6) * 0.05, c = p.rng.pick(['#8aa6b8', '#e08a7a', '#6a8a9a']);
      p.o(x, y, 0.05, c, 0.018).p([[x + 0.04, y], [x + 0.07, y + 0.02], [x + 0.07, y - 0.02]], c).o(x - 0.03, y + 0.004, 0.006, '#fff');
    }
    p.r(0.16, 0.56, 0.68, 0.18, '#2f5a7a').o(0.46, 0.65, 0.13, '#f3ead6', 0.05).p([[0.57, 0.65], [0.66, 0.7], [0.66, 0.6]], '#f3ead6');
  },
  cakes: (p) => stands(p, (x, y) => {
    const c = p.rng.pick(['#f4b1b6', '#fff6e4', '#8a5230', '#a8dcc4']);
    p.r(x - 0.05, y + 0.012, 0.1, 0.05, c).r(x - 0.036, y + 0.062, 0.072, 0.04, c).o(x, y + 0.112, 0.012, '#d8402f').r(x - 0.055, y, 0.11, 0.012, '#e8e8e8');
  }),
  toys: (p) => stands(p, (x, y) => {
    const c = p.rng.pick(BRIGHT);
    if (p.rng.chance(0.5)) p.o(x, y + 0.034, 0.034, c).o(x, y + 0.08, 0.024, c).o(x - 0.018, y + 0.1, 0.01, c).o(x + 0.018, y + 0.1, 0.01, c);
    else p.r(x - 0.045, y + 0.014, 0.09, 0.034, c).r(x - 0.02, y + 0.048, 0.044, 0.026, c).o(x - 0.026, y + 0.014, 0.014, '#222').o(x + 0.026, y + 0.014, 0.014, '#222');
  }),
  guitars: (p) => {
    for (const x of [0.12, 0.3, 0.48, 0.66, 0.84]) {
      const c = p.rng.pick(['#c8703a', '#8a2f2a', '#e2b64a', '#22364f', '#2b8c8a']);
      p.r(x - 0.009, 0.44, 0.018, 0.34, '#5a3c26').o(x, 0.3, 0.056, c, 0.07).o(x, 0.41, 0.042, c, 0.05).o(x, 0.35, 0.018, '#1c1c1c').r(x - 0.02, 0.76, 0.04, 0.05, '#3a2a20');
    }
  },
  barber: (p) => {
    // The barber's: three chairs, three mirrors, one opinion.
    for (const x of [0.08, 0.39, 0.7]) p.r(x, 0.36, 0.22, 0.34, '#8c6a3c').r(x + 0.015, 0.375, 0.19, 0.31, '#cfe4ea').box(x + 0.04, 0.12, 0.14, 0.08, '#c23b36').box(x + 0.04, 0.2, 0.14, 0.18, '#c23b36').r(x + 0.1, 0, 0.02, 0.12, '#b8bec2');
  },
  laundry: (p) => {
    for (const y of [0.02, 0.36]) for (const x of [0.05, 0.28, 0.51, 0.74]) p.box(x, y, 0.21, 0.31, '#eef0ee').o(x + 0.105, y + 0.14, 0.075, '#8a9aa2').o(x + 0.105, y + 0.14, 0.058, p.rng.pick(['#2f5a7a', '#3a4a55', '#a85a6a'])).r(x + 0.02, y + 0.26, 0.17, 0.03, '#c2cacc');
  },
  tins: (p) => stands(p, (x, y) => p.box(x - 0.045, y, 0.09, 0.09, '#d8dcde').r(x - 0.045, y + 0.02, 0.09, 0.05, p.rng.pick(BRIGHT)), [0.05, 0.22, 0.39, 0.56, 0.73]),
  lamps: (p) => {
    for (const x of [0.12, 0.28, 0.44, 0.6, 0.76, 0.9]) {
      const y = p.rng.range(0.5, 0.74), c = p.rng.pick(['#ffe6a8', '#ffd0a0', '#fff6dc']);
      p.l([[x, 1], [x, y]], 0.006, '#333').p([[x - 0.055, y - 0.05], [x + 0.055, y - 0.05], [x + 0.022, y + 0.03], [x - 0.022, y + 0.03]], p.rng.pick(BRIGHT)).o(x, y - 0.055, 0.026, c);
    }
    for (const x of [0.16, 0.42, 0.68]) p.box(x - 0.05, 0, 0.12, 0.2, '#7a5236').lampOn(x, 0.2, 0.08);
  },
  cheese: (p) => {
    // Cheese.
    stands(p, (x, y) => {
      const c = p.rng.pick(['#f2c84a', '#e8b040', '#f6e2a0', '#d8583a']);
      if (p.rng.chance(0.5)) p.o(x, y + 0.04, 0.055, c, 0.04);
      else p.p([[x - 0.055, y], [x + 0.055, y], [x + 0.055, y + 0.05], [x - 0.055, y + 0.075]], c).o(x, y + 0.03, 0.01, '#c89a2a').o(x + 0.03, y + 0.022, 0.007, '#c89a2a');
    });
  },
};

const person = (p: Pen, coat: string, arms: 'down' | 'wave' | 'cup' | 'hips', skin = '#c98f6a', hair = '#33201a'): void => {
  p.r(0.43, 0, 0.06, 0.4, '#27303a').r(0.51, 0, 0.06, 0.4, '#27303a');
  p.p([[0.385, 0.36], [0.615, 0.36], [0.6, 0.72], [0.4, 0.72]], coat).o(0.5, 0.71, 0.1, coat, 0.045);
  p.o(0.5, 0.83, 0.066, skin, 0.076).o(0.5, 0.876, 0.07, hair, 0.04);
  if (arms === 'wave') p.l([[0.6, 0.68], [0.72, 0.76], [0.73, 0.92]], 0.055, coat).o(0.73, 0.95, 0.032, skin).l([[0.4, 0.68], [0.34, 0.46]], 0.055, coat).o(0.335, 0.42, 0.03, skin);
  else if (arms === 'cup') p.l([[0.6, 0.68], [0.66, 0.52], [0.54, 0.56]], 0.052, coat).box(0.49, 0.55, 0.05, 0.06, '#fff').l([[0.4, 0.68], [0.35, 0.46]], 0.055, coat);
  else if (arms === 'hips') p.l([[0.6, 0.68], [0.71, 0.55], [0.6, 0.45]], 0.05, coat).l([[0.4, 0.68], [0.29, 0.55], [0.4, 0.45]], 0.05, coat);
  else p.l([[0.6, 0.68], [0.65, 0.44]], 0.055, coat).l([[0.4, 0.68], [0.35, 0.44]], 0.055, coat).o(0.655, 0.4, 0.03, skin).o(0.345, 0.4, 0.03, skin);
};

const cat = (p: Pen, x: number, y: number, s: number, colour: string): void => {
  p.o(x, y + 0.09 * s, 0.08 * s, colour, 0.095 * s).o(x, y + 0.22 * s, 0.058 * s, colour, 0.052 * s);
  p.p([[x - 0.055 * s, y + 0.235 * s], [x - 0.045 * s, y + 0.315 * s], [x - 0.01 * s, y + 0.26 * s]], colour).p([[x + 0.055 * s, y + 0.235 * s], [x + 0.045 * s, y + 0.315 * s], [x + 0.01 * s, y + 0.26 * s]], colour);
  p.l([[x + 0.07 * s, y + 0.03 * s], [x + 0.14 * s, y + 0.02 * s], [x + 0.15 * s, y + 0.1 * s]], 0.025 * s, colour).o(x - 0.02 * s, y + 0.225 * s, 0.008 * s, '#e8f08a').o(x + 0.02 * s, y + 0.225 * s, 0.008 * s, '#e8f08a');
};

/** People and things, 1.9 m square, feet on the floor. */
const THINGS: Tile[] = [
  (p) => person(p, '#b8503f', 'down'),
  (p) => person(p, '#2f6a78', 'wave', '#8a5a3c', '#1c1410'),
  (p) => person(p, '#d8b45a', 'cup', '#e2b08c', '#8a5a2a'),
  (p) => person(p, '#5a4a7a', 'hips', '#a87048', '#d8d4cc'),
  (p) => person(p, '#6a8a5a', 'wave', '#f0c4a0', '#b8602f'),
  (p) => { p.box(0.22, 0.2, 0.56, 0.05, '#7a5236').r(0.26, 0, 0.04, 0.2, '#5a3c26').r(0.7, 0, 0.04, 0.2, '#5a3c26'); cat(p, 0.5, 0.25, 1.3, '#2b2622'); },
  (p) => { p.box(0.3, 0, 0.4, 0.34, '#c86a48'); cat(p, 0.5, 0.34, 1.2, '#d88a4a'); },
  (p) => p.plant(0.5, 0, 0.5, '#e8e0d0'),
  (p) => p.plant(0.5, 0, 0.62, '#2b8c8a'),
  (p) => p.lampOn(0.5, 0, 0.68).r(0.42, 0, 0.16, 0.02, '#2b2b2b'),
  (p) => {
    // A telescope, pointed at the neighbours.
    p.l([[0.5, 0.46], [0.34, 0]], 0.02, '#5a3c26').l([[0.5, 0.46], [0.66, 0]], 0.02, '#5a3c26').l([[0.5, 0.46], [0.52, 0]], 0.02, '#5a3c26').l([[0.3, 0.4], [0.72, 0.62]], 0.07, '#e8e4da').l([[0.68, 0.6], [0.76, 0.64]], 0.09, '#27405e');
  },
  (p) => {
    p.box(0.3, 0, 0.4, 0.42, '#7a5236').o(0.5, 0.54, 0.14, '#cfeaf2').r(0.38, 0.42, 0.24, 0.02, '#b8d8e2').o(0.5, 0.52, 0.12, '#7ac4dc', 0.1).o(0.47, 0.52, 0.03, '#ff8a3c', 0.02).p([[0.495, 0.52], [0.53, 0.545], [0.53, 0.495]], '#ff8a3c');
  },
  (p) => {
    // A cactus with a hat on.
    p.r(0.44, 0.2, 0.12, 0.56, '#4f8a4a').o(0.5, 0.76, 0.06, '#4f8a4a').l([[0.44, 0.42], [0.32, 0.42], [0.32, 0.56]], 0.07, '#4f8a4a').l([[0.56, 0.36], [0.67, 0.36], [0.67, 0.5]], 0.07, '#4f8a4a').p([[0.36, 0.22], [0.64, 0.22], [0.6, 0], [0.4, 0]], '#c86a48').o(0.5, 0.8, 0.13, '#b23a3f', 0.024).r(0.43, 0.8, 0.14, 0.1, '#b23a3f');
  },
  (p) => {
    // An exercise bicycle, as a clothes stand.
    p.o(0.34, 0.16, 0.15, '#33383e').o(0.34, 0.16, 0.115, '#8a939a').l([[0.34, 0.16], [0.56, 0.2], [0.62, 0.5]], 0.03, '#c23b36').l([[0.42, 0.2], [0.36, 0.62], [0.28, 0.64]], 0.03, '#c23b36').r(0.55, 0.5, 0.15, 0.04, '#222').p([[0.24, 0.66], [0.5, 0.64], [0.52, 0.34], [0.26, 0.3]], '#7ab0c8').l([[0.44, 0], [0.7, 0]], 0.03, '#33383e');
  },
  (p) => {
    // An easel.
    p.l([[0.3, 0], [0.5, 0.9]], 0.022, '#7a5236').l([[0.7, 0], [0.5, 0.9]], 0.022, '#7a5236').r(0.27, 0.34, 0.46, 0.4, '#f6efe0').o(0.5, 0.56, 0.1, '#e2b64a').r(0.27, 0.34, 0.46, 0.12, '#3f74b8').r(0.26, 0.31, 0.48, 0.03, '#7a5236');
  },
  (p) => {
    // A very good dog.
    const c = '#b07a48';
    p.o(0.5, 0.26, 0.2, c, 0.11).r(0.36, 0, 0.05, 0.2, c).r(0.6, 0, 0.05, 0.2, c).o(0.3, 0.42, 0.09, c).o(0.23, 0.39, 0.055, '#c99a6a', 0.04).o(0.19, 0.41, 0.014, '#222').o(0.3, 0.45, 0.012, '#222').o(0.36, 0.41, 0.035, '#7a4a2a', 0.07).l([[0.69, 0.3], [0.8, 0.46]], 0.035, c);
  },
];

/** The atlas: RGBA8 rows from the top, sRGB colour. */
export interface RoomsImage {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
}

/** Draws every tile and puts picture and mask together, at once: a worker has the time. */
export function drawRooms(make: (w: number, h: number) => Ctx): RoomsImage {
  const work = paintRooms(make);
  for (;;) {
    const r = work.next();
    if (r.done) return r.value;
  }
}

/** The same a tile at a time, for a thread that has frames to draw. */
export function* paintRooms(make: (w: number, h: number) => Ctx): Generator<void, RoomsImage> {
  const { cols, rows, office, home, workshop, lobby, shop, things } = ROOM_ATLAS;
  const S = ROOM_TILE;
  const W = cols * S, H = rows * S;
  const rgb = make(W, H), mask = make(W, H);
  mask.fillStyle = '#000';
  mask.fillRect(0, 0, W, H);
  const put = (index: number, draw: Tile, room: boolean): void => {
    const x = (index % cols) * S, y = Math.floor(index / cols) * S;
    const rng = new Rng(0x700b + index * 977);
    for (const c of [rgb, mask]) {
      c.save();
      c.translate(x, y);
      c.beginPath();
      c.rect(0, 0, S, S);
      c.clip();
    }
    if (room) {
      // The wall: lighter where the lamp is, with a skirting board, and now and then wallpaper.
      const g = rgb.createLinearGradient(0, 0, 0, S);
      g.addColorStop(0, '#e2e2e2');
      g.addColorStop(0.3, '#ffffff');
      g.addColorStop(1, '#c4c4c4');
      rgb.fillStyle = g;
      rgb.fillRect(0, 0, S, S);
      const pen = new Pen(rgb, mask, S, rng);
      if (index % 3 === 1) for (let u = 0; u < 1; u += 0.1) pen.wall(u, 0, 0.05, 1, 'rgba(0,0,0,0.09)');
      if (index % 5 === 2) for (let i = 0; i < 60; i++) pen.wall((i % 10) * 0.1 + (Math.floor(i / 10) % 2) * 0.05 + 0.02, Math.floor(i / 10) * 0.16 + 0.1, 0.02, 0.03, 'rgba(255,255,255,0.8)');
      pen.r(0, 0, 1, 0.03, 'rgba(240,235,222,0.9)');
    } else {
      rgb.fillStyle = '#3a3630';
      rgb.fillRect(0, 0, S, S);
    }
    draw(new Pen(rgb, mask, S, rng));
    for (const c of [rgb, mask]) c.restore();
  };
  const sets: [readonly [number, number], readonly Tile[], boolean][] = [
    [office, OFFICES, true], [home, HOMES, true], [workshop, WORKSHOPS, true], [lobby, LOBBIES, true],
    [shop, DISPLAYS.map((d) => SHOPS[d]), true], [things, THINGS, false],
  ];
  for (const [at, tiles, room] of sets) {
    for (let i = 0; i < at[1]; i++) {
      put(at[0] + i, tiles[i % tiles.length], room);
      yield;
    }
  }
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += S) {
    const a = rgb.getImageData(0, y, W, S).data, b = mask.getImageData(0, y, W, S).data;
    for (let i = 0; i < a.length; i += 4) a[i + 3] = b[i];
    d.set(a, y * W * 4);
    yield;
  }
  return { data: d, width: W, height: H };
}
