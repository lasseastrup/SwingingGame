// What Microsoft's compiler was given: when, for how long, on which thread, and whether it had it before.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
export function report(file) {
  const all = JSON.parse(readFileSync(file, 'utf8')).traceEvents;
  const names = new Map(), procs = new Map();
  for (const e of all) if (e.ph === 'M') { if (e.name === 'thread_name') names.set(`${e.pid}/${e.tid}`, e.args.name); if (e.name === 'process_name') procs.set(e.pid, e.args.name); }
  const real = all.filter((e) => e.ph !== 'M' && e.ts > 0);
  const start = Math.min(...real.map((e) => e.ts));
  const kinds = new Map();
  for (const e of real) { const k = `${e.cat}: ${e.name}`; const v = kinds.get(k) || { n: 0, ms: 0, most: 0 }; v.n++; const d = (e.dur || 0) / 1000; v.ms += d; v.most = Math.max(v.most, d); kinds.set(k, v); }
  console.log(`----- the trace: ${real.length} events over ${((Math.max(...real.map((e) => e.ts)) - start) / 1e6).toFixed(1)} s`);
  for (const [k, v] of [...kinds].sort((a, b) => b[1].ms - a[1].ms).slice(0, 45)) console.log(`${k.slice(0, 90).padEnd(90)} ×${String(v.n).padStart(6)}  ${v.ms.toFixed(0).padStart(8)} ms, longest ${v.most.toFixed(1)}`);
  // Begin/end pairs, where there are no whole events.
  const open = new Map(), compiles = [];
  for (const e of real.sort((a, b) => a.ts - b.ts)) {
    if (!/D3DCompile|compileToBinary|compileToExecutable/i.test(e.name)) continue;
    const key = `${e.pid}/${e.tid}/${e.name}`;
    if (e.ph === 'X') compiles.push({ ...e, dur: e.dur });
    else if (e.ph === 'B') open.set(key, [...(open.get(key) || []), e]);
    else if (e.ph === 'E') { const s = open.get(key)?.pop(); if (s) compiles.push({ ...s, dur: e.ts - s.ts }); }
  }
  const seen = new Map();
  console.log(`----- ${compiles.length} compiles, ${(compiles.reduce((s, e) => s + e.dur, 0) / 1e6).toFixed(1)} s of them`);
  for (const e of compiles.sort((a, b) => a.ts - b.ts)) {
    const src = String(e.args?.source ?? ''), uniforms = [...new Set([...src.matchAll(/\b_(u[A-Z]\w*)/g)].map((m) => m[1]))].slice(0, 9).join(' ');
    const h = createHash('md5').update(src).digest('hex').slice(0, 6), again = seen.get(h); seen.set(h, true);
    const kind = /SV_TARGET|PS_OUTPUT/.test(src) ? 'pixel' : /VS_OUTPUT/.test(src) ? 'vertex' : /TriangleStream|PointStream|LineStream/.test(src) ? 'geometry' : '?';
    if (e.dur > 1000 * Number(process.env.OVER || 20) || /Main/.test(names.get(`${e.pid}/${e.tid}`) || '')) console.log(`${((e.ts - start) / 1e6).toFixed(2).padStart(8)} s ${(e.dur / 1000).toFixed(0).padStart(6)} ms  ${(names.get(`${e.pid}/${e.tid}`) || e.tid).toString().padEnd(22)} ${kind.padEnd(8)} ${String(src.length).padStart(7)} long ${h}${again ? ' AGAIN' : ''}  ${uniforms}`);
  }
}
if (process.argv[1]?.endsWith('trace.mjs') && process.argv[2]) report(process.argv[2]);
