/**
 * Offline support and updates (DESIGN §15.8). The service worker (scripts/sw-template.js) precaches
 * the build and waits: a new version only takes over when the player agrees, because swapping it
 * under a running game would delete the cache its lazy chunks come from.
 */

/**
 * Register `sw.js` and call `offer(apply)` whenever a new version is installed and waiting.
 * `apply()` activates it and reloads the page. The app calls this in production builds only, e.g.
 * `registerServiceWorker((apply) => ui.offerUpdate(apply))`.
 */
export async function registerServiceWorker(offer: (apply: () => void) => void, url = './sw.js'): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  // Shown inside somebody else's page there is no home screen to start from, and often no worker allowed.
  if (window.self !== window.top) return null;
  try {
    const registration = await navigator.serviceWorker.register(url);
    let updateRequested = false;
    const offerUpdate = (worker: ServiceWorker) =>
      offer(() => {
        updateRequested = true;
        worker.postMessage({ type: 'SKIP_WAITING' });
      });
    if (registration.waiting && navigator.serviceWorker.controller) offerUpdate(registration.waiting);
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      worker?.addEventListener('statechange', () => {
        // With no controller this is the first install, not an update: nothing to offer.
        if (worker.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(worker);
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
