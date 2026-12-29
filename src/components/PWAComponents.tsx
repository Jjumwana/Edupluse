import React, { useEffect, useState } from 'react';
import { Download, Monitor, RefreshCw, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import {
  getOfflineEngineState,
  OfflineEngineState,
  subscribeOfflineEngine,
} from '../lib/offlineSyncEngine';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, isMacSafari, platform, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    const label =
      compact
        ? 'Install'
        : platform === 'windows'
        ? 'Install on Windows'
        : platform === 'macos'
        ? 'Install on macOS'
        : platform === 'android'
        ? 'Install App'
        : 'Install EduPulse';
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-700 whitespace-nowrap shrink-0"
      >
        <Download className="h-3.5 w-3.5" />
        <span>{label}</span>
      </button>
    );
  }

  if (isIOS || isMacSafari) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 whitespace-nowrap shrink-0"
        >
          {isMacSafari ? <Monitor className="h-3.5 w-3.5" /> : <Smartphone className="h-3.5 w-3.5" />}
          <span>{compact ? 'Install' : isMacSafari ? 'Add to Mac Dock' : 'Install on iOS'}</span>
        </button>

        {showGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  {isMacSafari ? 'Add EduPulse to Mac Dock' : 'Install EduPulse on iPhone / iPad'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  aria-label="Close"
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {isMacSafari ? (
                <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  In macOS Safari, open <strong>File → Add to Dock…</strong> (or click the{' '}
                  <strong>Share</strong> button in the toolbar and choose <strong>Add to Dock</strong>) to run
                  EduPulse as a native Mac desktop app.
                </p>
              ) : (
                <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                  1. Tap the <strong>Share</strong> icon in Safari.
                  <br />
                  2. Scroll down and tap <strong>Add to Home Screen</strong> for full-screen access, alarms,
                  and offline study notes.
                </p>
              )}
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-4 w-full rounded-xl bg-slate-900 py-2.5 text-sm font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC<{
  onSyncOutbox?: () => void;
  lowBandwidthMode?: boolean;
}> = ({ onSyncOutbox, lowBandwidthMode = false }) => {
  const isOnline = useOnlineStatus();
  const [engineState, setEngineState] = useState<OfflineEngineState>(() => getOfflineEngineState());

  useEffect(() => {
    return subscribeOfflineEngine(setEngineState);
  }, []);

  const hasQueued = engineState.outboxCount > 0;
  const dataSaver = lowBandwidthMode || engineState.lowBandwidthMode;

  if (isOnline && !hasQueued) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`safe-bottom fixed bottom-20 left-4 z-50 flex max-w-[calc(100vw-2rem)] flex-wrap items-center gap-2.5 rounded-xl border px-3.5 py-2 text-xs font-medium text-white shadow-lg lg:bottom-4 ${
        isOnline
          ? 'border-blue-500/70 bg-blue-600'
          : 'border-amber-500/70 bg-amber-600'
      }`}
    >
      {isOnline ? (
        <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${engineState.syncing ? 'animate-spin motion-reduce:animate-none' : ''}`} />
      ) : (
        <WifiOff className="h-3.5 w-3.5 shrink-0" />
      )}
      <span className="min-w-0">
        {isOnline ? (
          <>
            Online ·{' '}
            <span className="font-mono font-semibold tabular-nums">{engineState.outboxCount}</span> queued item
            {engineState.outboxCount === 1 ? '' : 's'} ready to sync
          </>
        ) : (
          <>
            Offline Mode · Cached courses &amp; notes active
            {hasQueued && (
              <>
                {' '}
                · <span className="font-mono font-semibold tabular-nums">{engineState.outboxCount}</span> queued
              </>
            )}
            {dataSaver ? ' · Data Saver' : ''}
          </>
        )}
      </span>
      {isOnline && hasQueued && onSyncOutbox && (
        <button
          type="button"
          disabled={engineState.syncing}
          onClick={onSyncOutbox}
          className="shrink-0 whitespace-nowrap rounded-lg bg-white/20 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-white/30 disabled:opacity-50"
        >
          {engineState.syncing ? 'Syncing...' : 'Sync Now'}
        </button>
      )}
    </div>
  );
};

