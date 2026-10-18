#!/usr/bin/env node
/**
 * Lifts Storey's generator out of BuildingInterior's prototype page into this directory.
 *
 *   node src/vendor/storey/extract.mjs <BuildingInterior>/prototype/index.html
 *
 * The page is one <script type="module"> with every function at the top level of one scope. This script
 * copies the generation sections of it verbatim (by content markers, not line numbers), applies the patches
 * below, and writes `storey.js` (the generator) and `shader.js` (the massing's facade shader). Every patch
 * marks its change with `// SWING:` and a reason, and is listed in docs/VENDOR.md.
 *
 * To take a newer upstream: run this against the new page. A section marker or a patch that no longer matches
 * stops the script with the patch's name; fix that patch, run again, then run the golden tests
 * (tests/buildings/golden.test.ts) against the new upstream's fixtures.
 *
 * The output files are generated: edit the patches here, never the output.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const UPSTREAM = 'BuildingInterior prototype/index.html @ b4210b9';
const here = dirname(fileURLToPath(import.meta.url));
const src = process.argv[2];
if (!src) {
  console.error('usage: node src/vendor/storey/extract.mjs <BuildingInterior>/prototype/index.html');
  process.exit(2);
}
const page = readFileSync(src, 'utf8');

/** The text from the line holding `start` to the end of the line holding `end` (the first after `start`). */
function section(name, start, end, { endExclusive = false } = {}) {
  const i = page.indexOf(start);
  if (i < 0 || page.indexOf(start, i + 1) >= 0) throw new Error(`section ${name}: start marker not found exactly once`);
  const s = page.lastIndexOf('\n', i) + 1;
  const j = page.indexOf(end, i);
  if (j < 0) throw new Error(`section ${name}: end marker not found`);
  if (endExclusive) return page.slice(s, page.lastIndexOf('\n', j) + 1);
  const e = page.indexOf('\n', j + end.length);
  return page.slice(s, e < 0 ? page.length : e + 1);
}

const HR = '/* =========================================================================';

// ---------------------------------------------------------------------------------------------
// The sections, in page order

const parts = [
  section('constants', `${HR}\n   Constants`, 'const SHAPE_LABEL', { endExclusive: true }),
  section('helpers, building queries, setbacks, party walls, styles', `${HR}\n   Small helpers`, 'const shaftFits = '),
  section('ids', 'const nid = p => p + (state.seq++);', 'const nid = p => p + (state.seq++);'),
  section('table sizes', 'const TEX_W = 256, MAX_B = 8192', 'const TEX_W = 256, MAX_B = 8192'),
  section('parameter rows', 'const PARAM_ROWS = 512;', 'const PARAM_ROWS = 512;'),
  section('geometry builder', '/* ---- geometry builder', 'const AX = {O:null, u:[1,0], w:[0,1]};'),
  section('generation and the three LODs', `${HR}\n   Building generation`, 'function freeSlots(r)'),
  section('bounds', 'function bboxAll(b)', 'y1:H}; }'),
  section('blank floor', 'const blankFloor = () => ({walls:[]});', 'const blankFloor = () => ({walls:[]});'),
  section('outline check', '// can tier k0 take this outline?', '  return null;\n}'),
  section('edge push and inset', '// push edge i along its normal by d', 'function insetPoly(fp,d)'),
  section('test city', '/* Stress test: fill blocks', 'function generateCity(count)', { endExclusive: true }),
];

const shaderPart = section('massing facade shader', '// LOD2 massing: windows are drawn procedurally', '  return c;\n}`;');

// ---------------------------------------------------------------------------------------------
// Patches, applied in order to the assembled text.
// - A one-line patch (`find` without a newline) replaces every occurrence (`count`, default 1, must match) and
//   appends `// SWING: <why>` at the end of each line it changed, so a comment never lands mid-line.
// - A multi-line patch replaces `find` once; its `replace` carries its own `// SWING:` comments.
// - A range patch replaces everything from the line holding `from` to the end of `to`.

const patches = [
  {
    name: 'palette from the host',
    find: 'const e=state && state.palette && state.palette[h];',
    replace: 'const e=host.palette && host.palette[h];',
    why: "the page's state.palette, passed in (host)",
  },
  {
    name: 'polygon-clipping as a module',
    find: 'globalThis.polygonClipping',
    replace: 'polygonClipping',
    count: 5,
    why: 'polygon-clipping is imported (the page loaded it as a UMD global)',
  },
  {
    name: 'ids from the host',
    find: 'const nid = p => p + (state.seq++);',
    replace: 'const nid = p => p + (host.seq++);',
    why: "the page's state.seq, passed in (host)",
  },
  {
    name: 'lean builders at LOD0',
    find: 'const op=new GB(idx), gl=new GB(idx), segs=[];',
    replace: 'const op=new GB(idx, true), gl=new GB(idx, true), segs=[];',
    why: 'lean builders: no cutaway data (there is no occlusion here)',
  },
  {
    name: "the parameter table is the caller's",
    find:
      'const SLOT_TEXELS = 8, SLOT_MAX = TEX_W*PARAM_ROWS/SLOT_TEXELS, slotFree=[]; let slotNext=0;\n' +
      "// a parameter row for one LOD2 run (or a tier's colours); r.slots remembers them so a rebuild frees them\n" +
      'function slotWrite(r, C, spec=[-1,0,1,0], run=[3,0,1e9,0]){\n' +
      '  const x=slotFree.length ? slotFree.pop() : Math.min(slotNext++, SLOT_MAX-1), o=x*SLOT_TEXELS*4;\n',
    replace:
      "const SLOT_TEXELS = 8;   // SWING: the slots live in the host's ParamTable (host.params), not in page globals\n" +
      "// a parameter row for one LOD2 run (or a tier's colours); r.slots remembers them so a rebuild frees them\n" +
      'function slotWrite(r, C, spec=[-1,0,1,0], run=[3,0,1e9,0]){\n' +
      '  const PT=host.params, slotFree=PT.free, paramArr=PT.arr, SLOT_MAX=PT.slots;   // SWING: the table passed in\n' +
      '  const x=slotFree.length ? slotFree.pop() : Math.min(PT.next++, SLOT_MAX-1), o=x*SLOT_TEXELS*4;   // SWING: PT.next\n',
  },
  {
    name: "parameter table: dirty flag instead of the page's texture",
    find: 'if(r){ (r.slots||(r.slots=[])).push(x); paramTex.needsUpdate=true; } return x;',
    replace: 'if(r){ (r.slots||(r.slots=[])).push(x); PT.dirty=true; } return x;',
    why: 'the table is uploaded by its owner',
  },
  {
    name: 'parameter table: freed slots go back to it',
    find: 'function freeSlots(r){ for(const x of r.slots||[]) slotFree.push(x); r.slots=[]; }',
    replace: 'function freeSlots(r){ for(const x of r.slots||[]) host.params.free.push(x); r.slots=[]; }',
    why: 'host.params',
  },
  {
    name: 'test city: hand-made buildings from the host',
    find: 'keep=state.buildings.filter(b=>!b.gen);',
    replace: 'keep=host.buildings.filter(b=>!b.gen);',
    why: "the page's state.buildings, passed in (host)",
  },
  {
    name: 'flat-wall shells: walls cut for doors only',
    find: 'wallPanel(op,a,u,w,{S:pc.S,E:pc.E},0,T,y,h,ops,party?pc.r.pInner:C.wall,C.wall,{inner:false, revealFrom:T*0.45, threshold:k===0});',
    replace: 'wallPanel(op,a,u,w,{S:pc.S,E:pc.E},0,T,y,h,host.flatShell ? ops.filter(o=>o.door) : ops,party?pc.r.pInner:C.wall,C.wall,{inner:false, revealFrom:T*0.45, threshold:k===0});',
    why: "host.flatShell: the Unity port's lean LOD1 (Lod1.cs): plain windows are panes on a flat wall, not holes in it",
  },
  {
    name: 'flat-wall shells: panes stand proud of the wall',
    find: 'pane(op,a,u,w,o.u0,o.u1,y+o.y0,y+o.y1,T*0.45,o.door?C.door:C.glassDark,false);',
    replace: 'pane(op,a,u,w,o.u0,o.u1,y+o.y0,y+o.y1,host.flatShell && !o.door ? T+0.03 : T*0.45,o.door?C.door:C.glassDark,false);',
    why: 'host.flatShell: a window pane 3 cm proud of the flat wall (Lod1.cs PaneProud)',
  },
  {
    name: 'massing: fire escapes without laying out the whole facade',
    find: "if(b.details?.some(d=>d.kind==='escape')) for(let k=t.k0;k<t.k1;k++) for(const d of detailsAt(b,k)){",
    replace: "if(b.details?.some(d=>d.kind==='escape')) for(let k=t.k0;k<t.k1;k++) for(const d of escapesAt(b,k)){",
    why: "escapesAt: the escapes detailsAt would return, without the facade layout for the style's rule details",
  },
  {
    name: 'night lights: a per-vertex window tag in the geometry builder',
    find: 'this.solids=null; this.tag=tag; this.lean=lean; }',
    replace: 'this.solids=null; this.tag=tag; this.lean=lean; this.wl=[]; this.WL=0; }',
    why: "wl: each vertex's window light tag (WL while it was written; host.windowTag), for the game's night lights",
  },
  {
    name: 'night lights: every vertex keeps the current window tag',
    find: 'this.c.push(c[0],c[1],c[2]); if(!this.lean){',
    replace: 'this.c.push(c[0],c[1],c[2]); this.wl.push(this.WL); if(!this.lean){',
    why: 'the window light tag goes with every vertex',
  },
  {
    name: "night lights: a window op knows its bay",
    find: 'ops.push({u0,u1,y0:ws.y0,y1:ws.y1,full:ws.full!=null});',
    replace: 'ops.push({u0,u1,y0:ws.y0,y1:ws.y1,full:ws.full!=null,j});',
    why: "j: the window's bay along the facade, which names it for the game's night lights",
  },
  {
    name: 'night lights: shell panes are tagged',
    find: 'pane(op,a,u,w,o.u0,o.u1,y+o.y0,y+o.y1,host.flatShell && !o.door ? T+0.03 : T*0.45,o.door?C.door:C.glassDark,false);',
    replace: 'op.WL=o.door?0:host.windowTag(b,idx,k,i,o.j); pane(op,a,u,w,o.u0,o.u1,y+o.y0,y+o.y1,host.flatShell && !o.door ? T+0.03 : T*0.45,o.door?C.door:C.glassDark,false); op.WL=0;',
    why: "each window pane carries its light tag (host.windowTag), so it lights like the massing's window in its place",
  },
  {
    name: 'night lights: full-detail panes are tagged',
    find: 'if(shell) pane(op,a,u,w,o.u0,o.u1,y+o.y0,y+o.y1,T*0.45,C.glassDark,false);',
    replace: 'if(shell){ op.WL=host.windowTag(b,op.tag,k,i,o.j); pane(op,a,u,w,o.u0,o.u1,y+o.y0,y+o.y1,T*0.45,C.glassDark,false); op.WL=0; }',
    why: 'the same tag on full detail (op.tag is the building index there)',
  },
  {
    name: 'night lights: massing vertices keep a window seed',
    find: 'const P=[], NR=[], F=[], F2=[], SL=[], I=[], Z=[0,0,0,0], ZZ=[Z,Z,Z,Z];',
    replace: 'const P=[], NR=[], F=[], F2=[], SL=[], WS=[], I=[], Z=[0,0,0,0], ZZ=[Z,Z,Z,Z];',
    why: "WS: each vertex's window seed (host.windowSeed; 0 where there are no windows), for the game's night lights",
  },
  {
    name: 'night lights: the current window seed',
    find: 'let slot=0;   // parameter row of the quads being written',
    replace: 'let slot=0, ws=0;   // parameter row of the quads being written',
    why: 'ws: the window seed of the quads being written',
  },
  {
    name: 'night lights: massing vertices store it',
    find: 'F2.push(f2[0],f2[1]); SL.push(slot); };',
    replace: 'F2.push(f2[0],f2[1]); SL.push(slot); WS.push(ws); };',
    why: 'the window seed goes with every vertex',
  },
  {
    name: "night lights: a facade run's seed",
    find: 'H=y1-y0; slot=r.slot;',
    replace: 'H=y1-y0; slot=r.slot; ws=host.windowSeed(b,idx,i,r.k0);',
    why: 'a facade run (edge i, from storey r.k0) seeds its windows, as host.windowTag does for the same windows',
  },
  {
    name: 'night lights: no seed past the facade runs',
    find: '      slot=tierSlot;\n      if(last && !pitched){\n',
    replace: '      slot=tierSlot; ws=0;   // SWING: the parapet, cap and roof have no windows\n      if(last && !pitched){\n',
  },
  {
    name: 'night lights: the seeds are returned',
    find: 'slot:new Float32Array(SL), idx:new Uint32Array(I), tag:idx+2*LOD_TAG,',
    replace: 'slot:new Float32Array(SL), win:new Uint16Array(WS), idx:new Uint32Array(I), tag:idx+2*LOD_TAG,',
    why: "win: the vertices' window seeds",
  },
  {
    name: "leave out the editor's detail tool",
    from: "// the editor's detail tool at a facade hit",
    to: 'return {d:{kind, k, edge:ed.i, t:u/L, y:+y.toFixed(2)}, box:box(u, floorBase(b,k)+y, floorBase(b,k)+y+spec.h, spec.w, spec.d)};\n}\n',
    replace: "// SWING: detailPlace (the editor's detail tool) is left out: nothing here edits buildings\n",
  },
];

function applyPatches(text, list) {
  for (const p of list) {
    if (p.from) {
      const i = text.indexOf(p.from);
      const j = i < 0 ? -1 : text.indexOf(p.to, i);
      if (i < 0 || j < 0 || text.indexOf(p.from, i + 1) >= 0) throw new Error(`patch "${p.name}": range not found exactly once`);
      const s = text.lastIndexOf('\n', i) + 1;
      text = text.slice(0, s) + p.replace + text.slice(j + p.to.length);
      continue;
    }
    const n = text.split(p.find).length - 1;
    if (n !== (p.count ?? 1)) throw new Error(`patch "${p.name}": found ${n} times, expected ${p.count ?? 1}`);
    if (p.find.includes('\n')) {
      text = text.split(p.find).join(p.replace);
      continue;
    }
    if (!p.why) throw new Error(`patch "${p.name}": a one-line patch needs a why`);
    text = text
      .split('\n')
      .map((line) => (line.includes(p.find) ? `${line.split(p.find).join(p.replace)}   // SWING: ${p.why}` : line))
      .join('\n');
  }
  return text;
}

// The facade shader's patches (GLSL comments mark them, the same way).
const shaderPatches = [
  {
    name: 'night lights: what the shader found under the fragment',
    find: 'vec3 facadeColor(){\n',
    replace:
      '// SWING: the window under the fragment, for the game\'s night lights (src/world/buildings/material.ts). facadeWin: x\n' +
      '// its coverage across (0 between windows), y the windows\' share of the run\'s width, z its coverage up the storey, w\n' +
      '// the windows\' share of a storey\'s height. facadeCell: x its bay along the facade, y its storey in the run, z and w\n' +
      '// the pixels a bay and a storey cover on screen. All zero where there are no windows.\n' +
      'vec4 facadeWin; vec4 facadeCell;\n' +
      'vec3 facadeColor(){\n' +
      '  facadeWin = vec4(0.0); facadeCell = vec4(0.0);   // SWING: nothing found yet\n',
  },
  {
    name: 'night lights: the window and its cell',
    find: 'c = mix(wall, glass, mix(cover, mu * mv, smoothstep(3.0, 8.0, px)) * inU);   // sub-pixel windows fade to their average',
    replace:
      'c = mix(wall, glass, mix(cover, mu * mv, smoothstep(3.0, 8.0, px)) * inU);   // sub-pixel windows fade to their average\n' +
      '      facadeWin = vec4(mu * inU, ww / bay * inU, mv, (sp.w - sp.z) / h); facadeCell = vec4(max(floor((u - uS) / bay), 0.0), fl, bay / max(fu, 1e-4), h / max(fv, 1e-4));',
    why: 'record the window for the night lights',
  },
  {
    name: 'night lights: none through a floor band',
    find: 'if (fl < run.y - 0.5 && lv > h - 0.22) c = trim;',
    replace: 'if (fl < run.y - 0.5 && lv > h - 0.22) { c = trim; facadeWin.z = 0.0; }',
    why: 'no light through the band (the shells\' band covers the pane there too)',
  },
];

let text = applyPatches(parts.join('\n'), patches);

// ---------------------------------------------------------------------------------------------
// Output

const header = `/*
 * Storey: the building generator of ${UPSTREAM}, lifted out of the page.
 * GENERATED by extract.mjs from the upstream page: change the patches there, never this file.
 *
 * What is here: the data model's queries (storey heights, setback tiers, outlines, styles, party walls), the
 * geometry builder, facades, details, slabs, terraces, roofs and their straight skeleton, and the three LODs
 * (lod0Steps / lod1Steps: full detail and exterior shell, built a storey at a time; buildLOD2: the massing as
 * typed arrays with parameter rows for the facade shader), plus the prototype's stress-test city.
 * What is not: the page's state, editor, UI, play mode, occlusion, materials and LOD system.
 *
 * The page kept everything in one scope; the globals it read are passed in through \`host\` (below), and every
 * change to the upstream code is marked // SWING: and listed in docs/VENDOR.md. Three.js 0.186 and
 * polygon-clipping 0.15.7, as the game pins them.
 */
/* eslint-disable */
import * as THREE from 'three';
import pc from 'polygon-clipping';   // SWING: a module import; the page loaded it as a UMD global

// SWING: polygon-clipping, wrapped. (1) 0.15.7 throws on some exact contacts ("Unable to complete output ring",
// "Unable to find segment"), mostly where a gable's ridge end lies on the roof outline its face is clipped to; the
// page then kept the face unclipped and left the gable end open. A failed operation is retried with the other
// polygons nudged by 0.1 µm to 10 µm. (2) Most calls are simple: two convex rings (a roof face and its outline), or
// one ring strictly inside another (a setback over the storey below). Those are answered directly, as
// polygon-clipping would answer them (closed rings, outer counter-clockwise, holes clockwise, collinear points
// dropped); everything else goes to polygon-clipping.
const pcRetried = { intersection: retried(pc.intersection), difference: retried(pc.difference), union: retried(pc.union) };
export const clipStats = { fast: 0, slow: 0, retried: 0, fastPaths: true };
const counted = (r, fast) => { if (r) clipStats.fast++; return r || (clipStats.slow++, fast()); };
const polygonClipping = {
  intersection: (a, b, ...rest) => counted(!rest.length && clipStats.fastPaths && fastIntersection(a, b), () => pcRetried.intersection(a, b, ...rest)),
  difference: (a, b, ...rest) => counted(!rest.length && clipStats.fastPaths && fastDifference(a, b), () => pcRetried.difference(a, b, ...rest)),
  union: (...g) => (clipStats.slow++, pcRetried.union(...g)),
  xor: pc.xor,
};
function retried(op) {
  return (...geoms) => {
    try { return op(...geoms); } catch (err) {
      clipStats.retried++;
      for (const eps of [1e-7, 1e-6, 1e-5]) {
        try { return op(geoms[0], ...geoms.slice(1).map(g => nudged(g, eps))); } catch (e) { /* try a larger nudge */ }
      }
      throw err;
    }
  };
}
function nudged(g, eps) {
  const move = r => r.map(([x, z]) => [x + eps, z + eps * 0.7071]);
  return typeof g[0][0] === 'number' ? move(g) : typeof g[0][0][0] === 'number' ? g.map(move) : g.map(p => p.map(move));
}
// a polygon argument holding exactly one ring (no holes), as an open ring; else null
function soleRing(g) {
  if (!Array.isArray(g) || !g.length) return null;
  let r = g;
  if (typeof r[0][0] !== 'number') { if (r.length !== 1) return null; r = r[0]; }
  if (typeof r[0][0] !== 'number') { if (r.length !== 1) return null; r = r[0]; }
  if (typeof r[0][0] !== 'number' || r.length < 3) return null;
  const f = r[0], l = r[r.length - 1];
  return f[0] === l[0] && f[1] === l[1] ? r.slice(0, -1) : r;
}
const ringArea2 = r => { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return s; };
const orient = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
function convex(r) {
  const sg = Math.sign(ringArea2(r)); if (!sg) return false;
  for (let i = 0; i < r.length; i++) if (orient(r[i], r[(i + 1) % r.length], r[(i + 2) % r.length]) * sg < -1e-12) return false;
  return true;
}
// drop repeated and (to rounding) collinear points; null if less than a triangle is left
function cleaned(r) {
  let out = r.filter((p, i) => { const q = r[(i + 1) % r.length]; return Math.abs(p[0] - q[0]) > 1e-9 || Math.abs(p[1] - q[1]) > 1e-9; });
  for (let again = true; again && out.length >= 3;) {
    again = false;
    for (let i = 0; i < out.length; i++) {
      const a = out[(i - 1 + out.length) % out.length], b = out[i], c = out[(i + 1) % out.length];
      const ab = Math.hypot(b[0] - a[0], b[1] - a[1]), bc = Math.hypot(c[0] - b[0], c[1] - b[1]);
      if (Math.abs(orient(a, b, c)) <= 1e-12 * Math.max(1, ab * bc) && (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) > 0) { out.splice(i, 1); again = true; break; }
    }
  }
  return out.length >= 3 && Math.abs(ringArea2(out)) > 1e-12 ? out : null;
}
const closedCCW = (r, hole = false) => { const o = (ringArea2(r) > 0) !== hole ? r.slice() : r.slice().reverse(); o.push(o[0]); return o; };
// convex ∩ convex: Sutherland-Hodgman
function fastIntersection(ga, gb) {
  const A = soleRing(ga), B = soleRing(gb);
  if (!A || !B || !convex(A) || !convex(B)) return null;
  const sg = Math.sign(ringArea2(B));
  let out = A;
  for (let i = 0; i < B.length && out.length; i++) {
    const p = B[i], q = B[(i + 1) % B.length], inn = v => orient(p, q, v) * sg >= 0, next = [];
    for (let j = 0; j < out.length; j++) {
      const c = out[j], d = out[(j + 1) % out.length], ic = inn(c), id = inn(d);
      if (ic) next.push(c);
      if (ic !== id) { const oc = orient(p, q, c), od = orient(p, q, d), t = oc / (oc - od); next.push([c[0] + (d[0] - c[0]) * t, c[1] + (d[1] - c[1]) * t]); }
    }
    out = next;
  }
  const r = out.length >= 3 ? cleaned(out) : null;
  return r ? [[closedCCW(r)]] : [];
}
// A − B where one ring lies wholly inside the other, or they are apart
function fastDifference(ga, gb) {
  const A = soleRing(ga), B = soleRing(gb);
  if (!A || !B) return null;
  const inside = (r, x, z) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  const onEdge = (r, x, z) => r.some((a, i) => { const b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, t = ((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / (L * L); return t >= -1e-9 && t <= 1 + 1e-9 && Math.abs(orient(a, b, [x, z])) / L < 1e-7; });
  const crossing = () => A.some((a, i) => { const b = A[(i + 1) % A.length]; return B.some((c, j) => { const d = B[(j + 1) % B.length], o1 = orient(a, b, c), o2 = orient(a, b, d), o3 = orient(c, d, a), o4 = orient(c, d, b); return o1 * o2 < 0 && o3 * o4 < 0; }); });
  // B strictly inside A: A with B as a hole
  if (B.every(p => inside(A, p[0], p[1]) && !onEdge(A, p[0], p[1])) && !A.some(p => inside(B, p[0], p[1]) || onEdge(B, p[0], p[1])) && !crossing()) {
    const a = cleaned(A), b = cleaned(B);
    return a && b ? [[closedCCW(a), closedCCW(b, true)]] : null;
  }
  // A inside convex B (touching allowed): nothing left
  if (convex(B) && A.every(p => inside(B, p[0], p[1]) || onEdge(B, p[0], p[1]))) return [];
  return null;
}

// SWING: the page's globals the generator reads, passed in by whoever runs it (docs/VENDOR.md, storey.d.ts).
export const host = {
  palette: null,                      // the page's state.palette: palette id -> {hex}
  nearRecs: (x, z, rad) => [],        // buildings' records ({id}) near a point: party walls and landings look here
  bById: id => null,                  // a building by id
  recOf: b => ({ idx: 0 }),           // a building's record: its index (a party wall's neighbour, for the cutaway)
  params: null,                       // the ParamTable LOD2 writes its parameter rows into
  seq: 1,                             // the page's state.seq (ids of the test city's buildings)
  buildings: [],                      // the page's state.buildings (the test city keeps clear of the hand-made ones)
  flatShell: false,                   // LOD1 with flat walls and proud panes (the Unity port's lean shell) instead of cut ones
  windowSeed: (b, idx, i, k0) => 0,   // LOD2: the window seed of the facade run on edge i from storey k0 (0: none), for night lights
  windowTag: (b, idx, k, i, j) => 0,  // LOD0/1: the light tag of the window in bay j of edge i on storey k (0: none), for night lights
};
const nearRecs = (x, z, rad) => host.nearRecs(x, z, rad);   // SWING: the page's bgrid lookup, passed in
const bById = id => host.bById(id);                          // SWING: the page's building index, passed in
const recOf = b => host.recOf(b);                            // SWING: the page's LOD records, passed in

`;

const footer = `
// SWING: the page's parameter texture, as an object its owner uploads (rows of 8 RGBA texels, TEX_W texels wide).
export class ParamTable {
  constructor(rows = PARAM_ROWS) { this.width = TEX_W; this.rows = rows; this.arr = new Float32Array(TEX_W * rows * 4); this.slots = TEX_W * rows / SLOT_TEXELS; this.free = []; this.next = 0; this.dirty = false; }
  row(slot) { return this.arr.subarray(slot * SLOT_TEXELS * 4, slot * SLOT_TEXELS * 4 + 24); }
}
// SWING: the fire escapes detailsAt(b,k) returns (hand-placed, anchored to a tier), in its order and form, without
// resolving the style's rule details: those lay out every edge's openings and hash every one of them.
function escapesAt(b,k){
  const N=b.floors.length; if(k>=N) return [];
  const k0=tierStart(b,k), fp=fpAt(b,k), n=fp.length, out=[];
  const onParty=(i,u)=>partyRanges(b,k0,i).some(r=>u>r.s-0.3 && u<r.e+0.3);
  for(const d of b.details||[]){
    const spec=DETAILS[d.kind]; if(!spec || d.kind!=='escape' || d.edge>=n || spec.anchor!=='tier') continue; const L=edgeLen(fp,d.edge), u=d.t*L;
    if(d.k>=N) continue; const run=escapeRun(b,d.k,d.edge,d.t*edgeLen(fpAt(b,d.k),d.edge)), at=run.find(r=>r.k===k);
    if(at){ if(!onParty(at.i,at.u)) out.push({...spec, kind:d.kind, i:at.i, u:at.u, y:0, ka:d.k, k1:run.at(-1).k+1, man:d}); }
    else if(k===d.k-1 && tierStart(b,d.k)===k0){ if(!onParty(d.edge,u)) out.push({...spec, kind:'escape', i:d.edge, u, ladder:true, ka:d.k, k1:run.at(-1).k+1, man:d}); }
  }
  return out;
}
// SWING: the page's memo caches, emptied by their owner (the page never cleared terraceRoofMemo).
export function resetCaches() { CC.clear(); partyMemo.clear(); terraceRoofMemo.clear(); }

// SWING: what the game uses (the page had no exports).
export {
  T_EXT, T_INT, SLAB, GRID, Z4, STYLES, PALETTE, FOOTPRINTS, LOD_TAG, TEX_W, PARAM_ROWS, SLOT_TEXELS, DETAILS, SK,
  clamp, snapG, cm, P, clone, col, shade, area2, pip, segDist, centroid, bbox, hash01,
  floorH, floorBase, roofY, tierStart, fpAt, blankAt, isSetback, tierEnd, tiers, edgeLen, distToEdges, simplePoly, sharedArea,
  terracePolys, exposedRanges, partyRanges, partyMemo, styleAt, shaftTop, coreFits,
  GB, edgeInfo, corners, miter, facadeSpan, facadeOps, bayLayout, winSpec, groundKind, colorsOf, detailsAt, detailRules,
  straightSkeleton, roofType, isPitched, roofParts, terraceRoofParts, hasTerrace, planarTris, tierGeo, buildCtx,
  runJob, lod0Steps, buildLOD0, lod1Steps, buildLOD1, buildLOD2, specOf, slotWrite, freeSlots, escapesAt, escapeRun,
  bboxAll, inBuilding, boundsOf, blankFloor, outlineIssue, pushEdge, insetPoly, rng32, cityBuildings,
};
`;

writeFileSync(join(here, 'storey.js'), header + text + footer);

const shader = `/*
 * Storey's massing facade shader (${UPSTREAM}): windows drawn from the same numbers the geometry LODs use.
 * GENERATED by extract.mjs: change the patches there, never this file.
 */
${applyPatches(shaderPart, shaderPatches).replace('const MASS_FRAG_DECL = `', '// SWING: exported\nexport const MASS_FRAG_DECL = `')}`;
writeFileSync(join(here, 'shader.js'), shader);
console.log(`wrote storey.js (${(header + text + footer).split('\n').length} lines) and shader.js; ${patches.length + shaderPatches.length} patches applied`);
