import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { db, isFirestoreAssertionError, recoverFromFirestoreAssertion } from './firebase';
import { createRecord, deleteRecord, updateRecord } from './firestoreService';
import {
  DocumentHighlightColor,
  DocumentHighlightRecord,
  DocumentHighlightTargetKind,
} from '../types/academic';

export interface HighlightPaletteOption {
  id: DocumentHighlightColor;
  label: string;
  swatchHex: string;
  bgCss: string;
  borderCss: string;
  markClass: string;
  cellClass: string;
  ringClass: string;
}

export const DOCUMENT_HIGHLIGHT_PALETTE: HighlightPaletteOption[] = [
  {
    id: 'yellow',
    label: 'Sun Yellow',
    swatchHex: '#FACC15',
    bgCss: 'rgba(253, 224, 71, 0.42)',
    borderCss: '#CA8A04',
    markClass: 'bg-yellow-200/90 text-slate-950 dark:bg-yellow-400/35 dark:text-yellow-50',
    cellClass: 'bg-yellow-100/90 dark:bg-yellow-900/35',
    ringClass: 'ring-yellow-500',
  },
  {
    id: 'mint',
    label: 'Mint Green',
    swatchHex: '#34D399',
    bgCss: 'rgba(110, 231, 183, 0.40)',
    borderCss: '#059669',
    markClass: 'bg-emerald-200/90 text-slate-950 dark:bg-emerald-400/35 dark:text-emerald-50',
    cellClass: 'bg-emerald-100/90 dark:bg-emerald-900/35',
    ringClass: 'ring-emerald-500',
  },
  {
    id: 'sky',
    label: 'Sky Blue',
    swatchHex: '#38BDF8',
    bgCss: 'rgba(125, 211, 252, 0.42)',
    borderCss: '#0284C7',
    markClass: 'bg-sky-200/90 text-slate-950 dark:bg-sky-400/35 dark:text-sky-50',
    cellClass: 'bg-sky-100/90 dark:bg-sky-900/35',
    ringClass: 'ring-sky-500',
  },
  {
    id: 'rose',
    label: 'Coral Rose',
    swatchHex: '#FB7185',
    bgCss: 'rgba(253, 164, 175, 0.42)',
    borderCss: '#E11D48',
    markClass: 'bg-rose-200/90 text-slate-950 dark:bg-rose-400/35 dark:text-rose-50',
    cellClass: 'bg-rose-100/90 dark:bg-rose-900/35',
    ringClass: 'ring-rose-500',
  },
  {
    id: 'amber',
    label: 'Warm Peach',
    swatchHex: '#FB923C',
    bgCss: 'rgba(253, 186, 116, 0.44)',
    borderCss: '#EA580C',
    markClass: 'bg-orange-200/90 text-slate-950 dark:bg-orange-400/35 dark:text-orange-50',
    cellClass: 'bg-orange-100/90 dark:bg-orange-900/35',
    ringClass: 'ring-orange-500',
  },
];

export function getHighlightStyle(color: DocumentHighlightColor): HighlightPaletteOption {
  return (
    DOCUMENT_HIGHLIGHT_PALETTE.find((opt) => opt.id === color) ||
    DOCUMENT_HIGHLIGHT_PALETTE[0]
  );
}

function getStorageKey(ownerId: string, resourceId: string): string {
  const safeOwner = ownerId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeRes = resourceId.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `edupulse_doc_hl_${safeOwner}_${safeRes}`;
}

export function loadLocalHighlights(
  ownerId: string,
  resourceId: string
): DocumentHighlightRecord[] {
  if (typeof window === 'undefined' || !ownerId || !resourceId) return [];
  try {
    const raw = window.localStorage.getItem(getStorageKey(ownerId, resourceId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DocumentHighlightRecord[]) : [];
  } catch {
    return [];
  }
}

function saveLocalHighlights(
  ownerId: string,
  resourceId: string,
  items: DocumentHighlightRecord[]
): void {
  if (typeof window === 'undefined' || !ownerId || !resourceId) return;
  try {
    window.localStorage.setItem(
      getStorageKey(ownerId, resourceId),
      JSON.stringify(items.slice(0, 250))
    );
  } catch {
    // Ignore quota errors
  }
}

function makeHighlightId(prefix = 'hl'): string {
  const rand = Math.random().toString(36).replace(/[^a-z0-9]/g, '').slice(0, 7);
  return `${prefix}_${Date.now().toString(36)}_${rand || '01'}`;
}

export function subscribeDocumentHighlights(
  ownerId: string,
  resourceId: string,
  onData: (items: DocumentHighlightRecord[]) => void
): () => void {
  if (!ownerId || !resourceId) {
    onData([]);
    return () => {};
  }

  const localInitial = loadLocalHighlights(ownerId, resourceId);
  onData(localInitial);

  const q = query(
    collection(db, 'documentHighlights'),
    where('ownerId', '==', ownerId),
    where('resourceId', '==', resourceId),
    limit(250)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const remoteItems: DocumentHighlightRecord[] = snapshot.docs.map((d) => ({
        ...(d.data() as Omit<DocumentHighlightRecord, 'id'>),
        id: d.id,
      }));
      if (remoteItems.length > 0) {
        saveLocalHighlights(ownerId, resourceId, remoteItems);
        onData(remoteItems);
      } else {
        const cached = loadLocalHighlights(ownerId, resourceId);
        onData(cached.length > 0 && resourceId.startsWith('temp_') ? cached : remoteItems);
      }
    },
    (err) => {
      if (isFirestoreAssertionError(err)) {
        recoverFromFirestoreAssertion(err);
        return;
      }
      // Fallback safely to local owner-scoped cache
      onData(loadLocalHighlights(ownerId, resourceId));
    }
  );
}

export interface UpsertDocumentHighlightInput {
  ownerId: string;
  resourceId: string;
  resourceTitle: string;
  targetKind: DocumentHighlightTargetKind;
  color: DocumentHighlightColor;
  targetKey: string;
  snippet?: string;
  pageNumber?: number;
  xPct?: number;
  yPct?: number;
  wPct?: number;
  hPct?: number;
  note?: string;
  existingId?: string;
}

export async function saveDocumentHighlight(
  input: UpsertDocumentHighlightInput
): Promise<DocumentHighlightRecord> {
  const cleanTitle = (input.resourceTitle || 'Document').slice(0, 180);
  const cleanTargetKey = input.targetKey.trim().slice(0, 180) || 'default';
  const id =
    input.existingId && /^[a-zA-Z0-9_-]{1,128}$/.test(input.existingId)
      ? input.existingId
      : makeHighlightId();

  const payload: Record<string, unknown> = {
    ownerId: input.ownerId,
    resourceId: input.resourceId.slice(0, 160),
    resourceTitle: cleanTitle,
    targetKind: input.targetKind,
    color: input.color,
    targetKey: cleanTargetKey,
  };
  if (typeof input.snippet === 'string' && input.snippet.trim()) {
    payload.snippet = input.snippet.trim().slice(0, 550);
  }
  if (typeof input.pageNumber === 'number' && Number.isFinite(input.pageNumber)) {
    payload.pageNumber = Math.max(1, Math.min(5000, Math.round(input.pageNumber)));
  }
  if (
    typeof input.xPct === 'number' &&
    typeof input.yPct === 'number' &&
    typeof input.wPct === 'number' &&
    typeof input.hPct === 'number'
  ) {
    payload.xPct = Number(Math.max(0, Math.min(100, input.xPct)).toFixed(2));
    payload.yPct = Number(Math.max(0, Math.min(100, input.yPct)).toFixed(2));
    payload.wPct = Number(Math.max(0, Math.min(100, input.wPct)).toFixed(2));
    payload.hPct = Number(Math.max(0, Math.min(100, input.hPct)).toFixed(2));
  }
  if (typeof input.note === 'string' && input.note.trim()) {
    payload.note = input.note.trim().slice(0, 380);
  }

  const record: DocumentHighlightRecord = {
    id,
    ownerId: input.ownerId,
    resourceId: input.resourceId.slice(0, 160),
    resourceTitle: cleanTitle,
    targetKind: input.targetKind,
    color: input.color,
    targetKey: cleanTargetKey,
    ...(payload.snippet ? { snippet: String(payload.snippet) } : {}),
    ...(typeof payload.pageNumber === 'number' ? { pageNumber: payload.pageNumber } : {}),
    ...(typeof payload.xPct === 'number'
      ? {
          xPct: Number(payload.xPct),
          yPct: Number(payload.yPct),
          wPct: Number(payload.wPct),
          hPct: Number(payload.hPct),
        }
      : {}),
    ...(payload.note ? { note: String(payload.note) } : {}),
  };

  const currentLocal = loadLocalHighlights(input.ownerId, input.resourceId);
  const nextLocal = [...currentLocal.filter((h) => h.id !== id), record];
  saveLocalHighlights(input.ownerId, input.resourceId, nextLocal);

  if (!input.resourceId.startsWith('temp_')) {
    if (input.existingId) {
      await updateRecord('documentHighlights', id, payload).catch(async () => {
        await createRecord('documentHighlights', payload, id).catch(() => {});
      });
    } else {
      await createRecord('documentHighlights', payload, id).catch(() => {});
    }
  }

  return record;
}

export async function removeDocumentHighlight(
  ownerId: string,
  resourceId: string,
  highlightId: string
): Promise<void> {
  const currentLocal = loadLocalHighlights(ownerId, resourceId);
  saveLocalHighlights(
    ownerId,
    resourceId,
    currentLocal.filter((h) => h.id !== highlightId)
  );
  if (!resourceId.startsWith('temp_') && /^[a-zA-Z0-9_-]{1,128}$/.test(highlightId)) {
    await deleteRecord('documentHighlights', highlightId).catch(() => {});
  }
}

export async function clearDocumentHighlightsForResource(
  ownerId: string,
  resourceId: string,
  highlights: DocumentHighlightRecord[]
): Promise<void> {
  saveLocalHighlights(ownerId, resourceId, []);
  if (resourceId.startsWith('temp_')) return;
  await Promise.all(
    highlights
      .filter((h) => /^[a-zA-Z0-9_-]{1,128}$/.test(h.id))
      .map((h) => deleteRecord('documentHighlights', h.id).catch(() => {}))
  );
}
