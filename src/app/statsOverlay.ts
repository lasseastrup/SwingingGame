/**
 * `?stats=1`: a small read-out over the game for testing on a phone (PLAN M5, M6's device checklist).
 * Twice a second it shows, in plain text the owner can read off the screen and send back:
 *
 *   FPS 60 · 60 Hz · worst 18 ms   frames a second, the display's refresh (as measured), and the
 *                                   longest frame-to-frame time since the last read-out
 *   CPU 4.2 ms avg · 6.8 p95        the shell's own time per frame over the last second
 *   MAIN 96 draws (131 all) · 512k tris   the main pass; "all" counts the shadow and post passes too
 *   TIER medium auto · PR 1.50 (1.00–1.50)   tier, Auto or fixed, pixel ratio and Auto's range
 *   AUTO from high · PR ↓2 ↑1 · min 1.25 · tier ↓1   only on Auto, once it has done something
 *   LOAD menu 2.6 s · play 5.9 s · shaders async   for 10 s after the city is playable (s since
 *                                   navigation); "async" when the browser compiles shaders in the
 *                                   background (KHR_parallel_shader_compile), else "sync"
 *   VIEW 874×402 · canvas 874×402 · DPR 3   the game's box, the canvas's box (CSS px) and the
 *                                   device pixel ratio, then
 *   WIN 874×402 · VV 874×402 +0,0 · SAFE 62,0,62,21   the window's inner size, the visual
 *                                   viewport's size and offset, and the safe-area insets (l,t,r,b):
 *                                   what the browser says the screen is, when the view looks wrong
 *
 * It reads counters the shell keeps anyway (`GameApp.recentFrameMs`, `lastFrame`, `frameCount`,
 * `takeLongestFrame()`), so it costs nothing per frame; without the option this module is never
 * loaded.
 */
import type { GameApp } from './GameApp';

const PERIOD_MS = 500;
/** How long the load times stay up after the city is playable (ms). */
const LOAD_SHOWN_MS = 10_000;

export function startStatsOverlay(app: GameApp, container: HTMLElement): () => void {
  const el = document.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  el.dataset.stats = '';
  // Top left, under the HUD's pause button and inside the safe area: the top bar's middle holds the
  // mode's chips and the arrow, its right the speed panel, the bottom corners the hand indicators.
  Object.assign(el.style, {
    position: 'absolute',
    top: 'calc(env(safe-area-inset-top, 0px) + 58px)',
    left: 'calc(env(safe-area-inset-left, 0px) + 12px)',
    zIndex: '50',
    pointerEvents: 'none',
    userSelect: 'none',
    whiteSpace: 'pre',
    font: '600 11px/1.35 ui-monospace, SFMono-Regular, Menlo, monospace',
    color: '#e8f4ff',
    background: 'rgba(8, 12, 24, 0.62)',
    padding: '4px 7px',
    borderRadius: '6px',
    contain: 'layout paint',
  } satisfies Partial<CSSStyleDeclaration>);
  container.appendChild(el);
  // The safe-area insets as the page sees them: a box padded by them, measured.
  const probe = document.createElement('div');
  Object.assign(probe.style, {
    position: 'absolute',
    visibility: 'hidden',
    pointerEvents: 'none',
    paddingLeft: 'env(safe-area-inset-left, 0px)',
    paddingTop: 'env(safe-area-inset-top, 0px)',
    paddingRight: 'env(safe-area-inset-right, 0px)',
    paddingBottom: 'env(safe-area-inset-bottom, 0px)',
  } satisfies Partial<CSSStyleDeclaration>);
  container.appendChild(probe);

  const shaders = app.renderer.extensions.has('KHR_parallel_shader_compile') ? 'async' : 'sync';
  let lastFrames = app.frameCount;
  let lastTime = performance.now();
  const sample: number[] = [];
  const tick = () => {
    const now = performance.now();
    const frames = app.frameCount - lastFrames;
    const fps = (frames * 1000) / Math.max(1, now - lastTime);
    lastFrames = app.frameCount;
    lastTime = now;
    // The frames of about the last second: the newest ones of the shell's list.
    const recent = app.recentFrameMs;
    const n = Math.min(recent.length, Math.max(1, Math.round(fps)));
    sample.length = 0;
    for (let i = recent.length - n; i < recent.length; i++) sample.push(recent[i]);
    sample.sort((a, b) => a - b);
    const mean = sample.reduce((s, x) => s + x, 0) / Math.max(1, sample.length);
    const p95 = sample[Math.min(sample.length - 1, Math.floor(sample.length * 0.95))] ?? 0;
    const f = app.lastFrame;
    const q = app.quality;
    const range = q.range;
    const pr = app.renderer.getPixelRatio();
    const lines = [
      `FPS ${fps.toFixed(0)} · ${(1 / app.refreshInterval).toFixed(0)} Hz · worst ${app.takeLongestFrame().toFixed(0)} ms`,
      `CPU ${mean.toFixed(1)} ms avg · ${p95.toFixed(1)} p95`,
      `MAIN ${f.mainCalls} draws (${f.calls} all) · ${(f.mainTriangles / 1000).toFixed(0)}k tris`,
      `TIER ${q.quality.tier} ${q.adaptive ? 'auto' : 'fixed'} · PR ${pr.toFixed(2)}${q.adaptive ? ` (${range.min.toFixed(2)}–${range.max.toFixed(2)})` : ''}`,
    ];
    const a = q.auto;
    if (q.adaptive && (a.down || a.up || a.tierDrops)) {
      lines.push(`AUTO from ${a.startTier} · PR ↓${a.down} ↑${a.up} · min ${a.minPixelRatio.toFixed(2)} · tier ↓${a.tierDrops}`);
    }
    const load = app.loadTimes;
    if (load.playableAt !== null && now - load.playableAt < LOAD_SHOWN_MS) {
      lines.push(`LOAD menu ${((load.menuAt ?? 0) / 1000).toFixed(1)} s · play ${(load.playableAt / 1000).toFixed(1)} s · shaders ${shaders}`);
    } else if (load.playableAt === null && load.menuAt !== null) {
      lines.push(`LOAD menu ${(load.menuAt / 1000).toFixed(1)} s · city loading`);
    }
    const canvas = app.renderer.domElement;
    const vv = window.visualViewport;
    const ps = getComputedStyle(probe);
    const inset = [ps.paddingLeft, ps.paddingTop, ps.paddingRight, ps.paddingBottom].map((v) => Math.round(parseFloat(v) || 0)).join(',');
    lines.push(`VIEW ${container.clientWidth}×${container.clientHeight} · canvas ${canvas.clientWidth}×${canvas.clientHeight} · DPR ${window.devicePixelRatio}`);
    lines.push(`WIN ${window.innerWidth}×${window.innerHeight} · VV ${vv ? `${Math.round(vv.width)}×${Math.round(vv.height)} +${Math.round(vv.offsetLeft)},${Math.round(vv.offsetTop)}` : 'none'} · SAFE ${inset}`);
    el.textContent = lines.join('\n');
  };
  tick();
  const timer = setInterval(tick, PERIOD_MS);
  return () => {
    clearInterval(timer);
    el.remove();
    probe.remove();
  };
}
