import React, { useEffect, useState } from 'react';
import {
  BrandLogo,
  EDUPULSE_LOADING_VIDEO_SRC,
  EDUPULSE_LOGO_SRC,
  EDUPULSE_MOTTO,
} from '../lib/branding';

function isReducedMotionActive(): boolean {
  if (typeof window === 'undefined') return false;
  const calm = typeof document !== 'undefined' && document.documentElement.classList.contains('calm');
  const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  return Boolean(calm || mq);
}

export const EduPulseSealLoader: React.FC<{
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  showProgressBar?: boolean;
  elapsedSec?: number;
  className?: string;
}> = ({
  size = 'lg',
  showWordmark = true,
  showProgressBar = false,
  elapsedSec,
  className = '',
}) => {
  const [videoFailed, setVideoFailed] = useState(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => isReducedMotionActive());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const sync = () => setReducedMotion(isReducedMotionActive());
    sync();
    mq?.addEventListener?.('change', sync);
    const observer =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(sync)
        : null;
    if (observer && typeof document !== 'undefined') {
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    }
    return () => {
      mq?.removeEventListener?.('change', sync);
      observer?.disconnect();
    };
  }, []);

  const stageSizeClass =
    size === 'sm'
      ? 'h-32 w-56'
      : size === 'md'
      ? 'h-40 w-72'
      : 'h-48 w-full max-w-[360px]';

  const ringSizeClass =
    size === 'sm'
      ? 'h-24 w-24 p-3'
      : size === 'md'
      ? 'h-28 w-28 p-3.5'
      : 'h-32 w-32 p-4';

  const barWidthClass = size === 'sm' ? 'w-44' : size === 'md' ? 'w-56' : 'w-64';
  const showFallbackRing = videoFailed || reducedMotion;

  return (
    <div
      className={`relative flex flex-col items-center justify-center overflow-hidden rounded-2xl bg-white px-5 py-4 text-slate-900 ${className}`}
    >
      {typeof elapsedSec === 'number' && (
        <div className="absolute right-3 top-3 z-10 rounded-md border border-slate-200 bg-white/95 px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums text-slate-700 shadow-xs">
          {elapsedSec}s
        </div>
      )}

      {/* Seamless White Animation Stage playing uploaded MP4 */}
      <div className={`relative flex items-center justify-center overflow-hidden bg-white ${stageSizeClass}`}>
        {!showFallbackRing ? (
          <video
            src={EDUPULSE_LOADING_VIDEO_SRC}
            autoPlay
            muted
            loop
            playsInline
            preload="auto"
            onError={() => setVideoFailed(true)}
            aria-label="EduPulse animated logo loader"
            className="h-full w-full scale-[1.06] object-contain"
          />
        ) : (
          <div
            className={`flex items-center justify-center rounded-full border-[3px] border-blue-600/85 bg-white shadow-sm ${ringSizeClass}`}
          >
            <BrandLogo
              src={EDUPULSE_LOGO_SRC}
              alt="EduPulse"
              className="h-full w-full object-contain"
            />
          </div>
        )}
      </div>

      {showWordmark && (
        <p className="relative mt-1.5 text-center text-[11px] font-semibold tracking-[0.04em] text-slate-600">
          {EDUPULSE_MOTTO}
        </p>
      )}

      {showProgressBar && (
        <div
          className={`edupulse-progress-track mt-3 h-1.5 bg-slate-100 ${barWidthClass}`}
          aria-hidden="true"
        >
          <div className="edupulse-progress-bar" />
        </div>
      )}
    </div>
  );
};
