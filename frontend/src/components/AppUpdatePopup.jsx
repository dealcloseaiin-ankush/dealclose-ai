import React, { useEffect, useState, useCallback, useRef } from 'react';
import { RefreshCw, Download, X, Loader2 } from 'lucide-react';
import {
  fetchAppUpdateStatus,
  applyWebUpdate,
  triggerApkDownloadOrInstall,
  openApkInExternalBrowser,
  copyApkDownloadLink,
  getInstalledAppInfo,
  PROXY_APK_URL
} from '../utils/appVersion';

export default function AppUpdatePopup() {
  const [apkUpdate, setApkUpdate] = useState(null);
  const [webUpdate, setWebUpdate] = useState(null); // { serverBuildId }
  const [isUpdating, setIsUpdating] = useState(false);
  const [legacyGuideUrl, setLegacyGuideUrl] = useState('');
  const [countdown, setCountdown] = useState(null);
  const [dismissedKey, setDismissedKey] = useState(() => {
    try {
      return sessionStorage.getItem('dealclose_update_snoozed') || '';
    } catch {
      return '';
    }
  });
  const swRegRef = useRef(null);
  const autoTriggeredApkRef = useRef(false);

  const checkForUpdates = useCallback(async () => {
    const status = await fetchAppUpdateStatus();
    if (status.swRegistration) swRegRef.current = status.swRegistration;

    if (status.webUpdateAvailable) {
      const targetBuild = String(status.serverBuildId || 'latest');
      let alreadyAutoApplied = false;
      try {
        alreadyAutoApplied = sessionStorage.getItem('dealclose_auto_reloaded_build') === targetBuild;
      } catch {
        alreadyAutoApplied = false;
      }
      if (!alreadyAutoApplied) {
        setWebUpdate({ serverBuildId: targetBuild });
      }
    }

    if (status.apkUpdateAvailable) {
      setApkUpdate({
        installedVersion: status.current.installedApkVersion,
        latestVersion: status.latestApkVersion,
        apkUrl: status.apkUrl,
        releaseNotes: status.releaseNotes
      });
    }
  }, []);

  useEffect(() => {
    const initialTimer = setTimeout(checkForUpdates, 1500);
    const intervalId = setInterval(checkForUpdates, 2 * 60 * 1000);

    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        checkForUpdates();
      }
    };
    const onControllerChange = () => {
      try {
        if (sessionStorage.getItem('dealclose_sw_reloaded') === '1') return;
        sessionStorage.setItem('dealclose_sw_reloaded', '1');
      } catch {
        // Ignore storage errors
      }
      window.location.reload();
    };

    window.addEventListener('focus', checkForUpdates);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    }

    return () => {
      clearTimeout(initialTimer);
      clearInterval(intervalId);
      window.removeEventListener('focus', checkForUpdates);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      }
    };
  }, [checkForUpdates]);

  const activeUpdateKey = apkUpdate
    ? `apk_${apkUpdate.latestVersion}`
    : webUpdate
      ? `web_${webUpdate.serverBuildId}`
      : '';

  const isVisible = Boolean(activeUpdateKey && dismissedKey !== activeUpdateKey);

  const handleApplyApkUpdate = useCallback(() => {
    if (!apkUpdate) return;
    try {
      localStorage.setItem('dealclose_apk_auto_prompted_ver', String(apkUpdate.latestVersion));
    } catch {
      // Ignore storage errors
    }
    setIsUpdating(true);
    const res = triggerApkDownloadOrInstall(apkUpdate.apkUrl, apkUpdate.latestVersion, (cbRes) => {
      setIsUpdating(false);
      if (cbRes?.legacyApkFallback) {
        setLegacyGuideUrl(cbRes.downloadUrl || PROXY_APK_URL);
      }
    });
    if (res?.legacyApkFallback) {
      setIsUpdating(false);
      setLegacyGuideUrl(res.downloadUrl || PROXY_APK_URL);
    }
  }, [apkUpdate]);

  const handleApplyWebUpdate = useCallback(async () => {
    setIsUpdating(true);
    try {
      if (webUpdate?.serverBuildId) {
        sessionStorage.setItem('dealclose_auto_reloaded_build', String(webUpdate.serverBuildId));
      }
    } catch {
      // Ignore storage errors
    }
    await applyWebUpdate(swRegRef.current);
  }, [webUpdate]);

  // Automatic 3-second countdown update for Desktop & Mobile Web PWA
  useEffect(() => {
    if (!isVisible || apkUpdate || !webUpdate || isUpdating) {
      setCountdown(null);
      return;
    }

    setCountdown(3);
    const interval = setInterval(() => {
      setCountdown((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          clearInterval(interval);
          handleApplyWebUpdate();
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [isVisible, apkUpdate, webUpdate, isUpdating, handleApplyWebUpdate]);

  // Auto-trigger silent APK download once per new version inside Native Android APK (ONLY when in-app self-updater is supported)
  useEffect(() => {
    if (!isVisible || !apkUpdate || autoTriggeredApkRef.current) return;
    const { canInAppSelfUpdate } = getInstalledAppInfo();
    if (!canInAppSelfUpdate) return;
    let lastAttempted = '';
    try {
      lastAttempted = localStorage.getItem('dealclose_apk_auto_prompted_ver') || '';
    } catch {
      lastAttempted = '';
    }
    if (lastAttempted === String(apkUpdate.latestVersion)) return;

    autoTriggeredApkRef.current = true;
    const t = setTimeout(() => {
      handleApplyApkUpdate();
    }, 2000);
    return () => clearTimeout(t);
  }, [isVisible, apkUpdate, handleApplyApkUpdate]);

  if (!isVisible) return null;

  const handleDismiss = () => {
    setCountdown(null);
    setDismissedKey(activeUpdateKey);
    try {
      sessionStorage.setItem('dealclose_update_snoozed', activeUpdateKey);
      if (webUpdate?.serverBuildId) {
        sessionStorage.setItem('dealclose_auto_reloaded_build', String(webUpdate.serverBuildId));
      }
      if (apkUpdate?.latestVersion) {
        localStorage.setItem('dealclose_apk_auto_prompted_ver', String(apkUpdate.latestVersion));
      }
    } catch {
      // Ignore storage errors
    }
  };

  return (
    <div className="fixed bottom-4 left-4 right-4 md:left-auto md:right-6 md:bottom-6 md:w-[390px] bg-[#11131d] border border-emerald-500/50 p-4 rounded-2xl shadow-2xl z-[110] space-y-3">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-white p-0.5 flex items-center justify-center shrink-0 shadow-lg overflow-hidden">
          <img src="/logo.png" alt="DealClose AI" className="w-full h-full object-contain" />
        </div>
        <div className="flex-1 min-w-0">
          <h4 className="text-white font-bold text-sm">
            {apkUpdate ? 'Android App Auto-Update!' : 'Auto-Updating DealClose AI...'}
          </h4>
          <p className="text-gray-300 text-xs mt-0.5 leading-relaxed">
            {apkUpdate
              ? `Version v${apkUpdate.installedVersion} → Naya v${apkUpdate.latestVersion} automatically download ho raha hai.`
              : countdown !== null
                ? `Naya update ready hai — ${countdown}s me app apne aap update ho jayega.`
                : 'Desktop / Mobile web app me naye features aur bug fixes aa gaye hain.'}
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
              <span>{apkUpdate ? `Install Update (v${apkUpdate.latestVersion})` : `Abhi Update Karein${countdown ? ` (${countdown}s)` : ''}`}</span>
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

      {apkUpdate && (
        <div className="space-y-1.5">
          {legacyGuideUrl && (
            <div className="p-2.5 rounded-xl bg-amber-950/60 border border-amber-500/40 text-[11px] text-amber-200 leading-relaxed space-y-1.5">
              <div>
                📲 Purane v{apkUpdate.installedVersion} me auto-installer nahi tha. Download phone ke <strong>Notification / Downloads</strong> folder me gaya hai — wahan tap karke Install karein (agar <em>App not installed</em> error aaye toh purana app ek baar uninstall karke install karein), ya Chrome me kholein:
              </div>
              <button
                type="button"
                onClick={() => copyApkDownloadLink(legacyGuideUrl)}
                className="w-full py-1.5 px-2.5 bg-amber-500 text-black font-black rounded-lg text-[11px] cursor-pointer"
              >
                📋 Direct APK Link Copy Karein (Chrome me open karein)
              </button>
            </div>
          )}
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => openApkInExternalBrowser(apkUpdate.apkUrl)}
              className="text-[11px] text-amber-300 hover:text-amber-200 underline font-semibold bg-transparent border-none p-0 cursor-pointer"
            >
              Browser / Downloads se direct APK lein 🌐
            </button>
            <button
              type="button"
              onClick={() => copyApkDownloadLink(PROXY_APK_URL)}
              className="text-[11px] text-emerald-300 hover:text-emerald-200 underline font-semibold bg-transparent border-none p-0 cursor-pointer"
            >
              Copy Link 📋
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
