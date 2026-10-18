/**
 * Offline renders through the production code, for measuring and for listening later (the sandbox
 * and the harness use these; the game does not). Each render builds the real mix graph and the real
 * audio system on an OfflineAudioContext with a simulated clock, drives it as the game would, and
 * returns the channels.
 */
import { DEFAULT_SETTINGS, type GameEvent } from '../contracts/game';
import type { AudioListenerState, AudioScene } from '../contracts/systems';
import type { MusicStyle } from './composer';
import { buildMixGraph } from './graph';
import { SFX_MIX, STEMS, dbToGain, volumeToGain, type SfxId, type Stem } from './mix';
import { MusicPlayer } from './music';
import { SfxPlayer } from './sfxplayer';
import type { SoundBank } from './synth/bank';
import { offlineContextClass, renderContext } from './synth/render';
import { createAudioSystem } from './system';

export interface Render {
  channels: Float32Array[];
  sampleRate: number;
}

export function listenerState(over: Partial<AudioListenerState> = {}): AudioListenerState {
  return {
    speed: 0,
    altitude: 2,
    flow: 0,
    flowLevel: 0,
    swinging: false,
    falling: false,
    diving: false,
    wallProximity: 0,
    daylight: 0.6,
    surroundings: 'street',
    grounded: false,
    throttle: 0,
    drift: 0,
    driftLevel: 0,
    boost: 0,
    ...over,
  };
}

async function finish(ctx: OfflineAudioContext): Promise<Render> {
  const b = await renderContext(ctx);
  const channels: Float32Array[] = [];
  for (let c = 0; c < b.numberOfChannels; c++) channels.push(b.getChannelData(c).slice());
  return { channels, sampleRate: b.sampleRate };
}

/**
 * One effect variation through the whole chain (bus, reverb, master) at the default settings. It
 * plays one second in, once the master's compressors have settled (a fresh DynamicsCompressorNode
 * starts out clamping), and the render returned starts just before it.
 */
export async function renderEffectInMix(bank: SoundBank, id: SfxId, variant: number, sampleRate = 48000): Promise<Render> {
  const C = offlineContextClass()!;
  const buf = bank.sfx.get(id)![variant];
  const settle = 1;
  const ctx = new C(2, Math.ceil((settle + buf.duration + 1.3) * sampleRate), sampleRate);
  const g = buildMixGraph(ctx, ctx.destination, {
    musicIR: bank.impulse('hall', sampleRate),
    streetIR: bank.impulse('street', sampleRate),
    musicVolume: volumeToGain(DEFAULT_SETTINGS.musicVolume),
    sfxVolume: volumeToGain(DEFAULT_SETTINGS.sfxVolume),
  });
  const mix = SFX_MIX[id];
  const ui = mix.group === 'ui';
  const p = new SfxPlayer(ctx, ui ? g.ui : g.world, ui ? null : g.worldSend, 2, 2);
  p.play(0, buf, 0, settle, dbToGain(mix.gainDb), 0, 1, mix.verb, mix.priority, mix.maxVoices);
  const r = await finish(ctx);
  const from = Math.floor((settle - 0.02) * sampleRate);
  return { sampleRate, channels: r.channels.map((c) => c.slice(from)) };
}

/**
 * Each stem of the soundtrack on its own, at the flow-3 arrangement (or another style), through
 * the music bus and the master: for balancing the stems against each other.
 */
export async function renderStem(bank: SoundBank, stem: Stem, seconds: number, style: MusicStyle = 'play', sampleRate = 44100): Promise<Render> {
  const C = offlineContextClass()!;
  const ctx = new C(2, Math.ceil(seconds * sampleRate), sampleRate);
  const g = buildMixGraph(ctx, ctx.destination, {
    musicIR: bank.impulse('hall', sampleRate),
    streetIR: bank.impulse('street', sampleRate),
    musicVolume: volumeToGain(DEFAULT_SETTINGS.musicVolume),
    sfxVolume: 0,
  });
  const m = new MusicPlayer(ctx, g.music, g.musicSend, bank, 0x5717c4, style);
  m.energy = style === 'menu' ? 0 : 4;
  const targets = STEMS.map((s) => (s === stem ? 1 : 0));
  m.setTargets(targets, 0);
  m.start(0.05);
  for (let t = 0; t < seconds - 0.35; t += 0.05) m.pump(t);
  return finish(ctx);
}

/** The wind and ambience alone (no music, no effects) in a given state, for their levels. */
export function renderAmbience(bank: SoundBank, state: Partial<AudioListenerState>, seconds: number): Promise<Render> {
  return renderSession(bank, { scene: 'play', state, seconds, musicVolume: 0 });
}

export interface Scripted {
  /** Seconds into the render. */
  at: number;
  event?: GameEvent;
  scene?: AudioScene;
  state?: Partial<AudioListenerState>;
}

export interface SessionOptions {
  seconds: number;
  scene: AudioScene;
  state?: Partial<AudioListenerState>;
  /** Called every frame to vary the state (a scripted run). */
  drive?: (t: number, s: AudioListenerState) => void;
  script?: Scripted[];
  musicVolume?: number;
  sfxVolume?: number;
  sampleRate?: number;
  seed?: number;
}

/**
 * A whole session through the real audio system at 60 updates per second: the soundtrack, the
 * wind and ambience, and any scripted events, scene changes and state changes.
 */
export async function renderSession(bank: SoundBank, o: SessionOptions): Promise<Render> {
  const C = offlineContextClass()!;
  const sr = o.sampleRate ?? 44100;
  const ctx = new C(2, Math.ceil(o.seconds * sr), sr);
  let clock = 0;
  const audio = createAudioSystem({ offlineContext: ctx, timeSource: () => clock, bank, seed: o.seed, autoUnlock: false });
  audio.applySettings({
    ...DEFAULT_SETTINGS,
    musicVolume: o.musicVolume ?? DEFAULT_SETTINGS.musicVolume,
    sfxVolume: o.sfxVolume ?? DEFAULT_SETTINGS.sfxVolume,
  });
  audio.setScene(o.scene);
  const s = listenerState(o.state);
  const script = [...(o.script ?? [])].sort((a, b) => a.at - b.at);
  let next = 0;
  const dt = 1 / 60;
  // Schedule up to the lookahead past the end, then stop: the tail renders on its own.
  for (let f = 0; clock < o.seconds - 0.35; f++) {
    clock = f * dt;
    while (next < script.length && script[next].at <= clock) {
      const e = script[next++];
      if (e.scene) audio.setScene(e.scene);
      if (e.state) Object.assign(s, e.state);
      if (e.event) audio.onEvent(e.event);
    }
    o.drive?.(clock, s);
    audio.update(dt, s);
  }
  return finish(ctx);
}

/** The listening and measuring presets for the soundtrack (DESIGN §13.2's table). */
export const MUSIC_PRESETS: Readonly<Record<string, Omit<SessionOptions, 'seconds'>>> = {
  menu: { scene: 'menu' },
  calm: { scene: 'play', state: { speed: 6 } },
  swinging: { scene: 'play', state: { speed: 28, swinging: true, flowLevel: 1, flow: 40 } },
  flow2: { scene: 'play', state: { speed: 32, swinging: true, flowLevel: 2, flow: 70 } },
  flow3: { scene: 'play', state: { speed: 38, swinging: true, flowLevel: 3, flow: 95 } },
  challenge: { scene: 'challenge', state: { speed: 30, swinging: true, flowLevel: 2, flow: 70 } },
  results: { scene: 'results' },
  pause: { scene: 'play', state: { speed: 30, swinging: true, flowLevel: 3, flow: 95 }, script: [{ at: 0, scene: 'pause' }] },
  // A cycle of long falls: the filter closes for four seconds, then a line catches and it opens.
  fall: {
    scene: 'play',
    state: { speed: 30, flowLevel: 3, flow: 95 },
    drive: (t, s) => {
      const phase = t % 8;
      const falling = phase >= 2 && phase < 6.5;
      s.falling = falling;
      s.swinging = !falling;
      s.speed = falling ? 20 + (phase - 2) * 7 : 30;
    },
  },
};

/** Music only (no wind or ambience): the session with effects and ambience muted. */
export function renderMusic(bank: SoundBank, preset: string, seconds: number, sampleRate = 44100): Promise<Render> {
  const p = MUSIC_PRESETS[preset];
  return renderSession(bank, { ...p, seconds, sampleRate, sfxVolume: 0 });
}

/**
 * About thirty seconds of play as it might go: the menu, Play, swinging with perfect releases and
 * rising flow, a near miss, a dive and its catch, a landing and a run, a spark, a challenge with
 * rings and a gold medal. For listening to the whole mix at once.
 */
export function demoScript(): { script: Scripted[]; drive: (t: number, s: AudioListenerState) => void } {
  const v = { x: 0, y: 0, z: 0 };
  const script: Scripted[] = [
    { at: 0, scene: 'menu' },
    { at: 1.5, event: { type: 'ui', action: 'tap' } },
    { at: 2.2, event: { type: 'ui', action: 'open' } },
    { at: 3, scene: 'play' },
  ];
  let streak = 0;
  // Swings: alternate hands every 1.2 s from 4 s to 18 s.
  for (let i = 0, t = 4; t < 18; i++, t += 1.2) {
    const hand = i % 2 ? 'right' : 'left';
    script.push({ at: t, event: { type: 'lineFired', hand, target: v } });
    script.push({ at: t + 0.1, event: { type: 'lineAttached', hand, point: v, surface: 'wall' } });
    const perfect = i % 3 !== 2;
    streak = perfect ? streak + 1 : 0;
    script.push({ at: t + 0.95, event: { type: 'lineReleased', hand, quality: perfect ? 1 : 0.5, perfect, boost: 4, streak } });
  }
  script.push({ at: 7, event: { type: 'flowLevel', level: 1, previous: 0 } });
  script.push({ at: 10.5, event: { type: 'nearMiss', distance: 0.7, speed: 34 } });
  script.push({ at: 11, event: { type: 'flowLevel', level: 2, previous: 1 } });
  script.push({ at: 13, event: { type: 'collect', kind: 'spark', id: 1, count: 4, total: 150 } });
  script.push({ at: 15, event: { type: 'flowLevel', level: 3, previous: 2 } });
  script.push({ at: 18.2, event: { type: 'diveStart' } });
  script.push({ at: 20.6, event: { type: 'lineFired', hand: 'left', target: v } });
  script.push({ at: 20.7, event: { type: 'lineAttached', hand: 'left', point: v, surface: 'roof' } });
  script.push({ at: 21.5, event: { type: 'lineReleased', hand: 'left', quality: 0.4, perfect: false, boost: 0, streak: 0 } });
  script.push({ at: 22.4, event: { type: 'landed', impact: 16, surface: 'roof', roll: true } });
  for (let i = 0, t = 23.1; t < 25; i++, t += 0.31) script.push({ at: t, event: { type: 'footstep', foot: i % 2 ? 'right' : 'left', surface: 'roof', speed: 11 } });
  script.push({ at: 25.2, event: { type: 'zip', hand: 'right' } });
  script.push({ at: 25.6, event: { type: 'perched' } });
  script.push({ at: 26.5, event: { type: 'challengeStart', id: 'demo' } });
  script.push({ at: 26.5, scene: 'challenge' });
  for (let i = 0; i < 4; i++) script.push({ at: 28 + i * 1.6, event: { type: 'ringPassed', index: i, total: 4 } });
  script.push({ at: 33, event: { type: 'challengeEnd', id: 'demo', time: 6.5, medal: 'gold', best: true } });
  script.push({ at: 33.2, scene: 'results' });
  const drive = (t: number, s: AudioListenerState): void => {
    if (t < 3) {
      s.speed = 0;
      return;
    }
    if (t < 18) {
      s.swinging = (t - 4) % 1.2 < 0.95 && t >= 4;
      s.speed = 18 + Math.min(16, (t - 4) * 1.4) + 6 * Math.sin(((t - 4) / 1.2) * Math.PI * 2);
      s.flowLevel = t < 7 ? 0 : t < 11 ? 1 : t < 15 ? 2 : 3;
      s.altitude = 20 + 8 * Math.sin(t);
      s.wallProximity = t > 10 && t < 11 ? 1 - Math.abs(t - 10.5) * 2 : 0;
      return;
    }
    if (t < 20.7) {
      s.swinging = false;
      s.falling = true;
      s.diving = t > 18.2;
      s.speed = 25 + (t - 18) * 9;
      s.altitude = Math.max(4, 60 - (t - 18) * 20);
      return;
    }
    s.falling = false;
    s.diving = false;
    if (t < 22.4) {
      s.swinging = t < 21.5;
      s.speed = 34;
      s.altitude = 12;
      return;
    }
    s.swinging = t > 26.5 && t < 33;
    s.speed = t < 26.5 ? 11 : t < 33 ? 30 : 0;
    s.altitude = t < 26.5 ? 0 : 25;
    s.flowLevel = t < 26.5 ? 1 : 2;
  };
  return { script, drive };
}
