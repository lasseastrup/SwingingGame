// What the PC of the report goes through: it has the old version, loses its picture in it, is shown the card, and gets the new
// version with F5. node update.mjs with OLD=<dist> NEW=<dist>, SIZE, GROW, SECONDS (in the new menu), QUERY; KILLS=2 where the
// old version does not lose the picture by itself (anywhere but on Windows).
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
const env = process.env;
const { chromium } = createRequire(resolve(env.MODULES || '.', 'package.json'))('playwright-core');
const [width, height] = (env.SIZE || '640x360').split('x').map(Number), windows = process.platform === 'win32', port = Number(env.PORT || 4185);
let root = env.OLD;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.woff2': 'font/woff2' };
const server = createServer((q, r) => {
  let p = join(root, decodeURIComponent(q.url.split('?')[0])); if (existsSync(p) && statSync(p).isDirectory()) p = join(p, 'index.html');
  if (!existsSync(p)) { r.writeHead(404); return r.end(); }
  // (As the public site sends them, but for the ten minutes a page may be kept: they have long gone by.)
  r.writeHead(200, { 'content-type': TYPES[extname(p)] ?? 'application/octet-stream', 'cache-control': extname(p) === '.html' ? 'max-age=0' : 'max-age=600' }); r.end(readFileSync(p));
}).listen(port, '127.0.0.1');
const t0 = Date.now(), say = (m) => console.log(`${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} s  ${m}`);
const args = windows
  ? ['--use-gl=angle', '--use-angle=d3d11', '--ignore-gpu-blocklist', '--mute-audio', '--no-first-run', '--no-default-browser-check']
  : ['--no-sandbox', '--mute-audio', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
const browser = await chromium.launch(windows
  ? { channel: 'chrome', headless: false, args, ignoreDefaultArgs: ['--disable-gpu-watchdog', '--enable-unsafe-swiftshader', '--disable-field-trial-config'] }
  : { executablePath: '/opt/pw-browsers/chromium', args });
const cdp = await browser.newBrowserCDPSession();
const graphics = async () => (await cdp.send('SystemInfo.getProcessInfo')).processInfo.find((p) => p.type === 'GPU')?.id ?? 0;
const page = await (await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 })).newPage();
page.on('pageerror', (e) => say('uncaught ' + String(e).slice(0, 200)));
const heard = new Set();
page.on('console', (m) => { const t = m.text().replace(/\s+/g, ' ').slice(0, 260); if (m.type() !== 'log' && !heard.has(t) && /X\d{4}|D3D|CONTEXT|lost|shader/i.test(t)) { heard.add(t); say(`console ${m.type()}: ${t}`); } });
const state = () => page.evaluate(() => {
  const s = window.__sandbox, a = s?.app, card = document.querySelector('.sb.is-open'), file = document.querySelector('script[type=module][src]')?.src.match(/index-[\w-]+/)?.[0];
  return { file, saved: !!navigator.serviceWorker.controller, state: a?.state, playable: s?.playable ?? false, watch: a?.watch?.state, losses: a?.watch?.losses, tier: a?.quality?.quality.tier, frames: a?.frameCount, loader: !!document.querySelector('.ld.is-open'), card: card ? card.innerText.replace(/\s+/g, ' ').slice(0, 400) : null };
}).catch((e) => ({ failed: e.message.split('\n')[0] }));
const picture = async (n) => { const j = await page.screenshot({ type: 'jpeg', quality: 60, timeout: 60000 }).catch(() => null); if (!j) return say(`no picture of ${n}`); if (env.OUT) writeFileSync(join(env.OUT, `${n}.jpg`), j); else console.log(`PICTURE ${n} ${j.toString('base64')}`); };
const small = () => page.evaluate(() => [...document.querySelectorAll('.sg__small')].map((e) => e.textContent).join(' | ')).catch(() => '');
const remembered = () => page.evaluate(() => Object.entries(localStorage).filter(([k]) => /loss|lost|picture/i.test(k)).map(([k, v]) => `${k}: ${v.slice(0, 300)}`).join('\n          ')).catch(() => '?');
const until = async (what, seconds, ok) => { const end = Date.now() + 1000 * seconds; for (;;) { const s = await state(); if (ok(s)) return s; if (Date.now() > end) { say(`GAVE UP waiting for ${what}: ${JSON.stringify(s)}`); return s; } await page.waitForTimeout(1000); } };
const troubles = [], must = (ok, m) => { say(`${ok ? 'good' : 'NOT GOOD'}: ${m}`); if (!ok) troubles.push(m); };

const url = `http://localhost:${port}/${env.QUERY || ''}`;
await page.goto(url);
say(`Chrome ${browser.version()}, ${await page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'); if (!g) return 'NO WEBGL 2'; const r = g.getParameter(g.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL); g.getExtension('WEBGL_lose_context').loseContext(); return r; })}, graphics process ${await graphics()}`);
let s = await state(); say(`the old version: ${JSON.stringify(s)}`);
if (env.KILLS) {
  await until('the city', 200, (x) => x.playable && !x.loader);
  for (let k = 0; k < Number(env.KILLS); k++) { process.kill(await graphics(), 'SIGKILL'); await page.waitForTimeout(4000); }
}
s = await until('the card', Number(env.PATIENCE || 420), (x) => x.card);
say(`graphics process ${await graphics()}, ${JSON.stringify(s)}`);
must(!!s.card, 'the old version ends with the card of the report'); await page.waitForTimeout(1500); await picture('1-old');
say(`remembered: ${await remembered()}`);

root = env.NEW; say('------ the new version is on the site now; F5');
await page.reload(); const before = await graphics();
s = await until('the city', 420, (x) => x.playable && !x.loader);
say(`${JSON.stringify(s)}, graphics process ${before}`);
must(s.file !== undefined && readFileSync(join(env.NEW, 'index.html'), 'utf8').includes(s.file), `F5 brings the new version (${s.file})`);
if (env.GROW) { const [w, h] = env.GROW.split('x').map(Number); await page.setViewportSize({ width: w, height: h }); say(`the window is ${env.GROW} now`); }
const from = (await state()).frames ?? 0;
await page.waitForTimeout(1000 * Number(env.SECONDS_ || 60));
s = await state(); say(`after ${env.SECONDS_ || 60} s in the menu: ${JSON.stringify(s)}, ${(s.frames ?? 0) - from} frames`); await picture('2-new-menu');
must(s.watch === 'there' && s.losses === 0 && !s.card, 'the picture stays in the menu');
must((s.frames ?? 0) > from, 'and moves');
say(`small print in Settings: "${await small()}"`);
await page.click('[data-screen="menu"] [data-action="play"]').catch((e) => say(e.message.split('\n')[0]));
await page.waitForTimeout(1000 * Number(env.PLAY || 25));
s = await state(); say(`after Play: ${JSON.stringify(s)}`); await picture('3-new-play');
must(s.state === 'play' && s.watch === 'there' && s.losses === 0, 'Play leads into the game, and the picture stays');
must((await graphics()) === before, 'it is the same graphics process all the time');
say(`remembered: ${await remembered()}`);
await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 20000))]); server.close();
say(troubles.length ? `${troubles.length} NOT GOOD: ${troubles.join('; ')}` : 'all good'); process.exit(troubles.length ? 1 : 0);
