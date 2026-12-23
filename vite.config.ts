import { defineConfig, type Plugin } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const PUBLIC_DIR = 'public';
/** The sound packs, each with the mark the game asks for it by (`sfx/<pack>.mp3?v=<mark>`, src/audio/sprites.ts). */
const SFX_MANIFEST = 'src/audio/sfxManifest.json';

function listFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listFiles(full));
    else out.push(full);
  }
  return out;
}

/**
 * Emits `sw.js` with a precache list of every file in the build, so the game works offline after
 * the first visit and launches from the home screen like an app. Adapted from Tiny Planet.
 *
 * Whatever has its version in its address is listed under exactly the address the game uses: the page has
 * most of it already by the time the copy is made, and then nothing of it is fetched twice.
 */
function serviceWorker(): Plugin {
  return {
    name: 'pocketswing-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const hash = createHash('sha256');
      const files = new Set<string>(['./']);
      for (const [fileName, output] of Object.entries(bundle)) {
        if (fileName.endsWith('.map')) continue;
        files.add(fileName);
        hash.update(fileName);
        if (output.type === 'asset') hash.update(output.source);
        else hash.update(output.code);
      }
      const packs = (JSON.parse(readFileSync(SFX_MANIFEST, 'utf8')) as { packs: Record<string, [mark: string, ...unknown[]]> }).packs;
      for (const full of listFiles(PUBLIC_DIR)) {
        const rel = relative(PUBLIC_DIR, full).split('\\').join('/');
        // The cast's recordings stream in as the story needs them; the worker keeps those it has seen.
        if (rel.startsWith('voice/')) continue;
        const pack = /^sfx\/(.+)\.mp3$/.exec(rel)?.[1];
        files.add(pack && packs[pack] ? `${rel}?v=${packs[pack][0]}` : rel);
        hash.update(rel);
        hash.update(readFileSync(full));
      }
      const template = readFileSync('scripts/sw-template.js', 'utf8');
      const source = template
        .replace('__VERSION__', hash.digest('hex').slice(0, 12))
        .replace('__PRECACHE__', JSON.stringify([...files], null, 2));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  // Relative base so the build works on GitHub Pages under /<repo>/, and inside a native wrapper.
  base: './',
  plugins: [serviceWorker()],
  // Source maps hold the text of every source file, and whatever is in dist/ is published: they are made
  // only when somebody asks for them, to measure with (`SOURCEMAPS=1 npm run build`, tools/scripts/load.mjs).
  build: { target: 'es2022', chunkSizeWarningLimit: 2000, sourcemap: process.env.SOURCEMAPS === '1' },
  worker: { format: 'es' },
  server: { host: true },
});
