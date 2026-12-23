/**
 * Which take of each line is used. `tools/voice/takes.json` holds the exceptions: another seed (a
 * retake), another stability, other directions for the same words (`read`), a different longest pause
 * (`longest`, seconds) or a breath laid over a whisper that was not one (`whisper`). Everything else
 * is take one.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CAST, SETTINGS, VOICES } from '../cast.mjs';
import { sha } from './api.mjs';

const FILE = fileURLToPath(new URL('../takes.json', import.meta.url));

export const takes = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : {};

export function saveTakes() {
  const sorted = Object.fromEntries(Object.entries(takes).sort(([a], [b]) => (a < b ? -1 : 1)));
  writeFileSync(FILE, `{\n${Object.entries(sorted).map(([k, v]) => ` ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n")}\n}\n`);
}

/** What to ask the service for, for one script line (or any { id, speaker, text, read }). */
export function specFor(line) {
  const who = CAST[line.speaker];
  if (!who) throw new Error(`${line.id}: nobody is cast as ${line.speaker}`);
  const t = takes[line.id] ?? {};
  const read = t.read ?? line.read ?? line.text;
  return {
    voice: VOICES[t.voice ?? who.voice],
    text: `${who.prefix ? `${who.prefix} ` : ''}${read}`,
    stability: t.stability ?? who.stability ?? SETTINGS.stability,
    similarity: SETTINGS.similarity,
    style: SETTINGS.style,
    seed: t.seed ?? SETTINGS.seed,
  };
}

/** What the script asks for: changes when a line is rewritten or recast, whatever the take. */
export const scriptHash = (line) => sha(`${line.speaker}|${line.read ?? line.text}`, 12);
