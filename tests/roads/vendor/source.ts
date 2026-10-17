/**
 * Reading the source as text, for the gates that are about the source itself.
 *
 * Most tests here run the code. A few instead assert things *about* it — that a
 * decision never calls a random number generator, that a simulation never names
 * a polyline — because those are properties no run can demonstrate: a passing
 * test proves the path it took was fine, and the whole point of these is to
 * catch the line somebody adds next week on a path nothing exercises yet.
 *
 * Shared so there is one scanner rather than one per gate. A second copy is a
 * second thing to teach about template literals.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// SWING: the vendored copy lives under src/vendor/roads, three levels up from this test.
export const SRC = join(__dirname, '..', '..', '..', 'src', 'vendor', 'roads');
export const read = (path: string) => readFileSync(path, 'utf8');

/** Every TypeScript file under a directory, recursively. */
export function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...filesUnder(path));
    else if (entry.name.endsWith('.ts')) out.push(path);
  }
  return out.sort();
}

/**
 * Source with its comments taken out.
 *
 * Load-bearing, and not a nicety: every banned call below appears in a comment
 * somewhere in these files, explaining why it is not used. A grep over the raw
 * text reports those and nothing else, which is a gate that fires on its own
 * documentation and is switched off within the day.
 *
 * Strings are tracked so that a `//` inside one does not swallow the rest of a
 * line. Regular expressions are not, because none of these files contains one —
 * if that changes, a literal like `/a\/\/b/` would blind the scanner from there
 * to the end of the line, and the fix is to teach this about them rather than to
 * work around it.
 */
export function withoutComments(source: string): string {
  let out = '';
  let i = 0;
  let quote = '';

  while (i < source.length) {
    const c = source[i];
    const next = source[i + 1];

    if (quote) {
      if (c === '\\') {
        out += '  ';
        i += 2;
        continue;
      }
      if (c === quote) quote = '';
      out += c;
      i += 1;
      continue;
    }

    if (c === '"' || c === "'" || c === '`') {
      quote = c;
      out += c;
      i += 1;
      continue;
    }

    if (c === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') {
        out += ' ';
        i += 1;
      }
      continue;
    }

    if (c === '/' && next === '*') {
      const end = source.indexOf('*/', i + 2);
      const stop = end < 0 ? source.length : end + 2;
      // Newlines are kept so a reported line number still means something.
      for (; i < stop; i++) out += source[i] === '\n' ? '\n' : ' ';
      continue;
    }

    out += c;
    i += 1;
  }

  return out;
}

/** Where a pattern hits, as `file:line`, comments excluded. */
export function hits(files: string[], pattern: RegExp): string[] {
  const found: string[] = [];
  for (const file of files) {
    const lines = withoutComments(read(file)).split('\n');
    lines.forEach((line, n) => {
      if (pattern.test(line)) found.push(`${file.slice(SRC.length + 1)}:${n + 1}  ${line.trim()}`);
    });
  }
  return found;
}

