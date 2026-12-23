/**
 * The recordings belong to the script: rewrite a line and this fails until
 * `node tools/voice/record.mjs` has been run (it records only what changed).
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import manifest from '../../src/audio/voiceManifest.json';
import { SCRIPT } from '../../src/story/script';
import recorded from '../../tools/voice/recorded.json';

const DIR = join(__dirname, '../../public/voice');
const LINES = manifest.lines as unknown as Record<string, [number, string, string, string]>;
const MADE = recorded as Record<string, { script: string; made: string; file: string }>;
const sha = (x: string | Buffer, n: number): string => createHash('sha256').update(x).digest('hex').slice(0, n);

describe('the recordings', () => {
  it('cover the script, as it is written now', () => {
    const stale = SCRIPT.filter((l) => MADE[l.id]?.script !== sha(`${l.speaker}|${l.read ?? l.text}`, 12)).map((l) => l.id);
    expect(stale, 'rewritten or never recorded: run node tools/voice/record.mjs').toEqual([]);
    expect(Object.keys(LINES).sort()).toEqual(SCRIPT.map((l) => l.id).sort());
  });

  it('are the files the manifest describes, and nothing else', () => {
    const files = readdirSync(DIR).filter((f) => f.endsWith('.mp3'));
    expect(files.sort()).toEqual(Object.keys(LINES).map((id) => `${id}.mp3`).sort());
    let bytes = 0;
    for (const [id, [, hash]] of Object.entries(LINES)) {
      const file = join(DIR, `${id}.mp3`);
      expect(sha(readFileSync(file), 8), id).toBe(hash);
      expect(MADE[id].file, id).toBe(hash);
      bytes += statSync(file).size;
    }
    // They are fetched scene by scene and not kept for offline play up front (`vite.config.ts`).
    expect(bytes).toBeLessThan(8e6);
  });

  it('last about as long as saying the words does', () => {
    for (const l of SCRIPT) {
      const [seconds] = LINES[l.id];
      const letters = l.text.replace(/[^\p{L}\p{N}]/gu, '').length;
      // Four and a half billion years have made the Moon slow.
      const slow = l.speaker === 'moon' ? 1.6 : 1;
      expect(seconds, l.id).toBeGreaterThan(0.25 + letters * 0.02);
      expect(seconds, l.id).toBeLessThan((2.2 + letters * 0.17) * slow);
    }
  });

  it('have envelopes that open and close a mouth', () => {
    for (const [id, [seconds, , envelope]] of Object.entries(LINES)) {
      expect(envelope, id).toMatch(/^[0-9a-z]+$/);
      expect(Math.abs(envelope.length - seconds * manifest.rate), id).toBeLessThanOrEqual(2);
      const v = [...envelope].map((c) => parseInt(c, 36) / 35);
      expect(Math.max(...v), id).toBe(1);
      // Shut at the end, and speaking for a good part of the time.
      expect(v.at(-1)!, id).toBeLessThan(0.35);
      const open = v.filter((x) => x > 0.25).length / v.length;
      expect(open, id).toBeGreaterThan(0.2);
    }
  });
});
