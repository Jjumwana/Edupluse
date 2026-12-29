import { registerSW } from 'virtual:pwa-register';
import {
  AppReleaseActionMode,
  AppReleaseCategory,
  AppReleaseRecord,
  AppReleaseSeverity,
  UserRole,
} from '../types/academic';
import {
  APP_UPDATE_STATE_KEY,
  APP_VERSION,
  BUILTIN_RELEASE_NOTES_FLAT,
  compareSemver,
  CURRENT_RELEASE_SUMMARY,
  CURRENT_RELEASE_TITLE,
  refreshAppShellCachesOnly,
} from './appVersion';

export interface PendingAppUpdate {
  key: string;
  source: 'SW_BUILD' | 'SERVER_BUILD' | 'MANAGER_RELEASE' | 'DATA_REFRESH' | 'MAINTENANCE';
  version: string;
  title: string;
  summary: string;
  notes: string[];
  category: AppReleaseCategory;
  severity: AppReleaseSeverity;
  actionMode: AppReleaseActionMode;
  requiresOnline: boolean;
  offlineReady: boolean;
  queuedForOnline: boolean;
  releaseId?: string;
  publishedByName?: string;
  detectedAt: string;
  isPreview?: boolean;
}

export interface ServerVersionPayload {
  ok: boolean;
  version: string;
  buildId: string;
  builtAt: string;
  minSupportedVersion: string;
  maintenanceMode: boolean;
  serverTs: number;
}

interface PersistedUpdateState {
  baselineBuildId: string | null;
  lastCheckedAt: string | null;
  snoozedUntilByKey: Record<string, number>;
  appliedKeys: string[];
  queuedUpdate: PendingAppUpdate | null;
  autoStageOffline: boolean;
}

export interface AppUpdateSnapshot {
  currentVersion: string;
  runningBuildId: string | null;
  latestServerVersion: string | null;
  latestServerBuildId: string | null;
  isOnline: boolean;
  swRegistered: boolean;
  swOfflineReady: boolean;
  swNeedsRefresh: boolean;
  checking: boolean;
  applying: boolean;
  lastCheckedAt: string | null;
  autoStageOffline: boolean;
  activePrompt: PendingAppUpdate | null;
  isPreviewPrompt: boolean;
  allPendingUpdates: PendingAppUpdate[];
  stagedCount: number;
  snoozedCount: number;
  releases: AppReleaseRecord[];
  lastStatusMessage: string | null;
}

const DEFAULT_PERSISTED: PersistedUpdateState = {
  baselineBuildId: null,
  lastCheckedAt: null,
  snoozedUntilByKey: {},
  appliedKeys: [],
  queuedUpdate: null,
  autoStageOffline: true,
};

const AUTO_CHECK_COOLDOWN_MS = 90_000;
const STANDARD_SNOOZE_MS = 4 * 60 * 60 * 1000;
const URGENT_SNOOZE_MS = 15 * 60 * 1000;
const OFFLINE_REFRESH_THRESHOLD_MS = 90_000;

let initialized = false;
let swRegistration: ServiceWorkerRegistration | null = null;
let updateSWFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
let swRegistered = false;
let swOfflineReady = false;
let swNeedsRefresh = false;
let isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
let offlineSinceMs: number | null = isOnline ? null : Date.now();
let checking = false;
let applying = false;
let lastAutoCheckMs = 0;
let lastStatusMessage: string | null = null;
let currentRole: UserRole | null = null;

let latestServerVersion: string | null = null;
let latestServerBuildId: string | null = null;
let serverUpdateCandidate: PendingAppUpdate | null = null;
let swUpdateCandidate: PendingAppUpdate | null = null;
let dataRefreshCandidate: PendingAppUpdate | null = null;
let previewPrompt: PendingAppUpdate | null = null;
let liveReleases: AppReleaseRecord[] = [];
let persisted: PersistedUpdateState = loadPersisted();

type Listener = (snapshot: AppUpdateSnapshot) => void;
const listeners = new Set<Listener>();

function loadPersisted(): PersistedUpdateState {
  if (typeof window === 'undefined') return { ...DEFAULT_PERSISTED };
  try {
    const raw = window.localStorage.getItem(APP_UPDATE_STATE_KEY);
    if (!raw) return { ...DEFAULT_PERSISTED };
    const parsed = JSON.parse(raw) as Partial<PersistedUpdateState>;
    return {
      baselineBuildId: typeof parsed.baselineBuildId === 'string' ? parsed.baselineBuildId : null,
      lastCheckedAt: typeof parsed.lastCheckedAt === 'string' ? parsed.lastCheckedAt : null,
      snoozedUntilByKey:
        parsed.snoozedUntilByKey && typeof parsed.snoozedUntilByKey === 'object'
          ? parsed.snoozedUntilByKey
          : {},
      appliedKeys: Array.isArray(parsed.appliedKeys)
        ? parsed.appliedKeys.filter((k): k is string => typeof k === 'string').slice(-60)
        : [],
      queuedUpdate:
        parsed.queuedUpdate && typeof parsed.queuedUpdate === 'object'
          ? (parsed.queuedUpdate as PendingAppUpdate)
          : null,
      autoStageOffline: typeof parsed.autoStageOffline === 'boolean' ? parsed.autoStageOffline : true,
    };
  } catch {
    return { ...DEFAULT_PERSISTED };
  }
}

function savePersisted(): void {
  if (typeof window === 'undefined') return;
  try {
    // Prune expired snooze entries so localStorage stays lean
    const now = Date.now();
    const cleanedSnoozes: Record<string, number> = {};
    Object.entries(persisted.snoozedUntilByKey).forEach(([k, until]) => {
      if (typeof until === 'number' && until > now) {
        cleanedSnoozes[k] = until;
      }
    });
    persisted.snoozedUntilByKey = cleanedSnoozes;
    persisted.appliedKeys = persisted.appliedKeys.slice(-60);
    window.localStorage.setItem(APP_UPDATE_STATE_KEY, JSON.stringify(persisted));
  } catch {
    // Ignore storage quota errors in private browsing
  }
}

function severityRank(item: PendingAppUpdate): number {
  let score = 0;
  if (item.severity === 'URGENT') score += 300;
  else if (item.severity === 'RECOMMENDED') score += 200;
  else score += 100;

  if (item.category === 'SECURITY_URGENT') score += 40;
  else if (item.category === 'BUILD_ASSET') score += 30;
  else if (item.category === 'RELEASE_NOTICE') score += 20;
  else score += 10;

  if (item.queuedForOnline) score += 50;
  return score;
}

function releaseKey(rel: AppReleaseRecord): string {
  const ts = rel.updatedAt;
  let verMs = 0;
  if (ts && typeof ts === 'object' && 'toMillis' in ts) {
    try {
      verMs = Number((ts as { toMillis: () => number }).toMillis()) || 0;
    } catch {
      verMs = 0;
    }
  } else if (ts && typeof ts === 'object' && 'seconds' in ts) {
    verMs = (Number((ts as { seconds: number }).seconds) || 0) * 1000;
  }
  return `rel_${rel.id}_${verMs || rel.version}`;
}

function isReleaseTargeted(rel: AppReleaseRecord, role: UserRole | null): boolean {
  if (rel.status !== 'ACTIVE') return false;
  if (!role) return rel.targetRoles.includes('ALL');
  return rel.targetRoles.includes('ALL') || rel.targetRoles.includes(role);
}

function collectPendingUpdates(): PendingAppUpdate[] {
  const map = new Map<string, PendingAppUpdate>();
  const addCandidate = (item: PendingAppUpdate | null) => {
    if (!item) return;
    if (persisted.appliedKeys.includes(item.key)) return;
    const isQueuedMatch = persisted.queuedUpdate?.key === item.key;
    map.set(item.key, {
      ...item,
      queuedForOnline: item.queuedForOnline || isQueuedMatch,
      offlineReady: item.offlineReady || (item.source === 'SW_BUILD' && swNeedsRefresh),
    });
  };

  addCandidate(swUpdateCandidate);
  addCandidate(serverUpdateCandidate);
  addCandidate(dataRefreshCandidate);
  if (persisted.queuedUpdate) {
    addCandidate(persisted.queuedUpdate);
  }

  for (const rel of liveReleases) {
    if (!isReleaseTargeted(rel, currentRole)) continue;
    const key = releaseKey(rel);
    if (persisted.appliedKeys.includes(key)) continue;
    addCandidate({
      key,
      source: 'MANAGER_RELEASE',
      version: rel.version,
      title: rel.title,
      summary: rel.summary,
      notes: rel.notes,
      category: rel.category,
      severity: rel.severity,
      actionMode: rel.actionMode,
      requiresOnline: rel.requiresOnline,
      offlineReady: !rel.requiresOnline || swOfflineReady,
      queuedForOnline: persisted.queuedUpdate?.key === key,
      releaseId: rel.id,
      publishedByName: rel.publishedByName,
      detectedAt: new Date().toISOString(),
    });
  }

  return Array.from(map.values()).sort((a, b) => severityRank(b) - severityRank(a));
}

function buildSnapshot(): AppUpdateSnapshot {
  const allPending = collectPendingUpdates();
  const now = Date.now();
  const unsnoozed = allPending.filter((item) => {
    const until = persisted.snoozedUntilByKey[item.key] || 0;
    return until <= now;
  });
  const snoozedCount = Math.max(0, allPending.length - unsnoozed.length);
  const stagedCount = allPending.filter((item) => item.offlineReady || item.queuedForOnline).length;

  return {
    currentVersion: APP_VERSION,
    runningBuildId: persisted.baselineBuildId,
    latestServerVersion,
    latestServerBuildId,
    isOnline,
    swRegistered,
    swOfflineReady,
    swNeedsRefresh,
    checking,
    applying,
    lastCheckedAt: persisted.lastCheckedAt,
    autoStageOffline: persisted.autoStageOffline,
    activePrompt: previewPrompt || unsnoozed[0] || null,
    isPreviewPrompt: Boolean(previewPrompt),
    allPendingUpdates: allPending,
    stagedCount,
    snoozedCount,
    releases: [...liveReleases],
    lastStatusMessage,
  };
}

function emit(): void {
  const snap = buildSnapshot();
  listeners.forEach((cb) => cb(snap));
}

export function getAppUpdateSnapshot(): AppUpdateSnapshot {
  return buildSnapshot();
}

export function subscribeAppUpdate(listener: Listener): () => void {
  listeners.add(listener);
  listener(buildSnapshot());
  return () => {
    listeners.delete(listener);
  };
}

export function setUpdateUserRole(role: UserRole | null): void {
  if (currentRole === role) return;
  currentRole = role;
  emit();
}

export function setLiveAppReleases(releases: AppReleaseRecord[]): void {
  liveReleases = releases;
  emit();
}

export function triggerUpdatePreview(
  mode: 'standard' | 'offline_staged' | 'urgent' = 'standard'
): void {
  previewPrompt = {
    key: `preview_v${APP_VERSION}_${mode}`,
    source: 'MANAGER_RELEASE',
    version: APP_VERSION,
    title:
      mode === 'urgent'
        ? `Preview: Urgent Security Update (v${APP_VERSION})`
        : mode === 'offline_staged'
          ? `Preview: Update Ready Offline (v${APP_VERSION})`
          : CURRENT_RELEASE_TITLE,
    summary: CURRENT_RELEASE_SUMMARY,
    notes: BUILTIN_RELEASE_NOTES_FLAT,
    category: mode === 'urgent' ? 'SECURITY_URGENT' : 'RELEASE_NOTICE',
    severity: mode === 'urgent' ? 'URGENT' : 'RECOMMENDED',
    actionMode: 'RELOAD_APP',
    requiresOnline: false,
    offlineReady: true,
    queuedForOnline: mode === 'offline_staged',
    publishedByName: 'EduPulse System',
    detectedAt: new Date().toISOString(),
    isPreview: true,
  };
  lastStatusMessage = `Previewing the v${APP_VERSION} update notification popup (no data modified).`;
  emit();
}

export function clearUpdatePreview(): void {
  if (!previewPrompt) return;
  previewPrompt = null;
  lastStatusMessage = `Closed v${APP_VERSION} notification preview.`;
  emit();
}

export function setAutoStageOfflinePreference(enabled: boolean): void {
  persisted.autoStageOffline = enabled;
  savePersisted();
  lastStatusMessage = enabled
    ? 'Offline update staging enabled.'
    : 'Manual update staging mode enabled.';
  emit();
}

export async function checkForUpdatesNow(options?: {
  manual?: boolean;
}): Promise<{ found: boolean; message: string }> {
  const manual = Boolean(options?.manual);
  if (checking) {
    return { found: false, message: 'Update check already running...' };
  }
  const now = Date.now();
  if (!manual && now - lastAutoCheckMs < AUTO_CHECK_COOLDOWN_MS) {
    return { found: Boolean(buildSnapshot().activePrompt), message: 'Recently checked.' };
  }
  lastAutoCheckMs = now;

  if (!isOnline) {
    const pending = collectPendingUpdates();
    lastStatusMessage =
      pending.length > 0
        ? 'Offline — staged update is ready for review or reconnect.'
        : 'Offline — using cached EduPulse version until connection returns.';
    emit();
    return { found: pending.length > 0, message: lastStatusMessage };
  }

  checking = true;
  emit();

  try {
    // 1. Trigger service worker update scan (non-blocking)
    if (swRegistration) {
      swRegistration.update().catch(() => {});
    }

    // 2. Query uncached server version metadata
    const res = await fetch(`/api/app/version?t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });

    persisted.lastCheckedAt = new Date().toISOString();

    if (res.ok) {
      const data = (await res.json()) as Partial<ServerVersionPayload>;
      if (data && typeof data.buildId === 'string' && typeof data.version === 'string') {
        latestServerVersion = data.version;
        latestServerBuildId = data.buildId;

        if (!persisted.baselineBuildId) {
          persisted.baselineBuildId = data.buildId;
          savePersisted();
        }

        const versionNewer = compareSemver(data.version, APP_VERSION) > 0;
        const belowMinSupported =
          typeof data.minSupportedVersion === 'string' &&
          compareSemver(data.minSupportedVersion, APP_VERSION) > 0;
        const buildChanged = Boolean(
          persisted.baselineBuildId && data.buildId !== persisted.baselineBuildId
        );

        if (data.maintenanceMode) {
          serverUpdateCandidate = {
            key: `maint_${data.buildId}`,
            source: 'MAINTENANCE',
            version: data.version,
            title: 'Scheduled Maintenance Notice',
            summary:
              'EduPulse services are briefly updating. You can continue viewing cached records and refresh once ready.',
            notes: [
              'Offline notes, timetables, and queued actions remain safely preserved.',
              'Tap Later to continue working without interruption.',
            ],
            category: 'SECURITY_URGENT',
            severity: 'URGENT',
            actionMode: 'REFRESH_DATA',
            requiresOnline: true,
            offlineReady: false,
            queuedForOnline: false,
            detectedAt: new Date().toISOString(),
          };
        } else if (versionNewer || belowMinSupported || buildChanged) {
          serverUpdateCandidate = {
            key: `srv_${data.version}_${data.buildId}`,
            source: 'SERVER_BUILD',
            version: data.version,
            title: belowMinSupported
              ? `Important Update Ready (v${data.version})`
              : `New EduPulse Build Ready (v${data.version})`,
            summary: versionNewer
              ? `A newer release (v${data.version}) is live. Update when ready to load the latest portal features and fixes.`
              : 'Updated app assets have been deployed. Refresh safely to activate the newest build.',
            notes: [
              `Running version: v${APP_VERSION} → Available: v${data.version}`,
              'Unsynced offline drafts and queued actions are preserved automatically.',
            ],
            category: belowMinSupported ? 'SECURITY_URGENT' : 'BUILD_ASSET',
            severity: belowMinSupported ? 'URGENT' : 'RECOMMENDED',
            actionMode: 'RELOAD_APP',
            requiresOnline: !swNeedsRefresh,
            offlineReady: swNeedsRefresh,
            queuedForOnline: false,
            detectedAt: new Date().toISOString(),
          };
          if (persisted.autoStageOffline && !swNeedsRefresh && swRegistration) {
            swRegistration.update().catch(() => {});
          }
        }
      }
    }

    savePersisted();
    const pending = collectPendingUpdates();
    const found = pending.length > 0;
    lastStatusMessage = found
      ? `${pending.length} update${pending.length === 1 ? '' : 's'} ready.`
      : `You are up to date on EduPulse v${APP_VERSION}.`;
    return { found, message: lastStatusMessage };
  } catch {
    lastStatusMessage = 'Unable to reach update server right now. Offline cache remains active.';
    return { found: collectPendingUpdates().length > 0, message: lastStatusMessage };
  } finally {
    checking = false;
    emit();
  }
}

export function deferUpdate(key: string): void {
  if (previewPrompt && previewPrompt.key === key) {
    clearUpdatePreview();
    return;
  }
  const item = collectPendingUpdates().find((u) => u.key === key);
  const duration = item?.severity === 'URGENT' ? URGENT_SNOOZE_MS : STANDARD_SNOOZE_MS;
  persisted.snoozedUntilByKey[key] = Date.now() + duration;
  savePersisted();
  lastStatusMessage =
    item?.severity === 'URGENT'
      ? 'Snoozed for 15 minutes — still available in Settings.'
      : 'Update deferred — apply anytime from Settings > App Updates.';
  emit();
}

export function clearSnoozedUpdates(): void {
  persisted.snoozedUntilByKey = {};
  savePersisted();
  lastStatusMessage = 'All deferred updates restored.';
  emit();
}

export function acknowledgeNoticeOnly(key: string): void {
  if (!persisted.appliedKeys.includes(key)) {
    persisted.appliedKeys.push(key);
  }
  if (persisted.queuedUpdate?.key === key) {
    persisted.queuedUpdate = null;
  }
  delete persisted.snoozedUntilByKey[key];
  savePersisted();
  lastStatusMessage = 'Release notice acknowledged.';
  emit();
}

export async function applyUpdateNow(
  targetKey?: string,
  hooks?: {
    beforeReload?: () => Promise<void>;
    onDataRefresh?: () => Promise<void> | void;
  }
): Promise<{ applied: boolean; staged: boolean; message: string }> {
  if (previewPrompt && (!targetKey || previewPrompt.key === targetKey)) {
    clearUpdatePreview();
    return {
      applied: true,
      staged: false,
      message: `Preview closed cleanly — you are already running EduPulse v${APP_VERSION}.`,
    };
  }

  const all = collectPendingUpdates();
  const target = targetKey ? all.find((u) => u.key === targetKey) : all[0];

  if (!target) {
    return { applied: false, staged: false, message: 'No pending update to apply.' };
  }

  // Notice-only release announcements just mark as read
  if (target.actionMode === 'NOTICE_ONLY') {
    acknowledgeNoticeOnly(target.key);
    return { applied: true, staged: false, message: 'Release notice marked as read.' };
  }

  // Offline handling: stage for reconnect OR activate already-cached SW assets
  if (!isOnline && (target.requiresOnline || !swNeedsRefresh)) {
    persisted.queuedUpdate = {
      ...target,
      queuedForOnline: true,
    };
    savePersisted();
    lastStatusMessage = 'Update staged — it will activate automatically once you are back online.';
    emit();
    return { applied: false, staged: true, message: lastStatusMessage };
  }

  applying = true;
  emit();

  try {
    if (target.actionMode === 'REFRESH_DATA') {
      if (isOnline && hooks?.beforeReload) {
        await hooks.beforeReload().catch(() => {});
      }
      if (hooks?.onDataRefresh) {
        await hooks.onDataRefresh();
      }
      dataRefreshCandidate = null;
      if (!persisted.appliedKeys.includes(target.key)) {
        persisted.appliedKeys.push(target.key);
      }
      if (persisted.queuedUpdate?.key === target.key) {
        persisted.queuedUpdate = null;
      }
      delete persisted.snoozedUntilByKey[target.key];
      savePersisted();
      lastStatusMessage = 'Workspace data refreshed cleanly.';
      return { applied: true, staged: false, message: lastStatusMessage };
    }

    // Flush queued offline work safely before reloading app shell
    if (isOnline && hooks?.beforeReload) {
      await hooks.beforeReload().catch(() => {});
    }

    // Mark release/build as applied and update baseline build ID
    if (!persisted.appliedKeys.includes(target.key)) {
      persisted.appliedKeys.push(target.key);
    }
    if (latestServerBuildId) {
      persisted.baselineBuildId = latestServerBuildId;
    }
    persisted.queuedUpdate = null;
    delete persisted.snoozedUntilByKey[target.key];
    savePersisted();

    // Activate waiting service worker if present
    if (swNeedsRefresh && updateSWFn) {
      swNeedsRefresh = false;
      swUpdateCandidate = null;
      await updateSWFn(true);
      return { applied: true, staged: false, message: 'Applying cached update...' };
    }

    // Refresh only app shell caches (never IndexedDB snapshots, outbox, or Auth)
    await refreshAppShellCachesOnly();
    window.location.reload();
    return { applied: true, staged: false, message: 'Reloading EduPulse with latest update...' };
  } catch {
    lastStatusMessage = 'Could not finish updating right now. Please try again.';
    return { applied: false, staged: false, message: lastStatusMessage };
  } finally {
    applying = false;
    emit();
  }
}

export function initAppUpdateEngine(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  // Register interactive prompt-driven service worker (production builds only; dev SW causes stale module hashes)
  if (!import.meta.env.DEV && 'serviceWorker' in navigator) {
    try {
      updateSWFn = registerSW({
        immediate: true,
        onNeedRefresh() {
          swNeedsRefresh = true;
          swOfflineReady = true;
          swUpdateCandidate = {
            key: `sw_refresh_${latestServerBuildId || Date.now()}`,
            source: 'SW_BUILD',
            version: latestServerVersion || APP_VERSION,
            title: 'New App Version Cached & Ready',
            summary:
              'Updated files are downloaded locally and ready to install—even offline—without losing your drafts.',
            notes: [
              'Update runs cleanly from local cache.',
              'Saved notes, offline snapshots, and queued actions remain untouched.',
            ],
            category: 'BUILD_ASSET',
            severity: 'RECOMMENDED',
            actionMode: 'RELOAD_APP',
            requiresOnline: false,
            offlineReady: true,
            queuedForOnline: false,
            detectedAt: new Date().toISOString(),
          };
          lastStatusMessage = 'Update cached and ready to install anytime.';
          emit();
        },
        onOfflineReady() {
          swOfflineReady = true;
          swRegistered = true;
          emit();
        },
        onRegisteredSW(_swUrl, registration) {
          swRegistered = Boolean(registration);
          swRegistration = registration || null;
          emit();
        },
        onRegisterError() {
          swRegistered = false;
          emit();
        },
      });
    } catch {
      swRegistered = false;
    }
  }

  const handleOffline = () => {
    isOnline = false;
    offlineSinceMs = Date.now();
    emit();
  };

  const handleOnline = () => {
    const downMs = offlineSinceMs ? Date.now() - offlineSinceMs : 0;
    isOnline = true;
    offlineSinceMs = null;

    if (downMs >= OFFLINE_REFRESH_THRESHOLD_MS) {
      dataRefreshCandidate = {
        key: `refresh_${Math.floor(Date.now() / 60000)}`,
        source: 'DATA_REFRESH',
        version: APP_VERSION,
        title: 'Back Online — Refresh Live Data',
        summary:
          'You were offline for a bit. Refresh cached views now to sync the latest announcements, grades, and messages.',
        notes: [
          'Queued offline actions will sync first before refreshing.',
          'Tap Later to keep viewing your current screen.',
        ],
        category: 'DATA_REFRESH',
        severity: 'INFO',
        actionMode: 'REFRESH_DATA',
        requiresOnline: true,
        offlineReady: false,
        queuedForOnline: false,
        detectedAt: new Date().toISOString(),
      };
    }

    if (persisted.queuedUpdate) {
      delete persisted.snoozedUntilByKey[persisted.queuedUpdate.key];
      lastStatusMessage = 'Back online — your staged update is ready to apply now.';
    }

    emit();
    void checkForUpdatesNow({ manual: false });
  };

  const handleVisibility = () => {
    if (document.visibilityState === 'visible' && isOnline) {
      void checkForUpdatesNow({ manual: false });
    }
  };

  window.addEventListener('offline', handleOffline);
  window.addEventListener('online', handleOnline);
  document.addEventListener('visibilitychange', handleVisibility);

  // Initial quiet check after mount
  window.setTimeout(() => {
    void checkForUpdatesNow({ manual: false });
  }, 1500);

  // Periodic background check for long-lived open tabs (prompt-first; never force-reloads)
  window.setInterval(() => {
    if (isOnline && document.visibilityState === 'visible') {
      void checkForUpdatesNow({ manual: false });
    }
  }, 15 * 60 * 1000);
}
