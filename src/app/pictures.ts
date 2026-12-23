/**
 * The pictures that are kept (VISION §5): the photograph on every front page, and the player's own. They
 * live in the browser's database, next to the saved game but not in it: a picture is a thousand times
 * the size of everything else there is to remember. Without a database (a private window) they last as
 * long as the page does.
 */
import type { ClippingView, PhotoView } from '../contracts/meta';

/** Wide enough for half a spread of the album on a sharp screen (px). */
const WIDTH = 960;
/** The player's own: the oldest make room. */
export const MOST_PHOTOS = 24;

const FRONT = 'front:';
const PHOTO = 'photo:';

/** Where the bytes go. */
export interface Drawer {
  all(): Promise<[key: string, blob: Blob][]>;
  put(key: string, blob: Blob): Promise<void>;
  remove(key: string): Promise<void>;
}

/** What the album needs to know about a front page besides its picture. */
export interface Printed {
  id: string;
  chapter: number;
  headline: string;
  subhead: string;
}

export class Pictures {
  /** Object URLs by key. */
  private readonly urls = new Map<string, string>();

  constructor(private readonly drawer: Drawer | null = openDrawer()) {}

  async load(): Promise<void> {
    if (!this.drawer) return;
    try {
      for (const [key, blob] of await this.drawer.all()) if (!this.urls.has(key)) this.urls.set(key, URL.createObjectURL(blob));
    } catch {
      // The album has gaps, then. Nothing else depends on them.
    }
  }

  /** Print a front page: this mission's, instead of the one before. */
  async front(mission: string, picture: HTMLCanvasElement): Promise<void> {
    const blob = await small(picture);
    if (blob) await this.keep(FRONT + mission, blob);
  }

  /** Keep a photograph the player took. */
  async photo(picture: Blob, now = Date.now()): Promise<void> {
    const bitmap = await createImageBitmap(picture);
    const blob = await small(bitmap);
    bitmap.close();
    if (blob) await this.keep(`${PHOTO}${now}`, blob);
    const mine = this.photos();
    for (const old of mine.slice(MOST_PHOTOS)) await this.forget(old.id);
  }

  async keep(key: string, blob: Blob): Promise<void> {
    const before = this.urls.get(key);
    this.urls.set(key, URL.createObjectURL(blob));
    if (before) URL.revokeObjectURL(before);
    await this.drawer?.put(key, blob).catch(() => undefined);
  }

  async forget(key: string): Promise<void> {
    const url = this.urls.get(key);
    if (url) URL.revokeObjectURL(url);
    this.urls.delete(key);
    await this.drawer?.remove(key).catch(() => undefined);
  }

  /** The front pages, each with the picture it was printed with here. */
  clippings(printed: readonly Printed[]): ClippingView[] {
    return printed.map((p) => ({ ...p, picture: this.urls.get(FRONT + p.id) ?? null }));
  }

  /** The player's own, newest first. */
  photos(): PhotoView[] {
    return [...this.urls]
      .filter(([key]) => key.startsWith(PHOTO))
      .map(([id, picture]) => ({ id, picture, at: Number(id.slice(PHOTO.length)) }))
      .sort((a, b) => b.at - a.at);
  }
}

/** The picture at the album's size. */
function small(picture: HTMLCanvasElement | ImageBitmap): Promise<Blob | null> {
  const k = Math.min(1, WIDTH / picture.width);
  const c = document.createElement('canvas');
  c.width = Math.round(picture.width * k);
  c.height = Math.round(picture.height * k);
  c.getContext('2d')?.drawImage(picture, 0, 0, c.width, c.height);
  return new Promise((done) => c.toBlob(done, 'image/jpeg', 0.86));
}

const NAME = 'handover';
const STORE = 'pictures';

/** The browser's database, opened when it is first wanted; null where there is none. */
function openDrawer(): Drawer | null {
  if (typeof indexedDB === 'undefined') return null;
  let opening: Promise<IDBDatabase> | null = null;
  const open = () =>
    (opening ??= new Promise((done, fail) => {
      const r = indexedDB.open(NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => done(r.result);
      r.onerror = () => fail(r.error);
    }));
  async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const s = (await open()).transaction(STORE, mode).objectStore(STORE);
    return new Promise((done, fail) => {
      const r = work(s);
      r.onsuccess = () => done(r.result);
      r.onerror = () => fail(r.error);
    });
  }
  return {
    async all() {
      const keys = await run('readonly', (s) => s.getAllKeys());
      const blobs = await run('readonly', (s) => s.getAll());
      return keys.map((k, i): [string, Blob] => [String(k), blobs[i] as Blob]).filter(([, b]) => b instanceof Blob);
    },
    put: async (key, blob) => void (await run('readwrite', (s) => s.put(blob, key))),
    remove: async (key) => void (await run('readwrite', (s) => s.delete(key))),
  };
}
