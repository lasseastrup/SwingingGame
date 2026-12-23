/**
 * A browser page that can import the game's own source, for renders that need Web Audio but no
 * screen. Unlike `tools/shoot.mjs` it draws nothing, so it takes no turn among the harnesses, and it
 * does not watch the sources: somebody saving a file must not reload the page under a long render.
 */
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

/** Open one, hand it to `use(page)`, and clear up whatever happens. `log` hears the page's own console. */
export async function withPage(use, log = () => {}) {
  const { createServer } = await import('vite');
  const server = await createServer({ root: ROOT, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
  await server.listen();
  const browser = await chromium.launch({
    executablePath: process.env.CHROME ?? '/opt/pw-browsers/chromium',
    headless: true,
    args: ['--no-sandbox', '--disable-gpu', '--autoplay-policy=no-user-gesture-required'],
  });
  try {
    const page = await browser.newPage();
    page.on('console', (m) => log(m.type(), m.text()));
    page.on('pageerror', (e) => log('error', e.message));
    // An empty page at the game's address: the sources are imported from there.
    await page.route('**/__silence', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>sound</title>' }));
    await page.goto(`${server.resolvedUrls.local[0]}__silence`);
    return await use(page);
  } finally {
    await browser.close();
    await server.close();
  }
}
