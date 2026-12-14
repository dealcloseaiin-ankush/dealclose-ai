import toast from 'react-hot-toast';
import api from '../services/api';

export const DEFAULT_APK_URL =
  'https://github.com/dealcloseaiin-ankush/dealclose-ai/releases/latest/download/dealclose-sim-gateway.apk';
export const PROXY_APK_URL =
  'https://dealclose-ai.onrender.com/api/gateway/download-apk?file=dealclose-sim-gateway.apk';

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
  const hasBridge = typeof window !== 'undefined' && Boolean(window.AndroidBridge?.isNativeApp?.());
  const hasNativeUa = typeof navigator !== 'undefined' && /DealCloseApp\//i.test(navigator.userAgent || '');
  const isNativeApk = hasBridge || hasNativeUa;
  const isStoreInstall = Boolean(
    hasBridge &&
      typeof window.AndroidBridge?.isStoreInstall === 'function' &&
      window.AndroidBridge.isStoreInstall()
  );
  const installerPackage =
    hasBridge && typeof window.AndroidBridge?.getInstallerPackage === 'function'
      ? String(window.AndroidBridge.getInstallerPackage() || '').trim()
      : '';
  const canInAppSelfUpdate = Boolean(
    !isStoreInstall &&
      hasBridge &&
      typeof window.AndroidBridge?.downloadAndInstallUpdate === 'function'
  );
  const isPwaStandalone =
    !isNativeApk &&
    typeof window !== 'undefined' &&
    Boolean(
      window.matchMedia?.('(display-mode: standalone)')?.matches ||
        window.navigator?.standalone === true
    );

  const installedApkVersion =
    hasBridge && typeof window.AndroidBridge?.getAppVersion === 'function'
      ? String(window.AndroidBridge.getAppVersion() || '1.8.4').trim()
      : isNativeApk
        ? '1.8.4'
        : null;
  const installedApkCode =
    hasBridge && typeof window.AndroidBridge?.getAppVersionCode === 'function'
      ? Number(window.AndroidBridge.getAppVersionCode() || 0)
      : null;

  const buildId = typeof __APP_BUILD_ID__ !== 'undefined' ? String(__APP_BUILD_ID__) : '';
  const builtAt = typeof __APP_BUILT_AT__ !== 'undefined' ? String(__APP_BUILT_AT__) : '';
  const shortBuildTag = buildId ? `web-${buildId.slice(-6)}` : 'web-dev';

  return {
    isNativeApk,
    isStoreInstall,
    installerPackage,
    canInAppSelfUpdate,
    isPwaStandalone,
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
      const apiRes = await api.get('/gateway/app-version', { timeout: 5000 });
      latestApkVersion = apiRes.data?.latestVersion || '';
      apkUrl = apiRes.data?.apkUrl || apkUrl;
      releaseNotes = apiRes.data?.releaseNotes || '';
    } catch {
      try {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 5000) : null;
        const ghRes = await fetch(
          'https://api.github.com/repos/dealcloseaiin-ankush/dealclose-ai/releases/latest',
          controller ? { signal: controller.signal } : undefined
        );
        if (timer) clearTimeout(timer);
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
      !current.isStoreInstall &&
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

function startHiddenAnchorDownload(url) {
  try {
    const a = document.createElement('a');
    a.href = url;
    a.setAttribute('download', 'dealclose-sim-gateway.apk');
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return true;
  } catch {
    return false;
  }
}

export async function copyApkDownloadLink(url = PROXY_APK_URL) {
  const target = url || PROXY_APK_URL;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(target);
      toast.success('Direct APK link copy ho gaya! Chrome me paste karke download karein.', { duration: 5000 });
      return true;
    }
  } catch {}
  toast('APK Link: ' + target, { duration: 6000 });
  return false;
}

export function triggerApkDownloadOrInstall(apkUrl = DEFAULT_APK_URL, latestVersion = '', onFinish) {
  const info = getInstalledAppInfo();
  const safeProxyUrl = PROXY_APK_URL;
  const preferredNativeUrl = (apkUrl && /\.apk(\?|$)/i.test(apkUrl)) ? apkUrl : safeProxyUrl;

  if (typeof window !== 'undefined' && window.AndroidBridge?.downloadAndInstallUpdate) {
    let finished = false;
    let safetyTimer = null;
    const finishOnce = (payload) => {
      if (finished) return;
      finished = true;
      if (safetyTimer) clearTimeout(safetyTimer);
      onFinish?.(payload);
    };
    const armSafetyTimer = () => {
      if (safetyTimer) clearTimeout(safetyTimer);
      safetyTimer = setTimeout(() => {
        finishOnce({ mode: 'native_bridge', timedOut: true, downloadUrl: safeProxyUrl });
      }, 60000);
    };
    armSafetyTimer();

    toast.loading(`APK v${latestVersion || 'latest'} download shuru ho raha hai...`, {
      id: 'apk-dl-toast',
      duration: 8000
    });
    window.__onApkDownloadProgress = (pct) => {
      armSafetyTimer();
      toast.loading(`APK Download ho raha hai: ${pct}%`, { id: 'apk-dl-toast', duration: 8000 });
    };
    window.__onApkPermissionRequired = () => {
      toast('Install Unknown Apps permission ON karein — Back aate hi update apne-aap shuru hoga ✅', {
        id: 'apk-dl-toast',
        duration: 7000
      });
      finishOnce({ mode: 'native_bridge', permissionRequired: true, downloadUrl: safeProxyUrl });
    };
    window.__onApkUpdateReady = () => {
      toast.success('APK Download complete! Install par tap karein.', { id: 'apk-dl-toast', duration: 6000 });
      finishOnce({ mode: 'native_bridge', ok: true, downloadUrl: safeProxyUrl });
    };
    window.__onApkUpdateFailed = () => {
      toast.error('In-app download slow/fail hua — Browser download khol rahe hain...', { id: 'apk-dl-toast', duration: 5000 });
      finishOnce({ mode: 'native_bridge', ok: false, downloadUrl: safeProxyUrl });
    };
    window.AndroidBridge.downloadAndInstallUpdate(preferredNativeUrl, latestVersion || 'latest');
    return { mode: 'native_bridge', downloadUrl: preferredNativeUrl };
  }

  // Legacy Android APK (< v1.8.6) without in-app FileProvider installer
  if (info.isNativeApk) {
    // Direct location navigation triggers WebView DownloadListener / shouldOverrideUrlLoading reliably (unlike blocked window.open popups)
    try {
      window.location.href = safeProxyUrl;
    } catch {
      startHiddenAnchorDownload(safeProxyUrl);
    }
    toast.success(
      'Download shuru ho gaya! Notification bar ya "Files → Downloads" me dealclose-sim-gateway.apk par tap karke Install karein.',
      { id: 'apk-dl-toast', duration: 9000 }
    );
    const result = { mode: 'legacy_apk', legacyApkFallback: true, downloadUrl: safeProxyUrl };
    onFinish?.(result);
    return result;
  }

  // Web / Desktop / PWA Browser download (never hijacks PWA viewport via assign unless anchor fails)
  const downloadTarget = safeProxyUrl || apkUrl;
  toast.success('APK download shuru ho gaya! Download complete hone par file kholkar Install karein 📱', {
    id: 'apk-dl-toast',
    duration: 5500
  });
  if (!startHiddenAnchorDownload(downloadTarget)) {
    window.open(downloadTarget, '_blank', 'noopener,noreferrer');
  }
  const result = { mode: 'browser', downloadUrl: downloadTarget };
  onFinish?.(result);
  return result;
}

export function openApkInExternalBrowser(apkUrl = DEFAULT_APK_URL) {
  const safeProxyUrl = PROXY_APK_URL;
  if (typeof window !== 'undefined' && window.AndroidBridge?.openInExternalBrowser) {
    window.AndroidBridge.openInExternalBrowser(safeProxyUrl || apkUrl);
    return;
  }
  if (typeof window !== 'undefined' && getInstalledAppInfo().isNativeApk) {
    try {
      window.location.href = safeProxyUrl;
    } catch {
      startHiddenAnchorDownload(safeProxyUrl);
    }
    toast.success('Download Android Downloads me shuru ho raha hai — ya Chrome me link paste karein.', {
      id: 'apk-dl-toast',
      duration: 7000
    });
    return;
  }
  window.open(safeProxyUrl || apkUrl, '_blank', 'noopener,noreferrer');
}
