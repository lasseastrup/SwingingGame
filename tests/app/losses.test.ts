/** What a device remembers of the times its graphics card let go of the picture, and what follows from it. */
import { describe, expect, it } from 'vitest';
import { browserName, describeLoss, describeRefusal, LossLog, LOSSES_VERSION, type Loss } from '../../src/app/losses';
import { MemoryStore, STORAGE_KEYS } from '../../src/ui/storage';

const DAY = 24 * 3600_000;
const loss = (more: Partial<Loss> = {}): Omit<Loss, 'at'> => ({ during: 'in the menu', making: [], refused: [], tier: 'high', width: 1920, height: 1080, card: 'ANGLE (NVIDIA)', browser: 'Chrome 143 on Windows', ...more });

function device() {
  const store = new MemoryStore();
  const clock = { now: Date.UTC(2026, 11, 25, 12) };
  return { store, clock, open: () => new LossLog(store, () => clock.now) };
}

describe('the record of losses', () => {
  it('is kept from one visit to the next, and for two weeks', () => {
    const d = device();
    expect(d.open().last).toBeNull();
    d.open().note(loss({ during: 'in the garage' }));
    expect(d.open().last?.during).toBe('in the garage');
    d.clock.now += 13 * DAY;
    expect(d.open().last).not.toBeNull();
    d.clock.now += 2 * DAY;
    expect(d.open().last).toBeNull();
  });

  it('takes one for chance and two for a habit, until somebody chooses the quality by hand', () => {
    const d = device();
    d.open().note(loss());
    expect(d.open().often).toBe(false);
    d.open().note(loss());
    expect(d.open().often).toBe(true);
    d.clock.now += 1000;
    d.open().forgive();
    expect(d.open().often).toBe(false);
    // It is still told of.
    expect(d.open().last).not.toBeNull();
    d.clock.now += 1000;
    d.open().note(loss());
    expect(d.open().often).toBe(false);
  });

  it('forgives after three calm sessions, and counts from the beginning when there is another', () => {
    const d = device();
    for (let i = 0; i < 2; i++) d.open().note(loss());
    const session = (minutes: number) => {
      d.clock.now += 3600_000;
      const log = d.open();
      for (let i = 0; i < minutes * 60; i++) log.play(1);
      return log;
    };
    expect(session(6).often).toBe(true);
    // Too short to say anything.
    expect(session(2).often).toBe(true);
    expect(session(20).often).toBe(true);
    session(1).note(loss());
    expect(session(6).often).toBe(true);
    expect(session(6).often).toBe(true);
    expect(session(6).often).toBe(false);
    expect(d.open().often).toBe(false);
  });

  it('lets a page load itself afresh once in ten minutes', () => {
    const d = device();
    expect(d.open().mayReload).toBe(true);
    d.open().reloading();
    d.clock.now += 9 * 60_000;
    expect(d.open().mayReload).toBe(false);
    d.clock.now += 2 * 60_000;
    expect(d.open().mayReload).toBe(true);
  });

  it('reads nothing into what is not its own', () => {
    const d = device();
    for (const raw of ['', 'null', '[]', '{"losses":7}', '{"losses":[null,{"at":1},{"at":"x"}],"forgiven":"never"}', 'not json']) {
      d.store.setItem(STORAGE_KEYS.losses, raw);
      const log = d.open();
      expect([log.last, log.often, log.mayReload]).toEqual([null, false, true]);
    }
    // And without anywhere to keep it, it lasts as long as the page.
    const log = new LossLog(null, () => d.clock.now);
    log.note(loss());
    log.note(loss());
    expect(log.often).toBe(true);
  });

  it('begins again when what used to take the picture has been mended', () => {
    const d = device();
    // As a PC with Windows has it from the days of the smoke, which wrote no number down.
    const { refused: _, ...old } = { at: d.clock.now - 1000, ...loss() };
    for (const before of [{ losses: [old, old] }, { version: LOSSES_VERSION - 1, losses: [{ ...old, refused: [] }, { ...old, refused: [] }] }]) {
      d.store.setItem(STORAGE_KEYS.losses, JSON.stringify({ ...before, forgiven: 0, reloaded: d.clock.now, calm: 0 }));
      const log = d.open();
      expect([log.last, log.often, log.mayReload]).toEqual([null, false, true]);
    }
    d.open().note(loss({ refused: ['particles'] }));
    expect(d.open().last?.refused).toEqual(['particles']);
  });

  it('can be read out', () => {
    const at = Date.UTC(2026, 11, 24, 20, 7);
    const line = describeLoss({ at, ...loss({ making: ['car body', 'car face', 'studio floor', 'sky'] }) });
    expect(line).toMatch(/^24 Dec, \d\d:07, in the menu, 4 shaders being made \(car body, car face, studio floor …\)\. High, 1920 × 1080\. ANGLE \(NVIDIA\)\. Chrome 143 on Windows\.$/);
    expect(describeLoss({ at, ...loss({ making: ['sky'] }) })).toContain('one shader being made (sky).');
    expect(describeLoss({ at, ...loss({ making: ['sky'], refused: ['particles', 'moon'] }) })).toContain('in the menu, one shader being made (sky), 2 shaders turned down (particles, moon). High');
    expect(describeLoss({ at, ...loss() })).toContain('in the menu. High');
    // Nothing went, but something is missing.
    expect(describeRefusal(['particles'], 'ANGLE (NVIDIA)', 'Chrome 143 on Windows')).toBe('Not in the picture: one shader turned down (particles). ANGLE (NVIDIA). Chrome 143 on Windows.');
  });

  it('knows the browsers by what they say about themselves', () => {
    const of: [string, string][] = [
      ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36', 'Chrome 143 on Windows'],
      ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0', 'Edge 143 on Windows'],
      ['Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:145.0) Gecko/20100101 Firefox/145.0', 'Firefox 145 on Windows'],
      ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15', 'Safari 26 on Mac'],
      ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1', 'Safari 26 on iPhone'],
      ['Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36', 'Chrome 143 on Android'],
      ['something else', 'A browser'],
    ];
    for (const [agent, name] of of) expect(browserName(agent)).toBe(name);
  });
});
