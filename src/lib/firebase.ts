import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  linkWithPopup,
  OAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import {
  doc,
  enableNetwork,
  Firestore,
  getDoc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { AccountKind, AccountStatus, UserRole } from '../types/academic';
import {
  detectAccountIdentity,
  DetectedAccountIdentity,
  isConfidentialOptionalEmail,
  sha256Hex,
} from './policyEngine';
import {
  endAsyncActivity,
  isConnectivityOrServerFailure,
  reportPortalError,
  startAsyncActivity,
} from './portalActivityBus';

export { isConfidentialOptionalEmail };

export const SCHOOL_DOMAIN = 'edupulse.edu';
const AUTHORIZED_TEST_EMAIL_HASH =
  '18dc5846b5b7855f280beed61b6cd73bb590f6027c0f43a993d291633f141c6e';

export async function isAuthorizedTestEmail(email?: string | null): Promise<boolean> {
  const clean = (email || '').trim().toLowerCase();
  if (!clean) return false;
  try {
    const hash = await sha256Hex(clean);
    return hash === AUTHORIZED_TEST_EMAIL_HASH;
  } catch {
    return false;
  }
}

export function isAllowedSchoolEmail(email: string | null | undefined): boolean {
  const clean = (email || '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean);
}

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
const DEFAULT_FIRESTORE_DATABASE_ID = 'ai-studio-remixedupluseint-19204516-4afc-47e2-acd9-760fc90d3077';
const rawNamedDbId = (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId;
export const FIRESTORE_DATABASE_ID =
  rawNamedDbId && rawNamedDbId.trim() ? rawNamedDbId.trim() : DEFAULT_FIRESTORE_DATABASE_ID;
export const FIRESTORE_TRANSPORT_MODE = 'force-long-polling' as const;
const namedDbId = FIRESTORE_DATABASE_ID;

function isFramedRuntime(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

export function isFirestoreAssertionError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error || '');
  return /INTERNAL ASSERTION FAILED/i.test(msg) && /FIRESTORE|\bb815\b|\bca9\b/i.test(msg);
}

let fsAssertionRecoveryInFlight = false;
const FS_ASSERT_RELOAD_KEY = 'edupulse_fs_assert_reload_ts';
const FS_ASSERT_RELOAD_COOLDOWN_MS = 120_000;

async function purgeFirestoreIndexedDbCaches(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const dbsFn = (indexedDB as { databases?: () => Promise<Array<{ name?: string }>> }).databases;
    if (typeof dbsFn !== 'function') return;
    const list = await dbsFn.call(indexedDB);
    await Promise.all(
      list
        .map((entry) => entry?.name || '')
        .filter((name) => name.startsWith('firestore/'))
        .map(
          (name) =>
            new Promise<void>((resolve) => {
              try {
                const req = indexedDB.deleteDatabase(name);
                req.onsuccess = () => resolve();
                req.onerror = () => resolve();
                req.onblocked = () => resolve();
              } catch {
                resolve();
              }
            })
        )
    );
  } catch {
    // Ignore unsupported indexedDB.databases() or privacy-mode restrictions
  }
}

export function recoverFromFirestoreAssertion(error?: unknown): void {
  if (typeof window === 'undefined' || fsAssertionRecoveryInFlight) return;
  fsAssertionRecoveryInFlight = true;

  let canAutoReload = false;
  try {
    const lastTs = Number(window.sessionStorage.getItem(FS_ASSERT_RELOAD_KEY) || '0');
    if (!lastTs || Date.now() - lastTs > FS_ASSERT_RELOAD_COOLDOWN_MS) {
      window.sessionStorage.setItem(FS_ASSERT_RELOAD_KEY, String(Date.now()));
      canAutoReload = true;
    }
  } catch {
    canAutoReload = false;
  }

  const runResetAndReload = () => {
    void purgeFirestoreIndexedDbCaches().finally(() => {
      window.location.reload();
    });
  };

  if (canAutoReload) {
    console.warn('Recovering Firestore sync after internal stream state mismatch...', error);
    runResetAndReload();
    return;
  }

  reportPortalError({
    title: 'Database Sync Needs Refresh',
    message:
      'Live sync encountered an internal Firestore stream state mismatch and paused to protect your session. Reset sync cache and reload to reconnect cleanly.',
    code: 'FS_STREAM_RESET',
    category: 'DATABASE',
    source: 'Live Sync Engine',
    onRetry: runResetAndReload,
  });
}

function createFirestoreInstance(): Firestore {
  const useMemoryCache = isFramedRuntime();
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        ignoreUndefinedProperties: true,
        localCache: useMemoryCache
          ? memoryLocalCache()
          : persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
      },
      namedDbId
    );
  } catch {
    try {
      return initializeFirestore(
        app,
        {
          experimentalForceLongPolling: true,
          ignoreUndefinedProperties: true,
          localCache: memoryLocalCache(),
        },
        namedDbId
      );
    } catch {
      return getFirestore(app, namedDbId);
    }
  }
}

export const db = createFirestoreInstance();

// Clean basic Google sign-in provider (no sensitive Workspace scopes requested upfront)
export const basicGoogleProvider = new GoogleAuthProvider();
basicGoogleProvider.setCustomParameters({
  prompt: 'select_account',
});

export const FIREBASE_AUTH_CALLBACK_URI = `https://${firebaseConfig.authDomain}/__/auth/handler`;
export const GOOGLE_OAUTH_CLIENT_ID = firebaseConfig.oAuthClientId;

// Real Microsoft OAuth provider (Entra ID / Microsoft school & pilot accounts)
export function createMicrosoftProvider(
  emailHint?: string,
  options?: { tenantId?: string; multiTenant?: boolean }
): OAuthProvider {
  const provider = new OAuthProvider('microsoft.com');
  provider.addScope('openid');
  provider.addScope('profile');
  provider.addScope('email');
  provider.addScope('User.Read');
  const params: Record<string, string> = { prompt: 'select_account' };
  if (emailHint?.trim()) {
    params.login_hint = emailHint.trim();
  }
  const cleanTenant = options?.tenantId?.trim();
  if (cleanTenant && options?.multiTenant === false) {
    params.tenant = cleanTenant;
  }
  provider.setCustomParameters(params);
  return provider;
}

export type WorkspaceScopeGroup =
  | 'picker_drive'
  | 'calendar'
  | 'calendar_gmail'
  | 'docs_forms'
  | 'sheets'
  | 'slides'
  | 'meet'
  | 'contacts'
  | 'tasks'
  | 'chat'
  | 'classroom'
  | 'core_bundle'
  | 'tier1'
  | 'all';

const TIER1_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/presentations',
  'https://www.googleapis.com/auth/meetings.space.created',
  'https://www.googleapis.com/auth/meetings.space.readonly',
  'https://www.googleapis.com/auth/forms.body',
  'https://www.googleapis.com/auth/forms.responses.readonly',
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/contacts.readonly',
  'https://www.googleapis.com/auth/directory.readonly',
  'https://www.googleapis.com/auth/classroom.courses.readonly',
  'https://www.googleapis.com/auth/classroom.coursework.students',
  'https://www.googleapis.com/auth/classroom.announcements',
  'https://www.googleapis.com/auth/classroom.rosters.readonly',
  'https://www.googleapis.com/auth/classroom.student-submissions.students.readonly',
];

const CORE_BUNDLE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/documents',
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/presentations',
  'https://www.googleapis.com/auth/forms.body',
  'https://www.googleapis.com/auth/forms.responses.readonly',
  'https://www.googleapis.com/auth/tasks',
];

export const WORKSPACE_SCOPE_GROUPS: Record<Exclude<WorkspaceScopeGroup, 'all'>, string[]> = {
  picker_drive: [
    'https://www.googleapis.com/auth/drive.file',
  ],
  calendar: [
    'https://www.googleapis.com/auth/calendar.events',
  ],
  calendar_gmail: [
    'https://www.googleapis.com/auth/calendar.events',
    'https://www.googleapis.com/auth/gmail.readonly',
    'https://www.googleapis.com/auth/gmail.send',
  ],
  docs_forms: [
    'https://www.googleapis.com/auth/documents',
    'https://www.googleapis.com/auth/drive.file',
    'https://www.googleapis.com/auth/forms.body',
    'https://www.googleapis.com/auth/forms.responses.readonly',
  ],
  sheets: [
    'https://www.googleapis.com/auth/spreadsheets',
    'https://www.googleapis.com/auth/spreadsheets.readonly',
    'https://www.googleapis.com/auth/drive.file',
  ],
  slides: [
    'https://www.googleapis.com/auth/presentations',
    'https://www.googleapis.com/auth/presentations.readonly',
    'https://www.googleapis.com/auth/drive.file',
  ],
  meet: [
    'https://www.googleapis.com/auth/meetings.space.created',
    'https://www.googleapis.com/auth/meetings.space.readonly',
    'https://www.googleapis.com/auth/meetings.space.settings',
  ],
  contacts: [
    'https://www.googleapis.com/auth/contacts',
    'https://www.googleapis.com/auth/contacts.readonly',
    'https://www.googleapis.com/auth/contacts.other.readonly',
    'https://www.googleapis.com/auth/directory.readonly',
    'https://www.googleapis.com/auth/user.emails.read',
    'https://www.googleapis.com/auth/user.organization.read',
    'https://www.googleapis.com/auth/user.phonenumbers.read',
  ],
  tasks: [
    'https://www.googleapis.com/auth/tasks',
  ],
  chat: [
    'https://www.googleapis.com/auth/chat.spaces.readonly',
    'https://www.googleapis.com/auth/chat.messages.readonly',
    'https://www.googleapis.com/auth/chat.messages.create',
  ],
  classroom: [
    'https://www.googleapis.com/auth/classroom.courses.readonly',
    'https://www.googleapis.com/auth/classroom.coursework.students',
    'https://www.googleapis.com/auth/classroom.announcements',
    'https://www.googleapis.com/auth/classroom.rosters.readonly',
    'https://www.googleapis.com/auth/classroom.student-submissions.students.readonly',
  ],
  core_bundle: CORE_BUNDLE_SCOPES,
  tier1: TIER1_SCOPES,
};

export const WORKSPACE_SCOPES = Array.from(
  new Set(Object.values(WORKSPACE_SCOPE_GROUPS).flat())
);

/**
 * Full set of Google Workspace OAuth scopes registered for project gen-lang-client-0159465641.
 * Note: Google Keep (keep / keep.readonly) is enterprise-only (domain-wide delegation)
 * and is intentionally excluded from client-side OAuth consent popups.
 */
export const EXTENDED_WORKSPACE_SCOPES = Array.from(
  new Set([
    ...WORKSPACE_SCOPES,
    'https://www.googleapis.com/auth/drive',
    'https://www.googleapis.com/auth/drive.activity',
    'https://www.googleapis.com/auth/drive.activity.readonly',
    'https://www.googleapis.com/auth/drive.appdata',
    'https://www.googleapis.com/auth/drive.apps.readonly',
    'https://www.googleapis.com/auth/drive.install',
    'https://www.googleapis.com/auth/drive.meet.readonly',
    'https://www.googleapis.com/auth/drive.metadata',
    'https://www.googleapis.com/auth/drive.metadata.readonly',
    'https://www.googleapis.com/auth/drive.photos.readonly',
    'https://www.googleapis.com/auth/drive.readonly',
    'https://www.googleapis.com/auth/drive.scripts',
    'https://www.googleapis.com/auth/classroom.addons.student',
    'https://www.googleapis.com/auth/classroom.addons.teacher',
    'https://www.googleapis.com/auth/classroom.announcements.readonly',
    'https://www.googleapis.com/auth/classroom.courses',
    'https://www.googleapis.com/auth/classroom.coursework.me',
    'https://www.googleapis.com/auth/classroom.coursework.me.readonly',
    'https://www.googleapis.com/auth/classroom.coursework.students.readonly',
    'https://www.googleapis.com/auth/classroom.courseworkmaterials',
    'https://www.googleapis.com/auth/classroom.courseworkmaterials.readonly',
    'https://www.googleapis.com/auth/classroom.guardianlinks.me.readonly',
    'https://www.googleapis.com/auth/classroom.guardianlinks.students',
    'https://www.googleapis.com/auth/classroom.guardianlinks.students.readonly',
    'https://www.googleapis.com/auth/classroom.profile.emails',
    'https://www.googleapis.com/auth/classroom.profile.photos',
    'https://www.googleapis.com/auth/classroom.push-notifications',
    'https://www.googleapis.com/auth/classroom.rosters',
    'https://www.googleapis.com/auth/classroom.student-submissions.me.readonly',
    'https://www.googleapis.com/auth/classroom.topics',
    'https://www.googleapis.com/auth/classroom.topics.readonly',
    'https://mail.google.com/',
    'https://www.googleapis.com/auth/gmail.addons.current.action.compose',
    'https://www.googleapis.com/auth/gmail.addons.current.message.action',
    'https://www.googleapis.com/auth/gmail.addons.current.message.metadata',
    'https://www.googleapis.com/auth/gmail.addons.current.message.readonly',
    'https://www.googleapis.com/auth/gmail.compose',
    'https://www.googleapis.com/auth/gmail.insert',
    'https://www.googleapis.com/auth/gmail.labels',
    'https://www.googleapis.com/auth/gmail.metadata',
    'https://www.googleapis.com/auth/gmail.modify',
    'https://www.googleapis.com/auth/gmail.settings.basic',
    'https://www.googleapis.com/auth/gmail.settings.sharing',
    'https://www.googleapis.com/auth/calendar',
    'https://www.googleapis.com/auth/calendar.acls',
    'https://www.googleapis.com/auth/calendar.acls.readonly',
    'https://www.googleapis.com/auth/calendar.app.created',
    'https://www.googleapis.com/auth/calendar.calendarlist',
    'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
    'https://www.googleapis.com/auth/calendar.calendars',
    'https://www.googleapis.com/auth/calendar.calendars.readonly',
    'https://www.googleapis.com/auth/calendar.events.freebusy',
    'https://www.googleapis.com/auth/calendar.events.owned',
    'https://www.googleapis.com/auth/calendar.events.owned.readonly',
    'https://www.googleapis.com/auth/calendar.events.public.readonly',
    'https://www.googleapis.com/auth/calendar.events.readonly',
    'https://www.googleapis.com/auth/calendar.freebusy',
    'https://www.googleapis.com/auth/calendar.readonly',
    'https://www.googleapis.com/auth/calendar.settings.readonly',
    'https://www.googleapis.com/auth/documents.readonly',
    'https://www.googleapis.com/auth/forms.body.readonly',
    'https://www.googleapis.com/auth/user.addresses.read',
    'https://www.googleapis.com/auth/user.birthday.read',
    'https://www.googleapis.com/auth/user.gender.read',
  ])
);

export const GOOGLE_KEEP_ENTERPRISE_NOTICE =
  'Google Keep API requires Google Workspace enterprise domain-wide delegation and cannot be authorized through consumer OAuth popups. Use EduPulse Private Notes Pad (Firestore-synced) for cross-device notes.';

export const WORKSPACE_SERVICE_META: Array<{
  group: Exclude<WorkspaceScopeGroup, 'all' | 'core_bundle' | 'tier1'>;
  label: string;
  tier: 1 | 2;
  primaryScopes: string[];
}> = [
  { group: 'picker_drive', label: 'Google Drive & Picker', tier: 1, primaryScopes: ['https://www.googleapis.com/auth/drive.file'] },
  { group: 'calendar', label: 'Google Calendar', tier: 1, primaryScopes: ['https://www.googleapis.com/auth/calendar.events'] },
  { group: 'docs_forms', label: 'Google Docs & Forms', tier: 1, primaryScopes: ['https://www.googleapis.com/auth/documents', 'https://www.googleapis.com/auth/forms.body'] },
  { group: 'sheets', label: 'Google Sheets', tier: 1, primaryScopes: ['https://www.googleapis.com/auth/spreadsheets'] },
  { group: 'slides', label: 'Google Slides', tier: 1, primaryScopes: ['https://www.googleapis.com/auth/presentations'] },
  { group: 'meet', label: 'Google Meet', tier: 1, primaryScopes: ['https://www.googleapis.com/auth/meetings.space.created', 'https://www.googleapis.com/auth/meetings.space.readonly'] },
  { group: 'contacts', label: 'Contacts & Directory', tier: 1, primaryScopes: ['https://www.googleapis.com/auth/contacts.readonly', 'https://www.googleapis.com/auth/directory.readonly'] },
  { group: 'tasks', label: 'Google Tasks', tier: 1, primaryScopes: ['https://www.googleapis.com/auth/tasks'] },
  { group: 'classroom', label: 'Google Classroom', tier: 1, primaryScopes: ['https://www.googleapis.com/auth/classroom.courses.readonly'] },
  { group: 'calendar_gmail', label: 'Gmail Dispatch', tier: 2, primaryScopes: ['https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/gmail.send'] },
  { group: 'chat', label: 'Google Chat Spaces', tier: 2, primaryScopes: ['https://www.googleapis.com/auth/chat.spaces.readonly', 'https://www.googleapis.com/auth/chat.messages.readonly'] },
];

export type WorkspaceServiceDiagStatus = 'connected' | 'partial' | 'blocked' | 'expired' | 'idle';

export interface WorkspaceServiceDiagEntry {
  group: Exclude<WorkspaceScopeGroup, 'all' | 'core_bundle' | 'tier1'>;
  label: string;
  tier: 1 | 2;
  status: WorkspaceServiceDiagStatus;
  grantedCount: number;
  requiredCount: number;
  missingScopes: string[];
  message?: string;
  lastCheckedAt?: string;
}

export interface WorkspaceSyncDiagnosticsState {
  mode: 'DISCONNECTED' | 'FULL' | 'AUTO_FALLBACK' | 'PARTIAL' | 'ERROR';
  hasToken: boolean;
  tokenExpiresAt: number | null;
  accountEmail: string | null;
  grantedScopes: string[];
  connectedGroups: WorkspaceScopeGroup[];
  blockedGroups: Array<{ group: WorkspaceScopeGroup; reason: string }>;
  services: WorkspaceServiceDiagEntry[];
  lastSyncAt: string | null;
  lastError: string | null;
  lastStepDownNotice: string | null;
  isSyncing: boolean;
}

// Strictly in-memory OAuth access token & granted scope cache (never stored in localStorage/sessionStorage)
let cachedWorkspaceToken: string | null = null;
let cachedTokenExpiresAt: number | null = null;
let cachedGrantedScopes: string[] = [];
const grantedGroups = new Set<WorkspaceScopeGroup>();
const blockedGroupReasons = new Map<WorkspaceScopeGroup, string>();
let isSigningIn = false;
let isWorkspaceSyncing = false;
let lastWorkspaceStepDownNotice: string | null = null;
let lastWorkspaceError: string | null = null;
let lastWorkspaceSyncAt: string | null = null;
const workspaceDiagListeners = new Set<(state: WorkspaceSyncDiagnosticsState) => void>();

function buildWorkspaceDiagnosticsSnapshot(): WorkspaceSyncDiagnosticsState {
  const grantedSet = new Set(cachedGrantedScopes);
  const hasVerifiedScopes = grantedSet.size > 0;
  const expired = Boolean(cachedTokenExpiresAt && Date.now() > cachedTokenExpiresAt);

  const services: WorkspaceServiceDiagEntry[] = WORKSPACE_SERVICE_META.map((svc) => {
    const targetScopes = WORKSPACE_SCOPE_GROUPS[svc.group] || svc.primaryScopes;
    const matched = hasVerifiedScopes
      ? targetScopes.filter((s) => grantedSet.has(s))
      : grantedGroups.has('all') ||
          grantedGroups.has(svc.group) ||
          (svc.tier === 1 && grantedGroups.has('tier1')) ||
          (svc.tier === 1 &&
            ['picker_drive', 'calendar', 'docs_forms', 'sheets', 'slides', 'tasks'].includes(svc.group) &&
            grantedGroups.has('core_bundle'))
        ? targetScopes
        : [];
    const missingScopes = targetScopes.filter((s) => !matched.includes(s));
    const blockedReason = blockedGroupReasons.get(svc.group);

    let status: WorkspaceServiceDiagStatus = 'idle';
    if (expired && cachedWorkspaceToken) {
      status = 'expired';
    } else if (blockedReason && matched.length === 0) {
      status = 'blocked';
    } else if (matched.length === targetScopes.length && cachedWorkspaceToken) {
      status = 'connected';
    } else if (matched.length > 0 && cachedWorkspaceToken) {
      status = svc.primaryScopes.some((p) => matched.includes(p)) ? 'partial' : 'blocked';
    } else if (blockedReason) {
      status = 'blocked';
    }

    return {
      group: svc.group,
      label: svc.label,
      tier: svc.tier,
      status,
      grantedCount: matched.length,
      requiredCount: targetScopes.length,
      missingScopes,
      message: blockedReason,
      lastCheckedAt: lastWorkspaceSyncAt || undefined,
    };
  });

  const connectedSvcCount = services.filter((s) => s.status === 'connected' || s.status === 'partial').length;
  let mode: WorkspaceSyncDiagnosticsState['mode'] = 'DISCONNECTED';
  if (lastWorkspaceError && !cachedWorkspaceToken) {
    mode = 'ERROR';
  } else if (cachedWorkspaceToken) {
    if (expired) {
      mode = 'ERROR';
    } else if (connectedSvcCount === WORKSPACE_SERVICE_META.length && blockedGroupReasons.size === 0) {
      mode = 'FULL';
    } else if (lastWorkspaceStepDownNotice || blockedGroupReasons.size > 0) {
      mode = connectedSvcCount > 0 ? 'AUTO_FALLBACK' : 'ERROR';
    } else if (connectedSvcCount > 0) {
      mode = 'PARTIAL';
    }
  }

  return {
    mode,
    hasToken: Boolean(cachedWorkspaceToken),
    tokenExpiresAt: cachedTokenExpiresAt,
    accountEmail: auth.currentUser?.email || null,
    grantedScopes: [...cachedGrantedScopes],
    connectedGroups: Array.from(grantedGroups),
    blockedGroups: Array.from(blockedGroupReasons.entries()).map(([group, reason]) => ({ group, reason })),
    services,
    lastSyncAt: lastWorkspaceSyncAt,
    lastError: lastWorkspaceError,
    lastStepDownNotice: lastWorkspaceStepDownNotice,
    isSyncing: isWorkspaceSyncing,
  };
}

function emitWorkspaceDiagnostics(): void {
  const snapshot = buildWorkspaceDiagnosticsSnapshot();
  workspaceDiagListeners.forEach((cb) => {
    try {
      cb(snapshot);
    } catch {
      // Ignore listener errors
    }
  });
}

export function getWorkspaceSyncDiagnostics(): WorkspaceSyncDiagnosticsState {
  return buildWorkspaceDiagnosticsSnapshot();
}

export function subscribeWorkspaceSyncState(
  listener: (state: WorkspaceSyncDiagnosticsState) => void
): () => void {
  workspaceDiagListeners.add(listener);
  listener(buildWorkspaceDiagnosticsSnapshot());
  return () => {
    workspaceDiagListeners.delete(listener);
  };
}

export function reportWorkspaceSyncError(
  group: WorkspaceScopeGroup,
  err: unknown
): void {
  const message = err instanceof Error ? err.message : String(err || 'Workspace sync failed.');
  if (message === 'WORKSPACE_AUTH_REQUIRED') {
    lastWorkspaceError = `Authorization needed or expired for ${group.replace(/_/g, ' ')}. Use Auto-Fallback Sync to reconnect.`;
    if (cachedWorkspaceToken) {
      blockedGroupReasons.set(group, 'Insufficient scope or expired OAuth session.');
    }
  } else {
    lastWorkspaceError = message;
    blockedGroupReasons.set(group, message);
  }
  emitWorkspaceDiagnostics();
}

export function getWorkspaceAccessToken(): string | null {
  return cachedWorkspaceToken;
}

export function setWorkspaceAccessToken(token: string | null): void {
  cachedWorkspaceToken = token;
  if (!token) {
    cachedTokenExpiresAt = null;
    cachedGrantedScopes = [];
  }
  emitWorkspaceDiagnostics();
}

export function getConnectedWorkspaceGroups(): WorkspaceScopeGroup[] {
  return Array.from(grantedGroups);
}

export function getLastWorkspaceStepDownNotice(): string | null {
  return lastWorkspaceStepDownNotice;
}

export function isFirestoreOfflineError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '').toLowerCase()
      : '';
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('the client is offline') ||
    msg.includes('client is offline') ||
    msg.includes('failed to get document because the client is offline')
  );
}

let activeConnectionProbe: Promise<{ ok: boolean; error?: string; latencyMs?: number }> | null = null;
let lastProbeOk: boolean | null = null;
let lastProbeLatencyMs: number | null = null;
let lastProbeAt: string | null = null;
let lastProbeError: string | null = null;

export function getFirestoreRuntimeInfo() {
  return {
    projectId: firebaseConfig.projectId,
    databaseId: FIRESTORE_DATABASE_ID,
    configHasExplicitDbId: Boolean(rawNamedDbId && rawNamedDbId.trim()),
    transportMode: FIRESTORE_TRANSPORT_MODE,
    cacheMode: isFramedRuntime() ? 'memory' : 'persistent-multi-tab',
    lastProbeOk,
    lastProbeLatencyMs,
    lastProbeAt,
    lastProbeError,
  };
}

export async function testFirestoreConnection(): Promise<{
  ok: boolean;
  error?: string;
  latencyMs?: number;
}> {
  if (activeConnectionProbe) {
    return activeConnectionProbe;
  }

  const run = async (): Promise<{ ok: boolean; error?: string; latencyMs?: number }> => {
    const start = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const elapsed = () =>
      Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - start));

    const retryDelaysMs = [350, 900];
    let lastOfflineMsg = '';

    for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
      try {
        if (attempt > 0) {
          await enableNetwork(db).catch(() => {});
        }
        await getDocFromServer(doc(db, 'test', 'connection'));
        const ms = elapsed();
        lastProbeOk = true;
        lastProbeLatencyMs = ms;
        lastProbeAt = new Date().toISOString();
        lastProbeError = null;
        return { ok: true, latencyMs: ms };
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        if (!isFirestoreOfflineError(error)) {
          const ms = elapsed();
          lastProbeOk = true;
          lastProbeLatencyMs = ms;
          lastProbeAt = new Date().toISOString();
          lastProbeError = null;
          return { ok: true, latencyMs: ms };
        }
        lastOfflineMsg = msg;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          const ms = elapsed();
          lastProbeOk = false;
          lastProbeLatencyMs = ms;
          lastProbeAt = new Date().toISOString();
          lastProbeError = msg;
          return { ok: false, error: msg, latencyMs: ms };
        }
        if (attempt < retryDelaysMs.length) {
          await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
        }
      }
    }

    const ms = elapsed();
    lastProbeOk = false;
    lastProbeLatencyMs = ms;
    lastProbeAt = new Date().toISOString();
    lastProbeError = lastOfflineMsg || 'Firestore client is offline.';
    console.warn('Firestore appears offline. Switched to resilient local cache mode.');
    return { ok: false, error: lastProbeError, latencyMs: ms };
  };

  activeConnectionProbe = run().finally(() => {
    activeConnectionProbe = null;
  });
  return activeConnectionProbe;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  if (isFirestoreAssertionError(error)) {
    recoverFromFirestoreAssertion(error);
  }
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export const OAUTH_VERIFICATION_FLAG = 'GOOGLE_OAUTH_UNVERIFIED_OR_DENIED:';
export const PROVIDER_SETUP_FLAG = 'FIREBASE_PROVIDER_NOT_ENABLED:';
export const ORG_ADMIN_POLICY_FLAG = 'ORG_ADMIN_POLICY_BLOCKED:';

export async function extractVerifiedTokenIdentity(user: User): Promise<DetectedAccountIdentity> {
  let hostedDomainClaim: string | null = null;
  let tenantIdClaim: string | null = user.tenantId || null;
  try {
    const tokenRes = await user.getIdTokenResult();
    const claims = tokenRes.claims as Record<string, unknown>;
    if (typeof claims.hd === 'string' && claims.hd.trim()) {
      hostedDomainClaim = claims.hd.trim();
    } else if (
      claims.firebase &&
      typeof claims.firebase === 'object' &&
      claims.firebase !== null &&
      'sign_in_attributes' in claims.firebase
    ) {
      const attrs = (claims.firebase as { sign_in_attributes?: Record<string, unknown> }).sign_in_attributes;
      if (attrs && typeof attrs.hd === 'string' && attrs.hd.trim()) {
        hostedDomainClaim = attrs.hd.trim();
      }
    }
    if (
      !tenantIdClaim &&
      claims.firebase &&
      typeof claims.firebase === 'object' &&
      claims.firebase !== null &&
      'tenant' in claims.firebase
    ) {
      const t = (claims.firebase as { tenant?: unknown }).tenant;
      if (typeof t === 'string' && t.trim()) {
        tenantIdClaim = t.trim();
      }
    }
  } catch {
    // Fallback to providerData & email domain detection
  }

  return detectAccountIdentity({
    email: user.email,
    providerIds: user.providerData.map((p) => p.providerId),
    hostedDomainClaim,
    tenantIdClaim,
  });
}

function mapAuthError(err: unknown, providerLabel: string): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (code === 'auth/operation-not-allowed') {
    return `${PROVIDER_SETUP_FLAG} ${providerLabel} sign-in is currently unavailable for this campus. Contact your school IT administrator.`;
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'An account already exists with this email using a different sign-in provider. Sign in with your original method first, then link additional providers inside My Profile.';
  }
  if (lower.includes('admin_policy_enforced') || lower.includes('org_internal') || lower.includes('access_blocked')) {
    return `${ORG_ADMIN_POLICY_FLAG} Your organization's Workspace administrator has not yet marked EduPulse as a trusted app in your school domain controls.`;
  }
  if (code === 'auth/popup-blocked') {
    return 'Sign-in popup was blocked by your browser. Please allow popups for this EduPulse URL and try again.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return `${OAUTH_VERIFICATION_FLAG} Sign-in popup was closed before completing authorization. If your institution restricted sign-in, check with your school IT administrator.`;
  }
  if (lower.includes('internal assertion failed') || lower.includes('pending promise was never set')) {
    return `${OAUTH_VERIFICATION_FLAG} Sign-in popup was interrupted before authorization completed. Please close any open login window and try again.`;
  }
  if (lower.includes('access_denied') || lower.includes('verification')) {
    return `${OAUTH_VERIFICATION_FLAG} Your organization blocked OAuth authorization. Verify you are using an authorized school account or ask your school administrator to trust your domain.`;
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This domain is not yet authorized for campus sign-in. Contact your school IT administrator.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts detected. Please wait a few moments and try again.';
  }
  return raw;
}

let activeAuthPopupPromise: Promise<unknown> | null = null;
let lastAuthPopupSettledAt = 0;

export function isAuthPopupActive(): boolean {
  return activeAuthPopupPromise !== null || isSigningIn;
}

export async function waitForAuthPopupSettled(): Promise<void> {
  if (!activeAuthPopupPromise) return;
  try {
    await activeAuthPopupPromise;
  } catch {
    // Ignore errors from the in-flight popup when merely awaiting settlement
  }
}

async function runExclusiveAuthPopup<T>(
  operation: () => Promise<T>,
  options?: { trackSigningIn?: boolean }
): Promise<T> {
  if (activeAuthPopupPromise) {
    throw new Error(
      'A sign-in or authorization window is already open. Please finish or close it before trying again.'
    );
  }
  const trackSigningIn = options?.trackSigningIn ?? true;
  const run = async (): Promise<T> => {
    if (trackSigningIn) {
      isSigningIn = true;
    }
    try {
      await auth.authStateReady().catch(() => {});
      const sinceLastMs = Date.now() - lastAuthPopupSettledAt;
      if (sinceLastMs < 40) {
        await new Promise((resolve) => setTimeout(resolve, 40 - sinceLastMs));
      }
      return await operation();
    } finally {
      lastAuthPopupSettledAt = Date.now();
      if (trackSigningIn) {
        isSigningIn = false;
      }
    }
  };

  const promise = run();
  activeAuthPopupPromise = promise;
  try {
    return await promise;
  } finally {
    if (activeAuthPopupPromise === promise) {
      activeAuthPopupPromise = null;
    }
  }
}

// Step 1A: Verified Google OAuth Sign-In (basic identity; Workspace scopes granted on-demand)
export async function signInWithSchoolGoogle(): Promise<{
  user: User;
  accessToken: string | null;
}> {
  return runExclusiveAuthPopup(async () => {
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const result = await signInWithPopup(auth, provider);
      const email = (result.user.email || '').toLowerCase();

      if (!result.user.emailVerified || !isAllowedSchoolEmail(email)) {
        cachedWorkspaceToken = null;
        grantedGroups.clear();
        await auth.signOut();
        throw new Error(
          `Access Denied: EduPulse requires a verified school or educator Google account. You signed in with ${email || 'an unrecognized email'}.`
        );
      }

      return { user: result.user, accessToken: cachedWorkspaceToken };
    } catch (err: unknown) {
      throw new Error(mapAuthError(err, 'Google'));
    }
  });
}

// Step 1B: Verified Microsoft Account Sign-In with Per-Campus Domain & Server Lock
const MS_GOV_CACHE_KEY = 'edupulse_ms_gov_cache';
const MS_GOV_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

interface CachedMsGovConfig {
  microsoftTenantId?: string;
  microsoftMultiTenant?: boolean;
  microsoftAllowedDomains?: string[];
  cachedAt: number;
}

function readCachedMsGovConfig(): CachedMsGovConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(MS_GOV_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedMsGovConfig;
    if (!parsed || typeof parsed.cachedAt !== 'number') return null;
    if (Date.now() - parsed.cachedAt > MS_GOV_CACHE_TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function signInWithSchoolMicrosoft(options?: {
  schoolId?: string;
  schoolName?: string;
  tenantId?: string;
  multiTenant?: boolean;
  allowedDomains?: string[];
}): Promise<{
  user: User;
  verifiedCampusDomain?: string;
}> {
  return runExclusiveAuthPopup(async () => {
    try {
      let resolvedOptions = options;
      if (!resolvedOptions?.tenantId && typeof window !== 'undefined') {
        const cachedGov = readCachedMsGovConfig();
        if (cachedGov) {
          resolvedOptions = {
            ...options,
            tenantId: options?.tenantId || cachedGov.microsoftTenantId,
            multiTenant: options?.multiTenant ?? cachedGov.microsoftMultiTenant ?? true,
            allowedDomains: options?.allowedDomains || cachedGov.microsoftAllowedDomains,
          };
        } else {
          // Non-blocking short cache refresh so Microsoft popup opens immediately
          void getDoc(doc(db, 'systemSettings', 'governance'))
            .then((govSnap) => {
              if (!govSnap.exists()) return;
              const data = govSnap.data() as CachedMsGovConfig;
              try {
                window.localStorage.setItem(
                  MS_GOV_CACHE_KEY,
                  JSON.stringify({
                    microsoftTenantId: data.microsoftTenantId,
                    microsoftMultiTenant: data.microsoftMultiTenant,
                    microsoftAllowedDomains: data.microsoftAllowedDomains,
                    cachedAt: Date.now(),
                  })
                );
              } catch {
                // Ignore storage write error
              }
            })
            .catch(() => {});
          resolvedOptions = {
            ...options,
            multiTenant: options?.multiTenant ?? true,
          };
        }
      }

      const provider = createMicrosoftProvider(undefined, {
        tenantId: resolvedOptions?.tenantId,
        multiTenant: resolvedOptions?.multiTenant,
      });
      const result = await signInWithPopup(auth, provider);
      const email = (result.user.email || '').trim().toLowerCase();
      const emailDomain = email.includes('@') ? email.split('@')[1] : '';

      if (!result.user.emailVerified || !isAllowedSchoolEmail(email)) {
        cachedWorkspaceToken = null;
        grantedGroups.clear();
        await auth.signOut();
        throw new Error(
          `Access Denied: EduPulse requires a verified school or educator Microsoft account. Your Microsoft email was ${email || 'unavailable'}.`
        );
      }

      const allowedList = (resolvedOptions?.allowedDomains || [])
        .map((d) => d.trim().toLowerCase())
        .filter(Boolean);

      if (
        allowedList.length > 0 &&
        !allowedList.some((allowed) => emailDomain === allowed || emailDomain.endsWith(`.${allowed}`))
      ) {
        cachedWorkspaceToken = null;
        grantedGroups.clear();
        await auth.signOut();
        throw new Error(
          `Microsoft account "${email}" does not belong to ${
            resolvedOptions?.schoolName || 'the selected campus'
          } (${allowedList.join(', ')}). Choose the matching campus or sign in with your campus Microsoft account.`
        );
      }

      // Reuse fresh popup ID token instead of forcing an extra network token refresh
      const idToken = await getFreshIdToken(result.user, false);
      const verifyController = new AbortController();
      const verifyTimer = setTimeout(() => verifyController.abort(), 8000);
      let verifyRes: globalThis.Response;
      try {
        verifyRes = await fetch('/api/auth/verify-microsoft', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            schoolId: resolvedOptions?.schoolId || '',
            expectedTenantId: resolvedOptions?.tenantId || '',
            allowedDomains: allowedList,
          }),
          signal: verifyController.signal,
        });
      } finally {
        clearTimeout(verifyTimer);
      }
      if (!verifyRes.ok) {
        const errData = (await verifyRes.json().catch(() => ({}))) as { error?: string };
        cachedWorkspaceToken = null;
        grantedGroups.clear();
        await auth.signOut();
        throw new Error(errData.error || 'Microsoft campus verification declined.');
      }

      return { user: result.user, verifiedCampusDomain: emailDomain };
    } catch (err: unknown) {
      throw new Error(mapAuthError(err, 'Microsoft'));
    }
  });
}

export async function testMicrosoftSignInDiagnostic(options?: {
  tenantId?: string;
  multiTenant?: boolean;
}): Promise<{
  ok: boolean;
  code: string;
  message: string;
  email?: string;
}> {
  try {
    return await runExclusiveAuthPopup(
      async () => {
        const provider = createMicrosoftProvider(auth.currentUser?.email || undefined, options);
        const res = auth.currentUser
          ? await linkWithPopup(auth.currentUser, provider)
          : await signInWithPopup(auth, provider);
        return {
          ok: true,
          code: 'OK',
          email: res.user.email || undefined,
          message: `Microsoft Entra ID OAuth handshake succeeded for ${res.user.email || 'verified account'}.`,
        };
      },
      { trackSigningIn: false }
    );
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || 'unknown')
        : 'unknown';
    if (code === 'auth/provider-already-linked' || code === 'auth/credential-already-in-use') {
      return {
        ok: true,
        code,
        message: 'Microsoft provider is enabled in Firebase and already linked to this account.',
      };
    }
    if (code === 'auth/operation-not-allowed') {
      return {
        ok: false,
        code,
        message: 'Microsoft Entra ID provider is not yet active on this deployment. Ask your school IT administrator to enable Microsoft SSO.',
      };
    }
    return {
      ok: false,
      code,
      message: mapAuthError(err, 'Microsoft'),
    };
  }
}

export async function linkSchoolProvider(providerType: 'google' | 'microsoft'): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Sign in first before linking an additional provider.');
  }
  await runExclusiveAuthPopup(
    async () => {
      if (!auth.currentUser) {
        throw new Error('Sign in first before linking an additional provider.');
      }
      try {
        const provider =
          providerType === 'microsoft'
            ? createMicrosoftProvider(auth.currentUser.email || undefined)
            : basicGoogleProvider;
        await linkWithPopup(auth.currentUser, provider);
      } catch (err: unknown) {
        throw new Error(mapAuthError(err, providerType === 'microsoft' ? 'Microsoft' : 'Google'));
      }
    },
    { trackSigningIn: false }
  );
}

function isFallbackEligibleWorkspaceError(err: unknown): boolean {
  const raw = (err instanceof Error ? err.message : String(err)).toLowerCase();
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '').toLowerCase()
      : '';
  return (
    raw.includes('admin_policy_enforced') ||
    raw.includes('org_internal') ||
    raw.includes('access_blocked') ||
    raw.includes('access_denied') ||
    raw.includes('invalid_scope') ||
    raw.includes('restricted') ||
    raw.includes('disallowed') ||
    raw.includes('unauthorized') ||
    raw.includes('insufficient') ||
    raw.includes('did not return a workspace access token') ||
    raw.includes('scope') ||
    code.includes('admin_policy_enforced') ||
    code.includes('auth/unauthorized')
  );
}

function isUserCancelledPopupError(err: unknown): boolean {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '').toLowerCase()
      : '';
  return code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request';
}

function applyTokenInfoScopes(scopesFromGoogle: string[], expiresInSec?: number): void {
  const cleanScopes = Array.from(
    new Set(
      scopesFromGoogle
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
  cachedGrantedScopes = cleanScopes;
  if (typeof expiresInSec === 'number' && Number.isFinite(expiresInSec) && expiresInSec > 0) {
    cachedTokenExpiresAt = Date.now() + expiresInSec * 1000;
  } else if (!cachedTokenExpiresAt) {
    cachedTokenExpiresAt = Date.now() + 55 * 60 * 1000;
  }

  grantedGroups.clear();
  const grantedSet = new Set(cleanScopes);
  for (const svc of WORKSPACE_SERVICE_META) {
    const anyPrimary = svc.primaryScopes.some((s) => grantedSet.has(s));
    const allRequired = (WORKSPACE_SCOPE_GROUPS[svc.group] || svc.primaryScopes).every((s) => grantedSet.has(s));
    if (anyPrimary || allRequired) {
      grantedGroups.add(svc.group);
      blockedGroupReasons.delete(svc.group);
    }
  }
  const coreKeys: WorkspaceScopeGroup[] = ['picker_drive', 'calendar', 'docs_forms', 'sheets', 'slides', 'tasks'];
  if (coreKeys.every((k) => grantedGroups.has(k))) {
    grantedGroups.add('core_bundle');
  }
  const tier1Keys: WorkspaceScopeGroup[] = [...coreKeys, 'meet', 'contacts', 'classroom'];
  if (tier1Keys.every((k) => grantedGroups.has(k))) {
    grantedGroups.add('tier1');
  }
  if (grantedGroups.has('tier1') && grantedGroups.has('calendar_gmail') && grantedGroups.has('chat')) {
    grantedGroups.add('all');
  }
}

async function verifyWorkspaceTokenScopes(
  token: string,
  fallbackGroup: WorkspaceScopeGroup
): Promise<{ verified: boolean; grantedScopes: string[]; expired: boolean }> {
  try {
    const res = await fetch(
      `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(token)}`,
      { signal: AbortSignal.timeout(5500) }
    );
    if (!res.ok) {
      if (res.status === 400 || res.status === 401) {
        return { verified: true, grantedScopes: [], expired: true };
      }
      markWorkspaceGroupGranted(fallbackGroup);
      return { verified: false, grantedScopes: [], expired: false };
    }
    const info = (await res.json()) as { scope?: string; expires_in?: string | number };
    const scopes = String(info.scope || '')
      .split(/\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const expiresIn = Number(info.expires_in) || 3300;
    if (scopes.length > 0) {
      applyTokenInfoScopes(scopes, expiresIn);
    } else {
      markWorkspaceGroupGranted(fallbackGroup);
    }
    return { verified: true, grantedScopes: scopes, expired: false };
  } catch {
    // Offline or blocked tokeninfo check: still honor credential token & expected group
    markWorkspaceGroupGranted(fallbackGroup);
    return { verified: false, grantedScopes: [], expired: false };
  }
}

function markWorkspaceGroupGranted(resolvedGroup: WorkspaceScopeGroup): void {
  grantedGroups.add(resolvedGroup);
  blockedGroupReasons.delete(resolvedGroup);
  if (resolvedGroup === 'core_bundle' || resolvedGroup === 'tier1' || resolvedGroup === 'all') {
    grantedGroups.add('core_bundle');
    (['picker_drive', 'calendar', 'docs_forms', 'sheets', 'slides', 'tasks'] as WorkspaceScopeGroup[]).forEach((g) => {
      grantedGroups.add(g);
      blockedGroupReasons.delete(g);
    });
  }
  if (resolvedGroup === 'tier1' || resolvedGroup === 'all') {
    grantedGroups.add('tier1');
    (['meet', 'contacts', 'classroom'] as WorkspaceScopeGroup[]).forEach((g) => {
      grantedGroups.add(g);
      blockedGroupReasons.delete(g);
    });
  }
  if (resolvedGroup === 'calendar_gmail' || resolvedGroup === 'all') {
    grantedGroups.add('calendar');
    grantedGroups.add('calendar_gmail');
    blockedGroupReasons.delete('calendar');
    blockedGroupReasons.delete('calendar_gmail');
  }
  if (resolvedGroup === 'all') {
    grantedGroups.add('chat');
    blockedGroupReasons.delete('chat');
  }
}

export async function probeWorkspaceSyncHealth(): Promise<WorkspaceSyncDiagnosticsState> {
  if (!cachedWorkspaceToken) {
    lastWorkspaceError = 'No active Workspace session token. Click Sync or Auto-Fallback Sync to authorize.';
    emitWorkspaceDiagnostics();
    return buildWorkspaceDiagnosticsSnapshot();
  }
  isWorkspaceSyncing = true;
  emitWorkspaceDiagnostics();
  try {
    const probe = await verifyWorkspaceTokenScopes(
      cachedWorkspaceToken,
      Array.from(grantedGroups)[0] || 'picker_drive'
    );
    lastWorkspaceSyncAt = new Date().toISOString();
    if (probe.expired) {
      cachedWorkspaceToken = null;
      cachedTokenExpiresAt = null;
      cachedGrantedScopes = [];
      grantedGroups.clear();
      lastWorkspaceError = 'Google Workspace OAuth token expired (tokens last ~60 minutes). Click Auto-Fallback Sync to refresh cleanly.';
    } else if (probe.verified && probe.grantedScopes.length === 0) {
      lastWorkspaceError = 'Workspace token is active but no app scopes were approved. Use Auto-Fallback Sync.';
    } else {
      lastWorkspaceError = null;
    }
    return buildWorkspaceDiagnosticsSnapshot();
  } finally {
    isWorkspaceSyncing = false;
    emitWorkspaceDiagnostics();
  }
}

// Step 2: Adaptive full-Workspace or per-app scope consent with true per-service progressive auto-fallback
export async function connectWorkspaceScopes(group: WorkspaceScopeGroup = 'all'): Promise<string> {
  lastWorkspaceStepDownNotice = null;
  lastWorkspaceError = null;
  isWorkspaceSyncing = true;
  emitWorkspaceDiagnostics();

  const currentEmail = (auth.currentUser?.email || '').trim().toLowerCase();
  const currentDomain = currentEmail.includes('@') ? currentEmail.split('@')[1] : '';
  const isConsumerEmail =
    !currentDomain ||
    ['gmail.com', 'googlemail.com', 'outlook.com', 'hotmail.com', 'live.com', 'yahoo.com', 'icloud.com'].includes(
      currentDomain
    );

  const runConsentPopup = async (scopes: string[]) => {
    const provider = new GoogleAuthProvider();
    const customParams: Record<string, string> = {
      include_granted_scopes: 'true',
    };
    if (currentEmail) {
      customParams.login_hint = currentEmail;
      if (!isConsumerEmail) {
        customParams.hd = currentDomain;
      }
    } else {
      customParams.prompt = 'select_account';
    }
    provider.setCustomParameters(customParams);
    scopes.forEach((s) => provider.addScope(s));
    return signInWithPopup(auth, provider);
  };

  const cascadeOrder: WorkspaceScopeGroup[] =
    group === 'all'
      ? ['all', 'tier1', 'core_bundle', 'picker_drive']
      : group === 'tier1'
      ? ['tier1', 'core_bundle', 'picker_drive']
      : group === 'core_bundle'
      ? ['core_bundle', 'picker_drive']
      : group === 'calendar_gmail'
      ? ['calendar_gmail', 'calendar']
      : group === 'picker_drive'
      ? ['picker_drive']
      : [group, 'picker_drive'];

  return runExclusiveAuthPopup(async () => {
    try {
      let result: Awaited<ReturnType<typeof runConsentPopup>> | null = null;
      let resolvedGroup: WorkspaceScopeGroup = group;
      let lastStageErr: unknown = null;

      for (let idx = 0; idx < cascadeOrder.length; idx += 1) {
        if (idx > 0) {
          await new Promise((resolve) => setTimeout(resolve, 220));
        }
        const candidateGroup = cascadeOrder[idx];
        const scopesToRequest =
          candidateGroup === 'all' ? WORKSPACE_SCOPES : WORKSPACE_SCOPE_GROUPS[candidateGroup];
        try {
          const popupRes = await runConsentPopup(scopesToRequest);
          const cred = GoogleAuthProvider.credentialFromResult(popupRes);
          if (!cred?.accessToken) {
            throw new Error(
              `${OAUTH_VERIFICATION_FLAG} Google did not return a Workspace access token for ${candidateGroup}.`
            );
          }
          result = popupRes;
          resolvedGroup = candidateGroup;
          if (idx > 0) {
            lastWorkspaceStepDownNotice =
              candidateGroup === 'tier1'
                ? 'Auto-Fallback Sync: Connected Tier 1 Academic Workspace Suite (restricted Gmail/Chat scopes skipped).'
                : candidateGroup === 'core_bundle'
                ? 'Auto-Fallback Sync: Connected Docs, Sheets, Slides, Forms, Calendar, Tasks & Drive cleanly.'
                : 'Auto-Fallback Sync: Connected core File Picker & Drive (drive.file) after broader bundle was restricted.';
          }
          break;
        } catch (stageErr: unknown) {
          lastStageErr = stageErr;
          if (isUserCancelledPopupError(stageErr)) {
            throw stageErr;
          }
          const reason = mapAuthError(stageErr, 'Google Workspace');
          blockedGroupReasons.set(candidateGroup, reason);
          if (!isFallbackEligibleWorkspaceError(stageErr) || idx === cascadeOrder.length - 1) {
            throw stageErr;
          }
        }
      }

      if (!result) {
        throw lastStageErr || new Error('Workspace authorization could not complete.');
      }

      const email = (result.user.email || '').toLowerCase();
      if (!result.user.emailVerified || !isAllowedSchoolEmail(email)) {
        cachedWorkspaceToken = null;
        cachedTokenExpiresAt = null;
        cachedGrantedScopes = [];
        grantedGroups.clear();
        throw new Error(`Account ${email} must be email-verified before connecting Google Workspace.`);
      }

      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.accessToken) {
        throw new Error(
          `${OAUTH_VERIFICATION_FLAG} Google did not return a Workspace access token for ${email}. Use Auto-Fallback Sync below.`
        );
      }
      cachedWorkspaceToken = credential.accessToken;
      cachedTokenExpiresAt = Date.now() + 55 * 60 * 1000;
      lastWorkspaceSyncAt = new Date().toISOString();
      await verifyWorkspaceTokenScopes(credential.accessToken, resolvedGroup);
      lastWorkspaceError = null;
      return cachedWorkspaceToken;
    } catch (err: unknown) {
      const mapped = mapAuthError(err, 'Google Workspace');
      lastWorkspaceError = mapped;
      blockedGroupReasons.set(group, mapped);
      throw new Error(mapped);
    } finally {
      isWorkspaceSyncing = false;
      emitWorkspaceDiagnostics();
    }
  });
}

export async function syncWorkspaceWithPerServiceFallback(
  servicesToTry: Array<Exclude<WorkspaceScopeGroup, 'all' | 'core_bundle' | 'tier1'>> = [
    'picker_drive',
    'calendar',
    'docs_forms',
    'sheets',
    'slides',
    'tasks',
    'classroom',
  ]
): Promise<{
  succeeded: WorkspaceScopeGroup[];
  blocked: Array<{ group: WorkspaceScopeGroup; reason: string }>;
  token: string | null;
}> {
  const succeeded: WorkspaceScopeGroup[] = [];
  const blocked: Array<{ group: WorkspaceScopeGroup; reason: string }> = [];

  for (const svc of servicesToTry) {
    try {
      await connectWorkspaceScopes(svc);
      succeeded.push(svc);
    } catch (err: unknown) {
      const reason = err instanceof Error ? err.message : `${svc} blocked`;
      blockedGroupReasons.set(svc, reason);
      blocked.push({ group: svc, reason });
      if (isUserCancelledPopupError(err)) {
        break;
      }
    }
  }

  lastWorkspaceStepDownNotice =
    succeeded.length > 0
      ? `Auto-Fallback Sync active: ${succeeded.length} service(s) connected${blocked.length > 0 ? `, ${blocked.length} skipped without stopping sync` : ''}.`
      : 'Auto-Fallback Sync completed with service restrictions recorded below.';
  if (succeeded.length > 0) {
    lastWorkspaceError = null;
  }
  emitWorkspaceDiagnostics();

  return {
    succeeded,
    blocked,
    token: cachedWorkspaceToken,
  };
}

export async function reconnectWorkspaceOAuth(group: WorkspaceScopeGroup = 'all'): Promise<string> {
  return connectWorkspaceScopes(group);
}

const PROFILE_CACHE_PREFIX = 'edupulse_profile_cache_';
const PROFILE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export interface CachedUserProfileSummary {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: AccountStatus;
  schoolId?: string;
  schoolName?: string;
  photoURL?: string;
  orgDomain?: string;
  accountKind?: AccountKind;
  authProvider?: string;
  preferredLanguage?: string;
  preferredTimezone?: string;
  lowBandwidthMode?: boolean;
  linkedStudentIds?: string[];
  cachedAt: number;
}

export function readCachedUserProfile(uid: string): CachedUserProfileSummary | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = window.localStorage.getItem(`${PROFILE_CACHE_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedUserProfileSummary;
    if (!parsed || parsed.uid !== uid || !parsed.email || !parsed.role || !parsed.status) {
      return null;
    }
    if (typeof parsed.cachedAt !== 'number' || Date.now() - parsed.cachedAt > PROFILE_CACHE_TTL_MS) {
      window.localStorage.removeItem(`${PROFILE_CACHE_PREFIX}${uid}`);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeCachedUserProfile(profile: {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: AccountStatus;
  schoolId?: string;
  schoolName?: string;
  photoURL?: string;
  orgDomain?: string;
  accountKind?: AccountKind;
  authProvider?: string;
  preferredLanguage?: string;
  preferredTimezone?: string;
  lowBandwidthMode?: boolean;
  linkedStudentIds?: string[];
}): void {
  if (typeof window === 'undefined' || !profile?.uid) return;
  try {
    const payload: CachedUserProfileSummary = {
      uid: profile.uid,
      email: profile.email,
      displayName: profile.displayName,
      role: profile.role,
      status: profile.status,
      ...(profile.schoolId ? { schoolId: profile.schoolId } : {}),
      ...(profile.schoolName ? { schoolName: profile.schoolName } : {}),
      ...(profile.photoURL ? { photoURL: profile.photoURL } : {}),
      ...(profile.orgDomain ? { orgDomain: profile.orgDomain } : {}),
      ...(profile.accountKind ? { accountKind: profile.accountKind } : {}),
      ...(profile.authProvider ? { authProvider: profile.authProvider } : {}),
      ...(profile.preferredLanguage ? { preferredLanguage: profile.preferredLanguage } : {}),
      ...(profile.preferredTimezone ? { preferredTimezone: profile.preferredTimezone } : {}),
      ...(typeof profile.lowBandwidthMode === 'boolean' ? { lowBandwidthMode: profile.lowBandwidthMode } : {}),
      ...(Array.isArray(profile.linkedStudentIds) ? { linkedStudentIds: profile.linkedStudentIds.slice(0, 10) } : {}),
      cachedAt: Date.now(),
    };
    window.localStorage.setItem(`${PROFILE_CACHE_PREFIX}${profile.uid}`, JSON.stringify(payload));
  } catch {
    // Ignore quota or storage restriction errors
  }
}

export function clearCachedUserProfile(uid?: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (uid) {
      window.localStorage.removeItem(`${PROFILE_CACHE_PREFIX}${uid}`);
      return;
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(PROFILE_CACHE_PREFIX)) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // Ignore storage access errors
  }
}

export function clearAllClientPerformanceCaches(): { clearedKeys: number } {
  let clearedKeys = 0;
  if (typeof window === 'undefined') return { clearedKeys };
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (
        k &&
        (k.startsWith(PROFILE_CACHE_PREFIX) || k === MS_GOV_CACHE_KEY)
      ) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => {
      window.localStorage.removeItem(k);
      clearedKeys += 1;
    });
  } catch {
    // Ignore storage access errors
  }
  return { clearedKeys };
}

export function purgeSessionSensitiveStorage(): void {
  cachedWorkspaceToken = null;
  cachedTokenExpiresAt = null;
  cachedGrantedScopes = [];
  grantedGroups.clear();
  blockedGroupReasons.clear();
  lastWorkspaceError = null;
  lastWorkspaceStepDownNotice = null;
  lastWorkspaceSyncAt = null;
  clearAllClientPerformanceCaches();
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.clear();
    } catch {
      // Ignore storage access errors in restricted contexts
    }
  }
  emitWorkspaceDiagnostics();
}

export async function logoutSchoolSession(): Promise<void> {
  purgeSessionSensitiveStorage();
  await auth.signOut();
}

export function subscribeSchoolAuth(
  onValidUser: (user: User | null) => void,
  onDomainRejected: (reason: string) => void
) {
  return onAuthStateChanged(auth, async (user) => {
    if (!user) {
      cachedWorkspaceToken = null;
      cachedTokenExpiresAt = null;
      cachedGrantedScopes = [];
      grantedGroups.clear();
      blockedGroupReasons.clear();
      emitWorkspaceDiagnostics();
      onValidUser(null);
      return;
    }

    const email = (user.email || '').toLowerCase();
    if (!user.emailVerified || !isAllowedSchoolEmail(email)) {
      cachedWorkspaceToken = null;
      grantedGroups.clear();
      if (!isSigningIn) {
        await auth.signOut();
        onDomainRejected(
          `Blocked: ${email || 'Account'} must be a verified Google or Microsoft OAuth account.`
        );
      }
      onValidUser(null);
      return;
    }

    onValidUser(user);
  });
}

export async function waitForAuthReady(timeoutMs = 3500): Promise<User | null> {
  if (auth.currentUser) return auth.currentUser;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (u: User | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      unsubscribe();
      resolve(u);
    };
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      if (u) finish(u);
    });
    const timer = window.setTimeout(() => {
      finish(auth.currentUser);
    }, timeoutMs);
  });
}

async function getFreshIdToken(user: User, forceRefresh = false): Promise<string> {
  if (forceRefresh) {
    return user.getIdToken(true);
  }
  try {
    const tokenResult = await user.getIdTokenResult(false);
    const expiresAtMs = tokenResult.expirationTime ? Date.parse(tokenResult.expirationTime) : 0;
    if (!expiresAtMs || expiresAtMs - Date.now() < 90_000) {
      return user.getIdToken(true);
    }
    return tokenResult.token;
  } catch {
    return user.getIdToken(true);
  }
}

export async function authenticatedApiFetch(
  input: string,
  init: RequestInit = {}
): Promise<globalThis.Response> {
  const user = (await waitForAuthReady()) || auth.currentUser;
  if (!user) {
    throw new Error('Please sign in with your EduPulse school account.');
  }
  const runOnce = async (forceRefresh: boolean) => {
    const idToken = await getFreshIdToken(user, forceRefresh);
    const headers = new Headers(init.headers || {});
    headers.set('Authorization', `Bearer ${idToken}`);
    return fetch(input, {
      ...init,
      cache: 'no-store',
      credentials: 'same-origin',
      headers,
    });
  };
  let res = await runOnce(false);
  if (res.status === 401) {
    await new Promise((r) => setTimeout(r, 120));
    res = await runOnce(true);
  } else if (res.status === 503) {
    await new Promise((r) => setTimeout(r, 320));
    res = await runOnce(false);
  }
  return res;
}

export async function refreshServerAuthContext(): Promise<void> {
  try {
    const currentUser = (await waitForAuthReady(1500)) || auth.currentUser;
    if (!currentUser) return;
    const idToken = await getFreshIdToken(currentUser, false);
    const res = await fetch('/api/ai/refresh-context', {
      method: 'POST',
      headers: { Authorization: `Bearer ${idToken}` },
    }).catch(() => null);
    if (res && res.status === 401) {
      const fresh = await getFreshIdToken(currentUser, true);
      await fetch('/api/ai/refresh-context', {
        method: 'POST',
        headers: { Authorization: `Bearer ${fresh}` },
      }).catch(() => {});
    }
  } catch {
    // Non-blocking cache invalidation
  }
}

export type AiTransportErrorCode =
  | 'PROXY_AUTH_REDIRECT'
  | 'SW_INTERCEPT'
  | 'SERVER_RESTART_HTML'
  | 'NON_JSON'
  | 'RATE_LIMIT'
  | 'NETWORK';

export class AiTransportError extends Error {
  code: AiTransportErrorCode;
  hint: string;
  retryable: boolean;

  constructor(
    message: string,
    code: AiTransportErrorCode,
    hint = 'Wait a moment and click Retry.',
    retryable = true
  ) {
    super(message);
    this.name = 'AiTransportError';
    this.code = code;
    this.hint = hint;
    this.retryable = retryable;
  }
}

export function getAiErrorInfo(err: unknown): {
  message: string;
  code: AiTransportErrorCode;
  hint: string;
  retryable: boolean;
} {
  if (err instanceof AiTransportError) {
    return {
      message: err.message,
      code: err.code,
      hint: err.hint,
      retryable: err.retryable,
    };
  }
  const msg = err instanceof Error ? err.message : String(err || 'AI request failed.');
  if (/rate threshold|429|peak demand|503|quota/i.test(msg)) {
    return {
      message: msg,
      code: 'RATE_LIMIT',
      hint: 'High demand right now — click Retry in a few seconds.',
      retryable: true,
    };
  }
  if (/redirected|sign-in|session/i.test(msg)) {
    return {
      message: msg,
      code: 'PROXY_AUTH_REDIRECT',
      hint: 'Reload this tab once to refresh the preview gateway session.',
      retryable: true,
    };
  }
  if (/html page|restarting|service worker/i.test(msg)) {
    return {
      message: msg,
      code: 'SERVER_RESTART_HTML',
      hint: 'Server preview proxy was warming up — click Retry to continue cleanly.',
      retryable: true,
    };
  }
  return {
    message: msg,
    code: 'NETWORK',
    hint: 'Click Retry to try again.',
    retryable: true,
  };
}

function looksLikeHtmlPayload(raw: string, contentType: string): boolean {
  const ct = contentType.toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/xhtml')) return true;
  const trimmed = raw.trim().slice(0, 260).toLowerCase();
  return (
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<head') ||
    trimmed.includes('<div id="root"')
  );
}

function classifyHtmlResponse(
  raw: string,
  res: Response,
  clearedSw: boolean
): {
  code: AiTransportErrorCode;
  message: string;
  hint: string;
} {
  const lowerUrl = (res.url || '').toLowerCase();
  const lowerBody = raw.slice(0, 2500).toLowerCase();
  const isLoginRedirect =
    res.redirected ||
    lowerUrl.includes('accounts.google.com') ||
    lowerUrl.includes('login') ||
    lowerBody.includes('accounts.google.com') ||
    lowerBody.includes('sign in - google accounts');

  if (isLoginRedirect) {
    return {
      code: 'PROXY_AUTH_REDIRECT',
      message:
        'Your browser preview session redirected the AI request to a gateway sign-in page.',
      hint: 'Reload this tab once to re-authorize the preview window, then retry.',
    };
  }

  const isSpaIndex =
    lowerBody.includes('<div id="root"') ||
    lowerBody.includes('edupulse') && lowerBody.includes('<script');

  if (isSpaIndex && (clearedSw || (typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller)))) {
    return {
      code: 'SW_INTERCEPT',
      message:
        'A cached browser service worker intercepted the AI route with the app shell page and has now been cleared.',
      hint: 'Click Retry now or reload the tab once if this keeps happening.',
    };
  }

  return {
    code: 'SERVER_RESTART_HTML',
    message:
      'EduPulse AI server or preview gateway was momentarily restarting and returned a temporary HTML status page.',
    hint: 'Wait 2–3 seconds and click Retry.',
  };
}

function summarizeNonJsonBody(raw: string): string {
  const plain = raw
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.slice(0, 180);
}

async function clearStaleApiServiceWorkers(): Promise<boolean> {
  let cleared = false;
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    try {
      const hadController = Boolean(navigator.serviceWorker.controller);
      const regs = await navigator.serviceWorker.getRegistrations();
      if (hadController || regs.length > 0) cleared = true;
      await Promise.all(
        regs.map(async (r) => {
          try {
            await r.unregister();
          } catch {
            await r.update().catch(() => {});
          }
        })
      );
    } catch {
      // Non-blocking
    }
  }
  if (typeof window !== 'undefined' && 'caches' in window) {
    try {
      const keys = await window.caches.keys();
      const targetKeys = keys.filter((k) => /workbox|precache|vite-pwa|html/i.test(k));
      if (targetKeys.length > 0) cleared = true;
      await Promise.all(targetKeys.map((k) => window.caches.delete(k).catch(() => false)));
    } catch {
      // Non-blocking
    }
  }
  return cleared;
}

async function waitForServerJsonReady(maxProbes = 5): Promise<boolean> {
  const probeDelays = [350, 750, 1250, 1800, 2400];
  for (let i = 0; i < maxProbes; i += 1) {
    try {
      const probeRes = await fetch(`/api/health?_cb=${Date.now()}&format=json`, {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          'Cache-Control': 'no-cache, no-store',
          'X-EduPulse-API': '1',
          'X-Requested-With': 'XMLHttpRequest',
          Pragma: 'no-cache',
        },
        signal: AbortSignal.timeout(4500),
      });
      const ct = (probeRes.headers.get('content-type') || '').toLowerCase();
      const jsonBadge = probeRes.headers.get('x-edupulse-json') === '1';
      if (probeRes.ok && (ct.includes('application/json') || jsonBadge)) {
        return true;
      }
    } catch {
      // Wait and try next probe
    }
    if (i < maxProbes - 1) {
      await new Promise((r) => setTimeout(r, probeDelays[i] ?? 1500));
    }
  }
  return false;
}

const clientAiCache = new Map<string, { expiresAt: number; data: unknown }>();
const CLIENT_AI_CACHE_MAX = 40;

function readClientAiCache<T>(key: string): T | null {
  const hit = clientAiCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    clientAiCache.delete(key);
    return null;
  }
  clientAiCache.delete(key);
  clientAiCache.set(key, hit);
  return hit.data as T;
}

function writeClientAiCache(key: string, data: unknown, ttlMs: number): void {
  if (ttlMs <= 0) return;
  if (clientAiCache.size >= CLIENT_AI_CACHE_MAX) {
    const oldest = clientAiCache.keys().next().value;
    if (oldest) clientAiCache.delete(oldest);
  }
  clientAiCache.set(key, { expiresAt: Date.now() + ttlMs, data });
}

export async function callServerAI<T = Record<string, unknown>>(
  endpoint: string,
  payload: Record<string, unknown>,
  options?: {
    timeoutMs?: number;
    taskLabel?: string;
    suppressGlobalVideo?: boolean;
    suppressPortalError?: boolean;
    cacheTtlMs?: number;
  }
): Promise<T> {
  const currentUser = (await waitForAuthReady()) || auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in with your EduPulse school account to use AI features.');
  }

  const normalizedEndpoint = endpoint.endsWith('/') && endpoint.length > 5 ? endpoint.slice(0, -1) : endpoint;
  const suppressPortalError = options?.suppressPortalError ?? normalizedEndpoint.startsWith('/api/ai/');
  const bodyString = JSON.stringify(payload);
  const cacheTtlMs = options?.cacheTtlMs ?? 0;
  const cacheKey = cacheTtlMs > 0 ? `${currentUser.uid}:${normalizedEndpoint}:${bodyString}` : '';
  if (cacheKey) {
    const cached = readClientAiCache<T>(cacheKey);
    if (cached !== null) {
      return cached;
    }
  }

  const taskId = startAsyncActivity(options?.taskLabel || 'Running EduPulse AI...', {
    suppressGlobalVideo: options?.suppressGlobalVideo,
  });

  const executeCall = async (forceRefresh: boolean, targetUrl: string, customBody?: string) => {
    const idToken = await getFreshIdToken(currentUser, forceRefresh);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), options?.timeoutMs ?? 45_000);
    try {
      return await fetch(targetUrl, {
        method: 'POST',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'Cache-Control': 'no-cache, no-store',
          'X-EduPulse-API': '1',
          'X-Requested-With': 'XMLHttpRequest',
          Pragma: 'no-cache',
          Authorization: `Bearer ${idToken}`,
        },
        body: customBody ?? bodyString,
        signal: controller.signal,
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('AI request timed out. Please check your Wi-Fi connection or try a shorter prompt.');
      }
      throw err;
    } finally {
      window.clearTimeout(timer);
    }
  };

  let clearedSwOnRetry = false;

  try {
    let res = await executeCall(false, normalizedEndpoint);
    if (res.status === 401) {
      await new Promise((r) => setTimeout(r, 140));
      res = await executeCall(true, normalizedEndpoint);
    }
    const transientRetryDelays = [650, 1550];
    for (let retryIdx = 0; retryIdx < transientRetryDelays.length; retryIdx += 1) {
      if (res.status !== 503 && res.status !== 429 && res.status !== 502 && res.status !== 504) {
        break;
      }
      const jitter = Math.floor(Math.random() * 200);
      const waitMs =
        (res.status === 429 ? transientRetryDelays[retryIdx] + 350 : transientRetryDelays[retryIdx]) + jitter;
      await new Promise((r) => setTimeout(r, waitMs));
      res = await executeCall(false, normalizedEndpoint);
    }

    let contentType = res.headers.get('content-type') || '';
    let rawText = await res.text();

    // Self-heal if a stale Service Worker, proxy warmup, or SPA cache returned HTML instead of API JSON
    if (looksLikeHtmlPayload(rawText, contentType)) {
      clearedSwOnRetry = await clearStaleApiServiceWorkers();
      await waitForServerJsonReady(5);
      const retryDelays = [450, 1200, 2400];
      for (const delayMs of retryDelays) {
        await new Promise((r) => setTimeout(r, delayMs));
        const bustSep = normalizedEndpoint.includes('?') ? '&' : '?';
        const bustedUrl = `${normalizedEndpoint}${bustSep}_cb=${Date.now()}&format=json`;
        res = await executeCall(false, bustedUrl);
        if (res.status === 401) {
          res = await executeCall(true, bustedUrl);
        }
        contentType = res.headers.get('content-type') || '';
        rawText = await res.text();
        if (!looksLikeHtmlPayload(rawText, contentType)) {
          break;
        }
      }
    }

    // Secondary alias resilience for Hope Drive document Q&A if primary path was blocked by an HTML cache/proxy
    if (
      looksLikeHtmlPayload(rawText, contentType) &&
      normalizedEndpoint === '/api/ai/hope-drive' &&
      (!payload?.action || payload.action === 'summarize_qa')
    ) {
      const aliasRes = await executeCall(false, `/api/ai/drive-assistant?_cb=${Date.now()}&format=json`);
      const aliasCt = aliasRes.headers.get('content-type') || '';
      const aliasText = await aliasRes.text();
      if (!looksLikeHtmlPayload(aliasText, aliasCt) && aliasRes.ok) {
        try {
          const aliasJson = JSON.parse(aliasText) as {
            summary?: string;
            answer?: string;
            keyPoints?: string[];
          };
          const normalizedOut = {
            reply: {
              answer: aliasJson.answer || aliasJson.summary || '',
              summary: aliasJson.summary || aliasJson.answer || '',
              keyPoints: Array.isArray(aliasJson.keyPoints) ? aliasJson.keyPoints : [],
              suggestedTags: [],
            },
          } as unknown as T;
          if (cacheKey) writeClientAiCache(cacheKey, normalizedOut, cacheTtlMs);
          return normalizedOut;
        } catch {
          // Continue to standard error reporting below
        }
      }
    }

    let data: Record<string, unknown> = {};
    if (rawText) {
      try {
        data = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        if (looksLikeHtmlPayload(rawText, contentType)) {
          const htmlDiag = classifyHtmlResponse(rawText, res, clearedSwOnRetry);
          throw new AiTransportError(htmlDiag.message, htmlDiag.code, htmlDiag.hint, true);
        }
        const snippet = summarizeNonJsonBody(rawText);
        if (!res.ok) {
          throw new AiTransportError(
            snippet
              ? `AI service returned HTTP ${res.status}: ${snippet}`
              : `AI service returned HTTP ${res.status}.`,
            res.status === 429 ? 'RATE_LIMIT' : 'NON_JSON',
            'Click Retry to try again.',
            true
          );
        }
        throw new AiTransportError(
          `AI endpoint (${normalizedEndpoint}) returned non-JSON text${snippet ? `: ${snippet}` : '.'}`,
          'NON_JSON',
          'Click Retry to try again.',
          true
        );
      }
    }
    if (!res.ok) {
      const msg =
        typeof data?.error === 'string' && data.error
          ? data.error
          : `AI request failed (${res.status})`;
      if (res.status >= 500 && !suppressPortalError) {
        reportPortalError({
          title: 'AI Service Temporarily Unavailable',
          message: `${msg} Please check your Wi-Fi or contact Campus IT Support if this continues.`,
          code: `AI_HTTP_${res.status}`,
          category: 'AI_SERVICE',
          source: normalizedEndpoint,
        });
      }
      throw new Error(msg);
    }
    if (cacheKey) {
      writeClientAiCache(cacheKey, data, cacheTtlMs);
    }
    return data as T;
  } catch (err: unknown) {
    if (!suppressPortalError && isConnectivityOrServerFailure(err)) {
      reportPortalError({
        title: 'Connection or AI Service Error',
        message:
          err instanceof Error
            ? `${err.message} Check your Wi-Fi connection or contact Campus IT Support.`
            : 'Unable to reach EduPulse AI. Check your Wi-Fi connection or contact Campus IT Support.',
        code: 'AI_CONNECTIVITY_ERROR',
        category: 'NETWORK',
        source: normalizedEndpoint,
      });
    }
    throw err;
  } finally {
    endAsyncActivity(taskId);
  }
}

export async function testServerAIDiagnostics(): Promise<{
  ok: boolean;
  model?: string;
  latencyMs?: number;
  priorityTier?: string;
  thinkingTier?: string;
  checkedAt?: string;
  error?: string;
}> {
  const currentUser = (await waitForAuthReady()) || auth.currentUser;
  if (!currentUser) {
    throw new Error('Sign in with your EduPulse account to run Live AI Diagnostics.');
  }
  const taskId = startAsyncActivity('Running AI Diagnostics...');
  try {
    const runDiag = async (forceRefresh: boolean, url: string) => {
      const idToken = await getFreshIdToken(currentUser, forceRefresh);
      return fetch(url, {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
        headers: {
          Accept: 'application/json',
          'Cache-Control': 'no-cache, no-store',
          'X-EduPulse-API': '1',
          'X-Requested-With': 'XMLHttpRequest',
          Pragma: 'no-cache',
          Authorization: `Bearer ${idToken}`,
        },
      });
    };
    let res = await runDiag(false, '/api/ai/diagnostics');
    if (res.status === 401) {
      await new Promise((r) => setTimeout(r, 120));
      res = await runDiag(true, '/api/ai/diagnostics');
    }
    if (res.status === 503) {
      await new Promise((r) => setTimeout(r, 380));
      res = await runDiag(false, '/api/ai/diagnostics');
    }
    let rawText = await res.text();
    let contentType = res.headers.get('content-type') || '';
    let clearedSw = false;
    if (looksLikeHtmlPayload(rawText, contentType)) {
      clearedSw = await clearStaleApiServiceWorkers();
      await waitForServerJsonReady(4);
      res = await runDiag(false, `/api/ai/diagnostics?_cb=${Date.now()}&format=json`);
      rawText = await res.text();
      contentType = res.headers.get('content-type') || '';
    }
    let data: {
      ok?: boolean;
      model?: string;
      latencyMs?: number;
      priorityTier?: string;
      thinkingTier?: string;
      checkedAt?: string;
      error?: string;
    } = {};
    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch {
        if (looksLikeHtmlPayload(rawText, contentType)) {
          const htmlDiag = classifyHtmlResponse(rawText, res, clearedSw);
          throw new AiTransportError(htmlDiag.message, htmlDiag.code, htmlDiag.hint, true);
        }
        const snippet = summarizeNonJsonBody(rawText);
        throw new Error(snippet || `AI diagnostics returned non-JSON HTTP ${res.status}`);
      }
    }
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `AI diagnostics returned HTTP ${res.status}`);
    }
    return {
      ok: true,
      model: data.model,
      latencyMs: data.latencyMs,
      priorityTier: data.priorityTier,
      thinkingTier: data.thinkingTier,
      checkedAt: data.checkedAt,
    };
  } catch (err: unknown) {
    if (isConnectivityOrServerFailure(err)) {
      reportPortalError({
        title: 'AI Diagnostics Connection Failed',
        message:
          err instanceof Error
            ? `${err.message} Check your Wi-Fi connection or contact Campus IT Support.`
            : 'Unable to complete AI diagnostics. Check your Wi-Fi or contact Campus IT Support.',
        code: 'AI_DIAG_FAIL',
        category: 'NETWORK',
        source: '/api/ai/diagnostics',
      });
    }
    throw err;
  } finally {
    endAsyncActivity(taskId);
  }
}

export interface AICitation {
  title: string;
  uri: string;
}

function computeNonOverlappingContinuation(existingText: string, continuation: string): string {
  const next = continuation || '';
  if (!next.trim()) return '';
  const prev = existingText || '';
  if (!prev) return next;
  const maxOverlap = Math.min(120, prev.length, next.length);
  for (let len = maxOverlap; len >= 12; len -= 1) {
    if (prev.slice(-len) === next.slice(0, len)) {
      return next.slice(len);
    }
  }
  const needsSpace = /[a-zA-Z0-9.,!?:;)]$/.test(prev) && /^[a-zA-Z0-9(\["']/.test(next);
  return needsSpace ? ` ${next}` : next;
}

export async function callServerAIStream(
  endpoint: string,
  payload: Record<string, unknown>,
  handlers: {
    onDelta: (chunkText: string) => void;
    onCitations?: (citations: AICitation[]) => void;
    onResult?: (data: unknown) => void;
    signal?: AbortSignal;
    taskLabel?: string;
    suppressGlobalVideo?: boolean;
    useBridgeHeader?: boolean;
  }
): Promise<void> {
  const currentUser = (await waitForAuthReady()) || auth.currentUser;
  if (!currentUser) {
    throw new Error('Please sign in with your EduPulse school account to use AI features.');
  }

  const suppressGlobalVideo = handlers.suppressGlobalVideo ?? true;
  const taskId = startAsyncActivity(handlers.taskLabel || 'Writing response...', {
    suppressGlobalVideo,
  });
  const startFetch = async (forceRefresh: boolean, targetUrl: string) => {
    const idToken = await getFreshIdToken(currentUser, forceRefresh);
    return fetch(targetUrl, {
      method: 'POST',
      cache: 'no-store',
      credentials: 'same-origin',
      headers: {
        Accept: 'text/event-stream, application/json',
        'Content-Type': 'application/json',
        'Cache-Control': 'no-cache, no-store',
        'X-EduPulse-API': '1',
        ...(handlers.useBridgeHeader ? { 'X-EduPulse-Stream': '1' } : {}),
        'X-Requested-With': 'XMLHttpRequest',
        Pragma: 'no-cache',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(payload),
      signal: handlers.signal,
    });
  };

  let accumulatedText = '';
  let receivedDeltaCount = 0;
  let receivedDone = false;
  let receivedResult = false;

  const extractReadablePreviewFromJson = (obj: Record<string, unknown>): string => {
    if (typeof obj.reply === 'string') return obj.reply;
    if (obj.reply && typeof obj.reply === 'object') {
      const r = obj.reply as { answer?: string; summary?: string };
      if (r.answer || r.summary) return r.answer || r.summary || '';
    }
    if (typeof obj.outputText === 'string' && obj.outputText) return obj.outputText;
    if (typeof obj.text === 'string' && obj.text) return obj.text;
    if (typeof obj.insights === 'string' && obj.insights) return obj.insights;
    if (typeof obj.replyMarkdown === 'string' && obj.replyMarkdown) return obj.replyMarkdown;
    if (obj.noticeDraft && typeof obj.noticeDraft === 'object') {
      const nd = obj.noticeDraft as { title?: string; message?: string };
      return [nd.title, nd.message].filter(Boolean).join('\n\n');
    }
    if (obj.coach && typeof obj.coach === 'object') {
      const c = obj.coach as { summary?: string; overview?: string };
      return c.summary || c.overview || '';
    }
    if (obj.assist && typeof obj.assist === 'object') {
      return (obj.assist as { summary?: string }).summary || '';
    }
    if (obj.study && typeof obj.study === 'object') {
      const s = obj.study as { answer?: string; summary?: string };
      return s.answer || s.summary || '';
    }
    return '';
  };

  const fallbackToUnary = async (continuationPrefix = '') => {
    const unaryEndpoint = endpoint.replace(/-stream$/, '');
    const resJson = await callServerAI<Record<string, unknown>>(
      unaryEndpoint,
      {
        ...payload,
        ...(continuationPrefix.trim() ? { continuationPrefix: continuationPrefix.slice(-1500) } : {}),
      },
      { suppressGlobalVideo: true, suppressPortalError: true, timeoutMs: 32_000 }
    );
    const fullText = extractReadablePreviewFromJson(resJson);
    const deltaOut = continuationPrefix
      ? computeNonOverlappingContinuation(continuationPrefix, fullText)
      : fullText;
    if (deltaOut) {
      accumulatedText += deltaOut;
      receivedDeltaCount += 1;
      handlers.onDelta(deltaOut);
    }
    if (Array.isArray(resJson.citations)) {
      handlers.onCitations?.(resJson.citations as AICitation[]);
    }
    receivedResult = true;
    handlers.onResult?.(resJson);
  };

  try {
    let streamRetried = false;
    while (true) {
      let res = await startFetch(false, endpoint);
      if (res.status === 401) {
        await new Promise((r) => setTimeout(r, 140));
        res = await startFetch(true, endpoint);
      }
      if (res.status === 503 || res.status === 429 || res.status === 502 || res.status === 504) {
        await new Promise((r) => setTimeout(r, res.status === 429 ? 1100 : 700));
        res = await startFetch(false, endpoint);
      }

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok) {
        const raw = await res.text();
        let msg = `AI stream failed (${res.status})`;
        try {
          const parsed = JSON.parse(raw) as { error?: string };
          if (parsed.error) msg = parsed.error;
        } catch {
          if (raw) msg = summarizeNonJsonBody(raw) || raw.slice(0, 180);
        }
        if (res.status >= 500 || res.status === 429 || looksLikeHtmlPayload(raw, contentType)) {
          if (looksLikeHtmlPayload(raw, contentType)) {
            await clearStaleApiServiceWorkers();
            await waitForServerJsonReady(5);
          } else if (res.status === 429 || res.status === 503 || /rate threshold|peak demand/i.test(msg)) {
            await new Promise((r) => setTimeout(r, 1100));
            await waitForServerJsonReady(2);
          }
          await fallbackToUnary('');
          return;
        }
        throw new Error(msg);
      }

      if (contentType.includes('text/html') || !res.body) {
        if (contentType.includes('text/html')) {
          await clearStaleApiServiceWorkers();
          await waitForServerJsonReady(5);
        }
        await fallbackToUnary('');
        return;
      }

      if (contentType.includes('application/json')) {
        const rawJson = await res.text();
        const parsed = JSON.parse(rawJson) as Record<string, unknown>;
        if (typeof parsed.error === 'string' && parsed.error) throw new Error(parsed.error);
        const previewTxt = extractReadablePreviewFromJson(parsed);
        if (previewTxt) {
          accumulatedText += previewTxt;
          handlers.onDelta(previewTxt);
        }
        if (Array.isArray(parsed.citations)) handlers.onCitations?.(parsed.citations as AICitation[]);
        handlers.onResult?.(parsed);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let capturedError = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        if (receivedDeltaCount === 0 && !receivedResult && looksLikeHtmlPayload(buffer, contentType)) {
          await reader.cancel().catch(() => {});
          await clearStaleApiServiceWorkers();
          await waitForServerJsonReady(5);
          await fallbackToUnary('');
          return;
        }
        const frames = buffer.split('\n\n');
        buffer = frames.pop() || '';
        for (const frame of frames) {
          const lines = frame.split('\n');
          for (const line of lines) {
            if (!line.startsWith('data:')) continue;
            const jsonStr = line.slice(5).trim();
            if (!jsonStr) continue;
            let evt: { type?: string; text?: string; citations?: AICitation[]; data?: unknown; error?: string };
            try {
              evt = JSON.parse(jsonStr);
            } catch {
              continue;
            }
            if (evt.type === 'delta' && evt.text) {
              receivedDeltaCount += 1;
              accumulatedText += evt.text;
              handlers.onDelta(evt.text);
            } else if (evt.type === 'citations' && Array.isArray(evt.citations)) {
              handlers.onCitations?.(evt.citations);
            } else if (evt.type === 'result' && evt.data !== undefined) {
              receivedResult = true;
              handlers.onResult?.(evt.data);
            } else if (evt.type === 'done') {
              receivedDone = true;
            } else if (evt.type === 'error') {
              capturedError = evt.error || 'AI stream interrupted.';
            }
          }
        }
      }

      const streamIncomplete =
        capturedError || !receivedDone || (receivedDeltaCount === 0 && !receivedResult);
      if (streamIncomplete && !handlers.signal?.aborted) {
        if (!streamRetried && receivedDeltaCount === 0 && !receivedResult) {
          streamRetried = true;
          await new Promise((r) => setTimeout(r, 350));
          continue;
        }
        await fallbackToUnary(accumulatedText);
      }
      return;
    }
  } catch (err: unknown) {
    if (handlers.signal?.aborted) {
      throw err;
    }
    if (err instanceof AiTransportError) {
      throw err;
    }
    try {
      await new Promise((r) => setTimeout(r, 250));
      await fallbackToUnary(accumulatedText);
      return;
    } catch (fallbackErr: unknown) {
      throw fallbackErr instanceof Error ? fallbackErr : err;
    }
  } finally {
    endAsyncActivity(taskId);
  }
}

export async function callServerAIStreamWithResult<T = Record<string, unknown>>(
  endpoint: string,
  payload: Record<string, unknown>,
  handlers?: {
    onWriting?: (accumulatedText: string, delta: string) => void;
    onCitations?: (citations: AICitation[]) => void;
    signal?: AbortSignal;
    taskLabel?: string;
    suppressGlobalVideo?: boolean;
  }
): Promise<T> {
  let writingBuffer = '';
  let resolvedResult: unknown;
  let hasResult = false;
  const isDedicatedStream = endpoint.endsWith('-stream');

  await callServerAIStream(endpoint, payload, {
    useBridgeHeader: !isDedicatedStream,
    signal: handlers?.signal,
    taskLabel: handlers?.taskLabel || 'Writing response...',
    suppressGlobalVideo: handlers?.suppressGlobalVideo ?? true,
    onDelta: (delta) => {
      writingBuffer += delta;
      handlers?.onWriting?.(writingBuffer, delta);
    },
    onCitations: handlers?.onCitations,
    onResult: (data) => {
      resolvedResult = data;
      hasResult = true;
    },
  });

  if (hasResult) {
    return resolvedResult as T;
  }
  return { text: writingBuffer, outputText: writingBuffer, reply: writingBuffer } as unknown as T;
}

