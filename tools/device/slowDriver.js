/**
 * A graphics driver that takes its time, for `tools/shoot.mjs --init`. The harness's own has a program ready
 * almost before it was asked for one, and so nobody notices who does not wait for it. On a PC with Windows it is
 * translated for Direct3D and compiled by Microsoft's compiler, which takes a second or more over a long one, and
 * whoever wants something of it meanwhile stands there until it is done: the page, and with it all that the
 * browser wants of the graphics card.
 *
 * Here every program is finished `&driver=400` milliseconds after it was linked, and not before. Whoever draws
 * with one that is not, or asks anything of it but whether it is, gets what they want (it has long been
 * finished in fact), and is told on: an error on the console with the program's name, who it was, and what
 * the game was doing. `window.__slowDriver` has them all, and the programs with when they came.
 *
 *   node tools/shoot.mjs game --init tools/device/slowDriver.js --query 'quality=low&driver=600' --script tools/scripts/story.mjs
 *
 * And `&refuse=particles,moon` (names of materials) are programs it will not have, in the way of a browser on Windows:
 * they are linked, only their log says what Microsoft's compiler said, and the first draw with one takes the picture
 * away. A second later there is a graphics card again; whether the game gets to it is `tools/scripts/lost.mjs`'s to say.
 *
 * What it is for: a program compiled at its first draw is a hitch on a phone. On such a PC it can be the end of
 * the picture (docs/DESIGN.md §15.7, §15.8).
 */
(() => {
  const P = WebGL2RenderingContext.prototype;
  const ms = Number(new URLSearchParams(location.search).get('driver') ?? 400);
  // (The harness's browser cannot make programs in the background, or does not say so. This one can.)
  const PARALLEL = 'KHR_parallel_shader_compile';
  const COMPLETION_STATUS = 0x91b1;
  const refuse = new Set((new URLSearchParams(location.search).get('refuse') ?? '').split(',').filter(Boolean));
  const all = (window.__slowDriver = { ms, programs: [], waits: [], refused: [] });
  const made = new WeakMap();
  const source = new WeakMap();
  const state = () => {
    const s = window.__sandbox;
    const app = s?.app;
    return [app?.state ?? 'before the start', s?.playable ? '' : 'before it is playable', app?.studio?.current ?? '', app?.story?.mission?.id ?? ''].filter(Boolean).join(', ');
  };
  const wrap = (name, before, after) => {
    const own = P[name];
    P[name] = function (...a) {
      const answer = before?.(a);
      if (answer !== undefined) return answer;
      const r = own.apply(this, a);
      after?.(a, r);
      return r;
    };
  };
  const early = (p, call) => {
    const m = p && made.get(p);
    if (!m || m.told || performance.now() - m.at >= ms) return;
    m.told = true;
    const from = new Error().stack.split('\n').slice(3).map((l) => /at (?:Object\.|_?this\.)?(\S+)/.exec(l)?.[1]).filter((f) => f && !f.startsWith('http') && !/^WebGL/.test(f)).slice(0, 7);
    const wait = { name: m.name, after: Math.round(performance.now() - m.at), call, during: state(), from };
    all.waits.push(wait);
    console.error(`the driver was not finished with ${wait.name} (${wait.after} of ${ms} ms): ${call}, ${wait.during}; ${from.join(' < ')}`);
  };
  wrap('shaderSource', ([s, text]) => void source.set(s, text));
  wrap('attachShader', ([p, s]) => {
    // (What nobody has given a name goes by its kind.)
    const name = /#define SHADER_NAME (\S+)/.exec(source.get(s) ?? '')?.[1] ?? /#define SHADER_TYPE (\S+)/.exec(source.get(s) ?? '')?.[1];
    const m = made.get(p) ?? { name: '', at: Infinity, told: false };
    if (name) m.name = name;
    made.set(p, m);
  });
  wrap('linkProgram', null, ([p]) => {
    const m = made.get(p) ?? { name: '', told: false };
    m.at = performance.now();
    made.set(p, m);
    all.programs.push({ name: m.name, at: Math.round(m.at), during: state() });
  });
  wrap('getProgramParameter', ([p, what]) => {
    if (what !== COMPLETION_STATUS) return early(p, 'asked about its link');
    return !made.has(p) || performance.now() - made.get(p).at >= ms;
  });
  wrap('getExtension', ([name]) => (name === PARALLEL ? { COMPLETION_STATUS_KHR: COMPLETION_STATUS } : undefined));
  const own = P.getSupportedExtensions;
  P.getSupportedExtensions = function () {
    return [...new Set([...(own.call(this) ?? []), PARALLEL])];
  };
  // What a refusal looks like in Chrome 159: once for each way in which the compiler was asked.
  const WAYS = ['default', 'skip validation', 'skip optimization'];
  const words = WAYS.map((way, i) => `(236,12-121): error X4532: cannot map expression to vs_5_0 instruction set\n\nWarning: D3D shader compilation failed with ${way} flags. (vs_5_0)\n${WAYS[i + 1] ? ` Retrying with ${WAYS[i + 1]}\n` : ''}`).join('');
  wrap('getProgramInfoLog', ([p]) => (refuse.has(made.get(p)?.name) ? words : undefined));
  const drawn = new WeakMap();
  wrap('useProgram', ([p]) => void drawn.set(document, p));
  for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) {
    const draw = P[name];
    P[name] = function (...a) {
      const m = made.get(drawn.get(document));
      if (!m || !refuse.has(m.name)) return draw.apply(this, a);
      if (this.isContextLost()) return;
      all.refused.push({ name: m.name, at: Math.round(performance.now()), during: state() });
      console.error(`the picture is gone: drew with ${m.name}, which the driver had turned down (${state()})`);
      const card = this.getExtension('WEBGL_lose_context');
      card.loseContext();
      setTimeout(() => card.restoreContext(), 1000);
    };
  }
  for (const name of ['getProgramInfoLog', 'getActiveUniform', 'getActiveAttrib', 'getUniformLocation', 'getAttribLocation']) wrap(name, ([p]) => early(p, name));
  wrap('useProgram', ([p]) => early(p, 'drew with it'));
})();
