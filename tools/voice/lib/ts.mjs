/**
 * Loads the game's TypeScript modules into a Node tool, through Vite (which the project has anyway):
 * the script, the mix tables and the synthesis are read from their source, never copied.
 */
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

let server = null;

/** Import `path` (from the repository's root, e.g. 'src/story/script.ts'). */
export async function loadTs(path) {
  if (!server) {
    const { createServer } = await import('vite');
    server = await createServer({
      root: ROOT,
      logLevel: 'error',
      appType: 'custom',
      server: { middlewareMode: true, hmr: false, watch: null },
      optimizeDeps: { noDiscovery: true, include: [] },
    });
  }
  return server.ssrLoadModule(`/${path}`);
}

/** Close the loader; a tool calls this once it is done, or Node would stay alive. */
export async function closeTs() {
  await server?.close();
  server = null;
}
