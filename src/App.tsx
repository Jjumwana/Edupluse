import { useEffect, useState } from 'react';
import { ArrowLeft, LogOut, ShieldAlert } from 'lucide-react';
import { AppUpdateToastBanner } from './components/AppUpdateBanner';
import { PortalShell } from './components/PortalShell';
import { PostResetBanner } from './components/PostResetBanner';
import { EduPulseVideoLoaderOverlay } from './components/PortalStatusOverlays';
import { LegalDocumentContent, PublicPages, PublicPageView } from './components/PublicPages';
import {
  logoutSchoolSession,
  readCachedUserProfile,
  subscribeSchoolAuth,
  testFirestoreConnection,
  waitForAuthPopupSettled,
} from './lib/firebase';
import { ensureSchoolUserProfile } from './lib/firestoreService';
import { detectAccountIdentity } from './lib/policyEngine';
import { isConnectivityOrServerFailure, reportPortalError, setAuthVerificationPending } from './lib/portalActivityBus';
import { UserProfile } from './types/academic';

const VIEW_TO_PATH: Record<PublicPageView, string> = {
  landing: '/',
  login: '/login',
  privacy: '/privacy',
  terms: '/terms',
  aup: '/aup',
  help: '/help',
};

function pathToPublicView(pathname: string): PublicPageView {
  if (pathname === '/privacy') return 'privacy';
  if (pathname === '/terms') return 'terms';
  if (pathname === '/aup') return 'aup';
  if (pathname === '/help') return 'help';
  if (pathname === '/login') return 'login';
  return 'landing';
}

function isDirectLegalPath(view: PublicPageView): view is 'privacy' | 'terms' | 'aup' {
  return view === 'privacy' || view === 'terms' || view === 'aup';
}

export default function App() {
  const [dark, setDark] = useState<boolean>(() =>
    typeof window === 'undefined' ? false : window.localStorage.getItem('edupulse_theme') === 'dark'
  );
  const [publicView, setPublicView] = useState<PublicPageView>(() =>
    typeof window !== 'undefined' ? pathToPublicView(window.location.pathname) : 'landing'
  );
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [domainError, setDomainError] = useState<string | null>(null);

  const navigatePublic = (view: PublicPageView) => {
    setPublicView(view);
    if (typeof window !== 'undefined') {
      const targetPath = VIEW_TO_PATH[view] || '/';
      if (window.location.pathname !== targetPath) {
        window.history.pushState({}, '', targetPath);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('edupulse_theme', dark ? 'dark' : 'light');
    }
  }, [dark]);

  useEffect(() => {
    const onPop = () => {
      setPublicView(pathToPublicView(window.location.pathname));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    let disposed = false;
    let authRunSeq = 0;
    // Delay background connectivity probe slightly so it never races the critical sign-in read
    const probeTimer = window.setTimeout(() => {
      if (!disposed) {
        void testFirestoreConnection().catch(() => ({ ok: false }));
      }
    }, 900);
    setAuthVerificationPending(true, 'Checking session...');

    const unsub = subscribeSchoolAuth(
      async (authUser) => {
        const runId = ++authRunSeq;
        if (!authUser) {
          if (!disposed) {
            setUserProfile(null);
            setAuthReady(true);
            setAuthVerificationPending(false);
          }
          return;
        }

        // Fast cached load for returning verified users
        const cached = readCachedUserProfile(authUser.uid);
        const authEmail = (authUser.email || '').toLowerCase();
        const usedCache = Boolean(
          cached && cached.status === 'ACTIVE' && cached.email.toLowerCase() === authEmail
        );
        if (usedCache && cached && !disposed && authRunSeq === runId) {
          setUserProfile(cached as UserProfile);
          setDomainError(null);
          setAuthReady(true);
          if (typeof window !== 'undefined' && window.location.pathname === '/login') {
            window.history.replaceState({}, '', '/');
          }
          setAuthVerificationPending(true, 'Refreshing profile...');
        } else if (!disposed) {
          setAuthVerificationPending(true, 'Verifying campus profile...');
        }

        try {
          const profile = await ensureSchoolUserProfile(authUser);
          if (disposed || authRunSeq !== runId) return;
          setUserProfile((prev) => {
            if (
              prev &&
              prev.uid === profile.uid &&
              prev.role === profile.role &&
              prev.status === profile.status &&
              prev.schoolId === profile.schoolId &&
              prev.schoolName === profile.schoolName &&
              prev.displayName === profile.displayName &&
              prev.photoURL === profile.photoURL &&
              JSON.stringify(prev.linkedStudentIds || []) ===
                JSON.stringify(profile.linkedStudentIds || [])
            ) {
              return prev;
            }
            return profile;
          });
          setDomainError(null);
          if (typeof window !== 'undefined' && window.location.pathname === '/login') {
            window.history.replaceState({}, '', '/');
          }
        } catch (err: unknown) {
          if (disposed || authRunSeq !== runId) return;
          const errMessage =
            err instanceof Error
              ? err.message
              : 'Unable to load your EduPulse school profile. Please try again.';
          const transientOffline = isConnectivityOrServerFailure(err);

          // Do not kick out a verified user already running from valid cache during a transient offline blip
          if (usedCache && transientOffline) {
            setAuthReady(true);
            setAuthVerificationPending(false);
            return;
          }

          setDomainError(errMessage);
          if (transientOffline) {
            reportPortalError({
              title: 'Sign-In Verification Interrupted',
              message: errMessage,
              code: 'AUTH_VERIFY_ERR',
              category: 'NETWORK',
              source: 'Role Authenticator',
              onRetry: () => window.location.reload(),
            });
          }
          await waitForAuthPopupSettled();
          await logoutSchoolSession();
          if (!disposed && authRunSeq === runId) {
            setUserProfile(null);
          }
        } finally {
          if (!disposed && authRunSeq === runId) {
            setAuthReady(true);
            setAuthVerificationPending(false);
          }
        }
      },
      (reason) => {
        ++authRunSeq;
        if (!disposed) {
          setDomainError(reason);
          navigatePublic('login');
          setUserProfile(null);
          setAuthReady(true);
          setAuthVerificationPending(false);
        }
      }
    );

    return () => {
      disposed = true;
      window.clearTimeout(probeTimer);
      setAuthVerificationPending(false);
      unsub();
    };
  }, []);

  // Always serve direct crawler-accessible legal pages (/privacy, /terms, /aup) cleanly
  if (isDirectLegalPath(publicView) && userProfile) {
    return (
      <div className="glass-canvas hero-grid-bg min-h-screen px-4 py-10 sm:px-6">
        <div className="mx-auto max-w-3xl glass-card p-7 sm:p-9">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-5 dark:border-slate-800">
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              {publicView === 'privacy'
                ? 'Privacy & Data Protection Policy'
                : publicView === 'terms'
                ? 'Terms of Service'
                : 'Acceptable Use Policy'}
            </h1>
            <button
              type="button"
              onClick={() => navigatePublic('landing')}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Return to EduPulse Portal</span>
            </button>
          </div>
          <div className="mt-6">
            <LegalDocumentContent section={publicView} />
          </div>
        </div>
        <AppUpdateToastBanner />
      </div>
    );
  }

  if (!authReady && !isDirectLegalPath(publicView) && publicView !== 'help') {
    return (
      <div className="glass-canvas hero-grid-bg min-h-screen">
        <EduPulseVideoLoaderOverlay forceVisible label="Checking EduPulse session..." />
        <div className="mx-auto flex min-h-screen max-w-5xl flex-col px-6 pt-16">
          <div className="h-8 w-44 rounded-lg bg-slate-200/70 dark:bg-slate-800/70 animate-pulse motion-reduce:animate-none" />
          <div className="mt-6 grid gap-4 sm:grid-cols-3">
            <div className="h-28 rounded-xl bg-slate-200/60 dark:bg-slate-800/60 animate-pulse motion-reduce:animate-none" />
            <div className="h-28 rounded-xl bg-slate-200/60 dark:bg-slate-800/60 animate-pulse motion-reduce:animate-none" />
            <div className="h-28 rounded-xl bg-slate-200/60 dark:bg-slate-800/60 animate-pulse motion-reduce:animate-none" />
          </div>
          <div className="mt-4 h-64 rounded-xl bg-slate-200/50 dark:bg-slate-800/50 animate-pulse motion-reduce:animate-none" />
        </div>
      </div>
    );
  }

  if (!userProfile) {
    return (
      <>
        <PostResetBanner />
        <PublicPages
          view={publicView}
          onNavigate={navigatePublic}
          domainError={domainError}
          onClearError={() => setDomainError(null)}
          dark={dark}
          onToggleDark={() => setDark((d) => !d)}
        />
        <AppUpdateToastBanner />
      </>
    );
  }

  if (userProfile.status !== 'ACTIVE') {
    const identity = detectAccountIdentity({
      email: userProfile.email,
      fallbackProvider: userProfile.authProvider,
      fallbackAccountKind: userProfile.accountKind,
      fallbackOrgDomain: userProfile.orgDomain,
    });
    return (
      <div className="glass-canvas hero-grid-bg flex min-h-screen items-center justify-center p-6">
        <div className="glass-card w-full max-w-lg p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-950/40 dark:text-amber-400">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <h1 className="mt-4 font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Account Status: {userProfile.status}
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Your EduPulse account (<span className="font-mono">{userProfile.email}</span>) is currently marked{' '}
            <strong>{userProfile.status}</strong> by an administrator. Interactive modules, Gemini AI Studio, and
            Workspace sync are paused until your status returns to <strong>ACTIVE</strong>.
          </p>
          <div className="mt-5 divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-slate-50/70 text-left text-xs text-slate-700 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="text-slate-500 dark:text-slate-400">Account Type</span>
              <span className="font-semibold text-slate-900 dark:text-white">{identity.accountKind}</span>
            </div>
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="text-slate-500 dark:text-slate-400">Organization Domain</span>
              <span className="font-mono font-medium text-slate-900 dark:text-white">{identity.orgDomain}</span>
            </div>
            {userProfile.policyStatusReason && (
              <div className="px-4 py-2.5">
                <span className="text-slate-500 dark:text-slate-400">Policy Note:</span>{' '}
                <span>{userProfile.policyStatusReason}</span>
              </div>
            )}
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => navigatePublic('privacy')}
              className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Privacy Policy
            </button>
            <button
              type="button"
              onClick={() => logoutSchoolSession()}
              className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
        <AppUpdateToastBanner />
      </div>
    );
  }

  return (
    <>
      <PostResetBanner />
      <PortalShell user={userProfile} dark={dark} onToggleDark={() => setDark((d) => !d)} />
    </>
  );
}
