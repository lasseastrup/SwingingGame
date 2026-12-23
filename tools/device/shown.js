/**
 * What the player gets to see, frame by frame, for `tools/shoot.mjs --init`: a black frame lasts a sixtieth
 * of a second, and no screenshot was ever taken of one.
 *
 *   window.__shown.frames   every frame the canvas was left with when the browser came to take it: when (ms),
 *                           its size, and its light in 48 by 27 places (0 to 255)
 *   window.__shown.faults   what could show as a flash whatever the picture is: the canvas given a size, cleared
 *                           or drawn to outside the frame's own callbacks (the browser takes what is there at
 *                           the end of them), or left without a picture at the end of one
 *   window.__shown.odd()    the frames that are darker or lighter than those round them, for up to three in a row
 *
 * It asks the canvas for its picture at the end of every frame that touched it, as the browser does: after the
 * callbacks of requestAnimationFrame, and after those of every ResizeObserver, which come later still.
 * `tools/scripts/flash.mjs` plays the game with it.
 */
(() => {
  const WIDE = 48, HIGH = 27;
  const shown = (window.__shown = { frames: [], faults: [], note: '', odd });
  const small = document.createElement('canvas');
  small.width = WIDE;
  small.height = HIGH;
  const ink = small.getContext('2d', { willReadFrequently: true, alpha: false });
  const canvas = new WeakMap();
  /** What is known of a canvas with WebGL: which framebuffer is drawn into, and what became of its picture. */
  const of = (gl) => canvas.get(gl) ?? (canvas.set(gl, { into: null, picture: 'none', touched: false }), canvas.get(gl));
  const byElement = new WeakMap();
  let inFrame = 0;
  const where = () => (new Error().stack ?? '').split('\n').slice(3, 8).map((l) => l.trim().replace(/^at /, '').replace(/\(?https?:\/\/[^/]+/, '(').replace(/\?[^:)]*/, '')).join(' < ');
  const fault = (what) => {
    const at = where(), last = shown.faults.find((f) => f.what === what && f.at === at);
    if (last) last.times++;
    else if (shown.faults.length < 60) shown.faults.push({ what, at, times: 1, first: Math.round(performance.now()), during: shown.note });
  };
  const onPage = (el) => el instanceof HTMLCanvasElement && el.isConnected;

  const gl2 = WebGL2RenderingContext.prototype;
  const { bindFramebuffer, clear, blitFramebuffer } = gl2;
  gl2.bindFramebuffer = function (target, fb) {
    if (target !== 0x8ca8) of(this).into = fb; // (READ_FRAMEBUFFER is only read.)
    return bindFramebuffer.call(this, target, fb);
  };
  const touch = (gl, how) => {
    const c = of(gl);
    if (c.into !== null || !onPage(gl.canvas)) return;
    c.touched = true;
    if (how === 'cleared') c.picture = 'cleared';
    else c.picture = 'drawn';
    if (!inFrame) fault(`the canvas is ${how} outside a frame`);
  };
  gl2.clear = function (mask) {
    if (mask & 0x4000) touch(this, 'cleared');
    return clear.call(this, mask);
  };
  gl2.blitFramebuffer = function (...a) {
    touch(this, 'drawn to');
    return blitFramebuffer.apply(this, a);
  };
  for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) {
    const was = gl2[name];
    gl2[name] = function (...a) {
      touch(this, 'drawn to');
      return was.apply(this, a);
    };
  }
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
    const gl = getContext.call(this, kind, ...rest);
    if (gl instanceof WebGL2RenderingContext) byElement.set(this, gl);
    return gl;
  };
  for (const side of ['width', 'height']) {
    const own = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, side);
    Object.defineProperty(HTMLCanvasElement.prototype, side, {
      ...own,
      set(v) {
        const gl = byElement.get(this);
        if (gl && onPage(this)) {
          const c = of(gl);
          // (Before the frame's callbacks it does no harm: whoever draws next draws the whole of it.)
          if (inFrame && c.touched && c.picture === 'drawn') fault('the canvas is given a size after it was drawn');
          c.picture = 'wiped';
          c.touched = true;
        }
        own.set.call(this, v);
      },
    });
  }

  /** At the end of a callback: the picture as the browser would take it. */
  const look = () => {
    const el = [...document.querySelectorAll('canvas')].find((c) => byElement.has(c));
    if (!el) return;
    const c = of(byElement.get(el));
    if (!c.touched) return;
    c.touched = false;
    // (Before the first picture there is none to lose.)
    if (c.picture !== 'drawn' && shown.frames.length) fault(`a frame ends with the canvas ${c.picture}`);
    ink.fillRect(0, 0, WIDE, HIGH);
    ink.drawImage(el, 0, 0, WIDE, HIGH);
    const px = ink.getImageData(0, 0, WIDE, HIGH).data;
    const light = new Uint8Array(WIDE * HIGH);
    for (let i = 0; i < light.length; i++) light[i] = Math.round(0.3 * px[i * 4] + 0.59 * px[i * 4 + 1] + 0.11 * px[i * 4 + 2]);
    shown.frames.push({ at: Math.round(performance.now()), size: `${el.width}x${el.height}`, light, note: shown.note });
  };
  const watched = (f) =>
    function (...a) {
      inFrame++;
      try {
        return f.apply(this, a);
      } finally {
        look();
        inFrame--;
      }
    };
  const raf = window.requestAnimationFrame;
  window.requestAnimationFrame = (f) => raf.call(window, watched(f));
  window.ResizeObserver = class extends window.ResizeObserver {
    constructor(f) {
      super(watched(f));
    }
  };

  /**
   * Frames that do not belong: in at least `share` of the picture, far darker (or lighter) than both the last
   * one before and the first one after, for one to three frames. (A cut changes the picture and leaves it changed.)
   */
  function odd(share = 0.02) {
    const f = shown.frames, found = [];
    for (let i = 1; i < f.length - 1; i++) {
      for (let n = 1; n <= 3 && i + n < f.length; n++) {
        const a = f[i - 1].light, b = f[i + n].light;
        let dark = 0, lit = 0;
        for (let k = 0; k < a.length; k++) {
          let most = 0, least = 255;
          for (let j = i; j < i + n; j++) {
            most = Math.max(most, f[j].light[k]);
            least = Math.min(least, f[j].light[k]);
          }
          if (most < 0.45 * Math.min(a[k], b[k]) - 6) dark++;
          if (least > 1.6 * Math.max(a[k], b[k]) + 45) lit++;
        }
        const much = Math.max(dark, lit) / a.length;
        if (much < share) continue;
        const mean = (g) => Math.round(g.light.reduce((s, v) => s + v, 0) / g.light.length);
        found.push({ frame: i, frames: n, at: f[i].at, size: f[i].size, note: f[i].note, what: dark > lit ? 'darker' : 'lighter', share: +much.toFixed(3), light: [i - 1, ...Array.from({ length: n }, (_, j) => i + j), i + n].map((j) => mean(f[j])) });
        i += n - 1;
        break;
      }
    }
    return found;
  }
})();
