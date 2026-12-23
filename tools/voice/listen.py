#!/usr/bin/env python3
"""Has somebody else listen to the recordings: a speech recogniser writes down what it hears, and this
says where that is not what the script says.

    python3 -m venv /tmp/ears && /tmp/ears/bin/pip install faster-whisper
    /tmp/ears/bin/python tools/voice/listen.py [--only legs.again,moment] [--model small.en]

`check.mjs` measures (length, level, clipping) and cannot tell words. This can: it found a voice that
spelled out "LEG" and "US" letter by letter because they were written in capitals, a line the service had
cut off in the middle of its last word, and a "nine" that everybody would have heard as "night". It runs on
the machine it is on and sends nothing anywhere; the model (half a gigabyte) is fetched once.

Most of what it lists is spelling ("40" for "forty", "queue" for "cue"), an accent, or a name it does not
know. Read the list, listen to what is left, and make those again: `record.mjs --retake <line>`.
"""
import argparse
import json
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
NUMBERS = dict(zip('0 1 2 3 4 5 6 7 8 9 10 11 12 20 40 100'.split(), 'zero one two three four five six seven eight nine ten eleven twelve twenty forty hundred'.split()))


def script():
    """The lines as the game has them: read from the source, through the same loader as the other tools."""
    code = "import('./tools/voice/lib/ts.mjs').then(async (t) => { const { SCRIPT } = await t.loadTs('src/story/script.ts'); await t.closeTs(); console.log(JSON.stringify(SCRIPT.map((l) => ({ id: l.id, text: l.text })))); });"
    out = subprocess.run(['node', '-e', code], cwd=ROOT, capture_output=True, check=True, text=True).stdout
    return json.loads(out[out.index('['):])


def words(s):
    s = re.sub(r'\d+', lambda m: NUMBERS.get(m[0], m[0]), s.lower().replace('’', "'").replace('-', ' '))
    return re.sub(r"[^a-z0-9' ]", ' ', s).split()


def apart(a, b):
    """How many words have to be put in, taken out or changed to make `a` into `b`."""
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        last, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            last, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, last + (x != y))
    return row[-1]


def sound(path, np):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-f', 'f32le', '-ac', '1', '-ar', '16000', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.float32)


def main():
    args = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    args.add_argument('--only', default='', help='these scenes or lines, separated by commas')
    args.add_argument('--model', default='small.en')
    a = args.parse_args()
    only = [o for o in a.only.split(',') if o]
    import numpy as np
    from faster_whisper import WhisperModel

    model = WhisperModel(a.model, device='cpu', compute_type='int8')
    lines = [l for l in script() if not only or any(l['id'] == o or l['id'].startswith(o + '.') for o in only)]
    odd = []
    total = wrong = 0
    for l in lines:
        heard, _ = model.transcribe(sound(ROOT / 'public/voice' / f"{l['id']}.mp3", np), language='en', beam_size=5, condition_on_previous_text=False)
        heard = ' '.join(s.text.strip() for s in heard)
        said = words(l['text'])
        n = apart(said, words(heard))
        total += len(said)
        wrong += n
        if n:
            odd.append((n / max(1, len(said)), l['id'], l['text'], heard))
    for share, id, text, heard in sorted(odd, reverse=True):
        print(f'{share:4.0%}  {id}\n      script: {text}\n      heard:  {heard}')
    print(f'{len(lines)} lines, {len(lines) - len(odd)} word for word; {wrong} of {total} words differ')


if __name__ == '__main__':
    main()
