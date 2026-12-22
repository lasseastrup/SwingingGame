import { describe, expect, it } from 'vitest';
import { SCRIPT, SPEAKER_NAMES, findLine, sceneLines } from '../../src/story/script';

const words = (s: string) => s.replace(/\[[^\]]*\]/g, ' ').toLowerCase().replace(/[^\p{L}\p{N}’' ]/gu, ' ').split(/\s+/).filter(Boolean).join(' ');

describe('the script', () => {
  it('has unique ids that are safe as file names', () => {
    const ids = SCRIPT.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-zA-Z]+\.[a-zA-Z0-9]+$/);
  });

  it('keeps every line to one breath', () => {
    for (const l of SCRIPT) expect(l.text.length, l.id).toBeLessThanOrEqual(90);
  });

  it('says in the reading what it says in the subtitle', () => {
    // Directions and pauses may differ; words may not (an "Ooh" before a wince is allowed).
    for (const l of SCRIPT) {
      if (!l.read) continue;
      const read = words(l.read).replace(/^ooh /, '');
      const text = words(l.text).replace(/^ooh /, '');
      expect(read.replace(/f+i+v+e+s/, 'fives').replace(/w+o+r+l+d/, 'world'), l.id).toBe(text);
    }
  });

  it('names every speaker and finds lines by id', () => {
    for (const l of SCRIPT) expect(SPEAKER_NAMES[l.speaker]).toBeTruthy();
    expect(findLine('advert.hand1')?.speaker).toBe('director');
    expect(findLine('advert.nope')).toBeNull();
    expect(sceneLines('stinger')).toEqual(['stinger.theSun', 'stinger.comeOn']);
  });

  it('asks for a hand twice in the advert and once, for the car, at the end', () => {
    expect(findLine('advert.hand1')!.text).toMatch(/give me a hand/);
    expect(findLine('advert.hand2')!.text).toMatch(/a hand/);
    expect(findLine('fall.aHand')!.text).toMatch(/GIVE IT A HAND/);
  });
});
