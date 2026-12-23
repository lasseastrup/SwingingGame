import { afterEach, describe, expect, it } from 'vitest';
import { encodeWav } from '../../src/audio/analysis';
import { createAudioSystem, type GameAudio } from '../../src/audio/index';
import { SoundLog } from '../../src/app/soundLog';
import { TapePlayer, linesOf, runIn, STANDING, type Tape, type TapeCall } from '../../src/audio/tape';
import type { VoicePlayer } from '../../src/contracts/story';
import { DEFAULT_LOADOUT } from '../../src/contracts/cosmetics';
import { DEFAULT_SETTINGS } from '../../src/contracts/game';

const systems: GameAudio[] = [];
afterEach(() => {
  for (const s of systems.splice(0)) s.dispose();
});
/** The system as it is while a film is shot: nobody has unlocked it, and nothing sounds. */
function filmed(): GameAudio {
  const a = createAudioSystem({ contextClass: null, offlineClass: null, autoUnlock: false });
  systems.push(a);
  return a;
}

/** A tape, played to a system that the game's own recorder listens in on. */
function replay(calls: Tape['calls'], until: number): { said: SoundLog['calls']; player: TapePlayer } {
  let t = 0;
  const log = new SoundLog(() => t * 1000);
  log.begin();
  const player = new TapePlayer(calls, log.wrap(filmed()) as GameAudio);
  for (let i = 0; i < 1000 && player.due(0.1) <= until; i++) player.play(player.due(0.1), 0.1, (at) => (t = at));
  return { said: log.calls, player };
}

describe('the tape player', () => {
  it('understands what the game’s recorder writes, and says it all again', () => {
    let t = 0;
    const log = new SoundLog(() => t * 1000);
    const audio = log.wrap(filmed());
    const voice = audio.voice as VoicePlayer;
    log.begin();
    audio.applySettings(DEFAULT_SETTINGS);
    audio.applyLoadout?.({ ...DEFAULT_LOADOUT, horn: 'moo' });
    audio.setScene('play');
    voice.preload(['title.cow']);
    audio.update(1 / 60, { ...STANDING, speed: 3 });
    t = 0.0167;
    const cow = voice.play('title.cow', { channel: 'announcer', volume: 0.7 });
    const bark = voice.play('bark.hey.1');
    t = 0.0333;
    voice.place(bark, -0.5, 12);
    audio.onEvent({ type: 'slap', hand: 'left', position: { x: 1, y: 2, z: 3 }, hit: 'wall' });
    audio.update(1 / 60, STANDING);
    t = 0.05;
    cow.stop();
    voice.pause?.(true);
    voice.pause?.(false);
    audio.horn?.();
    voice.stopAll();
    const calls = JSON.parse(JSON.stringify(log.calls)) as TapeCall[];
    expect(linesOf({ rate: 48000, seconds: 1, calls })).toEqual(['title.cow', 'bark.hey.1']);

    const { said, player } = replay(calls, 0.06);
    expect(player.odd.size).toBe(0);
    // A preload has been seen to before the film starts. And nobody said whose ears: that is not an argument.
    const plain = said.map(([at, m, a, ...n]) => [at, m, m === 'update' && a[2] === null ? a.slice(0, 2) : a, ...n]);
    expect(plain).toEqual(calls.filter(([, m]) => m !== 'voice.preload'));
  });

  it('keeps the music going when nobody mentions the driving, and says what it did not understand', () => {
    const { said, player } = replay(
      [
        [0, 'setScene', ['play']],
        [0.033, 'update', [1 / 60, { ...STANDING, speed: 9 }]],
        [0.05, 'voice.place', [{ handle: 7 }, 1, 2]],
        [0.06, 'fly', []],
        [0.07, 'horn', []],
      ],
      0.2,
    );
    expect(said.map(([at, m]) => [Math.round(at * 1000), m])).toEqual([[0, 'setScene'], [0, 'update'], [33, 'update'], [70, 'horn'], [133, 'update']]);
    expect(said.at(-1)![2]).toMatchObject([0, { speed: 9 }]);
    expect([...player.odd]).toEqual([['voice.place', 1], ['fly', 1]]);
  });
});

describe('before the first frame', () => {
  const settings = [DEFAULT_SETTINGS];
  const long = (id: string): number => (id === 'title.cow' ? 1.5 : 4);

  it('stands everything where it was, and lets the engine run up', () => {
    const calls: TapeCall[] = [
      [0, 'applySettings', settings],
      [0, 'setScene', ['chase']],
      [0, 'onEvent', [{ type: 'cue', cue: 'boing' }]],
      [0, 'update', [1 / 30, { ...STANDING, speed: 20 }]],
      [0, 'setScene', ['boss']],
      [0.0333, 'update', [1 / 30, STANDING]],
    ];
    const r = runIn({ rate: 48000, seconds: 5, calls }, 1.5, 0, long);
    expect([r.start, r.music]).toEqual([-1.5, -0]);
    expect(r.calls.slice(0, 2)).toEqual([[-1.5, ...calls[0].slice(1)], [-1.5, 'setScene', ['chase']]]);
    expect(r.calls[2]).toMatchObject([-1.5, 'update', [expect.any(Number), { speed: 20 }]]);
    // Ninety frames of driving as in the first one; then the film, whose first event is not a state.
    expect(r.calls.filter(([t]) => t < -1e-9)).toHaveLength(2 + 90);
    expect(r.calls.slice(92)).toEqual(calls.slice(2));
    for (let i = 1; i < r.calls.length; i++) expect(r.calls[i][0]).toBeGreaterThanOrEqual(r.calls[i - 1][0]);
    // The band may have begun long before.
    expect(runIn({ rate: 48000, seconds: 5, calls }, 1.5, 12, long)).toMatchObject({ start: -12, music: -12 });
  });

  it('goes back to where a line began that is still being said, and sums up what was before', () => {
    const calls: TapeCall[] = [
      [-60, 'applySettings', settings],
      [-60, 'setScene', ['play']],
      [-40, 'setScene', ['title']],
      [-37, 'setScene', ['errand']],
      [-20, 'voice.play', ['title.cow', {}], 1],
      [-9, 'setScene', ['title']],
      [-9, 'update', [1 / 30, { ...STANDING, speed: 4 }]],
      [-3, 'voice.play', ['advert.set', {}], 2],
      [-2.5, 'voice.play', ['advert.over', {}], 3],
      [-1, 'voice.stop', [{ handle: 2 }]],
      [0, 'update', [1 / 30, STANDING]],
    ];
    const r = runIn({ rate: 48000, seconds: 5, calls }, 1.5, 0, long);
    // Line 1 is long over and line 2 was stopped; line 3 goes on for another second and a half.
    expect(r.start).toBe(-2.5);
    expect(r.calls.map(([t, m, a]) => [t, m, ...(m === 'setScene' ? a : [])])).toEqual([
      [-2.5, 'applySettings'],
      // The title lies over the errand, which comes back after it.
      [-2.5, 'setScene', 'errand'],
      [-2.5, 'setScene', 'title'],
      [-2.5, 'update'],
      [-2.5, 'voice.play'],
      [-1, 'voice.stop'],
      [0, 'update'],
    ]);
  });
});

describe('the files', () => {
  it('are written in floating point, so that nothing clips', () => {
    const v = Buffer.from(encodeWav([Float32Array.of(0, 1, -1.5, 0.5), Float32Array.of(-0.25, 0, 0, 2)], 48000, 32));
    expect(v.length).toBe(44 + 4 * 2 * 4);
    expect([v.readUInt16LE(20), v.readUInt16LE(34), v.readUInt32LE(28)]).toEqual([3, 32, 48000 * 8]);
    expect(Array.from({ length: 8 }, (_, i) => v.readFloatLE(44 + i * 4))).toEqual([0, -0.25, 1, 0, -1.5, 0, 0.5, 2]);
  });
});
