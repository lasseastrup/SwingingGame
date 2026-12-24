import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_LOADOUT } from '../../src/contracts/cosmetics';
import { DEFAULT_SETTINGS } from '../../src/contracts/game';
import { browserStore, loadProgress, loadSettings, MemoryStore, newProgress, Preferences, PROGRESS_VERSION, sanitizeProgress, sanitizeSettings, saveProgress, saveSettings, SETTINGS_VERSION, STORAGE_KEYS, type KeyValueStore } from '../../src/ui/storage';

/** A store that throws on every call, like Safari with storage blocked. */
class ThrowingStore implements KeyValueStore {
  getItem(): string | null {
    throw new Error('SecurityError');
  }
  setItem(): void {
    throw new Error('SecurityError');
  }
  removeItem(): void {
    throw new Error('SecurityError');
  }
}

/** Reads work, writes throw: a full quota or old private mode. */
class FullStore extends MemoryStore {
  override setItem(): void {
    throw new Error('QuotaExceededError');
  }
}

describe('settings persistence', () => {
  it('starts from the defaults when nothing is saved', () => {
    expect(loadSettings(new MemoryStore())).toEqual(DEFAULT_SETTINGS);
    expect(loadSettings(null)).toEqual(DEFAULT_SETTINGS);
  });

  it('round-trips every field in a versioned envelope', () => {
    const store = new MemoryStore();
    const s = {
      ...DEFAULT_SETTINGS,
      musicVolume: 0.25,
      sfxVolume: 0,
      assist: 'pro' as const,
      quality: 'low' as const,
      anchorMarkers: false,
      cameraShake: false,
      reduceMotion: true,
      timeOfDay: 'night' as const,
      tutorialDone: true,
    };
    expect(saveSettings(store, s)).toBe(true);
    const raw = JSON.parse(store.getItem(STORAGE_KEYS.settings)!);
    expect(raw.version).toBe(SETTINGS_VERSION);
    expect(loadSettings(store)).toEqual(s);
  });

  it('falls back field by field on bad values', () => {
    const store = new MemoryStore();
    store.setItem(
      STORAGE_KEYS.settings,
      JSON.stringify({ version: 1, settings: { musicVolume: 7, sfxVolume: 'loud', assist: 'godlike', quality: 'high', reduceMotion: 1 } }),
    );
    const s = loadSettings(store);
    expect(s.musicVolume).toBe(1);
    expect(s.sfxVolume).toBe(DEFAULT_SETTINGS.sfxVolume);
    expect(s.assist).toBe(DEFAULT_SETTINGS.assist);
    expect(s.quality).toBe('high');
    expect(s.reduceMotion).toBe(DEFAULT_SETTINGS.reduceMotion);
  });

  it('reads a newer version leniently and ignores unknown fields', () => {
    const store = new MemoryStore();
    store.setItem(STORAGE_KEYS.settings, JSON.stringify({ version: 99, settings: { assist: 'relaxed', haptics: true } }));
    const s = loadSettings(store);
    expect(s.assist).toBe('relaxed');
    expect('haptics' in s).toBe(false);
  });

  it('treats an unversioned or broken payload as nothing saved, and keeps the corrupt text aside', () => {
    const store = new MemoryStore();
    store.setItem(STORAGE_KEYS.settings, JSON.stringify({ assist: 'pro' }));
    expect(loadSettings(store)).toEqual(DEFAULT_SETTINGS);
    store.setItem(STORAGE_KEYS.settings, '{not json');
    expect(loadSettings(store)).toEqual(DEFAULT_SETTINGS);
    expect(store.getItem(`${STORAGE_KEYS.settings}.corrupt`)).toBe('{not json');
    store.setItem(STORAGE_KEYS.settings, 'null');
    expect(loadSettings(store)).toEqual(DEFAULT_SETTINGS);
  });

  it('never throws when storage is blocked or full', () => {
    expect(loadSettings(new ThrowingStore())).toEqual(DEFAULT_SETTINGS);
    expect(saveSettings(new ThrowingStore(), { ...DEFAULT_SETTINGS })).toBe(false);
    expect(saveSettings(new FullStore(), { ...DEFAULT_SETTINGS })).toBe(false);
    expect(saveSettings(null, { ...DEFAULT_SETTINGS })).toBe(false);
  });

  it('keeps the controls chosen, and falls back to the stick for anything else', () => {
    expect(sanitizeSettings({ controls: 'hands' }).controls).toBe('hands');
    expect(sanitizeSettings({ controls: 'stick' }).controls).toBe('stick');
    expect(sanitizeSettings({ controls: 'joystick' }).controls).toBe('stick');
    expect(sanitizeSettings({}).controls).toBe(DEFAULT_SETTINGS.controls);
  });

  it('sanitizes anything at all', () => {
    for (const v of [undefined, null, 3, 'x', [], [1, 2], { musicVolume: Number.NaN }]) {
      const s = sanitizeSettings(v);
      expect(Object.keys(s).sort()).toEqual(Object.keys(DEFAULT_SETTINGS).sort());
    }
  });

  it('probes the environment without throwing: a working store or null', () => {
    // Node has no localStorage (or, in newer versions, one that may refuse to work).
    const s = browserStore();
    if (s) {
      s.setItem('probe-test', '1');
      expect(s.getItem('probe-test')).toBe('1');
      s.removeItem('probe-test');
    } else {
      expect(s).toBeNull();
    }
  });
});

describe('progress persistence', () => {
  it('round-trips', () => {
    const store = new MemoryStore();
    const p = newProgress();
    p.bestTimes['ring-1'] = 62.5;
    p.medals['ring-1'] = 'silver';
    p.sparks['1'] = [3, 1, 2];
    p.owned.push('paint:midnight');
    p.loadout.paint = 'midnight';
    p.story.done.push('arms');
    p.fans = 1234;
    p.stats.highFives = 77;
    expect(saveProgress(store, p)).toBe(true);
    const back = loadProgress(store);
    expect(back.version).toBe(PROGRESS_VERSION);
    expect(back.bestTimes).toEqual({ 'ring-1': 62.5 });
    expect(back.medals).toEqual({ 'ring-1': 'silver' });
    expect(back.sparks).toEqual({ '1': [1, 2, 3] });
    expect(back.owned).toEqual(['paint:midnight']);
    expect(back.loadout.paint).toBe('midnight');
    expect(back.story.done).toEqual(['arms']);
    expect(back.fans).toBe(1234);
    expect(back.stats).toEqual({ highFives: 77 });
  });

  it('drops entries that make no sense and keeps the rest', () => {
    const p = sanitizeProgress({
      version: PROGRESS_VERSION,
      bestTimes: { a: 10, b: -1, c: 'fast', d: Infinity },
      medals: { a: 'gold', b: 'platinum' },
      sparks: { '1': [1, 1, 2.5, -3, 4], '2': 'all' },
      gloves: { '1': [2, 2, 'x'] },
      owned: ['x', 'x', 7, ''],
      loadout: { paint: 42, hat: 'cone' },
      story: { opened: 'yes', done: ['arms', 3], flags: null },
      fans: -5,
      bolts: 12.7,
      stats: { a: 1, b: 'many' },
    });
    expect(p.bestTimes).toEqual({ a: 10 });
    expect(p.medals).toEqual({ a: 'gold' });
    expect(p.sparks).toEqual({ '1': [1, 4] });
    expect(p.gloves).toEqual({ '1': [2] });
    expect(p.owned).toEqual(['x']);
    expect(p.loadout).toEqual({ ...DEFAULT_LOADOUT, hat: 'cone' });
    expect(p.story).toEqual({ opened: false, done: ['arms'], flags: [], bookmark: null });
    expect(p.fans).toBe(0);
    expect(p.bolts).toBe(12);
    expect(p.stats).toEqual({ a: 1 });
  });

  it('drops the belt city’s times, medals and sparks from older progress', () => {
    const store = new MemoryStore();
    store.setItem(
      STORAGE_KEYS.progress,
      JSON.stringify({ version: 1, bestTimes: { lap: 140, 'rings-avenue': 30 }, medals: { lap: 'gold' }, sparks: { '5150': [1, 2, 3] }, unlocked: ['lap:gold'], suit: 'midnight' }),
    );
    const back = loadProgress(store);
    expect(back.version).toBe(PROGRESS_VERSION);
    expect(back.bestTimes).toEqual({});
    expect(back.medals).toEqual({});
    expect(back.sparks).toEqual({});
    // Saved again, it is the new version's, and a later load keeps everything.
    back.bestTimes.circuit = 52;
    saveProgress(store, back);
    expect(loadProgress(store).bestTimes).toEqual({ circuit: 52 });
  });

  it('keeps the sparks but not the two-handed times of progress from before the story', () => {
    const store = new MemoryStore();
    store.setItem(
      STORAGE_KEYS.progress,
      JSON.stringify({ version: 2, bestTimes: { circuit: 52 }, medals: { circuit: 'gold' }, sparks: { '5150': [1, 2] }, unlocked: ['circuit:gold'], suit: 'classic' }),
    );
    const back = loadProgress(store);
    expect(back).toEqual({ ...newProgress(), sparks: { '5150': [1, 2] } });
  });

  it('falls back to empty progress on blocked or broken storage', () => {
    expect(loadProgress(new ThrowingStore())).toEqual(newProgress());
    const store = new MemoryStore();
    store.setItem(STORAGE_KEYS.progress, '[]');
    expect(loadProgress(store)).toEqual(newProgress());
  });
});

describe('Preferences', () => {
  it('saves a setting straight away and survives a "reload"', () => {
    const store = new MemoryStore();
    const a = new Preferences(store);
    expect(a.set('assist', 'relaxed')).toBe(true);
    expect(a.set('assist', 'relaxed')).toBe(false);
    a.set('cameraShake', false);
    const b = new Preferences(store);
    expect(b.settings.assist).toBe('relaxed');
    expect(b.settings.cameraShake).toBe(false);
  });

  it('clamps what it is given', () => {
    const p = new Preferences(new MemoryStore());
    p.set('musicVolume', 3);
    expect(p.settings.musicVolume).toBe(1);
  });

  it('defers slider saves until flushed or the timer runs', () => {
    vi.useFakeTimers();
    try {
      const store = new MemoryStore();
      const p = new Preferences(store);
      p.setDeferred('musicVolume', 0.3);
      p.setDeferred('musicVolume', 0.4);
      expect(new Preferences(store).settings.musicVolume).toBe(DEFAULT_SETTINGS.musicVolume);
      vi.advanceTimersByTime(300);
      expect(new Preferences(store).settings.musicVolume).toBe(0.4);
      p.setDeferred('sfxVolume', 0.1);
      p.flush();
      expect(new Preferences(store).settings.sfxVolume).toBe(0.1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('resets progress but keeps settings', () => {
    const store = new MemoryStore();
    const p = new Preferences(store);
    p.set('timeOfDay', 'night');
    p.progress.bestTimes.x = 10;
    p.saveProgress();
    p.resetProgress();
    const q = new Preferences(store);
    expect(q.progress.bestTimes).toEqual({});
    expect(q.settings.timeOfDay).toBe('night');
  });

  it('keeps working in memory when storage is blocked', () => {
    const p = new Preferences(new ThrowingStore());
    expect(p.settings).toEqual(DEFAULT_SETTINGS);
    expect(p.set('assist', 'pro')).toBe(true);
    expect(p.settings.assist).toBe('pro');
    expect(p.saveProgress()).toBe(false);
    const none = new Preferences(null);
    expect(none.persistent).toBe(false);
    expect(none.set('quality', 'high')).toBe(true);
  });
});
