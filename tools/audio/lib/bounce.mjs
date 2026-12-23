/**
 * The browser's side of the bounce (`src/audio/bounce.ts`), as functions: tapes in, WAVs out. What is
 * needed for every film (the sound bank, the packs, the band) is made once, for as many as there are.
 */
import { withPage } from './page.mjs';

/** What goes over to the page in one go: calls of a tape, bytes of a mix. */
const CHUNK_CALLS = 4000;
const CHUNK_BYTES = 6 << 20;

/** Open the browser once and hand `use` a function that renders one tape after another in it. */
export async function withKit(use) {
  const problems = [];
  let seconds = 0;
  return withPage(
    (page) =>
      use(async (tape, o, which) => {
        problems.length = 0;
        seconds = o.to ?? tape.seconds;
        // A long film's log goes over in pieces.
        await page.evaluate((t) => void (window.tape = t), { ...tape, calls: [] });
        for (let i = 0; i < tape.calls.length; i += CHUNK_CALLS) await page.evaluate((c) => void window.tape.calls.push(...c), tape.calls.slice(i, i + CHUNK_CALLS));
        const report = await page.evaluate(async ([opt, names]) => (await import('/src/audio/bounce.ts')).bounceFiles(window.tape, opt, names), [o, which]);
        const wavs = await fetchFiles(page, report);
        report.notes.push(...new Set(problems));
        return { report, wavs };
      }),
    (type, text) => {
      if (/^bounce \d/.test(text)) process.stderr.write(`  ${text.slice(7)} of ${Math.round(seconds)} s\n`);
      else if (type === 'error' || type === 'warning') problems.push(text);
    },
  );
}

async function fetchFiles(page, report) {
  const wavs = {};
  for (const [name, f] of Object.entries(report.files)) {
    const chunks = [];
    for (let i = 0; i < f.chunks; i++) chunks.push(await page.evaluate(async ([n, k]) => (await import('/src/audio/bounce.ts')).chunkOf(n, k), [name, i]));
    wavs[name] = Buffer.from(chunks.join(''), 'base64');
  }
  return wavs;
}

/** Stereo float samples (interleaved) through the game's master, as a WAV. */
export async function masterOf(pcm, rate) {
  return withPage(async (page) => {
    await page.evaluate(() => void (window.pcm = []));
    for (let i = 0; i < pcm.length; i += CHUNK_BYTES) await page.evaluate((b) => void window.pcm.push(b), pcm.subarray(i, i + CHUNK_BYTES).toString('base64'));
    const report = await page.evaluate(async (r) => {
      const parts = window.pcm.map((b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0)));
      const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let o = 0;
      for (const p of parts) bytes.set(p, o), (o += p.length);
      const x = new Float32Array(bytes.buffer);
      const sides = [0, 1].map((c) => Float32Array.from({ length: x.length / 2 }, (_, i) => x[2 * i + c]));
      return (await import('/src/audio/bounce.ts')).masterFile(sides, r);
    }, rate);
    return { report, wav: (await fetchFiles(page, report)).mix };
  });
}
