/**
 * One recording from the text-to-speech service, cached for good.
 *
 * A take is named by a hash of exactly what is sent (voice, words, settings, seed), so asking twice
 * for the same take costs nothing. Takes and the ledger of what they cost live in `tools/voice/cache`,
 * a folder that ignores itself: raw takes are heavy, private to whoever paid for them, and can be
 * made again. What is sent is the line's text, the voice's settings and a seed, and nothing else.
 *
 * Requests go through `curl`, which honours the proxy and certificate settings of the machine. Where
 * no proxy signs them in, put a key in ELEVENLABS_API_KEY; it is handed to curl on its standard
 * input and never written anywhere.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const CACHE = fileURLToPath(new URL('../cache/', import.meta.url));
const LEDGER = join(CACHE, 'ledger.jsonl');
const HOST = 'https://api.elevenlabs.io';
const FORMAT = 'mp3_44100_128';
export const MODEL = 'eleven_v3';

/** The service allows five at once; one is left for whoever else is working. */
const AT_ONCE = 4;

export function sha(value, length = 16) {
  return createHash('sha256').update(typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest('hex').slice(0, length);
}

function prepareCache() {
  mkdirSync(join(CACHE, 'raw'), { recursive: true });
  mkdirSync(join(CACHE, 'work'), { recursive: true });
  const ignore = join(CACHE, '.gitignore');
  if (!existsSync(ignore)) writeFileSync(ignore, '*\n');
}

/** What identifies a take. `spec`: { voice, text, stability, similarity, style, seed, model? }. */
export function takeKey(spec) {
  return sha([spec.voice, spec.text, spec.stability, spec.similarity, spec.style ?? 0, spec.seed, spec.model ?? MODEL, FORMAT]);
}

export function takePaths(spec) {
  const key = takeKey(spec);
  return { key, mp3: join(CACHE, 'raw', `${key}.mp3`), json: join(CACHE, 'raw', `${key}.json`) };
}

function curl(url, body) {
  return new Promise((resolve, reject) => {
    const args = ['-sS', '--max-time', '100', '-K', '-', '-X', 'POST', '-w', '\n%{http_code} %header{character-cost}', '--data-binary', `@${body}`, url];
    const child = spawn('curl', args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [];
    let err = '';
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', reject);
    child.on('close', () => {
      const all = Buffer.concat(out).toString('utf8');
      const cut = all.lastIndexOf('\n');
      const [status, cost] = all.slice(cut + 1).split(' ');
      resolve({ status: Number(status), cost: Number(cost) || 0, text: all.slice(0, cut), err });
    });
    const key = process.env.ELEVENLABS_API_KEY;
    child.stdin.end(`header = "Content-Type: application/json"\n${key ? `header = "xi-api-key: ${key}"\n` : ''}`);
  });
}

let running = 0;
const waiting = [];
async function slot() {
  if (running < AT_ONCE) {
    running++;
    return;
  }
  await new Promise((go) => waiting.push(go));
}
function release() {
  const next = waiting.shift();
  if (next) next();
  else running--;
}

/**
 * The take for `spec`: from the cache, or recorded now. Resolves to { key, mp3, alignment, fresh }.
 * `alignment` is [[character, start, end], …] in seconds, as the service reports it.
 */
export async function take(spec, note = '') {
  prepareCache();
  const paths = takePaths(spec);
  if (existsSync(paths.mp3) && existsSync(paths.json)) {
    return { ...paths, ...JSON.parse(readFileSync(paths.json, 'utf8')), fresh: false };
  }
  await slot();
  try {
    const body = join(CACHE, 'work', `${paths.key}.request.json`);
    writeFileSync(body, JSON.stringify({
      text: spec.text,
      model_id: spec.model ?? MODEL,
      voice_settings: { stability: spec.stability, similarity_boost: spec.similarity, style: spec.style ?? 0, use_speaker_boost: true },
      seed: spec.seed,
    }));
    const url = `${HOST}/v1/text-to-speech/${spec.voice}/with-timestamps?output_format=${FORMAT}`;
    let answer = await curl(url, body);
    // Too many at once, or a hiccup on their side: once more, a little later. Nothing else is retried.
    if (answer.status === 429 || answer.status >= 500 || answer.status === 0) {
      await new Promise((r) => setTimeout(r, 4000));
      answer = await curl(url, body);
    }
    if (answer.status !== 200) throw new Error(`HTTP ${answer.status} for ${note}: ${answer.text.slice(0, 300)} ${answer.err}`);
    const data = JSON.parse(answer.text);
    const a = data.alignment ?? { characters: [], character_start_times_seconds: [], character_end_times_seconds: [] };
    const alignment = a.characters.map((c, i) => [c, a.character_start_times_seconds[i], a.character_end_times_seconds[i]]);
    writeFileSync(paths.mp3, Buffer.from(data.audio_base64, 'base64'));
    writeFileSync(paths.json, JSON.stringify({ alignment }));
    appendFileSync(LEDGER, `${JSON.stringify({ key: paths.key, note, sent: [...spec.text].length, billed: answer.cost })}\n`);
    return { ...paths, alignment, fresh: true };
  } finally {
    release();
  }
}

/** Everything spent so far on this machine: requests, characters sent (directions included), characters billed. */
export function spent() {
  if (!existsSync(LEDGER)) return { requests: 0, sent: 0, billed: 0 };
  const rows = readFileSync(LEDGER, 'utf8').trim().split('\n').filter(Boolean).map((r) => JSON.parse(r));
  return { requests: rows.length, sent: rows.reduce((n, r) => n + r.sent, 0), billed: rows.reduce((n, r) => n + r.billed, 0) };
}
