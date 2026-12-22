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
    <div className="space-y-4">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              <Lock className="w-3.5 h-3.5" />
              <span>Optional Institutional Feature · Preview Mode</span>
              <span className="text-slate-400 dark:text-slate-500">·</span>
              <span className="text-slate-600 dark:text-slate-300">
                Current Plan: {entitlements?.planLabel || 'Free Core Platform'}
              </span>
            </div>
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white tracking-tight">
              {featureTitle}
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {featureDescription}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Core learning, classes, attendance, notes, and parent portals stay RWF 0 forever for students, teachers, and parents.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row lg:flex-col gap-2 shrink-0 min-w-[230px]">
            <button
              type="button"
              disabled={submitting !== null}
              onClick={() => void handleUpgrade('INTRO_SCHOOL')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition-colors disabled:opacity-60"
            >
              <Sparkles className="w-4 h-4" />
              <span className="tabular-nums">
                {submitting === 'INTRO_SCHOOL' ? 'Submitting...' : 'Request Plan (RWF 50,000/mo)'}
              </span>
            </button>
            <button
              type="button"
              disabled={submitting !== null}
              onClick={() => void handleUpgrade('FREE_PILOT')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold transition-colors disabled:opacity-60"
            >
              <span>{submitting === 'FREE_PILOT' ? 'Sending...' : 'Request 1-Month Free Pilot'}</span>
            </button>
            {onOpenSubscription && (
              <button
                type="button"
                onClick={onOpenSubscription}
                className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline pt-1"
              >
                <span>Open My School Subscription & Support</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {bullets.length > 0 && (
          <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-slate-600 dark:text-slate-300">
            {bullets.slice(0, 3).map((b, i) => (
              <div key={i} className="flex items-start gap-2">
                <CheckCircle2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <span>{b}</span>
              </div>
            ))}
          </div>
        )}

        {requested && (
          <div className="mt-4 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{requested}</span>
          </div>
        )}
      </div>

      {/* Non-interactive structured preview of the underlying capability */}
      <div className="relative rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="pointer-events-none select-none opacity-65 saturate-75">
          {children}
        </div>
      </div>
    </div>
  );
};
