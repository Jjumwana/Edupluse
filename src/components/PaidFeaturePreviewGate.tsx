import React, { useState } from 'react';
import { Lock, ArrowUpRight, Sparkles, CheckCircle2 } from 'lucide-react';
import type { CampusEntitlements } from '../types/academic';

interface PaidFeaturePreviewGateProps {
  unlocked: boolean;
  entitlements?: CampusEntitlements;
  featureTitle: string;
  featureDescription: string;
  bullets?: string[];
  onRequestUpgrade?: (requestedTier: 'FREE_PILOT' | 'INTRO_SCHOOL', featureName: string) => Promise<void> | void;
  onOpenSubscription?: () => void;
  children: React.ReactNode;
}

export const PaidFeaturePreviewGate: React.FC<PaidFeaturePreviewGateProps> = ({
  unlocked,
  entitlements,
  featureTitle,
  featureDescription,
  bullets = [],
  onRequestUpgrade,
  onOpenSubscription,
  children,
}) => {
  const [submitting, setSubmitting] = useState<'FREE_PILOT' | 'INTRO_SCHOOL' | null>(null);
  const [requested, setRequested] = useState<string | null>(null);

  if (unlocked) {
    return <>{children}</>;
  }

  const handleUpgrade = async (tier: 'FREE_PILOT' | 'INTRO_SCHOOL') => {
    if (!onRequestUpgrade) {
      onOpenSubscription?.();
      return;
    }
    setSubmitting(tier);
    try {
      await onRequestUpgrade(tier, featureTitle);
      setRequested(
        tier === 'FREE_PILOT'
          ? '1-Month Free Pilot request queued in School Pilot Pipeline.'
          : 'Institutional Support Plan (RWF 50,000/mo) upgrade request queued.'
      );
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div className="w-full space-y-3">
      <div className="@container w-full overflow-hidden rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <div className="flex flex-col gap-4 @[680px]:flex-row @[680px]:items-center @[680px]:justify-between @[680px]:gap-6">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span>Optional Institutional Feature · Preview Mode</span>
              <span aria-hidden="true" className="text-slate-400 dark:text-slate-500">
                ·
              </span>
              <span className="text-slate-600 dark:text-slate-300">
                Current Plan: {entitlements?.planLabel || 'Free Core Platform'}
              </span>
            </div>
            <h3 className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white @[680px]:text-lg">
              {featureTitle}
            </h3>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 @[680px]:text-sm">
              {featureDescription}
            </p>
            <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              Core learning, classes, attendance, notes, and parent portals stay RWF 0 forever for students, teachers, and parents.
            </p>
          </div>

          <div className="grid w-full grid-cols-1 gap-2 @[540px]:grid-cols-2 @[680px]:flex @[680px]:w-[284px] @[680px]:shrink-0 @[680px]:flex-col">
            <button
              type="button"
              disabled={submitting !== null}
              onClick={() => void handleUpgrade('INTRO_SCHOOL')}
              className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-blue-600 px-3.5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4 shrink-0" />
              <span className="tabular-nums">
                {submitting === 'INTRO_SCHOOL' ? 'Submitting...' : 'Request Plan (RWF 50,000/mo)'}
              </span>
            </button>
            <button
              type="button"
              disabled={submitting !== null}
              onClick={() => void handleUpgrade('FREE_PILOT')}
              className="inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              <span>{submitting === 'FREE_PILOT' ? 'Sending...' : 'Request 1-Month Free Pilot'}</span>
            </button>
            {onOpenSubscription && (
              <button
                type="button"
                onClick={onOpenSubscription}
                className="inline-flex w-full items-center justify-center gap-1.5 pt-0.5 text-center text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400 @[540px]:col-span-2"
              >
                <span>Open My School Subscription &amp; Support</span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
              </button>
            )}
          </div>
        </div>

        {bullets.length > 0 && (
          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-200 pt-4 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300 @[560px]:grid-cols-3">
            {bullets.slice(0, 3).map((b, i) => (
              <div key={i} className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
                <span>{b}</span>
              </div>
            ))}
          </div>
        )}

        {requested && (
          <div className="mt-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{requested}</span>
          </div>
        )}
      </div>

      {/* Non-interactive structured preview of the underlying capability */}
      <div className="relative w-full overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
        <div className="pointer-events-none select-none opacity-65 saturate-75">
          {children}
        </div>
      </div>
    </div>
  );
};
