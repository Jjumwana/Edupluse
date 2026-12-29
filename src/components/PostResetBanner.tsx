import React, { useState } from 'react';
import { CheckCircle2, RefreshCw, X } from 'lucide-react';
import {
  APP_VERSION,
  dismissPostResetBanner,
  PostResetBannerState,
  readPostResetBanner,
} from '../lib/appVersion';

interface PostResetBannerProps {
  externalResetAt?: string | null;
}

export const PostResetBanner: React.FC<PostResetBannerProps> = ({ externalResetAt }) => {
  const [banner, setBanner] = useState<PostResetBannerState | null>(() => readPostResetBanner());
  const [dismissedRemote, setDismissedRemote] = useState(false);

  const activeBanner: PostResetBannerState | null =
    banner ||
    (!dismissedRemote && externalResetAt
      ? {
          version: APP_VERSION,
          deletedDocs: 0,
          resetAt: externalResetAt,
        }
      : null);

  if (!activeBanner) return null;

  const formattedTime = (() => {
    try {
      const d = new Date(activeBanner.resetAt);
      if (Number.isNaN(d.getTime())) return '';
      return d.toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  })();

  const handleDismiss = () => {
    dismissPostResetBanner(activeBanner.resetAt);
    setBanner(null);
    setDismissedRemote(true);
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="relative z-40 border-b border-slate-800 bg-slate-900 text-white transition-colors dark:border-slate-800 dark:bg-slate-950"
    >
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 text-xs sm:px-6">
        <div className="flex min-w-0 items-start gap-2.5 sm:items-center">
          <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-blue-500/20 text-blue-300 sm:mt-0">
            <CheckCircle2 className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0 leading-relaxed">
            <span className="font-semibold text-white">
              System freshly reset · EduPulse{' '}
              <span className="font-mono tabular-nums">v{activeBanner.version}</span>
            </span>
            <span className="mx-1.5 text-slate-500">·</span>
            <span className="text-slate-300">
              Stale caches cleared and open verified sign-in is enabled.
              {activeBanner.deletedDocs > 0
                ? ` (${activeBanner.deletedDocs.toLocaleString()} records purged.)`
                : ''}
              {formattedTime ? ` Updated ${formattedTime}.` : ''}
            </span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-slate-200 transition hover:bg-slate-700"
          >
            <RefreshCw className="h-3 w-3" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Dismiss reset status banner"
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
