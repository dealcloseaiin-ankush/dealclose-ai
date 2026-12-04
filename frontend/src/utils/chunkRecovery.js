const RELOAD_KEY = 'dealclose_chunk_reload_at';
const RELOAD_COOLDOWN_MS = 30000;

/**
 * Safely recovers from stale JS chunk errors after a deployment without looping.
 * Clears outdated HTML/Workbox caches before reloading, throttled by a 30s cooldown.
 */
export async function recoverFromStaleChunk() {
  try {
    const lastReload = Number(sessionStorage.getItem(RELOAD_KEY) || '0');
    if (Date.now() - lastReload < RELOAD_COOLDOWN_MS) {
      return false;
    }
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));

    if (typeof window !== 'undefined' && 'caches' in window) {
      const cacheNames = await caches.keys();
      await Promise.all(
        cacheNames
          .filter((name) => name.includes('html') || name.includes('workbox-precache'))
          .map((name) => caches.delete(name))
      );
    }
  } catch {
    // Ignore storage/cache access errors
  }

  window.location.reload();
  return true;
}

export function isChunkLoadError(errOrMessage) {
  const msg = typeof errOrMessage === 'string'
    ? errOrMessage
    : errOrMessage?.message || String(errOrMessage || '');
  return (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('MIME type of "text/html"') ||
    msg.includes('Loading chunk') ||
    msg.includes('Loading CSS chunk')
  );
}
