#!/usr/bin/env node
/**
 * Makes the interface's typeface, *Handover*, from the lettering's centrelines
 * (src/ui/lettering/glyphs.ts), so buttons and numbers are in the same hand as the logo:
 *
 *   node tools/fonts/build.mjs            writes src/ui/lettering/handover-{700,900}.woff2
 *
 * Each letter is its centreline drawn with a round pen (a little flatter than it is wide, the way
 * type is: horizontals thinner than verticals). The outline is where the distance to the centreline
 * equals the pen's radius, traced on a fine grid and fitted with quadratic curves, which TrueType
 * wants. Distances rather than polygon unions: nothing to go wrong where strokes cross.
 *
 * Plain Node, no packages: the TrueType tables and the WOFF2 container are written here, compressed
 * with Node's own Brotli.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants } from 'node:zlib';
import { GLYPHS } from '../../src/ui/lettering/glyphs.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = join(root, 'src/ui/lettering');

const UPM = 2000;
/** Height of a capital, pen included. Ascent minus descent equals it, so capitals sit in the middle of any line box. */
const CAP = 1400;
const ASCENT = 1880;
const DESCENT = 480;
/** How far a fitted curve may stray from the traced outline (font units: a 2000th of the size). */
const TOLERANCE = 1.1;

const WEIGHTS = [
  // `gap`: between two upright stems, side by side.
  { file: 'handover-700.woff2', name: 'Bold', weight: 700, penX: 238, penY: 208, gap: 184, space: 430 },
  { file: 'handover-900.woff2', name: 'Black', weight: 900, penX: 344, penY: 292, gap: 124, space: 410 },
];

for (const w of WEIGHTS) {
  const t0 = Date.now();
  const font = makeFont(w);
  const sfnt = buildTables(font, w);
  const woff2 = packWoff2(sfnt);
  writeFileSync(join(OUT, w.file), woff2);
  console.log(`${w.file}: ${font.glyphs.length} glyphs, ${font.kern.length} kerning pairs, ${(woff2.length / 1024).toFixed(1)} KB, ${Date.now() - t0} ms`);
}

// ---------------------------------------------------------------------------------------------
// Outlines

function makeFont(w) {
  const sy = (CAP - w.penY) / 100;
  // Letters keep their shape: the same scale both ways, for either weight's own height.
  const sx = sy;
  const glyphs = [{ ch: null, contours: notdef(), advance: 900 }];
  for (const [ch, g] of Object.entries(GLYPHS)) {
    if (ch === ' ') {
      glyphs.push({ ch, contours: [], advance: w.space });
      continue;
    }
    const lines = flatten(g.d).map((line) => line.map(([x, y]) => [x * sx, (100 - y) * sy + w.penY / 2]));
    const contours = outline(lines, w.penX / 2, w.penY / 2);
    const left = w.gap / 2 + w.penX / 2 + (g.l ?? 0) * sx * 0.9;
    const right = w.gap / 2 + w.penX / 2 + (g.r ?? 0) * sx * 0.9;
    for (const c of contours) for (const p of c) p.x += left;
    glyphs.push({ ch, contours, advance: Math.round(left + g.w * sx + right) });
  }
  // Figures all take the same room, so a clock does not jitter as it counts.
  const digits = glyphs.filter((g) => g.ch && g.ch >= '0' && g.ch <= '9');
  const wide = Math.max(...digits.filter((g) => g.ch !== '4').map((g) => g.advance));
  for (const g of digits) {
    const dx = Math.round((wide - g.advance) / 2);
    for (const c of g.contours) for (const p of c) p.x += dx;
    g.advance = wide;
  }
  // The no-break space is a space.
  glyphs.push({ ch: '\u00a0', contours: [], advance: w.space });
  glyphs.push({ ch: '\u2009', contours: [], advance: Math.round(w.space * 0.42) });
  for (const g of glyphs) for (const c of g.contours) for (const p of c) {
    p.x = Math.round(p.x);
    p.y = Math.round(p.y);
  }
  glyphs.sort((a, b) => (a.ch === null ? -1 : b.ch === null ? 1 : a.ch.codePointAt(0) - b.ch.codePointAt(0)));
  return { glyphs, kern: kerning(glyphs, w) };
}

function notdef() {
  const box = (x0, y0, x1, y1, cw) => {
    const p = [[x0, y0], [x0, y1], [x1, y1], [x1, y0]].map(([x, y]) => ({ x, y, on: true }));
    return cw ? p : p.reverse();
  };
  return [box(100, 0, 800, 1400, true), box(220, 120, 680, 1280, false)];
}

/** Path data → polylines (arcs and curves cut fine enough to be smooth at any size). */
function flatten(d) {
  const lines = [];
  let line = null;
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  const to = (nx, ny) => {
    x = nx;
    y = ny;
    line.push([x, y]);
  };
  for (const [, cmd, args] of d.matchAll(/([MLHVACQZ])([^MLHVACQZ]*)/g)) {
    const n = (args.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    if (cmd === 'M') {
      [x, y] = n;
      sx = x;
      sy = y;
      line = [[x, y]];
      lines.push(line);
      for (let i = 2; i + 1 < n.length; i += 2) to(n[i], n[i + 1]);
    } else if (cmd === 'L') for (let i = 0; i + 1 < n.length; i += 2) to(n[i], n[i + 1]);
    else if (cmd === 'H') to(n[0], y);
    else if (cmd === 'V') to(x, n[0]);
    else if (cmd === 'Z') to(sx, sy);
    else if (cmd === 'C') {
      for (let i = 0; i + 5 < n.length; i += 6) {
        const [x0, y0] = [x, y];
        for (let k = 1; k <= 40; k++) {
          const t = k / 40;
          const u = 1 - t;
          to(
            u * u * u * x0 + 3 * u * u * t * n[i] + 3 * u * t * t * n[i + 2] + t * t * t * n[i + 4],
            u * u * u * y0 + 3 * u * u * t * n[i + 1] + 3 * u * t * t * n[i + 3] + t * t * t * n[i + 5],
          );
        }
      }
    } else if (cmd === 'Q') {
      for (let i = 0; i + 3 < n.length; i += 4) {
        const [x0, y0] = [x, y];
        for (let k = 1; k <= 24; k++) {
          const t = k / 24;
          const u = 1 - t;
          to(u * u * x0 + 2 * u * t * n[i] + t * t * n[i + 2], u * u * y0 + 2 * u * t * n[i + 1] + t * t * n[i + 3]);
        }
      }
    } else if (cmd === 'A') {
      // Flags may be run together with what follows ("0 0 1 0 72" is always spaced here).
      for (let i = 0; i + 6 < n.length; i += 7) arc(x, y, n[i], n[i + 1], n[i + 3] !== 0, n[i + 4] !== 0, n[i + 5], n[i + 6], to);
    }
  }
  return lines;
}

/** An SVG elliptical arc (never rotated here), from its end points to a centre and angles. */
function arc(x1, y1, rx, ry, large, sweep, x2, y2, to) {
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const lambda = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * dy * dy - ry * ry * dx * dx;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num) / (rx * rx * dy * dy + ry * ry * dx * dx));
  const cx0 = (k * rx * dy) / ry;
  const cy0 = (-k * ry * dx) / rx;
  const cx = cx0 + (x1 + x2) / 2;
  const cy = cy0 + (y1 + y2) / 2;
  const a0 = Math.atan2((dy - cy0) / ry, (dx - cx0) / rx);
  let da = Math.atan2((-dy - cy0) / ry, (-dx - cx0) / rx) - a0;
  if (sweep && da < 0) da += 2 * Math.PI;
  if (!sweep && da > 0) da -= 2 * Math.PI;
  const steps = Math.max(2, Math.ceil(Math.abs(da) / (Math.PI / 60)));
  for (let i = 1; i < steps; i++) to(cx + rx * Math.cos(a0 + (da * i) / steps), cy + ry * Math.sin(a0 + (da * i) / steps));
  to(x2, y2);
}

/** The outline of polylines drawn with an elliptical pen: TrueType contours (`on`: a point the curve goes through). */
function outline(lines, rx, ry) {
  // In a space squashed so that the pen is a circle of radius rx.
  const k = rx / ry;
  const segs = [];
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const line of lines) {
    for (let i = 0; i + 1 < line.length; i++) {
      const s = [line[i][0], line[i][1] * k, line[i + 1][0], line[i + 1][1] * k];
      segs.push(s);
      x0 = Math.min(x0, s[0], s[2]);
      x1 = Math.max(x1, s[0], s[2]);
      y0 = Math.min(y0, s[1], s[3]);
      y1 = Math.max(y1, s[1], s[3]);
    }
  }
  const h = 6;
  const ox = x0 - rx - 3 * h;
  const oy = y0 - rx - 3 * h;
  const nx = Math.ceil((x1 + rx + 3 * h - ox) / h) + 1;
  const ny = Math.ceil((y1 + rx + 3 * h - oy) / h) + 1;
  const f = new Float64Array(nx * ny).fill(Infinity);
  for (const [ax, ay, bx, by] of segs) {
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    // Only the cells near the segment can be nearest to it and matter.
    const m = rx + 3 * h;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - m - ox) / h));
    const i1 = Math.min(nx - 1, Math.ceil((Math.max(ax, bx) + m - ox) / h));
    const j0 = Math.max(0, Math.floor((Math.min(ay, by) - m - oy) / h));
    const j1 = Math.min(ny - 1, Math.ceil((Math.max(ay, by) + m - oy) / h));
    for (let j = j0; j <= j1; j++) {
      const py = oy + j * h;
      for (let i = i0; i <= i1; i++) {
        const px = ox + i * h;
        const t = len2 > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
        const d = Math.hypot(px - ax - t * dx, py - ay - t * dy);
        const at = j * nx + i;
        if (d < f[at]) f[at] = d;
      }
    }
  }
  // Refine a crossing on a grid edge with the exact distance: smooth outlines from a coarse grid.
  const dist = (px, py) => {
    let best = Infinity;
    for (const [ax, ay, bx, by] of segs) {
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
      const d = (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2;
      if (d < best) best = d;
    }
    return Math.sqrt(best) - rx;
  };
  const cross = (xa, ya, xb, yb, fa, fb) => {
    let lo = 0;
    let hi = 1;
    let flo = fa;
    for (let i = 0; i < 12; i++) {
      const m = i === 0 ? fa / (fa - fb) : (lo + hi) / 2;
      const v = dist(xa + (xb - xa) * m, ya + (yb - ya) * m);
      if (v < 0 === flo < 0) {
        lo = m;
        flo = v;
      } else hi = m;
    }
    const t = (lo + hi) / 2;
    return [xa + (xb - xa) * t, ya + (yb - ya) * t];
  };
  const loops = march(f, nx, ny, rx, (i, j, ii, jj) => cross(ox + i * h, oy + j * h, ox + ii * h, oy + jj * h, at(i, j), at(ii, jj)));
  function at(i, j) {
    const v = f[j * nx + i];
    return (v === Infinity ? 1e6 : v) - rx;
  }
  return loops
    .map((loop) => loop.map(([x, y]) => [x, y / k]))
    .filter((loop) => Math.abs(area(loop)) > 60)
    // TrueType goes round an outer edge clockwise, the inside on its right.
    .map((loop) => fit(loop.reverse()));
}

/** Marching squares: closed loops where `f` crosses `level`, the inside on the left (y up). */
function march(f, nx, ny, level, crossing) {
  const inside = (i, j) => f[j * nx + i] < level;
  const next = new Map();
  const point = new Map();
  const key = (i, j, ii, jj) => `${Math.min(i, ii)},${Math.min(j, jj)},${i === ii ? 'v' : 'h'}`;
  const put = (a, b) => {
    const ka = key(...a);
    const kb = key(...b);
    if (!point.has(ka)) point.set(ka, crossing(...a));
    if (!point.has(kb)) point.set(kb, crossing(...b));
    next.set(ka, kb);
  };
  for (let j = 0; j + 1 < ny; j++) {
    for (let i = 0; i + 1 < nx; i++) {
      const a = inside(i, j), b = inside(i + 1, j), c = inside(i + 1, j + 1), d = inside(i, j + 1);
      const code = (a ? 1 : 0) | (b ? 2 : 0) | (c ? 4 : 0) | (d ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const B = [i, j, i + 1, j], R = [i + 1, j, i + 1, j + 1], T = [i, j + 1, i + 1, j + 1], L = [i, j, i, j + 1];
      // Walking with the inside on the left.
      switch (code) {
        case 1: put(B, L); break;
        case 2: put(R, B); break;
        case 3: put(R, L); break;
        case 4: put(T, R); break;
        case 5: put(B, R); put(T, L); break;
        case 6: put(T, B); break;
        case 7: put(T, L); break;
        case 8: put(L, T); break;
        case 9: put(B, T); break;
        case 10: put(L, B); put(R, T); break;
        case 11: put(R, T); break;
        case 12: put(L, R); break;
        case 13: put(B, R); break;
        case 14: put(L, B); break;
      }
    }
  }
  const loops = [];
  while (next.size) {
    const start = next.keys().next().value;
    const loop = [];
    let k = start;
    while (next.has(k)) {
      const n = next.get(k);
      next.delete(k);
      loop.push(point.get(k));
      k = n;
    }
    if (loop.length > 8) loops.push(loop);
  }
  return loops;
}

function area(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, y0] = p[i];
    const [x1, y1] = p[(i + 1) % p.length];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

/** A dense loop → quadratic curves, cut at its corners (there are only inner ones: the pen is round). */
function fit(loop) {
  const n = loop.length;
  const P = (i) => loop[((i % n) + n) % n];
  const W = 3;
  const turn = loop.map((_, i) => {
    const a = P(i - W), b = P(i), c = P(i + W);
    const t = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
    return Math.abs(Math.atan2(Math.sin(t), Math.cos(t)));
  });
  const corners = [];
  for (let i = 0; i < n; i++) {
    if (turn[i] < 0.42) continue;
    let best = true;
    for (let k = -W; k <= W; k++) if (k !== 0 && (turn[(i + k + n) % n] > turn[i] || (turn[(i + k + n) % n] === turn[i] && k < 0))) best = false;
    if (best) corners.push(i);
  }
  // Smooth loops are cut at their left, right, top and bottom, as a type designer would; so is one
  // with few corners, or a run could end where it began.
  let cuts = [...corners];
  if (corners.length < 3) {
    const ext = (cmp) => loop.reduce((b, p, i) => (cmp(p, loop[b]) ? i : b), 0);
    const far = (i) => corners.every((c) => Math.min(Math.abs(i - c), n - Math.abs(i - c)) > 6);
    const ends = [ext((p, q) => p[0] < q[0]), ext((p, q) => p[1] > q[1]), ext((p, q) => p[0] > q[0]), ext((p, q) => p[1] < q[1])];
    cuts = [...new Set([...corners, ...ends.filter(far)])].sort((a, b) => a - b);
  }
  const isCorner = new Set(corners);
  const out = [];
  for (let c = 0; c < cuts.length; c++) {
    const from = cuts[c];
    let to = cuts[(c + 1) % cuts.length];
    if (to <= from) to += n;
    const run = [];
    for (let i = from; i <= to; i++) run.push(P(i));
    // At a corner the traced points next to it are rounded off a hair: read the tangent a little way in.
    const t0 = isCorner.has(from) ? tangent(run, 1, 4) : tangent([P(from - 3), P(from + 3)], 0, 1);
    const t1 = isCorner.has(to % n) ? tangent(run, run.length - 5, run.length - 2) : tangent([P(to - 3), P(to + 3)], 0, 1);
    curves(run, t0, t1, out, 0);
  }
  return out;
}

function tangent(run, i, j) {
  i = Math.max(0, Math.min(run.length - 2, i));
  j = Math.max(i + 1, Math.min(run.length - 1, j));
  const dx = run[j][0] - run[i][0];
  const dy = run[j][1] - run[i][1];
  const l = Math.hypot(dx, dy) || 1;
  return [dx / l, dy / l];
}

function curves(run, t0, t1, out, depth) {
  const a = run[0];
  const b = run[run.length - 1];
  const push = (x, y, on) => out.push({ x, y, on });
  // Straight?
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let off = 0;
  for (const p of run) off = Math.max(off, Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / (len || 1));
  if (off < 0.5 || run.length < 4) {
    push(a[0], a[1], true);
    return;
  }
  const det = t0[0] * t1[1] - t0[1] * t1[0];
  if (Math.abs(det) > 0.02) {
    const s = ((b[0] - a[0]) * t1[1] - (b[1] - a[1]) * t1[0]) / det;
    const u = ((b[0] - a[0]) * t0[1] - (b[1] - a[1]) * t0[0]) / det;
    // The control point lies ahead of the start and behind the end.
    if (s > 0 && u < 0) {
      const c = [a[0] + t0[0] * s, a[1] + t0[1] * s];
      let worst = 0;
      const N = 24;
      const q = [];
      for (let i = 0; i <= N; i++) {
        const t = i / N;
        const w = 1 - t;
        q.push([w * w * a[0] + 2 * w * t * c[0] + t * t * b[0], w * w * a[1] + 2 * w * t * c[1] + t * t * b[1]]);
      }
      for (const p of run) worst = Math.max(worst, toLine(p, q));
      if (worst < TOLERANCE) {
        push(a[0], a[1], true);
        push(c[0], c[1], false);
        return;
      }
    }
  }
  if (depth > 9) {
    push(a[0], a[1], true);
    return;
  }
  const m = run.length >> 1;
  const tm = tangent(run, m - 2, m + 2);
  curves(run.slice(0, m + 1), t0, tm, out, depth + 1);
  curves(run.slice(m), tm, t1, out, depth + 1);
}

function toLine(p, q) {
  let best = Infinity;
  for (let i = 0; i + 1 < q.length; i++) {
    const dx = q[i + 1][0] - q[i][0];
    const dy = q[i + 1][1] - q[i][1];
    const l = dx * dx + dy * dy;
    const t = l > 0 ? Math.min(1, Math.max(0, ((p[0] - q[i][0]) * dx + (p[1] - q[i][1]) * dy) / l)) : 0;
    best = Math.min(best, Math.hypot(p[0] - q[i][0] - t * dx, p[1] - q[i][1] - t * dy));
  }
  return best;
}

// ---------------------------------------------------------------------------------------------
// Kerning: even out the white between letters, measured in bands

function kerning(glyphs, w) {
  const BAND = 50;
  const LOW = -500;
  const BANDS = 48;
  const DEPTH = 330;
  const wanted = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,!?:-–’\'“”';
  const set = glyphs.map((g, i) => ({ g, i })).filter(({ g }) => g.ch && wanted.includes(g.ch));
  for (const { g } of set) {
    g.left = new Array(BANDS).fill(null);
    g.right = new Array(BANDS).fill(null);
    for (const c of g.contours) {
      const pts = [];
      for (let i = 0; i < c.length; i++) {
        const p = c[i];
        if (!p.on) continue;
        const q = c[(i + 1) % c.length];
        if (q.on) for (let k = 0; k < 30; k++) pts.push([p.x + ((q.x - p.x) * k) / 30, p.y + ((q.y - p.y) * k) / 30]);
        else {
          const r = c[(i + 2) % c.length];
          for (let k = 0; k < 16; k++) {
            const t = k / 16;
            const u = 1 - t;
            pts.push([u * u * p.x + 2 * u * t * q.x + t * t * r.x, u * u * p.y + 2 * u * t * q.y + t * t * r.y]);
          }
        }
      }
      for (const [x, y] of pts) {
        const b = Math.floor((y - LOW) / BAND);
        if (b < 0 || b >= BANDS) continue;
        if (g.left[b] === null || x < g.left[b]) g.left[b] = x;
        if (g.right[b] === null || x > g.right[b]) g.right[b] = x;
      }
    }
  }
  const small = (ch) => /[a-z]/.test(ch);
  const white = (a, b) => {
    // Compare over the height both can share: small letters' own, or a capital's.
    const top = small(a.ch) && small(b.ch) ? 0.69 * CAP : CAP;
    let sum = 0;
    let n = 0;
    let nearest = Infinity;
    for (let i = 0; i < BANDS; i++) {
      const y = LOW + (i + 0.5) * BAND;
      const ra = a.right[i];
      const lb = b.left[i];
      const da = ra === null ? DEPTH : Math.min(DEPTH, a.advance - ra);
      const db = lb === null ? DEPTH : Math.min(DEPTH, lb);
      if (ra !== null && lb !== null) nearest = Math.min(nearest, a.advance - ra + lb);
      if (y < 0 || y > top) continue;
      sum += Math.min(DEPTH, da + db);
      n++;
    }
    return { mean: sum / n, nearest };
  };
  const by = (ch) => set.find(({ g }) => g.ch === ch).g;
  const target = { small: white(by('n'), by('o')).mean, big: white(by('H'), by('O')).mean };
  const pairs = [];
  for (const { g: a, i: ia } of set) {
    for (const { g: b, i: ib } of set) {
      if (/\d/.test(a.ch) && /\d/.test(b.ch)) continue;
      const { mean, nearest } = white(a, b);
      const goal = small(a.ch) && small(b.ch) ? target.small : target.big;
      let k = Math.round((goal - mean) * 0.8);
      // Never closer than letters that touch side by side, never pushed apart by much.
      const room = nearest === Infinity ? 260 : nearest - w.gap * 0.72;
      k = Math.max(k, -Math.max(0, room));
      k = Math.min(k, 40);
      k = Math.max(k, -270);
      // Coarse steps: nobody sees 5 units, and the table packs far smaller.
      k = Math.round(k / 12) * 12;
      if (Math.abs(k) >= 36) pairs.push([ia, ib, k]);
    }
  }
  return pairs.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
}

// ---------------------------------------------------------------------------------------------
// TrueType tables

function buildTables(font, w) {
  const { glyphs, kern } = font;
  const n = glyphs.length;
  const glyf = [];
  const loca = [0];
  const bounds = { x0: 0, y0: 0, x1: 0, y1: 0 };
  let maxPoints = 0;
  let maxContours = 0;
  let at = 0;
  const lsb = [];
  for (const g of glyphs) {
    const data = encodeGlyph(g);
    lsb.push(g.contours.length ? g.xMin : 0);
    if (g.contours.length) {
      bounds.x0 = Math.min(bounds.x0, g.xMin);
      bounds.y0 = Math.min(bounds.y0, g.yMin);
      bounds.x1 = Math.max(bounds.x1, g.xMax);
      bounds.y1 = Math.max(bounds.y1, g.yMax);
      maxPoints = Math.max(maxPoints, g.contours.reduce((s, c) => s + c.length, 0));
      maxContours = Math.max(maxContours, g.contours.length);
    }
    glyf.push(data);
    at += data.length;
    loca.push(at);
  }
  const advances = glyphs.map((g) => g.advance);
  const advanceMax = Math.max(...advances);

  const head = new Writer()
    .u16(1).u16(0).u32(0x00010000).u32(0).u32(0x5f0f3cf5)
    .u16(0x0003).u16(UPM)
    // Created and modified: a fixed moment, so the same letters always make the same file.
    .u32(0).u32(3800000000).u32(0).u32(3800000000)
    .i16(bounds.x0).i16(bounds.y0).i16(bounds.x1).i16(bounds.y1)
    .u16(w.weight >= 700 ? 1 : 0).u16(8).i16(2).i16(1).i16(0);
  const hhea = new Writer()
    .u32(0x00010000).i16(ASCENT).i16(-DESCENT).i16(0).u16(advanceMax)
    .i16(Math.min(...lsb)).i16(0).i16(bounds.x1).i16(1).i16(0).i16(0)
    .i16(0).i16(0).i16(0).i16(0).i16(0).u16(n);
  const maxp = new Writer().u32(0x00010000).u16(n).u16(maxPoints).u16(maxContours).u16(0).u16(0).u16(1).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0);
  const hmtx = new Writer();
  glyphs.forEach((g, i) => hmtx.u16(g.advance).i16(lsb[i]));
  const os2 = new Writer()
    .u16(4).i16(Math.round(advances.reduce((s, a) => s + a, 0) / n)).u16(w.weight).u16(5).u16(0)
    .i16(1300).i16(1200).i16(0).i16(280).i16(1300).i16(1200).i16(0).i16(960).i16(90).i16(520).i16(0)
    .bytes([2, 0, w.weight >= 900 ? 10 : 8, 0, 0, 0, 0, 0, 0, 0])
    .u32(0x00000003).u32(0).u32(0).u32(0)
    .bytes([...Buffer.from('CWA?')])
    // Bold; and "use the typographic metrics".
    .u16((w.weight >= 700 ? 0x20 : 0x40) | 0x80)
    .u16(0x20).u16(0x2212)
    .i16(ASCENT).i16(-DESCENT).i16(0).u16(ASCENT).u16(DESCENT)
    .u32(1).u32(0).i16(Math.round(CAP * 0.69)).i16(CAP).u16(0).u16(0x20).u16(1);
  const strings = [
    [1, 'Handover'],
    [2, w.name],
    [3, `Handover ${w.name} 1`],
    [4, `Handover ${w.name}`],
    [5, 'Version 1.000'],
    [6, `Handover-${w.name}`],
  ];
  const name = new Writer().u16(0).u16(strings.length).u16(6 + 12 * strings.length);
  const text = [];
  let offset = 0;
  for (const [id, s] of strings) {
    const b = Buffer.from(s, 'utf16le').swap16();
    name.u16(3).u16(1).u16(0x409).u16(id).u16(b.length).u16(offset);
    text.push(...b);
    offset += b.length;
  }
  name.bytes(text);
  const post = new Writer().u32(0x00030000).u32(0).i16(-240).i16(120).u32(0).u32(0).u32(0).u32(0).u32(0);
  const kernTable = new Writer();
  const entry = Math.floor(Math.log2(Math.max(1, kern.length)));
  kernTable
    .u16(0).u16(1)
    .u16(0).u16(Math.min(65535, 14 + 6 * kern.length)).u16(1)
    .u16(kern.length).u16(6 * 2 ** entry).u16(entry).u16(6 * kern.length - 6 * 2 ** entry);
  for (const [a, b, v] of kern) kernTable.u16(a).u16(b).i16(v);
  const locaW = new Writer();
  for (const l of loca) locaW.u32(l);
  return {
    'OS/2': os2.done(),
    cmap: cmap(glyphs),
    glyf: Buffer.concat(glyf),
    loca: locaW.done(),
    head: head.done(),
    hhea: hhea.done(),
    hmtx: hmtx.done(),
    kern: kernTable.done(),
    maxp: maxp.done(),
    name: name.done(),
    post: post.done(),
  };
}

function encodeGlyph(g) {
  if (!g.contours.length) return Buffer.alloc(0);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of g.contours) for (const p of c) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  Object.assign(g, { xMin: x0, yMin: y0, xMax: x1, yMax: y1 });
  const out = new Writer().i16(g.contours.length).i16(x0).i16(y0).i16(x1).i16(y1);
  let end = -1;
  for (const c of g.contours) out.u16((end += c.length));
  out.u16(0);
  const flags = [];
  const xs = [];
  const ys = [];
  let px = 0;
  let py = 0;
  for (const p of g.contours.flat()) {
    let f = p.on ? 1 : 0;
    const dx = p.x - px;
    const dy = p.y - py;
    px = p.x;
    py = p.y;
    if (dx === 0) f |= 16;
    else if (Math.abs(dx) < 256) {
      f |= 2 | (dx > 0 ? 16 : 0);
      xs.push(Math.abs(dx));
    } else xs.push((dx >> 8) & 255, dx & 255);
    if (dy === 0) f |= 32;
    else if (Math.abs(dy) < 256) {
      f |= 4 | (dy > 0 ? 32 : 0);
      ys.push(Math.abs(dy));
    } else ys.push((dy >> 8) & 255, dy & 255);
    flags.push(f);
  }
  for (let i = 0; i < flags.length; ) {
    let run = 1;
    while (i + run < flags.length && flags[i + run] === flags[i] && run < 256) run++;
    if (run > 2) out.bytes([flags[i] | 8, run - 1]);
    else for (let k = 0; k < run; k++) out.bytes([flags[i]]);
    i += run;
  }
  out.bytes(xs).bytes(ys);
  const b = out.done();
  return b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4))]) : b;
}

/** Characters → glyphs, format 4 (every character here is in the basic plane). */
function cmap(glyphs) {
  const map = glyphs.map((g, i) => [g.ch ? g.ch.codePointAt(0) : 0, i]).filter(([c]) => c > 0);
  const segments = [];
  for (const [c, i] of map) {
    const s = segments[segments.length - 1];
    if (s && c === s.end + 1 && i - c === s.delta) s.end = c;
    else segments.push({ start: c, end: c, delta: i - c });
  }
  segments.push({ start: 0xffff, end: 0xffff, delta: 1 });
  const n = segments.length;
  const e = Math.floor(Math.log2(n));
  const sub = new Writer().u16(4).u16(16 + 8 * n).u16(0).u16(2 * n).u16(2 * 2 ** e).u16(e).u16(2 * n - 2 * 2 ** e);
  for (const s of segments) sub.u16(s.end);
  sub.u16(0);
  for (const s of segments) sub.u16(s.start);
  for (const s of segments) sub.u16(s.delta & 0xffff);
  for (const _ of segments) sub.u16(0);
  return Buffer.concat([new Writer().u16(0).u16(1).u16(3).u16(1).u32(12).done(), sub.done()]);
}

// ---------------------------------------------------------------------------------------------
// WOFF2

function packWoff2(tables) {
  const KNOWN = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern'];
  // The checksum of the whole font lives in `head`; browsers check it after unpacking.
  const tags = Object.keys(tables).sort();
  const sfnt = sfntFile(tables, tags);
  tables.head.writeUInt32BE((0xb1b0afba - checksum(sfnt)) >>> 0, 8);
  // `loca` right after `glyf`, as the format asks.
  const order = tags.filter((t) => t !== 'loca');
  order.splice(order.indexOf('glyf') + 1, 0, 'loca');
  const dir = new Writer();
  for (const t of order) {
    const known = KNOWN.indexOf(t);
    // `glyf` and `loca` as they are: their "no transform" is version 3.
    const version = t === 'glyf' || t === 'loca' ? 3 : 0;
    dir.bytes([(version << 6) | known]).base128(tables[t].length);
  }
  const data = Buffer.concat(order.map((t) => tables[t]));
  const packed = brotliCompressSync(data, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_FONT, [constants.BROTLI_PARAM_SIZE_HINT]: data.length, [constants.BROTLI_PARAM_LGWIN]: 22 },
  });
  const directory = dir.done();
  const length = 48 + directory.length + packed.length;
  const pad = (4 - (length % 4)) % 4;
  const header = new Writer().bytes([...Buffer.from('wOF2')]).u32(0x00010000).u32(length + pad).u16(order.length).u16(0).u32(sfnt.length).u32(packed.length).u16(1).u16(0).u32(0).u32(0).u32(0).u32(0).u32(0).done();
  return Buffer.concat([header, directory, packed, Buffer.alloc(pad)]);
}

function sfntFile(tables, tags) {
  const e = Math.floor(Math.log2(tags.length));
  const head = new Writer().u32(0x00010000).u16(tags.length).u16(16 * 2 ** e).u16(e).u16(16 * tags.length - 16 * 2 ** e);
  let at = 12 + 16 * tags.length;
  const body = [];
  for (const t of tags) {
    const b = tables[t];
    const padded = b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4))]) : b;
    head.bytes([...Buffer.from(t)]).u32(checksum(padded)).u32(at).u32(b.length);
    at += padded.length;
    body.push(padded);
  }
  return Buffer.concat([head.done(), ...body]);
}

function checksum(b) {
  let s = 0;
  for (let i = 0; i + 3 < b.length; i += 4) s = (s + b.readUInt32BE(i)) >>> 0;
  return s;
}

function Writer() {
  const out = [];
  const w = {
    bytes: (b) => (out.push(...b), w),
    u16: (v) => (out.push((v >> 8) & 255, v & 255), w),
    i16: (v) => w.u16(v & 0xffff),
    u32: (v) => (out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255), w),
    base128: (v) => {
      const b = [v & 127];
      while ((v = Math.floor(v / 128)) > 0) b.unshift((v & 127) | 128);
      out.push(...b);
      return w;
    },
    done: () => Buffer.from(out),
  };
  return w;
}
