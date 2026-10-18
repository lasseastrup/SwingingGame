#!/usr/bin/env node
/**
 * Draw the city's street plan from above (DESIGN §9.3): the outline, the districts, every road at
 * its width, and, with --blocks, the blocks and lots. For looking at the layout while changing it.
 *
 *   node tools/city/plan.mjs [--seed 1] [--out shots/city/plan.png] [--blocks] [--size 1400]
 */
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { runnerImport } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]] : acc), []),
);
const seed = Number(args.seed ?? 1);
const out = resolve(root, args.out ?? 'shots/city/plan.png');
const S = Number(args.size ?? 1400);
const load = async (p) => (await runnerImport(resolve(root, p), { root })).module;
const cfg = await load('src/world/planet/config.ts');
const site = await load('src/world/site.ts');
const planMod = await load('src/world/layout/plan.ts');
const params = await load('src/world/layout/params.ts');

const outline = cfg.defaultCityOutline();
const t0 = performance.now();
const plan = planMod.generateStreetPlan(seed, outline);
const planMs = performance.now() - t0;
let city = null;
if (args.blocks) {
  const layout = await load('src/world/layout/index.ts');
  city = layout.generateCityPlan(seed);
}

const COLORS = {
  downtown: '#5b6b8c', midtown: '#7d8fb3', oldtown: '#c08a5a', park: '#6fae5a', harbour: '#8a8f99', residential: '#c9b37d',
};
const half = 640;
const X = (x) => ((x + half) / (2 * half)) * S;
const Z = (z) => ((z + half) / (2 * half)) * S;
const px = (m) => (m / (2 * half)) * S;
const svg = [];
svg.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">`);
svg.push(`<rect width="${S}" height="${S}" fill="#2a5a8a"/>`);
// The outline: shore samples blue-ish edge, land green.
const ol = [];
for (let i = 0; i < 360; i++) {
  const a = (i / 360) * Math.PI * 2;
  const [x, z] = site.outlinePoint(outline, a, 0);
  ol.push(`${X(x).toFixed(1)},${Z(z).toFixed(1)}`);
}
svg.push(`<polygon points="${ol.join(' ')}" fill="#cfc8b4" stroke="#4a7a3a" stroke-width="3"/>`);
for (const piece of plan.pieces) svg.push(`<polygon points="${piece.polygon.map(([x, z]) => `${X(x).toFixed(1)},${Z(z).toFixed(1)}`).join(' ')}" fill="${COLORS[piece.district]}" stroke="none"/>`);
if (city) {
  for (const b of city.blocks) svg.push(`<polygon points="${b.polygon.map(([x, z]) => `${X(x).toFixed(1)},${Z(z).toFixed(1)}`).join(' ')}" fill="none" stroke="#222" stroke-width="0.6"/>`);
  for (const l of city.layout.lots) svg.push(`<polygon points="${l.outline.map(([x, z]) => `${X(x).toFixed(1)},${Z(z).toFixed(1)}`).join(' ')}" fill="${COLORS[l.district]}" stroke="#111" stroke-width="0.4"/>`);
}
// Roads at their whole width.
const width = (cls) => 2 * params.halfWidth(params.ROAD_CLASSES[cls]);
for (const r of plan.roads) {
  const pts = r.points.map(([x, z]) => `${X(x).toFixed(1)},${Z(z).toFixed(1)}`).join(' ');
  const tag = "polyline";
  svg.push(`<${tag} points="${pts}" fill="none" stroke="${r.role === 'grid' ? '#f4f1ea' : '#ffffff'}" stroke-opacity="0.95" stroke-width="${px(width(r.cls)).toFixed(2)}" stroke-linejoin="round"/>`);
}
for (const r of plan.roads) {
  const pts = r.points.map(([x, z]) => `${X(x).toFixed(1)},${Z(z).toFixed(1)}`).join(' ');
  const tag = "polyline";
  svg.push(`<${tag} points="${pts}" fill="none" stroke="#444" stroke-width="0.7"/>`);
}
svg.push(`<text x="12" y="28" font-family="sans-serif" font-size="20" fill="white">seed ${seed}: ${plan.roads.length} roads, ${plan.roads.filter((r) => r.role === 'grid').length} streets${city ? `, ${city.blocks.length} blocks, ${city.layout.lots.length} lots` : ''}</text>`);
svg.push('</svg>');
mkdirSync(dirname(out), { recursive: true });
const svgPath = out.replace(/\.png$/, '.svg');
writeFileSync(svgPath, svg.join('\n'));
// The preinstalled Chromium draws the SVG (never download a browser).
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/opt/pw-browsers/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: S, height: S } });
await page.goto(pathToFileURL(svgPath).href);
await page.screenshot({ path: out });
await browser.close();
console.log(`plan in ${planMs.toFixed(1)} ms${city ? `, city plan in ${city.timings.totalMs.toFixed(0)} ms` : ''} → ${out}`);
