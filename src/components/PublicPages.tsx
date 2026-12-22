import React, { useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  GraduationCap,
  HardDrive,
  HeartHandshake,
  HelpCircle,
  Lightbulb,
  Lock,
  Moon,
  QrCode,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Users,
} from 'lucide-react';
import {
  DEFAULT_RWF_PER_USD,
  formatBusinessMoney,
} from '../lib/firestoreService';
import { DetectedDomainInstitution } from '../types/academic';
import { BrandLogo, EDUPULSE_LOGO_SRC, EDUPULSE_MOTTO } from '../lib/branding';
import {
  GOOGLE_OAUTH_CLIENT_ID,
  OAUTH_VERIFICATION_FLAG,
  ORG_ADMIN_POLICY_FLAG,
  PROVIDER_SETUP_FLAG,
  SCHOOL_DOMAIN,
  signInWithSchoolGoogle,
  signInWithSchoolMicrosoft,
} from '../lib/firebase';
import { GOOGLE_ADMIN_APP_ACCESS_URL } from '../lib/workspace';
import { PWAInstallButton } from './PWAComponents';
import { BrandedQrOutreachCard } from './BrandedQrCard';
import {
  CampusEditorialArtwork,
  DomainCharacterBrand,
  MemphisIllustration,
  MemphisScene,
  TabHeroBanner,
} from './MemphisIllustration';

export type PublicPageView = 'landing' | 'login' | 'privacy' | 'terms' | 'aup' | 'help';

const VERIFICATION_JUSTIFICATION_TEXT = `EduPulse — Inter-School Digital Ecosystem (${SCHOOL_DOMAIN})
OAuth Client ID: ${GOOGLE_OAUTH_CLIENT_ID}

Least-Privilege Scope Summary for Institutional Workspace Administrators:
Sign-In (Identity Only — Open for Verified Org Accounts in Testing & Build Mode):
- openid, profile, email only. Zero broad Drive/Gmail scopes requested on login.
Tier 1 (Incremental Minimal Core Scopes):
1. Google Drive (drive.file): Minimal app-created/user-picked file access via Google Picker (with automatic step-down fallback if restricted).
2. Google Calendar (calendar.events): View upcoming school terms/events and export confirmed assignment deadlines or campus schedules.
3. Google Docs & Forms (documents, forms.body, forms.responses.readonly): Read attached syllabus docs, export study guides, and build/grade Classroom quizzes.
4. Google Tasks (tasks): Sync student StudyFlow revision tasks.
5. Google Classroom (courses.readonly, coursework.students, announcements, rosters.readonly, student-submissions.students.readonly): Sync classes/rosters, publish announcements, and review submissions.

Tier 2 (Optional Staff Communications — Admin Policy Opt-In):
6. Gmail & Chat (gmail.readonly, gmail.send, chat.spaces.readonly, chat.messages.readonly, chat.messages.create): Optional staff comms inside SchoolConnect / Notice Bot with explicit confirmation modals.

User Data Policy: EduPulse keeps OAuth tokens strictly in browser memory during the active session, performs zero background scraping, and complies fully with Limited Use requirements.`;

const WORKSPACE_ROLES: Array<{
  id: 'student' | 'teacher' | 'admin';
  label: string;
  title: string;
  scene: MemphisScene;
  desc: string;
}> = [
  {
    id: 'student',
    label: 'Student',
    title: 'Student Academic Workspace',
    scene: 'public_student',
    desc: 'My Learning, StudyFlow + Google Tasks, SmartAttend QR check-in, StudentWell private journal, Digital Library, and Socratic AI Tutor.',
  },
  {
    id: 'teacher',
    label: 'Teacher',
    title: 'Faculty Academic Studio',
    scene: 'public_teacher',
    desc: 'Multi-pane teaching console for Google Classroom sync, Forms quiz grading, live attendance rosters, AI Teaching Assistant, and Notice Bot.',
  },
  {
    id: 'admin',
    label: 'Admin',
    title: 'Executive Governance Console',
    scene: 'public_admin',
    desc: 'Inter-school governance for domain policies, user roles, academic terms, counselor triage, CSV/PDF analytics, and immutable audit logs.',
  },
];

export const GoogleSignInButton: React.FC<{
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}> = ({ onClick, disabled = false, label = 'Sign in with Google' }) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    className="glass-card flex w-full items-center justify-center gap-3 px-5 py-3 text-sm font-semibold text-slate-900 hover:border-blue-300 hover:bg-slate-50 active:translate-y-[1px] disabled:cursor-not-allowed disabled:opacity-50 dark:text-white dark:hover:border-blue-700 dark:hover:bg-slate-800/80"
  >
    <svg className="h-5 w-5 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
    <span className="whitespace-nowrap">{label}</span>
  </button>
);

export const MicrosoftSignInButton: React.FC<{
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}> = ({ onClick, disabled = false, label = 'Sign in with Microsoft' }) => (
  <button
    type="button"
    disabled={disabled}
    onClick={onClick}
    className="glass-card flex w-full items-center justify-center gap-3 px-5 py-3 text-sm font-semibold text-slate-900 hover:border-blue-300 hover:bg-slate-50 active:translate-y-[1px] disabled:cursor-not-allowed disabled:opacity-50 dark:text-white dark:hover:border-blue-700 dark:hover:bg-slate-800/80"
  >
    <svg className="h-4.5 w-4.5 shrink-0" viewBox="0 0 23 23" aria-hidden="true">
      <path fill="#f25022" d="M1 1h10v10H1z" />
      <path fill="#7fba00" d="M12 1h10v10H12z" />
      <path fill="#00a4ef" d="M1 12h10v10H1z" />
      <path fill="#ffb900" d="M12 12h10v10H12z" />
    </svg>
    <span className="whitespace-nowrap">{label}</span>
  </button>
);

export const LegalDocumentContent: React.FC<{ section: 'privacy' | 'terms' | 'aup' | 'help' }> = ({
  section,
}) => {
  if (section === 'privacy') {
    return (
      <div className="space-y-4 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        <p>
          <strong>Inter-School Identity &amp; Account Verification:</strong> EduPulse authenticates email-verified
          school and educator accounts across participating partner schools through Google OAuth and Microsoft Entra ID
          OAuth. Unverified accounts are rejected automatically.
        </p>
        <p>
          <strong>Google API Services User Data Policy (Limited Use Disclosure):</strong> EduPulse&apos;s use and
          transfer to any other app of information received from Google APIs will adhere to the{' '}
          <a
            href="https://developers.google.com/terms/api-services-user-data-policy"
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-blue-700 underline hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300"
          >
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements. OAuth access tokens for Classroom, Forms, Drive Picker, Docs,
          Calendar, Tasks, Chat, and Gmail remain strictly in browser memory during your session and are cleared upon
          sign-out. We never sell student or staff data or use Google Workspace content to train public models.
        </p>
        <p>
          <strong>PII Isolation &amp; StudentWell Confidentiality:</strong> Personal phone numbers and guardian contacts
          are isolated in protected records accessible only to the account owner and authorized school administrators.
          Private StudentWell journals are scoped solely to the student author—ordinary teachers and peers cannot access
          them. Confidential counselor requests are accessible solely to the student, verified school counselors, and
          administrators.
        </p>
        <p>
          <strong>AI Studio Data Handling:</strong> Only user-supplied prompts or selected study context are sent to
          Gemini AI through authenticated server endpoints. Student numbers, private wellbeing journals, and PII are never
          transmitted to AI models.
        </p>
      </div>
    );
  }
  if (section === 'terms') {
    return (
      <div className="space-y-4 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        <p>
          <strong>Authorized Use:</strong> EduPulse is provided for participating partner school students, teachers,
          counselors, and administrators for inter-school learning, assessment, instruction, innovation portfolios, and
          campus communication.
        </p>
        <p>
          <strong>Role Integrity:</strong> Account roles (Student, Teacher, Administrator) are assigned and governed by
          school administration. Users may never attempt to modify permissions or access dashboards outside their role.
        </p>
        <p>
          <strong>Academic Honesty:</strong> The AI Tutor and AI Studio are designed to support understanding, revision,
          and creative scientific visualization—not to submit unreviewed AI outputs as original graded assessments.
        </p>
      </div>
    );
  }
  if (section === 'aup') {
    return (
      <div className="space-y-4 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
        <p>
          <strong>Acceptable Use Policy (AUP):</strong> All users must keep school credentials private, avoid sharing
          attendance QR tokens outside active classroom sessions, and treat Innovation Hub and SchoolConnect spaces with
          respect.
        </p>
        <p>
          <strong>Auditability:</strong> Administrative actions, role assignments, and attendance corrections are recorded
          in immutable audit logs to uphold transparency and student safeguarding.
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-4 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
      <p>
        <strong>Supported Sign-In Methods:</strong> Sign in with your verified Google school or educator account
        or Microsoft Entra ID account across any participating EduPulse partner school. Consumer accounts require linking
        a verified school account or entering an administrator join code to access school workspaces.
      </p>
      <p>
        <strong>Automatic School Domain Detection:</strong> Entering or signing in with a <span className="font-mono">.edu</span>,{' '}
        <span className="font-mono">.org</span>, or recognized school domain automatically assigns your verified campus
        logo, location, and institutional privacy policies.
      </p>
      <p>
        <strong>Campus IT Support:</strong> If your school domain enforces Google Workspace App Access Control or
        Microsoft Entra tenant restrictions, ask your campus IT administrator to trust EduPulse inside your organization
        admin console.
      </p>
    </div>
  );
};

export const PublicPages: React.FC<{
  view: PublicPageView;
  onNavigate: (view: PublicPageView) => void;
  domainError: string | null;
  onClearError: () => void;
  dark: boolean;
  onToggleDark: () => void;
}> = ({
  view,
  onNavigate,
  domainError,
  onClearError,
  dark,
  onToggleDark,
}) => {
  const [acceptedPolicy, setAcceptedPolicy] = useState(true);
  const [signingIn, setSigningIn] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [showVerificationHelp, setShowVerificationHelp] = useState(false);
  const [showProviderSetup, setShowProviderSetup] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [activeRolePreview, setActiveRolePreview] = useState<'student' | 'teacher' | 'admin'>('student');
  const [detectInput, setDetectInput] = useState('');
  const [detectingSchool, setDetectingSchool] = useState(false);
  const [detectedOrg, setDetectedOrg] = useState<DetectedDomainInstitution | null>(null);
  const [detectOrgError, setDetectOrgError] = useState<string | null>(null);
  const [personalGateTriggered, setPersonalGateTriggered] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.sessionStorage.getItem('edupulse_personal_login_attempt') === '1';
  });
  const [pricingCurrency, setPricingCurrency] = useState<'RWF' | 'USD'>('RWF');
  const [pilotSchoolName, setPilotSchoolName] = useState('');
  const [pilotContactName, setPilotContactName] = useState('');
  const [pilotContactRole, setPilotContactRole] = useState('Head Teacher / Principal');
  const [pilotPhone, setPilotPhone] = useState('');
  const [pilotEmail, setPilotEmail] = useState('');
  const [pilotLocation, setPilotLocation] = useState('Kigali, Rwanda');
  const [pilotEstUsers, setPilotEstUsers] = useState('300');
  const [pilotTier, setPilotTier] = useState<'FREE_PILOT' | 'INTRO_SCHOOL' | 'GROWTH'>('FREE_PILOT');
  const [pilotPayPref, setPilotPayPref] = useState<'PILOT_FREE' | 'MOBILE_MONEY' | 'BANK_TRANSFER' | 'CASH_RECEIPT'>('PILOT_FREE');
  const [pilotNotes, setPilotNotes] = useState('');
  const [submittingPilot, setSubmittingPilot] = useState(false);
  const [pilotError, setPilotError] = useState<string | null>(null);
  const [pilotConfirmationId, setPilotConfirmationId] = useState<string | null>(null);

  React.useEffect(() => {
    const errLower = (domainError || '').toLowerCase();
    if (
      errLower.includes('personal') ||
      errLower.includes('consumer') ||
      errLower.includes('school email') ||
      errLower.includes('does not belong')
    ) {
      setPersonalGateTriggered(true);
    }
  }, [domainError]);

  const loginDomainBrand: DomainCharacterBrand | undefined = React.useMemo(() => {
    if (detectedOrg) {
      return {
        schoolName: detectedOrg.schoolName,
        domain: detectedOrg.domain,
        code: detectedOrg.code,
        isCustomDomain: !detectedOrg.isPersonalDomain,
      };
    }
    return undefined;
  }, [detectedOrg]);

  const selectedWorkspace =
    WORKSPACE_ROLES.find((r) => r.id === activeRolePreview) || WORKSPACE_ROLES[0];

  const handleDetectOrgAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = detectInput.trim();
    if (!raw || (!raw.includes('.') && !raw.includes('@'))) {
      setDetectOrgError('Enter a school email or domain such as teacher@hopehavenschool.org or student@mit.edu.');
      return;
    }
    setDetectingSchool(true);
    setDetectOrgError(null);
    try {
      const res = await fetch('/api/schools/detect-domain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(raw.includes('@') ? { email: raw } : { domain: raw }),
      });
      const json = (await res.json()) as { detected?: DetectedDomainInstitution; error?: string };
      if (!res.ok || !json.detected) {
        throw new Error(json.error || 'Could not detect institutional metadata for that domain.');
      }
      setDetectedOrg(json.detected);
      try {
        window.sessionStorage.setItem('edupulse_pending_org_hint', JSON.stringify(json.detected));
      } catch {
        // Non-blocking hint
      }
    } catch (err: unknown) {
      setDetectOrgError(err instanceof Error ? err.message : 'Unable to detect school details.');
    } finally {
      setDetectingSchool(false);
    }
  };

  const handleErrorState = (err: unknown, fallback: string) => {
    const msg = err instanceof Error ? err.message : fallback;
    if (msg.startsWith(ORG_ADMIN_POLICY_FLAG)) {
      setShowVerificationHelp(true);
      setLocalError(msg.replace(ORG_ADMIN_POLICY_FLAG, '').trim());
    } else if (msg.startsWith(OAUTH_VERIFICATION_FLAG)) {
      setShowVerificationHelp(true);
      setLocalError(msg.replace(OAUTH_VERIFICATION_FLAG, '').trim());
    } else if (msg.startsWith(PROVIDER_SETUP_FLAG)) {
      setShowProviderSetup(true);
      setLocalError(msg.replace(PROVIDER_SETUP_FLAG, '').trim());
    } else {
      setLocalError(msg);
    }
  };

  const signingInRef = useRef(false);
  const handleGoogleLogin = async () => {
    if (signingIn || signingInRef.current) return;
    if (!acceptedPolicy) {
      setLocalError('Please accept the Terms of Service and Privacy Policy to continue.');
      return;
    }
    signingInRef.current = true;
    setLocalError(null);
    onClearError();
    setSigningIn(true);
    try {
      await signInWithSchoolGoogle();
      try {
        window.sessionStorage.removeItem('edupulse_personal_login_attempt');
      } catch {
        // Non-blocking storage cleanup
      }
      setPersonalGateTriggered(false);
    } catch (err: unknown) {
      handleErrorState(err, 'Unable to complete Google sign-in.');
    } finally {
      signingInRef.current = false;
      setSigningIn(false);
    }
  };

  const handleMicrosoftLogin = async () => {
    if (signingIn || signingInRef.current) return;
    if (!acceptedPolicy) {
      setLocalError('Please accept the Terms of Service and Privacy Policy to continue.');
      return;
    }
    signingInRef.current = true;
    setLocalError(null);
    onClearError();
    setSigningIn(true);
    try {
      await signInWithSchoolMicrosoft();
      try {
        window.sessionStorage.removeItem('edupulse_personal_login_attempt');
      } catch {
        // Non-blocking storage cleanup
      }
      setPersonalGateTriggered(false);
    } catch (err: unknown) {
      handleErrorState(err, 'Unable to complete Microsoft sign-in.');
    } finally {
      signingInRef.current = false;
      setSigningIn(false);
    }
  };

  const handleCopyJustification = async () => {
    try {
      await navigator.clipboard.writeText(VERIFICATION_JUSTIFICATION_TEXT);
      setCopiedSummary(true);
      window.setTimeout(() => setCopiedSummary(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const jumpToModules = () => {
    if (view !== 'landing') {
      onNavigate('landing');
      window.setTimeout(() => {
        document.getElementById('modules')?.scrollIntoView({ behavior: 'smooth' });
      }, 120);
    } else {
      document.getElementById('modules')?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const jumpToPricing = () => {
    if (view !== 'landing') {
      onNavigate('landing');
      window.setTimeout(() => {
        document.getElementById('pricing')?.scrollIntoView({ behavior: 'smooth' });
      }, 120);
    } else {
      document.getElementById('pricing')?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handlePublicPilotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPilotError(null);
    setPilotConfirmationId(null);
    if (!pilotSchoolName.trim() || !pilotContactName.trim() || !pilotPhone.trim() || !pilotEmail.trim()) {
      setPilotError('School name, contact person, WhatsApp/phone number, and email are required.');
      return;
    }
    setSubmittingPilot(true);
    try {
      const res = await fetch('/api/public/pilot-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolName: pilotSchoolName.trim(),
          contactName: pilotContactName.trim(),
          contactRole: pilotContactRole.trim(),
          contactPhoneOrWhatsApp: pilotPhone.trim(),
          contactEmail: pilotEmail.trim(),
          districtCountry: pilotLocation.trim(),
          estimatedUsers: Math.max(10, Number(pilotEstUsers) || 200),
          requestedTier: pilotTier,
          paymentPreference: pilotPayPref,
          notes: pilotNotes.trim(),
        }),
      });
      const json = (await res.json()) as { ok?: boolean; requestId?: string; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Could not submit demo or pilot request.');
      }
      setPilotConfirmationId(json.requestId || 'RECEIVED');
      setPilotSchoolName('');
      setPilotContactName('');
      setPilotPhone('');
      setPilotEmail('');
      setPilotNotes('');
    } catch (err: unknown) {
      setPilotError(err instanceof Error ? err.message : 'Unable to send pilot request right now.');
    } finally {
      setSubmittingPilot(false);
    }
  };

  const baseOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const activeError = localError || domainError;

  return (
    <div className="glass-canvas flex min-h-screen flex-col">
      {/* Clean 3-Zone Top Bar (Single-line Wordmark — Nav Links — Primary CTA) */}
      <header className="glass-panel sticky top-0 z-30 border-x-0 border-t-0">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => onNavigate('landing')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-left cursor-pointer"
          >
            <span className="flex h-10 items-center justify-center rounded-xl border border-slate-200/90 bg-white px-2.5 py-1 shadow-xs dark:border-slate-700">
              <BrandLogo src={EDUPULSE_LOGO_SRC} alt="EduPulse" className="h-7 w-auto object-contain" />
            </span>
          </button>

          <nav className="hidden items-center gap-7 text-sm font-medium text-slate-600 md:flex dark:text-slate-300">
            <button
              type="button"
              onClick={() => onNavigate('landing')}
              className={`whitespace-nowrap shrink-0 hover:text-blue-700 dark:hover:text-blue-400 ${
                view === 'landing' ? 'font-semibold text-slate-950 dark:text-white' : ''
              }`}
            >
              Overview
            </button>
            <button
              type="button"
              onClick={jumpToModules}
              className="whitespace-nowrap shrink-0 hover:text-blue-700 dark:hover:text-blue-400"
            >
              Modules
            </button>
            <button
              type="button"
              onClick={jumpToPricing}
              className="whitespace-nowrap shrink-0 hover:text-blue-700 dark:hover:text-blue-400"
            >
              Pricing &amp; Pilot
            </button>
            <button
              type="button"
              onClick={() => onNavigate('privacy')}
              className={`whitespace-nowrap shrink-0 hover:text-blue-700 dark:hover:text-blue-400 ${
                view === 'privacy' ? 'font-semibold text-slate-950 dark:text-white' : ''
              }`}
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => onNavigate('help')}
              className={`whitespace-nowrap shrink-0 hover:text-blue-700 dark:hover:text-blue-400 ${
                view === 'help' ? 'font-semibold text-slate-950 dark:text-white' : ''
              }`}
            >
              Setup Help
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleDark}
              aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}
              title={dark ? 'Light Mode' : 'Dark Mode'}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('login')}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700 cursor-pointer"
            >
              <span>School Sign In</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      {view === 'landing' && (
        <main className="flex-1">
          {/* Architectural Hero Section */}
          <section className="hero-grid-bg border-b border-slate-200/80 dark:border-slate-800/80">
            <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:py-20">
              <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
                <div className="space-y-6 lg:col-span-6">
                  <div className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-700 dark:text-blue-400">
                    {EDUPULSE_MOTTO}
                  </div>
                  <h1 className="font-display text-[clamp(2.25rem,3.8vw,3.4rem)] font-bold leading-[1.08] tracking-tight text-slate-950 dark:text-white">
                    Free core workspace for learners &amp; teachers. Built to sustain participating schools.
                  </h1>
                  <p className="max-w-xl text-base leading-relaxed text-slate-600 dark:text-slate-300">
                    EduPulse connects students, teachers, parents, and school administrators across offline-resilient web,
                    Android, and Windows. Core academic services remain free forever for students, teachers, and parents,
                    while schools can opt into institutional administration, billing, and dedicated training starting at RWF
                    50,000/month or begin with a 1-month free pilot.
                  </p>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => onNavigate('login')}
                      className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-blue-700 px-6 py-3 text-sm font-semibold text-white shadow-sm hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700 cursor-pointer"
                    >
                      <span>Sign in to EduPulse</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={jumpToPricing}
                      className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
                    >
                      <Building2 className="h-4 w-4 text-blue-700 dark:text-blue-400" />
                      <span>Request School Pilot</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('help')}
                      className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-5 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
                    >
                      <HelpCircle className="h-4 w-4 text-blue-700 dark:text-blue-400" />
                      <span>Setup Help</span>
                    </button>
                    <PWAInstallButton />
                  </div>

                  {/* Unboxed Tabular Proof Strip */}
                  <div className="grid grid-cols-2 gap-6 border-t border-slate-200 pt-6 sm:grid-cols-4 dark:border-slate-800">
                    <div>
                      <div className="font-mono text-2xl font-bold text-emerald-700 tabular-nums dark:text-emerald-400">
                        RWF 0
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Free Core Forever
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-2xl font-bold text-slate-950 tabular-nums dark:text-white">
                        RWF 50k
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Optional School / Mo
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-2xl font-bold text-slate-950 tabular-nums dark:text-white">
                        1-Mo
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Free Pilot (1–2 Schools)
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-2xl font-bold text-slate-950 tabular-nums dark:text-white">
                        PWA
                      </div>
                      <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Offline Sync Ready
                      </div>
                    </div>
                  </div>
                </div>

                {/* Single-Elevation Interactive Workspace Preview Frame */}
                <div className="lg:col-span-6">
                  <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-[#111B2E]">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                      <div className="flex items-center gap-3">
                        <BrandLogo
                          src={EDUPULSE_LOGO_SRC}
                          alt="EduPulse"
                          className="h-8 w-14 shrink-0 rounded-lg border border-slate-200 bg-white p-1 object-contain dark:border-slate-700"
                        />
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">
                          Role-Separated Workspaces
                        </div>
                      </div>
                      <div className="flex items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
                        {WORKSPACE_ROLES.map((role) => (
                          <button
                            key={role.id}
                            type="button"
                            onClick={() => setActiveRolePreview(role.id)}
                            className={`whitespace-nowrap shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                              activeRolePreview === role.id
                                ? 'bg-white text-blue-700 shadow-xs dark:bg-slate-800 dark:text-blue-400'
                                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                            }`}
                          >
                            {role.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="p-5 pb-4">
                      <MemphisIllustration
                        scene={selectedWorkspace.scene}
                        className="aspect-[16/9] w-full"
                        imgClassName="h-full w-full object-cover"
                      />
                    </div>

                    <div className="divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                      {WORKSPACE_ROLES.map((item) => {
                        const selected = item.id === activeRolePreview;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setActiveRolePreview(item.id)}
                            className={`block w-full px-5 py-3.5 text-left transition ${
                              selected
                                ? 'bg-blue-50/60 dark:bg-blue-950/30'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-900/40'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <span
                                className={`font-display text-sm font-bold ${
                                  selected
                                    ? 'text-blue-800 dark:text-blue-300'
                                    : 'text-slate-900 dark:text-white'
                                }`}
                              >
                                {item.title}
                              </span>
                              <span
                                className={`font-mono text-[11px] font-semibold ${
                                  selected
                                    ? 'text-blue-700 dark:text-blue-400'
                                    : 'text-slate-400 dark:text-slate-500'
                                }`}
                              >
                                {selected ? 'Previewing' : 'Select'}
                              </span>
                            </div>
                            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                              {item.desc}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Asymmetric Bento Grid: Eight Integrated Campus Modules */}
          <section id="modules" className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-widest text-blue-700 dark:text-blue-400">
                  Core Platform Capabilities
                </div>
                <h2 className="mt-1.5 font-display text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
                  Eight Integrated Campus Modules
                </h2>
                <p className="mt-1.5 max-w-2xl text-sm text-slate-600 dark:text-slate-300">
                  Synchronized in real time across web, mobile PWA, Firebase Firestore, Gemini AI, and Google Workspace.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('login')}
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
              >
                <span>Open Portal Sign-In</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-8 grid gap-5 lg:grid-cols-12">
              {/* Marquee Card 01 */}
              <div className="glass-card flex flex-col justify-between gap-5 p-6 transition hover:-translate-y-0.5 hover:border-blue-300 sm:flex-row sm:items-center lg:col-span-6 dark:hover:border-blue-700">
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2 font-mono text-xs font-semibold text-blue-700 dark:text-blue-400">
                    <Sparkles className="h-4 w-4" />
                    <span>01 · AI STUDIO &amp; SOCRATIC TUTOR</span>
                  </div>
                  <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                    Curriculum-aware tutoring &amp; lesson drafting
                  </h3>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    Step-by-step Socratic tutoring for students, automated quiz and lesson plan drafting for faculty, and
                    educational SVG diagram generation synced straight to Google Docs and Campus Library.
                  </p>
                </div>
                <MemphisIllustration
                  scene="public_ai"
                  className="aspect-[16/9] w-full shrink-0 sm:w-64"
                  imgClassName="h-full w-full object-cover"
                />
              </div>

              {/* Marquee Card 02 */}
              <div className="glass-card flex flex-col justify-between gap-5 p-6 transition hover:-translate-y-0.5 hover:border-blue-300 sm:flex-row sm:items-center lg:col-span-6 dark:hover:border-blue-700">
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2 font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    <HardDrive className="h-4 w-4" />
                    <span>02 · EMBEDDED STUDIO &amp; CLASSROOM SYNC</span>
                  </div>
                  <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                    Slides, Docs &amp; Google Classroom resource library
                  </h3>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    Structured course folders, instant multi-format slide &amp; document previewers inside Library,
                    Assignments &amp; Classes, live Classroom import, and real-time Class Chat channels.
                  </p>
                </div>
                <MemphisIllustration
                  scene="public_drive"
                  className="aspect-[16/9] w-full shrink-0 sm:w-64"
                  imgClassName="h-full w-full object-cover"
                />
              </div>

              {/* Supporting Modules 03–08 */}
              {(
                [
                  {
                    num: '03',
                    icon: CalendarDays,
                    scene: 'public_calendar',
                    title: 'Multi-Layer Calendar',
                    desc: 'School events, assignment deadlines, national holidays, private study notes, and Google Calendar sync.',
                  },
                  {
                    num: '04',
                    icon: QrCode,
                    scene: 'public_qr',
                    title: 'SmartAttend QR',
                    desc: 'Timed classroom QR check-ins with duplicate protection and auditable staff roster overrides.',
                  },
                  {
                    num: '05',
                    icon: GraduationCap,
                    scene: 'public_arcade',
                    title: 'StudyFlow & STEM Arcade',
                    desc: 'Revision planner, Pomodoro timer, Google Tasks sync, and 4 interactive STEM mastery games with Campus Leaderboard.',
                  },
                  {
                    num: '06',
                    icon: BookOpen,
                    scene: 'public_library',
                    title: 'Library & Lab Kits',
                    desc: 'Digital textbooks, built-in slide/doc studio, borrowing requests, and lab equipment conflict checking.',
                  },
                  {
                    num: '07',
                    icon: HeartHandshake,
                    scene: 'public_well',
                    title: 'StudentWell & Trust Center',
                    desc: 'Private mood journal, confidential counselor care, zero-trust isolation, and organization compliance governance.',
                  },
                  {
                    num: '08',
                    icon: Users,
                    scene: 'public_global',
                    title: 'Global Schools & Private Portals',
                    desc: 'Worldwide institution discovery, contacted org policies, domain SSO, and Admin-issued private join codes.',
                  },
                ] as Array<{
                  num: string;
                  icon: React.FC<{ className?: string }>;
                  scene: MemphisScene;
                  title: string;
                  desc: string;
                }>
              ).map((m) => (
                <div
                  key={m.title}
                  className="glass-card flex flex-col justify-between p-5 transition hover:-translate-y-0.5 hover:border-blue-300 lg:col-span-4 dark:hover:border-blue-700"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400">
                        <m.icon className="h-4.5 w-4.5" />
                      </div>
                      <span className="font-mono text-xs font-semibold text-slate-400 dark:text-slate-500">
                        {m.num}
                      </span>
                    </div>
                    <h3 className="mt-4 font-display text-base font-bold text-slate-900 dark:text-white">
                      {m.title}
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{m.desc}</p>
                  </div>
                  <MemphisIllustration
                    scene={m.scene}
                    className="mt-4 aspect-[16/9] w-full"
                    imgClassName="h-full w-full object-cover"
                  />
                </div>
              ))}
            </div>
          </section>

          {/* Transparent Pricing, Rwanda Payment Channels & School Pilot Form */}
          <section id="pricing" className="mx-auto max-w-7xl px-4 pb-16 sm:px-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-widest text-blue-700 dark:text-blue-400">
                  Free Core Guarantee &amp; Optional School Plans
                </div>
                <h2 className="mt-1.5 font-display text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
                  Free for students, teachers &amp; parents. RWF 50,000/mo for school operations.
                </h2>
                <p className="mt-1.5 max-w-2xl text-sm text-slate-600 dark:text-slate-300">
                  Schools may test EduPulse through our limited 1-month pilot or subscribe to optional institutional services, custom branding, analytics, and staff training.
                </p>
              </div>
              <div
                className="inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900"
                role="group"
                aria-label="Landing Pricing Currency Toggle"
              >
                {(['RWF', 'USD'] as const).map((cur) => (
                  <button
                    key={cur}
                    type="button"
                    onClick={() => setPricingCurrency(cur)}
                    className={`rounded-lg px-3 py-1.5 font-mono text-xs font-bold transition-colors ${
                      pricingCurrency === cur
                        ? 'bg-blue-700 text-white dark:bg-blue-600'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                    }`}
                  >
                    {cur}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-7 grid gap-5 lg:grid-cols-3">
              {/* Tier 1: Free Core */}
              <div className="glass-card flex flex-col justify-between p-6 text-xs">
                <div>
                  <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                    Free Forever
                  </p>
                  <h3 className="mt-1 font-display text-xl font-bold text-slate-950 dark:text-white">
                    Free Core Academic Platform
                  </h3>
                  <p className="mt-3 font-mono text-3xl font-bold tabular-nums text-slate-950 dark:text-white">
                    {formatBusinessMoney(0, pricingCurrency, DEFAULT_RWF_PER_USD)}
                    <span className="text-xs font-normal text-slate-500"> / user forever</span>
                  </p>
                  <ul className="mt-4 space-y-2 text-slate-600 dark:text-slate-300">
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      <span>Student StudyFlow, Socratic AI Tutor (500 campus req/mo), Image Studio &amp; Library</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      <span>Teacher lessons, SmartAttend QR, assignments, quizzes &amp; Google Classroom/Forms sync</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                      <span>Parent portal for attendance updates, grades, and invoice history</span>
                    </li>
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('login')}
                  className="mt-6 w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  Access Free Core Directly
                </button>
              </div>

              {/* Tier 2: 1-Month Free School Pilot */}
              <div className="glass-card flex flex-col justify-between border-blue-200 p-6 text-xs dark:border-blue-800/70">
                <div>
                  <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                    Limited First-Month Offer (1–2 Schools)
                  </p>
                  <h3 className="mt-1 font-display text-xl font-bold text-slate-950 dark:text-white">
                    1-Month Free School Pilot
                  </h3>
                  <p className="mt-3 font-mono text-3xl font-bold tabular-nums text-slate-950 dark:text-white">
                    {formatBusinessMoney(0, pricingCurrency, DEFAULT_RWF_PER_USD)}
                    <span className="text-xs font-normal text-slate-500"> / 30-day pilot</span>
                  </p>
                  <ul className="mt-4 space-y-2 text-slate-600 dark:text-slate-300">
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                      <span>Guided campus setup &amp; role configuration (students, teachers, parents, admins)</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                      <span>Basic staff training session &amp; structured pilot feedback review</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                      <span>Test optional institutional features safely before committing to a paid plan</span>
                    </li>
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPilotTier('FREE_PILOT');
                    setPilotPayPref('PILOT_FREE');
                    document.getElementById('pilot-request-form')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="mt-6 w-full rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 font-semibold text-blue-800 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300"
                >
                  Apply for 1-Month Pilot
                </button>
              </div>

              {/* Tier 3: Institutional Support Plan */}
              <div className="glass-card flex flex-col justify-between p-6 text-xs">
                <div>
                  <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Optional Institutional Subscription
                  </p>
                  <h3 className="mt-1 font-display text-xl font-bold text-slate-950 dark:text-white">
                    Institutional Support Plan
                  </h3>
                  <p className="mt-3 font-mono text-3xl font-bold tabular-nums text-slate-950 dark:text-white">
                    {formatBusinessMoney(50000, pricingCurrency, DEFAULT_RWF_PER_USD)}
                    <span className="text-xs font-normal text-slate-500"> / school / mo</span>
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-slate-500">
                    Up to 600 students · 15,000 campus AI req/mo
                  </p>
                  <ul className="mt-4 space-y-1.5 text-slate-600 dark:text-slate-300">
                    <li>1. Custom school branding &amp; white-label portal</li>
                    <li>2. Bulk CSV/PDF analytics, SHA-256 transcript lock &amp; Sheets Gradebook</li>
                    <li>3. Tuition billing with MoMo, Bank &amp; official Cash receipts</li>
                    <li>4. External ERP, REST API keys &amp; outbound webhooks</li>
                    <li>5. Onboarding, staff training &amp; priority outside-class support desk</li>
                    <li>6. Elevated 15,000/mo campus AI quota &amp; batch command studio</li>
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPilotTier('INTRO_SCHOOL');
                    setPilotPayPref('MOBILE_MONEY');
                    document.getElementById('pilot-request-form')?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="mt-6 w-full rounded-xl bg-blue-700 px-4 py-2.5 font-semibold text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700"
                >
                  Request School Demo or Plan
                </button>
              </div>
            </div>

            {/* Rwanda Payment Channels + Public Pilot Request Form */}
            <div
              id="pilot-request-form"
              className="mt-8 grid gap-6 lg:grid-cols-12"
            >
              <div className="space-y-4 lg:col-span-5">
                <div className="glass-card space-y-4 p-6 text-xs">
                  <h3 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                    Transparent Payment Terms &amp; Support Policy
                  </h3>
                  <div className="space-y-2.5 text-slate-600 dark:text-slate-300">
                    <p>
                      <strong className="text-slate-900 dark:text-white">Accepted Payment Channels:</strong> Mobile Money
                      (MTN MoMo / Airtel Money), Bank Transfer, and Cash with an official numbered receipt (RCP-...).
                    </p>
                    <p>
                      <strong className="text-slate-900 dark:text-white">No Informal Credit:</strong> Every paid school
                      subscription uses a written school agreement, explicit invoice due date, and named school contact.
                    </p>
                    <p>
                      <strong className="text-slate-900 dark:text-white">Honest Student-Venture SLA:</strong> Maintenance,
                      onboarding, and training sessions run outside class hours with a backup mentor available during
                      school exams (no false 24/7 staffing claims).
                    </p>
                  </div>
                </div>

                <BrandedQrOutreachCard
                  title="Scan for School Demo & 1-Mo Pilot"
                  subtitle="Head teachers & ICT leads can scan during live school visits to open this pilot request form."
                  payload={`${baseOrigin || 'https://edupulse.rw'}/#pilot-request-form`}
                  codeLabel="FREE CORE · RWF 50,000/MO SCHOOL"
                  badgeKind="PILOT_DEMO"
                  downloadFilename="edupulse-school-pilot-demo-qr.png"
                  qrSize={132}
                  compact
                />
              </div>

              <form
                onSubmit={handlePublicPilotSubmit}
                className="glass-card space-y-3 p-6 text-xs lg:col-span-7"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-lg font-bold text-slate-950 dark:text-white">
                    Request a School Demo or 1-Month Free Pilot
                  </h3>
                  <span className="font-mono text-[11px] text-slate-500">
                    Direct review in Admin Hub
                  </span>
                </div>

                {pilotConfirmationId && (
                  <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3.5 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
                    <p className="font-semibold">
                      Request received cleanly (Ref: <span className="font-mono">{pilotConfirmationId}</span>).
                    </p>
                    <p className="mt-1">
                      Our coordinator will reply via WhatsApp or email outside school hours to schedule your demo and onboarding check.
                    </p>
                  </div>
                )}

                {pilotError && (
                  <div className="rounded-xl border border-rose-300 bg-rose-50 p-3 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                    {pilotError}
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <input
                    value={pilotSchoolName}
                    onChange={(e) => setPilotSchoolName(e.target.value)}
                    placeholder="School or Institution Name *"
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    value={pilotContactName}
                    onChange={(e) => setPilotContactName(e.target.value)}
                    placeholder="Named School Contact *"
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    value={pilotContactRole}
                    onChange={(e) => setPilotContactRole(e.target.value)}
                    placeholder="Role (Head Teacher, Bursar, ICT Lead)"
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    value={pilotPhone}
                    onChange={(e) => setPilotPhone(e.target.value)}
                    placeholder="Phone or WhatsApp (+250...) *"
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    type="email"
                    value={pilotEmail}
                    onChange={(e) => setPilotEmail(e.target.value)}
                    placeholder="School Contact Email *"
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      value={pilotLocation}
                      onChange={(e) => setPilotLocation(e.target.value)}
                      placeholder="District / Country"
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                    />
                    <input
                      type="number"
                      min={10}
                      value={pilotEstUsers}
                      onChange={(e) => setPilotEstUsers(e.target.value)}
                      placeholder="Est. Users"
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <select
                    value={pilotTier}
                    onChange={(e) => {
                      const val = e.target.value as 'FREE_PILOT' | 'INTRO_SCHOOL' | 'GROWTH';
                      setPilotTier(val);
                      if (val === 'FREE_PILOT') setPilotPayPref('PILOT_FREE');
                      else if (pilotPayPref === 'PILOT_FREE') setPilotPayPref('MOBILE_MONEY');
                    }}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="FREE_PILOT">Plan: 1-Month Free Pilot (1–2 Schools)</option>
                    <option value="INTRO_SCHOOL">Plan: Institutional Support ({formatBusinessMoney(50000, pricingCurrency, DEFAULT_RWF_PER_USD)}/mo)</option>
                    <option value="GROWTH">Plan: Growth Multi-Campus ({formatBusinessMoney(120000, pricingCurrency, DEFAULT_RWF_PER_USD)}/mo)</option>
                  </select>
                  <select
                    value={pilotPayPref}
                    onChange={(e) =>
                      setPilotPayPref(
                        e.target.value as 'PILOT_FREE' | 'MOBILE_MONEY' | 'BANK_TRANSFER' | 'CASH_RECEIPT'
                      )
                    }
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="PILOT_FREE">Payment: Free 1-Month Pilot</option>
                    <option value="MOBILE_MONEY">Payment: Mobile Money (MoMo / Airtel)</option>
                    <option value="BANK_TRANSFER">Payment: Bank Transfer (Written Invoice)</option>
                    <option value="CASH_RECEIPT">Payment: Cash with Official Receipt</option>
                  </select>
                </div>

                <textarea
                  rows={2}
                  value={pilotNotes}
                  onChange={(e) => setPilotNotes(e.target.value)}
                  placeholder="Share preferred demonstration times or specific school workflows needed..."
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    Students, teachers &amp; parents never pay for core academic access.
                  </span>
                  <button
                    type="submit"
                    disabled={submittingPilot}
                    className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-blue-700 px-5 py-2.5 font-semibold text-white hover:bg-blue-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-700"
                  >
                    <span>{submittingPilot ? 'Sending...' : 'Submit School Demo / Pilot Request'}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </form>
            </div>
          </section>

          {/* Institutional Readiness & Conversion Band */}
          <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6">
            <div className="glass-card flex flex-col justify-between gap-6 p-7 sm:flex-row sm:items-center sm:p-9">
              <div className="flex items-center gap-5">
                <MemphisIllustration
                  scene="public_trust"
                  className="hidden aspect-[16/9] w-64 shrink-0 md:block"
                  imgClassName="h-full w-full object-cover"
                />
                <div className="max-w-2xl space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                    <ShieldCheck className="h-4 w-4" />
                    <span>Zero-Trust School Security &amp; Workspace Compliance</span>
                  </div>
                  <h2 className="font-display text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
                    Built for multi-school identity, role separation, and printable governance.
                  </h2>
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    All sign-ins verify email ownership through Google OAuth or Microsoft Entra ID. Private wellbeing
                    journals stay strictly isolated, OAuth tokens remain in browser memory, and every administrative change
                    writes to an immutable audit log.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => onNavigate('privacy')}
                  className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Read Privacy Policy
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('login')}
                  className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-blue-700 px-5 py-2.5 text-xs font-semibold text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700"
                >
                  <span>Sign in with School Account</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </section>
        </main>
      )}

      {view === 'login' && (
        <main className="hero-grid-bg flex flex-1 items-center justify-center px-4 py-10 sm:px-6">
          <div className="glass-panel grid w-full max-w-5xl overflow-hidden rounded-3xl md:grid-cols-12">
            <div className="flex flex-col justify-between bg-white p-7 sm:p-9 md:col-span-7 dark:bg-[#111B2E]">
              <div>
                <div className="flex items-center gap-3">
                  <BrandLogo
                    src={EDUPULSE_LOGO_SRC}
                    alt="EduPulse Inter-School Logo"
                    className="h-12 w-20 rounded-xl border border-slate-200 bg-white p-1 object-contain shadow-xs dark:border-slate-700"
                  />
                  <div>
                    <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      EduPulse Sign In
                    </h1>
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      Inter-School Ecosystem · Verified Google &amp; Microsoft OAuth
                    </div>
                  </div>
                </div>

                <div className="mt-6 space-y-4">
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    Anyone can sign in immediately with a Google or Microsoft account — no pre-registration required. New
                    accounts start in the Guest (Student) portal with full Workspace sync and can request Teacher,
                    Parent, or Admin approval from{' '}
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">
                      johnumwan@gmail.com
                    </span>
                    .
                  </p>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <GoogleSignInButton
                      disabled={signingIn}
                      onClick={handleGoogleLogin}
                      label={signingIn ? 'Connecting...' : 'Sign in with Google'}
                    />
                    <MicrosoftSignInButton
                      disabled={signingIn}
                      onClick={handleMicrosoftLogin}
                      label={signingIn ? 'Connecting...' : 'Sign in with Microsoft'}
                    />
                  </div>

                  {/* Personal-Account Auto-Detect Card: hidden until a non-exempt personal account attempt occurs */}
                  {personalGateTriggered && (
                    <div className="rounded-2xl border border-amber-200/90 bg-amber-50/70 p-3.5 dark:border-amber-800/70 dark:bg-amber-950/30">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-slate-100">
                          <Globe className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                          <span>Auto-Detect Your School</span>
                        </div>
                        <span className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
                          Personal email detected · Link a school domain to continue
                        </span>
                      </div>
                      <form onSubmit={handleDetectOrgAccount} className="mt-2.5 flex flex-wrap gap-2">
                        <input
                          type="text"
                          value={detectInput}
                          onChange={(e) => setDetectInput(e.target.value)}
                          placeholder="e.g., name@hopehavenschool.org or mit.edu"
                          className="min-w-[200px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                        <button
                          type="submit"
                          disabled={detectingSchool}
                          className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-700"
                        >
                          <Search className="h-3.5 w-3.5" />
                          <span>{detectingSchool ? 'Finding...' : 'Find School'}</span>
                        </button>
                      </form>
                      {detectOrgError && (
                        <p className="mt-2 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                          {detectOrgError}
                        </p>
                      )}
                      {detectedOrg && (
                        <div className="mt-3 rounded-xl border border-blue-200 bg-white p-3 text-xs dark:border-blue-900/60 dark:bg-slate-950">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Building2 className="h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                              <div>
                                <div className="font-bold text-slate-900 dark:text-white">
                                  {detectedOrg.schoolName}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {[detectedOrg.city, detectedOrg.country].filter(Boolean).join(', ')}
                                  {detectedOrg.domain ? ` · ${detectedOrg.domain}` : ''}
                                </div>
                              </div>
                            </div>
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              <span>Verified Campus</span>
                            </span>
                          </div>
                          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                            {detectedOrg.policySummary}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <label className="mt-5 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={acceptedPolicy}
                    onChange={(e) => setAcceptedPolicy(e.target.checked)}
                    className="mt-0.5 rounded border-slate-400 text-blue-700 focus:ring-blue-600"
                  />
                  <span>
                    I agree to the{' '}
                    <button
                      type="button"
                      onClick={() => onNavigate('terms')}
                      className="font-semibold text-blue-700 underline hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300"
                    >
                      Terms of Service
                    </button>
                    ,{' '}
                    <button
                      type="button"
                      onClick={() => onNavigate('privacy')}
                      className="font-semibold text-blue-700 underline hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300"
                    >
                      Privacy Policy
                    </button>
                    , and{' '}
                    <button
                      type="button"
                      onClick={() => onNavigate('aup')}
                      className="font-semibold text-blue-700 underline hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300"
                    >
                      Acceptable Use Policy
                    </button>
                    .
                  </span>
                </label>

                {activeError && (
                  <div
                    role="alert"
                    className="mt-4 rounded-2xl border border-rose-300 bg-rose-50/90 p-3.5 text-xs font-medium text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/50 dark:text-rose-200"
                  >
                    {activeError}
                  </div>
                )}

                <div className="mt-5 flex flex-wrap gap-3 text-xs">
                  <button
                    type="button"
                    onClick={() => setShowProviderSetup((s) => !s)}
                    className="font-semibold text-blue-700 hover:underline dark:text-blue-400"
                  >
                    {showProviderSetup ? 'Hide Microsoft Help' : 'Microsoft School Sign-In Help'}
                  </button>
                  <span className="text-slate-400">·</span>
                  <button
                    type="button"
                    onClick={() => setShowVerificationHelp((s) => !s)}
                    className="font-semibold text-blue-700 hover:underline dark:text-blue-400"
                  >
                    {showVerificationHelp ? 'Hide Workspace Policy Help' : 'School Workspace Trust Help'}
                  </button>
                </div>

                {showProviderSetup && (
                  <div className="glass-input mt-3 space-y-2 rounded-2xl p-4 text-xs text-slate-700 dark:text-slate-300">
                    <div className="font-bold text-slate-900 dark:text-white">
                      Microsoft Entra ID School Sign-In
                    </div>
                    <p className="leading-relaxed">
                      Sign in with your school&apos;s Microsoft 365 / Entra ID email address. If your tenant requires admin
                      consent, share your campus domain with your school administrator so they can approve institutional
                      sign-in inside Trust Center.
                    </p>
                  </div>
                )}

                {showVerificationHelp && (
                  <div className="glass-input mt-3 space-y-3 rounded-2xl p-4 text-xs text-slate-700 dark:text-slate-300">
                    <div className="font-bold text-slate-900 dark:text-white">
                      Organization Sign-In &amp; Testing Mode Access Guide
                    </div>
                    <p className="leading-relaxed">
                      Sign-In requests basic identity scopes only (<span className="font-mono">openid</span>,{' '}
                      <span className="font-mono">profile</span>, <span className="font-mono">email</span>) so
                      verified organization accounts can sign in immediately during Testing &amp; Build mode. Inside
                      My Profile and Trust Center, organization accounts can trigger{' '}
                      <strong>Sync Full Google Workspace (All 11 Apps)</strong> with progressive scope fallback
                      (Full 11-App Suite &rarr; Tier 1 Academic Bundle &rarr; Core Docs/Sheets/Slides/Calendar &rarr; Minimal Picker).
                    </p>
                    <div className="rounded-xl border border-slate-200 bg-white/90 p-2.5 text-[11px] dark:border-slate-700 dark:bg-slate-950/70">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                        Google Workspace Admin Allowlist Client ID
                      </div>
                      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                        <code className="truncate font-mono text-[10px] text-blue-700 dark:text-blue-400">
                          {GOOGLE_OAUTH_CLIENT_ID}
                        </code>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(GOOGLE_OAUTH_CLIENT_ID);
                              setCopiedSummary(true);
                              window.setTimeout(() => setCopiedSummary(false), 2200);
                            } catch {
                              // Ignore clipboard error
                            }
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        >
                          <Copy className="h-3 w-3" />
                          <span>Copy Client ID</span>
                        </button>
                      </div>
                    </div>
                    <ol className="list-decimal space-y-1 pl-4 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                      <li>Open Google Workspace Admin Console &rarr; Security &rarr; API Controls &rarr; App Access Control.</li>
                      <li>Choose Configure New App &rarr; paste the Client ID above &rarr; mark EduPulse as Trusted.</li>
                      <li>While in Google Testing mode, ensure test organization users are listed or mark the OAuth Consent Screen Internal/Published.</li>
                    </ol>
                    <div className="flex flex-wrap gap-3 pt-1 font-semibold">
                      <a
                        href={GOOGLE_ADMIN_APP_ACCESS_URL}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-blue-700 underline dark:text-blue-400"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>Open Google Admin App Access Control</span>
                      </a>
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyJustification}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-900 shadow-xs hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    >
                      {copiedSummary ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedSummary ? 'Copied Verification Pack' : 'Copy Scope Compliance Summary for IT Admin'}</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="mt-8 border-t border-slate-200 pt-4 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-300">
                <div className="flex items-center gap-2">
                  <Lock className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                  <span>Protected by Firebase Authentication &amp; Zero-Trust Role Verification</span>
                </div>
              </div>
            </div>

            <div className="hidden flex-col justify-between border-l border-slate-200 bg-slate-50/80 p-9 md:col-span-5 md:flex dark:border-slate-800 dark:bg-slate-950/60">
              <div className="space-y-5">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white px-2.5 py-1 shadow-xs dark:border-slate-700">
                    <BrandLogo src={EDUPULSE_LOGO_SRC} alt="EduPulse" className="h-8 w-auto object-contain" />
                  </div>
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                      <ShieldCheck className="h-4 w-4" />
                      <span>Inter-School OAuth</span>
                    </div>
                  </div>
                </div>
                <p className="text-xs font-semibold tracking-wide text-blue-700 dark:text-blue-400">
                  {EDUPULSE_MOTTO}
                </p>
                <h2 className="font-display text-2xl font-bold leading-snug text-slate-900 dark:text-white">
                  Sign in with your verified Google or Microsoft school account.
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Connect Classroom, Forms, Drive Picker, Tasks, Chat, Calendar, Docs &amp; Gmail on demand once inside
                  your portal.
                </p>
                <CampusEditorialArtwork
                  variant="signin"
                  domainBrand={loginDomainBrand}
                  className="h-44 w-full"
                />
              </div>
              <ul className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300">
                {[
                  'Students unlock My Learning, StudyFlow, SmartAttend QR & AI Tutor',
                  'Teachers & Administrators access live assessment, roster & governance tools',
                  'Gemini AI adapts strictly to your active status, role & partner school policy',
                ].map((line) => (
                  <li key={line} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </main>
      )}

      {(view === 'privacy' || view === 'terms' || view === 'aup' || view === 'help') && (
        <main className="hero-grid-bg flex-1 px-4 py-10 sm:px-6">
          <div className="mx-auto max-w-4xl space-y-6">
            <TabHeroBanner
              scene={view === 'help' ? 'public_trust' : 'legal'}
              portalRole="PUBLIC"
              eyebrow={view === 'help' ? 'Authentication & Verification' : 'EduPulse Campus Governance'}
              title={
                view === 'privacy'
                  ? 'Privacy & Data Protection Policy'
                  : view === 'terms'
                  ? 'Terms of Service'
                  : view === 'aup'
                  ? 'Acceptable Use Policy'
                  : 'Auth Providers, Verification & Support'
              }
              subtitle="Student data isolation, least-privilege Google & Microsoft OAuth scopes, and institutional compliance."
              leadingVisual={
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                  <FileText className="h-5 w-5" />
                </div>
              }
              actions={
                <button
                  type="button"
                  onClick={() => onNavigate('login')}
                  className="whitespace-nowrap shrink-0 rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-700"
                >
                  Go to Sign In
                </button>
              }
            />
            <div className="glass-card p-7 sm:p-9">
              <LegalDocumentContent section={view} />
            </div>

            {view === 'help' && (
              <div className="glass-input mt-6 space-y-3 rounded-2xl p-5 text-xs text-slate-700 dark:text-slate-300">
                <div className="font-bold text-slate-900 dark:text-white">
                  School IT Admin &amp; Workspace Compliance Resources
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900">
                    <div className="font-semibold text-slate-900 dark:text-white">School Domain Support</div>
                    <div className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                      Supports <span className="font-mono">.edu</span>, <span className="font-mono">.org</span>, and custom school Google Workspace / Microsoft 365 domains.
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900">
                    <div className="font-semibold text-slate-900 dark:text-white">Direct Legal Routes</div>
                    <div className="mt-1 truncate font-mono text-[11px]">
                      {baseOrigin}/privacy · {baseOrigin}/terms
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-3 font-semibold">
                  <a
                    href={GOOGLE_ADMIN_APP_ACCESS_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-blue-700 underline dark:text-blue-400"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Workspace Admin Trust Console</span>
                  </a>
                </div>
                <button
                  type="button"
                  onClick={handleCopyJustification}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 shadow-xs hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  {copiedSummary ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copiedSummary ? 'Scope Summary Copied' : 'Copy Institutional Scope Compliance Summary'}</span>
                </button>
              </div>
            )}
          </div>
        </main>
      )}

      <footer className="border-t border-slate-200 bg-white py-6 text-xs text-slate-600 dark:border-slate-800 dark:bg-[#0B1220] dark:text-slate-400">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <BrandLogo
              src={EDUPULSE_LOGO_SRC}
              alt="EduPulse"
              className="h-6 w-auto rounded-md border border-slate-200/80 bg-white px-1.5 py-0.5 object-contain dark:border-slate-700"
            />
            <span className="font-display font-bold text-slate-900 dark:text-white">EduPulse</span>
            <span>·</span>
            <span>{EDUPULSE_MOTTO}</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <button type="button" onClick={() => onNavigate('privacy')} className="hover:text-slate-900 hover:underline dark:hover:text-white">
              Privacy Policy
            </button>
            <button type="button" onClick={() => onNavigate('terms')} className="hover:text-slate-900 hover:underline dark:hover:text-white">
              Terms of Service
            </button>
            <button type="button" onClick={() => onNavigate('aup')} className="hover:text-slate-900 hover:underline dark:hover:text-white">
              Acceptable Use
            </button>
            <button type="button" onClick={() => onNavigate('help')} className="hover:text-slate-900 hover:underline dark:hover:text-white">
              Auth &amp; Setup Help
            </button>
            <PWAInstallButton compact />
          </div>
        </div>
      </footer>
    </div>
  );
};
