import React, { useEffect, useState, useCallback, useRef } from 'react';
import { RefreshCw, Download, Sparkles, X, Loader2 } from 'lucide-react';
import api from '../services/api';

function compareSemver(a = '', b = '') {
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

const DEFAULT_APK_URL =
  'https://github.com/dealcloseaiin-ankush/dealclose-ai/releases/latest/download/dealclose-sim-gateway.apk';

export default function AppUpdatePopup() {
  const [apkUpdate, setApkUpdate] = useState(null);
  const [webUpdate, setWebUpdate] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [dismissedKey, setDismissedKey] = useState(() => {
    try {
      return sessionStorage.getItem('dealclose_update_snoozed') || '';
    } catch {
      return '';
    }
  });
  const swRegRef = useRef(null);

  const checkForUpdates = useCallback(async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    // 1. Check Desktop / Web / PWA Update (version.json + Service Worker)
    try {
      const currentBuildId = typeof __APP_BUILD_ID__ !== 'undefined' ? __APP_BUILD_ID__ : '';
      if (currentBuildId) {
        const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' });
        if (res.ok) {
          const data = await res.json();
          if (data?.buildId && data.buildId !== currentBuildId) {
            setWebUpdate(true);
          }
        }
      }
    } catch {
      // Offline or local dev server without version.json
    }

    try {
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          swRegRef.current = reg;
          if (reg.waiting) setWebUpdate(true);
          reg.addEventListener('updatefound', () => {
            const nw = reg.installing;
            if (!nw) return;
            nw.addEventListener('statechange', () => {
              if (nw.state === 'installed' && navigator.serviceWorker.controller) {
                setWebUpdate(true);
              }
            });
          });
          await reg.update().catch(() => {});
        }
      }
    } catch {
      // Ignore SW lookup errors
    }

    // 2. Check Android APK Update (works for GitHub APK, Website APK, and Indus Appstore installs)
    try {
      const isNativeApk = typeof window !== 'undefined' && Boolean(window.AndroidBridge?.isNativeApp?.());
      if (isNativeApk && typeof window.AndroidBridge?.getAppVersion === 'function') {
        const installedVersion = String(window.AndroidBridge.getAppVersion() || '1.8.1').trim();
        let latestVersion = '';
        let apkUrl = DEFAULT_APK_URL;
        let releaseNotes = '';

        try {
          const apiRes = await api.get('/gateway/app-version');
          latestVersion = apiRes.data?.latestVersion || '';
          apkUrl = apiRes.data?.apkUrl || apkUrl;
          releaseNotes = apiRes.data?.releaseNotes || '';
        } catch {
          const ghRes = await fetch('https://api.github.com/repos/dealcloseaiin-ankush/dealclose-ai/releases/latest');
          if (ghRes.ok) {
            const rel = await ghRes.json();
            latestVersion = String(rel.tag_name || '').replace(/^v/i, '').replace(/-release$/i, '');
            const asset = Array.isArray(rel.assets)
              ? rel.assets.find((a) => a.name === 'dealclose-sim-gateway.apk') || rel.assets.find((a) => a.name?.endsWith('.apk'))
              : null;
            apkUrl = asset?.browser_download_url || apkUrl;
          }
        }

        if (latestVersion && compareSemver(latestVersion, installedVersion) > 0) {
          setApkUpdate({
            installedVersion,
            latestVersion,
            apkUrl,
            releaseNotes
          });
        }
      }
    } catch {
      // Ignore APK check errors
    }
  }, []);

  useEffect(() => {
    const initialTimer = setTimeout(checkForUpdates, 2500);
    const intervalId = setInterval(checkForUpdates, 5 * 60 * 1000);

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        checkForUpdates();
      }
    };
    window.addEventListener('focus', checkForUpdates);
    document.addEventListener('visibilitychange', onFocusOrVisible);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(intervalId);
      window.removeEventListener('focus', checkForUpdates);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [checkForUpdates]);

  const activeUpdateKey = apkUpdate
    ? `apk_${apkUpdate.latestVersion}`
    : webUpdate
      ? 'web_latest'
      : '';

  if (!activeUpdateKey || dismissedKey === activeUpdateKey) return null;

  const handleApplyApkUpdate = () => {
    if (!apkUpdate) return;
    setIsUpdating(true);
    window.__onApkUpdateReady = () => setIsUpdating(false);
    window.__onApkUpdateFailed = () => setIsUpdating(false);

    if (window.AndroidBridge?.downloadAndInstallUpdate) {
      window.AndroidBridge.downloadAndInstallUpdate(apkUpdate.apkUrl, apkUpdate.latestVersion);
      setTimeout(() => setIsUpdating(false), 20000);
    } else {
      window.open(apkUpdate.apkUrl, '_blank', 'noopener,noreferrer');
      setIsUpdating(false);
    }
  };

  const handleApplyWebUpdate = async () => {
    setIsUpdating(true);
    try {
      const reg = swRegRef.current || (await navigator.serviceWorker?.getRegistration?.());
      if (reg?.waiting) {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      }
      if (typeof caches !== 'undefined') {
        const names = await caches.keys();
        await Promise.all(names.map((n) => caches.delete(n)));
      }
    } catch {
      // Proceed to reload anyway
    }
    window.location.reload();
  };

  const handleDismiss = () => {
    setDismissedKey(activeUpdateKey);
    try {
      sessionStorage.setItem('dealclose_update_snoozed', activeUpdateKey);
    } catch {
      // Ignore storage errors
    }
  };

  return (
    <div className="fixed bottom-4 left-4 right-4 md:left-auto md:right-6 md:bottom-6 md:w-[390px] bg-[#11131d] border border-emerald-500/50 p-4 rounded-2xl shadow-2xl z-[110] space-y-3">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-indigo-600 flex items-center justify-center text-white shrink-0 shadow-lg">
          {apkUpdate ? <Download size={18} /> : <Sparkles size={18} />}
        </div>
        <div className="flex-1 min-w-0">
          <h4 className="text-white font-bold text-sm">
            {apkUpdate ? 'Naya Android App Update Aaya Hai!' : 'Naya App Version Ready Hai!'}
          </h4>
          <p className="text-gray-300 text-xs mt-0.5 leading-relaxed">
            {apkUpdate
              ? `Aapka version v${apkUpdate.installedVersion} hai — Naya v${apkUpdate.latestVersion} download karke turant update karein.`
              : 'Desktop / Mobile web app me naye features aur bug fixes aa gaye hain. Update Now dabayein.'}
          </p>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          className="text-gray-400 hover:text-white p-1 rounded-lg"
          aria-label="Close update popup"
        >
          <X size={16} />
        </button>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={isUpdating}
          onClick={apkUpdate ? handleApplyApkUpdate : handleApplyWebUpdate}
          className="flex-1 py-2.5 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-95 text-white font-bold rounded-xl text-xs shadow-lg flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {isUpdating ? (
            <>
              <Loader2 size={14} className="animate-spin" />
              <span>{apkUpdate ? 'Downloading APK...' : 'Updating App...'}</span>
            </>
          ) : (
            <>
              {apkUpdate ? <Download size={14} /> : <RefreshCw size={14} />}
              <span>{apkUpdate ? `Download Update (v${apkUpdate.latestVersion})` : 'Update Now 🔄'}</span>
            </>
          )}
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          className="py-2.5 px-3 bg-gray-800 hover:bg-gray-700 text-gray-300 font-bold rounded-xl text-xs"
        >
          Baad Me
        </button>
      </div>
    </div>
  );
}
