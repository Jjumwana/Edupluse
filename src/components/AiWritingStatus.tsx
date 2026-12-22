import React from 'react';
import { AlertTriangle, RefreshCw, Sparkles } from 'lucide-react';
import { FormattedAiResponse } from './FormattedAiResponse';

interface AiWritingStatusProps {
  active: boolean;
  writingText?: string;
  label?: string;
  compact?: boolean;
  className?: string;
  errorText?: string | null;
  onRetry?: () => void;
}

export const AiWritingStatus: React.FC<AiWritingStatusProps> = ({
  active,
  writingText = '',
  label = 'Writing...',
  compact = false,
  className = '',
  errorText = null,
  onRetry,
}) => {
  if (!active && !writingText.trim() && !errorText) return null;

  if (errorText && !active) {
    return (
      <div
        className={`rounded-xl border border-rose-200 bg-rose-50/85 text-xs text-rose-900 dark:border-rose-900/50 dark:bg-rose-950/35 dark:text-rose-200 ${
          compact ? 'p-3' : 'p-4'
        } ${className}`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
            <span>{errorText}</span>
          </span>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-rose-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300 dark:hover:bg-rose-900/40"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Retry Writing</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`rounded-xl border border-blue-200/80 bg-blue-50/75 text-xs text-slate-800 dark:border-blue-900/50 dark:bg-blue-950/35 dark:text-slate-100 ${
        compact ? 'p-3' : 'p-4'
      } ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 font-semibold text-blue-700 dark:text-blue-300">
          {active ? (
            <span className="inline-block h-2 w-2 rounded-full bg-blue-600 animate-pulse dark:bg-blue-400" />
          ) : (
            <Sparkles className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          )}
          <span>{active ? label : 'Finished writing'}</span>
        </span>
        {active && (
          <span className="font-mono text-[10px] uppercase tracking-wider text-blue-600/80 dark:text-blue-300/80">
            Live Stream
          </span>
        )}
      </div>
      {writingText.trim() ? (
        <div
          className={`mt-2.5 overflow-y-auto rounded-lg border border-blue-100/90 bg-white/90 p-3 dark:border-blue-900/40 dark:bg-slate-950/80 ${
            compact ? 'max-h-36' : 'max-h-56'
          }`}
        >
          <FormattedAiResponse text={writingText} compact={compact} />
          {active && (
            <span
              aria-hidden="true"
              className="ml-1 inline-block h-3.5 w-1.5 align-middle bg-blue-600 animate-pulse dark:bg-blue-400"
            />
          )}
        </div>
      ) : (
        active && (
          <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            Connecting stream and drafting your response word by word...
          </p>
        )
      )}
    </div>
  );
};
