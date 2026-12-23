/**
 * The audio workstream's checks, run through the browser harness:
 *
 *   node tools/shoot.mjs audio --script tools/audio/check.mjs --no-shot
 *
 * We cannot listen, so we measure. This script:
 *   1. starts audio in the sandbox and waits for the bank;
 *   2. times start-up synthesis in an isolated page (no WebGL), several runs (min and median);
 *   3. renders every effect variation offline and checks it is non-silent, not too high and within its
 *      length, alone and through the full mix chain; the same for every instrument sample;
 *   4. renders each soundtrack intensity and a scripted gameplay demo through the real system,
 *      measuring loudness (BS.1770), sample and true peaks;
 *   5. writes WAV files of every effect, each intensity and the demo to shots/audio/;
 *   6. samples the heap while update() runs, to check it allocates nothing per frame, and times it;
 *   7. screenshots the sandbox with autoplay running.
 *
 * Environment: AUDIO_WAV=0 skips the WAV files; AUDIO_SECONDS sets the music render length
 * (default 60); AUDIO_BENCH sets the number of start-up timing runs (default 5).
 * Throws (so the harness exits 1) when a check fails; the report's log has the numbers.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../../shots/audio/', import.meta.url));
const WAV = process.env.AUDIO_WAV !== '0';
const SECONDS = Number(process.env.AUDIO_SECONDS ?? 60);
const BENCH_RUNS = Number(process.env.AUDIO_BENCH ?? 5);
/**
 * How high a render of the bank's may peak (dBFS). They are normalised to −1 and then given back the
 * treble that playing them takes away, which may lift a bright one past 0: it is a float, nothing is cut.
 */
const HIGHEST = 2.5;
/** How much of a stem's pitch must lie in the key. A guitar scratched with its strings damped has little pitch to begin with. */
const IN_KEY = { guitars: 0.75 };

export async function run(h) {
  const failures = [];
  const fail = (msg) => {
    failures.push(msg);
    h.log('FAIL', msg);
  };
  const warnings = [];
  h.page.on('console', (m) => {
    if (m.type() === 'warning') warnings.push(m.text());
  });
  mkdirSync(`${OUT}sfx`, { recursive: true });
  mkdirSync(`${OUT}music`, { recursive: true });
  const writeWav = async (kind, name, file) => {
    if (!WAV) return null;
    const { chunks } = await h.sandbox('wavPrepare', kind, name);
    const parts = [];
    for (let i = 0; i < chunks; i++) parts.push(Buffer.from(await h.sandbox('wavChunk', i), 'base64'));
    const path = `${OUT}${file}`;
    writeFileSync(path, Buffer.concat(parts));
    return path;
  };

  // 1. Start.
  const info = await h.sandbox('start');
  h.log('audio', info.state, `${info.sampleRate} Hz`, `base latency ${(info.baseLatency * 1000).toFixed(1)} ms`);
  if (info.state !== 'running') fail(`audio state ${info.state}`);
  const bank = await h.sandbox('bankStats');
  if (bank.error) fail(`bank: ${bank.error}`);
  h.log('bank (in the sandbox page)', `${Math.round(bank.totalMs)} ms wall`, `${Math.round(bank.mainThreadMs)} ms main thread`, `${(bank.bytes / 1e6).toFixed(1)} MB in ${bank.buffers} buffers`);

  // 2. Start-up synthesis, isolated: a page with no renderer, several runs.
  {
    const base = new URL(h.page.url());
    const page = await h.page.context().newPage();
    await page.goto(`${base.origin}/?scene=__none`);
    const runs = await page.evaluate(async (n) => {
      const { SoundBank } = await import('/src/audio/synth/bank.ts');
      const out = [];
      for (let i = 0; i < n; i++) {
        const b = new SoundBank();
        await b.ready;
        const s = b.stats;
        const ready = (name) => {
          let t = s.jsMs;
          for (const x of s.batches) {
            t += x.ms;
            if (x.name === name) return t;
          }
          return t;
        };
        out.push({ total: s.totalMs, main: s.mainThreadMs, js: s.jsMs, build: s.buildMs, slice: s.sliceMs, lines: ready('lines'), feet: ready('feet'), error: s.error });
      }
      return out;
    }, BENCH_RUNS);
    await page.close();
    const pick = (k) => runs.map((r) => r[k]).sort((a, b) => a - b);
    const med = (a) => a[Math.floor(a.length / 2)];
    const total = pick('total');
    const main = pick('main');
    h.log(
      'start-up synthesis (isolated page)',
      `wall min ${Math.round(total[0])} ms, median ${Math.round(med(total))} ms`,
      `main thread min ${Math.round(main[0])} ms, median ${Math.round(med(main))} ms`,
      `(js ${Math.round(pick('js')[0])}, graph building ${Math.round(pick('build')[0])}, slicing ${Math.round(pick('slice')[0])})`,
      `UI+lines ready by ${Math.round(pick('lines')[0])} ms, feet by ${Math.round(pick('feet')[0])} ms`,
    );
    h.log('start-up runs', runs.map((r) => Math.round(r.total)).join(', '));
    for (const r of runs) if (r.error) fail(`bench bank: ${r.error}`);
    if (total[0] > 1500) fail(`start-up synthesis ${Math.round(total[0])} ms (min of ${runs.length}) > 1500 ms`);
  }

  // 3. Every effect, alone and in the mix.
  const fx = await h.sandbox('effectStats');
  const rows = [];
  for (const e of fx) {
    if (e.variants === 0) {
      fail(`${e.id}: not rendered`);
      continue;
    }
    for (const [i, s] of e.raw.entries()) {
      const tag = `${e.id}[${i}]`;
      // Variations are normalised as a family, so a quieter one may sit a few dB under −1.
      if (s.peakDb < -6) fail(`${tag}: peak ${s.peakDb} dBFS (normalised renders should peak near −1)`);
      if (s.peakDb > HIGHEST) fail(`${tag}: peak ${s.peakDb} dBFS`);
      if (s.duration < s.length * 0.25) fail(`${tag}: active ${s.duration} s of ${s.length} s`);
      if (s.tailDb > -30) fail(`${tag}: does not die away within its length (last 10 ms at ${s.tailDb} dB)`);
      if (Math.abs(s.dcOffset) > 0.01) fail(`${tag}: DC offset ${s.dcOffset}`);
    }
    const r = e.raw[0];
    const m = e.mix;
    if (m.peakDb > -1) fail(`${e.id}: peaks at ${m.peakDb} dBFS through the mix`);
    if (m.truePeakDb > -0.5) fail(`${e.id}: true peak ${m.truePeakDb} dBTP through the mix`);
    if (m.peakDb < -45) fail(`${e.id}: nearly silent through the mix (${m.peakDb} dBFS)`);
    rows.push(
      `${e.id.padEnd(14)} ×${e.variants}  len ${r.length.toFixed(2)}s active ${r.duration.toFixed(2)}s  attack ${(r.attack * 1000).toFixed(0).padStart(3)}ms decay20 ${(r.decay20 * 1000).toFixed(0).padStart(4)}ms  centroid ${String(r.centroid).padStart(5)}Hz  | mix: peak ${m.peakDb.toFixed(1).padStart(6)} dBFS  TP ${m.truePeakDb.toFixed(1).padStart(6)}  max momentary ${m.momentaryMax.toFixed(1).padStart(6)} LUFS`,
    );
  }
  h.log('effects (raw render | through the full mix at default settings)\n' + rows.join('\n'));

  const notes = await h.sandbox('noteStats');
  const noteRows = [];
  for (const [fam, list] of Object.entries(notes)) {
    const arr = Array.isArray(list) ? list : [list];
    if (!arr.length) {
      fail(`${fam}: nothing rendered`);
      continue;
    }
    let worstTail = -Infinity;
    for (const s of arr) {
      if (s.peakDb > HIGHEST) fail(`${fam}${s.midi !== undefined ? `:${s.midi}` : ''}: peak ${s.peakDb} dBFS`);
      if (s.peakDb < -12) fail(`${fam}${s.midi !== undefined ? `:${s.midi}` : ''}: peak ${s.peakDb}`);
      worstTail = Math.max(worstTail, s.tailDb);
    }
    const loops = ['windL', 'cityHum', 'traffic', 'crickets'];
    if (!loops.includes(fam) && worstTail > -24) fail(`${fam}: a sample does not die away (tail ${worstTail} dB)`);
    const c = arr.map((s) => s.centroid).sort((a, b) => a - b);
    noteRows.push(`${fam.padEnd(12)} ${String(arr.length).padStart(2)} samples  len ${arr[0].length.toFixed(2)}s  centroid ${c[0]}–${c[c.length - 1]} Hz  worst tail ${worstTail.toFixed(0)} dB`);
  }
  h.log('instrument samples and beds\n' + noteRows.join('\n'));

  // The balance between events: measured loudest 100 ms through the mix, in the order a player
  // should hear them, quietest first. Each class must not be louder than the next.
  {
    const short = Object.fromEntries(fx.map((e) => [e.id, e.mix.shortMax]));
    const mean = (ids) => ids.reduce((a, id) => a + short[id], 0) / ids.length;
    const ladder = [
      ['feet', mean(['stepGround', 'stepRoof', 'stepTerrain', 'stepWall', 'stepWood'])],
      ['release snap', short.release],
      ['line fired', short.thwip],
      ['hard landing', short.landHeavy],
      ['slingshot launch', short.slingLaunch],
    ];
    const ui = mean(['uiTap', 'uiOpen', 'uiClose', 'uiBack', 'uiToggle']);
    h.log('balance (loudest 100 ms, LUFS): ' + ladder.map(([n, v]) => `${n} ${v.toFixed(1)}`).join(' ≤ ') + `; UI (menus) ${ui.toFixed(1)}`);
    for (let i = 1; i < ladder.length; i++) {
      if (ladder[i][1] < ladder[i - 1][1] - 1) fail(`balance: ${ladder[i][0]} (${ladder[i][1].toFixed(1)}) is quieter than ${ladder[i - 1][0]} (${ladder[i - 1][1].toFixed(1)})`);
    }
    if (ui < -32 || ui > -18) fail(`balance: UI at ${ui.toFixed(1)} LUFS`);
    const cues = await h.sandbox('cueStats');
    h.log(
      'musical cues through the system: ' +
        Object.entries(cues)
          .map(([n, c]) => `${n}: short ${c.shortMax} LUFS, peak ${c.peakDb} dBFS, ${c.duration}s`)
          .join('; '),
    );
    for (const [n, c] of Object.entries(cues)) {
      if (c.peakDb < -45) fail(`cue ${n} is silent`);
      if (c.truePeakDb > -1) fail(`cue ${n} true peak ${c.truePeakDb}`);
    }
  }

  // Each stem of the soundtrack on its own: its level, and how much of its pitch lies in the key.
  {
    const stems = await h.sandbox('stemStats', 16, 'play');
    h.log(
      'stems at flow level 3 (solo, LUFS; share of tonal energy on D major pitch classes): ' +
        Object.entries(stems)
          .map(([n, st]) => `${n} ${st.lufs}${st.inKey === null ? '' : ` (${(st.inKey * 100).toFixed(0)}% in key)`}`)
          .join(', '),
    );
    for (const [n, st] of Object.entries(stems)) {
      if (st.inKey !== null && st.inKey < (IN_KEY[n] ?? 0.9)) fail(`stem ${n}: only ${(st.inKey * 100).toFixed(0)}% of its tonal energy in key`);
      if (!(st.lufs > -45)) fail(`stem ${n} is silent`);
    }
  }

  // 4. The soundtrack at each intensity, and the gameplay demo, through the real system.
  const presets = await h.sandbox('presets');
  const musicRows = [];
  for (const p of presets) {
    const s = await h.sandbox('musicStats', p, SECONDS);
    musicRows.push(
      `${p.padEnd(10)} ${s.lufs.toFixed(1).padStart(6)} LUFS  momentary max ${s.momentaryMax.toFixed(1).padStart(6)}  peak ${s.peakDb.toFixed(1).padStart(5)} dBFS  TP ${s.truePeakDb.toFixed(1).padStart(5)}  centroid ${String(s.centroid).padStart(4)} Hz  in key ${(s.inKey * 100).toFixed(0)}%  (rendered ${SECONDS}s in ${s.renderMs} ms)`,
    );
    if (s.inKey < 0.8) fail(`music ${p}: only ${(s.inKey * 100).toFixed(0)}% of its tonal energy in key`);
    if (s.clipped > 0) fail(`music ${p}: ${s.clipped} clipped samples`);
    if (s.truePeakDb > -1) fail(`music ${p}: true peak ${s.truePeakDb} dBTP > −1`);
    if (s.lufs < -40) fail(`music ${p}: nearly silent (${s.lufs} LUFS)`);
    const path = await writeWav('music', p, `music/${p}.wav`);
    if (path) h.log('wrote', path);
  }
  h.log(`soundtrack, music only, default music volume (0.8)\n` + musicRows.join('\n'));
  const demo = await h.sandbox('demoStats', 38);
  h.log(
    'demo session (music, wind, ambience, effects)',
    `${demo.lufs} LUFS, momentary max ${demo.momentaryMax}, peak ${demo.peakDb} dBFS, true peak ${demo.truePeakDb} dBTP, clipped ${demo.clipped}`,
  );
  if (demo.clipped > 0 || demo.truePeakDb > -1) fail(`demo peaks at ${demo.truePeakDb} dBTP / ${demo.clipped} clipped`);
  const demoPath = await writeWav('demo', '', 'demo.wav');
  if (demoPath) h.log('wrote', demoPath);

  // 5. Every effect as a WAV (variations one after another).
  if (WAV) {
    for (const e of fx) await writeWav('sfx', e.id, `sfx/${e.id}.wav`);
    h.log('wrote', `${fx.length} effect WAVs to ${OUT}sfx/`);
  }

  // 6. update(): no allocation per frame, and its cost.
  {
    await h.sandbox('setScene', 'play');
    await h.sandbox('updateLoop', 3000, 'night');
    const cdp = await h.page.context().newCDPSession(h.page);
    await cdp.send('HeapProfiler.enable');
    await cdp.send('HeapProfiler.collectGarbage');
    await cdp.send('HeapProfiler.startSampling', { samplingInterval: 128 });
    const loop = await h.sandbox('updateLoop', 60000, 'night');
    const { profile } = await cdp.send('HeapProfiler.stopSampling');
    // Sum what was allocated under update() and attribute it to functions.
    let underUpdate = 0;
    const byFn = new Map();
    const walk = (node, inUpdate) => {
      const fn = node.callFrame.functionName;
      const inside = inUpdate || (fn === 'update' && node.callFrame.url.includes('/src/audio/'));
      if (inside && node.selfSize) {
        underUpdate += node.selfSize;
        const key = `${fn || '(anonymous)'} ${node.callFrame.url.split('/').slice(-1)[0]}:${node.callFrame.lineNumber + 1}`;
        byFn.set(key, (byFn.get(key) ?? 0) + node.selfSize);
      }
      for (const c of node.children) walk(c, inside);
    };
    walk(profile.head, false);
    const top = [...byFn.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
    h.log(
      'update()',
      `${loop.n} calls in ${loop.ms.toFixed(1)} ms (${loop.usPerCall.toFixed(2)} µs each)`,
      `sampled allocation under update(): ${underUpdate} bytes (${(underUpdate / loop.n).toFixed(2)} bytes per call)`,
      top.length ? `top: ${top.map(([k, v]) => `${k} ${v}B`).join('; ')}` : '',
    );
    // A few hundred bytes over 60 000 calls is the sampler's noise floor (and the odd
    // AudioParam event list growing inside the engine); anything per frame would be megabytes.
    if (underUpdate / loop.n > 2) fail(`update() allocates ${(underUpdate / loop.n).toFixed(1)} bytes per call`);
    await cdp.detach();
  }

  // 7. The bench with autoplay running, for the screenshot.
  await h.sandbox('setScene', 'play');
  await h.page.click('text=autoplay');
  await h.wait(5000);
  const live = await h.sandbox('info');
  h.log('live', live.state, live.style, live.chord, `bar ${live.bar}`, `energy ${live.energy}`, `voices ${live.voices}`, JSON.stringify(live.layers));
  await h.shot('audio-bench');
  if (warnings.length) h.log('console warnings:', warnings.slice(0, 5).join(' | '));
  if (failures.length) throw new Error(`${failures.length} audio check(s) failed:\n- ${failures.join('\n- ')}`);
  h.log('all audio checks passed');
}
