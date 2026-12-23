import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { chainHeat, chainScale } from '../../src/ui/hud/chain';
import { needleAngle } from '../../src/ui/hud/cluster';
import { countdown } from '../../src/ui/hud/objective';
import { twoLines } from '../../src/ui/format';
import { keysBefore, promptParts } from '../../src/ui/hud/prompt';
import { ONE_LINE } from '../../src/ui/hud/shout';
import { glyphFor } from '../../src/ui/lettering/glyphs';

describe('the speedometer', () => {
  it('runs evenly to its last number and then ever slower into the question mark', () => {
    expect(needleAngle(0)).toBe(-126);
    expect(needleAngle(-5)).toBe(-126);
    expect(needleAngle(200)).toBeCloseTo(100);
    expect(needleAngle(100)).toBeCloseTo((needleAngle(0) + needleAngle(200)) / 2);
    let last = needleAngle(0);
    for (let v = 5; v < 900; v += 5) {
      const a = needleAngle(v);
      expect(a).toBeGreaterThan(last - 1e-9);
      expect(a).toBeLessThanOrEqual(126);
      last = a;
    }
  });
});

describe('the chain', () => {
  it('grows and heats up with links and variety, and stays between the card and the cluster', () => {
    expect(chainScale(1)).toBeCloseTo(0.84);
    expect(chainScale(500)).toBeLessThanOrEqual(1.22);
    let scale = 0;
    let heat = 0;
    for (let links = 1; links < 40; links++) {
      const s = chainScale(links);
      const t = chainHeat(links, 1 + Math.floor(links / 2));
      expect(s).toBeGreaterThan(scale);
      expect(t).toBeGreaterThanOrEqual(heat);
      scale = s;
      heat = t;
    }
    expect(heat).toBe(4);
    expect(chainHeat(1, 1)).toBe(0);
  });
});

describe('the card and the hints', () => {
  it('counts down in whole seconds, never showing nought before it is', () => {
    expect(countdown(62.2)).toBe('1:03');
    expect(countdown(60)).toBe('1:00');
    expect(countdown(9.01)).toBe('10');
    expect(countdown(0.02)).toBe('1');
    expect(countdown(0)).toBe('0');
    expect(countdown(-3)).toBe('0');
  });

  it('finds the controls in a sentence', () => {
    expect(promptParts('Hold HAND to grab')).toEqual([{ text: 'Hold ' }, { text: 'HAND', control: 'hand' }, { text: ' to grab' }]);
    expect(promptParts('SLAP it')).toEqual([{ text: 'SLAP', control: 'slap' }, { text: ' it' }]);
    expect(promptParts('Handle with care')).toEqual([{ text: 'Handle with care' }]);
  });

  it('says which key a hint is about when its words do not', () => {
    expect(keysBefore({ text: 'Give a hand', button: 'hand', action: 'tap' })).toEqual(['hand']);
    expect(keysBefore({ text: 'Drive', button: 'stick' })).toEqual(['stick']);
    expect(keysBefore({ text: 'SLAP it off', button: 'slap', action: 'tap' })).toEqual([]);
    expect(keysBefore({ text: 'Look up' })).toEqual([]);
    // To tap, either will do; to hold, it takes both.
    expect(keysBefore({ text: 'Say something. Anything.', button: 'both', action: 'tap' })).toEqual(['hand', 'or', 'slap']);
    expect(keysBefore({ text: 'Hug', button: 'both', action: 'hold' })).toEqual(['hand', '+', 'slap']);
  });

  it('breaks a long hint near its middle, and leaves a short one alone', () => {
    expect(twoLines('High five', 18)).toBe('High five');
    expect(twoLines('SLAP to throw it to them', 18)).toBe('SLAP to throw\nit to them');
    expect(twoLines('Incomprehensibilities', 18)).toBe('Incomprehensibilities');
    expect(twoLines('NOT KNOWN AT THIS ADDRESS', 14)).toBe('NOT KNOWN AT\nTHIS ADDRESS');
    expect(twoLines('THE MOON HAS GOT YOU', 14)).toBe('THE MOON\nHAS GOT YOU');
  });
});

describe('shouts', () => {
  it('has the letters for all that the story shouts, and never a line too long to read in a second', () => {
    const story = join(import.meta.dirname, '../../src/story');
    const said = readdirSync(story, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.ts'))
      .flatMap((f) => readFileSync(join(story, f), 'utf8').split('\n'))
      .filter((l) => /\bshout\(|^\s*won: /.test(l))
      .flatMap((l) => [...l.matchAll(/'([^'a-z]{2,})'/g)].map((m) => m[1]));
    expect(said.length).toBeGreaterThan(30);
    for (const text of said) {
      for (const ch of text) if (ch !== ' ') expect(glyphFor(ch), `${ch} in ${text}`).not.toBeNull();
      for (const line of twoLines(text, ONE_LINE).split('\n')) expect(line.length, text).toBeLessThanOrEqual(ONE_LINE);
    }
  });
});
