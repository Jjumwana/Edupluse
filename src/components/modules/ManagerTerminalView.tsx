import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Command,
  Copy,
  Download,
  Lock,
  PanelRightClose,
  PanelRightOpen,
  Play,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react';
import { collection, doc, getCountFromServer, getDoc, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import {
  publishAppRelease,
  rebroadcastAppRelease,
  setAppReleaseStatus,
} from '../../lib/appReleasesService';
import { checkForUpdatesNow, getAppUpdateSnapshot, subscribeAppUpdate } from '../../lib/appUpdateEngine';
import {
  flushOfflineOutbox,
  getOfflineEngineState,
  refreshOutboxFromDb,
} from '../../lib/offlineSyncEngine';
import {
  loadSavedMacros,
  saveMacros,
  TERMINAL_COMMAND_CATALOG,
  TerminalCommandPalette,
  TerminalDataTable,
  TerminalSidePanel,
  type TerminalMacro,
  type TerminalTablePayload,
} from './ManagerTerminalExtras';
import {
  exportAllDocumentsZip,
  type ExportBundleFormat,
} from '../../lib/exportAllDocuments';
import { APP_VERSION } from '../../lib/appVersion';
import {
  applySimplePipeline,
  buildTerminalVfs,
  findVfsMatches,
  getVfsNode,
  normalizeVfsPath,
  PORTAL_CODE_DIRECTORY,
  renderVfsTree,
  SYSTEM_MAN_PAGES,
} from '../../lib/terminalVfs';
import {
  authenticatedApiFetch,
  clearAllClientPerformanceCaches,
  connectWorkspaceScopes,
  db,
  EXTENDED_WORKSPACE_SCOPES,
  FIRESTORE_DATABASE_ID,
  FIRESTORE_TRANSPORT_MODE,
  GOOGLE_KEEP_ENTERPRISE_NOTICE,
  getFirestoreRuntimeInfo,
  getWorkspaceSyncDiagnostics,
  probeWorkspaceSyncHealth,
  subscribeWorkspaceSyncState,
  syncWorkspaceWithPerServiceFallback,
  testFirestoreConnection,
  type WorkspaceScopeGroup,
  type WorkspaceSyncDiagnosticsState,
} from '../../lib/firebase';
import { exportToCsv } from '../../lib/exportUtils';
import {
  createGoogleMeetSpace,
  listClassroomCourses,
  listClassroomCourseWork,
  listClassroomStudents,
  listGoogleCalendarEvents,
  listGoogleContacts,
  listRecentGmailMessages,
  openGoogleDrivePicker,
  pushEventToGoogleCalendar,
  searchGoogleContactsAndDirectory,
  sendGmailMessage,
} from '../../lib/workspace';
import { ConfirmModal, type ConfirmDialogState } from '../ConfirmModal';
import {
  createRecord,
  getListenerHealthRecords,
  grantTrustedItAccess,
  logAuditEvent,
  PARTNER_TIER_PRESETS,
  PRIMARY_ROLE_APPROVER_EMAIL,
  recordErpSyncJob,
  recordWebhookDelivery,
  reviewRoleUpgradeRequest,
  revokeTrustedItAccess,
  updateCampusSupportTicketStatus,
  updateRecord,
  upsertPartnerLicense,
} from '../../lib/firestoreService';
import { todayIso } from '../../lib/holidays';
import { ModuleContextProps } from '../../lib/roleTheme';
import {
  AppReleaseRecord,
  AuditLogEntry,
  CampusSupportTicket,
  ErpConnectorRecord,
  ExternalApiKeyRecord,
  FeeInvoice,
  PartnerLicenseRecord,
  PartnerLicenseStatus,
  PartnerLicenseTier,
  PortalTab,
  RoleUpgradeRequest,
  School,
  SchoolClass,
  SchoolPilotLead,
  SchoolPilotStage,
  TrustedItMarker,
  UserProfile,
  WebhookEndpointRecord,
} from '../../types/academic';
import { TabHeroBanner } from '../MemphisIllustration';

interface TerminalLine {
  id: string;
  kind: 'cmd' | 'info' | 'success' | 'warn' | 'error';
  text: string;
  ts: string;
  table?: TerminalTablePayload;
}

const KNOWN_COMMANDS = [
  'help',
  'man',
  'edu',
  'edu whoami',
  'edu export-docs',
  'edu settings set',
  'edu codes set-code',
  'ls',
  'll',
  'cd',
  'pwd',
  'cat',
  'head',
  'tail',
  'grep',
  'find',
  'tree',
  'echo',
  'env',
  'uname',
  'uptime',
  'date',
  'ps',
  'df',
  'free',
  'id',
  'history',
  'alias',
  'app info',
  'app version',
  'app routes',
  'app status',
  'sys status',
  'sys health',
  'sys env',
  'sys uptime',
  'sys perf',
  'db',
  'db status',
  'db counts',
  'db probe',
  'perf',
  'cache status',
  'cache clear',
  'edu cache clear',
  'cloud',
  'cloud open',
  'cloud firebase',
  'cloud admin',
  'maps',
  'maps open',
  'settings list',
  'settings get',
  'codes list',
  'codes portal',
  'codes school',
  'whoami',
  'status',
  'stats',
  'kpi',
  'schools',
  'school inspect',
  'school create',
  'school status',
  'users',
  'trusted list',
  'trusted grant',
  'trusted revoke',
  'lock-admin',
  'unlock-admin',
  'licenses',
  'license set',
  'pilots',
  'pilot advance',
  'billing',
  'tickets',
  'ticket resolve',
  'apikeys',
  'webhooks',
  'webhook test',
  'erp list',
  'erp sync',
  'readiness',
  'requests',
  'approve-role',
  'decline-role',
  'audit',
  'health',
  'ws status',
  'ws probe',
  'ws connect',
  'ws sync',
  'gmail list',
  'gmail send',
  'classroom list',
  'classroom work',
  'classroom roster',
  'calendar list',
  'calendar create',
  'contacts list',
  'contacts search',
  'meet create',
  'drive pick',
  'keep info',
  'export all',
  'export schools',
  'export users',
  'export licenses',
  'export audit',
  'export invoices',
  'export csv schools',
  'export csv users',
  'export csv releases',
  'export json schools',
  'export json releases',
  'releases list',
  'releases active',
  'releases check',
  'releases publish',
  'releases rebroadcast',
  'releases archive',
  'school search',
  'user lookup',
  'roles summary',
  'roles audit',
  'sync status',
  'sync flush',
  'sync snapshot',
  'diag',
  'diag errors',
  'notes summary',
  'announce',
  'maint check',
  'maint stage-update',
  'maint clear-logs',
  'nav',
  'clear',
];

const QUICK_COMMANDS: Array<{ label: string; cmd: string }> = [
  { label: 'help', cmd: 'help' },
  { label: 'releases list', cmd: 'releases list' },
  { label: 'roles summary', cmd: 'roles summary' },
  { label: 'diag', cmd: 'diag' },
  { label: 'sync status', cmd: 'sync status' },
  { label: 'maint check', cmd: 'maint check' },
  { label: 'health', cmd: 'health' },
  { label: 'audit 15', cmd: 'audit 15' },
  { label: 'ws status', cmd: 'ws status' },
  { label: 'export all', cmd: 'export all' },
];

const WORKSPACE_CONNECT_GROUPS = new Set<string>([
  'picker_drive',
  'calendar',
  'calendar_gmail',
  'docs_forms',
  'sheets',
  'slides',
  'meet',
  'contacts',
  'tasks',
  'chat',
  'classroom',
  'core_bundle',
  'tier1',
  'all',
]);

const MANAGER_NAV_TARGETS: PortalTab[] = [
  'overview',
  'integrated_schools',
  'terminal',
  'actions',
  'global_schools',
  'users',
  'academics',
  'reports',
  'audit',
  'business_hub',
  'fees',
  'trust_center',
  'profile',
  'settings',
  'legal',
];

const PILOT_STAGES: SchoolPilotStage[] = [
  'LEARNED_ABOUT',
  'REQUESTED_DEMO',
  'NEEDS_AND_APPROVAL',
  'ONBOARDED_ROLES',
  'GUIDED_SIGNIN',
  'PILOT_FEEDBACK',
  'PAID_SUBSCRIPTION',
];

function tokenizeCommand(raw: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current.length > 0) tokens.push(current);
  return tokens;
}

export const ManagerTerminalView: React.FC<
  ModuleContextProps & {
    allUsers: UserProfile[];
    trustedIts: TrustedItMarker[];
    schools: School[];
    auditLogs: AuditLogEntry[];
    roleUpgradeRequests: RoleUpgradeRequest[];
    supportTickets: CampusSupportTicket[];
    pilotLeads: SchoolPilotLead[];
    classes: SchoolClass[];
    feeInvoices: FeeInvoice[];
    partnerLicenses?: PartnerLicenseRecord[];
    apiKeys?: ExternalApiKeyRecord[];
    webhookEndpoints?: WebhookEndpointRecord[];
    erpConnectors?: ErpConnectorRecord[];
    onNavigateTab: (tab: PortalTab) => void;
  }
> = ({
  user,
  palette,
  notify,
  allUsers,
  trustedIts,
  schools,
  auditLogs,
  roleUpgradeRequests,
  supportTickets,
  pilotLeads,
  classes,
  feeInvoices,
  partnerLicenses = [],
  apiKeys = [],
  webhookEndpoints = [],
  erpConnectors = [],
  onNavigateTab,
}) => {
  const [commandInput, setCommandInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [wsDiag, setWsDiag] = useState<WorkspaceSyncDiagnosticsState>(() =>
    getWorkspaceSyncDiagnostics()
  );
  const [history, setHistory] = useState<string[]>([]);
  const [historyIdx, setHistoryIdx] = useState<number>(-1);
  const [cwd, setCwd] = useState<string>('/');
  const [prevCwd, setPrevCwd] = useState<string>('/');
  const [governance, setGovernance] = useState<Record<string, unknown> | null>(null);
  const [releases, setReleases] = useState<AppReleaseRecord[]>([]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [sidePanelOpen, setSidePanelOpen] = useState(true);
  const [macros, setMacros] = useState<TerminalMacro[]>(() => loadSavedMacros());
  const [aliases] = useState<Record<string, string>>({
    ll: 'ls -la',
    dir: 'ls',
    cls: 'clear',
    docs: 'cd /docs',
    'export-docs': 'edu export-docs',
  });
  const bootTsRef = useRef<number>(Date.now());
  const [lines, setLines] = useState<TerminalLine[]>(() => [
    {
      id: 'boot-1',
      kind: 'info',
      ts: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      text: `EduPulse Manager Terminal v3.2 (edush) — App v${APP_VERSION} (${user.email})`,
    },
    {
      id: 'boot-2',
      kind: 'info',
      ts: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      text: `Clearance: ${
        user.email.trim().toLowerCase() === PRIMARY_ROLE_APPROVER_EMAIL ? 'PRIMARY ADMINISTRATOR' : 'TRUSTED IT MANAGER'
      } · Press Ctrl+K for command palette, or try 'releases list', 'roles summary', 'diag', 'maint check', or 'help'.`,
    },
  ]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [lines]);

  useEffect(() => {
    return subscribeWorkspaceSyncState((next) => setWsDiag(next));
  }, []);

  useEffect(() => {
    return subscribeAppUpdate((snap) => setReleases(snap.releases));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    let active = true;
    getDoc(doc(db, 'systemSettings', 'governance'))
      .then((snap) => {
        if (active && snap.exists()) {
          setGovernance(snap.data() as Record<string, unknown>);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const trustedMap = useMemo(() => {
    const map = new Map<string, TrustedItMarker>();
    trustedIts.forEach((t) => map.set(t.uid, t));
    return map;
  }, [trustedIts]);

  const vfsRoot = useMemo(
    () =>
      buildTerminalVfs({
        user,
        allUsers,
        trustedIts,
        schools,
        auditLogs,
        roleUpgradeRequests,
        supportTickets,
        pilotLeads,
        classes,
        feeInvoices,
        partnerLicenses,
        apiKeys,
        webhookEndpoints,
        erpConnectors,
        wsDiag,
        governance,
        appVersion: APP_VERSION,
        uptimeSeconds: Math.max(1, Math.floor((Date.now() - bootTsRef.current) / 1000)),
      }),
    [
      user,
      allUsers,
      trustedIts,
      schools,
      auditLogs,
      roleUpgradeRequests,
      supportTickets,
      pilotLeads,
      classes,
      feeInvoices,
      partnerLicenses,
      apiKeys,
      webhookEndpoints,
      erpConnectors,
      wsDiag,
      governance,
    ]
  );

  const appendLines = (
    entries: Array<{ kind: TerminalLine['kind']; text: string; table?: TerminalTablePayload }>
  ) => {
    const ts = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    setLines((prev) => [
      ...prev.slice(-300),
      ...entries.map((entry, idx) => ({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${idx}`,
        kind: entry.kind,
        text: entry.text,
        ts,
        table: entry.table,
      })),
    ]);
  };

  const inlineSuggestions = useMemo(() => {
    const draft = commandInput.trim().toLowerCase();
    if (!draft) return [];
    return TERMINAL_COMMAND_CATALOG.filter(
      (item) =>
        item.cmd.toLowerCase().startsWith(draft) ||
        item.cmd.toLowerCase().includes(draft)
    ).slice(0, 5);
  }, [commandInput]);

  if (user.role !== 'MANAGER') {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-xs text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200">
        <Lock className="mb-2 h-5 w-5" />
        Manager Portal clearance required to access the interactive Manager Terminal.
      </div>
    );
  }

  const findSchool = (token: string): School | undefined => {
    const needle = token.trim().toLowerCase();
    return schools.find(
      (s) =>
        s.id.toLowerCase() === needle ||
        s.code.trim().toLowerCase() === needle ||
        s.name.trim().toLowerCase().includes(needle)
    );
  };

  const triggerAllDocsExport = async (formatArg?: string) => {
    const norm = (formatArg || 'all').toLowerCase();
    const format: ExportBundleFormat =
      norm === 'json' || norm === 'csv' || norm === 'md' || norm === 'markdown'
        ? norm === 'markdown'
          ? 'md'
          : norm
        : 'all';
    setBusy(true);
    try {
      appendLines([
        {
          kind: 'info',
          text: `Starting complete EduPulse documents export (format=${format.toUpperCase()} ZIP)...`,
        },
      ]);
      const result = await exportAllDocumentsZip({
        userUid: user.uid,
        userEmail: user.email,
        userRole: user.role,
        schoolId: user.schoolId,
        format,
        virtualDocs: [
          {
            key: 'app_info',
            label: 'EduPulse App Info & Routes',
            records: [
              {
                id: 'edupulse-app',
                name: 'EduPulse Inter-School Ecosystem',
                version: APP_VERSION,
                privilegeWrapper: 'edu',
                schools: schools.length,
                users: allUsers.length,
                classes: classes.length,
                workspaceScopesGranted: wsDiag.grantedScopes.length,
              },
            ],
          },
          {
            key: 'portal_codes',
            label: 'Portal Role & Feature Codes',
            records: PORTAL_CODE_DIRECTORY.map((p) => ({ id: p.code, ...p })),
          },
          {
            key: 'school_codes',
            label: 'Integrated School Codes',
            records: schools.map((s) => ({
              id: s.id,
              code: s.code,
              name: s.name,
              domain: s.domain || '',
              status: s.status,
              country: s.country || '',
            })),
          },
          {
            key: 'workspace_sync_status',
            label: 'Google Workspace Live Sync Status',
            records: [
              {
                id: 'workspace-live',
                hasToken: wsDiag.hasToken,
                grantedScopesCount: wsDiag.grantedScopes.length,
                connectedGroups: wsDiag.connectedGroups,
                lastSyncAt: wsDiag.lastSyncAt || '',
                note: 'Google Keep requires enterprise domain-wide delegation; use Private Notes Pad.',
              },
            ],
          },
        ],
        onProgress: (msg) => {
          setCommandInput('');
          if (/MANIFEST|Compressing/i.test(msg)) {
            appendLines([{ kind: 'info', text: `  ${msg}` }]);
          }
        },
      });
      appendLines([
        {
          kind: 'success',
          text: `Downloaded ${result.filename} — ${result.totalDocuments} docs across ${result.totalCollections} collections/groups.`,
        },
        ...(result.skipped.length > 0
          ? [
              {
                kind: 'warn' as const,
                text: `  Skipped/protected (${result.skipped.length}): ${result.skipped.slice(0, 6).map((s) => s.name).join(', ')}${result.skipped.length > 6 ? '...' : ''} (full list in MANIFEST.md)`,
              },
            ]
          : []),
      ]);
      notify(`Exported ${result.totalDocuments} documents to ${result.filename}.`, 'success');
    } catch (err) {
      appendLines([
        {
          kind: 'error',
          text: err instanceof Error ? err.message : 'All-documents ZIP export failed.',
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const runCommand = async (rawCommand: string) => {
    const trimmed = rawCommand.trim();
    if (!trimmed) return;

    const pipeRawStages = trimmed.split(/\s*\|\s*/);
    const baseRaw = pipeRawStages[0] || '';
    const pipeStages = pipeRawStages.slice(1).filter(Boolean);

    const promptPrefix = `manager@edupulse:${cwd}$`;
    const baseAppendLines = appendLines;
    const emit = (entries: Array<{ kind: TerminalLine['kind']; text: string }>) => {
      baseAppendLines(pipeStages.length > 0 ? applySimplePipeline(entries, pipeStages) : entries);
    };

    baseAppendLines([{ kind: 'cmd', text: `${promptPrefix} ${trimmed}` }]);
    setHistory((prev) => [...prev.slice(-49), trimmed]);
    setHistoryIdx(-1);
    setCommandInput('');

    let effectiveRaw = baseRaw;
    const firstWord = (tokenizeCommand(effectiveRaw)[0] || '').toLowerCase();
    if (aliases[firstWord]) {
      const rest = effectiveRaw.slice(firstWord.length);
      effectiveRaw = `${aliases[firstWord]}${rest}`;
    }

    let parts = tokenizeCommand(effectiveRaw);
    let cmd = (parts[0] || '').toLowerCase();
    let args = parts.slice(1);
    let elevated = false;

    if (cmd === 'sudo') {
      emit([
        {
          kind: 'warn',
          text: `sudo is disabled on EduPulseOS. Use 'edu' instead (example: edu ${args.join(' ') || 'help'}).`,
        },
      ]);
      return;
    }

    if (cmd === 'edu') {
      if (args.length === 0) {
        emit([
          { kind: 'info', text: 'edu — EduPulse Elevated Command Wrapper (replaces sudo)' },
          { kind: 'info', text: 'Usage: edu <command> [args...]' },
          { kind: 'info', text: 'Examples: edu whoami | edu settings set <k> <v> | edu codes set-code <old> <new> | edu export-docs [all|json|csv|md]' },
        ]);
        return;
      }
      elevated = true;
      const nextCmd = (args[0] || '').toLowerCase();
      if (nextCmd === 'export-docs' || nextCmd === 'export-all') {
        await triggerAllDocsExport(args[1]);
        return;
      }
      if (nextCmd === 'cache' && (args[1] || '').toLowerCase() === 'clear') {
        const { clearedKeys } = clearAllClientPerformanceCaches();
        emit([
          {
            kind: 'success',
            text: `[edu] Cleared ${clearedKeys} client performance cache key(s). Profile & tenant hints will refresh live on next load.`,
          },
        ]);
        return;
      }
      cmd = nextCmd;
      args = args.slice(1);
      emit([{ kind: 'info', text: `[edu] Elevated clearance verified for ${user.email}` }]);
    }

    if (cmd === 'clear') {
      setLines([]);
      return;
    }

    if (cmd === 'pwd') {
      emit([{ kind: 'info', text: cwd }]);
      return;
    }

    if (cmd === 'echo') {
      emit([{ kind: 'info', text: args.join(' ') }]);
      return;
    }

    if (cmd === 'date') {
      emit([{ kind: 'info', text: new Date().toString() }]);
      return;
    }

    if (cmd === 'uname') {
      const flag = (args[0] || '').toLowerCase();
      emit([
        {
          kind: 'info',
          text: flag.includes('a')
            ? `EduPulseOS ${APP_VERSION} edupulse-web x86_64 EduPulse-Vite-Express (${todayIso()})`
            : 'EduPulseOS',
        },
      ]);
      return;
    }

    if (cmd === 'uptime') {
      const secs = Math.max(1, Math.floor((Date.now() - bootTsRef.current) / 1000));
      emit([
        {
          kind: 'info',
          text: `up ${Math.floor(secs / 3600)}h ${Math.floor((secs % 3600) / 60)}m ${secs % 60}s · ${schools.length} campuses · ${allUsers.length} users`,
        },
      ]);
      return;
    }

    if (cmd === 'id') {
      emit([
        {
          kind: 'info',
          text: `uid=${user.uid} (${user.email}) role=${user.role} groups=edupulse,${elevated ? 'edu-root,' : ''}${user.role.toLowerCase()}`,
        },
      ]);
      return;
    }

    if (cmd === 'history') {
      emit(
        history.length === 0
          ? [{ kind: 'info', text: 'No command history yet.' }]
          : history.map((h, i) => ({ kind: 'info' as const, text: `  ${String(i + 1).padStart(3)}  ${h}` }))
      );
      return;
    }

    if (cmd === 'alias') {
      emit(
        Object.entries(aliases).map(([k, v]) => ({
          kind: 'info' as const,
          text: `alias ${k}='${v}'`,
        }))
      );
      return;
    }

    if (cmd === 'env') {
      const envFile = getVfsNode(vfsRoot, '/system/env.conf');
      emit(
        (envFile?.content || '')
          .split('\n')
          .map((line) => ({ kind: 'info' as const, text: line }))
      );
      return;
    }

    if (cmd === 'ps') {
      const psFile = getVfsNode(vfsRoot, '/system/ps.txt');
      emit((psFile?.content || '').split('\n').map((text) => ({ kind: 'info' as const, text })));
      return;
    }

    if (cmd === 'df') {
      const dfFile = getVfsNode(vfsRoot, '/system/df.txt');
      emit((dfFile?.content || '').split('\n').map((text) => ({ kind: 'info' as const, text })));
      return;
    }

    if (cmd === 'free') {
      const perfMem = (performance as unknown as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
      if (perfMem) {
        const usedMb = (perfMem.usedJSHeapSize / 1048576).toFixed(1);
        const totalMb = (perfMem.jsHeapSizeLimit / 1048576).toFixed(1);
        emit([{ kind: 'info', text: `JS Heap: used=${usedMb}MB / limit=${totalMb}MB` }]);
      } else {
        emit([{ kind: 'info', text: `Memory telemetry: managed by browser runtime (${lines.length} terminal buffer lines)` }]);
      }
      return;
    }

    if (cmd === 'man') {
      const topic = (args[0] || 'edu').toLowerCase();
      const page = SYSTEM_MAN_PAGES[topic];
      if (!page) {
        emit([
          {
            kind: 'warn',
            text: `No manual entry for "${topic}". Available: ${Object.keys(SYSTEM_MAN_PAGES).join(', ')}`,
          },
        ]);
        return;
      }
      emit(page.map((text, idx) => ({ kind: idx === 0 ? ('success' as const) : ('info' as const), text })));
      return;
    }

    if (cmd === 'cd') {
      const target = args[0] || '/';
      const nextPath = target === '-' ? prevCwd : normalizeVfsPath(cwd, target);
      const node = getVfsNode(vfsRoot, nextPath);
      if (!node) {
        emit([{ kind: 'error', text: `cd: ${target}: No such file or directory` }]);
        return;
      }
      if (node.type !== 'dir') {
        emit([{ kind: 'error', text: `cd: ${target}: Not a directory` }]);
        return;
      }
      setPrevCwd(cwd);
      setCwd(nextPath);
      return;
    }

    if (cmd === 'ls') {
      const longMode = args.some((a) => a.startsWith('-') && a.includes('l'));
      const pathArg = args.find((a) => !a.startsWith('-'));
      const absPath = normalizeVfsPath(cwd, pathArg || '.');
      const node = getVfsNode(vfsRoot, absPath);
      if (!node) {
        emit([{ kind: 'error', text: `ls: cannot access '${pathArg || absPath}': No such file or directory` }]);
        return;
      }
      if (node.type === 'file') {
        emit([{ kind: 'info', text: longMode ? `${node.mode} ${node.owner.padEnd(8)} ${String(node.size || 0).padStart(7)} ${node.name}` : node.name }]);
        return;
      }
      const items = Object.values(node.children || {}).sort((a, b) => {
        if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
      if (longMode) {
        emit(
          items.map((item) => ({
            kind: 'info' as const,
            text: `${item.mode} ${item.owner.padEnd(8)} ${String(item.size || Object.keys(item.children || {}).length).padStart(7)} ${item.name}${item.type === 'dir' ? '/' : ''}`,
          }))
        );
      } else {
        emit([{ kind: 'info', text: items.map((i) => `${i.name}${i.type === 'dir' ? '/' : ''}`).join('  ') }]);
      }
      return;
    }

    if (cmd === 'tree') {
      const target = args[0] || cwd;
      const absPath = normalizeVfsPath(cwd, target);
      const node = getVfsNode(vfsRoot, absPath);
      if (!node || node.type !== 'dir') {
        emit([{ kind: 'error', text: `tree: ${target}: Directory not found` }]);
        return;
      }
      const treeLines = renderVfsTree(node);
      emit([{ kind: 'success', text: absPath }, ...treeLines.map((text) => ({ kind: 'info' as const, text }))]);
      return;
    }

    if (cmd === 'cat' || cmd === 'head' || cmd === 'tail') {
      const countFlagIdx = args.indexOf('-n');
      const count = countFlagIdx >= 0 ? Math.max(1, Number(args[countFlagIdx + 1] || 20)) : 20;
      const fileArg = args.find((a, i) => !a.startsWith('-') && (countFlagIdx === -1 || i !== countFlagIdx + 1));
      if (!fileArg) {
        emit([{ kind: 'error', text: `Usage: ${cmd} [-n N] <file>` }]);
        return;
      }
      const absPath = normalizeVfsPath(cwd, fileArg);
      const node = getVfsNode(vfsRoot, absPath);
      if (!node) {
        emit([{ kind: 'error', text: `${cmd}: ${fileArg}: No such file` }]);
        return;
      }
      if (node.type === 'dir') {
        emit([{ kind: 'error', text: `${cmd}: ${fileArg}: Is a directory` }]);
        return;
      }
      let outLines = (node.content || '').split('\n');
      if (cmd === 'head') outLines = outLines.slice(0, count);
      if (cmd === 'tail') outLines = outLines.slice(-count);
      emit(outLines.map((text) => ({ kind: 'info' as const, text })));
      return;
    }

    if (cmd === 'grep') {
      const ci = args.includes('-i');
      const filteredArgs = args.filter((a) => a !== '-i');
      const pattern = filteredArgs[0];
      const fileArg = filteredArgs[1];
      if (!pattern || !fileArg) {
        emit([{ kind: 'error', text: 'Usage: grep [-i] <pattern> <file>  OR  <cmd> | grep [-i] <pattern>' }]);
        return;
      }
      const absPath = normalizeVfsPath(cwd, fileArg);
      const node = getVfsNode(vfsRoot, absPath);
      if (!node || node.type !== 'file') {
        emit([{ kind: 'error', text: `grep: ${fileArg}: No such file` }]);
        return;
      }
      const needle = ci ? pattern.toLowerCase() : pattern;
      const matches = (node.content || '')
        .split('\n')
        .filter((l) => (ci ? l.toLowerCase().includes(needle) : l.includes(pattern)));
      emit(
        matches.length > 0
          ? matches.map((text) => ({ kind: 'info' as const, text }))
          : [{ kind: 'warn', text: `(no matches for "${pattern}" in ${absPath})` }]
      );
      return;
    }

    if (cmd === 'find') {
      const startArg = args[0] && (args[0].startsWith('/') || args[0] === '.') ? args[0] : cwd;
      const patternArg = startArg === args[0] ? args[1] || '' : args[0] || '';
      const absStart = normalizeVfsPath(cwd, startArg);
      const hits = findVfsMatches(vfsRoot, absStart, patternArg);
      emit(hits.length > 0 ? hits.map((text) => ({ kind: 'info' as const, text })) : [{ kind: 'warn', text: 'No matching paths.' }]);
      return;
    }

    if (cmd === 'chmod' || cmd === 'mkdir' || cmd === 'touch' || cmd === 'rm' || cmd === 'cp' || cmd === 'mv') {
      emit([
        {
          kind: elevated ? 'warn' : 'error',
          text: elevated
            ? `${cmd}: Virtual filesystem nodes are mapped live to Firestore/app state. Use domain commands (e.g. 'edu school create', 'edu settings set', 'edu codes set-code') to make persistent changes.`
            : `${cmd}: Read-only virtual mount. Use 'edu' with an allowlisted EduPulse mutation command.`,
        },
      ]);
      return;
    }

    if (cmd === 'app') {
      const sub = (args[0] || 'info').toLowerCase();
      if (sub === 'version') {
        emit([{ kind: 'success', text: `EduPulse Ecosystem v${APP_VERSION} (edush v3.0 · privilege wrapper: edu)` }]);
        return;
      }
      if (sub === 'routes') {
        const node = getVfsNode(vfsRoot, '/app/routes.txt');
        emit((node?.content || '').split('\n').map((text) => ({ kind: 'info' as const, text })));
        return;
      }
      const infoNode = getVfsNode(vfsRoot, '/app/info.json');
      emit((infoNode?.content || '').split('\n').map((text) => ({ kind: 'info' as const, text })));
      return;
    }

    if (cmd === 'sys') {
      const sub = (args[0] || 'status').toLowerCase();
      if (sub === 'health') {
        await runCommand('health');
        return;
      }
      if (sub === 'env') {
        const node = getVfsNode(vfsRoot, '/system/env.conf');
        emit((node?.content || '').split('\n').map((text) => ({ kind: 'info' as const, text })));
        return;
      }
      if (sub === 'uptime') {
        await runCommand('uptime');
        return;
      }
      if (sub === 'perf') {
        await runCommand('perf');
        return;
      }
      const node = getVfsNode(vfsRoot, '/system/status.json');
      emit((node?.content || '').split('\n').map((text) => ({ kind: 'info' as const, text })));
      return;
    }

    if (cmd === 'db') {
      const sub = (args[0] || 'status').toLowerCase();
      if (sub === 'probe') {
        setBusy(true);
        try {
          const started = performance.now();
          const conn = await testFirestoreConnection();
          const ms = Math.max(1, Math.round(performance.now() - started));
          const info = getFirestoreRuntimeInfo();
          appendLines([
            {
              kind: conn.ok ? 'success' : 'error',
              text: `Firestore Probe: ${conn.ok ? 'CONNECTED' : 'OFFLINE'} (${ms}ms) · DB=${info.databaseId} · Transport=${info.transportMode}`,
            },
            ...(conn.error ? [{ kind: 'warn' as const, text: `  Error: ${conn.error}` }] : []),
          ]);
        } finally {
          setBusy(false);
        }
        return;
      }
      if (sub === 'counts') {
        setBusy(true);
        try {
          const targetCollections = ['schools', 'users', 'classes', 'auditLogs', 'feeInvoices'];
          const results = await Promise.all(
            targetCollections.map(async (colName) => {
              try {
                const snap = await getCountFromServer(collection(db, colName));
                return { colName, count: snap.data().count, err: '' };
              } catch (err) {
                return {
                  colName,
                  count: null as number | null,
                  err: err instanceof Error ? err.message : String(err),
                };
              }
            })
          );
          appendLines([
            { kind: 'success', text: `Live Firestore Aggregate Counts (DB=${FIRESTORE_DATABASE_ID}):` },
            ...results.map((r) => ({
              kind: r.err ? ('warn' as const) : ('info' as const),
              text: `  /${r.colName.padEnd(14)} ${r.count !== null ? String(r.count).padStart(6) : '  DENY'}${r.err ? `  (${r.err.slice(0, 72)})` : ''}`,
            })),
          ]);
        } finally {
          setBusy(false);
        }
        return;
      }
      const info = getFirestoreRuntimeInfo();
      emit([
        { kind: 'success', text: 'Firestore Runtime Status:' },
        { kind: 'info', text: `  projectId:             ${info.projectId}` },
        { kind: 'info', text: `  firestoreDatabaseId:   ${info.databaseId} (${info.configHasExplicitDbId ? 'config-file' : 'runtime-fallback'})` },
        { kind: 'info', text: `  transportMode:         ${info.transportMode}` },
        { kind: 'info', text: `  cacheMode:             ${info.cacheMode}` },
        {
          kind: info.lastProbeOk === false ? 'warn' : 'info',
          text: `  lastProbe:             ${info.lastProbeOk === null ? 'PENDING' : info.lastProbeOk ? 'OK' : 'OFFLINE'}${info.lastProbeLatencyMs !== null ? ` (${info.lastProbeLatencyMs}ms)` : ''}${info.lastProbeAt ? ` at ${info.lastProbeAt}` : ''}`,
        },
        ...(info.lastProbeError ? [{ kind: 'warn' as const, text: `  lastProbeError:        ${info.lastProbeError}` }] : []),
        { kind: 'info', text: 'Usage: db status | db probe | db counts | man db' },
      ]);
      return;
    }

    if (cmd === 'perf') {
      const info = getFirestoreRuntimeInfo();
      const listeners = getListenerHealthRecords();
      const liveCount = listeners.filter((l) => l.status === 'LIVE').length;
      const errCount = listeners.filter((l) => l.status === 'ERROR').length;
      const offlineCount = listeners.filter((l) => l.status === 'OFFLINE').length;
      const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
      let cacheKeys = 0;
      try {
        for (let i = 0; i < window.localStorage.length; i += 1) {
          const k = window.localStorage.key(i) || '';
          if (k.startsWith('edupulse_')) cacheKeys += 1;
        }
      } catch {
        cacheKeys = 0;
      }
      const perfWithMem = performance as Performance & {
        memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number };
      };
      const memText = perfWithMem.memory
        ? `${Math.round(perfWithMem.memory.usedJSHeapSize / 1048576)}MB / ${Math.round(perfWithMem.memory.jsHeapSizeLimit / 1048576)}MB`
        : 'N/A (browser restricted)';
      emit([
        { kind: errCount > 0 || !online ? 'warn' : 'success', text: 'EduPulse Client Performance Telemetry:' },
        { kind: 'info', text: `  Browser Online:        ${online ? 'YES' : 'NO'}` },
        { kind: 'info', text: `  JS Heap Memory:        ${memText}` },
        { kind: 'info', text: `  Firestore Transport:   ${info.transportMode}` },
        { kind: 'info', text: `  Firestore Cache Mode:  ${info.cacheMode}` },
        { kind: 'info', text: `  Listeners:             ${listeners.length} total · ${liveCount} LIVE · ${offlineCount} OFFLINE · ${errCount} ERR` },
        { kind: 'info', text: `  Local Cache Keys:      ${cacheKeys} (use 'edu cache clear' to purge)` },
        { kind: 'info', text: `  Last DB Probe:         ${info.lastProbeOk === null ? 'PENDING' : info.lastProbeOk ? 'OK' : 'OFFLINE'}${info.lastProbeLatencyMs !== null ? ` (${info.lastProbeLatencyMs}ms)` : ''}` },
      ]);
      return;
    }

    if (cmd === 'cache') {
      const sub = (args[0] || 'status').toLowerCase();
      if (sub === 'clear') {
        const { clearedKeys } = clearAllClientPerformanceCaches();
        emit([
          {
            kind: 'success',
            text: `Cleared ${clearedKeys} EduPulse client cache key(s). Session preserved; next load refreshes live.`,
          },
        ]);
        return;
      }
      let keys: string[] = [];
      try {
        for (let i = 0; i < window.localStorage.length; i += 1) {
          const k = window.localStorage.key(i) || '';
          if (k.startsWith('edupulse_')) keys.push(k);
        }
      } catch {
        keys = [];
      }
      emit([
        { kind: 'success', text: `Client Performance Cache (${keys.length} key(s)):` },
        ...(keys.length > 0
          ? keys.slice(0, 12).map((k) => ({ kind: 'info' as const, text: `  ${k}` }))
          : [{ kind: 'info' as const, text: '  (clean — no edupulse_* cache keys present)' }]),
        { kind: 'info', text: 'Tip: run `cache clear` or `edu cache clear` to refresh profile & tenant caches.' },
      ]);
      return;
    }

    if (cmd === 'maps') {
      const sub = (args[0] || 'status').toLowerCase();
      if (sub === 'open') {
        onNavigateTab?.('global_schools');
        emit([{ kind: 'success', text: 'Opening Global Schools Explorer (world view)...' }]);
        return;
      }
      const node = getVfsNode(vfsRoot, '/system/maps.json');
      emit([
        { kind: 'success', text: 'Global Schools Map Config (/system/maps.json):' },
        ...(node?.content || '').split('\n').map((text) => ({ kind: 'info' as const, text })),
        { kind: 'info', text: 'Tip: run `maps open` to jump to the interactive world map.' },
      ]);
      return;
    }

    if (cmd === 'cloud' || cmd === 'firebase' || cmd === 'admin-console') {
      const sub = (args[0] || (cmd === 'firebase' ? 'firebase' : cmd === 'admin-console' ? 'admin' : 'status')).toLowerCase();
      if (sub === 'open') {
        onNavigateTab?.('cloud_sync');
        emit([{ kind: 'success', text: 'Opening Cloud Sync Hub (Firebase, Google Admin Console & Keep status)...' }]);
        return;
      }
      if (sub === 'firebase' || sub === 'fb') {
        const node = getVfsNode(vfsRoot, '/system/firebase.json');
        emit([
          { kind: 'success', text: 'Firebase Sync Spec (/system/firebase.json):' },
          ...(node?.content || '').split('\n').map((text) => ({ kind: 'info' as const, text })),
          { kind: 'info', text: 'Tip: run `cloud open` to inspect live collection counts and rules checks.' },
        ]);
        return;
      }
      if (sub === 'admin' || sub === 'workspace') {
        const node = getVfsNode(vfsRoot, '/system/admin-console.json');
        emit([
          { kind: 'success', text: 'Google Admin Console Spec (/system/admin-console.json):' },
          ...(node?.content || '').split('\n').map((text) => ({ kind: 'info' as const, text })),
        ]);
        return;
      }
      const fbNode = getVfsNode(vfsRoot, '/system/firebase.json');
      const admNode = getVfsNode(vfsRoot, '/system/admin-console.json');
      emit([
        { kind: 'success', text: 'Cloud Sync Summary — Firebase + Google Admin Console + Keep:' },
        ...(fbNode?.content || '').split('\n').slice(0, 5).map((text) => ({ kind: 'info' as const, text: `  ${text}` })),
        ...(admNode?.content || '').split('\n').slice(0, 6).map((text) => ({ kind: 'info' as const, text: `  ${text}` })),
        { kind: 'info', text: 'Usage: cloud open | cloud firebase | cloud admin | man cloud' },
      ]);
      return;
    }

    if (cmd === 'settings') {
      const sub = (args[0] || 'list').toLowerCase();
      if (sub === 'list') {
        const current = governance || {
          schoolName: 'EduPulse Platform',
          domain: 'edupulse.edu',
          attendanceThresholdPct: 85,
        };
        emit([
          { kind: 'success', text: 'System Governance Settings (/settings/governance.json):' },
          ...Object.entries(current).map(([k, v]) => ({
            kind: 'info' as const,
            text: `  ${k} = ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`,
          })),
        ]);
        return;
      }
      if (sub === 'get') {
        const key = args[1];
        if (!key) {
          emit([{ kind: 'error', text: 'Usage: settings get <key>' }]);
          return;
        }
        const val = governance?.[key];
        emit([{ kind: val !== undefined ? 'success' : 'warn', text: `${key} = ${val !== undefined ? JSON.stringify(val) : '(not set)'}` }]);
        return;
      }
      if (sub === 'set') {
        if (!elevated) {
          emit([{ kind: 'error', text: 'Permission denied. Use: edu settings set <key> <value>' }]);
          return;
        }
        const key = args[1];
        const rawVal = args.slice(2).join(' ');
        if (!key || !rawVal) {
          emit([{ kind: 'error', text: 'Usage: edu settings set <key> <value>' }]);
          return;
        }
        const allowedKeys = new Set(['schoolName', 'domain', 'attendanceThresholdPct', 'aiStudioDirectives']);
        if (!allowedKeys.has(key)) {
          emit([{ kind: 'error', text: `Key "${key}" is not writable via terminal. Allowed: ${Array.from(allowedKeys).join(', ')}` }]);
          return;
        }
        const parsedVal = key === 'attendanceThresholdPct' ? Math.max(0, Math.min(100, Number(rawVal) || 85)) : rawVal;
        setConfirmDialog({
          title: `Update System Setting "${key}"?`,
          description: `Set systemSettings/governance.${key} to ${JSON.stringify(parsedVal)}?`,
          confirmLabel: 'Apply Setting',
          variant: 'primary',
          onConfirm: async () => {
            setConfirmDialog(null);
            setBusy(true);
            try {
              await setDoc(
                doc(db, 'systemSettings', 'governance'),
                {
                  ...(governance || {}),
                  [key]: parsedVal,
                  updatedBy: user.uid,
                  updatedAt: serverTimestamp(),
                },
                { merge: true }
              );
              setGovernance((prev) => ({ ...(prev || {}), [key]: parsedVal }));
              await logAuditEvent({
                actorId: user.uid,
                actorName: user.displayName || user.email,
                actorRole: user.role,
                action: 'SYSTEM_SETTING_UPDATED',
                targetCollection: 'systemSettings',
                targetId: 'governance',
                details: `${key}=${String(parsedVal)}`,
              });
              emit([{ kind: 'success', text: `Updated governance setting: ${key} = ${JSON.stringify(parsedVal)}` }]);
              notify(`Updated setting ${key}.`, 'success');
            } catch (err) {
              emit([{ kind: 'error', text: err instanceof Error ? err.message : 'Setting update failed.' }]);
            } finally {
              setBusy(false);
            }
          },
        });
        return;
      }
      emit([{ kind: 'error', text: 'Usage: settings list | settings get <key> | edu settings set <key> <value>' }]);
      return;
    }

    if (cmd === 'codes') {
      const sub = (args[0] || 'list').toLowerCase();
      if (sub === 'list' || sub === 'portal') {
        emit([
          { kind: 'success', text: `Portal Codes (${PORTAL_CODE_DIRECTORY.length}):` },
          ...PORTAL_CODE_DIRECTORY.map((p) => ({
            kind: 'info' as const,
            text: `  ${p.code}  [${p.role.padEnd(13)}]  /${p.route.padEnd(18)}  ${p.description}`,
          })),
        ]);
      }
      if (sub === 'list' || sub === 'school') {
        const filter = (args[1] || '').toLowerCase();
        const list = schools.filter(
          (s) => !filter || s.code.toLowerCase().includes(filter) || s.name.toLowerCase().includes(filter)
        );
        emit([
          { kind: 'success', text: `Integrated School Codes (${list.length}):` },
          ...list.slice(0, 40).map((s) => ({
            kind: 'info' as const,
            text: `  ${s.code.padEnd(12)} ${s.name} (${s.domain || 'no domain'}) [${s.status}]`,
          })),
        ]);
      }
      if (sub === 'set-code') {
        if (!elevated) {
          emit([{ kind: 'error', text: 'Permission denied. Use: edu codes set-code <oldCode|id> <newCode>' }]);
          return;
        }
        const oldTok = args[1];
        const newCode = (args[2] || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
        if (!oldTok || !newCode) {
          emit([{ kind: 'error', text: 'Usage: edu codes set-code <oldCode|id> <newCode>' }]);
          return;
        }
        const targetSchool = findSchool(oldTok);
        if (!targetSchool) {
          emit([{ kind: 'error', text: `School not found: ${oldTok}` }]);
          return;
        }
        setConfirmDialog({
          title: `Change School Code for ${targetSchool.name}?`,
          description: `Update code from "${targetSchool.code}" to "${newCode}"?`,
          confirmLabel: 'Update Code',
          variant: 'primary',
          onConfirm: async () => {
            setConfirmDialog(null);
            setBusy(true);
            try {
              await updateRecord('schools', targetSchool.id, { code: newCode });
              await logAuditEvent({
                actorId: user.uid,
                actorName: user.displayName || user.email,
                actorRole: user.role,
                action: 'SCHOOL_CODE_UPDATED',
                targetCollection: 'schools',
                targetId: targetSchool.id,
                details: `${targetSchool.code} -> ${newCode}`,
              });
              emit([{ kind: 'success', text: `Updated code for ${targetSchool.name}: ${targetSchool.code} -> ${newCode}` }]);
              notify(`Updated school code to ${newCode}.`, 'success');
            } catch (err) {
              emit([{ kind: 'error', text: err instanceof Error ? err.message : 'Code update failed.' }]);
            } finally {
              setBusy(false);
            }
          },
        });
        return;
      }
      if (!['list', 'portal', 'school', 'set-code'].includes(sub)) {
        emit([{ kind: 'error', text: 'Usage: codes list | codes portal | codes school [filter] | edu codes set-code <old> <new>' }]);
      }
      return;
    }

    if (cmd === 'help' || cmd === '?') {
      appendLines([
        { kind: 'info', text: '--- SCHOOL & ADMIN DOMAIN COMMANDS ---' },
        { kind: 'info', text: '  schools [query]                        List all integrated/partner schools' },
        { kind: 'info', text: '  school inspect <code|id>               Deep census, billing, white-label & ERP breakdown' },
        { kind: 'info', text: '  school create "<name>" <code> [domain] Provision a new integrated partner school' },
        { kind: 'info', text: '  school status <code|id> <ACTIVE|PARTNER|ARCHIVED>' },
        { kind: 'info', text: '  lock-admin <email> <schoolCode>        Assign & domain-lock a School Administrator' },
        { kind: 'info', text: '  unlock-admin <email>                   Clear school domain lock on a School Admin' },
        { kind: 'info', text: '  trusted list | grant <email> | revoke <email>' },
        { kind: 'info', text: '--- SUBSCRIPTION, BILLING & PILOT COMMANDS ---' },
        { kind: 'info', text: '  licenses [tier|schoolCode]             List partner subscriptions & RWF pricing' },
        { kind: 'info', text: '  license set <code|id> <tier> [ACTIVE|TRIAL|PAST_DUE]' },
        { kind: 'info', text: '  pilots [stage] | pilot advance <id> <stage>' },
        { kind: 'info', text: '  billing [schoolCode]                   RWF tuition collection & overdue summary' },
        { kind: 'info', text: '  tickets [OPEN|SCHEDULED|RESOLVED] | ticket resolve <id> [note]' },
        { kind: 'info', text: '--- API KEY, WEBHOOK & ERP DIAGNOSTICS ---' },
        { kind: 'info', text: '  apikeys [schoolCode] | webhooks [schoolCode] | webhook test <endpointId>' },
        { kind: 'info', text: '  erp list [schoolCode] | erp sync <connectorId> | readiness' },
        { kind: 'info', text: '--- GOOGLE WORKSPACE COMMAND SUITE ---' },
        { kind: 'info', text: '  ws status | probe | sync               Check live Google OAuth token & run fallback sync' },
        { kind: 'info', text: '  ws connect <service|tier1|all>         Authorize Drive, Gmail, Classroom, Calendar, Docs, etc.' },
        { kind: 'info', text: '  gmail list [max]                       List recent Gmail inbox messages' },
        { kind: 'info', text: '  gmail send <to> "<subject>" "<body>"   Send email via Gmail (requires confirmation)' },
        { kind: 'info', text: '  classroom list | work <id> | roster <id>' },
        { kind: 'info', text: '  calendar list | create "<title>" <YYYY-MM-DD> [HH:MM] [location]' },
        { kind: 'info', text: '  contacts list [max] | search <query>   Query Google Contacts & directory' },
        { kind: 'info', text: '  meet create | drive pick | keep info   Create Meet, pick Drive file, or view Keep status' },
        { kind: 'info', text: '--- LINUX SHELL (USE edu INSTEAD OF sudo) ---' },
        { kind: 'info', text: '  ls [-la] [path] | cd <dir|~|..|-> | pwd | tree [path] | cat/head/tail <file>' },
        { kind: 'info', text: '  grep [-i] <pat> <file> | find [path] <pat> | echo | env | uname | uptime | date' },
        { kind: 'info', text: '  ps | df | free | id | history | alias | man <cmd> | pipes: | grep | head | tail | wc | sort | uniq' },
        { kind: 'info', text: '  edu <cmd>                              Elevated wrapper (replaces sudo)' },
        { kind: 'info', text: '--- APP, SYSTEM, DB, CACHE & PORTAL CODES ---' },
        { kind: 'info', text: '  app info | version | routes            App metadata & route table' },
        { kind: 'info', text: '  sys status | health | env | uptime | perf' },
        { kind: 'info', text: '  db [status|probe|counts]               Named Firestore DB, transport & live counts' },
        { kind: 'info', text: '  perf                                   Listeners, JS heap, transport & cache telemetry' },
        { kind: 'info', text: '  cache [status|clear] | edu cache clear Inspect or purge client performance caches' },
        { kind: 'info', text: '  cloud [open|firebase|admin] | maps [open]' },
        { kind: 'info', text: '  settings list | get <k> | edu settings set <k> <v>' },
        { kind: 'info', text: '  codes list | portal | school [q] | edu codes set-code <old> <new>' },
        { kind: 'info', text: '--- TELEMETRY, AUDIT & ALL-DOCUMENTS EXPORTS ---' },
        { kind: 'info', text: '  health                                 Check API, Firestore probe (ms) & listener table' },
        { kind: 'info', text: '  audit [limit] [actionFilter]           Tail & filter governance audit logs' },
        { kind: 'info', text: '  export all [all|json|csv|md]           Download ZIP containing ALL readable documents' },
        { kind: 'info', text: '  edu export-docs [all|json|csv|md]      Same complete multi-format ZIP bundle' },
        { kind: 'info', text: '  export <schools|users|licenses|audit|invoices>   Download single CSV report' },
        { kind: 'info', text: '  export <csv|json> <schools|users|releases>       Download structured export' },
        { kind: 'info', text: '--- RELEASES, DIRECTORY, SYNC, DIAGNOSTICS & MAINTENANCE ---' },
        { kind: 'info', text: '  releases list | active | check                   Inspect live releases & server version' },
        { kind: 'info', text: '  releases publish <title> | <summary>             Publish update across all portals (confirm)' },
        { kind: 'info', text: '  releases rebroadcast <id> | archive <id>         Re-notify or archive a release (confirm)' },
        { kind: 'info', text: '  school search <query> | user lookup <email|name> Fast directory lookups as CSV tables' },
        { kind: 'info', text: '  roles summary | roles audit                      Role counts & account hygiene audit' },
        { kind: 'info', text: '  sync status | snapshot | flush                   Offline outbox telemetry & flush (confirm)' },
        { kind: 'info', text: '  diag | diag errors                               Combined diagnostics & listener error table' },
        { kind: 'info', text: '  notes summary | announce <title> | <msg>         Private note count & campus notice (confirm)' },
        { kind: 'info', text: '  maint check | stage-update | clear-logs          Maintenance sweep & cache reset (confirm)' },
        { kind: 'info', text: `  whoami | stats | users [q] | requests | approve-role <id> | nav <${MANAGER_NAV_TARGETS.slice(0, 5).join('|')}...>` },
      ]);
      return;
    }

    if (cmd === 'whoami' || cmd === 'status') {
      const marker = trustedMap.get(user.uid);
      const isPrimary = user.email.trim().toLowerCase() === PRIMARY_ROLE_APPROVER_EMAIL;
      appendLines([
        {
          kind: 'success',
          text: `Operator: ${user.displayName} <${user.email}> · UID: ${user.uid}`,
        },
        {
          kind: 'info',
          text: `Role: ${user.role} · Clearance: ${
            isPrimary ? 'PRIMARY_ADMIN (Immutable Bootstrap)' : marker?.designation || 'TRUSTED_IT'
          } · Status: ${user.status}`,
        },
        {
          kind: 'info',
          text: `Trusted ITs: ${trustedIts.length} · Integrated Schools: ${schools.length} · Audit Entries: ${auditLogs.length}`,
        },
      ]);
      return;
    }

    if (cmd === 'stats' || cmd === 'kpi') {
      const managersCount = allUsers.filter((u) => u.role === 'MANAGER').length;
      const adminsCount = allUsers.filter((u) => u.role === 'ADMINISTRATOR').length;
      const teachersCount = allUsers.filter((u) => u.role === 'TEACHER').length;
      const studentsCount = allUsers.filter((u) => u.role === 'STUDENT').length;
      const parentsCount = allUsers.filter((u) => u.role === 'PARENT').length;
      const paidRwf = feeInvoices
        .filter((f) => f.status === 'PAID')
        .reduce((sum, f) => {
          const val = Number(f.amountPaid || f.amountDue || 0);
          return sum + (f.currency === 'USD' ? val * 1400 : val);
        }, 0);
      const pendingReqs = roleUpgradeRequests.filter((r) => r.status === 'PENDING').length;
      const openTickets = supportTickets.filter((t) => t.status !== 'RESOLVED').length;
      const whiteLabelCount = schools.filter((s) => s.whiteLabelEnabled).length;
      const paidCampuses = partnerLicenses.filter(
        (l) => l.tier !== 'FREE_CORE' && (l.status === 'ACTIVE' || l.status === 'TRIAL')
      ).length;

      appendLines([
        { kind: 'success', text: `Network KPI Snapshot (${todayIso()}):` },
        {
          kind: 'info',
          text: `  Campuses: ${schools.length} (Paid/Pilot=${paidCampuses}, WhiteLabel=${whiteLabelCount}) · Classes: ${classes.length} · Pilots: ${pilotLeads.length}`,
        },
        {
          kind: 'info',
          text: `  Users (${allUsers.length}): MANAGER=${managersCount}, ADMINISTRATOR=${adminsCount}, TEACHER=${teachersCount}, STUDENT=${studentsCount}, PARENT=${parentsCount}`,
        },
        {
          kind: 'info',
          text: `  API Keys: ${apiKeys.filter((k) => k.status === 'ACTIVE').length} · Webhooks: ${webhookEndpoints.length} · ERP: ${erpConnectors.length} · Tickets Open: ${openTickets}`,
        },
        {
          kind: 'info',
          text: `  Pending Role Requests: ${pendingReqs} · Paid Tuition Volume: RWF ${paidRwf.toLocaleString()}`,
        },
      ]);
      return;
    }

    if (cmd === 'schools') {
      const q = args.join(' ').trim().toLowerCase();
      const matched = schools.filter(
        (s) =>
          !q ||
          s.name.toLowerCase().includes(q) ||
          s.code.toLowerCase().includes(q) ||
          (s.domain || '').toLowerCase().includes(q)
      );
      if (matched.length === 0) {
        appendLines([{ kind: 'warn', text: `No integrated schools matched "${q}".` }]);
        return;
      }
      appendLines([
        { kind: 'success', text: `Integrated Schools (${matched.length}):` },
        ...matched.slice(0, 30).map((s) => {
          const lic = partnerLicenses.find((l) => l.schoolId === s.id);
          return {
            kind: 'info' as const,
            text: `  [${s.code}] ${s.name} · domain=${s.domain || 'none'} · tier=${lic?.tier || 'FREE_CORE'} · status=${s.status} · wl=${s.whiteLabelEnabled ? 'ON' : 'OFF'} · id=${s.id}`,
          };
        }),
      ]);
      return;
    }

    if (cmd === 'school') {
      const sub = (args[0] || '').toLowerCase();
      if (sub === 'inspect') {
        const targetTok = args[1];
        if (!targetTok) {
          appendLines([{ kind: 'error', text: 'Usage: school inspect <code|id>' }]);
          return;
        }
        const s = findSchool(targetTok);
        if (!s) {
          appendLines([{ kind: 'error', text: `School not found: ${targetTok}` }]);
          return;
        }
        const uList = allUsers.filter((u) => u.schoolId === s.id);
        const lic = partnerLicenses.find((l) => l.schoolId === s.id);
        const sPaid = feeInvoices
          .filter((f) => f.schoolId === s.id && f.status === 'PAID')
          .reduce((sum, f) => {
            const val = Number(f.amountPaid || f.amountDue || 0);
            return sum + (f.currency === 'USD' ? val * 1400 : val);
          }, 0);
        const sKeys = apiKeys.filter((k) => k.schoolId === s.id && k.status === 'ACTIVE');
        const sWh = webhookEndpoints.filter((w) => w.schoolId === s.id);
        const sErp = erpConnectors.filter((e) => e.schoolId === s.id);
        const sTix = supportTickets.filter((t) => t.schoolId === s.id && t.status !== 'RESOLVED');
        appendLines([
          { kind: 'success', text: `Integrated Campus Inspection — ${s.name} [${s.code}] (id=${s.id})` },
          {
            kind: 'info',
            text: `  Status: ${s.status} · Domain: ${s.domain || 'none'} · Policy: ${s.policyMode || 'ORG_WORKSPACE_TIERED'} · SLA Target: ${s.slaTargetPercent || 99.5}%`,
          },
          {
            kind: 'info',
            text: `  Census: Total=${uList.length} (Admins=${uList.filter((u) => u.role === 'ADMINISTRATOR').length}, Teachers=${uList.filter((u) => u.role === 'TEACHER').length}, Students=${uList.filter((u) => u.role === 'STUDENT').length}, Parents=${uList.filter((u) => u.role === 'PARENT').length}) · Classes=${classes.filter((c) => c.schoolId === s.id).length}`,
          },
          {
            kind: 'info',
            text: `  License: ${lic ? `${lic.tier} (${lic.status}) RWF ${(lic.monthlyRateRwf || 0).toLocaleString()}/mo` : 'FREE_CORE'} · Paid Tuition: RWF ${sPaid.toLocaleString()}`,
          },
          {
            kind: 'info',
            text: `  White-Label: ${s.whiteLabelEnabled ? `ENABLED (${s.customPortalDomain || 'default domain'})` : 'STANDARD'} · Keys=${sKeys.length} · Webhooks=${sWh.length} · ERP=${sErp.length} · Open Tickets=${sTix.length}`,
          },
        ]);
        return;
      }

      if (sub === 'create') {
        const name = (args[1] || '').trim();
        const code = (args[2] || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
        const domain = (args[3] || '').trim().toLowerCase();
        if (!name || !code) {
          appendLines([{ kind: 'error', text: 'Usage: school create "<name>" <code> [domain]' }]);
          return;
        }
        setBusy(true);
        try {
          const id = await createRecord('schools', {
            name: name.slice(0, 120),
            code: code.slice(0, 24),
            domain,
            city: 'Kigali',
            country: 'RW',
            status: 'PARTNER',
            policyMode: domain ? 'ORG_WORKSPACE_TIERED' : 'ALWAYS_ACTIVE_FULL',
            visibilityMode: 'PUBLIC_PARTNER',
            verificationMethod: 'DOMAIN_AND_JOIN_CODE',
            defaultRoleOnJoin: 'STUDENT',
            ownershipCategory: 'PARTNER',
            verifiedDomains: domain ? [domain] : [],
            trustedDomains: domain ? [domain] : [],
            createdBy: user.uid,
          });
          await logAuditEvent({
            actorId: user.uid,
            actorName: user.displayName,
            actorRole: user.role,
            action: 'CREATE_SCHOOL',
            targetCollection: 'schools',
            targetId: id,
            details: `Provisioned school ${name} (${code}) domain=${domain || 'none'} via Manager Terminal`,
          });
          appendLines([{ kind: 'success', text: `Provisioned integrated school "${name}" [${code}] · id=${id}` }]);
          notify(`Created school ${name} (${code}).`, 'success');
        } catch (err) {
          appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'School create failed.' }]);
        } finally {
          setBusy(false);
        }
        return;
      }

      if (sub === 'status') {
        const targetTok = args[1];
        const nextStatus = (args[2] || '').toUpperCase() as School['status'];
        if (!targetTok || !['ACTIVE', 'PARTNER', 'ARCHIVED'].includes(nextStatus)) {
          appendLines([{ kind: 'error', text: 'Usage: school status <code|id> <ACTIVE|PARTNER|ARCHIVED>' }]);
          return;
        }
        const s = findSchool(targetTok);
        if (!s) {
          appendLines([{ kind: 'error', text: `School not found: ${targetTok}` }]);
          return;
        }
        setBusy(true);
        try {
          await updateRecord('schools', s.id, { status: nextStatus });
          await logAuditEvent({
            actorId: user.uid,
            actorName: user.displayName,
            actorRole: user.role,
            action: 'UPDATE_SCHOOL_STATUS',
            targetCollection: 'schools',
            targetId: s.id,
            details: `Updated ${s.name} (${s.code}) status to ${nextStatus} via Manager Terminal`,
          });
          appendLines([{ kind: 'success', text: `Updated ${s.name} [${s.code}] status -> ${nextStatus}` }]);
          notify(`${s.code} marked ${nextStatus}.`, 'success');
        } catch (err) {
          appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Status update failed.' }]);
        } finally {
          setBusy(false);
        }
        return;
      }

      appendLines([{ kind: 'error', text: 'Usage: school inspect <code|id> | school create "<name>" <code> [domain] | school status <code|id> <ACTIVE|PARTNER|ARCHIVED>' }]);
      return;
    }

    if (cmd === 'users') {
      const q = args.join(' ').trim().toLowerCase();
      const matched = allUsers.filter(
        (u) =>
          !q ||
          u.role.toLowerCase() === q ||
          u.email.toLowerCase().includes(q) ||
          u.displayName.toLowerCase().includes(q) ||
          (u.schoolName || '').toLowerCase().includes(q)
      );
      if (matched.length === 0) {
        appendLines([{ kind: 'warn', text: `No users matched "${q}".` }]);
        return;
      }
      appendLines([
        { kind: 'success', text: `Directory Users (${matched.length}${matched.length > 30 ? ', showing first 30' : ''}):` },
        ...matched.slice(0, 30).map((u) => ({
          kind: 'info' as const,
          text: `  [${u.role}] ${u.email} (${u.displayName}) · school=${u.schoolName || 'UNASSIGNED'} · status=${u.status}`,
        })),
      ]);
      return;
    }

    if (cmd === 'trusted') {
      const sub = (args[0] || 'list').toLowerCase();
      if (sub === 'list') {
        if (trustedIts.length === 0) {
          appendLines([{ kind: 'warn', text: 'No Trusted IT markers loaded yet.' }]);
          return;
        }
        appendLines([
          { kind: 'success', text: `Manager Portal Roster (${trustedIts.length}):` },
          ...trustedIts.map((t) => ({
            kind: 'info' as const,
            text: `  [${t.designation || 'TRUSTED_IT'}] ${t.email} (${t.displayName || t.uid}) · uid=${t.uid}`,
          })),
        ]);
        return;
      }

      if (sub === 'grant') {
        const email = (args[1] || '').trim().toLowerCase();
        if (!email) {
          appendLines([{ kind: 'error', text: 'Usage: trusted grant <email>' }]);
          return;
        }
        const target = allUsers.find((u) => u.email.trim().toLowerCase() === email);
        if (!target) {
          appendLines([{ kind: 'error', text: `User not found in directory: ${email}` }]);
          return;
        }
        setBusy(true);
        try {
          await grantTrustedItAccess(user, target, 'TRUSTED_IT');
          appendLines([{ kind: 'success', text: `Granted Trusted IT Manager Portal clearance to ${target.email}.` }]);
          notify(`Granted Trusted IT clearance to ${target.email}.`, 'success');
        } catch (err) {
          appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Grant failed.' }]);
        } finally {
          setBusy(false);
        }
        return;
      }

      if (sub === 'revoke') {
        const email = (args[1] || '').trim().toLowerCase();
        if (!email) {
          appendLines([{ kind: 'error', text: 'Usage: trusted revoke <email>' }]);
          return;
        }
        const target = allUsers.find((u) => u.email.trim().toLowerCase() === email);
        if (!target) {
          appendLines([{ kind: 'error', text: `User not found in directory: ${email}` }]);
          return;
        }
        setBusy(true);
        try {
          await revokeTrustedItAccess(user, target, target.schoolId ? 'ADMINISTRATOR' : 'TEACHER');
          appendLines([{ kind: 'success', text: `Revoked Trusted IT clearance for ${target.email}.` }]);
          notify(`Revoked Trusted IT clearance for ${target.email}.`, 'info');
        } catch (err) {
          appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Revoke failed.' }]);
        } finally {
          setBusy(false);
        }
        return;
      }

      appendLines([{ kind: 'error', text: 'Use: trusted list | trusted grant <email> | trusted revoke <email>' }]);
      return;
    }

    if (cmd === 'lock-admin') {
      const email = (args[0] || '').trim().toLowerCase();
      const schoolTok = (args[1] || '').trim();
      if (!email || !schoolTok) {
        appendLines([{ kind: 'error', text: 'Usage: lock-admin <email> <schoolCode>' }]);
        return;
      }
      const target = allUsers.find((u) => u.email.trim().toLowerCase() === email);
      if (!target) {
        appendLines([{ kind: 'error', text: `User not found: ${email}` }]);
        return;
      }
      if (target.role === 'MANAGER') {
        appendLines([{ kind: 'error', text: 'Cannot domain-lock a Manager Portal operator. Revoke Trusted IT clearance first.' }]);
        return;
      }
      const school = findSchool(schoolTok);
      if (!school) {
        appendLines([{ kind: 'error', text: `School not found: ${schoolTok}` }]);
        return;
      }
      setBusy(true);
      try {
        await updateRecord('users', target.uid, {
          role: 'ADMINISTRATOR',
          status: 'ACTIVE',
          schoolId: school.id,
          schoolName: school.name,
          policyMatchedSchoolId: school.id,
          schoolAccountVerified: true,
          homeAccountMode: false,
        });
        await logAuditEvent({
          actorId: user.uid,
          actorName: user.displayName,
          actorRole: user.role,
          action: 'LOCK_SCHOOL_ADMIN_DOMAIN',
          targetCollection: 'users',
          targetId: target.uid,
          details: `Locked ${target.email} as School Administrator of ${school.name} (${school.code}) via Manager Terminal`,
        });
        appendLines([{ kind: 'success', text: `Domain-locked ${target.email} as Administrator for ${school.name} (${school.code}).` }]);
        notify(`Locked ${target.email} to ${school.name}.`, 'success');
      } catch (err) {
        appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Domain lock failed.' }]);
      } finally {
        setBusy(false);
      }
      return;
    }

    if (cmd === 'unlock-admin') {
      const email = (args[0] || '').trim().toLowerCase();
      if (!email) {
        appendLines([{ kind: 'error', text: 'Usage: unlock-admin <email>' }]);
        return;
      }
      const target = allUsers.find((u) => u.email.trim().toLowerCase() === email);
      if (!target) {
        appendLines([{ kind: 'error', text: `User not found: ${email}` }]);
        return;
      }
      if (target.role === 'MANAGER') {
        appendLines([{ kind: 'warn', text: `${target.email} is a MANAGER operator (already unrestricted).` }]);
        return;
      }
      setBusy(true);
      try {
        await updateRecord('users', target.uid, {
          role: 'TEACHER',
          schoolId: '',
          schoolName: '',
        });
        await logAuditEvent({
          actorId: user.uid,
          actorName: user.displayName,
          actorRole: user.role,
          action: 'UNLOCK_ADMIN_DOMAIN',
          targetCollection: 'users',
          targetId: target.uid,
          details: `Cleared campus admin domain assignment for ${target.email} via Manager Terminal`,
        });
        appendLines([{ kind: 'success', text: `Cleared campus admin lock for ${target.email} (reassigned to TEACHER pending placement).` }]);
        notify(`Cleared admin lock for ${target.email}.`, 'info');
      } catch (err) {
        appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Unlock failed.' }]);
      } finally {
        setBusy(false);
      }
      return;
    }

    if (cmd === 'licenses') {
      const filter = (args[0] || '').trim().toLowerCase();
      const matched = partnerLicenses.filter(
        (l) =>
          !filter ||
          l.tier.toLowerCase().includes(filter) ||
          l.schoolName.toLowerCase().includes(filter) ||
          l.schoolId.toLowerCase().includes(filter)
      );
      if (matched.length === 0) {
        appendLines([{ kind: 'warn', text: 'No partner licenses match your filter.' }]);
        return;
      }
      appendLines([
        { kind: 'success', text: `Partner Licenses (${matched.length}):` },
        ...matched.map((l) => ({
          kind: 'info' as const,
          text: `  [${l.tier}/${l.status}] ${l.schoolName} (${l.schoolId}) · RWF ${(l.monthlyRateRwf || 0).toLocaleString()}/mo · renewal=${l.renewalDate}`,
        })),
      ]);
      return;
    }

    if (cmd === 'license') {
      const sub = (args[0] || '').toLowerCase();
      if (sub === 'set') {
        const schoolTok = args[1] || '';
        const tier = (args[2] || '').toUpperCase() as PartnerLicenseTier;
        const status = ((args[3] || 'ACTIVE').toUpperCase()) as PartnerLicenseStatus;
        if (!schoolTok || !(tier in PARTNER_TIER_PRESETS)) {
          appendLines([{ kind: 'error', text: `Usage: license set <code|id> <${Object.keys(PARTNER_TIER_PRESETS).join('|')}> [ACTIVE|TRIAL|PAST_DUE]` }]);
          return;
        }
        const school = findSchool(schoolTok);
        if (!school) {
          appendLines([{ kind: 'error', text: `School not found: ${schoolTok}` }]);
          return;
        }
        const preset = PARTNER_TIER_PRESETS[tier];
        setBusy(true);
        try {
          const renewalDate = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);
          await upsertPartnerLicense(user, {
            schoolId: school.id,
            schoolName: school.name,
            tier,
            billingCycle: 'MONTHLY',
            status: ['TRIAL', 'ACTIVE', 'PAST_DUE', 'SUSPENDED'].includes(status) ? status : 'ACTIVE',
            currency: 'RWF',
            monthlyRateRwf: preset.monthlyRateRwf,
            monthlyRateUsd: preset.monthlyRateUsd,
            isFreePilot: tier === 'FREE_PILOT',
            renewalDate,
            billingEmail: user.email,
            slaTier: preset.slaTier,
          });
          appendLines([{ kind: 'success', text: `Updated ${school.name} [${school.code}] license -> ${tier} (${status}, RWF ${preset.monthlyRateRwf.toLocaleString()}/mo)` }]);
          notify(`Updated license for ${school.code}.`, 'success');
        } catch (err) {
          appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'License update failed.' }]);
        } finally {
          setBusy(false);
        }
        return;
      }
      appendLines([{ kind: 'error', text: 'Usage: license set <code|id> <tier> [ACTIVE|TRIAL|PAST_DUE]' }]);
      return;
    }

    if (cmd === 'pilots') {
      const filter = (args[0] || '').trim().toUpperCase();
      const matched = pilotLeads.filter((p) => !filter || p.stage === filter);
      if (matched.length === 0) {
        appendLines([{ kind: 'info', text: 'No pilot pipeline leads match.' }]);
        return;
      }
      appendLines([
        { kind: 'success', text: `School Pilot Pipeline (${matched.length}):` },
        ...matched.map((p) => ({
          kind: 'info' as const,
          text: `  id=${p.id} · [${p.stage}] ${p.schoolName} (${p.contactEmail}) · tier=${p.requestedTier}`,
        })),
      ]);
      return;
    }

    if (cmd === 'pilot') {
      const sub = (args[0] || '').toLowerCase();
      if (sub === 'advance') {
        const leadId = args[1] || '';
        const stage = (args[2] || '').toUpperCase() as SchoolPilotStage;
        if (!leadId || !PILOT_STAGES.includes(stage)) {
          appendLines([{ kind: 'error', text: `Usage: pilot advance <leadId> <${PILOT_STAGES.join('|')}>` }]);
          return;
        }
        const lead = pilotLeads.find((p) => p.id === leadId);
        if (!lead) {
          appendLines([{ kind: 'error', text: `Pilot lead not found: ${leadId}` }]);
          return;
        }
        setBusy(true);
        try {
          await updateRecord('schoolPilotPipeline', lead.id, { stage });
          await logAuditEvent({
            actorId: user.uid,
            actorName: user.displayName,
            actorRole: user.role,
            action: 'ADVANCE_PILOT_STAGE',
            targetCollection: 'schoolPilotPipeline',
            targetId: lead.id,
            details: `Advanced pilot lead ${lead.schoolName} to ${stage} via Manager Terminal`,
          });
          appendLines([{ kind: 'success', text: `Advanced pilot lead ${lead.schoolName} (${lead.id}) -> ${stage}` }]);
          notify(`Pilot ${lead.schoolName} advanced to ${stage}.`, 'success');
        } catch (err) {
          appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Pilot update failed.' }]);
        } finally {
          setBusy(false);
        }
        return;
      }
      appendLines([{ kind: 'error', text: 'Usage: pilot advance <leadId> <stage>' }]);
      return;
    }

    if (cmd === 'billing') {
      const schoolTok = args[0];
      const targetSchool = schoolTok ? findSchool(schoolTok) : undefined;
      const scoped = targetSchool
        ? feeInvoices.filter((f) => f.schoolId === targetSchool.id)
        : feeInvoices;
      const paid = scoped
        .filter((f) => f.status === 'PAID')
        .reduce((s, f) => {
          const val = Number(f.amountPaid || f.amountDue || 0);
          return s + (f.currency === 'USD' ? val * 1400 : val);
        }, 0);
      const pending = scoped
        .filter((f) => f.status !== 'PAID')
        .reduce((s, f) => {
          const val = Number(f.amountDue || 0);
          return s + (f.currency === 'USD' ? val * 1400 : val);
        }, 0);
      appendLines([
        {
          kind: 'success',
          text: `Billing Summary${targetSchool ? ` (${targetSchool.name})` : ' (All Schools)'}:`,
        },
        {
          kind: 'info',
          text: `  Invoices: ${scoped.length} · Paid: RWF ${paid.toLocaleString()} · Unpaid/Pending: RWF ${pending.toLocaleString()}`,
        },
      ]);
      return;
    }

    if (cmd === 'tickets') {
      const st = (args[0] || '').trim().toUpperCase();
      const matched = supportTickets.filter((t) => !st || t.status === st);
      if (matched.length === 0) {
        appendLines([{ kind: 'info', text: 'No support tickets match.' }]);
        return;
      }
      appendLines([
        { kind: 'success', text: `Campus Support Tickets (${matched.length}):` },
        ...matched.slice(0, 25).map((t) => ({
          kind: 'info' as const,
          text: `  id=${t.id} · [${t.status}] ${t.schoolName} · ${t.topic} (${t.requesterEmail})`,
        })),
      ]);
      return;
    }

    if (cmd === 'ticket') {
      const sub = (args[0] || '').toLowerCase();
      if (sub === 'resolve') {
        const ticketId = args[1] || '';
        const note = args.slice(2).join(' ') || `Resolved by ${user.email} via Manager Terminal`;
        const ticket = supportTickets.find((t) => t.id === ticketId);
        if (!ticket) {
          appendLines([{ kind: 'error', text: `Ticket not found: ${ticketId}` }]);
          return;
        }
        setBusy(true);
        try {
          await updateCampusSupportTicketStatus(user, ticket.id, {
            status: 'RESOLVED',
            founderResponseNote: note,
          });
          appendLines([{ kind: 'success', text: `Resolved ticket ${ticket.id} (${ticket.schoolName}).` }]);
          notify(`Ticket ${ticket.id} resolved.`, 'success');
        } catch (err) {
          appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Ticket resolve failed.' }]);
        } finally {
          setBusy(false);
        }
        return;
      }
      appendLines([{ kind: 'error', text: 'Usage: ticket resolve <ticketId> [note]' }]);
      return;
    }

    if (cmd === 'apikeys') {
      const schoolTok = args[0];
      const school = schoolTok ? findSchool(schoolTok) : undefined;
      const list = school ? apiKeys.filter((k) => k.schoolId === school.id) : apiKeys;
      if (list.length === 0) {
        appendLines([{ kind: 'info', text: 'No API keys found.' }]);
        return;
      }
      appendLines([
        { kind: 'success', text: `REST API Keys (${list.length}):` },
        ...list.map((k) => ({
          kind: 'info' as const,
          text: `  id=${k.id} · [${k.status}] ${k.keyPrefix}*** · ${k.label} · school=${k.schoolId} · rpm=${k.rateLimitRpm}`,
        })),
      ]);
      return;
    }

    if (cmd === 'webhooks') {
      const schoolTok = args[0];
      const school = schoolTok ? findSchool(schoolTok) : undefined;
      const list = school ? webhookEndpoints.filter((w) => w.schoolId === school.id) : webhookEndpoints;
      if (list.length === 0) {
        appendLines([{ kind: 'info', text: 'No webhook endpoints registered.' }]);
        return;
      }
      appendLines([
        { kind: 'success', text: `Webhook Endpoints (${list.length}):` },
        ...list.map((w) => ({
          kind: 'info' as const,
          text: `  id=${w.id} · [${w.active ? 'ACTIVE' : 'PAUSED'}] ${w.label} -> ${w.url} (failures=${w.failureCount || 0})`,
        })),
      ]);
      return;
    }

    if (cmd === 'webhook') {
      const sub = (args[0] || '').toLowerCase();
      if (sub === 'test') {
        const endpointId = args[1] || '';
        const ep = webhookEndpoints.find((w) => w.id === endpointId);
        if (!ep) {
          appendLines([{ kind: 'error', text: `Webhook endpoint not found: ${endpointId}` }]);
          return;
        }
        setBusy(true);
        try {
          const res = await authenticatedApiFetch('/api/business/webhooks/dispatch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              url: ep.url,
              secretHash: ep.secretHash,
              eventType: 'edupulse.terminal.ping',
              payload: { endpointId: ep.id, schoolId: ep.schoolId, triggeredBy: user.email },
            }),
          });
          const data = await res.json();
          await recordWebhookDelivery(user, {
            endpointId: ep.id,
            endpointLabel: ep.label,
            eventType: 'edupulse.terminal.ping',
            httpStatus: Number(data.httpStatus || res.status || 200),
            success: Boolean(data.success ?? res.ok),
            latencyMs: Number(data.latencyMs || 40),
            signatureHeader: String(data.signatureHeader || 'sha256=signed'),
            responseSnippet: String(data.responseSnippet || data.error || data.message || 'OK').slice(0, 200),
            previousFailureCount: ep.failureCount || 0,
          });
          appendLines([
            {
              kind: data.success ? 'success' : 'warn',
              text: `Webhook test ${ep.label}: HTTP ${data.httpStatus || res.status} · latency=${data.latencyMs || 40}ms`,
            },
          ]);
        } catch (err) {
          appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Webhook test failed.' }]);
        } finally {
          setBusy(false);
        }
        return;
      }
      appendLines([{ kind: 'error', text: 'Usage: webhook test <endpointId>' }]);
      return;
    }

    if (cmd === 'erp') {
      const sub = (args[0] || 'list').toLowerCase();
      if (sub === 'list') {
        const schoolTok = args[1];
        const school = schoolTok ? findSchool(schoolTok) : undefined;
        const list = school ? erpConnectors.filter((e) => e.schoolId === school.id) : erpConnectors;
        if (list.length === 0) {
          appendLines([{ kind: 'info', text: 'No ERP connectors registered.' }]);
          return;
        }
        appendLines([
          { kind: 'success', text: `ERP Connectors (${list.length}):` },
          ...list.map((e) => ({
            kind: 'info' as const,
            text: `  id=${e.id} · [${e.provider}/${e.status}] ${e.name} · school=${e.schoolId}`,
          })),
        ]);
        return;
      }

      if (sub === 'sync') {
        const connectorId = args[1] || '';
        const erp = erpConnectors.find((e) => e.id === connectorId);
        if (!erp) {
          appendLines([{ kind: 'error', text: `ERP connector not found: ${connectorId}` }]);
          return;
        }
        setBusy(true);
        try {
          const schoolUsers = allUsers
            .filter((u) => !erp.schoolId || erp.schoolId === 'ALL_CAMPUSES' || u.schoolId === erp.schoolId)
            .slice(0, 50)
            .map((u) => ({
              email: u.email,
              displayName: u.displayName,
              role: u.role,
              department: u.department || '',
            }));
          const res = await authenticatedApiFetch('/api/erp/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              schoolId: erp.schoolId === 'ALL_CAMPUSES' ? '' : erp.schoolId,
              targetEntity: 'USERS',
              mode: 'DRY_RUN',
              rows: schoolUsers,
            }),
          });
          const data = await res.json();
          const validCount = Number(data.validatedCount || 0);
          const errCount = Number(data.errorCount || 0);
          await recordErpSyncJob(user, {
            connectorId: erp.id,
            connectorName: erp.name,
            provider: erp.provider,
            mode: 'DRY_RUN',
            targetEntity: 'USERS',
            totalRows: validCount + errCount,
            processedRows: validCount,
            skippedRows: errCount,
            status: !res.ok ? 'FAILED' : errCount > 0 ? 'PARTIAL' : 'SUCCESS',
            summary: String(data.error || `Synced ${validCount} records for ${erp.name} via Manager Terminal`),
          });
          appendLines([
            {
              kind: res.ok ? 'success' : 'error',
              text: res.ok
                ? `ERP sync completed for ${erp.name} (${erp.provider}): ${validCount} valid, ${errCount} errors.`
                : data.error || `ERP sync failed (${res.status}).`,
            },
          ]);
        } catch (err) {
          appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'ERP sync failed.' }]);
        } finally {
          setBusy(false);
        }
        return;
      }
      appendLines([{ kind: 'error', text: 'Usage: erp list [schoolCode] | erp sync <connectorId>' }]);
      return;
    }

    if (cmd === 'readiness') {
      setBusy(true);
      try {
        const res = await authenticatedApiFetch('/api/business/readiness-check');
        const data = await res.json();
        appendLines([
          { kind: res.ok ? 'success' : 'warn', text: `Server Readiness Check (HTTP ${res.status}):` },
          {
            kind: 'info',
            text: `  AI=${data.aiConfigured ? 'READY' : 'OFF'} · WebhookSecret=${data.webhookSecretConfigured ? 'READY' : 'OFF'} · Stripe=${data.stripeConfigured ? 'YES' : 'NO'} · Flutterwave=${data.flutterwaveConfigured ? 'YES' : 'NO'}`,
          },
          {
            kind: 'info',
            text: `  Runtime API Keys=${data.runtimeApiKeysCount ?? 0} · Runtime Campuses=${data.runtimeCampusesCount ?? 0}`,
          },
        ]);
      } catch (err) {
        appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Readiness probe failed.' }]);
      } finally {
        setBusy(false);
      }
      return;
    }

    if (cmd === 'requests') {
      const pending = roleUpgradeRequests.filter((r) => r.status === 'PENDING');
      if (pending.length === 0) {
        appendLines([{ kind: 'info', text: 'No pending open role upgrade requests.' }]);
        return;
      }
      appendLines([
        { kind: 'success', text: `Pending Role Upgrade Requests (${pending.length}):` },
        ...pending.map((r) => ({
          kind: 'info' as const,
          text: `  id=${r.id} · ${r.requesterEmail} (${r.currentRole} -> ${r.requestedRole}) · "${r.rationale}"`,
        })),
      ]);
      return;
    }

    if (cmd === 'approve-role' || cmd === 'decline-role') {
      const reqId = (args[0] || '').trim();
      if (!reqId) {
        appendLines([{ kind: 'error', text: `Usage: ${cmd} <requestId>` }]);
        return;
      }
      const req = roleUpgradeRequests.find((r) => r.id === reqId);
      if (!req) {
        appendLines([{ kind: 'error', text: `Role upgrade request not found: ${reqId}` }]);
        return;
      }
      const decision = cmd === 'approve-role' ? 'APPROVED' : 'DECLINED';
      setBusy(true);
      try {
        await reviewRoleUpgradeRequest(user, req, {
          decision,
          reviewNotes: `Processed by ${user.email} via Manager Terminal`,
          schools,
        });
        appendLines([{ kind: 'success', text: `${decision} role request ${req.id} (${req.requesterEmail}).` }]);
        notify(`${decision} role request for ${req.requesterEmail}.`, decision === 'APPROVED' ? 'success' : 'info');
      } catch (err) {
        appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Review failed.' }]);
      } finally {
        setBusy(false);
      }
      return;
    }

    if (cmd === 'audit') {
      const limit = Math.max(1, Math.min(50, Number(args[0]) || 15));
      const actionFilter = (args[1] || '').trim().toLowerCase();
      const slice = auditLogs
        .filter((e) => !actionFilter || e.action.toLowerCase().includes(actionFilter) || e.details.toLowerCase().includes(actionFilter))
        .slice(0, limit);
      if (slice.length === 0) {
        appendLines([{ kind: 'info', text: 'No matching governance audit log entries.' }]);
        return;
      }
      appendLines([
        { kind: 'success', text: `Governance Audit Tail (${slice.length}):` },
        ...slice.map((entry) => ({
          kind: 'info' as const,
          text: `  [${entry.actorRole}] ${entry.action} by ${entry.actorName} — ${entry.details}`,
        })),
      ]);
      return;
    }

    if (cmd === 'health') {
      setBusy(true);
      try {
        const apiStart = performance.now();
        const res = await fetch('/api/health');
        const apiMs = Math.max(1, Math.round(performance.now() - apiStart));

        const fsStart = performance.now();
        const conn = await testFirestoreConnection();
        const fsMs = Math.max(1, Math.round(performance.now() - fsStart));
        const info = getFirestoreRuntimeInfo();

        const listeners = getListenerHealthRecords();
        const errListeners = listeners.filter((l) => l.status === 'ERROR');
        const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
        appendLines([
          {
            kind: res.ok && conn.ok && errListeners.length === 0 ? 'success' : 'warn',
            text: `System Health: API HTTP ${res.status} (${apiMs}ms) · Firestore=${conn.ok ? 'CONNECTED' : 'CHECK_OFFLINE'} (${fsMs}ms) · Online=${online ? 'YES' : 'NO'}`,
          },
          {
            kind: 'info',
            text: `  DB=${FIRESTORE_DATABASE_ID} (${info.configHasExplicitDbId ? 'config-file' : 'runtime-fallback'}) · Transport=${FIRESTORE_TRANSPORT_MODE} · Cache=${info.cacheMode}`,
          },
          ...(conn.error ? [{ kind: 'warn' as const, text: `  Firestore Probe Note: ${conn.error}` }] : []),
          {
            kind: errListeners.length === 0 ? 'success' : 'warn',
            text: `Active Firestore Listeners: ${listeners.length} total · ${listeners.filter((l) => l.status === 'LIVE').length} LIVE · ${errListeners.length} ERROR`,
          },
          ...errListeners.map((e) => ({
            kind: 'error' as const,
            text: `  Listener Error [${e.collection}]: ${e.lastError || 'Unknown error'}`,
          })),
        ]);
      } catch (err) {
        appendLines([{ kind: 'error', text: `Health probe failed: ${err instanceof Error ? err.message : 'Network error'}` }]);
      } finally {
        setBusy(false);
      }
      return;
    }

    if (cmd === 'export') {
      const target = (args[0] || '').toLowerCase();
      const dateStr = todayIso();
      if (target === 'schools') {
        exportToCsv(
          `edupulse-schools-${dateStr}.csv`,
          ['ID', 'Code', 'Name', 'Domain', 'Status', 'WhiteLabel', 'CustomPortalDomain'],
          schools.map((s) => [s.id, s.code, s.name, s.domain || '', s.status, Boolean(s.whiteLabelEnabled), s.customPortalDomain || ''])
        );
        appendLines([{ kind: 'success', text: `Downloaded CSV export for ${schools.length} schools.` }]);
        return;
      }
      if (target === 'users') {
        exportToCsv(
          `edupulse-users-${dateStr}.csv`,
          ['UID', 'DisplayName', 'Email', 'Role', 'Status', 'SchoolId', 'SchoolName'],
          allUsers.map((u) => [u.uid, u.displayName, u.email, u.role, u.status, u.schoolId || '', u.schoolName || ''])
        );
        appendLines([{ kind: 'success', text: `Downloaded CSV export for ${allUsers.length} users.` }]);
        return;
      }
      if (target === 'licenses') {
        exportToCsv(
          `edupulse-licenses-${dateStr}.csv`,
          ['SchoolId', 'SchoolName', 'Tier', 'Status', 'MonthlyRwf', 'RenewalDate', 'BillingEmail'],
          partnerLicenses.map((l) => [l.schoolId, l.schoolName, l.tier, l.status, l.monthlyRateRwf || 0, l.renewalDate, l.billingEmail])
        );
        appendLines([{ kind: 'success', text: `Downloaded CSV export for ${partnerLicenses.length} partner licenses.` }]);
        return;
      }
      if (target === 'audit') {
        exportToCsv(
          `edupulse-audit-${dateStr}.csv`,
          ['Action', 'ActorName', 'ActorRole', 'TargetCollection', 'TargetId', 'Details'],
          auditLogs.map((a) => [a.action, a.actorName, a.actorRole, a.targetCollection, a.targetId || '', a.details])
        );
        appendLines([{ kind: 'success', text: `Downloaded CSV export for ${auditLogs.length} audit log records.` }]);
        return;
      }
      if (target === 'invoices') {
        exportToCsv(
          `edupulse-invoices-${dateStr}.csv`,
          ['ID', 'SchoolId', 'StudentName', 'Currency', 'AmountDue', 'AmountPaid', 'Status', 'DueDate', 'GatewayProvider'],
          feeInvoices.map((f) => [
            f.id,
            f.schoolId,
            f.studentName,
            f.currency || 'RWF',
            f.amountDue || 0,
            f.amountPaid || 0,
            f.status,
            f.dueDate,
            f.gatewayProvider || '',
          ])
        );
        appendLines([{ kind: 'success', text: `Downloaded CSV export for ${feeInvoices.length} invoices.` }]);
        return;
      }
      if (target === 'all' || target === 'docs' || target === 'documents' || target === 'zip') {
        await triggerAllDocsExport(args[1] || 'all');
        return;
      }
      if (target === 'csv' || target === 'json') {
        const entity = (args[1] || '').toLowerCase();
        const downloadJson = (filename: string, data: unknown) => {
          const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = filename;
          a.click();
          URL.revokeObjectURL(url);
        };
        if (entity === 'releases') {
          if (target === 'csv') {
            exportToCsv(
              `edupulse-releases-${dateStr}.csv`,
              ['ID', 'Version', 'Title', 'Status', 'Category', 'Severity', 'ActionMode', 'TargetRoles'],
              releases.map((r) => [r.id, r.version, r.title, r.status, r.category, r.severity, r.actionMode, r.targetRoles.join(';')])
            );
          } else {
            downloadJson(`edupulse-releases-${dateStr}.json`, releases);
          }
          appendLines([{ kind: 'success', text: `Downloaded ${target.toUpperCase()} export for ${releases.length} releases.` }]);
          return;
        }
        if (entity === 'schools') {
          if (target === 'csv') {
            exportToCsv(
              `edupulse-schools-${dateStr}.csv`,
              ['ID', 'Code', 'Name', 'Domain', 'Status', 'Country', 'City'],
              schools.map((s) => [s.id, s.code, s.name, s.domain || '', s.status, s.country || '', s.city || ''])
            );
          } else {
            downloadJson(`edupulse-schools-${dateStr}.json`, schools);
          }
          appendLines([{ kind: 'success', text: `Downloaded ${target.toUpperCase()} export for ${schools.length} schools.` }]);
          return;
        }
        if (entity === 'users') {
          if (target === 'csv') {
            exportToCsv(
              `edupulse-users-${dateStr}.csv`,
              ['UID', 'DisplayName', 'Email', 'Role', 'Status', 'SchoolId', 'SchoolName'],
              allUsers.map((u) => [u.uid, u.displayName, u.email, u.role, u.status, u.schoolId || '', u.schoolName || ''])
            );
          } else {
            downloadJson(`edupulse-users-${dateStr}.json`, allUsers);
          }
          appendLines([{ kind: 'success', text: `Downloaded ${target.toUpperCase()} export for ${allUsers.length} users.` }]);
          return;
        }
        appendLines([{ kind: 'error', text: `Usage: export ${target} <schools|users|releases>` }]);
        return;
      }
      appendLines([{ kind: 'error', text: 'Usage: export <all|csv <target>|json <target>|schools|users|licenses|audit|invoices>' }]);
      return;
    }

    if (cmd === 'nav') {
      const target = (args[0] || '').trim().toLowerCase() as PortalTab;
      if (!MANAGER_NAV_TARGETS.includes(target)) {
        appendLines([{ kind: 'error', text: `Unknown Manager tab "${args[0] || ''}". Allowed: ${MANAGER_NAV_TARGETS.join(', ')}` }]);
        return;
      }
      appendLines([{ kind: 'success', text: `Navigating to Manager tab: ${target}` }]);
      onNavigateTab(target);
      return;
    }

    if (cmd === 'ws' || cmd === 'workspace') {
      const sub = (args[0] || 'status').toLowerCase();
      if (sub === 'status') {
        const snap = getWorkspaceSyncDiagnostics();
        const readyCount = snap.services.filter(
          (s) => s.status === 'connected' || s.status === 'partial'
        ).length;
        const minsLeft = snap.tokenExpiresAt
          ? Math.max(0, Math.round((snap.tokenExpiresAt - Date.now()) / 60000))
          : 0;
        appendLines([
          {
            kind: snap.hasToken ? 'success' : 'warn',
            text: `Google Workspace Mode: ${snap.mode} · Ready Services: ${readyCount}/${snap.services.length} · Token: ${
              snap.hasToken ? `${minsLeft}m left` : 'Not connected'
            }`,
          },
          {
            kind: 'info',
            text: `  Granted Scopes: ${snap.grantedScopes.length} active · Registered Project Catalog: ${EXTENDED_WORKSPACE_SCOPES.length} scopes`,
          },
          ...snap.services.map((svc) => ({
            kind:
              svc.status === 'connected'
                ? ('success' as const)
                : svc.status === 'blocked' || svc.status === 'expired'
                ? ('warn' as const)
                : ('info' as const),
            text: `  [${svc.status.toUpperCase()}] ${svc.label} (${svc.group}) · ${svc.grantedCount}/${svc.requiredCount} scopes`,
          })),
        ]);
        return;
      }

      if (sub === 'probe') {
        setBusy(true);
        try {
          const next = await probeWorkspaceSyncHealth();
          appendLines([
            {
              kind: next.lastError ? 'warn' : 'success',
              text: next.lastError
                ? `Workspace probe notice: ${next.lastError}`
                : `Workspace token verified live: ${next.grantedScopes.length} granted Google scope(s).`,
            },
          ]);
        } catch (err) {
          appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Workspace probe failed.' }]);
        } finally {
          setBusy(false);
        }
        return;
      }

      if (sub === 'connect') {
        const group = (args[1] || 'tier1').toLowerCase();
        if (!WORKSPACE_CONNECT_GROUPS.has(group)) {
          appendLines([
            {
              kind: 'error',
              text: `Unknown Workspace group "${group}". Valid: ${Array.from(WORKSPACE_CONNECT_GROUPS).join(', ')}`,
            },
          ]);
          return;
        }
        setBusy(true);
        try {
          await connectWorkspaceScopes(group as WorkspaceScopeGroup);
          const snap = getWorkspaceSyncDiagnostics();
          appendLines([
            {
              kind: 'success',
              text: `Authorized Workspace group "${group}" · Active scopes=${snap.grantedScopes.length}`,
            },
          ]);
          notify(`Connected Google Workspace (${group}).`, 'success');
        } catch (err) {
          appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Workspace connection failed.' }]);
        } finally {
          setBusy(false);
        }
        return;
      }

      if (sub === 'sync') {
        setBusy(true);
        try {
          const targets: Array<Exclude<WorkspaceScopeGroup, 'all' | 'core_bundle' | 'tier1'>> = [
            'picker_drive',
            'calendar',
            'docs_forms',
            'sheets',
            'slides',
            'meet',
            'contacts',
            'tasks',
            'classroom',
          ];
          const res = await syncWorkspaceWithPerServiceFallback(targets);
          appendLines([
            {
              kind: res.succeeded.length > 0 ? 'success' : 'warn',
              text: `Per-Service Sync complete: ${res.succeeded.length} connected, ${res.blocked.length} skipped.`,
            },
            ...(res.succeeded.length > 0
              ? [{ kind: 'info' as const, text: `  Connected: ${res.succeeded.join(', ')}` }]
              : []),
            ...res.blocked.map((b) => ({
              kind: 'warn' as const,
              text: `  Skipped ${b.group}: ${b.reason}`,
            })),
          ]);
        } catch (err) {
          appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Workspace sync failed.' }]);
        } finally {
          setBusy(false);
        }
        return;
      }

      appendLines([{ kind: 'error', text: 'Usage: ws status | ws probe | ws connect <group|tier1|all> | ws sync' }]);
      return;
    }

    if (cmd === 'gmail') {
      const sub = (args[0] || 'list').toLowerCase();
      if (sub === 'list') {
        const max = Math.max(1, Math.min(20, Number(args[1]) || 8));
        setBusy(true);
        try {
          const msgs = await listRecentGmailMessages(max);
          if (msgs.length === 0) {
            appendLines([{ kind: 'info', text: 'No recent Gmail messages found.' }]);
          } else {
            appendLines([
              { kind: 'success', text: `Gmail Inbox (${msgs.length} recent messages):` },
              ...msgs.map((m) => ({
                kind: 'info' as const,
                text: `  [${m.date || 'n/a'}] From: ${m.from} · Subject: ${m.subject}`,
              })),
            ]);
          }
        } catch (err) {
          appendLines([
            {
              kind: 'error',
              text: `${err instanceof Error ? err.message : 'Gmail read failed.'} (Tip: run "ws connect calendar_gmail")`,
            },
          ]);
        } finally {
          setBusy(false);
        }
        return;
      }

      if (sub === 'send') {
        const to = (args[1] || '').trim();
        const subject = (args[2] || '').trim();
        const body = args.slice(3).join(' ').trim();
        if (!to || !subject || !body) {
          appendLines([{ kind: 'error', text: 'Usage: gmail send <toEmail> "<subject>" "<body>"' }]);
          return;
        }
        setConfirmDialog({
          title: 'Send Email via Gmail?',
          description: `Send an email to ${to} with subject "${subject}"? Message preview: ${body.slice(0, 180)}`,
          confirmLabel: 'Send Email',
          variant: 'primary',
          onConfirm: async () => {
            setConfirmDialog(null);
            setBusy(true);
            try {
              const res = await sendGmailMessage({ to, subject, body });
              await logAuditEvent({
                actorId: user.uid,
                actorName: user.displayName,
                actorRole: user.role,
                action: 'GMAIL_SEND_TERMINAL',
                targetCollection: 'workspace',
                targetId: res.id,
                details: `Sent Gmail to ${to} ("${subject}") via Manager Terminal`,
              });
              appendLines([{ kind: 'success', text: `Gmail sent to ${to} (message id=${res.id}).` }]);
              notify(`Sent email to ${to}.`, 'success');
            } catch (err) {
              appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Gmail send failed.' }]);
            } finally {
              setBusy(false);
            }
          },
        });
        return;
      }

      appendLines([{ kind: 'error', text: 'Usage: gmail list [max] | gmail send <to> "<subject>" "<body>"' }]);
      return;
    }

    if (cmd === 'classroom') {
      const sub = (args[0] || 'list').toLowerCase();
      if (sub === 'list') {
        setBusy(true);
        try {
          const courses = await listClassroomCourses();
          if (courses.length === 0) {
            appendLines([{ kind: 'info', text: 'No active Google Classroom courses found.' }]);
          } else {
            appendLines([
              { kind: 'success', text: `Google Classroom Courses (${courses.length}):` },
              ...courses.map((c) => ({
                kind: 'info' as const,
                text: `  id=${c.id} · ${c.name}${c.section ? ` (${c.section})` : ''} · state=${c.courseState || 'ACTIVE'}`,
              })),
            ]);
          }
        } catch (err) {
          appendLines([
            {
              kind: 'error',
              text: `${err instanceof Error ? err.message : 'Classroom fetch failed.'} (Tip: run "ws connect classroom")`,
            },
          ]);
        } finally {
          setBusy(false);
        }
        return;
      }

      if (sub === 'work') {
        const courseId = (args[1] || '').trim();
        if (!courseId) {
          appendLines([{ kind: 'error', text: 'Usage: classroom work <courseId>' }]);
          return;
        }
        setBusy(true);
        try {
          const items = await listClassroomCourseWork(courseId);
          if (items.length === 0) {
            appendLines([{ kind: 'info', text: `No coursework found for course ${courseId}.` }]);
          } else {
            appendLines([
              { kind: 'success', text: `Coursework (${items.length}) for ${courseId}:` },
              ...items.slice(0, 25).map((w) => ({
                kind: 'info' as const,
                text: `  id=${w.id} · ${w.title} · pts=${w.maxPoints ?? 'ungraded'} · state=${w.state || 'PUBLISHED'}`,
              })),
            ]);
          }
        } catch (err) {
          appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Coursework fetch failed.' }]);
        } finally {
          setBusy(false);
        }
        return;
      }

      if (sub === 'roster') {
        const courseId = (args[1] || '').trim();
        if (!courseId) {
          appendLines([{ kind: 'error', text: 'Usage: classroom roster <courseId>' }]);
          return;
        }
        setBusy(true);
        try {
          const students = await listClassroomStudents(courseId);
          if (students.length === 0) {
            appendLines([{ kind: 'info', text: `No students returned for course ${courseId}.` }]);
          } else {
            appendLines([
              { kind: 'success', text: `Classroom Roster (${students.length}) for ${courseId}:` },
              ...students.slice(0, 40).map((s) => ({
                kind: 'info' as const,
                text: `  ${s.profile?.name?.fullName || s.userId} <${s.profile?.emailAddress || 'hidden'}>`,
              })),
            ]);
          }
        } catch (err) {
          appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Roster fetch failed.' }]);
        } finally {
          setBusy(false);
        }
        return;
      }

      appendLines([{ kind: 'error', text: 'Usage: classroom list | classroom work <courseId> | classroom roster <courseId>' }]);
      return;
    }

    if (cmd === 'calendar') {
      const sub = (args[0] || 'list').toLowerCase();
      if (sub === 'list') {
        setBusy(true);
        try {
          const events = await listGoogleCalendarEvents();
          if (events.length === 0) {
            appendLines([{ kind: 'info', text: 'No upcoming Google Calendar events found.' }]);
          } else {
            appendLines([
              { kind: 'success', text: `Upcoming Google Calendar Events (${events.length}):` },
              ...events.slice(0, 20).map((ev) => ({
                kind: 'info' as const,
                text: `  [${ev.start}] ${ev.summary}${ev.location ? ` @ ${ev.location}` : ''}`,
              })),
            ]);
          }
        } catch (err) {
          appendLines([
            {
              kind: 'error',
              text: `${err instanceof Error ? err.message : 'Calendar list failed.'} (Tip: run "ws connect calendar")`,
            },
          ]);
        } finally {
          setBusy(false);
        }
        return;
      }

      if (sub === 'create') {
        const summary = (args[1] || '').trim();
        const date = (args[2] || '').trim();
        const time = args[3] && /^\d{2}:\d{2}$/.test(args[3]) ? args[3] : undefined;
        const location = (time ? args.slice(4) : args.slice(3)).join(' ').trim() || undefined;
        if (!summary || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
          appendLines([
            { kind: 'error', text: 'Usage: calendar create "<title>" <YYYY-MM-DD> [HH:MM] [location]' },
          ]);
          return;
        }
        setConfirmDialog({
          title: 'Create Google Calendar Event?',
          description: `Add "${summary}" on ${date}${time ? ` at ${time}` : ''}${
            location ? ` (${location})` : ''
          } to your primary Google Calendar?`,
          confirmLabel: 'Create Event',
          variant: 'primary',
          onConfirm: async () => {
            setConfirmDialog(null);
            setBusy(true);
            try {
              const res = await pushEventToGoogleCalendar({ summary, date, time, location });
              appendLines([
                {
                  kind: 'success',
                  text: `Created Calendar event "${summary}" (${date}${time ? ` ${time}` : ''}) · id=${res.id}`,
                },
              ]);
              notify(`Created event "${summary}".`, 'success');
            } catch (err) {
              appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Event create failed.' }]);
            } finally {
              setBusy(false);
            }
          },
        });
        return;
      }

      appendLines([
        { kind: 'error', text: 'Usage: calendar list | calendar create "<title>" <YYYY-MM-DD> [HH:MM] [location]' },
      ]);
      return;
    }

    if (cmd === 'contacts') {
      const sub = (args[0] || 'list').toLowerCase();
      if (sub === 'list') {
        const max = Math.max(1, Math.min(50, Number(args[1]) || 15));
        setBusy(true);
        try {
          const list = await listGoogleContacts(max);
          if (list.length === 0) {
            appendLines([{ kind: 'info', text: 'No Google Contacts returned.' }]);
          } else {
            appendLines([
              { kind: 'success', text: `Google Contacts (${list.length}):` },
              ...list.map((c) => ({
                kind: 'info' as const,
                text: `  ${c.displayName}${c.email ? ` <${c.email}>` : ''}${c.organization ? ` · ${c.organization}` : ''}`,
              })),
            ]);
          }
        } catch (err) {
          appendLines([
            {
              kind: 'error',
              text: `${err instanceof Error ? err.message : 'Contacts list failed.'} (Tip: run "ws connect contacts")`,
            },
          ]);
        } finally {
          setBusy(false);
        }
        return;
      }

      if (sub === 'search') {
        const q = args.slice(1).join(' ').trim();
        if (!q) {
          appendLines([{ kind: 'error', text: 'Usage: contacts search <query>' }]);
          return;
        }
        setBusy(true);
        try {
          const results = await searchGoogleContactsAndDirectory(q);
          if (results.length === 0) {
            appendLines([{ kind: 'info', text: `No contacts or directory matches for "${q}".` }]);
          } else {
            appendLines([
              { kind: 'success', text: `Directory & Contacts Matches (${results.length}):` },
              ...results.map((c) => ({
                kind: 'info' as const,
                text: `  ${c.displayName}${c.email ? ` <${c.email}>` : ''}${c.organization ? ` · ${c.organization}` : ''}`,
              })),
            ]);
          }
        } catch (err) {
          appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Contact search failed.' }]);
        } finally {
          setBusy(false);
        }
        return;
      }

      appendLines([{ kind: 'error', text: 'Usage: contacts list [max] | contacts search <query>' }]);
      return;
    }

    if (cmd === 'meet') {
      const sub = (args[0] || 'create').toLowerCase();
      if (sub === 'create') {
        setConfirmDialog({
          title: 'Create Google Meet Space?',
          description:
            'Create a new Google Meet virtual meeting room under your connected Google account?',
          confirmLabel: 'Create Meet Room',
          variant: 'primary',
          onConfirm: async () => {
            setConfirmDialog(null);
            setBusy(true);
            try {
              const space = await createGoogleMeetSpace({ accessType: 'TRUSTED' });
              appendLines([
                {
                  kind: 'success',
                  text: `Google Meet ready: ${space.meetingUri || space.meetingCode} (access=${space.accessType})`,
                },
              ]);
              notify('Google Meet room created.', 'success');
            } catch (err) {
              appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Meet create failed.' }]);
            } finally {
              setBusy(false);
            }
          },
        });
        return;
      }
      appendLines([{ kind: 'error', text: 'Usage: meet create' }]);
      return;
    }

    if (cmd === 'drive') {
      const sub = (args[0] || 'pick').toLowerCase();
      if (sub === 'pick') {
        setBusy(true);
        try {
          const picked = await openGoogleDrivePicker('all');
          if (!picked) {
            appendLines([{ kind: 'info', text: 'Google Drive Picker cancelled.' }]);
          } else {
            appendLines([
              { kind: 'success', text: `Picked Drive file: ${picked.name} (${picked.mimeType})` },
              { kind: 'info', text: `  id=${picked.id} · url=${picked.url}` },
            ]);
          }
        } catch (err) {
          appendLines([
            {
              kind: 'error',
              text: `${err instanceof Error ? err.message : 'Drive Picker failed.'} (Tip: run "ws connect picker_drive")`,
            },
          ]);
        } finally {
          setBusy(false);
        }
        return;
      }
      appendLines([{ kind: 'error', text: 'Usage: drive pick' }]);
      return;
    }

    if (cmd === 'keep') {
      appendLines([
        { kind: 'warn', text: GOOGLE_KEEP_ENTERPRISE_NOTICE },
      ]);
      return;
    }

    if (cmd === 'releases') {
      const sub = (args[0] || 'list').toLowerCase();
      if (sub === 'list' || sub === 'active') {
        const subset = sub === 'active' ? releases.filter((r) => r.status === 'ACTIVE') : releases;
        appendLines([
          {
            kind: 'info',
            text: `${sub === 'active' ? 'Active' : 'All'} app releases (${subset.length}):`,
            table: {
              title: sub === 'active' ? 'Active App Releases' : 'All App Releases',
              exportName: `edupulse-releases-${sub}-${todayIso()}`,
              headers: ['ID', 'Version', 'Title', 'Status', 'Category', 'Severity', 'Roles'],
              rows: subset.map((r) => [
                r.id,
                r.version,
                r.title,
                r.status,
                r.category,
                r.severity,
                r.targetRoles.join(', '),
              ]),
            },
          },
        ]);
        return;
      }
      if (sub === 'check') {
        setBusy(true);
        try {
          const res = await checkForUpdatesNow({ manual: true });
          const updSnap = getAppUpdateSnapshot();
          appendLines([
            {
              kind: 'success',
              text: `${res.message} · Local v${APP_VERSION} · Pending: ${updSnap.allPendingUpdates.length} · Last check: ${updSnap.lastCheckedAt || 'now'}.`,
            },
          ]);
        } catch (err: unknown) {
          appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Update check failed.' }]);
        } finally {
          setBusy(false);
        }
        return;
      }
      if (sub === 'publish') {
        const payload = args.slice(1).join(' ');
        const [rawTitle, rawSummary] = payload.split('|').map((s) => s.trim());
        if (!rawTitle || !rawSummary) {
          appendLines([{ kind: 'error', text: 'Usage: releases publish <Title> | <Summary>' }]);
          return;
        }
        setConfirmDialog({
          title: 'Publish Live App Release',
          description: `Publish "${rawTitle}" (v${APP_VERSION}) to all EduPulse portals?`,
          confirmLabel: 'Publish Release',
          onConfirm: async () => {
            setBusy(true);
            try {
              const id = await publishAppRelease(user, {
                version: APP_VERSION,
                title: rawTitle.slice(0, 100),
                summary: rawSummary.slice(0, 400),
                notes: [rawSummary.slice(0, 240)],
                category: 'RELEASE_NOTICE',
                severity: 'INFO',
                targetRoles: ['ALL'],
                actionMode: 'RELOAD_APP',
                requiresOnline: false,
              });
              appendLines([{ kind: 'success', text: `Published release "${rawTitle}" (ID: ${id}).` }]);
            } catch (err: unknown) {
              appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Release publish failed.' }]);
            } finally {
              setBusy(false);
              setConfirmDialog(null);
            }
          },
        });
        return;
      }
      if (sub === 'rebroadcast' || sub === 'archive') {
        const id = (args[1] || '').trim();
        if (!id) {
          appendLines([{ kind: 'error', text: `Usage: releases ${sub} <releaseId>` }]);
          return;
        }
        setConfirmDialog({
          title: sub === 'archive' ? 'Archive App Release' : 'Rebroadcast Release',
          description:
            sub === 'archive'
              ? `Archive release ${id} so portals stop prompting for it?`
              : `Re-notify all portals about release ${id}?`,
          confirmLabel: sub === 'archive' ? 'Archive' : 'Rebroadcast',
          variant: sub === 'archive' ? 'danger' : 'primary',
          onConfirm: async () => {
            setBusy(true);
            try {
              if (sub === 'archive') {
                await setAppReleaseStatus(id, 'ARCHIVED');
                appendLines([{ kind: 'success', text: `Archived release ${id}.` }]);
              } else {
                await rebroadcastAppRelease(id);
                appendLines([{ kind: 'success', text: `Rebroadcast triggered for release ${id}.` }]);
              }
            } catch (err: unknown) {
              appendLines([{ kind: 'error', text: err instanceof Error ? err.message : `Release ${sub} failed.` }]);
            } finally {
              setBusy(false);
              setConfirmDialog(null);
            }
          },
        });
        return;
      }
      appendLines([{ kind: 'error', text: 'Usage: releases <list|active|check|publish|rebroadcast|archive>' }]);
      return;
    }

    if (cmd === 'school' && (args[0] || '').toLowerCase() === 'search') {
      const q = args.slice(1).join(' ').trim().toLowerCase();
      const hits = q
        ? schools.filter(
            (s) =>
              s.name.toLowerCase().includes(q) ||
              (s.code || '').toLowerCase().includes(q) ||
              (s.domain || '').toLowerCase().includes(q) ||
              (s.country || '').toLowerCase().includes(q)
          )
        : schools;
      appendLines([
        {
          kind: 'info',
          text: `School search "${q || '*'}" matched ${hits.length} school(s):`,
          table: {
            title: `School Search Results (${q || 'All'})`,
            exportName: `edupulse-school-search-${todayIso()}`,
            headers: ['Code', 'Name', 'Domain', 'Status', 'Country', 'City'],
            rows: hits.map((s) => [s.code || '', s.name, s.domain || '', s.status, s.country || '', s.city || '']),
          },
        },
      ]);
      return;
    }

    if (cmd === 'user' && (args[0] || '').toLowerCase() === 'lookup') {
      const q = args.slice(1).join(' ').trim().toLowerCase();
      if (!q) {
        appendLines([{ kind: 'error', text: 'Usage: user lookup <email|name|school>' }]);
        return;
      }
      const hits = allUsers.filter(
        (u) =>
          (u.email || '').toLowerCase().includes(q) ||
          (u.displayName || '').toLowerCase().includes(q) ||
          (u.schoolName || '').toLowerCase().includes(q) ||
          (u.role || '').toLowerCase().includes(q)
      );
      appendLines([
        {
          kind: 'info',
          text: `User lookup "${q}" matched ${hits.length} account(s):`,
          table: {
            title: `User Lookup (${q})`,
            exportName: `edupulse-user-lookup-${todayIso()}`,
            headers: ['Name', 'Email', 'Role', 'Status', 'School'],
            rows: hits.slice(0, 50).map((u) => [u.displayName, u.email, u.role, u.status, u.schoolName || 'Unassigned']),
          },
        },
      ]);
      return;
    }

    if (cmd === 'roles') {
      const sub = (args[0] || 'summary').toLowerCase();
      if (sub === 'summary') {
        const counts = new Map<string, number>();
        allUsers.forEach((u) => counts.set(u.role, (counts.get(u.role) || 0) + 1));
        appendLines([
          {
            kind: 'info',
            text: `Role distribution across ${allUsers.length} account(s):`,
            table: {
              title: 'Portal Role Summary',
              exportName: `edupulse-roles-summary-${todayIso()}`,
              headers: ['Role', 'Accounts', 'Active', 'Pending/Other'],
              rows: Array.from(counts.entries()).map(([role, total]) => {
                const active = allUsers.filter((u) => u.role === role && u.status === 'ACTIVE').length;
                return [role, total, active, total - active];
              }),
            },
          },
        ]);
        return;
      }
      if (sub === 'audit') {
        const flagged = allUsers.filter(
          (u) => u.status !== 'ACTIVE' || (!u.schoolId && u.role !== 'MANAGER' && u.role !== 'PARENT')
        );
        appendLines([
          {
            kind: flagged.length > 0 ? 'warn' : 'success',
            text: flagged.length > 0
              ? `Role audit flagged ${flagged.length} account(s) requiring attention.`
              : 'Role audit clean — all scoped accounts are active and assigned.',
            table: {
              title: 'Role & Account Hygiene Audit',
              exportName: `edupulse-roles-audit-${todayIso()}`,
              headers: ['Name', 'Email', 'Role', 'Status', 'Issue'],
              rows: flagged.slice(0, 50).map((u) => [
                u.displayName,
                u.email,
                u.role,
                u.status,
                u.status !== 'ACTIVE' ? `Status ${u.status}` : 'Missing school assignment',
              ]),
            },
          },
        ]);
        return;
      }
      appendLines([{ kind: 'error', text: 'Usage: roles <summary|audit>' }]);
      return;
    }

    if (cmd === 'sync') {
      const sub = (args[0] || 'status').toLowerCase();
      if (sub === 'status') {
        const st = getOfflineEngineState();
        const online = typeof navigator !== 'undefined' ? navigator.onLine : true;
        appendLines([
          {
            kind: 'info',
            text: `Offline Sync · Online: ${online ? 'YES' : 'NO'} · Outbox: ${st.outboxCount} · Syncing: ${st.syncing ? 'YES' : 'NO'} · Low-Bandwidth: ${st.lowBandwidthMode ? 'ON' : 'OFF'} · Last Snapshot: ${st.lastSnapshotAt || 'never'}.`,
          },
        ]);
        return;
      }
      if (sub === 'snapshot') {
        setBusy(true);
        try {
          const items = await refreshOutboxFromDb();
          appendLines([
            {
              kind: 'info',
              text: `Queued offline mutations: ${items.length}.`,
              table: {
                title: 'Offline Outbox Queue',
                exportName: `edupulse-outbox-${todayIso()}`,
                headers: ['ID', 'Type', 'Label', 'Attempts', 'CreatedAt'],
                rows: items.map((i) => [i.id, i.type, i.label, i.attempts, String(i.createdAt || '')]),
              },
            },
          ]);
        } catch (err: unknown) {
          appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Unable to inspect outbox.' }]);
        } finally {
          setBusy(false);
        }
        return;
      }
      if (sub === 'flush') {
        setConfirmDialog({
          title: 'Flush Offline Outbox',
          description: 'Attempt to replay all queued offline mutations to Firestore right now?',
          confirmLabel: 'Flush Now',
          onConfirm: async () => {
            setBusy(true);
            try {
              const res = await flushOfflineOutbox(user);
              appendLines([{ kind: 'success', text: `Outbox flush completed · Flushed: ${res.flushed} · Failed: ${res.failed}.` }]);
            } catch (err: unknown) {
              appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Flush failed.' }]);
            } finally {
              setBusy(false);
              setConfirmDialog(null);
            }
          },
        });
        return;
      }
      appendLines([{ kind: 'error', text: 'Usage: sync <status|snapshot|flush>' }]);
      return;
    }

    if (cmd === 'diag') {
      const sub = (args[0] || 'all').toLowerCase();
      const listeners = getListenerHealthRecords();
      if (sub === 'errors') {
        const errs = listeners.filter((l) => Boolean(l.lastError));
        appendLines([
          {
            kind: errs.length > 0 ? 'warn' : 'success',
            text: errs.length > 0 ? `${errs.length} listener(s) reported errors.` : 'Zero listener errors recorded.',
            table: {
              title: 'Firestore Listener Errors',
              exportName: `edupulse-listener-errors-${todayIso()}`,
              headers: ['Collection', 'Status', 'LastError'],
              rows: errs.map((l) => [l.collection, l.status, l.lastError || '']),
            },
          },
        ]);
        return;
      }
      const off = getOfflineEngineState();
      const upd = getAppUpdateSnapshot();
      const dbInfo = getFirestoreRuntimeInfo();
      appendLines([
        {
          kind: 'info',
          text: 'Combined runtime diagnostics snapshot:',
          table: {
            title: 'EduPulse System Diagnostics',
            exportName: `edupulse-diagnostics-${todayIso()}`,
            headers: ['Subsystem', 'State', 'Details'],
            rows: [
              ['App Version', `v${APP_VERSION}`, `Pending updates: ${upd.allPendingUpdates.length}`],
              ['Firestore DB', dbInfo.databaseId, `Transport: ${dbInfo.transportMode}`],
              ['Listeners', `${listeners.length} active`, `${listeners.filter((l) => Boolean(l.lastError)).length} with errors`],
              ['Offline Engine', (typeof navigator !== 'undefined' && !navigator.onLine) ? 'Offline' : 'Online', `Outbox: ${off.outboxCount}`],
              ['Workspace OAuth', wsDiag.hasToken ? 'Connected' : 'Disconnected', `${wsDiag.grantedScopes.length} scopes`],
              ['App Releases', `${releases.length} total`, `${releases.filter((r) => r.status === 'ACTIVE').length} active`],
            ],
          },
        },
      ]);
      return;
    }

    if (cmd === 'notes' && (args[0] || 'summary').toLowerCase() === 'summary') {
      setBusy(true);
      try {
        const snap = await getCountFromServer(
          query(collection(db, 'privateNotes'), where('ownerId', '==', user.uid))
        );
        appendLines([{ kind: 'success', text: `Your private cloud-synced notes count: ${snap.data().count}.` }]);
      } catch (err: unknown) {
        appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Unable to count private notes.' }]);
      } finally {
        setBusy(false);
      }
      return;
    }

    if (cmd === 'announce') {
      const payload = args.join(' ');
      const [rawTitle, rawMessage] = payload.split('|').map((s) => s.trim());
      if (!rawTitle || !rawMessage) {
        appendLines([{ kind: 'error', text: 'Usage: announce <Title> | <Message>' }]);
        return;
      }
      setConfirmDialog({
        title: 'Broadcast Campus Announcement',
        description: `Post announcement "${rawTitle}" using your Manager account?`,
        confirmLabel: 'Post Announcement',
        onConfirm: async () => {
          setBusy(true);
          try {
            await createRecord('announcements', {
              title: rawTitle.slice(0, 140),
              message: rawMessage.slice(0, 1500),
              audience: 'everyone',
              priority: 'Normal',
              authorId: user.uid,
              authorName: user.displayName,
            });
            appendLines([{ kind: 'success', text: `Announcement "${rawTitle}" posted.` }]);
          } catch (err: unknown) {
            appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Announcement post failed.' }]);
          } finally {
            setBusy(false);
            setConfirmDialog(null);
          }
        },
      });
      return;
    }

    if (cmd === 'maint') {
      const sub = (args[0] || 'check').toLowerCase();
      if (sub === 'check') {
        const openTickets = supportTickets.filter((t) => t.status !== 'RESOLVED').length;
        const pendingRoles = roleUpgradeRequests.filter((r) => r.status === 'PENDING').length;
        const overdueFees = feeInvoices.filter((f) => f.status === 'OVERDUE').length;
        const listenerErrs = getListenerHealthRecords().filter((l) => Boolean(l.lastError)).length;
        const outboxCount = getOfflineEngineState().outboxCount;
        appendLines([
          {
            kind: 'info',
            text: 'Operational maintenance checklist:',
            table: {
              title: 'Maintenance Sweep',
              exportName: `edupulse-maint-check-${todayIso()}`,
              headers: ['Check', 'Count', 'Status'],
              rows: [
                ['Pending Role Requests', pendingRoles, pendingRoles > 0 ? 'REVIEW' : 'CLEAR'],
                ['Open Support Tickets', openTickets, openTickets > 0 ? 'ACTION' : 'CLEAR'],
                ['Overdue Fee Invoices', overdueFees, overdueFees > 0 ? 'FOLLOW_UP' : 'CLEAR'],
                ['Listener Errors', listenerErrs, listenerErrs > 0 ? 'ATTENTION' : 'HEALTHY'],
                ['Offline Outbox Items', outboxCount, outboxCount > 0 ? 'QUEUED' : 'SYNCED'],
                ['Active App Releases', releases.filter((r) => r.status === 'ACTIVE').length, 'LIVE'],
              ],
            },
          },
        ]);
        return;
      }
      if (sub === 'stage-update') {
        setBusy(true);
        try {
          const res = await checkForUpdatesNow({ manual: true });
          const updSnap = getAppUpdateSnapshot();
          appendLines([{ kind: 'success', text: `${res.message} · Pending: ${updSnap.allPendingUpdates.length}.` }]);
        } catch (err: unknown) {
          appendLines([{ kind: 'error', text: err instanceof Error ? err.message : 'Staging check failed.' }]);
        } finally {
          setBusy(false);
        }
        return;
      }
      if (sub === 'clear-logs') {
        setConfirmDialog({
          title: 'Clear Client Caches & Terminal Buffer',
          description: 'Purge local client performance caches and reset the terminal output buffer?',
          confirmLabel: 'Clear Now',
          variant: 'danger',
          onConfirm: () => {
            clearAllClientPerformanceCaches();
            setLines([]);
            setConfirmDialog(null);
            notify('Client caches and terminal buffer cleared.', 'info');
          },
        });
        return;
      }
      appendLines([{ kind: 'error', text: 'Usage: maint <check|stage-update|clear-logs>' }]);
      return;
    }

    appendLines([
      {
        kind: 'error',
        text: `Unknown command "${cmd}". Type 'help' to see allowlisted Manager Portal & Google Workspace command suites.`,
      },
    ]);
  };

  const handleCopyLog = async () => {
    const text = lines.map((l) => `[${l.ts}] ${l.text}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      notify('Manager Terminal output copied to clipboard.', 'success');
    } catch {
      notify('Unable to copy terminal output.', 'error');
    }
  };

  const handleExportLog = () => {
    const text = lines.map((l) => `[${l.ts}] (${l.kind.toUpperCase()}) ${l.text}`).join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `edupulse-manager-terminal-${todayIso()}.log`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    notify('Downloaded terminal session log.', 'success');
  };

  return (
    <div className="space-y-5">
      <TabHeroBanner
        scene="audit_governance"
        portalRole="MANAGER"
        eyebrow="Manager Portal · Allowlisted Operations Console"
        title="Manager Terminal"
        subtitle="Scriptable command suite for Integrated Schools provisioning, admin domain locking, RWF subscription updates, API/Webhook/ERP diagnostics, and live Firestore health."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 whitespace-nowrap shrink-0 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-200"
            >
              <Command className="h-3.5 w-3.5" />
              <span>Palette (Ctrl+K)</span>
            </button>
            <button
              type="button"
              onClick={() => setSidePanelOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {sidePanelOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
              <span>{sidePanelOpen ? 'Hide Tools' : 'Show Tools'}</span>
            </button>
            <button
              type="button"
              onClick={handleCopyLog}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Copy Output</span>
            </button>
            <button
              type="button"
              onClick={handleExportLog}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export Log</span>
            </button>
            <button
              type="button"
              onClick={() => setLines([])}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 whitespace-nowrap shrink-0 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          </div>
        }
      />

      {/* Quick Command Bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900">
        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0">
          <ShieldCheck className={`h-3.5 w-3.5 ${palette.primaryText}`} />
          <span>Quick Commands:</span>
        </span>
        {QUICK_COMMANDS.map((item) => (
          <button
            key={item.cmd}
            type="button"
            disabled={busy}
            onClick={() => {
              void runCommand(item.cmd);
              inputRef.current?.focus();
            }}
            className="rounded-md border border-indigo-200 bg-indigo-50/70 px-2.5 py-1 font-mono text-[11px] font-semibold text-indigo-800 transition hover:bg-indigo-100 disabled:opacity-50 whitespace-nowrap shrink-0 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-200 dark:hover:bg-indigo-950/80"
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Console + Quick-Action / Macro Side Panel */}
      <div className={`grid gap-4 ${sidePanelOpen ? 'xl:grid-cols-12' : ''}`}>
        <div className={`overflow-hidden rounded-xl border border-slate-800 bg-slate-950 text-slate-100 ${sidePanelOpen ? 'xl:col-span-8' : ''}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/90 px-4 py-2.5 font-mono text-[11px] text-slate-400">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Terminal className="h-3.5 w-3.5 shrink-0 text-indigo-400" />
              <span className="whitespace-nowrap font-semibold text-slate-200">edupulse-manager-console</span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{user.email}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span
                className={`whitespace-nowrap text-[10px] ${
                  wsDiag.hasToken ? 'text-sky-400' : 'text-amber-400'
                }`}
              >
                {wsDiag.hasToken
                  ? `WORKSPACE: ${wsDiag.grantedScopes.length} SCOPES`
                  : 'WORKSPACE: DISCONNECTED'}
              </span>
              <span className="whitespace-nowrap text-[10px] text-emerald-400">
                {busy ? 'EXECUTING...' : 'READY · ALLOWLISTED'}
              </span>
            </div>
          </div>

          <div
            ref={scrollRef}
            onClick={() => inputRef.current?.focus()}
            className="h-[460px] space-y-2 overflow-y-auto p-4 font-mono text-xs leading-relaxed"
          >
            {lines.length === 0 ? (
              <div className="text-slate-500">Buffer cleared. Type &apos;help&apos; or press Ctrl+K to browse command suites.</div>
            ) : (
              lines.map((line) => (
                <div key={line.id} className="space-y-1">
                  <div className="flex items-start gap-2.5 break-all">
                    <span className="shrink-0 select-none text-[10px] text-slate-600 tabular-nums">{line.ts}</span>
                    <span
                      className={
                        line.kind === 'cmd'
                          ? 'font-bold text-indigo-300'
                          : line.kind === 'success'
                          ? 'text-emerald-300'
                          : line.kind === 'warn'
                          ? 'text-amber-300'
                          : line.kind === 'error'
                          ? 'text-rose-400'
                          : 'text-slate-200'
                      }
                    >
                      {line.text}
                    </span>
                  </div>
                  {line.table && <TerminalDataTable table={line.table} notify={notify} />}
                </div>
              ))
            )}
          </div>

          {inlineSuggestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-800/80 bg-slate-900/70 px-4 py-1.5 font-mono text-[10px]">
              <span className="text-slate-500">Matches:</span>
              {inlineSuggestions.map((item) => (
                <button
                  key={item.cmd}
                  type="button"
                  onClick={() => {
                    setCommandInput(item.cmd);
                    inputRef.current?.focus();
                  }}
                  className="rounded border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-indigo-300 hover:bg-slate-700"
                >
                  {item.cmd}
                </button>
              ))}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) void runCommand(commandInput);
            }}
            className="flex items-center gap-2 border-t border-slate-800 bg-slate-900 px-4 py-3 font-mono text-xs"
          >
            <span className="shrink-0 font-bold text-indigo-400">{`manager@edupulse:${cwd}$`}</span>
            <input
              ref={inputRef}
              type="text"
              value={commandInput}
              onChange={(e) => setCommandInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  if (history.length === 0) return;
                  const nextIdx = historyIdx === -1 ? history.length - 1 : Math.max(0, historyIdx - 1);
                  setHistoryIdx(nextIdx);
                  setCommandInput(history[nextIdx]);
                } else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  if (historyIdx === -1) return;
                  if (historyIdx >= history.length - 1) {
                    setHistoryIdx(-1);
                    setCommandInput('');
                  } else {
                    const nextIdx = historyIdx + 1;
                    setHistoryIdx(nextIdx);
                    setCommandInput(history[nextIdx]);
                  }
                } else if (e.key === 'Tab') {
                  const draft = commandInput.trim();
                  if (!draft) return;
                  const draftLower = draft.toLowerCase();
                  const match = KNOWN_COMMANDS.find((c) => c.startsWith(draftLower));
                  if (match) {
                    e.preventDefault();
                    setCommandInput(match);
                    return;
                  }
                  const tokens = draft.split(/\s+/);
                  const lastTok = tokens[tokens.length - 1] || '';
                  const parentAbs = normalizeVfsPath(cwd, lastTok.includes('/') ? lastTok.slice(0, lastTok.lastIndexOf('/') + 1) : '.');
                  const parentNode = getVfsNode(vfsRoot, parentAbs);
                  if (parentNode && parentNode.type === 'dir' && parentNode.children) {
                    const leafPrefix = lastTok.includes('/') ? lastTok.slice(lastTok.lastIndexOf('/') + 1) : lastTok;
                    const hit = Object.keys(parentNode.children).find((name) =>
                      name.toLowerCase().startsWith(leafPrefix.toLowerCase())
                    );
                    if (hit) {
                      e.preventDefault();
                      const completed = lastTok.includes('/') ? `${lastTok.slice(0, lastTok.lastIndexOf('/') + 1)}${hit}` : hit;
                      tokens[tokens.length - 1] = completed;
                      setCommandInput(tokens.join(' '));
                    }
                  }
                }
              }}
              placeholder="Try: releases list, roles summary, diag, maint check, or press Ctrl+K..."
              className="min-w-0 flex-1 bg-transparent text-slate-100 placeholder-slate-500 outline-none"
            />
            <button
              type="submit"
              disabled={busy || !commandInput.trim()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 font-sans text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-40 whitespace-nowrap"
            >
              <Play className="h-3 w-3" />
              <span>Run</span>
            </button>
          </form>
        </div>

        {sidePanelOpen && (
          <div className="xl:col-span-4">
            <TerminalSidePanel
              busy={busy}
              macros={macros}
              onRunCommand={(cmd) => {
                void runCommand(cmd);
                inputRef.current?.focus();
              }}
              onFillCommand={(cmd) => {
                setCommandInput(cmd);
                inputRef.current?.focus();
              }}
              onRunMacro={(macro) => {
                void (async () => {
                  appendLines([{ kind: 'info', text: `Running macro "${macro.name}" (${macro.commands.length} steps)...` }]);
                  for (const step of macro.commands) {
                    await runCommand(step);
                  }
                  appendLines([{ kind: 'success', text: `Completed macro "${macro.name}".` }]);
                })();
              }}
              onSaveMacro={(name, commandsText) => {
                const steps = commandsText
                  .split('\n')
                  .map((l) => l.trim())
                  .filter(Boolean);
                if (!steps.length) return;
                const next: TerminalMacro[] = [
                  ...macros,
                  { id: `macro_${Date.now()}`, name: name.trim().slice(0, 60), commands: steps.slice(0, 12) },
                ];
                setMacros(next);
                saveMacros(next);
                notify(`Saved macro "${name.trim()}".`, 'success');
              }}
              onDeleteMacro={(id) => {
                const next = macros.filter((m) => m.id !== id);
                setMacros(next);
                saveMacros(next);
                notify('Macro deleted.', 'info');
              }}
            />
          </div>
        )}
      </div>

      <TerminalCommandPalette
        open={paletteOpen}
        history={history}
        onClose={() => setPaletteOpen(false)}
        onSelect={(cmd, runNow) => {
          if (runNow) {
            void runCommand(cmd);
          } else {
            setCommandInput(cmd);
          }
          inputRef.current?.focus();
        }}
      />

      <ConfirmModal
        dialog={confirmDialog}
        busy={busy}
        onClose={() => setConfirmDialog(null)}
      />
    </div>
  );
};
