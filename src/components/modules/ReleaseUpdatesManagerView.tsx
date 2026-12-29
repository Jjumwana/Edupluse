import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowDownToLine,
  Bell,
  CheckCircle2,
  Eye,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { TabHeroBanner } from '../MemphisIllustration';
import {
  deleteAppRelease,
  formatReleaseTimestamp,
  publishAppRelease,
  rebroadcastAppRelease,
  setAppReleaseStatus,
} from '../../lib/appReleasesService';
import {
  AppUpdateSnapshot,
  checkForUpdatesNow,
  getAppUpdateSnapshot,
  subscribeAppUpdate,
  triggerUpdatePreview,
} from '../../lib/appUpdateEngine';
import { APP_VERSION } from '../../lib/appVersion';
import { FIRESTORE_DATABASE_ID } from '../../lib/firebase';
import {
  AppReleaseActionMode,
  AppReleaseCategory,
  AppReleaseRecord,
  AppReleaseSeverity,
  AppReleaseTargetRole,
  UserProfile,
} from '../../types/academic';

const ROLE_OPTIONS: { value: AppReleaseTargetRole; label: string }[] = [
  { value: 'ALL', label: 'All Portals' },
  { value: 'STUDENT', label: 'Students' },
  { value: 'TEACHER', label: 'Teachers' },
  { value: 'ADMINISTRATOR', label: 'Admins' },
  { value: 'MANAGER', label: 'Managers' },
  { value: 'PARENT', label: 'Parents' },
];

const PRESETS: Array<{
  label: string;
  version: string;
  title: string;
  summary: string;
  category: AppReleaseCategory;
  severity: AppReleaseSeverity;
  actionMode: AppReleaseActionMode;
  requiresOnline: boolean;
  notes: string;
}> = [
  {
    label: 'Feature Release',
    version: '2.1.0',
    title: 'New EduPulse Portal Improvements',
    summary: 'Fresh alignment polish, faster module loading, and improved mobile navigation are now live.',
    category: 'RELEASE_NOTICE',
    severity: 'RECOMMENDED',
    actionMode: 'RELOAD_APP',
    requiresOnline: false,
    notes: 'Grouped sidebars across Teacher and Manager portals\nDedicated mobile quick-access navigation\nImproved offline update staging support',
  },
  {
    label: 'Urgent Security',
    version: '2.1.1',
    title: 'Important Security & Session Update',
    summary: 'Please update when ready to apply the latest privacy, token, and cache safeguards.',
    category: 'SECURITY_URGENT',
    severity: 'URGENT',
    actionMode: 'RELOAD_APP',
    requiresOnline: false,
    notes: 'Refreshes app shell security protections\nKeeps saved notes and queued offline items intact',
  },
  {
    label: 'Data Refresh',
    version: APP_VERSION,
    title: 'New Campus Records Available',
    summary: 'Updated timetables, fee schedules, or notices have been published. Refresh to load the latest view.',
    category: 'DATA_REFRESH',
    severity: 'INFO',
    actionMode: 'REFRESH_DATA',
    requiresOnline: true,
    notes: 'Syncs latest announcements and directory data without restarting your browser',
  },
  {
    label: 'Maintenance Notice',
    version: APP_VERSION,
    title: 'Brief Scheduled Maintenance Window',
    summary: 'Cloud sync may pause briefly for upgrades. Offline notes and cached views remain fully usable.',
    category: 'SECURITY_URGENT',
    severity: 'URGENT',
    actionMode: 'NOTICE_ONLY',
    requiresOnline: false,
    notes: 'Estimated duration: under 10 minutes\nQueued offline actions will sync automatically afterward',
  },
];

export const ReleaseUpdatesManagerView: React.FC<{
  user: UserProfile;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  askConfirm?: (cfg: {
    title: string;
    description: string;
    confirmLabel?: string;
    variant?: 'danger' | 'primary';
    onConfirm: () => Promise<void> | void;
  }) => void;
  feedError?: string | null;
}> = ({ user, notify, askConfirm, feedError }) => {
  const [snap, setSnap] = useState<AppUpdateSnapshot>(() => getAppUpdateSnapshot());
  const [version, setVersion] = useState('2.1.0');
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [notesText, setNotesText] = useState('');
  const [category, setCategory] = useState<AppReleaseCategory>('RELEASE_NOTICE');
  const [severity, setSeverity] = useState<AppReleaseSeverity>('RECOMMENDED');
  const [actionMode, setActionMode] = useState<AppReleaseActionMode>('RELOAD_APP');
  const [requiresOnline, setRequiresOnline] = useState(false);
  const [minSupportedVersion, setMinSupportedVersion] = useState('');
  const [targetRoles, setTargetRoles] = useState<AppReleaseTargetRole[]>(['ALL']);
  const [publishing, setPublishing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'ARCHIVED'>('ALL');

  useEffect(() => subscribeAppUpdate(setSnap), []);

  const toggleRole = (role: AppReleaseTargetRole) => {
    if (role === 'ALL') {
      setTargetRoles(['ALL']);
      return;
    }
    setTargetRoles((prev) => {
      const withoutAll = prev.filter((r) => r !== 'ALL');
      if (withoutAll.includes(role)) {
        const next = withoutAll.filter((r) => r !== role);
        return next.length === 0 ? ['ALL'] : next;
      }
      return [...withoutAll, role];
    });
  };

  const applyPreset = (preset: (typeof PRESETS)[number]) => {
    setVersion(preset.version);
    setTitle(preset.title);
    setSummary(preset.summary);
    setCategory(preset.category);
    setSeverity(preset.severity);
    setActionMode(preset.actionMode);
    setRequiresOnline(preset.requiresOnline);
    setNotesText(preset.notes);
  };

  const parsedNotes = useMemo(
    () =>
      notesText
        .split('\n')
        .map((line) => line.replace(/^[-*•]\s*/, '').trim())
        .filter(Boolean)
        .slice(0, 20),
    [notesText]
  );

  const activeReleases = snap.releases.filter((r) => r.status === 'ACTIVE');
  const urgentActiveCount = activeReleases.filter((r) => r.severity === 'URGENT').length;

  const filteredReleases = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return snap.releases.filter((rel) => {
      if (statusFilter !== 'ALL' && rel.status !== statusFilter) return false;
      if (!q) return true;
      return (
        rel.title.toLowerCase().includes(q) ||
        rel.version.toLowerCase().includes(q) ||
        rel.summary.toLowerCase().includes(q) ||
        rel.category.toLowerCase().includes(q)
      );
    });
  }, [snap.releases, searchQuery, statusFilter]);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!version.trim() || !title.trim() || !summary.trim()) {
      notify('Please enter a version, title, and summary before publishing.', 'error');
      return;
    }
    setPublishing(true);
    try {
      await publishAppRelease(user, {
        version,
        title,
        summary,
        notes: parsedNotes,
        category,
        severity,
        targetRoles,
        actionMode,
        requiresOnline,
        minSupportedVersion: minSupportedVersion.trim() || undefined,
      });
      setTitle('');
      setSummary('');
      setNotesText('');
      setMinSupportedVersion('');
      notify(`Published live update v${version.trim()} to ${targetRoles.join(', ')}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to publish update notice.', 'error');
    } finally {
      setPublishing(false);
    }
  };

  const handleToggleArchive = async (rel: AppReleaseRecord) => {
    const nextStatus = rel.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE';
    setBusyId(rel.id);
    try {
      await setAppReleaseStatus(rel.id, nextStatus);
      notify(
        nextStatus === 'ARCHIVED'
          ? `Archived v${rel.version} ("${rel.title}").`
          : `Restored v${rel.version} live to portals.`,
        'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to update release status.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRebroadcast = async (rel: AppReleaseRecord) => {
    setBusyId(rel.id);
    try {
      await rebroadcastAppRelease(rel.id);
      notify(`Re-broadcasted v${rel.version} live to active users.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to re-broadcast release.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = (rel: AppReleaseRecord) => {
    const doDelete = async () => {
      setBusyId(rel.id);
      try {
        await deleteAppRelease(rel.id);
        notify(`Deleted release notice "${rel.title}".`, 'success');
      } catch (err: unknown) {
        notify(err instanceof Error ? err.message : 'Unable to delete release notice.', 'error');
      } finally {
        setBusyId(null);
      }
    };
    if (askConfirm) {
      askConfirm({
        title: 'Delete Release Notice',
        description: `Permanently remove "${rel.title}" (v${rel.version}) from release history? Users who already saw it won't be affected.`,
        confirmLabel: 'Delete Notice',
        variant: 'danger',
        onConfirm: doDelete,
      });
    } else {
      void doDelete();
    }
  };

  const previewAccent =
    severity === 'URGENT'
      ? 'border-rose-300 dark:border-rose-800'
      : severity === 'RECOMMENDED'
      ? 'border-blue-300 dark:border-blue-800'
      : 'border-teal-300 dark:border-teal-800';
  const previewStrip =
    severity === 'URGENT' ? 'bg-rose-600' : severity === 'RECOMMENDED' ? 'bg-blue-600' : 'bg-teal-600';
  const previewBtn =
    severity === 'URGENT'
      ? 'bg-rose-600 text-white'
      : severity === 'RECOMMENDED'
      ? 'bg-blue-600 text-white'
      : 'bg-teal-600 text-white';

  return (
    <div className="space-y-6">
      <TabHeroBanner
        scene="release_updates"
        portalRole="MANAGER"
        eyebrow="Manager Portal · Live & Offline Rollout Control"
        title="Release Updates Console"
        subtitle="Publish live app updates, urgent security/maintenance notices, and data refresh prompts across all connected portals and offline-staged devices."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                triggerUpdatePreview('standard');
                notify(`Previewing EduPulse v${APP_VERSION} update popup.`, 'info');
              }}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-950/70"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>Preview Popup</span>
            </button>
            <button
              type="button"
              disabled={snap.checking}
              onClick={async () => {
                const res = await checkForUpdatesNow({ manual: true });
                notify(res.message, res.found ? 'info' : 'success');
              }}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${snap.checking ? 'animate-spin motion-reduce:animate-none' : ''}`} />
              <span>Check Server Build</span>
            </button>
          </div>
        }
      />

      {feedError && (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50/90 px-4 py-3 text-xs text-amber-950 dark:border-amber-800/80 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <div className="font-semibold">Live release feed awaiting Firestore rules sync</div>
          <p className="mt-1 leading-relaxed text-amber-900/90 dark:text-amber-200/90">
            {feedError} Target database:{' '}
            <span className="font-mono">{FIRESTORE_DATABASE_ID}</span>. Publish the updated{' '}
            <span className="font-mono">firestore.rules</span> to that database in Firebase Console to enable publishing and syncing live release notices.
          </p>
        </div>
      )}

      {/* KPI Row */}
      <div className="grid items-stretch gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex h-full flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Live Notices</span>
          <span className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {activeReleases.length}
          </span>
          <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {snap.releases.length} total recorded
          </span>
        </div>

        <div className="flex h-full flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Urgent Active Alerts</span>
          <span className="mt-2 font-mono text-2xl font-bold tabular-nums text-rose-600 dark:text-rose-400">
            {urgentActiveCount}
          </span>
          <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            15-min snooze reminder cycle
          </span>
        </div>

        <div className="flex h-full flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Running Build</span>
          <span className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            v{snap.currentVersion}
          </span>
          <span className="mt-1 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {snap.latestServerBuildId || snap.runningBuildId || 'Local runtime'}
          </span>
        </div>

        <div className="flex h-full flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Offline Cache Engine</span>
          <span className="mt-2 text-lg font-bold text-emerald-700 dark:text-emerald-400">
            {snap.swOfflineReady ? 'Ready' : snap.swRegistered ? 'Active' : 'Standard'}
          </span>
          <span className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Prompt-driven SW mode
          </span>
        </div>
      </div>

      {/* Compose + Live Toast Preview */}
      <div className="grid items-stretch gap-5 lg:grid-cols-12">
        <form
          onSubmit={handlePublish}
          className="flex h-full flex-col justify-between space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-7 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  Publish Live Release Update
                </h2>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => applyPreset(p)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">Version</label>
                <input
                  required
                  value={version}
                  maxLength={40}
                  onChange={(e) => setVersion(e.target.value)}
                  placeholder="2.1.0"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">Headline</label>
                <input
                  required
                  value={title}
                  maxLength={120}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Live Portal Alignment & Offline Update Ready"
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">Summary</label>
              <textarea
                required
                rows={2}
                maxLength={400}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Short plain-language explanation shown inside the non-blocking update banner..."
                className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as AppReleaseCategory)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="RELEASE_NOTICE">Release Notice</option>
                  <option value="BUILD_ASSET">App Build &amp; Assets</option>
                  <option value="SECURITY_URGENT">Security / Maintenance</option>
                  <option value="DATA_REFRESH">Data Refresh</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">Severity</label>
                <select
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as AppReleaseSeverity)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="INFO">Info (Standard)</option>
                  <option value="RECOMMENDED">Recommended</option>
                  <option value="URGENT">Urgent Alert</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">Button Action</label>
                <select
                  value={actionMode}
                  onChange={(e) => setActionMode(e.target.value as AppReleaseActionMode)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="RELOAD_APP">Update &amp; Reload App</option>
                  <option value="REFRESH_DATA">Refresh Data Only</option>
                  <option value="NOTICE_ONLY">Read &amp; Acknowledge</option>
                </select>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block font-semibold text-slate-700 dark:text-slate-300">
                Target Portals
              </label>
              <div className="flex flex-wrap gap-1.5">
                {ROLE_OPTIONS.map((opt) => {
                  const selected = targetRoles.includes(opt.value);
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => toggleRole(opt.value)}
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                        selected
                          ? 'border-indigo-500 bg-indigo-600 text-white'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-300">
                Release Notes (one bullet per line)
              </label>
              <textarea
                rows={3}
                value={notesText}
                onChange={(e) => setNotesText(e.target.value)}
                placeholder={'Added offline update staging\nImproved navigation alignment\nFixed mobile quick-bar tabs'}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex cursor-pointer items-center gap-2 font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={requiresOnline}
                  onChange={(e) => setRequiresOnline(e.target.checked)}
                />
                <span>Requires online connection to apply (stage if offline)</span>
              </label>
              <input
                value={minSupportedVersion}
                maxLength={40}
                onChange={(e) => setMinSupportedVersion(e.target.value)}
                placeholder="Min version (optional)"
                className="w-40 rounded-lg border border-slate-200 px-2.5 py-1.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="flex items-center justify-end border-t border-slate-100 pt-3 dark:border-slate-800">
            <button
              type="submit"
              disabled={publishing}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{publishing ? 'Publishing Live...' : 'Publish Live Update'}</span>
            </button>
          </div>
        </form>

        {/* Live Toast Preview */}
        <div className="flex h-full flex-col justify-between rounded-2xl border border-slate-200 bg-slate-50/70 p-5 text-xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-950/60">
          <div>
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Live User Toast Preview
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Preview of the non-blocking banner pushed live to {targetRoles.join(', ')}.
            </p>

            <div className={`mt-5 overflow-hidden rounded-2xl border bg-white shadow-lg dark:bg-slate-900 ${previewAccent}`}>
              <div className={`h-1 w-full ${previewStrip}`} />
              <div className="p-4">
                <div className="flex items-start gap-2.5">
                  <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800">
                    {severity === 'URGENT' ? (
                      <ShieldAlert className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                    ) : category === 'DATA_REFRESH' ? (
                      <RefreshCw className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                    ) : (
                      <Sparkles className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      <span className="text-slate-700 dark:text-slate-200">
                        {category.replace('_', ' ')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono text-[10px] font-semibold tabular-nums">
                        v{version || APP_VERSION}
                      </span>
                    </div>
                    <h3 className="mt-1 font-display text-sm font-bold text-slate-900 dark:text-white">
                      {title || 'Your update headline appears here'}
                    </h3>
                  </div>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {summary || 'Users see this calm, non-blocking prompt anywhere in EduPulse without losing drafts or interrupting active work.'}
                </p>
                {parsedNotes.length > 0 && (
                  <ul className="mt-2.5 list-disc space-y-0.5 rounded-xl bg-slate-50 px-5 py-2 text-[11px] text-slate-600 dark:bg-slate-950/60 dark:text-slate-300">
                    {parsedNotes.slice(0, 4).map((note, idx) => (
                      <li key={idx}>{note}</li>
                    ))}
                  </ul>
                )}
                <div className="mt-3 flex items-center justify-end gap-2">
                  <span className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200">
                    Later
                  </span>
                  <span className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold ${previewBtn}`}>
                    {actionMode === 'NOTICE_ONLY' ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowDownToLine className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {actionMode === 'NOTICE_ONLY'
                        ? 'Mark Read'
                        : actionMode === 'REFRESH_DATA'
                        ? 'Refresh Data'
                        : 'Update Now'}
                    </span>
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-5 rounded-xl border border-slate-200 bg-white p-3.5 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
            <strong className="text-slate-900 dark:text-white">How offline delivery works:</strong> Connected users receive this banner immediately. Offline devices stage the update once discovered and prompt to apply cleanly upon reconnect—without touching unsynced outbox items or notes.
          </div>
        </div>
      </div>

      {/* Published Releases History Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
          <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
            Published Releases ({filteredReleases.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search releases..."
                className="rounded-lg border border-slate-200 py-1.5 pl-8 pr-3 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'ARCHIVED')}
              aria-label="Filter release status"
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="ALL">All Status</option>
              <option value="ACTIVE">Active</option>
              <option value="ARCHIVED">Archived</option>
            </select>
          </div>
        </div>

        {filteredReleases.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            No release notices match your filter yet. Use the form above or click a preset template to publish your first live update.
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2 pr-3 font-semibold">Version &amp; Title</th>
                  <th className="py-2 pr-3 font-semibold">Category</th>
                  <th className="py-2 pr-3 font-semibold">Targets</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 pr-3 font-semibold">Published</th>
                  <th className="py-2 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {filteredReleases.map((rel) => (
                  <tr key={rel.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 pr-3">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                          v{rel.version}
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-white">{rel.title}</span>
                      </div>
                      <div className="mt-0.5 max-w-sm truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {rel.summary}
                      </div>
                    </td>
                    <td className="py-3 pr-3">
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                          rel.severity === 'URGENT'
                            ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                            : rel.severity === 'RECOMMENDED'
                            ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                            : 'bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300'
                        }`}
                      >
                        {rel.severity}
                      </span>
                    </td>
                    <td className="py-3 pr-3 text-[11px] text-slate-600 dark:text-slate-300">
                      {rel.targetRoles.join(', ')}
                    </td>
                    <td className="py-3 pr-3">
                      <span
                        className={`font-mono text-[11px] font-bold ${
                          rel.status === 'ACTIVE'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-400'
                        }`}
                      >
                        {rel.status}
                      </span>
                    </td>
                    <td className="py-3 pr-3 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      {formatReleaseTimestamp(rel.updatedAt || rel.createdAt)}
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busyId === rel.id}
                          onClick={() => void handleRebroadcast(rel)}
                          title="Re-broadcast live to active users"
                          className="rounded-lg border border-slate-200 p-1.5 text-indigo-600 hover:bg-indigo-50 disabled:opacity-50 dark:border-slate-700 dark:text-indigo-400 dark:hover:bg-indigo-950/40"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busyId === rel.id}
                          onClick={() => void handleToggleArchive(rel)}
                          title={rel.status === 'ACTIVE' ? 'Archive notice' : 'Restore notice'}
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <Archive className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={busyId === rel.id}
                          onClick={() => handleDelete(rel)}
                          title="Delete notice"
                          className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-900/50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
