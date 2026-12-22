import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Globe,
  RefreshCw,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import {
  connectWorkspaceScopes,
  getWorkspaceSyncDiagnostics,
  probeWorkspaceSyncHealth,
  subscribeWorkspaceSyncState,
  syncWorkspaceWithPerServiceFallback,
  WorkspaceScopeGroup,
  WorkspaceSyncDiagnosticsState,
} from '../../lib/firebase';
import { ToastKind } from '../../lib/roleTheme';

interface WorkspaceSyncDiagnosticsPanelProps {
  canConnectTier1: boolean;
  canConnectTier2: boolean;
  primaryButtonClass?: string;
  notify: (message: string, kind?: ToastKind) => void;
  onSyncUpdated?: () => void;
  compact?: boolean;
}

function formatExpiryLabel(expiresAt: number | null): string {
  if (!expiresAt) return 'Not authorized';
  const remainingMin = Math.round((expiresAt - Date.now()) / 60000);
  if (remainingMin <= 0) return 'Expired';
  return `${remainingMin}m left`;
}

export const WorkspaceSyncDiagnosticsPanel: React.FC<WorkspaceSyncDiagnosticsPanelProps> = ({
  canConnectTier1,
  canConnectTier2,
  primaryButtonClass = 'bg-blue-600 hover:bg-blue-700 text-white',
  notify,
  onSyncUpdated,
  compact = false,
}) => {
  const [diag, setDiag] = useState<WorkspaceSyncDiagnosticsState>(() =>
    getWorkspaceSyncDiagnostics()
  );
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [mapsHealth, setMapsHealth] = useState<{
    loading: boolean;
    ok: boolean;
    mapsConfigured: boolean;
  }>({ loading: true, ok: false, mapsConfigured: false });

  useEffect(() => {
    return subscribeWorkspaceSyncState((next) => setDiag(next));
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ok?: boolean; mapsConfigured?: boolean } | null) => {
        if (!active) return;
        setMapsHealth({
          loading: false,
          ok: Boolean(data?.ok),
          mapsConfigured: Boolean(data?.mapsConfigured),
        });
      })
      .catch(() => {
        if (!active) return;
        setMapsHealth({ loading: false, ok: false, mapsConfigured: false });
      });
    return () => {
      active = false;
    };
  }, []);

  const connectedCount = diag.services.filter(
    (s) => s.status === 'connected' || s.status === 'partial'
  ).length;
  const blockedCount = diag.services.filter((s) => s.status === 'blocked' || s.status === 'expired').length;

  const handleAutoFallbackSync = async () => {
    if (!canConnectTier1) {
      notify('Workspace sync is disabled by campus policy for this account.', 'error');
      return;
    }
    setBusyAction('fallback');
    try {
      const targetList: Array<
        Exclude<WorkspaceScopeGroup, 'all' | 'core_bundle' | 'tier1'>
      > = ['picker_drive', 'calendar', 'docs_forms', 'sheets', 'slides', 'tasks', 'classroom'];
      const res = await syncWorkspaceWithPerServiceFallback(targetList);
      onSyncUpdated?.();
      if (res.succeeded.length > 0) {
        notify(
          `Auto-Fallback Sync connected ${res.succeeded.length} Workspace service(s)${
            res.blocked.length > 0 ? ` (${res.blocked.length} skipped)` : ''
          }.`,
          res.blocked.length > 0 ? 'info' : 'success'
        );
      } else {
        notify(
          'No Workspace services could be authorized. Check popup blocker or domain policy.',
          'error'
        );
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Auto-Fallback Sync failed.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleProbeToken = async () => {
    setBusyAction('probe');
    try {
      const next = await probeWorkspaceSyncHealth();
      onSyncUpdated?.();
      if (next.lastError) {
        notify(next.lastError, 'info');
      } else {
        notify(
          `Live OAuth token verified: ${next.grantedScopes.length} Google scope(s) active.`,
          'success'
        );
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Token health probe failed.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleFullSync = async () => {
    if (!canConnectTier1) return;
    setBusyAction('full');
    try {
      await connectWorkspaceScopes('all');
      onSyncUpdated?.();
      const latest = getWorkspaceSyncDiagnostics();
      notify(
        latest.lastStepDownNotice || 'Full Google Workspace sync verified cleanly.',
        latest.lastStepDownNotice ? 'info' : 'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Workspace sync encountered an error.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSingleService = async (
    group: Exclude<WorkspaceScopeGroup, 'all' | 'core_bundle' | 'tier1'>,
    label: string,
    tier: 1 | 2
  ) => {
    if (tier === 1 && !canConnectTier1) return;
    if (tier === 2 && !canConnectTier2) return;
    setBusyAction(group);
    try {
      await connectWorkspaceScopes(group);
      onSyncUpdated?.();
      notify(`${label} connected and verified.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : `${label} sync skipped.`, 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const modeToneClass =
    diag.mode === 'FULL'
      ? 'text-emerald-700 dark:text-emerald-400'
      : diag.mode === 'AUTO_FALLBACK' || diag.mode === 'PARTIAL'
      ? 'text-blue-700 dark:text-blue-400'
      : diag.mode === 'ERROR'
      ? 'text-rose-700 dark:text-rose-400'
      : 'text-slate-600 dark:text-slate-400';

  const modeLabel =
    diag.mode === 'FULL'
      ? 'Full Suite Verified'
      : diag.mode === 'AUTO_FALLBACK'
      ? 'Auto-Fallback Active'
      : diag.mode === 'PARTIAL'
      ? 'Partial Suite Connected'
      : diag.mode === 'ERROR'
      ? 'Action Required'
      : 'Disconnected';

  return (
    <section
      aria-label="Workspace Sync Diagnostics and Recovery"
      className="rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Live Google Workspace Sync Diagnostics
            </h3>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Verifies granted Google OAuth scopes per service and isolates blocked permissions so working apps keep syncing.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2 text-[11px] font-bold">
          <span className={modeToneClass}>{modeLabel}</span>
          <span className="text-slate-300 dark:text-slate-700">|</span>
          <span className="tabular-nums text-slate-600 dark:text-slate-300">
            {connectedCount}/{diag.services.length} Ready
          </span>
        </div>
      </div>

      {/* Telemetry Summary Strip */}
      <div className="mt-4 grid grid-cols-3 gap-3 border-y border-slate-100 py-3 dark:border-slate-800">
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Verified Scopes
          </div>
          <div className="mt-0.5 text-sm font-bold tabular-nums text-slate-900 dark:text-white">
            {diag.grantedScopes.length}
          </div>
        </div>
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Session Token
          </div>
          <div className="mt-0.5 flex items-center gap-1 text-sm font-bold tabular-nums text-slate-900 dark:text-white">
            <Clock className="h-3.5 w-3.5 text-slate-400" />
            <span>{formatExpiryLabel(diag.tokenExpiresAt)}</span>
          </div>
        </div>
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Isolated Skips
          </div>
          <div
            className={`mt-0.5 text-sm font-bold tabular-nums ${
              blockedCount > 0
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-slate-900 dark:text-white'
            }`}
          >
            {blockedCount}
          </div>
        </div>
      </div>

      {/* Clear Error or Auto-Fallback Banner */}
      {(diag.lastError || diag.lastStepDownNotice) && (
        <div
          className={`mt-4 flex flex-col gap-2.5 rounded-xl border p-3.5 sm:flex-row sm:items-center sm:justify-between ${
            diag.lastError
              ? 'border-rose-200 bg-rose-50/80 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200'
              : 'border-blue-200 bg-blue-50/80 text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {diag.lastError ? (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
            )}
            <div className="space-y-0.5">
              <div className="text-[11px] font-bold">
                {diag.lastError ? 'Workspace Sync Recovery Available' : 'Per-Service Fallback Summary'}
              </div>
              <p className="text-[11px] leading-relaxed opacity-90">
                {diag.lastError || diag.lastStepDownNotice}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={!canConnectTier1 || busyAction !== null}
            onClick={() => void handleAutoFallbackSync()}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
          >
            <Wrench className="h-3.5 w-3.5" />
            <span>{busyAction === 'fallback' ? 'Recovering...' : 'Auto-Recover Sync'}</span>
          </button>
        </div>
      )}

      {/* Action Controls */}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!canConnectTier1 || busyAction !== null}
          onClick={() => void handleAutoFallbackSync()}
          className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-3.5 py-2 text-[11px] font-semibold transition disabled:opacity-50 ${primaryButtonClass}`}
        >
          <Wrench className="h-3.5 w-3.5" />
          <span>{busyAction === 'fallback' ? 'Running Auto-Fallback...' : 'Auto-Fallback Sync'}</span>
        </button>
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={() => void handleProbeToken()}
          className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3 py-2 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busyAction === 'probe' ? 'animate-spin' : ''}`} />
          <span>{busyAction === 'probe' ? 'Probing...' : 'Probe Live Token'}</span>
        </button>
        <button
          type="button"
          disabled={!canConnectTier1 || busyAction !== null}
          onClick={() => void handleFullSync()}
          className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3 py-2 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <span>{busyAction === 'full' ? 'Connecting All...' : 'Try Full Bundle'}</span>
        </button>
      </div>

      {/* Live Per-Service Sync Cards */}
      {!compact && (
        <div className="mt-4 grid gap-2.5 border-t border-slate-100 pt-4 sm:grid-cols-2 dark:border-slate-800">
          {diag.services.map((svc) => {
            const allowed = svc.tier === 1 ? canConnectTier1 : canConnectTier2;
            const isConnected = svc.status === 'connected';
            const isPartial = svc.status === 'partial';
            const isIssue = svc.status === 'blocked' || svc.status === 'expired';
            const statusText = isConnected
              ? 'Synced Live'
              : isPartial
              ? 'Partial Sync'
              : svc.status === 'blocked'
              ? 'Restricted'
              : svc.status === 'expired'
              ? 'Token Expired'
              : 'Not Linked';

            const statusColor = isConnected
              ? 'text-emerald-700 dark:text-emerald-400'
              : isPartial
              ? 'text-blue-700 dark:text-blue-400'
              : isIssue
              ? 'text-amber-700 dark:text-amber-400'
              : 'text-slate-500 dark:text-slate-400';

            const cardBorder = isConnected
              ? 'border-emerald-200/80 bg-emerald-50/40 dark:border-emerald-900/50 dark:bg-emerald-950/20'
              : isIssue
              ? 'border-amber-200/80 bg-amber-50/40 dark:border-amber-900/50 dark:bg-amber-950/20'
              : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40';

            return (
              <div
                key={svc.group}
                className={`flex flex-col justify-between gap-2.5 rounded-xl border p-3 transition ${cardBorder}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    {isConnected ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : isIssue ? (
                      <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    ) : (
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-slate-300 dark:bg-slate-700" />
                    )}
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-slate-900 dark:text-slate-100">
                        {svc.label}
                      </div>
                      <div className={`text-[10px] font-semibold ${statusColor}`}>
                        {statusText} · <span className="tabular-nums">{svc.grantedCount}/{svc.requiredCount} scopes</span>
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                    Tier {svc.tier}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                    {!allowed
                      ? 'Disabled by campus policy'
                      : isConnected
                      ? 'OAuth active'
                      : 'Click to authorize'}
                  </span>
                  <button
                    type="button"
                    disabled={!allowed || busyAction !== null}
                    onClick={() => void handleSingleService(svc.group, svc.label, svc.tier)}
                    className={`whitespace-nowrap shrink-0 rounded-lg border px-2.5 py-1 text-[10px] font-semibold transition disabled:opacity-40 ${
                      isConnected
                        ? 'border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300'
                        : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    {busyAction === svc.group
                      ? 'Syncing...'
                      : isConnected
                      ? 'Re-Verify'
                      : isIssue
                      ? 'Reconnect'
                      : 'Connect'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Read-only Google Maps Platform Live Health Strip */}
      <div
        className={`mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 ${
          mapsHealth.loading
            ? 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/40'
            : mapsHealth.ok && mapsHealth.mapsConfigured
            ? 'border-emerald-200/80 bg-emerald-50/40 dark:border-emerald-900/50 dark:bg-emerald-950/20'
            : 'border-amber-200/80 bg-amber-50/40 dark:border-amber-900/50 dark:bg-amber-950/20'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          <Globe
            className={`h-4 w-4 shrink-0 ${
              mapsHealth.loading
                ? 'text-slate-400'
                : mapsHealth.ok && mapsHealth.mapsConfigured
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-amber-600 dark:text-amber-400'
            }`}
          />
          <div className="min-w-0">
            <div className="truncate font-semibold text-slate-900 dark:text-slate-100">
              Google Maps Platform
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400">
              Global world map · Road, Satellite, Hybrid & Terrain layers
            </div>
          </div>
        </div>
        <span
          className={`shrink-0 text-[11px] font-bold ${
            mapsHealth.loading
              ? 'text-slate-500 dark:text-slate-400'
              : mapsHealth.ok && mapsHealth.mapsConfigured
              ? 'text-emerald-700 dark:text-emerald-400'
              : 'text-amber-700 dark:text-amber-400'
          }`}
        >
          {mapsHealth.loading
            ? 'Checking...'
            : mapsHealth.ok && mapsHealth.mapsConfigured
            ? 'Configured & Ready'
            : 'Pending Setup'}
        </span>
      </div>
    </section>
  );
};
