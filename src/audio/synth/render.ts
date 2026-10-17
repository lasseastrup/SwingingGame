/**
 * Offline rendering plumbing: finding the OfflineAudioContext (prefixed on old Safari), rendering
 * with either the promise or the event form, and making AudioBuffers where the constructor is
 * missing.
 */

export type OfflineContextClass = new (channels: number, length: number, sampleRate: number) => OfflineAudioContext;

type AudioGlobals = {
  OfflineAudioContext?: OfflineContextClass;
  webkitOfflineAudioContext?: OfflineContextClass;
  AudioBuffer?: typeof AudioBuffer;
};

/** The browser's OfflineAudioContext, or null where there is none (Node, very old browsers). */
export function offlineContextClass(): OfflineContextClass | null {
  const g = globalThis as unknown as AudioGlobals;
  return g.OfflineAudioContext ?? g.webkitOfflineAudioContext ?? null;
}

/** Render an offline context, whichever completion style the browser uses. */
export function renderContext(ctx: OfflineAudioContext): Promise<AudioBuffer> {
  return new Promise<AudioBuffer>((resolve, reject) => {
    let done = false;
    ctx.oncomplete = (e: OfflineAudioCompletionEvent) => {
      if (!done) {
        done = true;
        resolve(e.renderedBuffer);
      }
    };
    try {
      const p = ctx.startRendering() as Promise<AudioBuffer> | undefined;
      if (p && typeof p.then === 'function') {
        p.then(
          (b) => {
            if (!done) {
              done = true;
              resolve(b);
            }
          },
          (e: unknown) => {
            if (!done) {
              done = true;
              reject(e);
            }
          },
        );
      }
    } catch (e) {
      done = true;
      reject(e);
    }
  });
}

/**
 * Wrap channel data in an AudioBuffer. AudioBuffers are not tied to a context, so one made here
 * plays in any context (resampled if its rate differs).
 */
export function makeBuffer(channels: Float32Array[], sampleRate: number, factory: BaseAudioContext | null): AudioBuffer {
  const buf = emptyBuffer(channels.length, channels[0]?.length ?? 1, sampleRate, factory);
  for (let c = 0; c < channels.length; c++) buf.getChannelData(c).set(channels[c]);
  return buf;
}

/** A silent AudioBuffer, from the constructor where there is one, else from `factory`. */
export function emptyBuffer(numberOfChannels: number, length: number, sampleRate: number, factory: BaseAudioContext | null): AudioBuffer {
  const g = globalThis as unknown as AudioGlobals;
  const n = Math.max(1, length);
  if (typeof g.AudioBuffer === 'function') {
    try {
      return new g.AudioBuffer({ length: n, numberOfChannels, sampleRate });
    } catch {
      // Fall through to the factory.
    }
  }
  return factory!.createBuffer(numberOfChannels, n, sampleRate);
}
