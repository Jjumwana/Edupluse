import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  GraduationCap,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  Users,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import {
  BrandLogo,
  EDUPULSE_LOADING_VIDEO_SRC as BRAND_LOADING_VIDEO_SRC,
  EDUPULSE_LOGO_SRC,
  EDUPULSE_MOTTO,
} from '../lib/branding';
import {
  clearPortalError,
  PortalErrorDescriptor,
  usePortalOverlayState,
} from '../lib/portalActivityBus';
import { UserProfile, UserRole } from '../types/academic';
import { EduPulseSealLoader } from './EduPulseSealLoader';

export const WELCOME_COMMUNITY_ALEGRIA_SRC = '/src/assets/images/welcome_community_alegria_1796921314020.jpg';
export const EDUPULSE_LOADING_VIDEO_SRC = BRAND_LOADING_VIDEO_SRC;
export const EDUPULSE_NETWORK_ERROR_IMG_SRC = '/assets/aistudio/image_9f23847c.png';

export const EduPulseVideoLoaderOverlay: React.FC<{
  forceVisible?: boolean;
  label?: string;
  subtitle?: string;
}> = ({ forceVisible = false, label, subtitle }) => {
  const overlay = usePortalOverlayState();
  const visible = forceVisible || overlay.showVideoLoader;
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!visible) {
      setElapsedSec(0);
      return;
    }
    const baseTime = overlay.loaderStartedAt || Date.now();
    const tick = () => setElapsedSec(Math.max(0, Math.floor((Date.now() - baseTime) / 1000)));
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [visible, overlay.loaderStartedAt]);

  if (!visible) return null;

  const activeTitle =
    label ||
    (overlay.authPending
      ? 'Verifying Role & Campus Identity'
      : overlay.activeRequestLabel || 'Processing EduPulse Request');

  const activeSubtitle =
    subtitle ||
    (overlay.authPending
      ? 'Checking your institution domain, active role permissions, and synced workspace profile.'
      : 'Syncing campus records and fast AI services. Please wait a moment...');

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-md"
    >
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700/80 dark:bg-slate-900">
        <div className="border-b border-slate-100 p-3 dark:border-slate-800">
          <EduPulseSealLoader
            size="lg"
            showWordmark
            elapsedSec={elapsedSec}
            className="min-h-[210px] w-full border border-slate-200/70 dark:border-slate-800"
          />
        </div>

        <div className="px-6 pb-6 pt-4 text-center">
          <h3 className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white">
            {activeTitle}
          </h3>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{activeSubtitle}</p>
        </div>
      </div>
    </div>
  );
};

export const CampusNetworkErrorCard: React.FC<{
  title?: string;
  message: string;
  code?: string;
  source?: string;
  onRetry?: () => void;
  onReload?: () => void;
  onDismiss?: () => void;
  compact?: boolean;
}> = ({
  title = 'Connection or Service Interrupted',
  message,
  code = 'NET_ERR',
  source,
  onRetry,
  onReload,
  onDismiss,
  compact = false,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopyDiagnostic = () => {
    const snippet = `EduPulse Support Diagnostic | Code: ${code}${source ? ` | Module: ${source}` : ''} | Message: ${message} | Time: ${new Date().toISOString()}`;
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(snippet).then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      }).catch(() => {});
    }
  };

  return (
    <div
      role="alert"
      className={`w-full overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl dark:border-slate-700/80 dark:bg-slate-900 ${
        compact ? 'max-w-xl p-5' : 'max-w-2xl p-6 sm:p-8'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
            <WifiOff className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">
              {title}
            </h2>
            <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
              Connect to Wi-Fi or contact Campus IT Support to resolve
            </p>
          </div>
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss error alert"
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200/80 bg-slate-50 dark:border-slate-800 dark:bg-slate-950/70">
        {!imgFailed ? (
          <img
            src={EDUPULSE_NETWORK_ERROR_IMG_SRC}
            alt="EduPulse network or system alert — check Wi-Fi or contact Campus IT Support"
            onError={() => setImgFailed(true)}
            className={`${compact ? 'max-h-48' : 'max-h-60'} w-full object-contain bg-white`}
          />
        ) : (
          <div className="flex h-40 flex-col items-center justify-center gap-2 p-4 text-center">
            <WifiOff className="h-8 w-8 text-rose-500" />
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Network or Campus Server Unreachable
            </p>
          </div>
        )}
      </div>

      <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-300">
        <p className="font-medium text-slate-900 dark:text-white">{message}</p>
        <div className="mt-3 grid gap-2 border-t border-slate-200/80 pt-3 text-[11px] text-slate-600 dark:border-slate-800 dark:text-slate-400 sm:grid-cols-2">
          <div className="flex items-start gap-2">
            <WifiOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" />
            <span>Verify your campus Wi-Fi or mobile internet is active and connected.</span>
          </div>
          <div className="flex items-start gap-2">
            <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              If Wi-Fi is working, send diagnostic code <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{code}</span> to Campus IT Support.
            </span>
          </div>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Retry Connection</span>
            </button>
          )}
          <button
            type="button"
            onClick={onReload || (() => window.location.reload())}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reload Portal</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopyDiagnostic}
            className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied IT Code' : `Copy Code (${code})`}</span>
          </button>
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              Continue Working
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export const GlobalPortalErrorOverlay: React.FC = () => {
  const overlay = usePortalOverlayState();
  const activeError: PortalErrorDescriptor | null = overlay.activeError;

  if (!activeError) return null;

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm">
      <CampusNetworkErrorCard
        title={activeError.title}
        message={activeError.message}
        code={activeError.code || 'NET_ERR'}
        source={activeError.source}
        onRetry={() => {
          if (activeError.onRetry) {
            activeError.onRetry();
          } else {
            clearPortalError();
          }
        }}
        onDismiss={() => clearPortalError()}
      />
    </div>
  );
};

function getInitials(name: string): string {
  const words = (name || 'EduPulse Member').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return (words[0] || 'EP').slice(0, 2).toUpperCase();
}

export const PostSignInWelcomeModal: React.FC<{
  user: UserProfile;
  open: boolean;
  onContinue: () => void;
  classCount?: number;
}> = ({ user, open, onContinue, classCount = 0 }) => {
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  if (!open) return null;

  const firstName = (user.displayName || user.email.split('@')[0] || 'Member').split(' ')[0];
  const orgDomain = user.orgDomain || user.email.split('@')[1] || 'edupulse.edu';
  const linkedChildCount = user.linkedStudentIds?.length || 0;

  const roleLabel =
    user.role === 'MANAGER'
      ? 'Manager'
      : user.role === 'ADMINISTRATOR'
      ? 'Administrator'
      : user.role === 'TEACHER'
      ? 'Teacher'
      : user.role === 'PARENT'
      ? 'Parent'
      : 'Student';

  const roleTiles: Array<{
    role: UserRole;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { role: 'TEACHER', label: 'Teacher', icon: UserCheck },
    ...(user.role === 'MANAGER'
      ? [{ role: 'MANAGER' as UserRole, label: 'Manager', icon: ShieldCheck }]
      : [{ role: 'ADMINISTRATOR' as UserRole, label: 'Admin', icon: ShieldCheck }]),
    { role: 'PARENT', label: 'Parent', icon: Users },
    { role: 'STUDENT', label: 'Student', icon: GraduationCap },
  ];

  const profileSummary =
    user.role === 'STUDENT'
      ? `${user.gradeLevel || 'Learner'} · ${classCount} class${classCount === 1 ? '' : 'es'}`
      : user.role === 'TEACHER'
      ? `${user.department || 'Faculty'} · ${classCount} class${classCount === 1 ? '' : 'es'}`
      : user.role === 'PARENT'
      ? `Guardian · ${linkedChildCount} linked student${linkedChildCount === 1 ? '' : 's'}`
      : user.role === 'MANAGER'
      ? 'Primary & Trusted IT · Manager Portal'
      : `${user.schoolName || 'Campus Academic Console'} · Admin`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="edupulse-welcome-title"
      className="fixed inset-0 z-[85] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
    >
      <div className="relative w-full max-w-4xl overflow-hidden rounded-[28px] border border-blue-100/90 bg-gradient-to-br from-white via-slate-50/90 to-blue-50/70 shadow-2xl dark:border-slate-700/80 dark:from-[#0B1220] dark:via-[#111B2E] dark:to-[#0f1f3d]">
        {/* Top-right floating circular dismiss button matching mockup */}
        <button
          type="button"
          onClick={onContinue}
          aria-label="Close welcome card"
          className="absolute right-4 top-4 z-20 flex h-9 w-9 items-center justify-center rounded-full border border-slate-200/90 bg-white/95 text-slate-700 shadow-sm transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="grid items-stretch md:grid-cols-12">
          {/* Left Column: Logo, Workspace Hairline, Title, Motto, Role Tiles, Primary CTA */}
          <div className="relative z-10 flex flex-col justify-center px-7 py-7 text-center sm:px-9 sm:py-8 md:col-span-6">
            {/* Original EduPulse Brand Lockup */}
            <div className="flex items-center justify-center">
              <div className="inline-flex items-center justify-center rounded-2xl border border-blue-100 bg-white px-4 py-2 shadow-xs dark:border-slate-700">
                <BrandLogo
                  src={EDUPULSE_LOGO_SRC}
                  alt="EduPulse"
                  className="h-11 w-auto object-contain"
                />
              </div>
            </div>

            {/* Thin Horizontal Rule + Interschool Workspace */}
            <div className="mt-2.5 flex items-center gap-3 px-2">
              <div className="h-px flex-1 bg-gradient-to-r from-transparent via-blue-300/80 to-blue-400/70 dark:via-blue-700/70" />
              <span className="text-[11px] font-semibold tracking-wide text-slate-600 dark:text-slate-300">
                Interschool Workspace
              </span>
              <div className="h-px flex-1 bg-gradient-to-l from-transparent via-blue-300/80 to-blue-400/70 dark:via-blue-700/70" />
            </div>

            {/* Two-tone Display Headline */}
            <h2
              id="edupulse-welcome-title"
              className="mt-4 font-display text-3xl font-extrabold leading-[1.08] tracking-tight text-slate-950 sm:text-4xl dark:text-white"
            >
              Welcome to <span className="block text-blue-600 dark:text-blue-400">EduPulse!</span>
            </h2>

            {/* Signed-in User Greeting */}
            <div className="mt-3 flex items-center justify-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-blue-200 bg-blue-700 text-xs font-bold text-white shadow-xs dark:border-blue-800">
                {user.photoURL && !avatarFailed ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'User'}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarFailed(true)}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <span>{getInitials(user.displayName || user.email)}</span>
                )}
              </div>
              <div className="min-w-0 text-left">
                <div className="truncate text-xs font-bold text-slate-900 dark:text-white">
                  Signed in as {firstName} ({roleLabel})
                </div>
                <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {profileSummary} · @{orgDomain}
                </div>
              </div>
            </div>

            <p className="mt-2.5 text-xs font-medium text-slate-600 dark:text-slate-300">
              {EDUPULSE_MOTTO}
            </p>

            {/* 4 Role Indicator Tiles matching mockup */}
            <div className="mt-5 grid grid-cols-4 gap-2">
              {roleTiles.map((tile) => {
                const Icon = tile.icon;
                const active = user.role === tile.role;
                return (
                  <div
                    key={tile.role}
                    className={`flex flex-col items-center justify-center rounded-2xl border px-1.5 py-2.5 transition ${
                      active
                        ? 'border-blue-500 bg-blue-600 text-white shadow-md shadow-blue-500/25 dark:border-blue-400 dark:bg-blue-600'
                        : 'border-blue-100 bg-blue-50/75 text-slate-700 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-300'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 ${
                        active ? 'text-white' : 'text-blue-700 dark:text-blue-400'
                      }`}
                    />
                    <span className="mt-1 text-[11px] font-semibold leading-none">
                      {tile.label}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Glowing Cobalt Primary CTA matching mockup */}
            <div className="mt-6 flex justify-center">
              <button
                type="button"
                onClick={onContinue}
                className="inline-flex items-center justify-center gap-2.5 rounded-full bg-gradient-to-r from-blue-600 via-blue-600 to-indigo-600 px-8 py-3 text-sm font-bold text-white shadow-lg shadow-blue-600/30 transition hover:from-blue-700 hover:to-indigo-700 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2"
              >
                <span>Get Started</span>
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/20">
                  <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </button>
            </div>
          </div>

          {/* Right Column: Generated Mockup-Inspired Connected Community Alegria Art */}
          <div className="relative flex min-h-[240px] items-end justify-center overflow-hidden bg-gradient-to-b from-blue-50/50 via-indigo-50/40 to-blue-100/60 md:col-span-6 md:min-h-[380px] dark:from-slate-900/40 dark:via-blue-950/30 dark:to-blue-950/60">
            {!heroImgFailed ? (
              <img
                src={WELCOME_COMMUNITY_ALEGRIA_SRC}
                alt="EduPulse connected teacher, administrator, parent, and student community illustration"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="h-full w-full object-cover object-center"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center">
                <div className="flex items-center justify-center rounded-2xl border border-blue-100 bg-white p-3 shadow-sm dark:border-slate-700">
                  <BrandLogo
                    src={EDUPULSE_LOGO_SRC}
                    alt="EduPulse"
                    className="h-14 w-auto object-contain"
                  />
                </div>
                <div className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  {user.schoolName ||
                    (user.role === 'MANAGER'
                      ? 'Manager Portal'
                      : user.role === 'ADMINISTRATOR'
                      ? 'Campus Administration'
                      : 'EduPulse Platform')}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">{EDUPULSE_MOTTO}</p>
              </div>
            )}
            <div className="pointer-events-none absolute inset-y-0 left-0 hidden w-12 bg-gradient-to-r from-white/85 to-transparent md:block dark:from-[#0f1f3d]/85" />
          </div>
        </div>

        {/* Bottom Deep Cobalt Ribbon displaying Official EduPulse Motto */}
        <div className="relative flex items-center justify-center gap-3 bg-gradient-to-r from-blue-900 via-blue-700 to-indigo-800 px-6 py-2.5 text-center text-[10px] font-bold uppercase tracking-[0.22em] text-blue-50 sm:text-[11px]">
          <span className="hidden h-px w-10 bg-blue-300/60 sm:inline-block" />
          <span>Empowering Minds · Uniting Hearts · Building Trust.</span>
          <span className="hidden h-px w-10 bg-blue-300/60 sm:inline-block" />
        </div>
      </div>
    </div>
  );
};
