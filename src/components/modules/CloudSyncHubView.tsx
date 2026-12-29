import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  Download,
  ExternalLink,
  Globe,
  RefreshCw,
  ShieldCheck,
  StickyNote,
  Trash2,
  Users,
} from 'lucide-react';
import { collection, getCountFromServer } from 'firebase/firestore';
import firebaseConfig from '../../../firebase-applet-config.json';
import {
  clearAllClientPerformanceCaches,
  db,
  FIREBASE_AUTH_CALLBACK_URI,
  FIRESTORE_DATABASE_ID,
  FIRESTORE_TRANSPORT_MODE,
  GOOGLE_KEEP_ENTERPRISE_NOTICE,
  GOOGLE_OAUTH_CLIENT_ID,
  getFirestoreRuntimeInfo,
  getWorkspaceAccessToken,
  getWorkspaceSyncDiagnostics,
  probeWorkspaceSyncHealth,
  subscribeWorkspaceSyncState,
  testFirestoreConnection,
  type WorkspaceSyncDiagnosticsState,
} from '../../lib/firebase';
import { RolePalette, ToastKind } from '../../lib/roleTheme';
import { PortalTab, UserProfile } from '../../types/academic';
import { WorkspaceSyncDiagnosticsPanel } from './WorkspaceSyncDiagnosticsPanel';

interface CollectionCheck {
  name: string;
  label: string;
  route: PortalTab;
  count: number | null;
  status: 'idle' | 'loading' | 'ok' | 'denied' | 'error';
  detail?: string;
}

const MONITORED_COLLECTIONS: Array<{ name: string; label: string; route: PortalTab }> = [
  { name: 'schools', label: 'Integrated Schools', route: 'integrated_schools' },
  { name: 'users', label: 'User Accounts', route: 'users' },
  { name: 'classes', label: 'Active Classes', route: 'academics' },
  { name: 'assignments', label: 'Assignments', route: 'academics' },
  { name: 'submissions', label: 'Submissions', route: 'reports' },
  { name: 'feeInvoices', label: 'Tuition Invoices', route: 'fees' },
  { name: 'auditLogs', label: 'Audit Logs', route: 'audit' },
  { name: 'campusSupportTickets', label: 'Support Tickets', route: 'business_hub' },
  { name: 'partnerLicenses', label: 'Partner Licenses', route: 'business_hub' },
  { name: 'schoolPilotPipeline', label: 'Pilot Pipeline', route: 'business_hub' },
];

const CONSUMER_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'yahoo.com',
  'icloud.com',
  'proton.me',
  'protonmail.com',
]);

function getEmailDomain(email?: string | null): string {
  if (!email || !email.includes('@')) return '';
  return email.split('@')[1].trim().toLowerCase();
}

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

interface CloudSyncHubViewProps {
  user: UserProfile;
  palette: RolePalette;
  notify: (message: string, kind?: ToastKind) => void;
  onNavigateTab: (tab: PortalTab) => void;
  onOpenPrivateNotes: () => void;
}

export const CloudSyncHubView: React.FC<CloudSyncHubViewProps> = ({
  user,
  palette,
  notify,
  onNavigateTab,
  onOpenPrivateNotes,
}) => {
  const [wsDiag, setWsDiag] = useState<WorkspaceSyncDiagnosticsState>(() =>
    getWorkspaceSyncDiagnostics()
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [runningAll, setRunningAll] = useState(false);
  const [lastFullCheckAt, setLastFullCheckAt] = useState<string | null>(null);

  const [fbHealth, setFbHealth] = useState<{
    status: 'idle' | 'loading' | 'ok' | 'error';
    latencyMs: number | null;
    error?: string;
    checkedAt?: string;
  }>({ status: 'idle', latencyMs: null });

  const [collections, setCollections] = useState<CollectionCheck[]>(() =>
    MONITORED_COLLECTIONS.map((c) => ({ ...c, count: null, status: 'idle' }))
  );

  const [apiHealth, setApiHealth] = useState<{
    status: 'loading' | 'ok' | 'error';
    aiConfigured: boolean;
    mapsConfigured: boolean;
  }>({ status: 'loading', aiConfigured: false, mapsConfigured: false });

  const [dirProbe, setDirProbe] = useState<{
    status: 'idle' | 'loading' | 'ok' | 'restricted' | 'disconnected' | 'error';
    message: string;
    checkedAt?: string;
  }>({
    status: 'disconnected',
    message: 'Connect Google Workspace OAuth below to test Directory/People read readiness.',
  });

  useEffect(() => subscribeWorkspaceSyncState((next) => setWsDiag(next)), []);

  const emailDomain = getEmailDomain(user.email);
  const isConsumerAccount = !emailDomain || CONSUMER_EMAIL_DOMAINS.has(emailDomain);
  const hasDirectoryScope = wsDiag.grantedScopes.includes(
    'https://www.googleapis.com/auth/directory.readonly'
  );
  const hasContactsScope = wsDiag.grantedScopes.includes(
    'https://www.googleapis.com/auth/contacts.readonly'
  );

  const projectId = firebaseConfig.projectId;
  const dbId = FIRESTORE_DATABASE_ID;
  const fsRuntime = getFirestoreRuntimeInfo();
  const firebaseConsoleBase = `https://console.firebase.google.com/project/${projectId}`;
  const adminConsoleLinks = [
    { label: 'Admin Home', href: 'https://admin.google.com/ac/home', desc: 'Overview & domain health' },
    { label: 'Users', href: 'https://admin.google.com/ac/users', desc: 'Accounts & role assignment' },
    { label: 'Org Units', href: 'https://admin.google.com/ac/orgunits', desc: 'School & grade structure' },
    { label: 'Groups', href: 'https://admin.google.com/ac/groups', desc: 'Staff & class mailing groups' },
    {
      label: 'App Access Control',
      href: 'https://admin.google.com/ac/owl/list?tab=configuredApps',
      desc: 'Trust EduPulse OAuth client',
    },
    { label: 'Audit & Investigation', href: 'https://admin.google.com/ac/reporting/audit/user', desc: 'Security & token logs' },
  ];
  const firebaseLinks = [
    { label: 'Project Overview', href: `${firebaseConsoleBase}/overview`, desc: 'Billing, apps & alerts' },
    {
      label: 'Firestore Data',
      href: `${firebaseConsoleBase}/firestore/databases/${dbId}/data`,
      desc: 'Inspect live collections',
    },
    {
      label: 'Firestore Rules',
      href: `${firebaseConsoleBase}/firestore/databases/${dbId}/rules`,
      desc: 'Review security rules',
    },
    { label: 'Authentication', href: `${firebaseConsoleBase}/authentication/users`, desc: 'Google sign-in users' },
    {
      label: 'Usage & Quota',
      href: `${firebaseConsoleBase}/firestore/databases/${dbId}/usage`,
      desc: 'Daily reads & writes',
    },
  ];

  const handleCopy = async (label: string, value: string, key: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      notify(`${label} copied to clipboard.`, 'success');
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
    } catch {
      notify(`Could not copy ${label}.`, 'error');
    }
  };

  const runApiHealthProbe = useCallback(async () => {
    setApiHealth((prev) => ({ ...prev, status: 'loading' }));
    try {
      const res = await fetch('/api/health');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        ok?: boolean;
        aiConfigured?: boolean;
        mapsConfigured?: boolean;
      };
      setApiHealth({
        status: data.ok ? 'ok' : 'error',
        aiConfigured: Boolean(data.aiConfigured),
        mapsConfigured: Boolean(data.mapsConfigured),
      });
    } catch {
      setApiHealth({ status: 'error', aiConfigured: false, mapsConfigured: false });
    }
  }, []);

  const runFirebaseCheck = useCallback(async () => {
    setFbHealth({ status: 'loading', latencyMs: null });
    setCollections(MONITORED_COLLECTIONS.map((c) => ({ ...c, count: null, status: 'loading' })));
    const start = performance.now();
    const conn = await testFirestoreConnection();
    const latencyMs = Math.round(performance.now() - start);
    const checkedAt = new Date().toLocaleTimeString();

    if (!conn.ok) {
      setFbHealth({
        status: 'error',
        latencyMs,
        error: conn.error || 'Firestore unreachable.',
        checkedAt,
      });
    } else {
      setFbHealth({ status: 'ok', latencyMs, checkedAt });
    }

    const updated = await Promise.all(
      MONITORED_COLLECTIONS.map(async (item): Promise<CollectionCheck> => {
        try {
          const snap = await getCountFromServer(collection(db, item.name));
          return { ...item, count: snap.data().count, status: 'ok' };
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : String(err);
          const isDenied = msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient');
          return {
            ...item,
            count: null,
            status: isDenied ? 'denied' : 'error',
            detail: isDenied ? 'Blocked by security rules for current account' : msg,
          };
        }
      })
    );
    setCollections(updated);
  }, []);

  const runDirectoryProbe = useCallback(async () => {
    const token = getWorkspaceAccessToken();
    if (!token) {
      setDirProbe({
        status: 'disconnected',
        message: 'No active Google Workspace session token. Connect OAuth below to run a live Directory check.',
      });
      return;
    }
    setDirProbe({ status: 'loading', message: 'Probing Google People / Directory API...' });
    const checkedAt = new Date().toLocaleTimeString();
    try {
      await probeWorkspaceSyncHealth();
      const latest = getWorkspaceSyncDiagnostics();
      const canReadDir = latest.grantedScopes.includes('https://www.googleapis.com/auth/directory.readonly');
      const canReadContacts = latest.grantedScopes.includes('https://www.googleapis.com/auth/contacts.readonly');
      if (!canReadDir && !canReadContacts) {
        setDirProbe({
          status: 'restricted',
          message: 'Active token does not include Directory or Contacts read scopes. Reconnect Tier 1 scopes to check.',
          checkedAt,
        });
        return;
      }
      const endpoint = canReadDir
        ? 'https://people.googleapis.com/v1/people:listDirectoryPeople?readMask=names,emailAddresses&sources=DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE&pageSize=1'
        : 'https://people.googleapis.com/v1/people/me/connections?personFields=names&pageSize=1';
      const res = await fetch(endpoint, { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) {
        setDirProbe({
          status: 'ok',
          message: canReadDir
            ? 'Live domain directory read succeeded via People API.'
            : 'Live Google Contacts read succeeded (domain directory requires a Workspace org account).',
          checkedAt,
        });
      } else if (res.status === 403 || res.status === 404) {
        setDirProbe({
          status: 'restricted',
          message: isConsumerAccount
            ? 'Consumer @gmail.com account detected. Managed domain directories require a Google Workspace org account.'
            : `Google returned HTTP ${res.status}. Enable directory sharing or approve EduPulse in Admin Console.`,
          checkedAt,
        });
      } else {
        setDirProbe({
          status: 'error',
          message: `Directory check returned HTTP ${res.status}. Reconnect OAuth and retry.`,
          checkedAt,
        });
      }
    } catch (err: unknown) {
      setDirProbe({
        status: 'error',
        message: err instanceof Error ? err.message : 'Directory probe failed.',
        checkedAt,
      });
    }
  }, [isConsumerAccount]);

  const handleRunFullCheck = useCallback(async () => {
    setRunningAll(true);
    try {
      await Promise.all([runFirebaseCheck(), runApiHealthProbe(), runDirectoryProbe()]);
      setLastFullCheckAt(new Date().toLocaleTimeString());
    } finally {
      setRunningAll(false);
    }
  }, [runApiHealthProbe, runDirectoryProbe, runFirebaseCheck]);

  useEffect(() => {
    void handleRunFullCheck();
  }, [handleRunFullCheck]);

  const verifiedCollections = collections.filter((c) => c.status === 'ok').length;
  const totalRecords = collections.reduce((sum, c) => sum + (c.count || 0), 0);

  const handleExportReport = (format: 'md' | 'json') => {
    const stamp = new Date().toISOString();
    const payload = {
      generatedAt: stamp,
      actorEmail: user.email,
      firebase: {
        projectId,
        firestoreDatabaseId: dbId,
        transportMode: FIRESTORE_TRANSPORT_MODE,
        cacheMode: fsRuntime.cacheMode,
        configHasExplicitDbId: fsRuntime.configHasExplicitDbId,
        authDomain: firebaseConfig.authDomain,
        status: fbHealth.status,
        latencyMs: fbHealth.latencyMs,
        verifiedCollections,
        totalRecords,
        collections: collections.map((c) => ({
          name: c.name,
          label: c.label,
          count: c.count,
          status: c.status,
        })),
      },
      googleAdminConsole: {
        accountDomain: emailDomain || 'unknown',
        accountType: isConsumerAccount ? 'Consumer' : 'Managed Workspace Domain',
        oauthConnected: wsDiag.hasToken,
        grantedScopeCount: wsDiag.grantedScopes.length,
        directoryReadScope: hasDirectoryScope,
        contactsReadScope: hasContactsScope,
        probeStatus: dirProbe.status,
        probeMessage: dirProbe.message,
      },
      googleKeep: {
        status: 'Enterprise domain-wide delegation required',
        fallback: 'EduPulse Private Notes Pad (Firestore real-time sync)',
      },
      platformServices: apiHealth,
    };

    if (format === 'json') {
      downloadTextFile(
        `edupulse-cloud-sync-${stamp.slice(0, 10)}.json`,
        JSON.stringify(payload, null, 2),
        'application/json'
      );
      notify('Cloud sync JSON report downloaded.', 'success');
      return;
    }

    const md = [
      '# EduPulse Cloud Sync Report',
      '',
      `Generated: ${stamp}`,
      `Account: ${user.email}`,
      '',
      '## Firebase Firestore',
      `- Project ID: \`${projectId}\``,
      `- Database ID: \`${dbId}\``,
      `- Transport Mode: \`${FIRESTORE_TRANSPORT_MODE}\``,
      `- Cache Mode: \`${fsRuntime.cacheMode}\``,
      `- Status: ${fbHealth.status.toUpperCase()}${fbHealth.latencyMs !== null ? ` (${fbHealth.latencyMs} ms)` : ''}`,
      `- Verified Collections: ${verifiedCollections}/${collections.length}`,
      `- Total Counted Records: ${totalRecords}`,
      '',
      '| Collection | Label | Records | Status |',
      '| --- | --- | ---: | --- |',
      ...collections.map(
        (c) => `| \`${c.name}\` | ${c.label} | ${c.count ?? '—'} | ${c.status} |`
      ),
      '',
      '## Google Admin Console & Workspace',
      `- Account Type: ${payload.googleAdminConsole.accountType} (\`${payload.googleAdminConsole.accountDomain}\`)`,
      `- Active OAuth Scopes: ${wsDiag.grantedScopes.length}`,
      `- Directory Probe: ${dirProbe.status} — ${dirProbe.message}`,
      '',
      '## Google Keep Status',
      `- ${GOOGLE_KEEP_ENTERPRISE_NOTICE}`,
      '',
      '## Platform Services',
      `- Express API: ${apiHealth.status}`,
      `- AI Backend: ${apiHealth.aiConfigured ? 'Configured' : 'Not configured'}`,
      `- Google Maps Platform: ${apiHealth.mapsConfigured ? 'Configured' : 'Pending'}`,
    ].join('\n');

    downloadTextFile(
      `edupulse-cloud-sync-${stamp.slice(0, 10)}.md`,
      md,
      'text/markdown'
    );
    notify('Cloud sync Markdown report downloaded.', 'success');
  };

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <header className="flex flex-col gap-4 border-b border-slate-200 pb-5 sm:flex-row sm:items-end sm:justify-between dark:border-slate-800">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Manager Infrastructure</span>
            <span aria-hidden="true">·</span>
            <span>Live Diagnostics</span>
            {lastFullCheckAt && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">Checked {lastFullCheckAt}</span>
              </>
            )}
          </div>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-white">
            Cloud Sync Hub
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-300">
            Monitor live Firebase health, aggregate collection counts, security rules access, and Google Admin Console readiness with direct console links.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleRunFullCheck()}
            disabled={runningAll}
            className={`inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 text-xs font-semibold text-white transition disabled:opacity-60 ${palette.primaryBg} ${palette.primaryHover}`}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${runningAll ? 'animate-spin' : ''}`} />
            <span>{runningAll ? 'Checking...' : 'Run Sync Check'}</span>
          </button>
          <button
            type="button"
            onClick={() => handleExportReport('md')}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export MD</span>
          </button>
          <button
            type="button"
            onClick={() => handleExportReport('json')}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <span>JSON</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const { clearedKeys } = clearAllClientPerformanceCaches();
              notify(
                clearedKeys > 0
                  ? `Cleared ${clearedKeys} local cache key(s). Next load will refresh live.`
                  : 'Local performance caches are already clean.',
                'success'
              );
            }}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear Cache</span>
          </button>
        </div>
      </header>

      {/* Unified Live Status Strip (Single-Elevation Hairline Grid) */}
      <section
        aria-label="Unified Cloud Sync Status"
        className="grid grid-cols-1 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-4 lg:divide-x dark:divide-slate-800 dark:border-slate-800 dark:bg-[#111B2E]"
      >
        <div className="p-4">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>Firebase Firestore</span>
            <Database className="h-3.5 w-3.5" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span
              className={`font-display text-lg font-bold ${
                fbHealth.status === 'ok'
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : fbHealth.status === 'error'
                  ? 'text-rose-700 dark:text-rose-400'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {fbHealth.status === 'loading'
                ? 'Checking...'
                : fbHealth.status === 'ok'
                ? 'Reachable'
                : fbHealth.status === 'error'
                ? 'Issue Found'
                : 'Idle'}
            </span>
            {fbHealth.latencyMs !== null && (
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                {fbHealth.latencyMs} ms
              </span>
            )}
          </div>
          <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            {verifiedCollections}/{collections.length} collections · {totalRecords.toLocaleString()} docs
          </div>
        </div>

        <div className="p-4">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>Google Admin Directory</span>
            <Users className="h-3.5 w-3.5" />
          </div>
          <div className="mt-1.5 font-display text-lg font-bold text-slate-900 dark:text-white">
            {isConsumerAccount ? 'Consumer Gmail' : 'Workspace Domain'}
          </div>
          <div className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
            {emailDomain || 'No domain'} · {dirProbe.status === 'ok' ? 'Directory Verified' : wsDiag.hasToken ? `${wsDiag.grantedScopes.length} scopes active` : 'OAuth Disconnected'}
          </div>
        </div>

        <div className="p-4">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>Google Keep API</span>
            <StickyNote className="h-3.5 w-3.5" />
          </div>
          <div className="mt-1.5 font-display text-lg font-bold text-amber-700 dark:text-amber-400">
            Enterprise Only
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Using Firestore Private Notes sync
          </div>
        </div>

        <div className="p-4">
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
            <span>Maps &amp; API Server</span>
            <Globe className="h-3.5 w-3.5" />
          </div>
          <div
            className={`mt-1.5 font-display text-lg font-bold ${
              apiHealth.status === 'ok' && apiHealth.mapsConfigured
                ? 'text-emerald-700 dark:text-emerald-400'
                : apiHealth.status === 'loading'
                ? 'text-slate-900 dark:text-white'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {apiHealth.status === 'loading'
              ? 'Checking...'
              : apiHealth.status === 'ok' && apiHealth.mapsConfigured
              ? 'All Ready'
              : 'Needs Check'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            AI: {apiHealth.aiConfigured ? 'Ready' : 'Off'} · Maps: {apiHealth.mapsConfigured ? 'Ready' : 'Pending'}
          </div>
        </div>
      </section>

      {/* Main 2-Column Split: Firebase Sync & Google Admin Console */}
      <div className="grid gap-6 xl:grid-cols-12">
        {/* Firebase Live Health & Collection Counts */}
        <section
          aria-label="Firebase Firestore Sync"
          className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 xl:col-span-7 dark:border-slate-800 dark:bg-[#111B2E]"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 font-display text-lg font-bold text-slate-900 dark:text-white">
                <Database className="h-4.5 w-4.5 text-indigo-600 dark:text-indigo-400" />
                <span>Firebase Sync &amp; Rules Health</span>
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Uses aggregate server counts (<span className="font-mono">getCountFromServer</span>) to stay quota-efficient while verifying live Firestore security rules.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void runFirebaseCheck()}
              disabled={fbHealth.status === 'loading'}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${fbHealth.status === 'loading' ? 'animate-spin' : ''}`} />
              <span>Re-check</span>
            </button>
          </div>

          {/* Identifiers */}
          <dl className="grid gap-3 border-y border-slate-100 py-3.5 text-xs sm:grid-cols-2 dark:border-slate-800">
            <div className="min-w-0">
              <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Project ID</dt>
              <dd className="mt-0.5 flex items-center gap-1.5">
                <span className="truncate font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {projectId}
                </span>
                <button
                  type="button"
                  aria-label="Copy Firebase Project ID"
                  onClick={() => void handleCopy('Project ID', projectId, 'proj')}
                  className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  {copiedKey === 'proj' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Database ID</dt>
              <dd className="mt-0.5 flex items-center gap-1.5">
                <span className="truncate font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {dbId}
                </span>
                <button
                  type="button"
                  aria-label="Copy Firestore Database ID"
                  onClick={() => void handleCopy('Database ID', dbId, 'db')}
                  className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  {copiedKey === 'db' ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Transport Mode</dt>
              <dd className="mt-0.5 truncate font-mono font-semibold text-slate-900 dark:text-slate-100">
                {FIRESTORE_TRANSPORT_MODE}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Cache &amp; Config Source</dt>
              <dd className="mt-0.5 truncate font-mono font-semibold text-slate-900 dark:text-slate-100">
                {fsRuntime.cacheMode} · {fsRuntime.configHasExplicitDbId ? 'config-file' : 'runtime-fallback'}
              </dd>
            </div>
          </dl>

          {fbHealth.status === 'error' && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/35 dark:text-rose-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <span>{fbHealth.error}</span>
            </div>
          )}

          {/* Dense Tabular Collection Table */}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[460px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="py-2 pr-3 font-medium">Collection</th>
                  <th className="py-2 pr-3 font-medium">Rules Status</th>
                  <th className="py-2 pr-3 text-right font-medium">Documents</th>
                  <th className="py-2 text-right font-medium">Open</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {collections.map((c) => (
                  <tr
                    key={c.name}
                    className="transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                  >
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{c.label}</div>
                      <div className="font-mono text-[10px] text-slate-400">{c.name}</div>
                    </td>
                    <td className="py-2.5 pr-3">
                      {c.status === 'loading' ? (
                        <span className="text-slate-400">Checking...</span>
                      ) : c.status === 'ok' ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Verified</span>
                        </span>
                      ) : c.status === 'denied' ? (
                        <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400" title={c.detail}>
                          <ShieldCheck className="h-3.5 w-3.5" />
                          <span>Restricted</span>
                        </span>
                      ) : (
                        <span className="text-rose-600 dark:text-rose-400" title={c.detail}>
                          Error
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {c.status === 'loading' ? (
                        <span className="inline-block h-3.5 w-10 animate-pulse motion-reduce:animate-none rounded bg-slate-200 dark:bg-slate-800" />
                      ) : c.count !== null ? (
                        c.count.toLocaleString()
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onNavigateTab(c.route)}
                        className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-indigo-700 hover:underline dark:text-indigo-400"
                      >
                        <span>View</span>
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Direct Firebase Console Links */}
          <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
              Firebase Console Links
            </h3>
            <div className="mt-2.5 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {firebaseLinks.map((link) => (
                <a
                  key={link.label}
                  href={link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-start justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2.5 transition hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-800 dark:hover:border-indigo-800 dark:hover:bg-indigo-950/30"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {link.label}
                    </div>
                    <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                      {link.desc}
                    </div>
                  </div>
                  <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-indigo-600 dark:group-hover:text-indigo-400" />
                </a>
              ))}
            </div>
          </div>
        </section>

        {/* Google Admin Console & Google Keep Enterprise Status */}
        <div className="space-y-6 xl:col-span-5">
          <section
            aria-label="Google Admin Console Sync"
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111B2E]"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 font-display text-lg font-bold text-slate-900 dark:text-white">
                  <Cloud className="h-4.5 w-4.5 text-blue-600 dark:text-blue-400" />
                  <span>Google Admin Console</span>
                </h2>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Live Directory readiness, Workspace trust details, and Admin Console shortcuts.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void runDirectoryProbe()}
                disabled={dirProbe.status === 'loading'}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${dirProbe.status === 'loading' ? 'animate-spin' : ''}`} />
                <span>Probe</span>
              </button>
            </div>

            <div
              className={`rounded-xl border p-3 text-xs ${
                dirProbe.status === 'ok'
                  ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
                  : dirProbe.status === 'error'
                  ? 'border-rose-200 bg-rose-50/60 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200'
                  : 'border-slate-200 bg-slate-50/70 text-slate-700 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-300'
              }`}
            >
              <div className="font-semibold">
                {isConsumerAccount
                  ? 'Consumer Google Account (@' + (emailDomain || 'gmail.com') + ')'
                  : 'Managed Workspace Domain (@' + emailDomain + ')'}
              </div>
              <p className="mt-1 leading-relaxed">{dirProbe.message}</p>
            </div>

            {/* Copyable OAuth Client / Callback Reference for Admin Trust */}
            <div className="space-y-2 border-y border-slate-100 py-3 text-xs dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    OAuth Client ID (App Access Control)
                  </div>
                  <div className="truncate font-mono text-[11px] text-slate-900 dark:text-slate-100">
                    {GOOGLE_OAUTH_CLIENT_ID}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopy('OAuth Client ID', GOOGLE_OAUTH_CLIENT_ID, 'oauth')}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {copiedKey === 'oauth' ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                  <span>Copy</span>
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                    Firebase Auth Callback URI
                  </div>
                  <div className="truncate font-mono text-[11px] text-slate-900 dark:text-slate-100">
                    {FIREBASE_AUTH_CALLBACK_URI}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopy('Callback URI', FIREBASE_AUTH_CALLBACK_URI, 'cb')}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  {copiedKey === 'cb' ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                  <span>Copy</span>
                </button>
              </div>
            </div>

            {/* Admin Console Shortcuts */}
            <div className="grid gap-2 sm:grid-cols-2">
              {adminConsoleLinks.map((link) => (
                <a
                  key={link.label}
                  href={link.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="group flex items-start justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 transition hover:border-blue-300 hover:bg-blue-50/40 dark:border-slate-800 dark:hover:border-blue-800 dark:hover:bg-blue-950/30"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {link.label}
                    </div>
                    <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                      {link.desc}
                    </div>
                  </div>
                  <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-blue-400" />
                </a>
              ))}
            </div>
          </section>

          {/* Google Keep Enterprise Status & Private Notes Shortcut */}
          <section
            aria-label="Google Keep Enterprise Status"
            className="space-y-3 rounded-2xl border border-amber-200/80 bg-amber-50/40 p-5 dark:border-amber-900/50 dark:bg-amber-950/20"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 font-display text-base font-bold text-slate-900 dark:text-white">
                  <StickyNote className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  <span>Google Keep Status</span>
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  {GOOGLE_KEEP_ENTERPRISE_NOTICE}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onOpenPrivateNotes}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-200"
              >
                <StickyNote className="h-3.5 w-3.5" />
                <span>Open Private Notes Pad</span>
              </button>
              <a
                href="https://keep.google.com"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-amber-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-amber-50 dark:border-amber-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <span>Open keep.google.com</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </section>
        </div>
      </div>

      {/* Live Per-Service Google Workspace OAuth Diagnostics */}
      <WorkspaceSyncDiagnosticsPanel
        canConnectTier1={true}
        canConnectTier2={true}
        primaryButtonClass={`${palette.primaryBg} ${palette.primaryHover} text-white`}
        notify={notify}
        onSyncUpdated={() => void runDirectoryProbe()}
      />
    </div>
  );
};
