import {
  AuditLogEntry,
  CampusSupportTicket,
  ErpConnectorRecord,
  ExternalApiKeyRecord,
  FeeInvoice,
  PartnerLicenseRecord,
  RoleUpgradeRequest,
  School,
  SchoolClass,
  SchoolPilotLead,
  TrustedItMarker,
  UserProfile,
  WebhookEndpointRecord,
} from '../types/academic';
import type { WorkspaceSyncDiagnosticsState } from './firebase';
import {
  FIRESTORE_DATABASE_ID,
  FIRESTORE_TRANSPORT_MODE,
  GOOGLE_KEEP_ENTERPRISE_NOTICE,
  getFirestoreRuntimeInfo,
} from './firebase';
import { todayIso } from './holidays';
import firebaseConfig from '../../firebase-applet-config.json';

export interface VfsNode {
  name: string;
  type: 'dir' | 'file';
  mode: string;
  owner: string;
  size?: number;
  content?: string;
  children?: Record<string, VfsNode>;
}

export interface VfsBuildInput {
  user: UserProfile;
  allUsers: UserProfile[];
  trustedIts: TrustedItMarker[];
  schools: School[];
  auditLogs: AuditLogEntry[];
  roleUpgradeRequests: RoleUpgradeRequest[];
  supportTickets: CampusSupportTicket[];
  pilotLeads: SchoolPilotLead[];
  classes: SchoolClass[];
  feeInvoices: FeeInvoice[];
  partnerLicenses: PartnerLicenseRecord[];
  apiKeys: ExternalApiKeyRecord[];
  webhookEndpoints: WebhookEndpointRecord[];
  erpConnectors: ErpConnectorRecord[];
  wsDiag: WorkspaceSyncDiagnosticsState;
  governance: Record<string, unknown> | null;
  appVersion: string;
  uptimeSeconds: number;
}

export const PORTAL_CODE_DIRECTORY: Array<{
  code: string;
  role: string;
  route: string;
  clearance: string;
  description: string;
}> = [
  { code: 'EDU-MGR-01', role: 'MANAGER', route: 'terminal', clearance: 'ROOT/EDU', description: 'Manager Operations Terminal & Governance Console' },
  { code: 'EDU-MGR-02', role: 'MANAGER', route: 'integrated_schools', clearance: 'ROOT/EDU', description: 'Integrated Partner Schools & Domain Locks' },
  { code: 'EDU-MGR-03', role: 'MANAGER', route: 'business_hub', clearance: 'ROOT/EDU', description: 'Business Hub, Licensing, API Keys & ERP Connectors' },
  { code: 'EDU-MGR-04', role: 'MANAGER', route: 'trust_center', clearance: 'ROOT/EDU', description: 'Trust Center, Privacy Compliance & OAuth Readiness' },
  { code: 'EDU-MGR-05', role: 'MANAGER', route: 'cloud_sync', clearance: 'ROOT/EDU', description: 'Cloud Sync Hub — Firebase Health, Google Admin Console & Keep Status' },
  { code: 'EDU-ADM-01', role: 'ADMINISTRATOR', route: 'overview', clearance: 'ADMIN', description: 'Campus Administrator Overview & Analytics' },
  { code: 'EDU-ADM-02', role: 'ADMINISTRATOR', route: 'users', clearance: 'ADMIN', description: 'Campus User Accounts, Staff & Role Approvals' },
  { code: 'EDU-TCH-01', role: 'TEACHER', route: 'academics', clearance: 'STAFF', description: 'Classes, Assignments, Gradebooks & Attendance' },
  { code: 'EDU-STD-01', role: 'STUDENT', route: 'overview', clearance: 'MEMBER', description: 'Student Portal, Study Plans, Notes & Library' },
  { code: 'EDU-PRT-01', role: 'PARENT', route: 'overview', clearance: 'GUARDIAN', description: 'Parent Home Account Portal & Progress Views' },
  { code: 'EDU-GLB-01', role: 'ALL', route: 'global_schools', clearance: 'PUBLIC', description: 'Global Schools Explorer & Google Maps Campus Picker' },
  { code: 'EDU-SET-01', role: 'ALL', route: 'settings', clearance: 'USER', description: 'Portal Settings, Accessibility & Preferences' },
  { code: 'EDU-PRF-01', role: 'ALL', route: 'profile', clearance: 'USER', description: 'Identity Profile, Real Account Photo & Live Sync Cards' },
];

export const SYSTEM_MAN_PAGES: Record<string, string[]> = {
  edu: [
    'EDU(8) — EduPulse Elevated Privilege Wrapper (replaces sudo)',
    'USAGE: edu <command> [args...]',
    'EXAMPLES:',
    '  edu whoami                     Verify elevated EduPulse root clearance',
    '  edu settings set <k> <v>       Update system governance setting (confirmed)',
    '  edu codes rotate <schoolCode>  Rotate or regenerate a school join code',
    '  edu school create "<n>" <code> Provision a new integrated partner school',
    '  edu export-docs [all|json|csv|md]  Export ALL accessible docs into a ZIP bundle',
    '  edu cache clear                Purge cached user profile & tenant discovery hints',
    '  edu lock-admin <email> <code>  Domain-lock a campus administrator',
    '  edu chmod <perms> <path>       Inspect/simulate mode change on virtual node',
  ],
  ls: ['LS(1) — List virtual directory contents', 'USAGE: ls [-la] [path]'],
  cd: ['CD(1) — Change current virtual directory', 'USAGE: cd [path|~|..|-]'],
  cat: ['CAT(1) — Print file contents from virtual filesystem', 'USAGE: cat <file>'],
  grep: ['GREP(1) — Filter lines matching a pattern', 'USAGE: grep [-i] <pattern> <file>  OR  <cmd> | grep [-i] <pattern>'],
  find: ['FIND(1) — Recursively search virtual filesystem names', 'USAGE: find [path] [pattern]'],
  tree: ['TREE(1) — Render recursive directory tree', 'USAGE: tree [path]'],
  export: [
    'EXPORT(1) — Export EduPulse records and full document archives',
    'USAGE:',
    '  export all [json|csv|md]        Download ZIP containing ALL readable documents',
    '  export schools|users|licenses|audit|invoices  Download single CSV report',
  ],
  settings: [
    'SETTINGS(1) — Inspect or update live system governance settings',
    'USAGE: settings list | settings get <key> | edu settings set <key> <value>',
  ],
  codes: [
    'CODES(1) — View EduPulse portal codes & integrated school codes',
    'USAGE: codes list | codes portal | codes school [code] | edu codes set-code <old> <new>',
  ],
  app: [
    'APP(1) — Inspect EduPulse app metadata, routes, and version',
    'USAGE: app info | app version | app routes | app status',
  ],
  sys: [
    'SYS(1) — Inspect system telemetry, Firestore health, and environment',
    'USAGE: sys status | sys health | sys env | sys uptime | sys memory | sys storage | sys perf',
  ],
  db: [
    'DB(1) — Inspect named Firestore database, transport mode, and live counts',
    'USAGE: db | db status | db counts | db probe',
    'INFO:  Shows active databaseId, transport mode (auto-detect-long-polling), cache mode, and latency.',
  ],
  perf: [
    'PERF(1) — Client runtime, listener staging, heap memory & cache diagnostics',
    'USAGE: perf',
    'INFO:  Reports browser online state, active/error Firestore listeners, transport, and cache keys.',
  ],
  cache: [
    'CACHE(1) — Inspect or clear EduPulse client performance caches',
    'USAGE: cache status | cache clear | edu cache clear',
    'NOTE:  Clears cached user profile & Microsoft tenant discovery hints (never signs you out).',
  ],
  maps: [
    'MAPS(1) — Global Schools Map layers, region jumps & runtime fallback',
    'DEFAULTS: center=(18, 12) zoom=2 minZoom=2 (full world view)',
    'LAYERS:   roadmap | satellite | hybrid | terrain',
    'REGIONS:  World | Africa | Europe | Americas | Asia-Pacific | Middle East',
    'SPEC:     cat /system/maps.json',
    'NOTE:     Interactive school list fallback triggers only on real key/quota errors.',
  ],
  cloud: [
    'CLOUD(1) — Firebase, Google Admin Console & Google Keep Sync Hub',
    'OPEN:     Cloud Sync tab in Manager Portal (/cloud_sync)',
    'SPECS:    cat /system/firebase.json | cat /system/admin-console.json',
    'FIREBASE: Live connectivity probe + quota-efficient getCountFromServer counts',
    'ADMIN:    Directory/People readiness + admin.google.com deep links',
    'KEEP:     Enterprise domain-wide delegation only — use Private Notes Pad',
  ],
};

function makeFile(name: string, content: string, mode = '-rw-r--r--', owner = 'manager'): VfsNode {
  return {
    name,
    type: 'file',
    mode,
    owner,
    size: content.length,
    content,
  };
}

function makeDir(name: string, children: VfsNode[], mode = 'drwxr-xr-x', owner = 'edu'): VfsNode {
  const map: Record<string, VfsNode> = {};
  children.forEach((c) => {
    map[c.name] = c;
  });
  return {
    name,
    type: 'dir',
    mode,
    owner,
    children: map,
  };
}

export function buildTerminalVfs(input: VfsBuildInput): VfsNode {
  const {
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
    appVersion,
    uptimeSeconds,
  } = input;
  const fsInfo = getFirestoreRuntimeInfo();

  const appInfoJson = JSON.stringify(
    {
      name: 'EduPulse Inter-School Ecosystem',
      version: appVersion,
      platform: 'Web SPA + Express API (Port 3000)',
      privilegeWrapper: 'edu',
      database: 'Firebase Firestore',
      workspaceScopesGranted: wsDiag.grantedScopes.length,
      schools: schools.length,
      users: allUsers.length,
      generatedAt: new Date().toISOString(),
    },
    null,
    2
  );

  const portalCodesCsv = [
    'code,role,route,clearance,description',
    ...PORTAL_CODE_DIRECTORY.map(
      (p) => `${p.code},${p.role},${p.route},${p.clearance},"${p.description}"`
    ),
  ].join('\n');

  const schoolCodesCsv = [
    'schoolId,code,name,domain,status,whiteLabel,policyMode',
    ...schools.map(
      (s) =>
        `${s.id},${s.code},"${(s.name || '').replace(/"/g, '""')}",${s.domain || ''},${s.status},${
          s.whiteLabelEnabled ? 'ON' : 'OFF'
        },${s.policyMode || 'ORG_WORKSPACE_TIERED'}`
    ),
  ].join('\n');

  const usersSummaryCsv = [
    'uid,email,displayName,role,status,schoolId,authProvider',
    ...allUsers.map(
      (u) =>
        `${u.uid},${u.email},"${(u.displayName || '').replace(/"/g, '""')}",${u.role},${u.status},${
          u.schoolId || ''
        },${u.authProvider || ''}`
    ),
  ].join('\n');

  const licensesCsv = [
    'schoolId,tier,status,billingCycle,currency',
    ...partnerLicenses.map(
      (l) => `${l.schoolId},${l.tier},${l.status},${l.billingCycle || 'ANNUAL'},${l.currency || 'RWF'}`
    ),
  ].join('\n');

  const invoicesCsv = [
    'id,schoolId,studentName,status,currency,amountDue,amountPaid',
    ...feeInvoices.map(
      (f) =>
        `${f.id},${f.schoolId || ''},"${String(f.studentName || '').replace(/"/g, '""')}",${f.status},${
          f.currency || 'RWF'
        },${f.amountDue || 0},${f.amountPaid || 0}`
    ),
  ].join('\n');

  const schoolFiles = schools.slice(0, 60).map((s) =>
    makeFile(
      `${(s.code || s.id).replace(/[^a-zA-Z0-9_-]/g, '_')}.json`,
      JSON.stringify(
        {
          id: s.id,
          code: s.code,
          name: s.name,
          domain: s.domain,
          status: s.status,
          country: s.country,
          policyMode: s.policyMode,
          whiteLabelEnabled: s.whiteLabelEnabled,
          allowWorkspaceSync: s.allowWorkspaceSync,
          allowCrossSchoolSharing: s.allowCrossSchoolSharing,
        },
        null,
        2
      )
    )
  );

  const recentAuditLines = auditLogs
    .slice(0, 80)
    .map((a) => `[${String(a.createdAt || '')}] ${a.action} target=${a.targetCollection || ''}/${a.targetId || ''} actor=${a.actorName || a.actorId || ''}`)
    .join('\n');

  const navRoutes = [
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

  return makeDir('/', [
    makeDir('app', [
      makeFile('info.json', appInfoJson),
      makeFile('version.txt', `edupulse v${appVersion} (edu-shell 3.0)\n`),
      makeFile('routes.txt', navRoutes.map((r, i) => `${i + 1}. /${r}`).join('\n')),
      makeFile(
        'README.md',
        `# EduPulse App Directory\n\nUse \`edu\` instead of \`sudo\` for elevated actions.\nRun \`export all\` to download every accessible document in JSON, CSV, and Markdown ZIP format.\n`
      ),
    ]),
    makeDir('system', [
      makeFile(
        'uname.txt',
        `EduPulseOS ${appVersion} web-x86_64 EduPulse-Runtime/Vite+Express (${todayIso()})\n`
      ),
      makeFile('uptime.txt', `up ${Math.floor(uptimeSeconds / 60)}m ${uptimeSeconds % 60}s\n`),
      makeFile(
        'env.conf',
        [
          `USER=${user.email}`,
          `ROLE=${user.role}`,
          `SHELL=/bin/edush`,
          `PRIVILEGE_CMD=edu`,
          `PWD=/`,
          `APP_VERSION=${appVersion}`,
          `NODE_ENV=runtime`,
          `FIRESTORE_PROJECT_ID=${firebaseConfig.projectId}`,
          `FIRESTORE_DATABASE_ID=${FIRESTORE_DATABASE_ID}`,
          `FIRESTORE_TRANSPORT=${FIRESTORE_TRANSPORT_MODE}`,
          `FIRESTORE_CACHE_MODE=${fsInfo.cacheMode}`,
          `WORKSPACE_CONNECTED=${wsDiag.hasToken ? 'true' : 'false'}`,
          `WORKSPACE_SCOPE_COUNT=${wsDiag.grantedScopes.length}`,
          `TRUSTED_ITS=${trustedIts.length}`,
          `SCHOOLS_COUNT=${schools.length}`,
        ].join('\n')
      ),
      makeFile(
        'ps.txt',
        [
          'PID  USER     STATE   CMD',
          '1    edu      RUN     edupulse-portal-shell',
          '12   edu      RUN     firestore-realtime-sync',
          `24   edu      ${wsDiag.hasToken ? 'RUN ' : 'IDLE'}    workspace-oauth-bridge (${wsDiag.grantedScopes.length} scopes)`,
          '38   edu      RUN     global-schools-maps-explorer',
          '49   edu      RUN     export-zip-engine',
          '61   manager  RUN     edush-interactive-terminal',
        ].join('\n')
      ),
      makeFile(
        'df.txt',
        [
          'FILESYSTEM        RECORDS   CAPACITY   MOUNT',
          `/schools          ${String(schools.length).padEnd(9)} cloud      /schools`,
          `/users            ${String(allUsers.length).padEnd(9)} cloud      /users`,
          `/classes          ${String(classes.length).padEnd(9)} cloud      /academics`,
          `/invoices         ${String(feeInvoices.length).padEnd(9)} cloud      /billing`,
          `/audit            ${String(auditLogs.length).padEnd(9)} cloud      /audit`,
          `/tickets          ${String(supportTickets.length).padEnd(9)} cloud      /tickets`,
        ].join('\n')
      ),
      makeFile(
        'status.json',
        JSON.stringify(
          {
            role: user.role,
            status: user.status,
            schools: schools.length,
            users: allUsers.length,
            pendingRoleRequests: roleUpgradeRequests.filter((r) => r.status === 'PENDING').length,
            openTickets: supportTickets.filter((t) => t.status !== 'RESOLVED').length,
            apiKeysActive: apiKeys.filter((k) => k.status === 'ACTIVE').length,
            webhooks: webhookEndpoints.length,
            erpConnectors: erpConnectors.length,
            firestoreDatabaseId: FIRESTORE_DATABASE_ID,
            transportMode: FIRESTORE_TRANSPORT_MODE,
            cacheMode: fsInfo.cacheMode,
            lastProbeOk: fsInfo.lastProbeOk,
            lastProbeLatencyMs: fsInfo.lastProbeLatencyMs,
            videoPreviewerMode: 'lazy-poster-shared-v2',
          },
          null,
          2
        )
      ),
      makeFile(
        'maps.json',
        JSON.stringify(
          {
            provider: 'Google Maps Platform',
            defaultView: 'Global World View',
            defaultCenter: { lat: 18, lng: 12 },
            defaultZoom: 2,
            minZoom: 2,
            layers: ['roadmap', 'satellite', 'hybrid', 'terrain'],
            regionPresets: [
              { name: 'World', lat: 18, lng: 12, zoom: 2 },
              { name: 'Africa', lat: 2, lng: 20, zoom: 3 },
              { name: 'Europe', lat: 50, lng: 10, zoom: 4 },
              { name: 'Americas', lat: 15, lng: -75, zoom: 3 },
              { name: 'Asia-Pacific', lat: 20, lng: 112, zoom: 3 },
              { name: 'Middle East', lat: 25, lng: 45, zoom: 4 },
            ],
            controls: {
              streetView: true,
              fullscreen: true,
              expandToggle: true,
              layerSwitcher: true,
            },
            fallbackBehavior: 'Interactive school list shown only when key is missing or Google Maps emits a genuine key/quota error.',
            autoScanOnLoad: false,
          },
          null,
          2
        )
      ),
      makeFile(
        'firebase.json',
        JSON.stringify(
          {
            projectId: fsInfo.projectId,
            firestoreDatabaseId: fsInfo.databaseId,
            configHasExplicitDbId: fsInfo.configHasExplicitDbId,
            authDomain: firebaseConfig.authDomain,
            transportMode: fsInfo.transportMode,
            cacheMode: fsInfo.cacheMode,
            lastProbeOk: fsInfo.lastProbeOk,
            lastProbeLatencyMs: fsInfo.lastProbeLatencyMs,
            lastProbeAt: fsInfo.lastProbeAt,
            lastProbeError: fsInfo.lastProbeError,
            countStrategy: 'getCountFromServer (quota-efficient aggregate counts)',
            consoleUrl: `https://console.firebase.google.com/project/${firebaseConfig.projectId}/firestore/databases/${fsInfo.databaseId}/data`,
          },
          null,
          2
        )
      ),
      makeFile(
        'admin-console.json',
        JSON.stringify(
          {
            consoleUrl: 'https://admin.google.com/ac/home',
            appAccessControlUrl: 'https://admin.google.com/ac/owl/list?tab=configuredApps',
            oauthClientId: firebaseConfig.oAuthClientId,
            workspaceScopesGranted: wsDiag.grantedScopes.length,
            workspaceTokenActive: wsDiag.hasToken,
            directoryScopeReady: wsDiag.grantedScopes.includes('https://www.googleapis.com/auth/directory.readonly'),
            googleKeepStatus: 'Enterprise domain-wide delegation required — use Private Notes Pad',
          },
          null,
          2
        )
      ),
    ]),
    makeDir('settings', [
      makeFile(
        'governance.json',
        JSON.stringify(
          governance || {
            schoolName: 'EduPulse Platform',
            domain: 'edupulse.edu',
            attendanceThresholdPct: 85,
          },
          null,
          2
        )
      ),
      makeFile(
        'policies.md',
        [
          '# System Policies',
          '',
          '- Privilege escalation uses `edu` instead of `sudo`.',
          '- Destructive or mutating operations require interactive confirmation.',
          '- Google Workspace tokens remain client-side with zero secret persistence.',
          '- Profile photos automatically refresh from verified Google/Microsoft accounts.',
        ].join('\n')
      ),
    ]),
    makeDir('portal-codes', [
      makeFile(
        'role-codes.txt',
        PORTAL_CODE_DIRECTORY.map(
          (p) => `${p.code}  [${p.role.padEnd(13)}]  /${p.route.padEnd(18)}  ${p.description}`
        ).join('\n')
      ),
      makeFile('portal-codes.csv', portalCodesCsv),
      makeFile('school-codes.csv', schoolCodesCsv),
      makeFile(
        'README.md',
        '# Portal & School Codes\n\nUse `codes list`, `codes portal`, `codes school [code]`, or `edu codes set-code <old> <new>`.\n'
      ),
    ]),
    makeDir('schools', [makeFile('index.csv', schoolCodesCsv), ...schoolFiles]),
    makeDir('users', [
      makeFile('directory.csv', usersSummaryCsv),
      makeFile(
        'managers.txt',
        allUsers
          .filter((u) => u.role === 'MANAGER')
          .map((u) => `${u.displayName} <${u.email}> [${u.status}]`)
          .join('\n') || 'None'
      ),
      makeFile(
        'admins.txt',
        allUsers
          .filter((u) => u.role === 'ADMINISTRATOR')
          .map((u) => `${u.displayName} <${u.email}> school=${u.schoolName || 'unlocked'}`)
          .join('\n') || 'None'
      ),
      makeFile(
        'trusted-its.txt',
        trustedIts.map((t) => `${t.displayName || t.email} <${t.email}> [${t.designation}]`).join('\n') || 'None'
      ),
    ]),
    makeDir('licenses', [makeFile('licenses.csv', licensesCsv)]),
    makeDir('pilots', [
      makeFile(
        'pipeline.csv',
        [
          'id,schoolName,stage,country',
          ...pilotLeads.map((p) => `${p.id},"${String(p.schoolName || '').replace(/"/g, '""')}",${p.stage},${p.districtCountry || ''}`),
        ].join('\n')
      ),
    ]),
    makeDir('billing', [makeFile('invoices.csv', invoicesCsv)]),
    makeDir('tickets', [
      makeFile(
        'open.txt',
        supportTickets
          .filter((t) => t.status !== 'RESOLVED')
          .map((t) => `[${t.status}] ${t.id} — ${t.summary || t.topic || 'Support Ticket'}`)
          .join('\n') || 'No open tickets.'
      ),
    ]),
    makeDir('audit', [makeFile('recent.log', recentAuditLines || 'No audit logs yet.')]),
    makeDir('workspace', [
      makeFile(
        'status.json',
        JSON.stringify(
          {
            hasToken: wsDiag.hasToken,
            grantedScopesCount: wsDiag.grantedScopes.length,
            connectedGroups: wsDiag.connectedGroups,
            services: wsDiag.services,
            lastSyncAt: wsDiag.lastSyncAt,
          },
          null,
          2
        )
      ),
      makeFile('scopes.txt', wsDiag.grantedScopes.join('\n') || 'No active Workspace scopes granted yet.'),
      makeFile('keep-notice.txt', GOOGLE_KEEP_ENTERPRISE_NOTICE),
    ]),
    makeDir('docs', [
      makeFile(
        'export-guide.md',
        [
          '# Complete Documents Export',
          '',
          'Run `export all` or `edu export-docs` to download a multi-format ZIP bundle containing:',
          '- `json/` — Complete structured JSON records (including app, system, settings, and global maps config)',
          '- `csv/` — Spreadsheet-ready CSV tables',
          '- `markdown/` — Human-readable Markdown document files',
          '- `MANIFEST.md` — Summary counts, timestamp, and skipped secret collections',
          '',
          'Global map spec: run `cat /system/maps.json` or `man maps`.',
          'Optional format filter: `export all json` | `export all csv` | `export all md`',
        ].join('\n')
      ),
      makeFile(
        'api-keys.csv',
        [
          'id,schoolId,label,status,scopes',
          ...apiKeys.map(
            (k) => `${k.id},${k.schoolId || ''},"${String(k.label || '').replace(/"/g, '""')}",${k.status},"${(k.scopes || []).join(';')}"`
          ),
        ].join('\n')
      ),
      makeFile(
        'webhooks.csv',
        [
          'id,schoolId,url,enabled',
          ...webhookEndpoints.map((w) => `${w.id},${w.schoolId || ''},${w.url},${w.active !== false}`),
        ].join('\n')
      ),
      makeFile(
        'erp.csv',
        [
          'id,schoolId,provider,status',
          ...erpConnectors.map((e) => `${e.id},${e.schoolId || ''},${e.provider},${e.status}`),
        ].join('\n')
      ),
    ]),
  ]);
}

export function normalizeVfsPath(cwd: string, target?: string): string {
  if (!target || target === '~') return '/';
  const raw = target.startsWith('/') ? target : `${cwd === '/' ? '' : cwd}/${target}`;
  const segs = raw.split('/').filter(Boolean);
  const resolved: string[] = [];
  for (const s of segs) {
    if (s === '.') continue;
    if (s === '..') {
      resolved.pop();
    } else {
      resolved.push(s);
    }
  }
  return resolved.length === 0 ? '/' : `/${resolved.join('/')}`;
}

export function getVfsNode(root: VfsNode, absPath: string): VfsNode | null {
  if (absPath === '/' || absPath === '') return root;
  const segs = absPath.split('/').filter(Boolean);
  let cur: VfsNode | undefined = root;
  for (const seg of segs) {
    if (!cur || cur.type !== 'dir' || !cur.children) return null;
    cur = cur.children[seg];
  }
  return cur || null;
}

export function renderVfsTree(node: VfsNode, prefix = ''): string[] {
  if (node.type !== 'dir' || !node.children) return [];
  const entries = Object.values(node.children).sort((a, b) => {
    if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  const out: string[] = [];
  entries.forEach((entry, idx) => {
    const isLast = idx === entries.length - 1;
    const branch = isLast ? '└── ' : '├── ';
    out.push(`${prefix}${branch}${entry.name}${entry.type === 'dir' ? '/' : ''}`);
    if (entry.type === 'dir') {
      out.push(...renderVfsTree(entry, `${prefix}${isLast ? '    ' : '│   '}`));
    }
  });
  return out;
}

export function findVfsMatches(root: VfsNode, startPath: string, needle: string): string[] {
  const startNode = getVfsNode(root, startPath);
  if (!startNode) return [];
  const q = needle.toLowerCase();
  const hits: string[] = [];
  const walk = (node: VfsNode, curPath: string) => {
    if (!q || curPath.toLowerCase().includes(q) || node.name.toLowerCase().includes(q)) {
      hits.push(curPath);
    }
    if (node.type === 'dir' && node.children) {
      Object.values(node.children).forEach((child) => {
        walk(child, curPath === '/' ? `/${child.name}` : `${curPath}/${child.name}`);
      });
    }
  };
  walk(startNode, startPath);
  return hits;
}

export function applySimplePipeline(
  baseLines: Array<{ kind: 'cmd' | 'info' | 'success' | 'warn' | 'error'; text: string }>,
  pipeStages: string[]
): Array<{ kind: 'cmd' | 'info' | 'success' | 'warn' | 'error'; text: string }> {
  let out = [...baseLines];
  for (const stage of pipeStages) {
    const tokens = stage.trim().split(/\s+/).filter(Boolean);
    const op = (tokens[0] || '').toLowerCase();
    const rest = tokens.slice(1);
    if (op === 'grep') {
      const ci = rest.includes('-i');
      const pattern = rest.filter((t) => t !== '-i').join(' ').replace(/^['"]|['"]$/g, '');
      const needle = ci ? pattern.toLowerCase() : pattern;
      out = out.filter((l) => (ci ? l.text.toLowerCase().includes(needle) : l.text.includes(pattern)));
    } else if (op === 'head') {
      const nIdx = rest.indexOf('-n');
      const n = nIdx >= 0 ? Number(rest[nIdx + 1] || 10) : Number((rest[0] || '10').replace(/^-/, ''));
      out = out.slice(0, Number.isFinite(n) && n > 0 ? n : 10);
    } else if (op === 'tail') {
      const nIdx = rest.indexOf('-n');
      const n = nIdx >= 0 ? Number(rest[nIdx + 1] || 10) : Number((rest[0] || '10').replace(/^-/, ''));
      const count = Number.isFinite(n) && n > 0 ? n : 10;
      out = out.slice(-count);
    } else if (op === 'wc') {
      out = [{ kind: 'info', text: `${out.length} lines` }];
    } else if (op === 'sort') {
      out = [...out].sort((a, b) => a.text.localeCompare(b.text));
    } else if (op === 'uniq') {
      const seen = new Set<string>();
      out = out.filter((l) => {
        if (seen.has(l.text)) return false;
        seen.add(l.text);
        return true;
      });
    }
  }
  return out;
}
