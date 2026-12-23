/**
 * The film camera's clock, put into the page before anything else runs (`tools/film.mjs`). Until
 * `__film.start()` the page lives in real time. From then on time only passes when `__film.step(ms)`
 * says so, for everything that can tell the time: `performance.now`, `Date.now`, timers, animation
 * frames, and every CSS transition, CSS animation and `element.animate` on the page. A frame may then
 * take ten seconds to draw, and nobody in the picture knows.
 */
(() => {
  const real = {
    now: performance.now.bind(performance),
    date: Date.now.bind(Date),
    raf: window.requestAnimationFrame.bind(window),
    caf: window.cancelAnimationFrame.bind(window),
    set: window.setTimeout.bind(window),
    clear: window.clearTimeout.bind(window),
  };
  let film = false;
  let t = 0;
  let dateOffset = 0;
  let ids = 1;
  /** Timers and frames by our own numbers; what the browser fires for them is ignored once filming. */
  const timers = new Map();
  let frames = new Map();

  const now = () => (film ? t : real.now());
  performance.now = now;
  Date.now = () => (film ? Math.floor(dateOffset + t) : real.date());

  const later = (fn, ms, args, every) => {
    const id = ids++;
    const wait = Math.max(0, Number(ms) || 0);
    const timer = { id, fn, args, every: every ? Math.max(1, wait) : 0, due: now() + wait, handle: 0 };
    timers.set(id, timer);
    if (!film) arm(timer);
    return id;
  };
  const arm = (timer) => {
    timer.handle = real.set(() => {
      // The camera has started rolling meanwhile: the film's own clock will see to it.
      if (film || !timers.has(timer.id)) return;
      fire(timer);
      if (timers.has(timer.id)) arm(timer);
    }, Math.max(0, timer.due - now()));
  };
  const fire = (timer) => {
    if (timer.every) timer.due += timer.every;
    else timers.delete(timer.id);
    if (typeof timer.fn === 'function') timer.fn(...timer.args);
  };
  window.setTimeout = (fn, ms, ...args) => later(fn, ms, args, false);
  window.setInterval = (fn, ms, ...args) => later(fn, ms, args, true);
  window.clearTimeout = window.clearInterval = (id) => {
    const timer = timers.get(id);
    if (!timer) return;
    timers.delete(id);
    real.clear(timer.handle);
  };

  window.requestAnimationFrame = (fn) => {
    const id = ids++;
    frames.set(id, fn);
    if (!film) {
      real.raf((time) => {
        if (film || !frames.has(id)) return;
        frames.delete(id);
        fn(time);
      });
    }
    return id;
  };
  window.cancelAnimationFrame = (id) => void frames.delete(id);

  /** Animations under the film's clock: when each began. */
  const rolling = new WeakMap();
  const animate = () => {
    for (const a of document.getAnimations()) {
      // One that keeps its last pose stays in this list after its end: it has been told once, which is enough.
      if (a.playState === 'finished') continue;
      let from = rolling.get(a);
      if (from === undefined) {
        // It has only just been made (or ran before the camera did): wherever it is, that is now.
        const at = Number(a.currentTime ?? 0);
        a.pause();
        from = t - at / (a.playbackRate || 1);
        rolling.set(a, from);
      }
      const at = (t - from) * (a.playbackRate || 1);
      const end = Number(a.effect?.getComputedTiming().endTime ?? 0);
      // Thirty frames of a thirtieth are a rounding error short of a second, and the browser takes one that is
      // so nearly over off its list: nobody would ever tell it that it has finished.
      if (at >= end - 0.01 && Number.isFinite(end)) {
        rolling.delete(a);
        try {
          a.finish();
        } catch {
          a.cancel();
        }
      } else a.currentTime = at;
    }
  };

  window.__film = {
    get now() {
      return now();
    },
    /** From here on the page stands still between steps. */
    start() {
      if (film) return;
      t = real.now();
      dateOffset = real.date() - t;
      film = true;
      animate();
    },
    /** One frame later. */
    async step(ms) {
      const to = t + ms;
      for (let guard = 0; guard < 10_000; guard++) {
        let next = null;
        for (const timer of timers.values()) if (timer.due <= to && (!next || timer.due < next.due)) next = timer;
        if (!next) break;
        t = Math.max(t, next.due);
        try {
          fire(next);
        } catch (e) {
          console.error(e);
        }
        await null;
      }
      t = to;
      const queue = frames;
      frames = new Map();
      for (const fn of queue.values()) {
        try {
          fn(t);
        } catch (e) {
          console.error(e);
        }
      }
      // What was promised is kept before the picture is taken.
      for (let i = 0; i < 4; i++) await null;
      animate();
      return t;
    },
  };
})();
