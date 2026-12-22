/**
 * Voices recorded as material: the crowd's cheers, gasps and chants, the horns that are somebody
 * going "beep", the man who does the engine with his mouth. They come from the same service as the
 * script (`tools/voice/lib/api.mjs`: cached, counted, stock voices only) and are only ever heard cut
 * up, layered and tuned.
 */
import { fileURLToPath } from 'node:url';
import { VOICES } from '../../voice/cast.mjs';
import { decode } from '../../voice/lib/measure.mjs';
import { words } from '../../voice/lib/align.mjs';
import { take } from '../../voice/lib/api.mjs';
import { RATE } from './synth.mjs';

/** The finished recordings of the script. */
const LINES = fileURLToPath(new URL('../../../public/voice/', import.meta.url));

/** Sixteen people who happen to be in the street. The first eight are higher, the rest lower. */
export const CHORUS = ['Matilda', 'Freya', 'Grace', 'Serena', 'Aria', 'Laura', 'Jessica', 'Liam', 'Charlie', 'Jeremy', 'Will', 'Bill', 'James', 'Arnold', 'Callum', 'Roger'];

/** What each of them is asked for. */
const PARTS = {
  cheer: '[cheering at the top of their voice] YEEEAAAAH! WOOOOOO!',
  gasp: '[gasps in shock] Ohh!',
  aww: '[tenderly] Awwwwwww!',
  laugh: '[laughing hard] Ha ha ha ha ha!',
  chant: '[shouting a slow chant] CAR! … WITH! … ARMS!',
  hey: '[shouting] HEY!',
};

const SOLO = {
  beep: ['George', '[flat, deadpan] Beep.'],
  beep2: ['George', '[flat, bored, short] Beep.'],
  brum: ['Callum', '[man imitating a car engine with his lips] Brrrrrrrrrrm! Brum brum! Brrrrrrrrrrrrrrrm!'],
  brum2: ['Roger', '[man imitating a car engine with his lips] Brrrrrrrrrrm! Brum brum! Brrrrrrrrrrrrrrrm!'],
  opera: ['Charlotte', '[opera soprano holding one high note with vibrato] Aaaaaaaaaaah!'],
  opera2: ['Lily', '[opera soprano holding one high note with vibrato] Aaaaaaaaaaah!'],
  meow: ['Gigi', '[a cat meowing] Miaaaow!'],
  meow2: ['Mimi', '[a cat meowing] Mrrreow!'],
  hands: ['Aria', '[shouting] HANDS!'],
  hands2: ['Charlie', '[shouting] HANDS!'],
};

function specs() {
  const out = [];
  for (const who of CHORUS) for (const [part, text] of Object.entries(PARTS)) out.push([`${part}.${who}`, { voice: VOICES[who], text, stability: 0.5, similarity: 0.8, style: 0, seed: 7 }]);
  for (const [id, [who, text]] of Object.entries(SOLO)) out.push([id, { voice: VOICES[who], text, stability: 0.5, similarity: 0.8, style: 0, seed: 7 }]);
  return out;
}

/** Records whatever is missing. Resolves to a map of id → { x (mono at RATE), alignment }. */
export async function material(only) {
  const out = new Map();
  const failed = [];
  await Promise.all(
    specs()
      .filter(([id]) => !only || only(id))
      .map(([id, spec]) =>
        take(spec, `foley ${id}`).then(
          (t) => out.set(id, { mp3: t.mp3, alignment: t.alignment }),
          (e) => failed.push(`${id}: ${e.message.slice(0, 160)}`),
        ),
      ),
  );
  if (failed.length) console.log(failed.join('\n'));
  for (const v of out.values()) v.x = decode(v.mp3, RATE);
  return out;
}

/** What a recipe asks for its recordings: `await kit.take('hey.Aria')` → samples; `kit.words(id)` → [start, end] of each word (s). */
export const kit = {
  async take(id) {
    const v = await one(id);
    return v.x;
  },
  async words(id) {
    const v = await one(id);
    return words(v.alignment).map((w) => [w.start, w.end]);
  },
  /** A line of the script as the cast recorded it. */
  line(id) {
    return decode(`${LINES}${id}.mp3`, RATE);
  },
};

const held = new Map();
async function one(id) {
  if (!held.has(id)) held.set(id, material((x) => x === id).then((m) => m.get(id) ?? Promise.reject(new Error(`no recording ${id}`))));
  return held.get(id);
}
