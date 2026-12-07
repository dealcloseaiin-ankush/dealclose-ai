import React, { useEffect, useState, useCallback, useRef } from 'react';
import { RefreshCw, Download, Sparkles, X, Loader2 } from 'lucide-react';
import {
  fetchAppUpdateStatus,
  applyWebUpdate,
  triggerApkDownloadOrInstall,
  openApkInExternalBrowser
} from '../utils/appVersion';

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
    const status = await fetchAppUpdateStatus();
    if (status.swRegistration) swRegRef.current = status.swRegistration;
    if (status.webUpdateAvailable) setWebUpdate(true);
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
    triggerApkDownloadOrInstall(apkUpdate.apkUrl, apkUpdate.latestVersion, () => {
      setIsUpdating(false);
    });
  };

  const handleApplyWebUpdate = async () => {
    setIsUpdating(true);
    await applyWebUpdate(swRegRef.current);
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
        <div className="w-10 h-10 rounded-xl bg-white p-0.5 flex items-center justify-center shrink-0 shadow-lg overflow-hidden">
          <img src="/logo.png" alt="DealClose AI" className="w-full h-full object-contain" />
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

      {apkUpdate && (
        <button
          type="button"
          onClick={() => openApkInExternalBrowser(apkUpdate.apkUrl)}
          className="w-full text-center text-[11px] text-amber-300 hover:text-amber-200 underline font-semibold bg-transparent border-none p-0 cursor-pointer"
        >
          Download hang ho to Browser se direct APK download karein 🌐
        </button>
      )}
    </div>
  );
}
