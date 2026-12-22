import JSZip from 'jszip';
import { collection, doc, getDoc, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from './firebase';
import { todayIso } from './holidays';

export type ExportBundleFormat = 'all' | 'json' | 'csv' | 'md';

export interface ExportDocumentGroupInput {
  key: string;
  label: string;
  records: Array<Record<string, unknown>>;
}

export interface ExportAllDocumentsOptions {
  userUid: string;
  userEmail: string;
  userRole: string;
  schoolId?: string;
  format?: ExportBundleFormat;
  virtualDocs?: ExportDocumentGroupInput[];
  onProgress?: (message: string) => void;
}

export interface ExportAllDocumentsResult {
  filename: string;
  totalCollections: number;
  totalDocuments: number;
  skipped: Array<{ name: string; reason: string }>;
  included: Array<{ name: string; count: number }>;
}

const SECRET_COLLECTIONS_SKIPPED = [
  { name: 'schoolSecrets', reason: 'Protected secret storage (never exported)' },
  { name: 'attendanceSessionSecrets', reason: 'Protected secret storage (never exported)' },
  { name: 'userPrivate', reason: 'Private credential vault (never exported)' },
  { name: 'userSecurity', reason: 'Security metadata vault (never exported)' },
  { name: 'driveNetworkKeyHashes', reason: 'Hashed access keys (never exported)' },
];

const FIRESTORE_EXPORT_COLLECTIONS: Array<{ name: string; label: string; scope?: 'manager' | 'owner' | 'school' }> = [
  { name: 'schools', label: 'Integrated & Partner Schools' },
  { name: 'users', label: 'User Accounts & Roles' },
  { name: 'trustedIts', label: 'Trusted IT Registry' },
  { name: 'admins', label: 'Admin Markers' },
  { name: 'partnerLicenses', label: 'Partner Licenses & Subscriptions' },
  { name: 'schoolPilotPipeline', label: 'School Pilot Pipeline' },
  { name: 'feeInvoices', label: 'Tuition & Fee Invoices' },
  { name: 'campusSupportTickets', label: 'Campus Support Tickets' },
  { name: 'roleUpgradeRequests', label: 'Role Upgrade Requests' },
  { name: 'schoolConnectionRequests', label: 'School Connection Requests' },
  { name: 'privateCampusJoinRequests', label: 'Private Campus Join Requests' },
  { name: 'auditLogs', label: 'Governance Audit Logs' },
  { name: 'businessConfig', label: 'Business Configuration' },
  { name: 'businessLedgerEntries', label: 'Business Ledger Entries' },
  { name: 'apiKeys', label: 'External API Keys (Metadata)' },
  { name: 'webhookEndpoints', label: 'Webhook Endpoints' },
  { name: 'webhookDeliveries', label: 'Webhook Deliveries' },
  { name: 'erpConnectors', label: 'ERP Connectors' },
  { name: 'erpSyncJobs', label: 'ERP Sync Jobs' },
  { name: 'academicYears', label: 'Academic Years' },
  { name: 'terms', label: 'Academic Terms' },
  { name: 'subjects', label: 'Subjects Catalog' },
  { name: 'classes', label: 'School Classes' },
  { name: 'enrollments', label: 'Class Enrollments' },
  { name: 'assignments', label: 'Assignments' },
  { name: 'submissions', label: 'Assignment Submissions' },
  { name: 'assessments', label: 'Assessments & Quizzes' },
  { name: 'gradebooks', label: 'Gradebooks' },
  { name: 'grades', label: 'Grades' },
  { name: 'attendanceSessions', label: 'Attendance Sessions' },
  { name: 'attendanceRecords', label: 'Attendance Records' },
  { name: 'books', label: 'Library Books' },
  { name: 'borrowingRecords', label: 'Library Borrowing Records' },
  { name: 'labEquipment', label: 'Lab Equipment' },
  { name: 'labReservations', label: 'Lab Reservations' },
  { name: 'studyPlans', label: 'Study Plans' },
  { name: 'aiStudioCreations', label: 'AI Studio Creations' },
  { name: 'clubs', label: 'Campus Clubs' },
  { name: 'innovationProjects', label: 'Innovation Projects' },
  { name: 'announcements', label: 'Campus Announcements' },
  { name: 'events', label: 'Campus Events' },
  { name: 'calendarNotes', label: 'Calendar Notes' },
  { name: 'calendarReminders', label: 'Calendar Reminders' },
  { name: 'driveFolders', label: 'Drive Folders' },
  { name: 'driveResources', label: 'Drive Resources & Documents' },
  { name: 'driveSavedCopies', label: 'Drive Saved Copies' },
  { name: 'driveFormSubmissions', label: 'Drive Form Submissions' },
  { name: 'driveNetworks', label: 'Drive Networks' },
  { name: 'privateNotes', label: 'Private Notes Pad Documents', scope: 'owner' },
  { name: 'timetables', label: 'Timetables' },
  { name: 'studentTodos', label: 'Student Todos', scope: 'owner' },
  { name: 'transcriptRecords', label: 'Transcript Records' },
  { name: 'documentHighlights', label: 'Document Highlights', scope: 'owner' },
  { name: 'notifications', label: 'Notifications', scope: 'owner' },
];

function serializeValue(val: unknown): unknown {
  if (val === null || val === undefined) return val;
  if (typeof val === 'object') {
    const maybeTs = val as { toDate?: () => Date; seconds?: number };
    if (typeof maybeTs.toDate === 'function') {
      try {
        return maybeTs.toDate().toISOString();
      } catch {
        return String(val);
      }
    }
    if (typeof maybeTs.seconds === 'number' && Object.keys(val).length <= 2) {
      return new Date(maybeTs.seconds * 1000).toISOString();
    }
    if (Array.isArray(val)) {
      return val.map(serializeValue);
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (/secret|token|password|apiKeyValue|privateKey|hash$/i.test(k) && typeof v === 'string' && v.length > 8) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = serializeValue(v);
      }
    }
    return out;
  }
  return val;
}

function escapeCsvCell(val: unknown): string {
  const str =
    val === null || val === undefined
      ? ''
      : typeof val === 'object'
      ? JSON.stringify(val)
      : String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function recordsToCsv(records: Array<Record<string, unknown>>): string {
  if (records.length === 0) return 'id\n';
  const keySet = new Set<string>(['id']);
  for (const r of records) {
    Object.keys(r).forEach((k) => keySet.add(k));
  }
  const headers = Array.from(keySet);
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...records.map((r) => headers.map((h) => escapeCsvCell(r[h])).join(',')),
  ];
  return lines.join('\n');
}

function recordsToMarkdown(title: string, records: Array<Record<string, unknown>>): string {
  const lines: string[] = [
    `# ${title}`,
    '',
    `- **Document Count:** ${records.length}`,
    `- **Exported At:** ${new Date().toISOString()}`,
    '',
  ];
  if (records.length === 0) {
    lines.push('_No documents found in this collection._', '');
    return lines.join('\n');
  }
  records.slice(0, 500).forEach((rec, idx) => {
    const label =
      String(rec.name || rec.title || rec.displayName || rec.email || rec.code || rec.id || `Document ${idx + 1}`);
    lines.push(`## ${idx + 1}. ${label}`, '');
    for (const [k, v] of Object.entries(rec)) {
      const rendered =
        v === null || v === undefined
          ? '—'
          : typeof v === 'object'
          ? `\`${JSON.stringify(v).slice(0, 300)}\``
          : String(v).replace(/\n/g, ' ');
      lines.push(`- **${k}:** ${rendered}`);
    }
    lines.push('');
  });
  if (records.length > 500) {
    lines.push(`_Note: Showing first 500 of ${records.length} documents in Markdown. See JSON/CSV for full dataset._`, '');
  }
  return lines.join('\n');
}

export async function exportAllDocumentsZip(
  options: ExportAllDocumentsOptions
): Promise<ExportAllDocumentsResult> {
  const format = options.format || 'all';
  const zip = new JSZip();
  const includeJson = format === 'all' || format === 'json';
  const includeCsv = format === 'all' || format === 'csv';
  const includeMd = format === 'all' || format === 'md';

  const included: Array<{ name: string; count: number }> = [];
  const skipped: Array<{ name: string; reason: string }> = [...SECRET_COLLECTIONS_SKIPPED];
  let totalDocuments = 0;

  const addGroup = (name: string, label: string, rawRecords: Array<Record<string, unknown>>) => {
    const cleanRecords = rawRecords.map((r) => serializeValue(r) as Record<string, unknown>);
    if (includeJson) {
      zip.file(`json/${name}.json`, JSON.stringify(cleanRecords, null, 2));
    }
    if (includeCsv) {
      zip.file(`csv/${name}.csv`, recordsToCsv(cleanRecords));
    }
    if (includeMd) {
      zip.file(`markdown/${name}.md`, recordsToMarkdown(label, cleanRecords));
    }
    included.push({ name, count: cleanRecords.length });
    totalDocuments += cleanRecords.length;
  };

  // Virtual system, app, settings, portal codes & workspace docs
  if (options.virtualDocs && options.virtualDocs.length > 0) {
    options.onProgress?.(`Packing ${options.virtualDocs.length} system & portal document groups...`);
    for (const vDoc of options.virtualDocs) {
      addGroup(vDoc.key, vDoc.label, vDoc.records);
    }
  }

  // System settings governance document
  try {
    options.onProgress?.('Reading systemSettings/governance...');
    const govSnap = await getDoc(doc(db, 'systemSettings', 'governance'));
    if (govSnap.exists()) {
      addGroup('systemSettings_governance', 'System Governance Settings', [
        { id: govSnap.id, ...(govSnap.data() as Record<string, unknown>) },
      ]);
    }
  } catch (err) {
    skipped.push({
      name: 'systemSettings/governance',
      reason: err instanceof Error ? err.message : 'Permission restricted',
    });
  }

  // Readable Firestore collections
  for (const col of FIRESTORE_EXPORT_COLLECTIONS) {
    try {
      options.onProgress?.(`Reading /${col.name}...`);
      let qRef;
      if (col.scope === 'owner') {
        const ownerField = col.name === 'notifications' ? 'userId' : col.name === 'privateNotes' || col.name === 'studentTodos' || col.name === 'documentHighlights' ? 'ownerUid' : 'uid';
        qRef = query(collection(db, col.name), where(ownerField, '==', options.userUid), limit(500));
      } else {
        qRef = query(collection(db, col.name), limit(500));
      }
      const snap = await getDocs(qRef);
      const records = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Record<string, unknown>),
      }));
      addGroup(col.name, col.label, records);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      skipped.push({
        name: col.name,
        reason: /permission|missing/i.test(msg)
          ? 'Restricted by Firestore security rules for current account'
          : msg.slice(0, 120),
      });
    }
  }

  const manifestLines: string[] = [
    '# EduPulse Complete Documents Export Manifest',
    '',
    `- **Export Date:** ${new Date().toISOString()}`,
    `- **Operator:** ${options.userEmail} (${options.userRole})`,
    `- **Format Mode:** ${format.toUpperCase()}`,
    `- **Included Collections / Groups:** ${included.length}`,
    `- **Total Documents Exported:** ${totalDocuments}`,
    `- **Skipped / Protected Collections:** ${skipped.length}`,
    '',
    '## Included Document Groups',
    '',
    '| Group | Documents |',
    '| --- | ---: |',
    ...included.map((i) => `| \`${i.name}\` | ${i.count} |`),
    '',
    '## Skipped / Protected Collections',
    '',
    '| Collection | Reason |',
    '| --- | --- |',
    ...skipped.map((s) => `| \`${s.name}\` | ${s.reason} |`),
    '',
  ];

  zip.file('MANIFEST.md', manifestLines.join('\n'));
  options.onProgress?.('Compressing ZIP archive...');

  const blob = await zip.generateAsync({ type: 'blob' });
  const dateTag = todayIso();
  const suffix = format === 'all' ? 'all-formats' : format;
  const filename = `edupulse-all-documents-${suffix}-${dateTag}.zip`;

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);

  return {
    filename,
    totalCollections: included.length,
    totalDocuments,
    skipped,
    included,
  };
}
