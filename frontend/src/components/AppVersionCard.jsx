import React, { useEffect, useState, useCallback } from 'react';
import toast from 'react-hot-toast';
import { RefreshCw, Download, CheckCircle2, Smartphone, Monitor, Loader2 } from 'lucide-react';
import {
  getInstalledAppInfo,
  fetchAppUpdateStatus,
  applyWebUpdate,
  triggerApkDownloadOrInstall,
  openApkInExternalBrowser,
  copyApkDownloadLink,
  DEFAULT_APK_URL,
  PROXY_APK_URL
} from '../utils/appVersion';

function formatBuildTime(iso) {
  if (!iso) return 'N/A';
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return iso;
  }
}

export default function AppVersionCard({ compact = false }) {
  const [info] = useState(() => getInstalledAppInfo());
  const [status, setStatus] = useState(null);
  const [checking, setChecking] = useState(false);
  const [updating, setUpdating] = useState(false);

  const runCheck = useCallback(async (showToast = false) => {
    setChecking(true);
    try {
      const nextStatus = await fetchAppUpdateStatus();
      setStatus(nextStatus);
      if (showToast) {
        if (nextStatus.apkUpdateAvailable) {
          toast.success(`Naya Android APK v${nextStatus.latestApkVersion} available hai!`);
        } else if (nextStatus.webUpdateAvailable) {
          toast.success('Naya Desktop / Web update ready hai!');
        } else {
          toast.success('Aapka app bilkul latest version par hai ✅');
        }
      }
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    runCheck(false);
  }, [runCheck]);

  const hasWebUpdate = Boolean(status?.webUpdateAvailable);
  const hasApkUpdate = Boolean(status?.apkUpdateAvailable);

  return (
    <div
      className={`bg-[#111118] border border-gray-800 rounded-2xl ${
        compact ? 'p-3.5 space-y-2.5' : 'p-5 space-y-4'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {info.isNativeApk ? (
            <Smartphone size={compact ? 15 : 18} className="text-emerald-400" />
          ) : (
            <Monitor size={compact ? 15 : 18} className="text-indigo-400" />
          )}
          <div>
            <h3 className={`font-bold text-white ${compact ? 'text-xs' : 'text-base'}`}>
              App Version &amp; Update Status
            </h3>
            <p className="text-[11px] text-gray-400">
              Abhi aapka app kis version aur build par chal raha hai
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={checking}
          onClick={() => runCheck(true)}
          className="px-3 py-1.5 bg-[#1b1b26] hover:bg-[#242436] border border-gray-700 text-gray-200 rounded-xl text-[11px] font-bold flex items-center gap-1.5 disabled:opacity-50"
        >
          {checking ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
          <span>{checking ? 'Checking...' : 'Check Update'}</span>
        </button>
      </div>

      <div className={`grid grid-cols-1 ${compact ? 'gap-2' : 'md:grid-cols-2 gap-3'} text-xs`}>
        {/* Installed / Active Version Info */}
        <div className="bg-[#0b0b12] border border-gray-800 rounded-xl p-3 space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-gray-400 font-bold">
            {info.isNativeApk
              ? '📱 Installed Mobile App (Native APK)'
              : info.isPwaStandalone
                ? '📲 Installed Web App (PWA Mode)'
                : '💻 Web / Desktop Browser'}
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono font-bold text-emerald-300 text-sm">
              {info.isNativeApk ? `v${info.installedApkVersion}` : info.shortBuildTag}
            </span>
            {!hasWebUpdate && !hasApkUpdate && status && (
              <span className="text-[10px] font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded-full flex items-center gap-1">
                <CheckCircle2 size={11} /> Latest
              </span>
            )}
          </div>
          <div className="text-[10px] text-gray-500">
            Last Updated: {formatBuildTime(info.builtAt)}
            {info.isNativeApk && info.installedApkCode ? ` • Build #${info.installedApkCode}` : ''}
          </div>
        </div>

        {/* Latest Available Version Info */}
        <div className="bg-[#0b0b12] border border-gray-800 rounded-xl p-3 space-y-1">
          <div className="text-[10px] uppercase tracking-wider text-gray-400 font-bold">
            🚀 Latest Server / APK Release
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono font-bold text-indigo-300 text-sm">
              {checking
                ? 'Checking...'
                : status?.latestApkVersion
                  ? `APK v${status.latestApkVersion}`
                  : info.installedApkVersion
                    ? `APK v${info.installedApkVersion} (Synced)`
                    : 'Tap Check Update'}
            </span>
            {status?.serverBuildId && (
              <span className="text-[10px] font-mono text-gray-400">
                web-{String(status.serverBuildId).slice(-6)}
              </span>
            )}
          </div>
          <div className="text-[10px] text-gray-500">
            {status?.serverBuiltAt ? `Server Build: ${formatBuildTime(status.serverBuiltAt)}` : 'Synced with GitHub & Cloud'}
          </div>
        </div>
      </div>

      {/* Action Buttons when an update is available (disabled for App Store builds per store guidelines) */}
      {info.isStoreInstall ? (
        <div className="bg-emerald-950/40 border border-emerald-500/30 rounded-xl p-2.5 text-[11px] text-emerald-300 font-semibold flex items-center gap-2">
          <CheckCircle2 size={14} className="shrink-0" />
          <span>Updates are managed automatically through your App Store.</span>
        </div>
      ) : (hasApkUpdate || hasWebUpdate) && (
        <div className="space-y-2 pt-1">
          <div className="flex flex-wrap gap-2">
            {hasApkUpdate && (
              <button
                type="button"
                disabled={updating}
                onClick={() => {
                  setUpdating(true);
                  triggerApkDownloadOrInstall(status.apkUrl, status.latestApkVersion, () => setUpdating(false));
                }}
                className="flex-1 py-2 px-4 bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-95 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5"
              >
                <Download size={14} />
                <span>{updating ? 'Downloading APK...' : `Download APK Update (v${status.latestApkVersion})`}</span>
              </button>
            )}
            {hasWebUpdate && (
              <button
                type="button"
                disabled={updating}
                onClick={async () => {
                  setUpdating(true);
                  await applyWebUpdate(status.swRegistration);
                }}
                className="flex-1 py-2 px-4 bg-gradient-to-r from-indigo-600 to-blue-600 hover:opacity-95 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5"
              >
                <RefreshCw size={14} />
                <span>{updating ? 'Updating...' : 'Update Web / Desktop App Now 🔄'}</span>
              </button>
            )}
          </div>
          {hasApkUpdate && (
            <div className="space-y-1.5">
              {!info.canInAppSelfUpdate && (
                <p className="text-[10px] text-amber-300/90 leading-relaxed">
                  Note: Aapke purane APK (v{info.installedApkVersion}) me auto-installer nahi hai. Button dabane par file <strong>Downloads / Notification</strong> me aayegi, ya link copy karke Chrome me kholein.
                </p>
              )}
              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => openApkInExternalBrowser(status.apkUrl)}
                  className="text-[11px] text-amber-300 hover:text-amber-200 underline font-semibold bg-transparent border-none p-0 cursor-pointer"
                >
                  Browser / Downloads se lein 🌐
                </button>
                <button
                  type="button"
                  onClick={() => copyApkDownloadLink(PROXY_APK_URL)}
                  className="text-[11px] text-emerald-300 hover:text-emerald-200 underline font-semibold bg-transparent border-none p-0 cursor-pointer"
                >
                  Copy APK Link 📋
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {!info.isNativeApk && !hasWebUpdate && (
        <div className="flex items-center justify-between text-[11px] text-gray-400 pt-0.5">
          <span>Android Phone APK chahiye?</span>
          <button
            type="button"
            onClick={() => triggerApkDownloadOrInstall(status?.apkUrl || DEFAULT_APK_URL, status?.latestApkVersion || 'latest')}
            className="text-amber-400 hover:text-amber-300 font-bold underline flex items-center gap-1 bg-transparent border-none p-0 cursor-pointer"
          >
            <Download size={12} /> Latest APK ({status?.latestApkVersion ? `v${status.latestApkVersion}` : 'Download'})
          </button>
        </div>
      )}
    </div>
  );
}
