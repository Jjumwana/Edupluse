import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  AppReleaseActionMode,
  AppReleaseCategory,
  AppReleaseRecord,
  AppReleaseSeverity,
  AppReleaseTargetRole,
  UserProfile,
} from '../types/academic';
import {
  db,
  handleFirestoreError,
  isFirestoreAssertionError,
  isFirestoreOfflineError,
  OperationType,
  recoverFromFirestoreAssertion,
} from './firebase';
import { recordListenerHealth } from './firestoreService';

export function isPermissionDeniedError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return code === 'permission-denied' || msg.includes('missing or insufficient permissions');
}

const COLLECTION_NAME = 'appReleases';

function toEpochMs(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts) {
    try {
      return Number((ts as { toMillis: () => number }).toMillis()) || 0;
    } catch {
      return 0;
    }
  }
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
    return (Number((ts as { seconds: number }).seconds) || 0) * 1000;
  }
  return 0;
}

export function formatReleaseTimestamp(ts: unknown): string {
  const ms = toEpochMs(ts);
  if (!ms) return 'Just now';
  try {
    return new Date(ms).toLocaleString();
  } catch {
    return 'Recently';
  }
}

export interface PublishAppReleaseInput {
  version: string;
  title: string;
  summary: string;
  notes: string[];
  category: AppReleaseCategory;
  severity: AppReleaseSeverity;
  targetRoles: AppReleaseTargetRole[];
  actionMode: AppReleaseActionMode;
  requiresOnline: boolean;
  minSupportedVersion?: string;
}

export interface SubscribeAppReleasesOptions {
  includeArchived?: boolean;
}

export function subscribeAppReleases(
  onData: (releases: AppReleaseRecord[]) => void,
  onError?: (err: Error) => void,
  options?: SubscribeAppReleasesOptions
): () => void {
  const colRef = collection(db, COLLECTION_NAME);
  // Managers can list all releases; non-managers use a single equality filter matching firestore.rules
  const q = options?.includeArchived
    ? query(colRef, limit(25))
    : query(colRef, where('status', '==', 'ACTIVE'), limit(25));
  return onSnapshot(
    q,
    (snap) => {
      const items: AppReleaseRecord[] = [];
      snap.forEach((d) => {
        const raw = d.data() as Omit<AppReleaseRecord, 'id'>;
        items.push({
          id: d.id,
          version: String(raw.version || '2.1.0'),
          title: String(raw.title || 'EduPulse Update'),
          summary: String(raw.summary || ''),
          notes: Array.isArray(raw.notes) ? raw.notes.map((n) => String(n)).slice(0, 20) : [],
          category: raw.category || 'RELEASE_NOTICE',
          severity: raw.severity || 'INFO',
          targetRoles: Array.isArray(raw.targetRoles) && raw.targetRoles.length > 0 ? raw.targetRoles : ['ALL'],
          actionMode: raw.actionMode || 'RELOAD_APP',
          requiresOnline: Boolean(raw.requiresOnline),
          status: raw.status === 'ARCHIVED' ? 'ARCHIVED' : 'ACTIVE',
          minSupportedVersion: raw.minSupportedVersion ? String(raw.minSupportedVersion) : undefined,
          publishedBy: String(raw.publishedBy || ''),
          publishedByName: String(raw.publishedByName || 'Manager'),
          createdAt: raw.createdAt,
          updatedAt: raw.updatedAt,
        });
      });
      items.sort((a, b) => toEpochMs(b.updatedAt || b.createdAt) - toEpochMs(a.updatedAt || a.createdAt));
      recordListenerHealth({
        collection: COLLECTION_NAME,
        status: 'LIVE',
        docCount: items.length,
        lastEventAt: new Date().toISOString(),
      });
      onData(items);
    },
    (error) => {
      if (isFirestoreAssertionError(error)) {
        recoverFromFirestoreAssertion(error);
        return;
      }
      const offline = isFirestoreOfflineError(error);
      const msg = error instanceof Error ? error.message : String(error);
      recordListenerHealth({
        collection: COLLECTION_NAME,
        status: offline ? 'OFFLINE' : 'ERROR',
        docCount: 0,
        lastEventAt: new Date().toISOString(),
        lastError: msg,
      });
      onError?.(error instanceof Error ? error : new Error('Unable to listen for app releases.'));
    }
  );
}

export async function publishAppRelease(
  actor: UserProfile,
  input: PublishAppReleaseInput
): Promise<string> {
  const version = input.version.trim().slice(0, 40);
  const title = input.title.trim().slice(0, 120);
  const summary = input.summary.trim().slice(0, 400);
  const notes = input.notes
    .map((line) => line.trim().slice(0, 240))
    .filter(Boolean)
    .slice(0, 20);
  const targetRoles = Array.from(
    new Set(input.targetRoles.length > 0 ? input.targetRoles : (['ALL'] as AppReleaseTargetRole[]))
  ).slice(0, 6);
  const minSupportedVersion = input.minSupportedVersion?.trim().slice(0, 40);

  if (!version || !title || !summary) {
    throw new Error('Version, title, and summary are required to publish an update.');
  }

  const payload: Record<string, unknown> = {
    version,
    title,
    summary,
    notes,
    category: input.category,
    severity: input.severity,
    targetRoles,
    actionMode: input.actionMode,
    requiresOnline: Boolean(input.requiresOnline),
    status: 'ACTIVE',
    publishedBy: actor.uid,
    publishedByName: (actor.displayName || actor.email || 'EduPulse Manager').slice(0, 120),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (minSupportedVersion) {
    payload.minSupportedVersion = minSupportedVersion;
  }

  try {
    const ref = await addDoc(collection(db, COLLECTION_NAME), payload);
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, COLLECTION_NAME);
    throw error;
  }
}

export async function setAppReleaseStatus(
  releaseId: string,
  status: 'ACTIVE' | 'ARCHIVED'
): Promise<void> {
  try {
    await updateDoc(doc(db, COLLECTION_NAME, releaseId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_NAME}/${releaseId}`);
    throw error;
  }
}

export async function rebroadcastAppRelease(releaseId: string): Promise<void> {
  try {
    await updateDoc(doc(db, COLLECTION_NAME, releaseId), {
      status: 'ACTIVE',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `${COLLECTION_NAME}/${releaseId}`);
    throw error;
  }
}

export async function deleteAppRelease(releaseId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, COLLECTION_NAME, releaseId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `${COLLECTION_NAME}/${releaseId}`);
    throw error;
  }
}
