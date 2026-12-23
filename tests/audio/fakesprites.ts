/** The workshop's packs without their MP3s: a server and a decoder that make up audio which says where it is. */
import { Rack } from '../../src/audio/score/rack';
import { SPRITES, SpriteBank } from '../../src/audio/sprites';
import type { OfflineContextClass } from '../../src/audio/synth/render';
import { FakeBuffer } from './fakeaudio';

/** A pack as a decoder that keeps `extra` samples of run-in would hand it over: a click, then a ramp of known values. */
function decoder(extra: number, log: { decoded: number }): OfflineContextClass {
  return class {
    constructor(
      readonly channels: number,
      _n: number,
      readonly rate: number,
    ) {}
    createBuffer(channels: number, length: number, rate: number): FakeBuffer {
      return new FakeBuffer(channels, length, rate);
    }
    async decodeAudioData(b: ArrayBuffer): Promise<unknown> {
      log.decoded++;
      const name = new TextDecoder().decode(b);
      const [, seconds, channels, click] = SPRITES.packs[name];
      if (this.channels !== channels) throw new Error(`${name} has ${channels} channels, decoded into ${this.channels}`);
      const n = Math.round(seconds * this.rate) + extra;
      const data = Array.from({ length: channels }, () => new Float32Array(n));
      for (const d of data) {
        for (let i = 0; i < 12; i++) d[click + extra - 12 + i] = 0.8;
        for (let i = 0; i < 12; i++) d[click + extra + i] = -0.8;
        // Every sample says where it is.
        for (let i = click + 100; i + extra < n; i++) d[i + extra] = (i % 1000) / 2000;
      }
      return { numberOfChannels: channels, length: n, sampleRate: this.rate, duration: n / this.rate, getChannelData: (c: number) => data[c] };
    }
  } as unknown as OfflineContextClass;
}
const server = (log: { urls: string[] }, up: { ok: boolean } = { ok: true }): typeof fetch =>
  (async (url: string) => {
    log.urls.push(url);
    if (!up.ok) throw new Error('offline');
    const name = /sfx\/(.+)\.mp3/.exec(url)![1];
    return { ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode(name).buffer };
  }) as unknown as typeof fetch;

export async function bankWith(packs: string[], extra = 0): Promise<{ bank: SpriteBank; log: { decoded: number; urls: string[] } }> {
  const log = { decoded: 0, urls: [] as string[] };
  const bank = new SpriteBank({ base: '/game/', fetch: server(log), offlineClass: decoder(extra, log) });
  await bank.loadAll(packs);
  return { bank, log };
}

/** The band's instruments, from the same server. `up.ok = false` pulls its plug. */
export function rackWith(extra = 0, up: { ok: boolean } = { ok: true }): { rack: Rack; log: { decoded: number; urls: string[] } } {
  const log = { decoded: 0, urls: [] as string[] };
  return { rack: new Rack({ base: '/game/', fetch: server(log, up), offlineClass: decoder(extra, log) }), log };
}
