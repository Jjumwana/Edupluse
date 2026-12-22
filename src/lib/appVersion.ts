export const APP_VERSION = '2.0.0';
export const APP_VERSION_STORAGE_KEY = 'edupulse_app_version';
export const POST_RESET_BANNER_KEY = 'edupulse_post_reset_banner';
export const POST_RESET_DISMISSED_KEY = 'edupulse_post_reset_dismissed';

export interface PostResetBannerState {
  version: string;
  deletedDocs: number;
  resetAt: string;
}

const PRESERVED_PREFIXES = ['firebase:', 'firebaseLocalStorage'];
const PRESERVED_KEYS = new Set([
  'edupulse_theme',
  APP_VERSION_STORAGE_KEY,
  POST_RESET_BANNER_KEY,
  POST_RESET_DISMISSED_KEY,
]);

export function ensureFreshAppVersionCaches(): { upgraded: boolean; previousVersion: string | null } {
  if (typeof window === 'undefined') {
    return { upgraded: false, previousVersion: null };
  }

  let previousVersion: string | null = null;
  try {
    previousVersion = window.localStorage.getItem(APP_VERSION_STORAGE_KEY);
  } catch {
    return { upgraded: false, previousVersion: null };
  }

  if (previousVersion === APP_VERSION) {
    return { upgraded: false, previousVersion };
  }

  try {
    const staleKeys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      if (PRESERVED_KEYS.has(k)) continue;
      if (PRESERVED_PREFIXES.some((prefix) => k.startsWith(prefix))) continue;
      if (
        k.startsWith('edupulse_') ||
        k.startsWith('ab_') ||
        k.startsWith('school_cache_') ||
        k.startsWith('hope_drive_')
      ) {
        staleKeys.push(k);
      }
    }
    staleKeys.forEach((k) => {
      try {
        window.localStorage.removeItem(k);
      } catch {
        // Ignore restricted storage removal errors
      }
    });
    window.localStorage.setItem(APP_VERSION_STORAGE_KEY, APP_VERSION);
  } catch {
    // Non-blocking in private/restricted browser contexts
  }

  // Clear outdated Cache Storage buckets & refresh service workers asynchronously
  if ('caches' in window) {
    window.caches
      .keys()
      .then((keys) => Promise.all(keys.map((k) => window.caches.delete(k).catch(() => false))))
      .catch(() => {});
  }

  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => {
        regs.forEach((reg) => {
          reg.update().catch(() => {});
        });
      })
      .catch(() => {});
  }

  return { upgraded: true, previousVersion };
}

export function markFactoryResetBannerPending(deletedDocs = 0, version = APP_VERSION): void {
  if (typeof window === 'undefined') return;
  try {
    const payload: PostResetBannerState = {
      version,
      deletedDocs: Math.max(0, Math.floor(deletedDocs)),
      resetAt: new Date().toISOString(),
    };
    window.localStorage.setItem(POST_RESET_BANNER_KEY, JSON.stringify(payload));
    window.localStorage.setItem(APP_VERSION_STORAGE_KEY, APP_VERSION);
    window.localStorage.removeItem(POST_RESET_DISMISSED_KEY);
  } catch {
    // Non-blocking
  }
}

export function readPostResetBanner(): PostResetBannerState | null {
  if (typeof window === 'undefined') return null;
  try {
    const urlParams = new URLSearchParams(window.location.search);
    const hasResetParam = urlParams.has('reset');
    const dismissedAt = window.localStorage.getItem(POST_RESET_DISMISSED_KEY);
    const raw = window.localStorage.getItem(POST_RESET_BANNER_KEY);

    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PostResetBannerState>;
      const resetAt = typeof parsed.resetAt === 'string' && parsed.resetAt ? parsed.resetAt : '';
      if (dismissedAt && resetAt && dismissedAt === resetAt && !hasResetParam) {
        return null;
      }
      return {
        version: typeof parsed.version === 'string' && parsed.version ? parsed.version : APP_VERSION,
        deletedDocs: typeof parsed.deletedDocs === 'number' && Number.isFinite(parsed.deletedDocs) ? parsed.deletedDocs : 0,
        resetAt: resetAt || new Date().toISOString(),
      };
    }

    if (hasResetParam) {
      const fallback: PostResetBannerState = {
        version: APP_VERSION,
        deletedDocs: 0,
        resetAt: new Date().toISOString(),
      };
      window.localStorage.setItem(POST_RESET_BANNER_KEY, JSON.stringify(fallback));
      return fallback;
    }

    return null;
  } catch {
    return null;
  }
}

export function dismissPostResetBanner(resetAt?: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (resetAt) {
      window.localStorage.setItem(POST_RESET_DISMISSED_KEY, resetAt);
    }
    window.localStorage.removeItem(POST_RESET_BANNER_KEY);
    if (window.location.search.includes('reset=')) {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.delete('reset');
      nextUrl.searchParams.delete('v');
      window.history.replaceState({}, '', `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
    }
  } catch {
    // Non-blocking
  }
}
