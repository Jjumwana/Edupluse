import JSZip from 'jszip';
import mammoth from 'mammoth';
import { marked } from 'marked';
import * as XLSX from 'xlsx';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  isTrustedPaperUrl,
  TrustedPaperBundleEntry,
  TrustedPaperBundleManifest,
} from './pastPapersCatalog';

if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

export interface ParsedWorkbookSheet {
  sheetName: string;
  headers: string[];
  rows: string[][];
  colWidths?: number[];
  formulas?: string[][];
  numFormats?: string[][];
  rawValues?: (string | number | boolean | null)[][];
}

export interface DocHeadingItem {
  id: string;
  text: string;
  level: number;
}

export interface FormPreviewQuestion {
  id: string;
  title: string;
  type: 'choice' | 'checkbox' | 'text' | 'paragraph' | 'select' | 'date' | 'scale';
  options: string[];
  required: boolean;
  correctAnswer?: string;
  points?: number;
}

export interface ParsedFormDefinition {
  title: string;
  description: string;
  isQuiz: boolean;
  responderUri?: string;
  questions: FormPreviewQuestion[];
}

export interface VaultBlobRecord {
  key: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  contentHash: string;
  buffer: ArrayBuffer;
  textPreview?: string;
  updatedAt: number;
}

export interface PersonalVaultPaperRecord {
  id: string;
  title: string;
  country: string;
  examBoard: string;
  educationLevel: string;
  subject: string;
  paperCode: string;
  examYear: number;
  fileType: 'PDF' | 'DOC' | 'LINK';
  mimeType: string;
  sizeBytes: number;
  sizeLabel: string;
  sha256: string;
  verificationStatus:
    | 'VERIFIED_MANIFEST'
    | 'OFFICIAL_BOARD_SOURCE'
    | 'LOCAL_SHA256_VERIFIED'
    | 'CHECKSUM_MISMATCH';
  verificationNote: string;
  trustedSourceUrl?: string;
  summaryNotes: string;
  localBlobKey?: string;
  importedAt: number;
}

export interface ParsedPptxMediaItem {
  type: 'image' | 'video';
  src: string;
  name: string;
}

export interface ParsedPptxPositionedBox {
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  textLines: string[];
  isTitle?: boolean;
  fillColor?: string;
  textColor?: string;
  align?: 'left' | 'center' | 'right';
  bold?: boolean;
}

export interface ParsedPptxChart {
  title?: string;
  chartType: 'bar' | 'line' | 'pie';
  categories: string[];
  series: Array<{ name: string; values: number[] }>;
}

export interface ParsedPptxSlide {
  slideNumber: number;
  title: string;
  subtitle?: string;
  layout?: 'title' | 'content' | 'two_column' | 'media_focus' | 'table';
  bullets: string[];
  tables?: Array<string[][]>;
  notes: string;
  backgroundColor?: string;
  backgroundGradient?: string;
  backgroundImageUrl?: string;
  accentColor?: string;
  themePalette?: string[];
  positionedBoxes?: ParsedPptxPositionedBox[];
  charts?: ParsedPptxChart[];
  mediaItems?: ParsedPptxMediaItem[];
}

export interface ParsedZipEntry {
  path: string;
  dir: boolean;
  sizeBytes: number;
}

const DB_NAME = 'edupulse_hope_drive_v1';
const DB_VERSION = 2;
const STORE_NAME = 'blobs';
const PAST_PAPERS_STORE = 'past_papers';

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser environment.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(PAST_PAPERS_STORE)) {
        db.createObjectStore(PAST_PAPERS_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open EduPulse local file vault.'));
  });
}

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const digest = await crypto.subtle.digest('SHA-256', buffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      // Fallback below
    }
  }
  const view = new Uint8Array(buffer);
  let hash = 2166136261;
  const step = Math.max(1, Math.floor(view.length / 4096));
  for (let i = 0; i < view.length; i += step) {
    hash ^= view[i];
    hash = Math.imul(hash, 16777619);
  }
  return `fnv_${(hash >>> 0).toString(16)}_${view.length}`;
}

export async function computeBufferFingerprint(buffer: ArrayBuffer): Promise<string> {
  const full = await computeSha256Hex(buffer);
  return full.slice(0, 32);
}

export async function saveBlobToVault(record: Omit<VaultBlobRecord, 'updatedAt'>): Promise<VaultBlobRecord> {
  const db = await openVaultDb();
  const full: VaultBlobRecord = { ...record, updatedAt: Date.now() };
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(full);
    tx.oncomplete = () => {
      db.close();
      resolve(full);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to save file into EduPulse local vault.'));
    };
  });
}

export async function getBlobFromVault(key: string): Promise<VaultBlobRecord | null> {
  if (!key) return null;
  try {
    const db = await openVaultDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as VaultBlobRecord | undefined) || null);
      };
      req.onerror = () => {
        db.close();
        reject(req.error);
      };
    });
  } catch {
    return null;
  }
}

export async function listVaultUsage(): Promise<{ count: number; totalBytes: number }> {
  try {
    const db = await openVaultDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        db.close();
        const items = (req.result as VaultBlobRecord[]) || [];
        const totalBytes = items.reduce((acc, item) => acc + (item.sizeBytes || 0), 0);
        resolve({ count: items.length, totalBytes });
      };
      req.onerror = () => {
        db.close();
        resolve({ count: 0, totalBytes: 0 });
      };
    });
  } catch {
    return { count: 0, totalBytes: 0 };
  }
}

export async function deleteBlobFromVault(key: string): Promise<void> {
  if (!key) return;
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // Ignore cleanup errors
  }
}

// ---------------------------------------------------------------------------
// Personal Study Vault (Past Papers store for Students & Staff)
// ---------------------------------------------------------------------------
export async function savePersonalVaultPaper(
  record: PersonalVaultPaperRecord
): Promise<PersonalVaultPaperRecord> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(PAST_PAPERS_STORE, 'readwrite');
    tx.objectStore(PAST_PAPERS_STORE).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve(record);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Failed to save past paper to Personal Study Vault.'));
    };
  });
}

export async function listPersonalVaultPapers(): Promise<PersonalVaultPaperRecord[]> {
  try {
    const db = await openVaultDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(PAST_PAPERS_STORE, 'readonly');
      const req = tx.objectStore(PAST_PAPERS_STORE).getAll();
      req.onsuccess = () => {
        db.close();
        const rows = ((req.result as PersonalVaultPaperRecord[]) || []).sort(
          (a, b) => (b.importedAt || 0) - (a.importedAt || 0)
        );
        resolve(rows);
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    });
  } catch {
    return [];
  }
}

export async function deletePersonalVaultPaper(id: string, localBlobKey?: string): Promise<void> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(PAST_PAPERS_STORE, 'readwrite');
      tx.objectStore(PAST_PAPERS_STORE).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
    if (localBlobKey) {
      await deleteBlobFromVault(localBlobKey);
    }
  } catch {
    // Ignore
  }
}

export interface ExportablePaperItem {
  title: string;
  country: string;
  examBoard: string;
  educationLevel: string;
  subject: string;
  paperCode: string;
  examYear: number;
  trustedSourceUrl?: string;
  summaryNotes: string;
  localBlobKey?: string;
  mimeType?: string;
}

export async function exportTrustedPaperZipBundle(
  items: ExportablePaperItem[],
  exporterName: string,
  issuerTrustLevel: TrustedPaperBundleManifest['issuerTrustLevel'] = 'STUDENT_VAULT'
): Promise<{ blob: Blob; filename: string; manifest: TrustedPaperBundleManifest }> {
  const zip = new JSZip();
  const entries: TrustedPaperBundleEntry[] = [];

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const vaultRec = item.localBlobKey ? await getBlobFromVault(item.localBlobKey) : null;
    const safeSlug =
      item.title
        .replace(/[^a-zA-Z0-9._ -]/g, '_')
        .trim()
        .slice(0, 70) || `paper_${i + 1}`;
    let buffer: ArrayBuffer;
    let filename = safeSlug;
    let mimeType = item.mimeType || 'text/plain;charset=utf-8';

    if (vaultRec?.buffer) {
      buffer = vaultRec.buffer;
      mimeType = vaultRec.mimeType || 'application/octet-stream';
      if (!/\.[a-z0-9]{2,5}$/i.test(filename)) {
        filename = `${filename}.pdf`;
      }
    } else {
      const textPayload = `${item.title}\nBoard: ${item.examBoard} (${item.country}) · Level: ${item.educationLevel} · Year: ${item.examYear}\nCode: ${item.paperCode}\nOfficial Source: ${item.trustedSourceUrl || 'Campus Verified'}\n\n${item.summaryNotes}`;
      buffer = new TextEncoder().encode(textPayload).buffer;
      filename = filename.endsWith('.txt') ? filename : `${filename}.txt`;
    }

    const sha256 = await computeSha256Hex(buffer);
    zip.file(`papers/${filename}`, buffer);
    entries.push({
      filename: `papers/${filename}`,
      title: item.title,
      country: item.country,
      examBoard: item.examBoard,
      educationLevel: item.educationLevel,
      examYear: item.examYear,
      paperCode: item.paperCode,
      ...(item.trustedSourceUrl ? { trustedSourceUrl: item.trustedSourceUrl } : {}),
      sha256,
      sizeBytes: buffer.byteLength,
      mimeType,
    });
  }

  const baseManifest: TrustedPaperBundleManifest = {
    format: 'edupulse-trusted-paper-bundle',
    version: '1.0',
    exportedAt: new Date().toISOString(),
    exportedBy: exporterName,
    issuerTrustLevel,
    entries,
  };
  const manifestDigest = await computeSha256Hex(
    new TextEncoder().encode(JSON.stringify(baseManifest)).buffer
  );
  const fullManifest: TrustedPaperBundleManifest = {
    ...baseManifest,
    manifestDigest,
  };
  zip.file('trust-manifest.json', JSON.stringify(fullManifest, null, 2));

  const blob = await zip.generateAsync({ type: 'blob' });
  const dateTag = new Date().toISOString().slice(0, 10);
  const filename =
    items.length === 1
      ? `${items[0].paperCode || 'past-paper'}-trusted-${dateTag}.zip`
      : `edupulse-past-papers-${items.length}-trusted-${dateTag}.zip`;

  return { blob, filename, manifest: fullManifest };
}

export async function exportTrustedPaperJsonBundle(
  item: ExportablePaperItem,
  exporterName: string
): Promise<{ blob: Blob; filename: string; sha256: string }> {
  const payloadText = item.summaryNotes || item.title;
  const sha256 = await computeSha256Hex(new TextEncoder().encode(payloadText).buffer);
  const doc = {
    format: 'edupulse-trusted-paper',
    version: '1.0',
    exportedAt: new Date().toISOString(),
    exportedBy: exporterName,
    paper: {
      title: item.title,
      country: item.country,
      examBoard: item.examBoard,
      educationLevel: item.educationLevel,
      subject: item.subject,
      paperCode: item.paperCode,
      examYear: item.examYear,
      trustedSourceUrl: item.trustedSourceUrl || '',
      summaryNotes: payloadText,
    },
    sha256,
  };
  const blob = new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' });
  const filename = `${(item.paperCode || 'trusted-paper').replace(/[^a-zA-Z0-9_-]/g, '_')}.edupulse-paper.json`;
  return { blob, filename, sha256 };
}

export async function importAndVerifyTrustedPaperFile(
  file: File,
  overrides?: {
    country?: string;
    examBoard?: string;
    educationLevel?: string;
    subject?: string;
    examYear?: number;
    trustedSourceUrl?: string;
  }
): Promise<PersonalVaultPaperRecord[]> {
  const lowerName = file.name.toLowerCase();
  const buffer = await file.arrayBuffer();
  const formatSize = (bytes: number) =>
    bytes < 1024
      ? `${bytes} B`
      : bytes < 1024 * 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${(bytes / (1024 * 1024)).toFixed(2)} MB`;

  // 1. Signed .edupulse-paper.json import
  if (lowerName.endsWith('.edupulse-paper.json') || lowerName.endsWith('.json')) {
    if (detectBinaryFileKind(buffer) !== 'text') {
      throw new Error('Selected JSON file contains binary data instead of valid UTF-8 text.');
    }
    const raw = decodeSafeTextBuffer(buffer);
    const parsed = JSON.parse(raw) as {
      format?: string;
      paper?: {
        title?: string;
        country?: string;
        examBoard?: string;
        educationLevel?: string;
        subject?: string;
        paperCode?: string;
        examYear?: number;
        trustedSourceUrl?: string;
        summaryNotes?: string;
      };
      sha256?: string;
    };
    if (!parsed.paper || !parsed.paper.title) {
      throw new Error('JSON file does not match the EduPulse Trusted Paper schema.');
    }
    const textBody = parsed.paper.summaryNotes || parsed.paper.title;
    const actualSha = await computeSha256Hex(new TextEncoder().encode(textBody).buffer);
    const matches = Boolean(parsed.sha256 && parsed.sha256 === actualSha);
    const rec: PersonalVaultPaperRecord = {
      id: `vp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      title: parsed.paper.title.slice(0, 160),
      country: overrides?.country || parsed.paper.country || 'Rwanda',
      examBoard: overrides?.examBoard || parsed.paper.examBoard || 'NESA',
      educationLevel: overrides?.educationLevel || parsed.paper.educationLevel || 'A-Level / High School',
      subject: overrides?.subject || parsed.paper.subject || 'General',
      paperCode: parsed.paper.paperCode || 'IMPORTED-JSON',
      examYear: overrides?.examYear || parsed.paper.examYear || new Date().getFullYear(),
      fileType: 'DOC',
      mimeType: 'application/json',
      sizeBytes: buffer.byteLength,
      sizeLabel: formatSize(buffer.byteLength),
      sha256: actualSha,
      verificationStatus: matches ? 'VERIFIED_MANIFEST' : 'CHECKSUM_MISMATCH',
      verificationNote: matches
        ? 'SHA-256 content signature verified against embedded EduPulse paper manifest.'
        : 'Checksum mismatch detected — content changed after original export.',
      trustedSourceUrl: parsed.paper.trustedSourceUrl || overrides?.trustedSourceUrl,
      summaryNotes: textBody.slice(0, 4800),
      importedAt: Date.now(),
    };
    await savePersonalVaultPaper(rec);
    return [rec];
  }

  // 2. Signed .zip bundle with trust-manifest.json (or standard archive)
  if (lowerName.endsWith('.zip')) {
    const zip = await JSZip.loadAsync(buffer);
    const manifestEntry = zip.files['trust-manifest.json'];
    const imported: PersonalVaultPaperRecord[] = [];

    if (manifestEntry) {
      const manifestRaw = await manifestEntry.async('string');
      const manifest = JSON.parse(manifestRaw) as TrustedPaperBundleManifest;
      for (const entry of manifest.entries || []) {
        const zipPayload = zip.files[entry.filename];
        if (!zipPayload || zipPayload.dir) continue;
        const payloadBuf = await zipPayload.async('arraybuffer');
        const actualSha = await computeSha256Hex(payloadBuf);
        const matches = actualSha === entry.sha256;
        const blobKey = `vp_blob_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
        let textPreview = '';
        if (entry.mimeType.includes('text') || entry.filename.endsWith('.txt')) {
          textPreview = decodeSafeTextBuffer(payloadBuf).slice(0, 4800);
        }
        await saveBlobToVault({
          key: blobKey,
          name: entry.title,
          mimeType: entry.mimeType || 'application/octet-stream',
          sizeBytes: payloadBuf.byteLength,
          contentHash: actualSha.slice(0, 32),
          buffer: payloadBuf,
          textPreview,
        });
        const isPdf = entry.filename.toLowerCase().endsWith('.pdf') || entry.mimeType.includes('pdf');
        const rec: PersonalVaultPaperRecord = {
          id: `vp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          title: entry.title.slice(0, 160),
          country: overrides?.country || entry.country || 'Rwanda',
          examBoard: overrides?.examBoard || entry.examBoard || 'Verified Bundle',
          educationLevel: overrides?.educationLevel || entry.educationLevel || 'A-Level / High School',
          subject: overrides?.subject || 'Past Paper',
          paperCode: entry.paperCode || 'BUNDLE-ENTRY',
          examYear: overrides?.examYear || entry.examYear || new Date().getFullYear(),
          fileType: isPdf ? 'PDF' : 'DOC',
          mimeType: entry.mimeType || 'application/pdf',
          sizeBytes: payloadBuf.byteLength,
          sizeLabel: formatSize(payloadBuf.byteLength),
          sha256: actualSha,
          verificationStatus: matches ? 'VERIFIED_MANIFEST' : 'CHECKSUM_MISMATCH',
          verificationNote: matches
            ? `Verified SHA-256 checksum inside trusted archive (${manifest.exportedBy}).`
            : 'Warning: archive payload checksum differs from trust-manifest.json!',
          trustedSourceUrl: entry.trustedSourceUrl || overrides?.trustedSourceUrl,
          summaryNotes: textPreview || `${entry.examBoard} ${entry.examYear} past paper imported from verified bundle.`,
          localBlobKey: blobKey,
          importedAt: Date.now(),
        };
        await savePersonalVaultPaper(rec);
        imported.push(rec);
      }
      if (imported.length > 0) return imported;
    }

    // Standard ZIP without manifest
    const sha256 = await computeSha256Hex(buffer);
    const blobKey = `vp_blob_${Date.now().toString(36)}`;
    await saveBlobToVault({
      key: blobKey,
      name: file.name,
      mimeType: 'application/zip',
      sizeBytes: buffer.byteLength,
      contentHash: sha256.slice(0, 32),
      buffer,
    });
    const fallbackRec: PersonalVaultPaperRecord = {
      id: `vp_${Date.now().toString(36)}`,
      title: file.name.slice(0, 160),
      country: overrides?.country || 'Rwanda',
      examBoard: overrides?.examBoard || 'Local Import',
      educationLevel: overrides?.educationLevel || 'A-Level / High School',
      subject: overrides?.subject || 'Past Paper Archive',
      paperCode: 'ZIP-IMPORT',
      examYear: overrides?.examYear || new Date().getFullYear(),
      fileType: 'DOC',
      mimeType: 'application/zip',
      sizeBytes: buffer.byteLength,
      sizeLabel: formatSize(buffer.byteLength),
      sha256,
      verificationStatus: 'LOCAL_SHA256_VERIFIED',
      verificationNote: 'Standard archive hashed locally with SHA-256 (no external trust-manifest.json found).',
      trustedSourceUrl: overrides?.trustedSourceUrl,
      summaryNotes: `Imported ZIP archive (${Object.keys(zip.files).length} entries).`,
      localBlobKey: blobKey,
      importedAt: Date.now(),
    };
    await savePersonalVaultPaper(fallbackRec);
    return [fallbackRec];
  }

  // 3. Direct PDF / DOCX / TXT / HTML paper import
  const sha256 = await computeSha256Hex(buffer);
  const blobKey = `vp_blob_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  let textPreview = '';
  if (lowerName.endsWith('.docx')) {
    try {
      const parsed = await parseDocxArrayBuffer(buffer);
      textPreview = parsed.text.slice(0, 4800);
    } catch {
      textPreview = '';
    }
  } else if (lowerName.endsWith('.txt') || lowerName.endsWith('.md')) {
    textPreview = decodeSafeTextBuffer(buffer).slice(0, 4800);
  }

  await saveBlobToVault({
    key: blobKey,
    name: file.name,
    mimeType: file.type || (lowerName.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream'),
    sizeBytes: buffer.byteLength,
    contentHash: sha256.slice(0, 32),
    buffer,
    textPreview,
  });

  const urlCheck = overrides?.trustedSourceUrl ? isTrustedPaperUrl(overrides.trustedSourceUrl) : null;
  const rec: PersonalVaultPaperRecord = {
    id: `vp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title: file.name.slice(0, 160),
    country: overrides?.country || 'Rwanda',
    examBoard: overrides?.examBoard || 'Official Board Paper',
    educationLevel: overrides?.educationLevel || 'A-Level / High School',
    subject: overrides?.subject || 'Exam Paper',
    paperCode: 'IMPORTED',
    examYear: overrides?.examYear || new Date().getFullYear(),
    fileType: lowerName.endsWith('.pdf') ? 'PDF' : 'DOC',
    mimeType: file.type || (lowerName.endsWith('.pdf') ? 'application/pdf' : 'application/octet-stream'),
    sizeBytes: buffer.byteLength,
    sizeLabel: formatSize(buffer.byteLength),
    sha256,
    verificationStatus: urlCheck?.trusted ? 'OFFICIAL_BOARD_SOURCE' : 'LOCAL_SHA256_VERIFIED',
    verificationNote: urlCheck?.trusted
      ? `${urlCheck.reason} · Local SHA-256 fingerprint stored.`
      : 'File hashed with SHA-256 and saved into Personal Study Vault.',
    trustedSourceUrl: overrides?.trustedSourceUrl,
    summaryNotes:
      textPreview ||
      `${overrides?.examBoard || 'Past Paper'} (${overrides?.examYear || new Date().getFullYear()}) stored in Personal Study Vault.`,
    localBlobKey: blobKey,
    importedAt: Date.now(),
  };
  await savePersonalVaultPaper(rec);
  return [rec];
}

export type BinarySniffKind =
  | 'pdf'
  | 'zip'
  | 'ole2'
  | 'image'
  | 'video'
  | 'binary'
  | 'text';

export function detectBinaryFileKind(buffer: ArrayBuffer | null | undefined): BinarySniffKind {
  if (!buffer || buffer.byteLength === 0) return 'text';
  const bytes = new Uint8Array(buffer);
  const len = bytes.length;
  // %PDF-
  if (len >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d) {
    return 'pdf';
  }
  // PK\x03\x04 (ZIP, DOCX, XLSX, PPTX)
  if (len >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07)) {
    return 'zip';
  }
  // OLE2 Compound Document (.doc, .xls, .ppt)
  if (
    len >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1
  ) {
    return 'ole2';
  }
  // PNG / JPEG / GIF / WEBP
  if (
    (len >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) ||
    (len >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) ||
    (len >= 4 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) ||
    (len >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45)
  ) {
    return 'image';
  }
  // MP4 (....ftyp) or WebM (\x1A\x45\xDF\xA3)
  if (
    (len >= 8 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) ||
    (len >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3)
  ) {
    return 'video';
  }

  // Sample first 4KB for binary control-character / NUL byte density
  const sampleLen = Math.min(len, 4096);
  let nulCount = 0;
  let ctrlCount = 0;
  for (let i = 0; i < sampleLen; i += 1) {
    const b = bytes[i];
    if (b === 0) nulCount += 1;
    else if (b < 0x09 || (b > 0x0d && b < 0x20)) ctrlCount += 1;
  }
  if (nulCount > Math.max(2, sampleLen * 0.01) || ctrlCount > sampleLen * 0.08) {
    return 'binary';
  }
  return 'text';
}

export function decodeSafeTextBuffer(buffer: ArrayBuffer | null | undefined): string {
  if (!buffer || buffer.byteLength === 0) return '';
  if (detectBinaryFileKind(buffer) !== 'text') return '';
  try {
    return new TextDecoder('utf-8', { fatal: false }).decode(buffer);
  } catch {
    return '';
  }
}

export function extractReadableTextFromOle2Doc(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunks: string[] = [];

  // Scan printable ASCII runs >= 18 chars
  let current = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    if ((b >= 0x20 && b <= 0x7e) || b === 0x0a || b === 0x0d || b === 0x09) {
      current += b === 0x0d ? '\n' : String.fromCharCode(b);
    } else {
      if (current.trim().length >= 18 && !/^(Root Entry|WordDocument|1Table|0Table|SummaryInformation|DocumentSummaryInformation|Microsoft Word)/i.test(current.trim())) {
        chunks.push(current.trim());
      }
      current = '';
    }
  }
  if (current.trim().length >= 18) chunks.push(current.trim());

  // Also scan UTF-16LE printable runs (common in Word binary text streams)
  let u16 = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) {
    const lo = bytes[i];
    const hi = bytes[i + 1];
    if (hi === 0 && ((lo >= 0x20 && lo <= 0x7e) || lo === 0x0d || lo === 0x0a)) {
      u16 += lo === 0x0d ? '\n' : String.fromCharCode(lo);
    } else {
      if (u16.trim().length >= 16 && /[a-zA-Z]{3}/.test(u16)) {
        chunks.push(u16.trim());
      }
      u16 = '';
    }
  }
  if (u16.trim().length >= 16 && /[a-zA-Z]{3}/.test(u16)) chunks.push(u16.trim());

  const seen = new Set<string>();
  const cleaned = chunks
    .map((c) => c.replace(/\s+\n/g, '\n').replace(/[ \t]{2,}/g, ' ').trim())
    .filter((c) => {
      if (c.length < 12) return false;
      const alphaCount = (c.match(/[a-zA-Z]/g) || []).length;
      if (alphaCount / Math.max(1, c.length) < 0.45) return false;
      const key = c.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

  return cleaned.join('\n\n').slice(0, 24000);
}

export interface SanitizedHtmlResult {
  html: string;
  bodyStyle: string;
  headStyles: string;
}

export function sanitizeRenderedHtmlRich(rawHtml: string): SanitizedHtmlResult {
  try {
    const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
    doc
      .querySelectorAll(
        'script, iframe, object, embed, form, input, button, textarea, select, option, meta, link, base, template, noscript, marquee, svg, math, foreignObject'
      )
      .forEach((el) => el.remove());

    doc.querySelectorAll('*').forEach((el) => {
      const tag = el.tagName.toLowerCase();
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        const rawVal = attr.value.trim();
        // eslint-disable-next-line no-control-regex
        const normalizedUri = rawVal.replace(/[\u0000-\u0020\u007f]+/g, '').toLowerCase();

        if (
          name.startsWith('on') ||
          name === 'srcdoc' ||
          name === 'formaction' ||
          name === 'action' ||
          name === 'srcset' ||
          name === 'ping' ||
          name === 'autofocus' ||
          name === 'background'
        ) {
          el.removeAttribute(attr.name);
        } else if (name === 'href' || name === 'xlink:href') {
          const isAnchor = normalizedUri.startsWith('#') || (rawVal.startsWith('/') && !rawVal.startsWith('//'));
          const isSafeScheme =
            normalizedUri.startsWith('https:') ||
            normalizedUri.startsWith('http:') ||
            normalizedUri.startsWith('mailto:') ||
            normalizedUri.startsWith('tel:');
          if (!isAnchor && !isSafeScheme) {
            el.removeAttribute(attr.name);
          } else if (tag === 'a' && (normalizedUri.startsWith('https:') || normalizedUri.startsWith('http:'))) {
            el.setAttribute('rel', 'noopener noreferrer');
            el.setAttribute('target', '_blank');
          }
        } else if (name === 'src' || name === 'poster' || name === 'data') {
          const isRelative = rawVal.startsWith('/') && !rawVal.startsWith('//');
          const isHttp = normalizedUri.startsWith('https:') || normalizedUri.startsWith('http:');
          const isSafeRasterData = /^data:image\/(?:png|jpeg|jpg|gif|webp|bmp);base64,[a-z0-9+/=]+$/i.test(
            rawVal.replace(/\s+/g, '')
          );
          if (!isRelative && !isHttp && !isSafeRasterData) {
            el.removeAttribute(attr.name);
          }
        } else if (name === 'style') {
          const cleanStyle = rawVal
            .replace(/expression\s*\(/gi, 'blocked(')
            .replace(/@import\b/gi, 'blocked-import')
            .replace(/url\s*\(\s*(['"]?)(.*?)\1\s*\)/gi, (_m, _q, inner: string) => {
              const target = (inner || '').trim();
              if (
                /^https?:\/\//i.test(target) ||
                /^data:image\/(?:png|jpeg|jpg|gif|webp|bmp);base64,[a-z0-9+/=]+$/i.test(target.replace(/\s+/g, ''))
              ) {
                return `url("${target.replace(/"/g, '%22')}")`;
              }
              return 'none';
            });
          if (cleanStyle !== rawVal) {
            el.setAttribute(attr.name, cleanStyle);
          }
        }
      }
      if (tag === 'video') {
        el.setAttribute('controls', '');
        el.setAttribute('playsinline', '');
      }
      if (tag === 'img') {
        el.setAttribute('referrerpolicy', 'no-referrer');
        el.setAttribute('loading', 'lazy');
      }
    });

    const headStyles = Array.from(doc.querySelectorAll('style'))
      .map((s) =>
        (s.textContent || '')
          .replace(/<\/style>/gi, '')
          .replace(/@import\b[^;]*;?/gi, '')
          .replace(/expression\s*\(/gi, 'blocked(')
          .replace(/url\s*\(\s*['"]?\s*(?:javascript|vbscript|data:text\/html)/gi, 'url(blocked:')
      )
      .join('\n');

    // Remove <style> tags from body HTML so inline reader DOM never inherits external CSS selectors
    doc.querySelectorAll('style').forEach((s) => s.remove());

    const bodyStyle = (doc.body?.getAttribute('style') || '')
      .replace(/expression\s*\(/gi, 'blocked(')
      .replace(/url\s*\(\s*['"]?\s*(?:javascript|vbscript|data:text\/html)/gi, 'url(blocked:');
    const bodyBgColor = doc.body?.getAttribute('bgcolor') || '';
    const mergedBodyStyle = [
      bodyBgColor && !/background/i.test(bodyStyle) ? `background-color: ${bodyBgColor}` : '',
      bodyStyle,
    ]
      .filter(Boolean)
      .join('; ');

    return {
      html: doc.body.innerHTML,
      bodyStyle: mergedBodyStyle,
      headStyles,
    };
  } catch {
    const escaped = rawHtml
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
    return {
      html: `<p>${escaped.replace(/\n/g, '<br/>')}</p>`,
      bodyStyle: '',
      headStyles: '',
    };
  }
}

export function sanitizeRenderedHtml(rawHtml: string): string {
  return sanitizeRenderedHtmlRich(rawHtml).html;
}

function uint8ArrayToDataUrl(bytes: Uint8Array, mime: string): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

function guessMediaMime(path: string): { kind: 'image' | 'video' | null; mime: string } {
  const lower = path.toLowerCase().split('?')[0];
  if (lower.endsWith('.png')) return { kind: 'image', mime: 'image/png' };
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return { kind: 'image', mime: 'image/jpeg' };
  if (lower.endsWith('.webp')) return { kind: 'image', mime: 'image/webp' };
  if (lower.endsWith('.gif')) return { kind: 'image', mime: 'image/gif' };
  if (lower.endsWith('.bmp')) return { kind: 'image', mime: 'image/bmp' };
  if (lower.endsWith('.svg')) return { kind: 'image', mime: 'image/svg+xml' };
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) return { kind: 'video', mime: 'video/mp4' };
  if (lower.endsWith('.webm')) return { kind: 'video', mime: 'video/webm' };
  if (lower.endsWith('.mov')) return { kind: 'video', mime: 'video/quicktime' };
  if (lower.endsWith('.ogv') || lower.endsWith('.ogg')) return { kind: 'video', mime: 'video/ogg' };
  return { kind: null, mime: 'application/octet-stream' };
}

function normalizeZipPath(baseDir: string, target: string): string {
  const decoded = (() => {
    try {
      return decodeURIComponent(target.trim());
    } catch {
      return target.trim();
    }
  })();
  const isAbs = decoded.startsWith('/');
  const combined = isAbs ? decoded.slice(1) : `${baseDir}/${decoded}`;
  const parts = combined.split('/');
  const resolved: string[] = [];
  for (const seg of parts) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      resolved.pop();
    } else {
      resolved.push(seg);
    }
  }
  return resolved.join('/');
}

function getRelAttr(el: Element, localAttrNames: string[]): string {
  for (const attr of Array.from(el.attributes)) {
    const local = (attr.localName || attr.name.split(':').pop() || '').toLowerCase();
    if (localAttrNames.includes(local) && attr.value.trim()) {
      return attr.value.trim();
    }
  }
  return '';
}

function getElementsByLocalName(root: Document | Element, localName: string): Element[] {
  const target = localName.toLowerCase();
  const out: Element[] = [];
  const all = root.getElementsByTagName('*');
  for (let i = 0; i < all.length; i += 1) {
    const el = all[i];
    const ln = (el.localName || el.tagName.split(':').pop() || '').toLowerCase();
    if (ln === target) out.push(el);
  }
  return out;
}

export async function parseDocxArrayBuffer(
  buffer: ArrayBuffer
): Promise<{
  html: string;
  text: string;
  backgroundColor?: string;
  embeddedVideos?: Array<{ name: string; src: string }>;
  embeddedImageCount?: number;
}> {
  const mammothOptions = {
    styleMap: [
      'highlight => mark.edupulse-docx-hl',
      'strike => del',
    ],
    convertImage: mammoth.images.imgElement(async (image) => {
      const b64 = await image.read('base64');
      const ct = image.contentType || 'image/png';
      return {
        src: `data:${ct};base64,${b64}`,
      };
    }),
  };

  const [htmlRes, rawTextRes] = await Promise.all([
    mammoth.convertToHtml({ arrayBuffer: buffer }, mammothOptions),
    mammoth.extractRawText({ arrayBuffer: buffer }),
  ]);

  let htmlValue = htmlRes.value || '';
  let backgroundColor: string | undefined;
  const embeddedVideos: Array<{ name: string; src: string }> = [];
  const extractedImages: Array<{ path: string; name: string; src: string }> = [];

  try {
    const zip = await JSZip.loadAsync(buffer);
    const zipLookup = new Map<string, JSZip.JSZipObject>();
    Object.entries(zip.files).forEach(([k, v]) => {
      zipLookup.set(k.toLowerCase(), v);
    });

    const docXmlFile = zip.files['word/document.xml'] || zipLookup.get('word/document.xml');
    const relTargetsInOrder: string[] = [];

    // Build relId -> resolved zip path map across document, header, and footer relationships
    const relsMap = new Map<string, string>();
    const relFiles = Object.keys(zip.files).filter((p) => /^word\/_rels\/.*\.rels$/i.test(p));
    for (const rf of relFiles) {
      try {
        const relXml = await zip.files[rf].async('string');
        const relDoc = new DOMParser().parseFromString(relXml, 'application/xml');
        Array.from(relDoc.getElementsByTagName('Relationship')).forEach((r) => {
          const id = r.getAttribute('Id') || '';
          const target = r.getAttribute('Target') || '';
          if (id && target && !/^https?:/i.test(target)) {
            const resolved = normalizeZipPath('word', target);
            relsMap.set(id, resolved);
          }
        });
      } catch {
        // Ignore malformed rels entry
      }
    }

    if (docXmlFile) {
      const xmlStr = await docXmlFile.async('string');
      const bgMatch = xmlStr.match(/<w:background[^>]*\bw:color="([0-9A-Fa-f]{6})"/i);
      if (bgMatch?.[1]) {
        backgroundColor = `#${bgMatch[1].toUpperCase()}`;
      }
      try {
        const docXml = new DOMParser().parseFromString(xmlStr, 'application/xml');
        // Capture DrawingML (<a:blip>), VML (<v:imagedata>), and any graphic rIds in document order
        const mediaNodes = [
          ...getElementsByLocalName(docXml, 'blip'),
          ...getElementsByLocalName(docXml, 'imagedata'),
        ];
        for (const mn of mediaNodes) {
          const rId = getRelAttr(mn, ['embed', 'id', 'pict']);
          if (rId && relsMap.has(rId)) {
            const path = relsMap.get(rId)!;
            if (!relTargetsInOrder.includes(path)) {
              relTargetsInOrder.push(path);
            }
          }
        }
      } catch {
        // Fallback to raw word/media scan below
      }
    }

    const mediaPaths = Object.keys(zip.files).filter((p) => /^word\/media\/.+/i.test(p));
    const orderedMedia = [
      ...relTargetsInOrder.filter((p) => Boolean(zip.files[p] || zipLookup.get(p.toLowerCase()))),
      ...mediaPaths.filter((p) => !relTargetsInOrder.some((rp) => rp.toLowerCase() === p.toLowerCase())),
    ];

    for (const mp of orderedMedia) {
      const entry = zip.files[mp] || zipLookup.get(mp.toLowerCase());
      if (!entry || entry.dir) continue;
      const guessed = guessMediaMime(mp);
      if (guessed.kind === 'video') {
        const bytes = await entry.async('uint8array');
        if (bytes.byteLength <= 15 * 1024 * 1024) {
          embeddedVideos.push({
            name: mp.split('/').pop() || 'embedded-video.mp4',
            src: uint8ArrayToDataUrl(bytes, guessed.mime),
          });
        }
      } else if (guessed.kind === 'image') {
        const bytes = await entry.async('uint8array');
        if (bytes.byteLength > 0 && bytes.byteLength <= 8 * 1024 * 1024) {
          extractedImages.push({
            path: mp,
            name: mp.split('/').pop() || 'embedded-image',
            src: uint8ArrayToDataUrl(bytes, guessed.mime),
          });
        }
      }
    }
  } catch {
    // Non-fatal DOCX visual metadata extraction
  }

  // Count rendered <img> elements from Mammoth and recover any missed DrawingML/VML/floating images
  try {
    const parsedDoc = new DOMParser().parseFromString(htmlValue || '<p></p>', 'text/html');
    const existingImgs = Array.from(parsedDoc.querySelectorAll('img'));
    const existingSrcHeads = new Set(
      existingImgs.map((img) => {
        const s = img.getAttribute('src') || '';
        return s.slice(-48);
      })
    );
    const missingImages = extractedImages.filter((im) => !existingSrcHeads.has(im.src.slice(-48)));
    if (missingImages.length > 0 && (existingImgs.length === 0 || missingImages.length > 0)) {
      const galleryHtml = missingImages
        .map((im) => {
          const safeName = im.name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
          return `<figure style="margin:16px 0;padding:10px;border:1px solid #e2e8f0;border-radius:12px;background:#f8fafc;"><img src="${im.src}" alt="${safeName}" /><figcaption style="margin-top:6px;font-size:11px;color:#64748b;">Embedded Figure: ${safeName}</figcaption></figure>`;
        })
        .join('\n');
      htmlValue = `${htmlValue}\n<div class="edupulse-docx-recovered-media"><h3 style="margin-top:20px;">Embedded Document Figures &amp; Graphics (${missingImages.length})</h3>${galleryHtml}</div>`;
    }
  } catch {
    // Keep htmlValue as-is
  }

  const sanitizedHtml = sanitizeRenderedHtml(htmlValue || '<p>Empty Word document.</p>');
  const totalImgs = (sanitizedHtml.match(/<img\b/gi) || []).length;

  return {
    html: sanitizedHtml,
    text: (rawTextRes.value || '').trim(),
    backgroundColor,
    embeddedVideos,
    embeddedImageCount: totalImgs,
  };
}

export async function parsePptxArrayBuffer(
  buffer: ArrayBuffer
): Promise<{ slides: ParsedPptxSlide[]; fullText: string }> {
  const zip = await JSZip.loadAsync(buffer);
  const zipFileLookup = new Map<string, JSZip.JSZipObject>();
  Object.entries(zip.files).forEach(([key, obj]) => {
    zipFileLookup.set(key.toLowerCase(), obj);
  });

  const parser = new DOMParser();

  // Parse theme colors (ppt/theme/theme1.xml) and presentation slide dimensions
  const themeSchemeMap = new Map<string, string>();
  const themePalette: string[] = [];
  try {
    const themeFile = zip.files['ppt/theme/theme1.xml'] || zipFileLookup.get('ppt/theme/theme1.xml');
    if (themeFile) {
      const themeDoc = parser.parseFromString(await themeFile.async('string'), 'application/xml');
      const clrScheme = getElementsByLocalName(themeDoc, 'clrScheme')[0];
      if (clrScheme) {
        for (const child of Array.from(clrScheme.children)) {
          const slot = (child.localName || child.tagName.split(':').pop() || '').toLowerCase();
          const srgb = getElementsByLocalName(child, 'srgbClr')[0]?.getAttribute('val');
          const sys = getElementsByLocalName(child, 'sysClr')[0]?.getAttribute('lastClr');
          const rawHex = srgb || sys || '';
          if (rawHex && /^[0-9A-Fa-f]{6}$/.test(rawHex)) {
            const hex = `#${rawHex.toUpperCase()}`;
            themeSchemeMap.set(slot, hex);
            if (slot.startsWith('accent') || slot === 'dk1' || slot === 'dk2') {
              themePalette.push(hex);
            }
          }
        }
      }
    }
  } catch {
    // Non-fatal PPTX theme extraction
  }

  const resolveColorNode = (container: Element | undefined): string | undefined => {
    if (!container) return undefined;
    const srgb = getElementsByLocalName(container, 'srgbClr')[0]?.getAttribute('val');
    if (srgb && /^[0-9A-Fa-f]{6}$/.test(srgb)) return `#${srgb.toUpperCase()}`;
    const scheme = getElementsByLocalName(container, 'schemeClr')[0]?.getAttribute('val')?.toLowerCase();
    if (scheme) {
      const mappedKey =
        scheme === 'tx1' ? 'dk1' : scheme === 'tx2' ? 'dk2' : scheme === 'bg1' ? 'lt1' : scheme === 'bg2' ? 'lt2' : scheme;
      return themeSchemeMap.get(mappedKey) || themeSchemeMap.get(scheme);
    }
    return undefined;
  };

  let slideWidthEmu = 12192000;
  let slideHeightEmu = 6858000;

  // Respect presentation.xml sldIdLst ordering when present so slides match deck sequence faithfully
  let slidePaths: string[] = [];
  try {
    const presFile = zip.files['ppt/presentation.xml'] || zipFileLookup.get('ppt/presentation.xml');
    const presRelFile = zip.files['ppt/_rels/presentation.xml.rels'] || zipFileLookup.get('ppt/_rels/presentation.xml.rels');
    if (presFile) {
      const presDoc = parser.parseFromString(await presFile.async('string'), 'application/xml');
      const sldSz = getElementsByLocalName(presDoc, 'sldSz')[0];
      const cx = Number(sldSz?.getAttribute('cx') || 0);
      const cy = Number(sldSz?.getAttribute('cy') || 0);
      if (cx > 0 && cy > 0) {
        slideWidthEmu = cx;
        slideHeightEmu = cy;
      }
      if (presRelFile) {
        const relDoc = parser.parseFromString(await presRelFile.async('string'), 'application/xml');
        const presRelTarget = new Map<string, string>();
        Array.from(relDoc.getElementsByTagName('Relationship')).forEach((r) => {
          const id = r.getAttribute('Id') || '';
          const target = r.getAttribute('Target') || '';
          if (id && target) presRelTarget.set(id, normalizeZipPath('ppt', target));
        });
        const ordered = getElementsByLocalName(presDoc, 'sldId')
          .map((n) => getRelAttr(n, ['id']))
          .map((rId) => presRelTarget.get(rId) || '')
          .filter((p) => Boolean(p && (zip.files[p] || zipFileLookup.get(p.toLowerCase()))));
        if (ordered.length > 0) slidePaths = ordered;
      }
    }
  } catch {
    // Fallback to numeric filename sort below
  }

  if (slidePaths.length === 0) {
    slidePaths = Object.keys(zip.files)
      .filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
      .sort((a, b) => {
        const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] || 0);
        const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] || 0);
        return na - nb;
      });
  }

  const slides: ParsedPptxSlide[] = [];
  const mediaCache = new Map<string, { kind: 'image' | 'video'; src: string; name: string }>();

  const loadZipMedia = async (
    relTarget: string,
    baseDir = 'ppt/slides'
  ): Promise<{ kind: 'image' | 'video'; src: string; name: string } | null> => {
    const trimmed = relTarget.trim();
    if (!trimmed) return null;
    if (/^https?:\/\//i.test(trimmed)) {
      const guessedExt = guessMediaMime(trimmed);
      return {
        kind: guessedExt.kind === 'video' ? 'video' : 'image',
        src: trimmed,
        name: trimmed.split('/').pop()?.split('?')[0] || 'Linked Media',
      };
    }
    const resolvedPath = normalizeZipPath(baseDir, trimmed);
    const cacheKey = resolvedPath.toLowerCase();
    if (mediaCache.has(cacheKey)) return mediaCache.get(cacheKey) || null;
    const entry = zip.files[resolvedPath] || zipFileLookup.get(cacheKey);
    if (!entry || entry.dir) return null;
    const guessed = guessMediaMime(resolvedPath);
    if (!guessed.kind) return null;
    const bytes = await entry.async('uint8array');
    if (bytes.byteLength > 15 * 1024 * 1024) return null;
    const item = {
      kind: guessed.kind,
      src: uint8ArrayToDataUrl(bytes, guessed.mime),
      name: resolvedPath.split('/').pop() || 'media',
    };
    mediaCache.set(cacheKey, item);
    return item;
  };

  const readRelsFile = async (relPath: string): Promise<Array<{ id: string; target: string; type: string }>> => {
    const entry = zip.files[relPath] || zipFileLookup.get(relPath.toLowerCase());
    if (!entry || entry.dir) return [];
    try {
      const relXml = await entry.async('string');
      const relDoc = parser.parseFromString(relXml, 'application/xml');
      return Array.from(relDoc.getElementsByTagName('Relationship')).map((rel) => ({
        id: rel.getAttribute('Id') || '',
        target: rel.getAttribute('Target') || '',
        type: (rel.getAttribute('Type') || '').toLowerCase(),
      }));
    } catch {
      return [];
    }
  };

  for (const slidePath of slidePaths) {
    const numMatch = slidePath.match(/slide(\d+)\.xml/i);
    const slideNumber = Number(numMatch?.[1] || slides.length + 1);
    const xmlStr = await zip.files[slidePath].async('string');
    const doc = parser.parseFromString(xmlStr, 'application/xml');

    // Resolve slide relationships + optional linked layout relationships
    const relMap = new Map<string, { target: string; baseDir: string }>();
    const relPath = `ppt/slides/_rels/slide${slideNumber}.xml.rels`;
    const relEntries = await readRelsFile(relPath);
    let layoutPath = '';
    for (const rel of relEntries) {
      if (rel.id && rel.target) {
        relMap.set(rel.id, { target: rel.target, baseDir: 'ppt/slides' });
      }
      if (rel.type.includes('/slidelayout') && rel.target) {
        layoutPath = normalizeZipPath('ppt/slides', rel.target);
      }
    }

    if (layoutPath) {
      const layoutBase = layoutPath.slice(0, layoutPath.lastIndexOf('/'));
      const layoutName = layoutPath.slice(layoutPath.lastIndexOf('/') + 1);
      const layoutRelEntries = await readRelsFile(`${layoutBase}/_rels/${layoutName}.rels`);
      for (const rel of layoutRelEntries) {
        if (rel.id && rel.target && !relMap.has(rel.id)) {
          relMap.set(rel.id, { target: rel.target, baseDir: layoutBase });
        }
      }
    }

    // Extract slide background fill (solid, theme scheme, gradient, or background image)
    let backgroundColor: string | undefined;
    let backgroundGradient: string | undefined;
    let backgroundImageUrl: string | undefined;
    let bgBlipRelId = '';

    const bgNode = getElementsByLocalName(doc, 'bg')[0] || getElementsByLocalName(doc, 'bgPr')[0];
    if (bgNode) {
      const gradFill = getElementsByLocalName(bgNode, 'gradFill')[0];
      if (gradFill) {
        const gsNodes = getElementsByLocalName(gradFill, 'gs');
        const stops = gsNodes
          .map((gs) => resolveColorNode(gs))
          .filter((v): v is string => Boolean(v));
        if (stops.length >= 2) {
          backgroundGradient = `linear-gradient(135deg, ${stops[0]}, ${stops[stops.length - 1]})`;
        } else if (stops.length === 1) {
          backgroundColor = stops[0];
        }
      }
      if (!backgroundGradient && !backgroundColor) {
        const solidFill = getElementsByLocalName(bgNode, 'solidFill')[0] || bgNode;
        const resolvedBg = resolveColorNode(solidFill);
        if (resolvedBg) {
          backgroundColor = resolvedBg;
        }
      }
      const bgBlip = getElementsByLocalName(bgNode, 'blip')[0];
      bgBlipRelId = bgBlip ? getRelAttr(bgBlip, ['embed', 'link']) : '';
      if (bgBlipRelId && relMap.has(bgBlipRelId)) {
        const relRef = relMap.get(bgBlipRelId)!;
        const bgMedia = await loadZipMedia(relRef.target, relRef.baseDir);
        if (bgMedia?.kind === 'image') {
          backgroundImageUrl = bgMedia.src;
        }
      }
    }

    // Parse embedded charts referenced by this slide (ppt/charts/chart*.xml)
    const charts: ParsedPptxChart[] = [];
    for (const rel of relEntries) {
      if (rel.type.includes('/chart') && rel.target) {
        const chartZipPath = normalizeZipPath('ppt/slides', rel.target);
        const chartEntry = zip.files[chartZipPath] || zipFileLookup.get(chartZipPath.toLowerCase());
        if (chartEntry && !chartEntry.dir) {
          try {
            const chartDoc = parser.parseFromString(await chartEntry.async('string'), 'application/xml');
            const chartType: ParsedPptxChart['chartType'] =
              getElementsByLocalName(chartDoc, 'pieChart').length > 0 || getElementsByLocalName(chartDoc, 'pie3DChart').length > 0
                ? 'pie'
                : getElementsByLocalName(chartDoc, 'lineChart').length > 0
                ? 'line'
                : 'bar';
            const titleText = getElementsByLocalName(getElementsByLocalName(chartDoc, 'title')[0] || chartDoc, 't')
              .slice(0, 6)
              .map((n) => (n.textContent || '').trim())
              .filter(Boolean)
              .join(' ');
            const serNodes = getElementsByLocalName(chartDoc, 'ser');
            let categories: string[] = [];
            const series: Array<{ name: string; values: number[] }> = [];
            for (let sIdx = 0; sIdx < serNodes.length; sIdx += 1) {
              const ser = serNodes[sIdx];
              const txNode = getElementsByLocalName(ser, 'tx')[0];
              const serName =
                (txNode ? getElementsByLocalName(txNode, 'v')[0]?.textContent : '')?.trim() ||
                `Series ${sIdx + 1}`;
              if (categories.length === 0) {
                const catNode = getElementsByLocalName(ser, 'cat')[0];
                if (catNode) {
                  categories = getElementsByLocalName(catNode, 'v').map((v) => (v.textContent || '').trim());
                }
              }
              const valNode = getElementsByLocalName(ser, 'val')[0];
              const values = valNode
                ? getElementsByLocalName(valNode, 'v').map((v) => {
                    const n = Number((v.textContent || '').trim());
                    return Number.isFinite(n) ? n : 0;
                  })
                : [];
              if (values.length > 0) {
                series.push({ name: serName, values });
              }
            }
            if (series.length > 0) {
              if (categories.length === 0) {
                categories = series[0].values.map((_, i) => `Item ${i + 1}`);
              }
              charts.push({
                title: titleText || undefined,
                chartType,
                categories,
                series,
              });
            }
          } catch {
            // Skip unreadable chart XML
          }
        }
      }
    }

    // Extract all slide body media (embedded or linked images & videos, including nested group shapes)
    const mediaItems: ParsedPptxMediaItem[] = [];
    const seenSources = new Set<string>();
    const seenRelIds = new Set<string>(bgBlipRelId ? [bgBlipRelId] : []);

    const picNodes = getElementsByLocalName(doc, 'blip');
    for (const blip of picNodes) {
      const rId = getRelAttr(blip, ['embed', 'link']);
      if (!rId || seenRelIds.has(rId)) continue;
      seenRelIds.add(rId);
      const relRef = relMap.get(rId);
      if (relRef) {
        const loaded = await loadZipMedia(relRef.target, relRef.baseDir);
        if (loaded && !seenSources.has(loaded.src)) {
          seenSources.add(loaded.src);
          mediaItems.push({ type: loaded.kind, src: loaded.src, name: loaded.name });
        }
      }
    }

    const videoNodes = [
      ...getElementsByLocalName(doc, 'videoFile'),
      ...getElementsByLocalName(doc, 'media'),
    ];
    for (const vn of videoNodes) {
      const rId = getRelAttr(vn, ['link', 'embed']);
      if (!rId || seenRelIds.has(rId)) continue;
      seenRelIds.add(rId);
      const relRef = relMap.get(rId);
      if (relRef) {
        const loaded = await loadZipMedia(relRef.target, relRef.baseDir);
        if (loaded && !seenSources.has(loaded.src)) {
          seenSources.add(loaded.src);
          mediaItems.push({ type: 'video', src: loaded.src, name: loaded.name });
        }
      }
    }

    // Extract structured PPTX tables (<a:tbl>) cleanly
    const tables: Array<string[][]> = [];
    const tableParagraphSet = new Set<Element>();
    const tblNodes = getElementsByLocalName(doc, 'tbl');
    for (const tbl of tblNodes) {
      const tblParas = getElementsByLocalName(tbl, 'p');
      tblParas.forEach((tp) => tableParagraphSet.add(tp));
      const rows: string[][] = [];
      const trNodes = getElementsByLocalName(tbl, 'tr');
      for (const tr of trNodes) {
        const cells = getElementsByLocalName(tr, 'tc').map((tc) =>
          getElementsByLocalName(tc, 'p')
            .map((p) =>
              getElementsByLocalName(p, 't')
                .map((n) => n.textContent || '')
                .join('')
                .trim()
            )
            .filter(Boolean)
            .join(' ')
        );
        if (cells.some(Boolean)) rows.push(cells);
      }
      if (rows.length > 0) tables.push(rows);
    }

    // Separate title placeholder, subtitle placeholder, body bullets, and positioned shape boxes
    let explicitTitle = '';
    let explicitSubtitle = '';
    const spNodes = getElementsByLocalName(doc, 'sp');
    const shapeHandledParas = new Set<Element>();
    const bodyBullets: string[] = [];
    const positionedBoxes: ParsedPptxPositionedBox[] = [];

    for (const sp of spNodes) {
      const phType = (getElementsByLocalName(sp, 'ph')[0]?.getAttribute('type') || '').toLowerCase();
      const lines = getElementsByLocalName(sp, 'p')
        .filter((p) => !tableParagraphSet.has(p))
        .map((p) => {
          shapeHandledParas.add(p);
          return getElementsByLocalName(p, 't')
            .map((n) => n.textContent || '')
            .join('')
            .trim();
        })
        .filter(Boolean);

      const spPr = getElementsByLocalName(sp, 'spPr')[0];
      const off = spPr ? getElementsByLocalName(spPr, 'off')[0] : undefined;
      const ext = spPr ? getElementsByLocalName(spPr, 'ext')[0] : undefined;
      if (off && ext && (lines.length > 0 || spPr)) {
        const x = Number(off.getAttribute('x') || 0);
        const y = Number(off.getAttribute('y') || 0);
        const cx = Number(ext.getAttribute('cx') || 0);
        const cy = Number(ext.getAttribute('cy') || 0);
        if (cx > 0 && cy > 0 && (lines.length > 0 || getElementsByLocalName(spPr, 'solidFill').length > 0)) {
          const fillNode = getElementsByLocalName(spPr, 'solidFill')[0];
          const fillColor = resolveColorNode(fillNode);
          const firstRunProps = getElementsByLocalName(sp, 'rPr')[0];
          const textColor = resolveColorNode(firstRunProps ? getElementsByLocalName(firstRunProps, 'solidFill')[0] : undefined);
          const alignAttr = (getElementsByLocalName(sp, 'pPr')[0]?.getAttribute('algn') || '').toLowerCase();
          const align: ParsedPptxPositionedBox['align'] =
            alignAttr === 'ctr' ? 'center' : alignAttr === 'r' ? 'right' : 'left';
          positionedBoxes.push({
            xPct: Math.max(0, Math.min(96, (x / slideWidthEmu) * 100)),
            yPct: Math.max(0, Math.min(96, (y / slideHeightEmu) * 100)),
            wPct: Math.max(4, Math.min(100, (cx / slideWidthEmu) * 100)),
            hPct: Math.max(4, Math.min(100, (cy / slideHeightEmu) * 100)),
            textLines: lines,
            isTitle: phType === 'title' || phType === 'ctrtitle',
            ...(fillColor ? { fillColor } : {}),
            ...(textColor ? { textColor } : {}),
            align,
            bold: firstRunProps?.getAttribute('b') === '1' || phType === 'title' || phType === 'ctrtitle',
          });
        }
      }

      if (lines.length === 0) continue;
      if ((phType === 'title' || phType === 'ctrtitle') && !explicitTitle) {
        explicitTitle = lines.join(' ');
      } else if (phType === 'subtitle' && !explicitSubtitle) {
        explicitSubtitle = lines.join(' ');
      } else {
        bodyBullets.push(...lines);
      }
    }

    // Fallback for text in grouped shapes not caught under direct sp list
    const pNodes = getElementsByLocalName(doc, 'p');
    for (const p of pNodes) {
      if (tableParagraphSet.has(p) || shapeHandledParas.has(p)) continue;
      const runs = getElementsByLocalName(p, 't')
        .map((n) => n.textContent || '')
        .join('')
        .trim();
      if (runs) bodyBullets.push(runs);
    }

    const slideOrderNumber = slides.length + 1;
    const resolvedTitle = explicitTitle || bodyBullets[0] || `Slide ${slideOrderNumber}`;
    const resolvedBullets = explicitTitle ? bodyBullets : bodyBullets.slice(1);

    let notes = '';
    const notesPath = `ppt/notesSlides/notesSlide${slideNumber}.xml`;
    const notesFile = zip.files[notesPath] || zipFileLookup.get(notesPath.toLowerCase());
    if (notesFile) {
      const notesXml = await notesFile.async('string');
      const notesDoc = parser.parseFromString(notesXml, 'application/xml');
      const notesLines = getElementsByLocalName(notesDoc, 't')
        .map((n) => (n.textContent || '').trim())
        .filter((t) => t && t !== String(slideNumber));
      notes = notesLines.join(' ');
    }

    const detectedLayout: ParsedPptxSlide['layout'] =
      (slideOrderNumber === 1 || Boolean(explicitSubtitle)) && resolvedBullets.length <= 2 && tables.length === 0
        ? 'title'
        : tables.length > 0
        ? 'table'
        : mediaItems.length > 0 && resolvedBullets.length === 0
        ? 'media_focus'
        : resolvedBullets.length >= 6 && mediaItems.length === 0
        ? 'two_column'
        : 'content';

    slides.push({
      slideNumber: slideOrderNumber,
      title: resolvedTitle,
      ...(explicitSubtitle ? { subtitle: explicitSubtitle } : {}),
      layout: detectedLayout,
      bullets: resolvedBullets,
      ...(tables.length > 0 ? { tables } : {}),
      notes,
      backgroundColor,
      backgroundGradient,
      backgroundImageUrl,
      ...(themePalette.length > 0 ? { accentColor: themePalette[0], themePalette: themePalette.slice(0, 6) } : {}),
      ...(positionedBoxes.length > 0 ? { positionedBoxes } : {}),
      ...(charts.length > 0 ? { charts } : {}),
      mediaItems: mediaItems.length > 0 ? mediaItems : undefined,
    });
  }

  const fullText = slides
    .map(
      (s) =>
        `Slide ${s.slideNumber}: ${s.title}${s.subtitle ? `\n${s.subtitle}` : ''}\n${s.bullets.join('\n')}${
          s.tables?.length ? `\n${s.tables.map((t) => t.map((r) => r.join(' | ')).join('\n')).join('\n')}` : ''
        }${s.notes ? `\nNotes: ${s.notes}` : ''}`
    )
    .join('\n\n');

  return { slides, fullText };
}

export function isSafeSlideMediaUrl(rawSrc: string): boolean {
  const s = (rawSrc || '').trim();
  if (!s) return false;
  const lower = s.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('vbscript:') || lower.startsWith('data:text/html')) {
    return false;
  }
  return (
    /^https?:\/\//i.test(s) ||
    s.startsWith('/') ||
    /^data:image\/(png|jpeg|jpg|webp|gif|bmp|svg\+xml);base64,/i.test(s) ||
    /^data:video\/(mp4|webm|ogg);base64,/i.test(s)
  );
}

export function serializeHopeDriveSlideDeck(slides: ParsedPptxSlide[]): string {
  return JSON.stringify({
    format: 'edupulse-slide-deck',
    version: 3,
    slides: slides.map((s, idx) => ({
      slideNumber: idx + 1,
      title: (s.title || `Slide ${idx + 1}`).trim(),
      ...(s.subtitle ? { subtitle: s.subtitle.trim() } : {}),
      ...(s.layout ? { layout: s.layout } : {}),
      bullets: Array.isArray(s.bullets) ? s.bullets.map((b) => String(b).trim()).filter(Boolean) : [],
      ...(Array.isArray(s.tables) && s.tables.length > 0 ? { tables: s.tables } : {}),
      notes: (s.notes || '').trim(),
      ...(s.backgroundColor ? { backgroundColor: s.backgroundColor } : {}),
      ...(s.backgroundGradient ? { backgroundGradient: s.backgroundGradient } : {}),
      ...(s.accentColor ? { accentColor: s.accentColor } : {}),
      ...(Array.isArray(s.themePalette) && s.themePalette.length > 0 ? { themePalette: s.themePalette } : {}),
      ...(Array.isArray(s.positionedBoxes) && s.positionedBoxes.length > 0 ? { positionedBoxes: s.positionedBoxes } : {}),
      ...(Array.isArray(s.charts) && s.charts.length > 0 ? { charts: s.charts } : {}),
      ...(s.backgroundImageUrl && isSafeSlideMediaUrl(s.backgroundImageUrl)
        ? { backgroundImageUrl: s.backgroundImageUrl }
        : {}),
      ...(Array.isArray(s.mediaItems) && s.mediaItems.length > 0
        ? {
            mediaItems: s.mediaItems
              .filter((m) => m && isSafeSlideMediaUrl(m.src))
              .map((m) => ({
                type: m.type === 'video' ? 'video' : 'image',
                src: m.src,
                name: m.name || 'Slide Media',
              })),
          }
        : {}),
    })),
  });
}

export function parseHopeDriveSlideDeck(
  rawText: string,
  fallbackTitle = 'Presentation Deck'
): ParsedPptxSlide[] {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return [];

  // 1. Structured EduPulse JSON deck
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        format?: string;
        slides?: Array<Partial<ParsedPptxSlide>>;
      };
      if (parsed && parsed.format === 'edupulse-slide-deck' && Array.isArray(parsed.slides)) {
        const cleanSlides: ParsedPptxSlide[] = parsed.slides.map((s, idx) => ({
          slideNumber: idx + 1,
          title: String(s.title || `Slide ${idx + 1}`).trim(),
          ...(typeof s.subtitle === 'string' && s.subtitle.trim() ? { subtitle: s.subtitle.trim() } : {}),
          ...(s.layout ? { layout: s.layout } : {}),
          bullets: Array.isArray(s.bullets)
            ? s.bullets.map((b) => String(b || '').trim()).filter(Boolean)
            : [],
          ...(Array.isArray(s.tables) && s.tables.length > 0 ? { tables: s.tables } : {}),
          notes: String(s.notes || '').trim(),
          ...(typeof s.backgroundColor === 'string' && s.backgroundColor
            ? { backgroundColor: s.backgroundColor }
            : {}),
          ...(typeof s.backgroundGradient === 'string' && s.backgroundGradient
            ? { backgroundGradient: s.backgroundGradient }
            : {}),
          ...(typeof s.accentColor === 'string' && s.accentColor ? { accentColor: s.accentColor } : {}),
          ...(Array.isArray(s.themePalette) && s.themePalette.length > 0
            ? { themePalette: s.themePalette.filter((c): c is string => typeof c === 'string') }
            : {}),
          ...(Array.isArray(s.positionedBoxes) && s.positionedBoxes.length > 0
            ? { positionedBoxes: s.positionedBoxes }
            : {}),
          ...(Array.isArray(s.charts) && s.charts.length > 0 ? { charts: s.charts } : {}),
          ...(typeof s.backgroundImageUrl === 'string' && isSafeSlideMediaUrl(s.backgroundImageUrl)
            ? { backgroundImageUrl: s.backgroundImageUrl }
            : {}),
          ...(Array.isArray(s.mediaItems) && s.mediaItems.length > 0
            ? {
                mediaItems: s.mediaItems
                  .filter((m): m is ParsedPptxMediaItem => Boolean(m && isSafeSlideMediaUrl(m.src)))
                  .map((m) => ({
                    type: m.type === 'video' ? 'video' : 'image',
                    src: m.src,
                    name: m.name || `Slide ${idx + 1} Media`,
                  })),
              }
            : {}),
        }));
        if (cleanSlides.length > 0) return cleanSlides;
      }
    } catch {
      // Fall through to Markdown / HTML slide parser
    }
  }

  // 2. Markdown / HTML authored slides separated by horizontal rules or Slide headings
  let chunks: string[] = [];
  if (/\n\s*---\s*\n/.test(trimmed) || /<hr\s*\/?>/i.test(trimmed)) {
    chunks = trimmed
      .split(/\n\s*---\s*\n|<hr\s*\/?>/i)
      .map((c) => c.trim())
      .filter(Boolean);
  } else if (/^(?:#{1,2}\s+|Slide\s+\d+\s*:)/im.test(trimmed)) {
    chunks = trimmed
      .split(/\n(?=(?:#{1,2}\s+|Slide\s+\d+\s*:))/i)
      .map((c) => c.trim())
      .filter(Boolean);
  } else {
    chunks = [trimmed];
  }

  return chunks.map((chunk, idx) => {
    const mediaItems: ParsedPptxMediaItem[] = [];
    const seenSrc = new Set<string>();
    let working = chunk;

    // Extract HTML <img> tags (with or without <figure>)
    working = working.replace(
      /<(?:figure[^>]*>\s*)?<img\b([^>]*)>(?:\s*<\/figure>)?/gi,
      (_match, attrs: string) => {
        const srcMatch = attrs.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
        const altMatch = attrs.match(/\balt\s*=\s*["']([^"']*)["']/i);
        const src = (srcMatch?.[1] || '').trim();
        if (src && isSafeSlideMediaUrl(src) && !seenSrc.has(src)) {
          seenSrc.add(src);
          mediaItems.push({
            type: 'image',
            src,
            name: (altMatch?.[1] || `Slide ${idx + 1} Image ${mediaItems.length + 1}`).trim(),
          });
        }
        return '\n';
      }
    );

    // Extract HTML <video> tags
    working = working.replace(/<video\b([^>]*)>(?:[\s\S]*?<\/video>)?/gi, (_match, attrs: string) => {
      const srcMatch = attrs.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
      const src = (srcMatch?.[1] || '').trim();
      if (src && isSafeSlideMediaUrl(src) && !seenSrc.has(src)) {
        seenSrc.add(src);
        mediaItems.push({
          type: 'video',
          src,
          name: `Slide ${idx + 1} Video`,
        });
      }
      return '\n';
    });

    // Extract Markdown ![alt](src) images
    working = working.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_match, alt: string, url: string) => {
      const src = (url || '').trim();
      if (src && isSafeSlideMediaUrl(src) && !seenSrc.has(src)) {
        seenSrc.add(src);
        mediaItems.push({
          type: 'image',
          src,
          name: (alt || `Slide ${idx + 1} Image ${mediaItems.length + 1}`).trim(),
        });
      }
      return '\n';
    });

    // Extract Markdown pipe tables into slide tables
    const tables: Array<string[][]> = [];
    const mdLines = working.split('\n');
    const nonTableLines: string[] = [];
    let currentTable: string[][] = [];
    const flushTable = () => {
      if (currentTable.length >= 2) {
        const filtered = currentTable.filter((row) => !row.every((c) => /^:?-+:?$/.test(c.trim())));
        if (filtered.length > 0) tables.push(filtered);
      } else if (currentTable.length === 1) {
        nonTableLines.push(currentTable[0].join(' · '));
      }
      currentTable = [];
    };
    for (const ln of mdLines) {
      const t = ln.trim();
      if (t.startsWith('|') && t.endsWith('|') && t.length > 2) {
        const cells = t
          .slice(1, -1)
          .split('|')
          .map((c) => c.trim());
        currentTable.push(cells);
      } else {
        if (currentTable.length > 0) flushTable();
        nonTableLines.push(ln);
      }
    }
    if (currentTable.length > 0) flushTable();
    working = nonTableLines.join('\n');

    const plainLines = working
      .replace(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi, '$1\n')
      .replace(/<\/?(?:p|div|li|ul|ol|figure|figcaption|strong|em|br)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .split('\n')
      .map((line) => line.replace(/^\s*(?:#{1,4}\s+|[-*•]\s+|\d+\.\s+)/, '').trim())
      .filter(Boolean);

    const notesLines: string[] = [];
    const contentLines: string[] = [];
    for (const line of plainLines) {
      const noteMatch = line.match(/^(?:Notes?|Speaker Notes?)\s*:\s*(.+)$/i);
      if (noteMatch?.[1]) {
        notesLines.push(noteMatch[1].trim());
      } else {
        contentLines.push(line);
      }
    }

    const firstLine = (contentLines[0] || '').replace(/^Slide\s+\d+\s*:\s*/i, '').trim();
    const title = firstLine || (idx === 0 ? fallbackTitle : `Slide ${idx + 1}`);
    const bullets = firstLine ? contentLines.slice(1) : contentLines;
    const layout: ParsedPptxSlide['layout'] =
      idx === 0 && bullets.length <= 2 && tables.length === 0
        ? 'title'
        : tables.length > 0
        ? 'table'
        : mediaItems.length > 0 && bullets.length === 0
        ? 'media_focus'
        : bullets.length >= 6 && mediaItems.length === 0
        ? 'two_column'
        : 'content';

    return {
      slideNumber: idx + 1,
      title,
      layout,
      bullets,
      ...(tables.length > 0 ? { tables } : {}),
      notes: notesLines.join(' '),
      ...(mediaItems.length > 0 ? { mediaItems } : {}),
    };
  });
}

export async function inspectZipArrayBuffer(buffer: ArrayBuffer): Promise<ParsedZipEntry[]> {
  const zip = await JSZip.loadAsync(buffer);
  return Object.values(zip.files)
    .map((entry) => {
      const internal = entry as unknown as { _data?: { uncompressedSize?: number } };
      return {
        path: entry.name,
        dir: entry.dir,
        sizeBytes: internal._data?.uncompressedSize || 0,
      };
    })
    .sort((a, b) => a.path.localeCompare(b.path));
}

export async function extractZipEntryBlob(buffer: ArrayBuffer, entryPath: string): Promise<Blob | null> {
  const zip = await JSZip.loadAsync(buffer);
  const entry = zip.files[entryPath];
  if (!entry || entry.dir) return null;
  return entry.async('blob');
}

export async function createZipBundleFromEntries(
  entries: Array<{ name: string; content: ArrayBuffer | string }>
): Promise<Blob> {
  const zip = new JSZip();
  for (const item of entries) {
    zip.file(item.name, item.content);
  }
  return zip.generateAsync({ type: 'blob' });
}

export function dataUrlToArrayBuffer(dataUrl: string): ArrayBuffer | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const meta = dataUrl.slice(0, commaIdx);
    const body = dataUrl.slice(commaIdx + 1);
    if (meta.includes(';base64')) {
      const bin = atob(body);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return bytes.buffer;
    }
    const decoded = decodeURIComponent(body);
    return new TextEncoder().encode(decoded).buffer;
  } catch {
    return null;
  }
}

export function extractHtmlHeadings(html: string): { html: string; headings: DocHeadingItem[] } {
  try {
    const safeHtml = sanitizeRenderedHtmlRich(html).html;
    const doc = new DOMParser().parseFromString(safeHtml, 'text/html');
    const headings: DocHeadingItem[] = [];
    let idx = 0;
    doc.querySelectorAll('h1, h2, h3, h4').forEach((el) => {
      const text = (el.textContent || '').trim();
      if (!text) return;
      idx += 1;
      const id = `doc_h_${idx}`;
      el.setAttribute('id', id);
      const level = Number(el.tagName.slice(1)) || 2;
      headings.push({ id, text: text.slice(0, 120), level });
    });
    return { html: doc.body.innerHTML, headings };
  } catch {
    return { html: sanitizeRenderedHtml(html), headings: [] };
  }
}

export function renderMarkdownToSanitizedHtml(markdown: string): {
  html: string;
  headings: DocHeadingItem[];
} {
  try {
    const rawHtml = marked.parse(markdown || '', { async: false, gfm: true, breaks: true }) as string;
    const clean = sanitizeRenderedHtml(rawHtml);
    return extractHtmlHeadings(clean);
  } catch {
    const escaped = (markdown || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\n/g, '<br/>');
    return { html: `<p>${escaped}</p>`, headings: [] };
  }
}

export function renderPlainTextToDocHtml(text: string): {
  html: string;
  headings: DocHeadingItem[];
} {
  const safe = (text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const paragraphs = safe
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${p.replace(/\n/g, '<br/>')}</p>`)
    .join('\n');
  return { html: paragraphs || '<p>(Empty document)</p>', headings: [] };
}

function extractRichSheetFromWorksheet(ws: XLSX.WorkSheet, sheetName: string): ParsedWorkbookSheet {
  const ref = ws['!ref'];
  if (!ref) {
    return { sheetName, headers: ['Column A'], rows: [], formulas: [], numFormats: [], rawValues: [] };
  }
  const range = XLSX.utils.decode_range(ref);
  const startR = range.s.r;
  const endR = Math.min(range.e.r, startR + 1000);
  const startC = range.s.c;
  const maxCols = Math.max(1, Math.min(40, range.e.c - startC + 1));

  const colWidths = Array.from({ length: maxCols }, (_, idx) => {
    const colMeta = ws['!cols']?.[startC + idx];
    if (colMeta?.wpx) return Math.max(88, Math.min(340, colMeta.wpx));
    if (colMeta?.wch) return Math.max(88, Math.min(340, colMeta.wch * 8.5));
    return 140;
  });

  const headers = Array.from({ length: maxCols }, (_, idx) => {
    const addr = XLSX.utils.encode_cell({ r: startR, c: startC + idx });
    const cell = ws[addr] as XLSX.CellObject | undefined;
    const formatted = cell ? XLSX.utils.format_cell(cell).trim() : '';
    return formatted || `Column ${XLSX.utils.encode_col(startC + idx)}`;
  });

  const rows: string[][] = [];
  const formulas: string[][] = [];
  const numFormats: string[][] = [];
  const rawValues: (string | number | boolean | null)[][] = [];

  for (let r = startR + 1; r <= endR; r += 1) {
    const rowVals: string[] = [];
    const rowFormulas: string[] = [];
    const rowFmts: string[] = [];
    const rowRaw: (string | number | boolean | null)[] = [];
    let hasContent = false;

    for (let idx = 0; idx < maxCols; idx += 1) {
      const addr = XLSX.utils.encode_cell({ r, c: startC + idx });
      const cell = ws[addr] as XLSX.CellObject | undefined;
      if (!cell) {
        rowVals.push('');
        rowFormulas.push('');
        rowFmts.push('');
        rowRaw.push(null);
        continue;
      }
      hasContent = true;
      const formatted = XLSX.utils.format_cell(cell).trim();
      rowVals.push(formatted || (cell.v !== undefined && cell.v !== null ? String(cell.v).trim() : ''));
      rowFormulas.push(cell.f ? `=${cell.f}` : '');
      rowFmts.push(typeof cell.z === 'string' ? cell.z : '');
      rowRaw.push(
        typeof cell.v === 'string' || typeof cell.v === 'number' || typeof cell.v === 'boolean'
          ? cell.v
          : formatted
      );
    }

    if (hasContent) {
      rows.push(rowVals);
      formulas.push(rowFormulas);
      numFormats.push(rowFmts);
      rawValues.push(rowRaw);
    }
  }

  return { sheetName, headers, rows, colWidths, formulas, numFormats, rawValues };
}

export function parseWorkbookArrayBuffer(
  buffer: ArrayBuffer | null,
  fileName = '',
  textFallback = ''
): { sheets: ParsedWorkbookSheet[]; fullText: string } {
  const lower = fileName.toLowerCase();
  const sheets: ParsedWorkbookSheet[] = [];

  const MAX_WORKBOOK_BYTES = 12 * 1024 * 1024;
  const MAX_CSV_CHARS = 2 * 1024 * 1024;
  const isSafeSheetName = (name: string) =>
    Boolean(name && name !== '__proto__' && name !== 'constructor' && name !== 'prototype');

  if (buffer && buffer.byteLength <= MAX_WORKBOOK_BYTES && /\.(xlsx|xls|xlsm|ods|csv|tsv)$/i.test(lower)) {
    try {
      const workbook = XLSX.read(new Uint8Array(buffer), {
        type: 'array',
        cellFormula: true,
        cellNF: true,
        sheetRows: 1005,
        dense: false,
      });
      for (const sheetName of workbook.SheetNames.slice(0, 16)) {
        if (!isSafeSheetName(sheetName)) continue;
        const ws = workbook.Sheets[sheetName];
        if (!ws) continue;
        sheets.push(extractRichSheetFromWorksheet(ws, sheetName));
      }
    } catch {
      // Fallback to text parser below
    }
  }

  if (sheets.length === 0 && (buffer || textFallback)) {
    const raw = (textFallback || decodeSafeTextBuffer(buffer)).slice(0, MAX_CSV_CHARS);
    if (raw.trim()) {
      try {
        const workbook = XLSX.read(raw, {
          type: 'string',
          cellFormula: true,
          cellNF: true,
          sheetRows: 1005,
        });
        for (const sheetName of workbook.SheetNames.slice(0, 8)) {
          if (!isSafeSheetName(sheetName)) continue;
          const ws = workbook.Sheets[sheetName];
          if (!ws) continue;
          sheets.push(extractRichSheetFromWorksheet(ws, sheetName));
        }
      } catch {
        // Ignore
      }
    }
  }

  const fullText = sheets
    .slice(0, 5)
    .map((s) => {
      const sampleRows = s.rows
        .slice(0, 25)
        .map((r) => r.join(' | '))
        .join('\n');
      return `Sheet: ${s.sheetName}\nHeaders: ${s.headers.join(' | ')}\n${sampleRows}`;
    })
    .join('\n\n')
    .slice(0, 12000);

  return { sheets, fullText };
}

export function exportWorkbookToXlsxArrayBuffer(sheets: ParsedWorkbookSheet[]): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  const safeSheets = sheets.length > 0 ? sheets : [{ sheetName: 'Sheet1', headers: ['Column A'], rows: [] }];

  safeSheets.forEach((sheet, sIdx) => {
    const aoa: Array<Array<string | number>> = [
      sheet.headers,
      ...sheet.rows.map((r, rIdx) =>
        sheet.headers.map((_, cIdx) => {
          const f = sheet.formulas?.[rIdx]?.[cIdx];
          if (f && f.startsWith('=')) return f;
          const val = (r[cIdx] ?? '').trim();
          const numCandidate = Number(val.replace(/,/g, ''));
          if (val !== '' && /^-?\d+(?:\.\d+)?$/.test(val.replace(/,/g, '')) && Number.isFinite(numCandidate)) {
            return numCandidate;
          }
          return val;
        })
      ),
    ];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    // Attach formula metadata cleanly where present
    sheet.rows.forEach((_, rIdx) => {
      sheet.headers.forEach((__, cIdx) => {
        const formula = sheet.formulas?.[rIdx]?.[cIdx];
        if (formula && formula.startsWith('=')) {
          const addr = XLSX.utils.encode_cell({ r: rIdx + 1, c: cIdx });
          const numericVal = Number((sheet.rows[rIdx]?.[cIdx] ?? '').replace(/[^0-9.-]/g, ''));
          ws[addr] = {
            t: Number.isFinite(numericVal) && sheet.rows[rIdx]?.[cIdx] !== '' ? 'n' : 's',
            f: formula.slice(1),
            v: Number.isFinite(numericVal) && sheet.rows[rIdx]?.[cIdx] !== '' ? numericVal : sheet.rows[rIdx]?.[cIdx] ?? '',
          };
        }
      });
    });
    if (sheet.colWidths?.length) {
      ws['!cols'] = sheet.colWidths.map((wpx) => ({ wpx }));
    }
    const cleanName = (sheet.sheetName || `Sheet${sIdx + 1}`).replace(/[\\/?*[\]:]/g, '').slice(0, 31) || `Sheet${sIdx + 1}`;
    XLSX.utils.book_append_sheet(wb, ws, cleanName);
  });

  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer | Uint8Array;
  if (out instanceof ArrayBuffer) return out;
  const copy = new Uint8Array(out.byteLength);
  copy.set(out);
  return copy.buffer;
}

export function serializeSheetsToCsv(sheet: ParsedWorkbookSheet): string {
  const escapeCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [
    sheet.headers.map(escapeCell).join(','),
    ...sheet.rows.map((r) => sheet.headers.map((_, i) => escapeCell(r[i] ?? '')).join(',')),
  ].join('\n');
}

export function tryParseFormDefinition(rawText: string, fallbackTitle = 'Interactive Study Form'): ParsedFormDefinition | null {
  const trimmed = (rawText || '').trim();
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown> | Array<Record<string, unknown>>;
    const rawQuestions = Array.isArray(parsed)
      ? parsed
      : Array.isArray((parsed as { questions?: unknown[] }).questions)
      ? (parsed as { questions: Array<Record<string, unknown>> }).questions
      : Array.isArray((parsed as { items?: unknown[] }).items)
      ? (parsed as { items: Array<Record<string, unknown>> }).items
      : null;

    if (!rawQuestions || rawQuestions.length === 0) return null;

    const questions: FormPreviewQuestion[] = rawQuestions
      .map((item, idx): FormPreviewQuestion | null => {
        const title = String(item.question || item.title || item.prompt || '').trim();
        if (!title) return null;
        const rawOptions = Array.isArray(item.options)
          ? item.options.map((o) => String(o || '').trim()).filter(Boolean)
          : Array.isArray(item.choices)
          ? item.choices.map((o) => String(o || '').trim()).filter(Boolean)
          : [];
        const rawType = String(item.type || item.questionType || '').toLowerCase();
        const type: FormPreviewQuestion['type'] =
          rawType.includes('check') || rawType === 'multi'
            ? 'checkbox'
            : rawType.includes('para') || rawType.includes('long') || rawType.includes('essay')
            ? 'paragraph'
            : rawType.includes('select') || rawType.includes('drop')
            ? 'select'
            : rawType.includes('date')
            ? 'date'
            : rawType.includes('scale') || rawType.includes('rating')
            ? 'scale'
            : rawOptions.length >= 2 && !rawType.includes('short') && !rawType.includes('text')
            ? 'choice'
            : 'text';
        return {
          id: String(item.id || `q_${idx + 1}`),
          title,
          type,
          options: rawOptions,
          required: item.required !== false,
          correctAnswer: typeof item.correctAnswer === 'string' ? item.correctAnswer.trim() : undefined,
          points: typeof item.points === 'number' && item.points > 0 ? item.points : 1,
        };
      })
      .filter((q): q is FormPreviewQuestion => q !== null);

    if (questions.length === 0) return null;
    const obj = Array.isArray(parsed) ? {} : parsed;
    return {
      title: String(obj.title || fallbackTitle).trim(),
      description: String(obj.description || obj.instructions || 'Fill out and verify your responses inside EduPulse Form Studio.').trim(),
      isQuiz: questions.some((q) => Boolean(q.correctAnswer)),
      responderUri: typeof obj.responderUri === 'string' ? obj.responderUri : undefined,
      questions,
    };
  } catch {
    return null;
  }
}

export async function loadPdfDocumentFromSource(source: {
  buffer?: ArrayBuffer | null;
  url?: string;
}): Promise<pdfjsLib.PDFDocumentProxy> {
  if (source.buffer) {
    // Copy buffer so PDF.js worker transfer does not detach caller's ArrayBuffer
    const copy = source.buffer.slice(0);
    return pdfjsLib.getDocument({ data: new Uint8Array(copy) }).promise;
  }
  if (source.url) {
    return pdfjsLib.getDocument({ url: source.url, withCredentials: false }).promise;
  }
  throw new Error('No PDF buffer or URL available.');
}

export async function extractPdfTextPreview(
  pdfDoc: pdfjsLib.PDFDocumentProxy,
  maxPages = 15
): Promise<string> {
  const limit = Math.min(pdfDoc.numPages, maxPages);
  const parts: string[] = [];
  for (let p = 1; p <= limit; p += 1) {
    try {
      const page = await pdfDoc.getPage(p);
      const tc = await page.getTextContent();
      const line = tc.items
        .map((it) => ('str' in it ? it.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (line) parts.push(`Page ${p}: ${line}`);
    } catch {
      // Skip unreadable page text
    }
  }
  return parts.join('\n\n').slice(0, 12000);
}

export async function clearEntireHopeDriveVault(): Promise<void> {
  try {
    const db = await openVaultDb();
    await new Promise<void>((resolve) => {
      try {
        const stores: string[] = [];
        if (db.objectStoreNames.contains(STORE_NAME)) stores.push(STORE_NAME);
        if (db.objectStoreNames.contains(PAST_PAPERS_STORE)) stores.push(PAST_PAPERS_STORE);
        if (stores.length === 0) {
          db.close();
          resolve();
          return;
        }
        const tx = db.transaction(stores, 'readwrite');
        stores.forEach((s) => tx.objectStore(s).clear());
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => {
          db.close();
          resolve();
        };
      } catch {
        db.close();
        resolve();
      }
    });
  } catch {
    // Ignore when IndexedDB unavailable
  }
}

