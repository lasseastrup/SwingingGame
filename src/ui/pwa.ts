/**
 * Offline support and updates (DESIGN §15.8). The service worker (scripts/sw-template.js) precaches
 * the build and waits: a new version only takes over when the player agrees, because swapping it
 * under a running game would delete the cache its lazy chunks come from.
 */

/** How long a worker may take to say whose this page is (ms). One from before it was ever asked says nothing. */
const ANSWER = 4000;

/**
 * Whether this page is already what that worker brings. After a release the first visit is the new version from the start,
 * and only then does the worker notice that there is one: "A new version is ready" would send somebody round once more who
 * has it on the screen.
 */
function isOfThisPage(worker: ServiceWorker): Promise<boolean> {
  const files = [...document.querySelectorAll<HTMLScriptElement>('script[src]')].map((e) => e.src);
  for (const e of document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"], link[rel="modulepreload"]')) files.push(e.href);
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = (e) => resolve(e.data === true);
    setTimeout(() => resolve(false), ANSWER);
    worker.postMessage({ type: 'WHOSE_PAGE', files }, [port2]);
  });
}

/**
 * Register `sw.js` and call `offer(apply)` whenever a new version is installed and waiting, unless this page is that
 * version. `apply()` activates it and reloads the page. The app calls this in production builds only, e.g.
 * `registerServiceWorker((apply) => ui.offerUpdate(apply))`.
 */
export async function registerServiceWorker(offer: (apply: () => void) => void, url = './sw.js'): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  // Shown inside somebody else's page there is no home screen to start from, and often no worker allowed.
  if (window.self !== window.top) return null;
  try {
    const registration = await navigator.serviceWorker.register(url);
    let updateRequested = false;
    const offerUpdate = async (worker: ServiceWorker) => {
      if (await isOfThisPage(worker)) return;
      offer(() => {
        updateRequested = true;
        worker.postMessage({ type: 'SKIP_WAITING' });
      });
    };
    if (registration.waiting && navigator.serviceWorker.controller) void offerUpdate(registration.waiting);
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      worker?.addEventListener('statechange', () => {
        // With no controller this is the first install, not an update: nothing to offer.
        if (worker.state === 'installed' && navigator.serviceWorker.controller) void offerUpdate(worker);
      });
    });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (updateRequested) location.reload();
    });
    // A home-screen app can stay open for days: look for a new version whenever it comes back.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') registration.update().catch(() => undefined);
    });
    return registration;
  } catch (err) {
    console.warn('Service worker registration failed', err);
    return null;
  }
}
