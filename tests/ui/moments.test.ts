import { describe, expect, it } from 'vitest';
import { FAME_LEVELS } from '../../src/contracts/meta';
import { FAME } from '../../src/ui/copy/fame';
import { wordArt } from '../../src/ui/lettering/word';

describe('becoming known', () => {
  it('has something to say about every level of fame, each its own', () => {
    expect(FAME.lines.length).toBe(FAME_LEVELS.length);
    expect(new Set(FAME.lines).size).toBe(FAME.lines.length);
    for (const l of FAME.lines) expect(l.length, l).toBeLessThanOrEqual(58);
  });

  it('can letter every name on a banner two hands can hold', () => {
    for (const { name } of FAME_LEVELS) {
      const w = wordArt(name.toUpperCase());
      // 37 em is the cloth between the hands; under 2.6 em nobody would look up.
      expect((37 * w.height) / w.width, name).toBeGreaterThan(2.6);
    }
  });
});
