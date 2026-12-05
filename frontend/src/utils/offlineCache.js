/**
 * Offline persistence helpers backed by IndexedDB (with graceful localStorage fallback)
 * so installed PWA / Android WebView users can view cached data and Product Studio images
 * even when internet connectivity is unavailable.
 */
const DB_NAME = 'dealclose_offline_db';
const DB_VERSION = 1;
const STORE_SNAPSHOTS = 'snapshots';
const STORE_IMAGES = 'offline_images';

function openOfflineDb() {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB unavailable'));
  }
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
        db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_IMAGES)) {
        db.createObjectStore(STORE_IMAGES, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveOfflineSnapshot(key, data) {
  const payload = { key, data, updatedAt: Date.now() };
  try {
    const db = await openOfflineDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readwrite');
      tx.objectStore(STORE_SNAPSHOTS).put(payload);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    try {
      localStorage.setItem(`dc_offline_${key}`, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }
}

export async function loadOfflineSnapshot(key) {
  try {
    const db = await openOfflineDb();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_SNAPSHOTS, 'readonly');
      const req = tx.objectStore(STORE_SNAPSHOTS).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (record) return record;
  } catch {
    // Fallback to localStorage below
  }

  try {
    const raw = localStorage.getItem(`dc_offline_${key}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export async function saveOfflineStudioImage(entry) {
  const record = {
    id: entry.id || `img_${Date.now()}`,
    title: entry.title || 'Product Creative',
    price: entry.price || '',
    dataUrl: entry.dataUrl,
    bgName: entry.bgName || 'Studio',
    createdAt: Date.now(),
  };
  try {
    const db = await openOfflineDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_IMAGES, 'readwrite');
      tx.objectStore(STORE_IMAGES).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return record;
  } catch {
    return record;
  }
}

export async function getOfflineStudioImages() {
  try {
    const db = await openOfflineDb();
    const items = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_IMAGES, 'readonly');
      const req = tx.objectStore(STORE_IMAGES).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  } catch {
    return [];
  }
}

export async function deleteOfflineStudioImage(id) {
  try {
    const db = await openOfflineDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_IMAGES, 'readwrite');
      tx.objectStore(STORE_IMAGES).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore errors
  }
}

/**
 * Triggers PWA install prompt when available, or opens APK/install guidance callback.
 */
export async function triggerDealCloseInstall(onFallbackGuide) {
  if (typeof window !== 'undefined' && window.__dealcloseDeferredInstall) {
    try {
      window.__dealcloseDeferredInstall.prompt();
      const { outcome } = await window.__dealcloseDeferredInstall.userChoice;
      if (outcome === 'accepted') {
        window.__dealcloseDeferredInstall = null;
        return { installed: true, method: 'pwa' };
      }
      return { installed: false, method: 'pwa' };
    } catch {
      // Fall through to manual guide
    }
  }
  if (typeof onFallbackGuide === 'function') {
    onFallbackGuide();
  }
  return { installed: false, method: 'guide' };
}
