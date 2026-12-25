// Plays the menu in the Chrome of a Windows machine, on Direct3D 11, and tells what its graphics process did.
// node probe.mjs  with URL, SIZE=WxH, SECONDS (in the menu), TRACE=1, FLAGS="...", SHOT=1, STEPS (see below)
import { chromium } from 'playwright-core';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, statSync } from 'node:fs';

const env = process.env, [width, height] = (env.SIZE || '960x540').split('x').map(Number);
const url = env.URL || 'https://lasseastrup.github.io/SwingingGame/?quality=medium';
const seconds = Number(env.STAY || env.SECONDS || 90);
const log = `${process.cwd()}\\chrome.log`, traceFile = `${process.cwd()}\\trace.json`;
const t0 = Date.now(), say = (m) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} s  ${m}`);
const flags = (env.FLAGS || '--use-gl=angle --use-angle=d3d11 --ignore-gpu-blocklist').split(' ').filter(Boolean);
const args = [...flags, '--mute-audio', '--enable-logging', `--log-file=${log}`, '--no-first-run', '--no-default-browser-check'];
say(`flags ${flags.join(' ')}`);
const browser = await chromium.launch({ channel: 'chrome', headless: false, args, ignoreDefaultArgs: ['--disable-gpu-watchdog', '--enable-unsafe-swiftshader', '--disable-field-trial-config'] });
say(`Chrome ${browser.version()}`);
const sys = await browser.newBrowserCDPSession();
const graphics = async () => (await sys.send('SystemInfo.getProcessInfo')).processInfo.filter((p) => p.type === 'GPU');
const memory = (pid) => { try { return execSync(`powershell -NoProfile -Command "$p = Get-Process -Id ${pid}; '{0:N0} MB private, {1:N0} MB in use, {2} handles, {3} threads' -f ($p.PrivateMemorySize64/1MB), ($p.WorkingSet64/1MB), $p.HandleCount, $p.Threads.Count"`, { encoding: 'utf8' }).trim(); } catch { return 'gone'; } };
let pid = 0;
const process_ = async (when) => { const p = (await graphics())[0]; if (!p) return say(`${when}: NO graphics process`); if (pid && p.id !== pid) say(`*** ANOTHER GRAPHICS PROCESS: ${pid} -> ${p.id}`); pid = p.id; say(`${when}: graphics process ${p.id}, ${p.cpuTime.toFixed(1)} s of work, ${memory(p.id)}`); };

const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
const deep = () => { const out = []; const walk = (n) => { if (n.nodeType === 3) { const t = n.data.trim(); if (t) out.push(t); return; } if (/^(STYLE|SCRIPT)$/.test(n.nodeName)) return; if (n.shadowRoot) walk(n.shadowRoot); for (const c of n.childNodes) walk(c); if (/^(LI|TR|DIV|H\d|P)$/.test(n.nodeName)) out.push('\n'); }; walk(document.documentElement); return out.join(' ').replace(/ *\n[ \n]*/g, '\n'); };
const aboutGpu = async (when) => { const p = await context.newPage(); await p.goto('chrome://gpu').catch((e) => say(`chrome://gpu: ${e.message}`)); await p.waitForTimeout(3000); const t = await p.evaluate(deep); console.log(`----- chrome://gpu ${when}\n${env.GPUALL ? t : t.split('\n').filter((l) => /WebGL|Canvas:|Raster|Compositing|Graphite|Skia|ANGLE|GL_|Driver|GPU0|Direct|D3D|Log|\bError|ERROR|WARN|lost|crash|exit|watchdog|hang|Problems|workaround|Command Line|Chrome version|Operating|Display/i.test(l)).slice(0, 120).join('\n')}\n-----`); await p.close(); };

const page = await context.newPage();
page.on('pageerror', (e) => say(`uncaught: ${String(e).slice(0, 300)}`));
const heard = new Map();
page.on('console', (m) => { const t = m.text().slice(0, 300), n = (heard.get(t) || 0) + 1; heard.set(t, n); if (n < 3 && m.type() !== 'log') say(`console ${m.type()}: ${t}`); });
page.on('crash', () => say('*** THE PAGE CRASHED'));
await page.addInitScript(() => {
  window.__lost = [];
  const real = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
    const c = real.call(this, kind, ...rest);
    if (/webgl/.test(kind) && c && !this.__heard) { this.__heard = true; for (const k of ['webglcontextlost', 'webglcontextrestored']) this.addEventListener(k, (e) => { console.warn(`CANVAS ${k} ${e.statusMessage || ''}`); window.__lost.push([k, performance.now()]); }); }
    return c;
  };
});
if (env.TRACE) { await browser.startTracing(undefined, { path: traceFile, categories: (env.CATEGORIES || 'gpu.angle').split(',') }); say('tracing'); }
await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 90000 });
say(`card: ${await page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'); if (!g) return 'NO WEBGL 2'; const i = g.getExtension('WEBGL_debug_renderer_info'); const r = g.getParameter(i.UNMASKED_RENDERER_WEBGL) + ' | ' + g.getSupportedExtensions().join(' '); g.getExtension('WEBGL_lose_context').loseContext(); return r; })}`);
await process_('page open');
const state = () => page.evaluate(() => { const s = window.__sandbox, a = s?.app; return a ? { state: a.state, playable: s.playable, watch: a.watch?.state, losses: a.watch?.losses, tier: a.quality?.quality.tier, frames: a.frameCount, loader: !!document.querySelector('.ld.is-open'), card: !!document.querySelector('.sb.is-open'), size: `${a.renderer.domElement.width}x${a.renderer.domElement.height}` } : null; }).catch((e) => ({ failed: e.message.split('\n')[0] }));
let ready = 0, before = 0, at = Date.now();
const until = Date.now() + 1000 * (seconds + 420);
let n = 0;
while (Date.now() < until && (!ready || Date.now() < ready + 1000 * seconds)) {
  await page.waitForTimeout(5000);
  const s = await Promise.race([state(), new Promise((r) => setTimeout(() => r({ silent: true }), 20000))]);
  if (!ready && s?.playable && !s.loader) {
    ready = Date.now(); say('THE CITY IS READY'); await process_('  ');
    if (env.GROW) { const [w, h] = env.GROW.split('x').map(Number); await page.setViewportSize({ width: w, height: h }); say(`the window is ${env.GROW} now`); }
  }
  const fps = s?.frames ? ((s.frames - before) / ((Date.now() - at) / 1000)).toFixed(1) : '-'; before = s?.frames ?? before; at = Date.now();
  if (n++ % 2 === 0 || !ready) { say(`${JSON.stringify(s)} ${fps} frames/s`); await process_('  '); }
}
if (env.PLAY) { await page.click('[data-screen="menu"] [data-action="play"]').catch((e) => say(e.message.split('\n')[0])); await page.waitForTimeout(1000 * Number(env.PLAY)); say(`after Play: ${JSON.stringify(await state())}`); await process_('  '); }
say(`lost: ${JSON.stringify(await page.evaluate(() => window.__lost).catch(() => 'no answer'))}`);
if (env.SHOT) { const j = await page.screenshot({ type: 'jpeg', quality: 45, timeout: 60000 }).catch((e) => (say(`no picture: ${e.message.split('\n')[0]}`), null)); if (j) console.log(`PICTURE ${j.toString('base64')}`); }
if (env.TRACE) {
  await Promise.race([browser.stopTracing(), new Promise((r) => setTimeout(r, 120000))]).catch((e) => say(`trace: ${e.message}`));
  if (existsSync(traceFile)) say(`trace of ${(statSync(traceFile).size / 1e6).toFixed(1)} MB`);
}
await aboutGpu('at the end').catch((e) => say(`chrome://gpu: ${e.message}`));
for (const [t, c] of heard) if (c > 2) say(`console ×${c}: ${t.slice(0, 200)}`);
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 20000))]);
if (existsSync(log)) { const t = readFileSync(log, 'utf8'); console.log(`----- Chrome's own log, ${t.length} bytes\n${t.split('\n').filter((l) => !/CONSOLE|registration_request|DEPRECATED_ENDPOINT|gcm|usb_/.test(l)).slice(0, 300).map((l) => l.slice(0, 500)).join('\n')}\n-----`); }
if (env.TRACE && existsSync(traceFile)) {
  const { report } = await import('./trace.mjs');
  report(traceFile);
}
process.exit(0);
