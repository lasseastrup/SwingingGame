#!/usr/bin/env node
/**
 * Where the city goes on a planet (DESIGN §9.2): scores sites on the natural terrain (no flatten)
 * and prints the best, so the site in `src/world/city/site.ts` can be chosen with the numbers in
 * front of you. A site is a centre on land with a coast on one side: the core all on land, the sea
 * within reach of the harbour, as little hill as possible to cut down.
 *
 *   node tools/city/site.mjs [--seed 5150] [--radius 500] [--top 12] [--map shots/site.png]
 */
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { writeFileSync, mkdirSync } from 'node:fs';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const seed = Number(args.seed ?? 5150);
const R0 = Number(args.radius ?? 500);
const top = Number(args.top ?? 12);

const load = async (p) => (await runnerImport(resolve(root, p), { root })).module;
const field = await load('src/vendor/tinyplanet/planet/heightField.ts');
const params = await load('src/vendor/tinyplanet/planet/params.ts');
const cfg = await load('src/world/planet/config.ts');
const chart = await load('src/world/chart.ts');

const p = cfg.gamePlanetParams(seed);
const shape = params.shapeParamsOf(p, cfg.PLANET_FREQUENCY);
delete shape.flatten;
const heightAt = field.createHeightField(shape);
const scale = cfg.planetScale(p);
const metresPerTerrainUnit = scale.heightScale * scale.metresPerUnit;
const R = chart.GROUND_RADIUS;
/** Metres above the sea at a unit direction. */
const above = (x, y, z) => (heightAt(x, y, z) - p.seaLevel) * metresPerTerrainUnit;

const ANGLES = 48;
const STEP = 10;
const REACH = R0 + 160;

function frame(lat, lon) {
  const c = { x: Math.cos(lat) * Math.cos(lon), y: Math.sin(lat), z: -Math.cos(lat) * Math.sin(lon) };
  const e = { x: -Math.sin(lon), y: 0, z: -Math.cos(lon) };
  const s = { x: Math.sin(lat) * Math.cos(lon), y: -Math.cos(lat), z: -Math.sin(lat) * Math.sin(lon) };
  return { c, e, s };
}

/** Along each of ANGLES rays from the centre: metres above the sea every STEP metres of arc. */
function rays(f) {
  const out = [];
  for (let k = 0; k < ANGLES; k++) {
    const a = (k / ANGLES) * 2 * Math.PI;
    const ca = Math.cos(a), sa = Math.sin(a);
    const hs = [];
    for (let r = 0; r <= REACH; r += STEP) {
      const t = r / R;
      const ct = Math.cos(t), st = Math.sin(t);
      hs.push(above(
        ct * f.c.x + st * (ca * f.e.x + sa * f.s.x),
        ct * f.c.y + st * (ca * f.e.y + sa * f.s.y),
        ct * f.c.z + st * (ca * f.e.z + sa * f.s.z),
      ));
    }
    out.push(hs);
  }
  return out;
}

function score(lat, lon) {
  const hs = rays(frame(lat, lon));
  const CORE = 250;
  let wetCore = 0, core = 0, wetCity = 0, city = 0, cut = 0;
  const coastAt = [];
  for (const ray of hs) {
    // The sea starts where the ray meets 60 m of water in a row (a lake or an inlet is filled).
    let rc = Infinity;
    let run = 0;
    for (let i = 0; i < ray.length; i++) {
      if (ray[i] < 0.5) {
        run += STEP;
        if (run >= 60) { rc = i * STEP - run + STEP; break; }
      } else run = 0;
    }
    coastAt.push(rc);
    for (let i = 0; i * STEP <= R0; i++) {
      const r = i * STEP;
      const wet = ray[i] < 0.5;
      if (r < CORE) { core++; if (wet) wetCore++; }
      if (r < Math.min(R0, rc)) { city++; if (wet) wetCity++; cut += Math.max(0, ray[i] - 4.6); }
    }
  }
  // The longest run of neighbouring rays that meet the sea between CORE and R0 + 50: one sea side.
  const coastal = coastAt.map((rc) => rc >= CORE && rc <= R0 + 50);
  let best = 0;
  for (let k = 0; k < ANGLES; k++) {
    let n = 0;
    while (n < ANGLES && coastal[(k + n) % ANGLES]) n++;
    best = Math.max(best, n);
  }
  const side = best / ANGLES;
  const stray = coastal.filter(Boolean).length - best;
  const tooClose = coastAt.filter((rc) => rc < CORE).length;
  if (city === 0) return { lat, lon, s: -1e9, coast: 0, coreWet: ANGLES, mean: 1, sd: 1, cutMean: 0, reach: coastAt.map(() => 0) };
  const s = -(wetCore / core) * 200 - (wetCity / city) * 60 - Math.abs(side - 0.3) * 80 - stray * 1.5 - tooClose * 4 - (cut / city) * 1.2;
  return { lat, lon, s, coast: side, coreWet: tooClose, mean: wetCity / city, sd: wetCore / core, cutMean: cut / city, reach: coastAt.map((rc) => Math.min(R0, rc - 15)) };
}

const results = [];
const deg = Math.PI / 180;
for (let lat = -36; lat <= 36; lat += 3) {
  for (let lon = -180; lon < 180; lon += 3) results.push(score(lat * deg, lon * deg));
}
results.sort((a, b) => b.s - a.s);
// Keep the best of each neighbourhood.
const picked = [];
for (const r of results) {
  if (picked.length >= top) break;
  if (picked.some((q) => Math.acos(Math.min(1, Math.sin(q.lat) * Math.sin(r.lat) + Math.cos(q.lat) * Math.cos(r.lat) * Math.cos(q.lon - r.lon))) < 25 * deg)) continue;
  picked.push(r);
}
for (const r of picked) {
  console.log(
    `lat ${(r.lat / deg).toFixed(0).padStart(4)}  lon ${(r.lon / deg).toFixed(0).padStart(5)}  score ${r.s.toFixed(1).padStart(6)}  coast ${(r.coast * 100).toFixed(0).padStart(3)}%  ` +
      `sea within the core on ${r.coreWet} rays  water in the city ${(r.mean * 100).toFixed(0)}% (core ${(r.sd * 100).toFixed(0)}%)  cut ${r.cutMean.toFixed(1)} m`,
  );
}

if (args.map) {
  // Equirectangular map: sea blue, land by height, the picked sites as circles of the city radius.
  const W = 1440, H = 720;
  const img = Buffer.alloc(W * H * 3);
  for (let j = 0; j < H; j++) {
    const lat = Math.PI / 2 - ((j + 0.5) / H) * Math.PI;
    for (let i = 0; i < W; i++) {
      const lon = ((i + 0.5) / W) * 2 * Math.PI - Math.PI;
      const m = above(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon));
      const c = m < 0 ? [25, 70 + Math.max(0, 110 + m * 6), 160] : m < 5 ? [170, 220, 130] : m < 15 ? [120, 190, 90] : m < 30 ? [80, 150, 70] : m < 50 ? [150, 140, 80] : [230, 230, 230];
      const k = (j * W + i) * 3;
      img[k] = c[0]; img[k + 1] = c[1]; img[k + 2] = c[2];
      if (i % 120 === 0 || j % 120 === 0) img[k] = img[k + 1] = img[k + 2] = 30;
    }
  }
  picked.forEach((r, idx) => {
    const f = frame(r.lat, r.lon);
    for (let k = 0; k < 720; k++) {
      const a = (k / 720) * 2 * Math.PI;
      const rr = r.reach[Math.floor((k / 720) * ANGLES)];
      const t = rr / R;
      const d = {
        x: Math.cos(t) * f.c.x + Math.sin(t) * (Math.cos(a) * f.e.x + Math.sin(a) * f.s.x),
        y: Math.cos(t) * f.c.y + Math.sin(t) * (Math.cos(a) * f.e.y + Math.sin(a) * f.s.y),
        z: Math.cos(t) * f.c.z + Math.sin(t) * (Math.cos(a) * f.e.z + Math.sin(a) * f.s.z),
      };
      const lat = Math.asin(d.y), lon = Math.atan2(-d.z, d.x);
      const i = Math.floor(((lon + Math.PI) / (2 * Math.PI)) * W), j = Math.floor(((Math.PI / 2 - lat) / Math.PI) * H);
      if (i < 0 || i >= W || j < 0 || j >= H) continue;
      const q = (j * W + i) * 3;
      const col = idx === 0 ? [255, 40, 40] : [255, 255, 255];
      img[q] = col[0]; img[q + 1] = col[1]; img[q + 2] = col[2];
    }
  });
  mkdirSync(dirname(resolve(root, args.map)), { recursive: true });
  writeFileSync(resolve(root, args.map).replace(/\.png$/, '.ppm'), Buffer.concat([Buffer.from(`P6 ${W} ${H} 255\n`), img]));
  console.log(`map: ${resolve(root, args.map).replace(/\.png$/, '.ppm')} (PPM; equirectangular, grid every 30°, best site red)`);
}
