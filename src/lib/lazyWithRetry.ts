import React from 'react';

const CHUNK_RELOAD_KEY = 'edupulse_chunk_reload_ts';
const CHUNK_RELOAD_COOLDOWN_MS = 120_000;
const RETRY_DELAY_MS = 400;

export function isDynamicImportError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error || '');
  const name = error instanceof Error ? error.name : '';
  return (
    name === 'ChunkLoadError' ||
    /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk [\w-]+ failed|Failed to load module script/i.test(
      msg
    )
  );
}

let chunkReloadInFlight = false;

export function canAutoReloadForChunkError(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const lastTs = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0');
    return !lastTs || Date.now() - lastTs > CHUNK_RELOAD_COOLDOWN_MS;
  } catch {
    return false;
  }
}

export function triggerSafeChunkReload(): boolean {
  if (typeof window === 'undefined' || chunkReloadInFlight) return false;
  if (!canAutoReloadForChunkError()) return false;
  chunkReloadInFlight = true;
  try {
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
  } catch {
    // Ignore storage quota / privacy mode errors
  }

  const doReload = () => {
    window.location.reload();
  };

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator && import.meta.env.DEV) {
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {})
      .finally(doReload);
    return true;
  }

  doReload();
  return true;
}

/**
 * Wraps React.lazy with one automatic retry after a brief delay.
 * If the module still fails to fetch (e.g. stale build hash or restarted dev server),
 * triggers a single cooldown-guarded page reload to pull fresh module URLs.
 */
export function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return React.lazy(async () => {
    try {
      return await factory();
    } catch (firstError) {
      if (!isDynamicImportError(firstError)) {
        throw firstError;
      }
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      try {
        return await factory();
      } catch (secondError) {
        if (isDynamicImportError(secondError)) {
          const reloaded = triggerSafeChunkReload();
          if (reloaded) {
            // Keep Suspense showing smoothly while browser reloads
            return new Promise<{ default: T }>(() => {});
          }
        }
        throw secondError;
      }
    }
  });
}
