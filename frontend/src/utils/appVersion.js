import toast from 'react-hot-toast';
import api from '../services/api';

export const DEFAULT_APK_URL =
  'https://github.com/dealcloseaiin-ankush/dealclose-ai/releases/latest/download/dealclose-sim-gateway.apk';

export function compareSemver(a = '', b = '') {
  const pa = String(a).replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

export function getInstalledAppInfo() {
  const isNativeApk = typeof window !== 'undefined' && Boolean(window.AndroidBridge?.isNativeApp?.());
  const installedApkVersion =
    isNativeApk && typeof window.AndroidBridge?.getAppVersion === 'function'
      ? String(window.AndroidBridge.getAppVersion() || '1.8.1').trim()
      : null;
  const installedApkCode =
    isNativeApk && typeof window.AndroidBridge?.getAppVersionCode === 'function'
      ? Number(window.AndroidBridge.getAppVersionCode() || 0)
      : null;

  const buildId = typeof __APP_BUILD_ID__ !== 'undefined' ? String(__APP_BUILD_ID__) : '';
  const builtAt = typeof __APP_BUILT_AT__ !== 'undefined' ? String(__APP_BUILT_AT__) : '';
  const shortBuildTag = buildId ? `web-${buildId.slice(-6)}` : 'web-dev';

  return {
    isNativeApk,
    installedApkVersion,
    installedApkCode,
    buildId,
    builtAt,
    shortBuildTag
  };
}

export async function fetchAppUpdateStatus() {
  const current = getInstalledAppInfo();
  let webUpdateAvailable = false;
  let serverBuildId = current.buildId;
  let serverBuiltAt = current.builtAt;
  let swRegistration = null;

  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    // 1. Check live server web/desktop bundle version.json
    try {
      if (current.buildId) {
        const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (data?.buildId) {
            serverBuildId = String(data.buildId);
            serverBuiltAt = data.builtAt || serverBuiltAt;
            if (serverBuildId !== current.buildId) {
              webUpdateAvailable = true;
            }
          }
        }
      }
    } catch {
      // Offline or local dev server
    }

    // 2. Check Service Worker waiting/update state
    try {
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          swRegistration = reg;
          if (reg.waiting) webUpdateAvailable = true;
          await reg.update().catch(() => {});
          if (reg.waiting) webUpdateAvailable = true;
        }
      }
    } catch {
      // Ignore SW errors
    }
  }

  // 3. Fetch latest Android APK release info (always fetched so Settings/Menu can display latest version)
  let latestApkVersion = '';
  let apkUrl = DEFAULT_APK_URL;
  let releaseNotes = '';

  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    try {
      const apiRes = await api.get('/gateway/app-version');
      latestApkVersion = apiRes.data?.latestVersion || '';
      apkUrl = apiRes.data?.apkUrl || apkUrl;
      releaseNotes = apiRes.data?.releaseNotes || '';
    } catch {
      try {
        const ghRes = await fetch('https://api.github.com/repos/dealcloseaiin-ankush/dealclose-ai/releases/latest');
        if (ghRes.ok) {
          const rel = await ghRes.json();
          latestApkVersion = String(rel.tag_name || '').replace(/^v/i, '').replace(/-release$/i, '');
          const asset = Array.isArray(rel.assets)
            ? rel.assets.find((a) => a.name === 'dealclose-sim-gateway.apk') || rel.assets.find((a) => a.name?.endsWith('.apk'))
            : null;
          apkUrl = asset?.browser_download_url || apkUrl;
        }
      } catch {
        // Ignore offline/network errors
      }
    }
  }

  const apkUpdateAvailable = Boolean(
    current.isNativeApk &&
      current.installedApkVersion &&
      latestApkVersion &&
      compareSemver(latestApkVersion, current.installedApkVersion) > 0
  );

  return {
    current,
    webUpdateAvailable,
    serverBuildId,
    serverBuiltAt,
    swRegistration,
    apkUpdateAvailable,
    latestApkVersion,
    apkUrl,
    releaseNotes
  };
}

export async function applyWebUpdate(swRegistration = null) {
  try {
    const reg = swRegistration || (await navigator.serviceWorker?.getRegistration?.());
    if (reg?.waiting) {
      reg.waiting.postMessage({ type: 'SKIP_WAITING' });
    }
    if (typeof caches !== 'undefined') {
      const names = await caches.keys();
      await Promise.all(names.map((n) => caches.delete(n)));
    }
  } catch {
    // Ignore cache clear failure and reload anyway
  }
  window.location.reload();
}

export function triggerApkDownloadOrInstall(apkUrl = DEFAULT_APK_URL, latestVersion = '', onFinish) {
  if (typeof window !== 'undefined' && window.AndroidBridge?.downloadAndInstallUpdate) {
    window.__onApkDownloadProgress = (pct) => {
      toast.loading(`APK Download ho raha hai: ${pct}%`, { id: 'apk-dl-toast', duration: 6000 });
    };
    window.__onApkUpdateReady = () => {
      toast.success('APK Download complete! Install par tap karein.', { id: 'apk-dl-toast' });
      onFinish?.(true);
    };
    window.__onApkUpdateFailed = () => {
      toast.error('Direct install fail hua — browser se download open ho raha hai.', { id: 'apk-dl-toast' });
      onFinish?.(false);
    };
    window.AndroidBridge.downloadAndInstallUpdate(apkUrl, latestVersion || 'latest');
    setTimeout(() => onFinish?.(true), 12000);
    return;
  }
  window.open(apkUrl, '_blank', 'noopener,noreferrer');
  onFinish?.(true);
}

export function openApkInExternalBrowser(apkUrl = DEFAULT_APK_URL) {
  if (typeof window !== 'undefined' && window.AndroidBridge?.openInExternalBrowser) {
    window.AndroidBridge.openInExternalBrowser(apkUrl);
    return;
  }
  window.open(apkUrl, '_blank', 'noopener,noreferrer');
}
