import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  applyUpdateNow,
  AppUpdateSnapshot,
  checkForUpdatesNow,
  clearSnoozedUpdates,
  clearUpdatePreview,
  deferUpdate,
  getAppUpdateSnapshot,
  PendingAppUpdate,
  setAutoStageOfflinePreference,
  subscribeAppUpdate,
  triggerUpdatePreview,
} from '../lib/appUpdateEngine';
import {
  APP_VERSION,
  BUILTIN_RELEASE_GROUPS,
  CURRENT_RELEASE_SUMMARY,
} from '../lib/appVersion';
import { formatReleaseTimestamp } from '../lib/appReleasesService';
import {
  getOfflineEngineState,
  subscribeOfflineEngine,
} from '../lib/offlineSyncEngine';
import { AppReleaseCategory, AppReleaseSeverity } from '../types/academic';

function categoryLabel(category: AppReleaseCategory): string {
  switch (category) {
    case 'BUILD_ASSET':
      return 'App Build';
    case 'SECURITY_URGENT':
      return 'Security Alert';
    case 'DATA_REFRESH':
      return 'Data Refresh';
    default:
      return 'Release Update';
  }
}

function accentClasses(severity: AppReleaseSeverity, offlineStaged: boolean): {
  strip: string;
  iconWrap: string;
  metaText: string;
  button: string;
} {
  if (severity === 'URGENT') {
    return {
      strip: 'bg-rose-600',
      iconWrap: 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
      metaText: 'text-rose-700 dark:text-rose-400',
      button: 'bg-rose-600 text-white hover:bg-rose-700',
    };
  }
  if (offlineStaged) {
    return {
      strip: 'bg-amber-500',
      iconWrap: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
      metaText: 'text-amber-700 dark:text-amber-400',
      button: 'bg-amber-600 text-white hover:bg-amber-700',
    };
  }
  if (severity === 'RECOMMENDED') {
    return {
      strip: 'bg-blue-600',
      iconWrap: 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300',
      metaText: 'text-blue-700 dark:text-blue-400',
      button: 'bg-blue-600 text-white hover:bg-blue-700',
    };
  }
  return {
    strip: 'bg-teal-600',
    iconWrap: 'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300',
    metaText: 'text-teal-700 dark:text-teal-400',
    button: 'bg-teal-600 text-white hover:bg-teal-700',
  };
}

function actionLabel(update: PendingAppUpdate, isOnline: boolean): string {
  if (update.isPreview) return 'Got It';
  if (update.actionMode === 'NOTICE_ONLY') return 'Mark Read';
  if (update.actionMode === 'REFRESH_DATA') {
    return isOnline ? 'Refresh Data' : 'Stage Refresh';
  }
  if (!isOnline) {
    return update.offlineReady && !update.requiresOnline ? 'Apply Offline' : 'Stage Update';
  }
  return update.queuedForOnline ? 'Finish Update' : 'Update Now';
}

function UpdateIcon({ update, className }: { update: PendingAppUpdate; className?: string }) {
  if (update.severity === 'URGENT' || update.category === 'SECURITY_URGENT') {
    return <ShieldAlert className={className} />;
  }
  if (update.category === 'DATA_REFRESH') {
    return <RefreshCw className={className} />;
  }
  if (update.category === 'BUILD_ASSET') {
    return <ArrowDownToLine className={className} />;
  }
  return <Sparkles className={className} />;
}

export const AppUpdateToastBanner: React.FC<{
  beforeReload?: () => Promise<void>;
  onDataRefresh?: () => Promise<void> | void;
  notify?: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}> = ({ beforeReload, onDataRefresh, notify }) => {
  const [snap, setSnap] = useState<AppUpdateSnapshot>(() => getAppUpdateSnapshot());
  const [outboxCount, setOutboxCount] = useState<number>(() => getOfflineEngineState().outboxCount);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => subscribeAppUpdate(setSnap), []);
  useEffect(() => subscribeOfflineEngine((s) => setOutboxCount(s.outboxCount)), []);

  const active = snap.activePrompt;
  useEffect(() => {
    setExpanded(false);
  }, [active?.key]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (active.isPreview) {
          clearUpdatePreview();
        } else {
          deferUpdate(active.key);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active]);

  if (!active) return null;

  const isOfflineStaged = active.queuedForOnline || (!snap.isOnline && active.offlineReady);
  const offlineBannerVisible = !snap.isOnline || outboxCount > 0;
  const accent = accentClasses(active.severity, isOfflineStaged);
  const btnText = snap.applying ? 'Updating...' : actionLabel(active, snap.isOnline);
  const isBuiltinPreview = Boolean(active.isPreview && active.version === APP_VERSION);
  const hasNotes = isBuiltinPreview || active.notes.length > 0;

  const handleApply = async () => {
    const res = await applyUpdateNow(active.key, { beforeReload, onDataRefresh });
    if (notify) {
      notify(res.message, res.applied ? 'success' : res.staged ? 'info' : 'error');
    }
  };

  const handleLater = () => {
    deferUpdate(active.key);
    if (notify) {
      notify(
        active.isPreview
          ? `Closed v${active.version} notification preview.`
          : active.severity === 'URGENT'
            ? 'Alert snoozed for 15 minutes. Open Settings > App Updates anytime.'
            : 'Update deferred. Install anytime in Settings > App Updates.',
        'info'
      );
    }
  };

  return (
    <aside
      role="status"
      aria-live={active.severity === 'URGENT' && !active.isPreview ? 'assertive' : 'polite'}
      aria-label={active.title}
      className={`safe-bottom fixed right-4 z-50 w-[min(calc(100vw-2rem),396px)] overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl transition-[bottom,transform,opacity] duration-200 ease-out dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 lg:bottom-4 ${
        offlineBannerVisible ? 'bottom-36 sm:bottom-32' : 'bottom-20'
      }`}
    >
      <div className={`h-[3px] w-full ${accent.strip}`} />
      <div className="p-4">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex min-w-0 items-start gap-2.5">
            <div
              className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${accent.iconWrap}`}
            >
              <UpdateIcon
                update={active}
                className={`h-4 w-4 ${snap.applying ? 'animate-spin motion-reduce:animate-none' : ''}`}
              />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <span className={accent.metaText}>{categoryLabel(active.category)}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[10px] font-semibold tabular-nums text-slate-700 dark:text-slate-300">
                  v{active.version}
                </span>
                {active.isPreview && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-blue-700 dark:text-blue-300">Preview</span>
                  </>
                )}
                {active.queuedForOnline ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-300">
                      <Clock className="h-3 w-3" />
                      <span>Staged</span>
                    </span>
                  </>
                ) : active.offlineReady && !snap.isOnline ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-300">
                      <WifiOff className="h-3 w-3" />
                      <span>Offline Ready</span>
                    </span>
                  </>
                ) : null}
              </div>
              <h3 className="mt-1 font-display text-sm font-bold leading-snug text-slate-900 dark:text-white">
                {active.title}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLater}
            aria-label={active.isPreview ? 'Close update preview' : 'Snooze update prompt'}
            title={active.isPreview ? 'Close preview' : 'Remind me later'}
            className="shrink-0 rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          {active.summary}
        </p>

        {!snap.isOnline && active.requiresOnline && !active.queuedForOnline && (
          <div className="mt-2.5 flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50/80 px-2.5 py-1.5 text-[11px] font-medium text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/35 dark:text-amber-200">
            <WifiOff className="h-3.5 w-3.5 shrink-0" />
            <span>Offline — staging now applies automatically once reconnected.</span>
          </div>
        )}

        {expanded && hasNotes && (
          <div className="mt-3 max-h-56 space-y-2.5 overflow-y-auto rounded-xl border border-slate-200/80 bg-slate-50/80 p-3 text-[11px] text-slate-700 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-300">
            {isBuiltinPreview ? (
              BUILTIN_RELEASE_GROUPS.map((grp) => (
                <div key={grp.group}>
                  <div className="font-semibold text-slate-900 dark:text-white">{grp.group}</div>
                  <ul className="mt-1 space-y-1">
                    {grp.items.map((item, idx) => (
                      <li key={idx} className="leading-relaxed text-slate-600 dark:text-slate-300">
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            ) : (
              <ul className="space-y-1.5">
                {active.notes.map((note, idx) => (
                  <li key={idx} className="leading-relaxed">
                    {note}
                  </li>
                ))}
              </ul>
            )}
            {active.publishedByName && (
              <div className="border-t border-slate-200/80 pt-1.5 font-mono text-[10px] tabular-nums text-slate-500 dark:border-slate-800 dark:text-slate-400">
                Source: {active.publishedByName}
              </div>
            )}
          </div>
        )}

        <div className="mt-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {hasNotes && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {expanded ? (
                  <ChevronUp className="h-3.5 w-3.5" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" />
                )}
                <span>{expanded ? 'Hide Notes' : "What's New"}</span>
              </button>
            )}
            {!active.isPreview && (
              <button
                type="button"
                disabled={snap.applying}
                onClick={handleLater}
                className="shrink-0 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Later
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={snap.applying}
            onClick={() => void handleApply()}
            className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-1.5 text-xs font-semibold transition disabled:opacity-60 ${accent.button}`}
          >
            {snap.applying ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin motion-reduce:animate-none" />
            ) : active.isPreview || active.actionMode === 'NOTICE_ONLY' ? (
              <CheckCircle2 className="h-3.5 w-3.5" />
            ) : (
              <ArrowDownToLine className="h-3.5 w-3.5" />
            )}
            <span>{btnText}</span>
          </button>
        </div>
      </div>
    </aside>
  );
};

export const AppUpdatesSettingsPanel: React.FC<{
  beforeReload?: () => Promise<void>;
  onDataRefresh?: () => Promise<void> | void;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  isManager?: boolean;
  onOpenManagerConsole?: () => void;
}> = ({ beforeReload, onDataRefresh, notify, isManager = false, onOpenManagerConsole }) => {
  const [snap, setSnap] = useState<AppUpdateSnapshot>(() => getAppUpdateSnapshot());

  useEffect(() => subscribeAppUpdate(setSnap), []);

  const handleManualCheck = async () => {
    const res = await checkForUpdatesNow({ manual: true });
    notify(res.message, res.found ? 'info' : 'success');
  };

  const handlePreviewPopup = (mode: 'standard' | 'offline_staged' | 'urgent' = 'standard') => {
    triggerUpdatePreview(mode);
    notify(`Previewing EduPulse v${APP_VERSION} update popup.`, 'info');
  };

  return (
    <div className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6 text-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <ArrowDownToLine className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              App Updates &amp; Offline Staging
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Check live builds, preview the v{APP_VERSION} release popup, manage offline staging, and review system release notes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handlePreviewPopup('standard')}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-950/70"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>Preview Popup</span>
          </button>
          {isManager && onOpenManagerConsole && (
            <button
              type="button"
              onClick={onOpenManagerConsole}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Bell className="h-3.5 w-3.5" />
              <span>Release Console</span>
            </button>
          )}
          <button
            type="button"
            disabled={snap.checking}
            onClick={() => void handleManualCheck()}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-slate-200"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${snap.checking ? 'animate-spin motion-reduce:animate-none' : ''}`} />
            <span>{snap.checking ? 'Checking...' : 'Check for Updates'}</span>
          </button>
        </div>
      </div>

      {/* Status KPI Row */}
      <div className="grid items-stretch gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex h-full flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Installed Version</span>
          <span className="mt-1.5 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white">
            v{snap.currentVersion}
          </span>
          <span className="mt-1 truncate font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
            {snap.runningBuildId || 'Baseline syncing'}
          </span>
        </div>

        <div className="flex h-full flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Connection</span>
          <span
            className={`mt-1.5 inline-flex items-center gap-1.5 text-sm font-bold ${
              snap.isOnline ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {snap.isOnline ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
            <span>{snap.isOnline ? 'Online' : 'Offline Mode'}</span>
          </span>
          <span className="mt-1 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
            Checked: {snap.lastCheckedAt ? new Date(snap.lastCheckedAt).toLocaleTimeString() : 'Not yet'}
          </span>
        </div>

        <div className="flex h-full flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Offline Asset Cache</span>
          <span className="mt-1.5 text-sm font-bold text-slate-900 dark:text-white">
            {snap.swNeedsRefresh
              ? 'Update Cached'
              : snap.swOfflineReady
                ? 'Ready Offline'
                : snap.swRegistered
                  ? 'Active'
                  : 'Standard'}
          </span>
          <span className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
            Outbox &amp; notes stay protected
          </span>
        </div>

        <div className="flex h-full flex-col justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Pending Queue</span>
          <span className="mt-1.5 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white">
            {snap.allPendingUpdates.length}
          </span>
          <span className="mt-1 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
            {snap.stagedCount} staged · {snap.snoozedCount} deferred
          </span>
        </div>
      </div>

      {/* Controls & Preview Modes */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/50">
        <label className="flex cursor-pointer items-center gap-3">
          <input
            type="checkbox"
            checked={snap.autoStageOffline}
            onChange={(e) => {
              setAutoStageOfflinePreference(e.target.checked);
              notify(
                e.target.checked
                  ? 'Automatic offline update staging enabled.'
                  : 'Automatic offline update staging paused.',
                'info'
              );
            }}
          />
          <span>
            <span className="block font-semibold text-slate-900 dark:text-white">
              Stage updates automatically for offline use
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Downloads updated app files quietly in the background and waits for your approval to reload.
            </span>
          </span>
        </label>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handlePreviewPopup('offline_staged')}
            className="shrink-0 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            Preview Offline State
          </button>
          <button
            type="button"
            onClick={() => handlePreviewPopup('urgent')}
            className="shrink-0 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            Preview Urgent Alert
          </button>
          {snap.snoozedCount > 0 && (
            <button
              type="button"
              onClick={() => {
                clearSnoozedUpdates();
                notify('Deferred update reminders restored.', 'info');
              }}
              className="shrink-0 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              Restore {snap.snoozedCount} Deferred
            </button>
          )}
        </div>
      </div>

      {snap.lastStatusMessage && (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-medium text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300">
          {snap.allPendingUpdates.length > 0 && !snap.isPreviewPrompt ? (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          )}
          <span>{snap.lastStatusMessage}</span>
        </div>
      )}

      {/* Pending / Staged Updates List */}
      {snap.allPendingUpdates.length > 0 && (
        <div className="space-y-2.5">
          <h3 className="text-xs font-bold text-slate-900 dark:text-white">
            Available &amp; Staged Updates ({snap.allPendingUpdates.length})
          </h3>
          <div className="space-y-2">
            {snap.allPendingUpdates.map((item) => {
              const accent = accentClasses(item.severity, item.queuedForOnline);
              return (
                <div
                  key={item.key}
                  className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      <span className={accent.metaText}>{categoryLabel(item.category)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[10px] font-semibold tabular-nums">
                        v{item.version}
                      </span>
                      {item.queuedForOnline && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-amber-700 dark:text-amber-300">
                            Staged for reconnect
                          </span>
                        </>
                      )}
                    </div>
                    <div className="mt-1 font-semibold text-slate-900 dark:text-white">{item.title}</div>
                    <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">{item.summary}</p>
                    {item.notes.length > 0 && (
                      <ul className="mt-1.5 space-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {item.notes.map((n, i) => (
                          <li key={i}>{n}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={snap.applying}
                    onClick={async () => {
                      const res = await applyUpdateNow(item.key, { beforeReload, onDataRefresh });
                      notify(res.message, res.applied ? 'success' : res.staged ? 'info' : 'error');
                    }}
                    className={`shrink-0 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold disabled:opacity-50 ${accent.button}`}
                  >
                    {actionLabel(item, snap.isOnline)}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Built-In What's New in v2.1.0 */}
      <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold text-slate-900 dark:text-white">
              What&apos;s New in EduPulse v{APP_VERSION}
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {CURRENT_RELEASE_SUMMARY}
            </p>
          </div>
          <span className="font-mono text-[10px] font-semibold tabular-nums text-blue-700 dark:text-blue-400">
            Current Build · v{APP_VERSION}
          </span>
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {BUILTIN_RELEASE_GROUPS.map((grp) => (
            <div
              key={grp.group}
              className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5 dark:border-slate-800 dark:bg-slate-950/40"
            >
              <div className="font-semibold text-slate-900 dark:text-white">{grp.group}</div>
              <ul className="mt-1.5 space-y-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                {grp.items.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>

      {/* Recent Live Release History */}
      <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
        <h3 className="text-xs font-bold text-slate-900 dark:text-white">
          Published Release History ({snap.releases.filter((r) => r.status === 'ACTIVE').length})
        </h3>
        {snap.releases.length === 0 ? (
          <p className="mt-2 rounded-xl border border-dashed border-slate-200 px-4 py-4 text-center text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
            No additional manager-published notices yet. New releases will appear here and trigger the compact update toast automatically.
          </p>
        ) : (
          <div className="mt-2.5 space-y-2">
            {snap.releases.slice(0, 6).map((rel) => (
              <div
                key={rel.id}
                className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3 dark:border-slate-800 dark:bg-slate-950/40"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[11px] font-bold tabular-nums text-slate-900 dark:text-white">
                      v{rel.version}
                    </span>
                    <span className="font-semibold text-slate-900 dark:text-white">{rel.title}</span>
                  </div>
                  <span className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                    {formatReleaseTimestamp(rel.updatedAt || rel.createdAt)}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">{rel.summary}</p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
