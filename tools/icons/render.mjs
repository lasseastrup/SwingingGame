#!/usr/bin/env node
/**
 * Renders the app icons from the drawing in src/ui/art/icon.ts into public/icons/, with the
 * preinstalled Chromium (the harness's), so the PNGs match the SVG exactly:
 *
 *   node tools/icons/render.mjs
 *
 *   apple-touch-icon.png   180  iOS home screen (iOS rounds the corners itself)
 *   icon-192.png           192  manifest, purpose any
 *   icon-512.png           512  manifest, purpose any
 *   icon-maskable-512.png  512  manifest, purpose maskable (motif inside the central 80% circle)
 *   favicon-32.png          32  browser tab
 *   favicon.svg                 browser tab, where SVG favicons work
 *
 * Vite loads the TypeScript source, so there is one drawing, made of the interface's own parts.
 * Chromium comes from /opt/pw-browsers (override with CHROME=path); nothing is downloaded.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const vite = await createServer({ root, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false, watch: null } });
const { appIconSvg } = await vite.ssrLoadModule('/src/ui/art/icon.ts');
await vite.close();

const out = join(root, 'public/icons');
mkdirSync(out, { recursive: true });

const icons = [
  { file: 'apple-touch-icon.png', size: 180, svg: appIconSvg() },
  { file: 'icon-192.png', size: 192, svg: appIconSvg() },
  { file: 'icon-512.png', size: 512, svg: appIconSvg() },
  { file: 'icon-maskable-512.png', size: 512, svg: appIconSvg({ maskable: true }) },
  { file: 'favicon-32.png', size: 32, svg: appIconSvg({ small: true }) },
];

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/opt/pw-browsers/chromium', headless: true, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  for (const icon of icons) {
    await page.setViewportSize({ width: icon.size, height: icon.size });
    const svg = icon.svg.replace('width="512" height="512"', `width="${icon.size}" height="${icon.size}"`);
    await page.setContent(`<!doctype html><html><body style="margin:0;background:#0b8f83">${svg}</body></html>`);
    await page.screenshot({ path: join(out, icon.file), omitBackground: false, clip: { x: 0, y: 0, width: icon.size, height: icon.size } });
    console.log(`${icon.file} ${icon.size}×${icon.size}`);
  }
} finally {
  await browser.close();
}
writeFileSync(join(out, 'favicon.svg'), appIconSvg({ small: true }) + '\n');
console.log('favicon.svg');
