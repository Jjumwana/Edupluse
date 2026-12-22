import {
  Announcement,
  Assignment,
  FeeInvoice,
  OfflineOutboxItem,
  PrivateNote,
  SchoolClass,
  StudentTodo,
  TimetableSlot,
  UserProfile,
} from '../types/academic';
import {
  createPrivateNote,
  createRecord,
  submitFeePaymentReference,
} from './firestoreService';

const DB_NAME = 'edupulse_offline_store_v1';
const DB_VERSION = 1;
const SNAPSHOT_STORE = 'snapshots';
const OUTBOX_STORE = 'outbox';
const LOW_BANDWIDTH_KEY = 'edupulse_low_bandwidth_mode';
const PREFERRED_LANG_KEY = 'edupulse_preferred_language';
const PREFERRED_TZ_KEY = 'edupulse_preferred_timezone';

export interface OfflineCampusSnapshot {
  uid: string;
  schoolId: string;
  savedAt: string;
  classes: SchoolClass[];
  assignments: Assignment[];
  timetables: TimetableSlot[];
  announcements: Announcement[];
  studentTodos: StudentTodo[];
  privateNotes: PrivateNote[];
  feeInvoices: FeeInvoice[];
}

export interface OfflineEngineState {
  lowBandwidthMode: boolean;
  preferredLanguage: string;
  preferredTimezone: string;
  outboxCount: number;
  outboxItems: OfflineOutboxItem[];
  syncing: boolean;
  lastSnapshotAt: string | null;
}

type OfflineListener = (state: OfflineEngineState) => void;
const listeners = new Set<OfflineListener>();

let cachedLowBandwidth = false;
let cachedLanguage = 'English';
let cachedTimezone = 'UTC';
try {
  cachedLowBandwidth = window.localStorage.getItem(LOW_BANDWIDTH_KEY) === '1';
  cachedLanguage = window.localStorage.getItem(PREFERRED_LANG_KEY) || 'English';
  cachedTimezone =
    window.localStorage.getItem(PREFERRED_TZ_KEY) ||
    Intl.DateTimeFormat().resolvedOptions().timeZone ||
    'UTC';
} catch {
  // Ignore localStorage unavailability
}

let cachedOutbox: OfflineOutboxItem[] = [];
let cachedSyncing = false;
let cachedLastSnapshotAt: string | null = null;

function emitState() {
  const snapshot: OfflineEngineState = {
    lowBandwidthMode: cachedLowBandwidth,
    preferredLanguage: cachedLanguage,
    preferredTimezone: cachedTimezone,
    outboxCount: cachedOutbox.length,
    outboxItems: [...cachedOutbox],
    syncing: cachedSyncing,
    lastSnapshotAt: cachedLastSnapshotAt,
  };
  listeners.forEach((cb) => cb(snapshot));
}

export function getOfflineEngineState(): OfflineEngineState {
  return {
    lowBandwidthMode: cachedLowBandwidth,
    preferredLanguage: cachedLanguage,
    preferredTimezone: cachedTimezone,
    outboxCount: cachedOutbox.length,
    outboxItems: [...cachedOutbox],
    syncing: cachedSyncing,
    lastSnapshotAt: cachedLastSnapshotAt,
  };
}

export function subscribeOfflineEngine(listener: OfflineListener): () => void {
  listeners.add(listener);
  listener(getOfflineEngineState());
  return () => {
    listeners.delete(listener);
  };
}

export function setLowBandwidthModePreference(enabled: boolean): void {
  cachedLowBandwidth = enabled;
  try {
    window.localStorage.setItem(LOW_BANDWIDTH_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage quota
  }
  emitState();
}

export function setPreferredLanguagePreference(lang: string): void {
  cachedLanguage = lang;
  try {
    window.localStorage.setItem(PREFERRED_LANG_KEY, lang);
  } catch {
    // Ignore
  }
  emitState();
}

export function setPreferredTimezonePreference(tz: string): void {
  cachedTimezone = tz;
  try {
    window.localStorage.setItem(PREFERRED_TZ_KEY, tz);
  } catch {
    // Ignore
  }
  emitState();
}

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
        db.createObjectStore(SNAPSHOT_STORE, { keyPath: 'uid' });
      }
      if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
        db.createObjectStore(OUTBOX_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

export async function saveOfflineSnapshot(snapshot: OfflineCampusSnapshot): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SNAPSHOT_STORE, 'readwrite');
      tx.objectStore(SNAPSHOT_STORE).put(snapshot);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    cachedLastSnapshotAt = snapshot.savedAt;
    emitState();
  } catch {
    // Non-blocking in restricted browsing modes
  }
}

export async function loadOfflineSnapshot(uid: string): Promise<OfflineCampusSnapshot | null> {
  try {
    const db = await openOfflineDb();
    const res = await new Promise<OfflineCampusSnapshot | null>((resolve, reject) => {
      const tx = db.transaction(SNAPSHOT_STORE, 'readonly');
      const req = tx.objectStore(SNAPSHOT_STORE).get(uid);
      req.onsuccess = () => resolve((req.result as OfflineCampusSnapshot | undefined) || null);
      req.onerror = () => reject(req.error);
    });
    if (res?.savedAt) {
      cachedLastSnapshotAt = res.savedAt;
      emitState();
    }
    return res;
  } catch {
    return null;
  }
}

export async function refreshOutboxFromDb(): Promise<OfflineOutboxItem[]> {
  try {
    const db = await openOfflineDb();
    const items = await new Promise<OfflineOutboxItem[]>((resolve, reject) => {
      const tx = db.transaction(OUTBOX_STORE, 'readonly');
      const req = tx.objectStore(OUTBOX_STORE).getAll();
      req.onsuccess = () =>
        resolve(
          ((req.result as OfflineOutboxItem[]) || []).sort((a, b) =>
            a.createdAt.localeCompare(b.createdAt)
          )
        );
      req.onerror = () => reject(req.error);
    });
    cachedOutbox = items;
    emitState();
    return items;
  } catch {
    return cachedOutbox;
  }
}

export async function enqueueOfflineMutation(
  type: OfflineOutboxItem['type'],
  label: string,
  payload: Record<string, unknown>
): Promise<OfflineOutboxItem> {
  const item: OfflineOutboxItem = {
    id: `outbox_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    type,
    label,
    payload,
    createdAt: new Date().toISOString(),
    attempts: 0,
  };
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OUTBOX_STORE, 'readwrite');
      tx.objectStore(OUTBOX_STORE).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Keep in-memory fallback
  }
  cachedOutbox = [...cachedOutbox, item];
  emitState();
  return item;
}

export async function removeOutboxItem(id: string): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OUTBOX_STORE, 'readwrite');
      tx.objectStore(OUTBOX_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore
  }
  cachedOutbox = cachedOutbox.filter((item) => item.id !== id);
  emitState();
}

export async function flushOfflineOutbox(user: UserProfile): Promise<{
  flushed: number;
  failed: number;
}> {
  if (cachedSyncing) return { flushed: 0, failed: 0 };
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { flushed: 0, failed: 0 };
  }
  const queue = await refreshOutboxFromDb();
  if (queue.length === 0) return { flushed: 0, failed: 0 };

  cachedSyncing = true;
  emitState();
  let flushed = 0;
  let failed = 0;

  try {
    for (const item of queue) {
      try {
        if (item.type === 'TODO_CREATE') {
          await createRecord('studentTodos', {
            uid: user.uid,
            title: String(item.payload.title || 'Offline Task'),
            dueDate: String(item.payload.dueDate || new Date().toISOString().slice(0, 10)),
            priority: String(item.payload.priority || 'MEDIUM'),
            subjectTag: String(item.payload.subjectTag || ''),
            completed: false,
          });
        } else if (item.type === 'PRIVATE_NOTE_CREATE') {
          await createPrivateNote(user.uid, {
            title: String(item.payload.title || 'Offline Note'),
            content: String(item.payload.content || ''),
            category: (item.payload.category as PrivateNote['category']) || 'QUICK_PAD',
            pinned: Boolean(item.payload.pinned),
            subjectTag: String(item.payload.subjectTag || ''),
          });
        } else if (item.type === 'CHAT_MESSAGE') {
          await createRecord('classMessages', {
            channelId: String(item.payload.channelId || 'campus_general'),
            channelName: String(item.payload.channelName || 'Campus Common Room'),
            ...(user.schoolId ? { schoolId: user.schoolId } : {}),
            ...(user.schoolName ? { schoolName: user.schoolName } : {}),
            isInterschool: Boolean(item.payload.isInterschool),
            senderId: user.uid,
            senderName: user.displayName,
            senderRole: user.role,
            text: String(item.payload.text || ''),
            languageTag: cachedLanguage,
          });
        } else if (item.type === 'FEE_PAYMENT_REF') {
          await submitFeePaymentReference(
            user,
            String(item.payload.invoiceId || ''),
            String(item.payload.paymentReference || '')
          );
        }
        await removeOutboxItem(item.id);
        flushed += 1;
      } catch (err: unknown) {
        failed += 1;
        const msg = err instanceof Error ? err.message : 'Sync failed';
        item.attempts += 1;
        item.lastError = msg;
        try {
          const db = await openOfflineDb();
          await new Promise<void>((resolve) => {
            const tx = db.transaction(OUTBOX_STORE, 'readwrite');
            tx.objectStore(OUTBOX_STORE).put(item);
            tx.oncomplete = () => resolve();
            tx.onerror = () => resolve();
          });
        } catch {
          // Ignore
        }
      }
    }
  } finally {
    cachedSyncing = false;
    await refreshOutboxFromDb();
  }

  return { flushed, failed };
}

export async function clearOfflineSyncStore(): Promise<void> {
  try {
    const db = await openOfflineDb();
    await new Promise<void>((resolve) => {
      try {
        const stores: string[] = [];
        if (db.objectStoreNames.contains(SNAPSHOT_STORE)) stores.push(SNAPSHOT_STORE);
        if (db.objectStoreNames.contains(OUTBOX_STORE)) stores.push(OUTBOX_STORE);
        if (stores.length === 0) {
          resolve();
          return;
        }
        const tx = db.transaction(stores, 'readwrite');
        stores.forEach((s) => tx.objectStore(s).clear());
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  } catch {
    // Ignore cleanup errors
  }
  cachedOutbox = [];
  cachedLastSnapshotAt = null;
  emitState();
}

