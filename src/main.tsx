import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { AlertTriangle, ExternalLink, X } from 'lucide-react';
import App from './App.tsx';
import './index.css';
import { ErrorBoundary } from './components/ErrorBoundary';
import { EduPulseVideoLoaderOverlay, GlobalPortalErrorOverlay } from './components/PortalStatusOverlays';
import { isConnectivityOrServerFailure, reportPortalError, setBrowserOfflineState } from './lib/portalActivityBus';
import { ensureFreshAppVersionCaches } from './lib/appVersion';
import { initAppUpdateEngine } from './lib/appUpdateEngine';
import { isFirestoreAssertionError, recoverFromFirestoreAssertion } from './lib/firebase';
import { isDynamicImportError, triggerSafeChunkReload } from './lib/lazyWithRetry';

declare global {
  interface Window {
    gm_authFailure?: () => void;
  }
}

if (typeof window !== 'undefined') {
  if (import.meta.env.DEV && 'serviceWorker' in navigator) {
    void navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all(regs.map((r) => r.unregister())))
      .catch(() => {});
    if ('caches' in window) {
      void caches
        .keys()
        .then((keys) =>
          Promise.all(
            keys
              .filter((k) => /workbox|vite-pwa|precache|edupulse-dev/i.test(k))
              .map((k) => caches.delete(k))
          )
        )
        .catch(() => {});
    }
  }
  ensureFreshAppVersionCaches();
  initAppUpdateEngine();

  window.gm_authFailure = () => {
    window.dispatchEvent(
      new CustomEvent('gmp-quota-exceeded', {
        detail: {
          reason: 'auth',
          message:
            'Google Maps rejected authentication or referrer restrictions for this key.',
        },
      })
    );
  };

  window.addEventListener('error', (e) => {
    const candidate = e.error || e.message;
    if (isFirestoreAssertionError(candidate)) {
      e.preventDefault();
      recoverFromFirestoreAssertion(candidate);
      return;
    }
    if (isDynamicImportError(candidate) && triggerSafeChunkReload()) {
      e.preventDefault();
    }
  });

  window.addEventListener('unhandledrejection', (e) => {
    const reason = e.reason;
    if (isFirestoreAssertionError(reason)) {
      e.preventDefault();
      recoverFromFirestoreAssertion(reason);
      return;
    }
    if (isDynamicImportError(reason) && triggerSafeChunkReload()) {
      e.preventDefault();
      return;
    }
    const msg = reason instanceof Error ? reason.message : String(reason || '');
    const stack = (reason instanceof Error && reason.stack) || '';
    if (
      (msg.includes('Pending promise was never set') &&
        (stack.includes('PopupOperation') || msg.includes('INTERNAL ASSERTION FAILED'))) ||
      /ResizeObserver loop|cancelled-popup-request|The user aborted a request|AbortError/i.test(msg)
    ) {
      e.preventDefault();
    }
  });

  const origConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    const joined = args.map((a) => String(a ?? '')).join(' ');
    if (isFirestoreAssertionError(joined)) {
      recoverFromFirestoreAssertion(joined);
      return;
    }
    origConsoleError.apply(console, args);
    // Never treat generic browser localStorage/IndexedDB DOMException QuotaExceededError as a Google Maps failure
    const isMapsQuota = joined.includes('OverQuotaMapError');
    const isMapsAuthOrKey =
      joined.includes('InvalidKeyMapError') ||
      joined.includes('RefererNotAllowedMapError') ||
      joined.includes('BillingNotEnabledMapError') ||
      joined.includes('ApiNotActivatedMapError') ||
      joined.includes('ApiProjectMapError');

    if (isMapsQuota) {
      window.dispatchEvent(
        new CustomEvent('gmp-quota-exceeded', {
          detail: {
            reason: 'quota',
            message: 'Google Maps Platform quota reached for map tiles or Places queries.',
          },
        })
      );
    } else if (isMapsAuthOrKey) {
      window.dispatchEvent(
        new CustomEvent('gmp-quota-exceeded', {
          detail: {
            reason: 'key',
            message: 'Google Maps API key restriction or project activation issue detected.',
          },
        })
      );
    }
  };
}

function RootShell() {
  const [mapsNotice, setMapsNotice] = useState<{ reason: string; message: string } | null>(null);

  useEffect(() => {
    const onQuota = (ev: Event) => {
      const detail = (ev as CustomEvent<{ reason?: string; message?: string }>).detail;
      setMapsNotice({
        reason: detail?.reason || 'quota',
        message:
          detail?.message ||
          'Google Maps Platform quota reached. You can retry or switch to your own Google Cloud project in AI Studio.',
      });
    };
    const onCleared = () => setMapsNotice(null);
    const onOffline = () => setBrowserOfflineState(true);
    const onOnline = () => setBrowserOfflineState(false);
    const onUnhandled = (e: PromiseRejectionEvent) => {
      const reason = e.reason;
      const msg = reason instanceof Error ? reason.message : String(reason || '');
      if (
        !/ResizeObserver|WebSocket|vite|hmr|\/api\/ai\/|AI Tutor|AI stream|Notes Chat|Hope AI/i.test(msg) &&
        isConnectivityOrServerFailure(reason)
      ) {
        reportPortalError({
          title: 'Network or Campus Service Error',
          message:
            msg ||
            'A connection interruption occurred while reaching EduPulse services. Check Wi-Fi or contact Campus IT Support.',
          code: 'NET_REJECT',
          category: 'NETWORK',
          source: 'Portal Network Monitor',
        });
      }
    };

    window.addEventListener('gmp-quota-exceeded', onQuota);
    window.addEventListener('gmp-quota-cleared', onCleared);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    window.addEventListener('unhandledrejection', onUnhandled);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', onQuota);
      window.removeEventListener('gmp-quota-cleared', onCleared);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('unhandledrejection', onUnhandled);
    };
  }, []);

  return (
    <ErrorBoundary>
      <EduPulseVideoLoaderOverlay />
      <GlobalPortalErrorOverlay />
      {mapsNotice && (
        <div
          role="alert"
          className="sticky top-0 z-50 border-b border-amber-300 bg-amber-50 px-4 py-2.5 text-amber-950 shadow-sm dark:border-amber-800 dark:bg-amber-950/95 dark:text-amber-100"
        >
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                <strong>
                  {mapsNotice.reason === 'quota'
                    ? 'Google Maps quota reached'
                    : 'Google Maps key or activation issue'}
                </strong>{' '}
                — {mapsNotice.message}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-amber-400 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-900/60 dark:text-amber-100"
              >
                <span>Maps Setup Guide</span>
                <ExternalLink className="h-3 w-3" />
              </a>
              <button
                type="button"
                onClick={() => setMapsNotice(null)}
                className="rounded-lg p-1 text-amber-700 hover:bg-amber-200/70 dark:text-amber-300 dark:hover:bg-amber-900"
                aria-label="Dismiss Google Maps notice"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
      <App />
    </ErrorBoundary>
  );
}

createRoot(document.getElementById('root')!).render(<RootShell />);
