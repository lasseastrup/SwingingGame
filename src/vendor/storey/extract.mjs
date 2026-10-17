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
    name: "leave out the editor's detail tool",
    from: "// the editor's detail tool at a facade hit",
    to: 'return {d:{kind, k, edge:ed.i, t:u/L, y:+y.toFixed(2)}, box:box(u, floorBase(b,k)+y, floorBase(b,k)+y+spec.h, spec.w, spec.d)};\n}\n',
    replace: "// SWING: detailPlace (the editor's detail tool) is left out: nothing here edits buildings\n",
  },
];

let text = parts.join('\n');
for (const p of patches) {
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

// SWING: polygon-clipping 0.15.7 throws on some exact contacts ("Unable to complete output ring", "Unable to find
// segment"), mostly where a gable's ridge end lies on the roof outline it is clipped to; the page then kept the face
// unclipped and left the gable end open. A failed operation is retried with the other polygons nudged by 0.1 µm to
// 10 µm, which changes nothing that matters; operations that succeed are untouched.
const polygonClipping = { intersection: retried(pc.intersection), difference: retried(pc.difference), union: retried(pc.union), xor: pc.xor };
function retried(op) {
  return (...geoms) => {
    try { return op(...geoms); } catch (err) {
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
  runJob, lod0Steps, buildLOD0, lod1Steps, buildLOD1, buildLOD2, specOf, slotWrite, freeSlots,
  bboxAll, inBuilding, boundsOf, blankFloor, outlineIssue, pushEdge, insetPoly, rng32, cityBuildings,
};
`;

writeFileSync(join(here, 'storey.js'), header + text + footer);

const shader = `/*
 * Storey's massing facade shader (${UPSTREAM}): windows drawn from the same numbers the geometry LODs use.
 * GENERATED by extract.mjs: change the patches there, never this file.
 */
${shaderPart.replace('const MASS_FRAG_DECL = `', '// SWING: exported\nexport const MASS_FRAG_DECL = `')}`;
writeFileSync(join(here, 'shader.js'), shader);
console.log(`wrote storey.js (${(header + text + footer).split('\n').length} lines) and shader.js; ${patches.length} patches applied`);
