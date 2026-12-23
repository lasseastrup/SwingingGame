/**
 * `?scene=audio`: the audio workstream's bench (PLAN §4 F). Start audio, pick a scene, move the
 * listener sliders (speed, flow, altitude, daylight, walls, swinging, falling, diving, and the car's
 * throttle, drift, drift level, boost and wheels on the ground) and press any effect; "autoplay"
 * runs a scripted swing session against the live system, "drive" a scripted drive.
 *
 * Harness hooks (see tools/audio/check.mjs): `start`, `info`, `bankStats`, `effectStats`,
 * `noteStats`, `musicStats(preset, seconds)`, `demoStats(seconds)`, `carStats()` (the car's
 * layers: levels, the engine's measured pitch against the model's, silence in pause),
 * `driveStats(music)`, `wavPrepare(kind, name)` and `wavChunk(i)` (WAV files as base64 in
 * chunks), `updateLoop(n, kind)`, `fire(event)`, `setState(partial)`, `setScene(name)`.
 */
import type { GameEvent } from '../../contracts/game';
import { DEFAULT_SETTINGS } from '../../contracts/game';
import type { AudioListenerState, AudioScene } from '../../contracts/systems';
import { analyse, chroma, encodeWav, fundamental, toBase64, type Stats } from '../../audio/analysis';
import { CarModel, type CarLayer } from '../../audio/car';
import { SCALE_PCS } from '../../audio/theory';
import { FOLEY_PACKS } from '../../audio/foley';
import { buildMixGraph } from '../../audio/graph';
import { ROLL_CALL } from '../../audio/guests';
import { createAudioSystem } from '../../audio/index';
import { MASTER, SFX_IDS, STEMS, type SfxId } from '../../audio/mix';
import {
  MUSIC_PRESETS,
  demoScript,
  driveScript,
  listenerState,
  renderAmbience,
  renderCar,
  renderEffectInMix,
  renderMusic,
  renderSession,
  renderStem,
  type Lent,
  type Render,
  type Scripted,
} from '../../audio/studio';
import { DRUM_IDS } from '../../audio/patterns';
import { SoundBank, type BankOptions, type NoteFamily } from '../../audio/synth/bank';
import type { SandboxContext } from '../context';

const v0 = { x: 0, y: 0, z: 0 };

export default function audioScene(ctx: SandboxContext): void {
  ctx.scene.background = null;
  ctx.renderer.setClearColor(0x0b0e1a);
  const audio = createAudioSystem();
  audio.applySettings(DEFAULT_SETTINGS);
  const state = listenerState({ altitude: 0, grounded: true });
  let scene: AudioScene = 'menu';
  let streak = 0;
  let flowPrev = 0;
  interface Autoplay {
    t0: number;
    next: number;
    period: number;
    script: Scripted[];
    drive: (t: number, s: AudioListenerState) => void;
  }
  let autoplay: Autoplay | null = null;

  // ------------------------------------------------------------------------------------------
  // UI

  const root = document.createElement('div');
  root.className = 'au';
  root.innerHTML = `<style>
    .au { position: fixed; inset: 0; color: #dfe6ff; font: 11px/1.3 system-ui, sans-serif; display: grid;
      grid-template-columns: 250px 1fr; grid-template-rows: auto 1fr auto; gap: 6px; padding: 6px 8px;
      box-sizing: border-box; padding-left: max(8px, env(safe-area-inset-left)); padding-right: max(8px, env(safe-area-inset-right)); }
    .au header { grid-column: 1 / 3; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .au h1 { font-size: 13px; margin: 0; letter-spacing: .06em; }
    .au button { background: #1e2747; color: #e6ecff; border: 1px solid #36457a; border-radius: 5px; padding: 3px 6px;
      font: inherit; cursor: pointer; touch-action: manipulation; }
    .au button:active, .au button.on { background: #3a56b8; border-color: #6f8cff; }
    .au #start { background: #2f7d4f; border-color: #57c58a; font-weight: 600; }
    .au .panel { background: #121834cc; border: 1px solid #263063; border-radius: 8px; padding: 6px; overflow: auto; }
    .au label { display: grid; grid-template-columns: 62px 1fr 42px; align-items: center; gap: 4px; margin: 2px 0; }
    .au input[type=range] { width: 100%; }
    .au .checks { display: flex; gap: 8px; flex-wrap: wrap; margin: 4px 0; }
    .au .checks label { display: flex; gap: 3px; }
    .au .scenes { display: flex; gap: 3px; flex-wrap: wrap; margin-bottom: 4px; }
    .au .fx { display: grid; grid-template-columns: repeat(auto-fill, minmax(78px, 1fr)); gap: 4px; }
    .au .fx h2 { grid-column: 1 / -1; font-size: 10px; margin: 4px 0 0; color: #8fa2e8; text-transform: uppercase; letter-spacing: .08em; }
    .au footer { grid-column: 1 / 3; display: flex; gap: 10px; align-items: end; }
    .au .meters { display: flex; gap: 4px; align-items: end; height: 34px; }
    .au .meter { width: 34px; text-align: center; font-size: 9px; color: #9aa8d8; }
    .au .meter div { height: 22px; background: #1b2244; border-radius: 3px; position: relative; overflow: hidden; }
    .au .meter span { position: absolute; left: 0; right: 0; bottom: 0; background: #5d7dff; }
    .au #status { color: #a9b6e6; font-variant-numeric: tabular-nums; }
    .au canvas { border-radius: 4px; background: #0f1430; }
  </style>
  <header><h1>CAR WITH ARMS? · AUDIO</h1><button id="start">Start audio</button><span id="status">synthesising…</span></header>
  <div class="panel" id="left"></div>
  <div class="panel"><div class="fx" id="fx"></div></div>
  <footer><div class="meters" id="meters"></div><canvas id="scope" width="300" height="34"></canvas></footer>`;
  document.body.appendChild(root);
  const $ = <T extends HTMLElement>(id: string): T => root.querySelector(`#${id}`) as T;
  const left = $('left');
  const status = $('status');

  $('start').addEventListener('click', () => void audio.unlock());

  const scenes = document.createElement('div');
  scenes.className = 'scenes';
  const sceneButtons = new Map<AudioScene, HTMLButtonElement>();
  for (const s of ['menu', 'play', 'challenge', 'pause', 'results'] as AudioScene[]) {
    const b = document.createElement('button');
    b.textContent = s;
    b.addEventListener('click', () => setScene(s));
    scenes.appendChild(b);
    sceneButtons.set(s, b);
  }
  left.appendChild(scenes);

  const sliders = new Map<string, HTMLInputElement>();
  /** Move a slider to show a value set elsewhere (autoplay). */
  const showers = new Map<string, (v: number) => void>();
  const slider = (label: string, min: number, max: number, step: number, value: number, set: (v: number) => void, fmt = (v: number) => v.toFixed(0)): void => {
    const l = document.createElement('label');
    l.innerHTML = `<span>${label}</span><input type="range" min="${min}" max="${max}" step="${step}" value="${value}"><output>${fmt(value)}</output>`;
    const input = l.querySelector('input')!;
    const out = l.querySelector('output')!;
    input.addEventListener('input', () => {
      const v = Number(input.value);
      out.textContent = fmt(v);
      set(v);
    });
    sliders.set(label, input);
    showers.set(label, (v) => {
      input.value = String(v);
      out.textContent = fmt(v);
    });
    left.appendChild(l);
  };
  slider('speed m/s', 0, 60, 0.5, state.speed, (v) => (state.speed = v));
  slider('flow', 0, 100, 1, state.flow, (v) => setFlow(v));
  slider('altitude m', 0, 300, 1, state.altitude, (v) => (state.altitude = v));
  slider('daylight', -1, 1, 0.01, state.daylight, (v) => (state.daylight = v), (v) => v.toFixed(2));
  slider('wall', 0, 1, 0.01, 0, (v) => (state.wallProximity = v), (v) => v.toFixed(2));
  slider('throttle', 0, 1, 0.01, state.throttle, (v) => (state.throttle = v), (v) => v.toFixed(2));
  slider('drift', -1, 1, 0.01, state.drift, (v) => (state.drift = v), (v) => v.toFixed(2));
  slider('drift lvl', 0, 3, 1, state.driftLevel, (v) => (state.driftLevel = v as 0 | 1 | 2 | 3));
  slider('boost s', 0, 1.5, 0.05, state.boost, (v) => (state.boost = v), (v) => v.toFixed(2));
  slider('music vol', 0, 1, 0.01, DEFAULT_SETTINGS.musicVolume, () => applyVolumes(), (v) => v.toFixed(2));
  slider('effects vol', 0, 1, 0.01, DEFAULT_SETTINGS.sfxVolume, () => applyVolumes(), (v) => v.toFixed(2));

  const checks = document.createElement('div');
  checks.className = 'checks';
  const check = (label: string, set: (v: boolean) => void): HTMLInputElement => {
    const l = document.createElement('label');
    l.innerHTML = `<input type="checkbox"><span>${label}</span>`;
    const input = l.querySelector('input')!;
    input.addEventListener('change', () => set(input.checked));
    checks.appendChild(l);
    return input;
  };
  const swingBox = check('swinging', (v) => (state.swinging = v));
  const fallBox = check('falling', (v) => (state.falling = v));
  const diveBox = check('diving', (v) => (state.diving = v));
  const groundBox = check('on wheels', (v) => (state.grounded = v));
  groundBox.checked = state.grounded;
  // The scripts run on the sandbox's own clock, from the first frame after they are switched on.
  const autoBox = check('autoplay', (v) => {
    autoplay = v ? { t0: -1, next: 0, period: 36, ...demoScript() } : null;
    if (v) {
      driveBox.checked = false;
      void audio.unlock();
    }
  });
  const driveBox = check('drive', (v) => {
    const d = driveScript();
    autoplay = v ? { t0: -1, next: 0, period: d.seconds, script: d.script, drive: d.drive } : null;
    if (v) {
      autoBox.checked = false;
      void audio.unlock();
    }
  });
  left.appendChild(checks);

  function applyVolumes(): void {
    audio.applySettings({
      ...DEFAULT_SETTINGS,
      musicVolume: Number(sliders.get('music vol')!.value),
      sfxVolume: Number(sliders.get('effects vol')!.value),
    });
  }

  function setFlow(v: number): void {
    state.flow = v;
    const level = v >= 90 ? 3 : v >= 60 ? 2 : v >= 30 ? 1 : 0;
    if (level !== flowPrev) fire({ type: 'flowLevel', level, previous: flowPrev as 0 | 1 | 2 | 3 });
    flowPrev = level;
    state.flowLevel = level;
  }

  function setScene(s: AudioScene): void {
    scene = s;
    audio.setScene(s);
    for (const [k, b] of sceneButtons) b.classList.toggle('on', k === s);
  }
  setScene('menu');

  function fire(e: GameEvent): void {
    audio.onEvent(e);
  }

  // Effect buttons: every event the game sends, with the variants worth hearing.
  const fx = $('fx');
  const group = (title: string, items: [string, () => GameEvent | GameEvent[]][]): void => {
    const h = document.createElement('h2');
    h.textContent = title;
    fx.appendChild(h);
    for (const [label, make] of items) {
      const b = document.createElement('button');
      b.textContent = label;
      b.addEventListener('click', () => {
        void audio.unlock();
        const e = make();
        for (const x of Array.isArray(e) ? e : [e]) fire(x);
      });
      fx.appendChild(b);
    }
  };
  group('lines', [
    ['fire ◀', () => ({ type: 'lineFired', hand: 'left', target: v0 })],
    ['fire ▶', () => ({ type: 'lineFired', hand: 'right', target: v0 })],
    ['attach', () => ({ type: 'lineAttached', hand: 'right', point: v0, surface: 'wall' })],
    ['attach tree', () => ({ type: 'lineAttached', hand: 'left', point: v0, surface: 'tree' })],
    ['release', () => ((streak = 0), { type: 'lineReleased', hand: 'right', quality: 0.5, perfect: false, boost: 2, streak: 0 })],
    ['perfect ↑', () => ({ type: 'lineReleased', hand: 'left', quality: 1, perfect: true, boost: 6, streak: ++streak })],
    ['fizzle', () => ({ type: 'lineFizzled', hand: 'left' })],
    ['zip', () => ({ type: 'zip', hand: 'right' })],
    ['perch', () => ({ type: 'perched' })],
    ['sling fire', () => ({ type: 'slingshotFired' })],
    ['sling launch', () => ({ type: 'slingshotLaunched', speed: 40 })],
  ]);
  group('body', [
    ['land soft', () => ({ type: 'landed', impact: 4, surface: 'roof', roll: false })],
    ['land hard', () => ({ type: 'landed', impact: 18, surface: 'ground', roll: false })],
    ['roll', () => ({ type: 'landed', impact: 24, surface: 'roof', roll: true })],
    ['land water', () => ({ type: 'landed', impact: 14, surface: 'water', roll: false })],
    ...(['ground', 'roof', 'terrain', 'water', 'wall', 'tree'] as const).map(
      (surface): [string, () => GameEvent] => [`step ${surface}`, () => ({ type: 'footstep', foot: 'left', surface, speed: 10 })],
    ),
    ['wallrun', () => ({ type: 'wallrunStart', surface: 'wall' })],
    ['wallrun end', () => ({ type: 'wallrunEnd' })],
    ['wall jump', () => ({ type: 'wallJump', hand: 'left' })],
    ['stumble', () => ({ type: 'stumble' })],
    ['dive', () => ({ type: 'diveStart' })],
    ['near miss', () => ({ type: 'nearMiss', distance: 0.6, speed: 38 })],
    ['water in', () => ({ type: 'waterEnter' })],
    ['water out', () => ({ type: 'waterExit' })],
  ]);
  const boost = (level: 1 | 2 | 3, duration: number): GameEvent => {
    state.boost = duration;
    return { type: 'boost', level, duration };
  };
  group('car', [
    ['hop', () => ({ type: 'leap' })],
    ['drift ◀', () => ({ type: 'driftStart', side: 'left' })],
    ['drift ▶', () => ({ type: 'driftStart', side: 'right' })],
    ['blue', () => ({ type: 'driftLevel', level: 1 })],
    ['orange', () => ({ type: 'driftLevel', level: 2 })],
    ['purple', () => ({ type: 'driftLevel', level: 3 })],
    ['drift end', () => ({ type: 'driftEnd', level: 0 })],
    ['boost blue', () => [{ type: 'driftEnd', level: 1 }, boost(1, 0.5)]],
    ['boost orange', () => [{ type: 'driftEnd', level: 2 }, boost(2, 0.9)]],
    ['boost purple', () => [{ type: 'driftEnd', level: 3 }, boost(3, 1.4)]],
    ['crash', () => ({ type: 'stumble' })],
  ]);
  group('modes', [
    ['spark', () => ({ type: 'collect', kind: 'spark', id: 1, count: 3, total: 150 })],
    ['last spark', () => ({ type: 'collect', kind: 'spark', id: 2, count: 150, total: 150 })],
    ['ring', () => ({ type: 'ringPassed', index: 1, total: 6 })],
    ['last ring', () => ({ type: 'ringPassed', index: 5, total: 6 })],
    ['go', () => ({ type: 'challengeStart', id: 'bench' })],
    ...(['gold', 'silver', 'bronze', null] as const).map(
      (medal): [string, () => GameEvent] => [medal ?? 'no medal', () => ({ type: 'challengeEnd', id: 'bench', time: 60, medal, best: medal === 'gold' })],
    ),
  ]);
  group('ui', (['tap', 'open', 'close', 'back', 'toggle'] as const).map((action): [string, () => GameEvent] => [action, () => ({ type: 'ui', action })]));

  // Meters: layer targets and the output level.
  const meters = $('meters');
  const bars = new Map<string, HTMLSpanElement>();
  for (const s of STEMS) {
    const m = document.createElement('div');
    m.className = 'meter';
    m.innerHTML = `<div><span style="height:0%"></span></div>${s.replace('drums', 'dr ')}`;
    meters.appendChild(m);
    bars.set(s, m.querySelector('span')!);
  }
  const scope = $<HTMLCanvasElement>('scope');
  const g2 = scope.getContext('2d')!;
  let analyser: AnalyserNode | null = null;
  const wave = new Float32Array(1024);

  // ------------------------------------------------------------------------------------------
  // Frame loop

  let statusClock = 0;
  ctx.onFrame((dt, time) => {
    if (autoplay) runAutoplay(time);
    // A boost runs down as the simulation's does.
    if (state.boost > 0 && !autoplay) {
      state.boost = Math.max(0, state.boost - dt);
      showers.get('boost s')!(state.boost);
    }
    audio.update(dt, state);
    statusClock += dt;
    if (statusClock > 0.2) {
      statusClock = 0;
      const i = audio.info();
      status.textContent = `${i.state} · ${i.style} · ${i.chord} · bar ${i.bar}.${i.beat + 1} · energy ${i.energy} · voices ${i.voices} · LP ${i.fallCutoff} Hz · engine ${Math.round(i.engine.hz)} Hz · synth ${Math.round(i.bank.totalMs)} ms`;
      for (const s of STEMS) bars.get(s)!.style.height = `${Math.round(i.layers[s] * 100)}%`;
      if (autoplay) {
        showers.get('speed m/s')!(Math.round(state.speed));
        showers.get('altitude m')!(Math.round(state.altitude));
        showers.get('wall')!(state.wallProximity);
        showers.get('flow')!([0, 35, 70, 95][state.flowLevel]);
        showers.get('throttle')!(state.throttle);
        showers.get('drift')!(state.drift);
        showers.get('drift lvl')!(state.driftLevel);
        showers.get('boost s')!(state.boost);
        groundBox.checked = state.grounded;
      }
      if (!analyser && audio.context && audio.graph) {
        analyser = audio.context.createAnalyser();
        analyser.fftSize = 1024;
        audio.graph.output.connect(analyser);
      }
    }
    if (analyser) {
      analyser.getFloatTimeDomainData(wave);
      g2.clearRect(0, 0, scope.width, scope.height);
      g2.strokeStyle = '#7f9bff';
      g2.beginPath();
      for (let x = 0; x < scope.width; x++) {
        const y = scope.height / 2 - wave[Math.floor((x / scope.width) * wave.length)] * scope.height * 0.5;
        if (x === 0) g2.moveTo(x, y);
        else g2.lineTo(x, y);
      }
      g2.stroke();
    }
  });

  function runAutoplay(time: number): void {
    const a = autoplay!;
    if (a.t0 < 0) a.t0 = time;
    const t = (time - a.t0 + a.period) % a.period;
    if (t < 0.05 && a.next > 0) a.next = 0;
    const list = a.script;
    while (a.next < list.length && list[a.next].at <= t) {
      const e = list[a.next++];
      if (e.scene) setScene(e.scene);
      if (e.state) Object.assign(state, e.state);
      if (e.event) fire(e.event);
    }
    a.drive(t, state);
    swingBox.checked = state.swinging;
    fallBox.checked = state.falling;
    diveBox.checked = state.diving;
  }

  // ------------------------------------------------------------------------------------------
  // Harness hooks

  const strip = (s: Stats, keepEnvelope: boolean): Partial<Stats> => {
    const { envelope, ...rest } = s;
    return keepEnvelope ? { ...rest, envelope } : rest;
  };
  const renders = new Map<string, Render>();
  let wav = '';
  const WAV_CHUNK = 4 << 20;

  ctx.hook('start', async () => {
    await audio.unlock();
    return audio.info();
  });
  ctx.hook('info', () => audio.info());
  ctx.hook('bankStats', async () => {
    await audio.ready;
    return audio.bank.stats;
  });
  ctx.hook('benchBank', async (o: BankOptions) => {
    const bank = new SoundBank(o);
    await bank.ready;
    const { totalMs, mainThreadMs, bytes, buffers, error, batches } = bank.stats;
    return { totalMs, mainThreadMs, bytes, buffers, error, batches: batches.map((b) => `${b.name}:${Math.round(b.ms)}`).join(' ') };
  });
  ctx.hook('masterCurve', async (master?: typeof MASTER, levels = [-40, -30, -20, -12, -6, 0, 6]) => {
    // A 1 kHz sine at several levels into the master bus: gain and compression of the chain.
    const out: { inDb: number; outPeakDb: number; outRmsDb: number }[] = [];
    for (const inDb of levels) {
      const sr = 48000;
      const oc = new OfflineAudioContext(2, sr * 2, sr);
      const g = buildMixGraph(oc, oc.destination, { musicIR: null, streetIR: null, musicVolume: 1, sfxVolume: 1, master });
      const o = oc.createOscillator();
      o.frequency.value = 1000;
      const lvl = oc.createGain();
      lvl.gain.value = Math.pow(10, inDb / 20);
      o.connect(lvl);
      lvl.connect(g.master);
      o.start(0);
      const r = await oc.startRendering();
      const ch = [r.getChannelData(0).subarray(sr, sr * 2)];
      const st = analyse(ch, sr);
      out.push({ inDb, outPeakDb: st.peakDb, outRmsDb: st.rmsDb });
    }
    return out;
  });
  ctx.hook('effectAt', async (id: SfxId, at: number, through: 'master' | 'direct') => {
    const buf = audio.bank.sfx.get(id)![0];
    const sr = 48000;
    const oc = new OfflineAudioContext(2, Math.ceil((at + buf.duration + 0.3) * sr), sr);
    const g = buildMixGraph(oc, oc.destination, { musicIR: null, streetIR: null, musicVolume: 1, sfxVolume: 1 });
    const src = oc.createBufferSource();
    src.buffer = buf;
    src.connect(through === 'master' ? g.master : oc.destination);
    src.start(at);
    const r = await oc.startRendering();
    const ch = [r.getChannelData(0).slice(Math.floor(at * sr))];
    const st = analyse(ch, sr);
    return { id, at, through, peakDb: st.peakDb, momentaryMax: st.momentaryMax };
  });
  ctx.hook('setScene', (s: AudioScene) => setScene(s));
  ctx.hook('setState', (p: Partial<AudioListenerState>) => Object.assign(state, p));
  ctx.hook('fire', (e: GameEvent) => fire(e));
  ctx.hook('effectStats', async () => {
    await audio.ready;
    const out: unknown[] = [];
    for (const id of SFX_IDS) {
      const bufs = audio.bank.sfx.get(id) ?? [];
      const raw = bufs.map((b, i) => strip(analyse(channelsOf(b), b.sampleRate), i === 0));
      const mix = bufs.length ? strip(analyseRender(await renderEffectInMix(audio.bank, id, 0)), false) : null;
      out.push({ id, variants: bufs.length, raw, mix });
    }
    return out;
  });
  ctx.hook('noteStats', async () => {
    await audio.ready;
    const out: Record<string, unknown> = {};
    for (const id of DRUM_IDS) out[`drum:${id}`] = (audio.bank.drums.get(id) ?? []).map((b) => strip(analyse(channelsOf(b), b.sampleRate), false));
    for (const fam of Object.keys(audio.bank.notes) as NoteFamily[]) {
      out[fam] = audio.bank.notes[fam].flatMap((b, midi) => (b ? [{ midi, ...strip(analyse(channelsOf(b), b.sampleRate), false) }] : []));
    }
    out.birds = audio.bank.birds.map((b) => strip(analyse(channelsOf(b), b.sampleRate), false));
    for (const [name, b] of [
      ['windL', audio.bank.windL],
      ['cityHum', audio.bank.cityHum],
      ['traffic', audio.bank.traffic],
      ['crickets', audio.bank.crickets],
    ] as const) {
      if (b) out[name] = strip(analyse(channelsOf(b), b.sampleRate), false);
    }
    return out;
  });
  // What a game has a moment after it began. A render that went without would measure half a band.
  const lent = async (): Promise<Lent> => {
    await Promise.all([audio.ready, audio.sprites.loadAll(FOLEY_PACKS), audio.rack.prepare(ROLL_CALL, true)]);
    return { sprites: audio.sprites, rack: audio.rack };
  };
  ctx.hook('musicStats', async (preset: string, seconds = 30) => {
    const all = await lent();
    const t0 = performance.now();
    const r = await renderMusic(audio.bank, preset, seconds, all);
    const renderMs = performance.now() - t0;
    renders.set(`music:${preset}`, r);
    const pcs = chroma(r.channels, r.sampleRate);
    const inKey = SCALE_PCS.reduce((a, p) => a + pcs[p], 0);
    return { preset, renderMs: Math.round(renderMs), inKey, ...strip(analyseRender(r), true) };
  });
  ctx.hook('demoStats', async (seconds = 38) => {
    const { script, drive } = demoScript();
    const r = await renderSession(audio.bank, { seconds, scene: 'menu', script, drive, lent: await lent() });
    renders.set('demo', r);
    return strip(analyseRender(r), true);
  });
  ctx.hook('presets', () => Object.keys(MUSIC_PRESETS));
  ctx.hook('cueStats', async () => {
    // The musical cues through the real system (their pitches follow the music, so they are not
    // in the bank as such): music muted, high and at night so the ambience stays out of it.
    await audio.ready;
    const cases: [string, GameEvent][] = [
      ['chime (first)', { type: 'lineReleased', hand: 'left', quality: 1, perfect: true, boost: 6, streak: 1 }],
      ['chime (5 in a row)', { type: 'lineReleased', hand: 'left', quality: 1, perfect: true, boost: 6, streak: 5 }],
      ['spark', { type: 'collect', kind: 'spark', id: 1, count: 3, total: 150 }],
      ['last spark', { type: 'collect', kind: 'spark', id: 1, count: 150, total: 150 }],
      ['ring', { type: 'ringPassed', index: 1, total: 6 }],
      ['last ring', { type: 'ringPassed', index: 5, total: 6 }],
    ];
    const out: Record<string, unknown> = {};
    for (const [name, event] of cases) {
      const r = await renderSession(audio.bank, {
        seconds: 4,
        scene: 'play',
        musicVolume: 0,
        state: { altitude: 300, daylight: -1 },
        script: [{ at: 1.5, event }],
      });
      const from = Math.floor(1.45 * r.sampleRate);
      const st = analyse(r.channels.map((c) => c.subarray(from)), r.sampleRate);
      out[name] = { peakDb: st.peakDb, truePeakDb: st.truePeakDb, shortMax: st.shortMax, momentaryMax: st.momentaryMax, duration: st.duration, centroid: st.centroid };
    }
    return out;
  });
  ctx.hook('stemStats', async (seconds = 16, style: 'play' | 'menu' | 'challenge' | 'results' = 'play') => {
    const { rack } = await lent();
    const out: Record<string, unknown> = {};
    for (const s of STEMS) {
      const r = await renderStem(audio.bank, s, seconds, style, 44100, rack);
      const st = analyse(r.channels, 44100);
      // Drums have no key, and neither have people who clap and shout.
      const pcs = s.startsWith('drums') || s === 'crowd' ? null : chroma(r.channels, 44100);
      const inKey = pcs ? SCALE_PCS.reduce((a, p) => a + pcs[p], 0) : null;
      out[s] = { lufs: st.lufs, peakDb: st.peakDb, momentaryMax: st.momentaryMax, centroid: st.centroid, inKey };
    }
    return out;
  });
  ctx.hook('ambienceStats', async () => {
    await audio.ready;
    const cases: [string, Partial<AudioListenerState>][] = [
      ['wind 10 m/s', { speed: 10, altitude: 30, daylight: -1 }],
      ['wind 30 m/s', { speed: 30, altitude: 30, daylight: -1 }],
      ['wind 45 m/s', { speed: 45, altitude: 30, daylight: -1 }],
      ['wind 60 m/s dive', { speed: 60, altitude: 30, daylight: -1, diving: true, falling: true }],
      ['wind 30 + wall', { speed: 30, altitude: 30, daylight: -1, wallProximity: 1 }],
      ['street day, still', { speed: 0, altitude: 1, daylight: 0.8 }],
      ['street night, still', { speed: 0, altitude: 1, daylight: -0.8 }],
      ['rooftops 150 m', { speed: 0, altitude: 150, daylight: 0.8 }],
    ];
    const out: Record<string, unknown> = {};
    for (const [name, st] of cases) {
      const r = analyse((await renderAmbience(audio.bank, st, 8)).channels, 44100);
      out[name] = { lufs: r.lufs, peakDb: r.peakDb, centroid: r.centroid };
    }
    return out;
  });
  ctx.hook('carStats', async () => {
    // The car's layers alone, settled in each state: their level, and the engine's pitch measured
    // from the render against the model's firing frequency.
    await audio.ready;
    const sr = 44100;
    const air = (t: number, s: AudioListenerState): void => {
      s.grounded = t < 1;
      s.throttle = t < 1 ? 1 : 0;
      s.speed = t < 1 ? 15 : 28;
      s.swinging = t >= 1;
    };
    const cases: [string, Partial<AudioListenerState>, ((t: number, s: AudioListenerState) => void)?][] = [
      ['idle', { speed: 0, throttle: 0 }],
      ['revving, standing', { speed: 0, throttle: 1 }],
      ['7 m/s', { speed: 7, throttle: 1 }],
      ['14 m/s', { speed: 14, throttle: 1 }],
      ['21 m/s flat out', { speed: 21, throttle: 1 }],
      ['21 m/s coasting', { speed: 21, throttle: 0 }],
      ['boost 29 m/s', { speed: 29, throttle: 1, boost: 1.5 }],
      ['air after 0.4 s', {}, air],
      ['drift', { speed: 18, throttle: 1, drift: 0.5 }],
      ['drift blue', { speed: 18, throttle: 1, drift: 0.6, driftLevel: 1 }],
      ['drift purple', { speed: 18, throttle: 1, drift: 0.95, driftLevel: 3 }],
    ];
    const out: Record<string, unknown> = {};
    for (const [name, st, drive] of cases) {
      const seconds = 2.5;
      const r = await renderCar(audio.bank, { seconds, state: st, drive, sampleRate: sr });
      renders.set(`car:${name}`, r);
      // The model, stepped the same way, at the moment measured.
      const m = new CarModel();
      const s = listenerState({ grounded: true, ...st });
      const from = drive ? 1.4 : 1.9;
      for (let t = 0; t < from + 0.25; t += 1 / 60) {
        drive?.(t, s);
        m.step(1 / 60, s, 1);
      }
      const a = Math.floor(from * sr);
      const part = r.channels.map((c) => c.subarray(a, a + Math.floor(0.5 * sr)));
      const st2 = analyse(part, sr);
      let finite = true;
      for (const c of r.channels) for (let i = 0; i < c.length; i++) if (!Number.isFinite(c[i])) finite = false;
      out[name] = {
        lufs: st2.lufs,
        peakDb: st2.peakDb,
        truePeakDb: analyse(r.channels, sr).truePeakDb,
        centroid: st2.centroid,
        modelHz: Math.round(m.engineHz * 10) / 10,
        measuredHz: Math.round(fundamental(r.channels[0], sr, 20, 400, a, Math.floor(0.5 * sr)) * 10) / 10,
        finite,
      };
    }
    // Each layer alone where it sounds: the tyres and the sparks in a purple drift, the roar in a
    // boost, the engine flat out.
    const solos: [string, Partial<AudioListenerState>, CarLayer[]][] = [
      ['solo engine 21 m/s', { speed: 21, throttle: 1 }, ['engine']],
      ['solo roar', { speed: 29, throttle: 1, boost: 1.5 }, ['roar']],
      ['solo tyres light', { speed: 18, throttle: 1, drift: 0.35 }, ['scrub', 'squeal']],
      ['solo tyres full', { speed: 18, throttle: 1, drift: 0.95 }, ['scrub', 'squeal']],
      ['solo sparks blue', { speed: 18, throttle: 1, drift: 0.6, driftLevel: 1 }, ['sparks']],
      ['solo sparks purple', { speed: 18, throttle: 1, drift: 0.6, driftLevel: 3 }, ['sparks']],
    ];
    for (const [name, st, solo] of solos) {
      const r = await renderCar(audio.bank, { seconds: 2.5, state: st, solo, sampleRate: sr });
      renders.set(`car:${name}`, r);
      const part = r.channels.map((c) => c.subarray(Math.floor(1.5 * sr)));
      const a = analyse(part, sr);
      out[name] = { lufs: a.lufs, peakDb: a.peakDb, centroid: a.centroid };
    }
    // Pause, the car's way: loud for a second and a half, then the scene's level drops to 0.
    const loud = { speed: 20, throttle: 1, drift: 0.9, driftLevel: 3 as const, boost: 1.5 };
    const p = await renderCar(audio.bank, { seconds: 3, state: loud, level: (t) => (t < 1.5 ? 1 : 0), sampleRate: sr });
    const before = analyse(p.channels.map((c) => c.subarray(sr, Math.floor(1.5 * sr))), sr);
    const after = analyse(p.channels.map((c) => c.subarray(Math.floor(2.2 * sr))), sr);
    out.pauseLevel = { beforePeakDb: before.peakDb, afterPeakDb: after.peakDb };
    // Pause through the real system: the same session with the car driven hard and with it in the
    // air and idle differ before the pause and not at all a moment into it.
    const session = (driven: boolean): Promise<Render> =>
      renderSession(audio.bank, {
        seconds: 4,
        scene: 'play',
        musicVolume: 0,
        state: driven ? { ...loud, grounded: true, altitude: 0, daylight: -1 } : { speed: 20, grounded: false, altitude: 0, daylight: -1 },
        script: [{ at: 2, scene: 'pause' }],
      });
    const [a1, b1] = [await session(true), await session(false)];
    const diff = (from: number, to: number): number => {
      const d = [0, 1].map((c) => {
        const x = new Float32Array(Math.floor((to - from) * 44100));
        for (let i = 0; i < x.length; i++) x[i] = a1.channels[c][Math.floor(from * 44100) + i] - b1.channels[c][Math.floor(from * 44100) + i];
        return x;
      });
      return analyse(d, 44100).peakDb;
    };
    out.pauseSystem = { playDiffDb: diff(1, 2), pauseDiffDb: diff(2.6, 3.9), worldInPauseDb: analyse(b1.channels.map((c) => c.subarray(2.6 * 44100)), 44100).peakDb };
    return out;
  });
  ctx.hook('driveStats', async (music = true) => {
    const d = driveScript();
    const r = await renderSession(audio.bank, { seconds: d.seconds, scene: 'play', script: d.script, drive: d.drive, musicVolume: music ? undefined : 0, lent: await lent() });
    renders.set(music ? 'car:drive' : 'car:drive-fx', r);
    let finite = true;
    for (const c of r.channels) for (let i = 0; i < c.length; i++) if (!Number.isFinite(c[i])) finite = false;
    return { finite, ...strip(analyseRender(r), true) };
  });
  ctx.hook('wavPrepare', async (kind: 'sfx' | 'music' | 'demo' | 'car', name: string) => {
    await audio.ready;
    let channels: Float32Array[];
    let sr: number;
    if (kind === 'sfx') {
      const bufs = audio.bank.sfx.get(name as SfxId) ?? [];
      sr = bufs[0]?.sampleRate ?? 48000;
      const gap = Math.round(0.35 * sr);
      const total = bufs.reduce((n, b) => n + b.length + gap, 0);
      channels = [new Float32Array(total), new Float32Array(total)];
      let o = 0;
      for (const b of bufs) {
        for (let c = 0; c < 2; c++) channels[c].set(b.getChannelData(Math.min(c, b.numberOfChannels - 1)), o);
        o += b.length + gap;
      }
    } else {
      const key = kind === 'demo' ? 'demo' : `${kind}:${name}`;
      const r = renders.get(key);
      if (!r) throw new Error(`render ${key} first`);
      channels = r.channels;
      sr = r.sampleRate;
    }
    wav = toBase64(encodeWav(channels, sr));
    return { bytes: Math.round((wav.length * 3) / 4), chunks: Math.ceil(wav.length / WAV_CHUNK) };
  });
  ctx.hook('wavChunk', (i: number) => wav.slice(i * WAV_CHUNK, (i + 1) * WAV_CHUNK));
  ctx.hook('updateLoop', (n: number, kind = 'night') => {
    // update() as the game would call it, n times, with a state that moves every call. 'night'
    // keeps birds away so the loop measures update() itself; 'day' lets them in.
    const s = listenerState({ daylight: kind === 'day' ? 0.8 : -0.8, altitude: kind === 'day' ? 5 : 80 });
    const t0 = performance.now();
    for (let i = 0; i < n; i++) {
      s.speed = 20 + 15 * Math.sin(i * 0.01);
      s.swinging = i % 120 < 90;
      s.falling = i % 600 > 500;
      s.flowLevel = (Math.floor(i / 2000) % 4) as 0 | 1 | 2 | 3;
      s.wallProximity = i % 300 < 20 ? 0.8 : 0;
      audio.update(1 / 60, s);
    }
    const ms = performance.now() - t0;
    return { n, ms, usPerCall: (ms * 1000) / n };
  });

  function channelsOf(b: AudioBuffer): Float32Array[] {
    const out: Float32Array[] = [];
    for (let c = 0; c < b.numberOfChannels; c++) out.push(b.getChannelData(c));
    return out;
  }

  function analyseRender(r: Render): Stats {
    return analyse(r.channels, r.sampleRate);
  }

  void audio.ready.then(() => {
    ctx.ready({ bank: audio.bank.stats, sfx: SFX_IDS.length, scene });
  });
}
