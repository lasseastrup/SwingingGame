import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerServiceWorker } from '../../src/ui/pwa';

/** Where the game is, for everybody in here. */
const HOME = 'https://example.org/game/';

/** The real worker of a version with these files, in a scope of its own, with `pages` of the game open. */
function workerOf(files: string[], pages = 1, saved: Record<string, string> = {}) {
  const on: Record<string, (e: unknown) => void> = {};
  const self = {
    location: new URL('sw.js', HOME),
    addEventListener: (kind: string, f: (e: unknown) => void) => void (on[kind] = f),
    skipWaiting: vi.fn(),
    clients: { matchAll: async () => Array.from({ length: pages }, () => ({})) },
  };
  const bare = (url: string) => url.split('?')[0];
  const caches = {
    match: async (request: Request, { ignoreSearch = false } = {}) => {
      const hit = Object.keys(saved).find((url) => (ignoreSearch ? bare(url) === bare(request.url) : url === request.url));
      return hit && saved[hit];
    },
  };
  const network = vi.fn(async () => 'from the network');
  const source = readFileSync('scripts/sw-template.js', 'utf8').replace('__VERSION__', 'test').replace('__PRECACHE__', JSON.stringify(['./', ...files]));
  new Function('self', 'caches', 'fetch', source)(self, caches, network);
  const worker = {
    state: 'installed',
    postMessage: (data: unknown, ports: MessagePort[] = []) => on.message({ data, ports, waitUntil: (p: Promise<unknown>) => p }),
  };
  const get = async (path: string) => {
    let answer: unknown;
    on.fetch({ request: new Request(new URL(path, HOME)), respondWith: (a: unknown) => void (answer = a) });
    return answer;
  };
  return { worker, takesOver: self.skipWaiting, network, get };
}

/** A page made of these scripts, on which an update has been found. What it offers, and what it does with a yes. */
async function pageOf(scripts: string[], waiting: { postMessage(data: unknown, ports?: MessagePort[]): void } | null) {
  const heard: Record<string, () => void> = {};
  const reload = vi.fn();
  vi.stubGlobal('window', { self: 0, top: 0 });
  vi.stubGlobal('location', { reload });
  vi.stubGlobal('document', {
    querySelectorAll: (what: string) => (what.startsWith('script') ? scripts.slice(0, 1).map((s) => ({ src: HOME + s })) : scripts.slice(1).map((s) => ({ href: HOME + s }))),
    addEventListener: () => undefined,
  });
  vi.stubGlobal('navigator', {
    serviceWorker: {
      controller: {},
      register: async () => ({ waiting, addEventListener: () => undefined }),
      addEventListener: (kind: string, f: () => void) => void (heard[kind] = f),
    },
  });
  const offers: (() => void)[] = [];
  await registerServiceWorker((apply) => offers.push(apply));
  return { offers, reload, changed: () => heard.controllerchange() };
}

/** (An answer comes by way of a port, which takes its time.) */
const soon = () => new Promise((r) => setTimeout(r, 30));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a new version of the game', () => {
  const NEW = ['assets/index-new.js', 'assets/world-same.js', 'assets/garage-new.js'];

  it('is offered to a page that is an older one, and comes when it is taken', async () => {
    const { worker, takesOver } = workerOf(NEW);
    const page = await pageOf(['assets/index-old.js', 'assets/world-same.js'], worker);
    await soon();
    expect(page.offers).toHaveLength(1);
    expect(takesOver).not.toHaveBeenCalled();
    page.offers[0]();
    expect(takesOver).toHaveBeenCalledOnce();
    page.changed();
    expect(page.reload).toHaveBeenCalledOnce();
  });

  it('is not offered to a page that is that version already: it takes over without a word', async () => {
    const { worker, takesOver } = workerOf(NEW);
    const page = await pageOf(['assets/index-new.js', 'assets/world-same.js'], worker);
    await soon();
    expect(page.offers).toHaveLength(0);
    expect(takesOver).toHaveBeenCalledOnce();
    // And nobody who is playing is sent back to the beginning by it.
    page.changed();
    expect(page.reload).not.toHaveBeenCalled();
  });

  it('leaves the old files alone while another page is open that may need them', async () => {
    const { worker, takesOver } = workerOf(NEW, 2);
    const page = await pageOf(['assets/index-new.js'], worker);
    await soon();
    expect(page.offers).toHaveLength(0);
    expect(takesOver).not.toHaveBeenCalled();
  });

  it('is offered when the worker does not say whose the page is', async () => {
    vi.useFakeTimers();
    const page = await pageOf(['assets/index-new.js'], { postMessage: () => undefined });
    expect(page.offers).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(page.offers).toHaveLength(1);
  });
});

describe('the copy for playing without a network', () => {
  const saved = { [`${HOME}assets/index-1.js`]: 'the script', [`${HOME}sfx/street.mp3?v=1`]: 'the old pack', [`${HOME}icons/car.png`]: 'the icon' };

  it('answers for what it has', async () => {
    const { get, network } = workerOf([], 1, saved);
    expect(await get('assets/index-1.js')).toBe('the script');
    expect(await get('sfx/street.mp3?v=1')).toBe('the old pack');
    expect(await get('icons/car.png?whatever')).toBe('the icon');
    expect(network).not.toHaveBeenCalled();
  });

  it('never hands an old pack of sounds to a page that asks for the new one', async () => {
    const { get, network } = workerOf([], 1, saved);
    expect(await get('sfx/street.mp3?v=2')).toBe('from the network');
    expect(network).toHaveBeenCalledOnce();
  });
});
