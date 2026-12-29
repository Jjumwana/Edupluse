import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileCheck2,
  GlobeLock,
  KeyRound,
  Languages,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { BrandLogo, resolveSchoolLogo } from '../../lib/branding';
import {
  callServerAIStreamWithResult,
  connectWorkspaceScopes,
  db,
  getLastWorkspaceStepDownNotice,
  GOOGLE_OAUTH_CLIENT_ID,
  testMicrosoftSignInDiagnostic,
  testServerAIDiagnostics,
} from '../../lib/firebase';
import { FormattedAiResponse } from '../FormattedAiResponse';
import { AiWritingStatus } from '../AiWritingStatus';
import { cleanAiPlainText } from '../../lib/aiFormat';
import {
  connectToSchoolWithPolicy,
  logAuditEvent,
  updateRecord,
  upsertGovernanceSettings,
} from '../../lib/firestoreService';
import { ModuleContextProps } from '../../lib/roleTheme';
import { GOOGLE_ADMIN_APP_ACCESS_URL } from '../../lib/workspace';
import {
  AIPrivilegeRule,
  EffectivePermissions,
  ModerationLogEntry,
  PortalTab,
  School,
  SystemGovernanceSettings,
  UserSecuritySettings,
} from '../../types/academic';
import { TabHeroBanner } from '../MemphisIllustration';
import { TwoFactorAuthPanel } from './TwoFactorAuthPanel';

interface TrustCenterViewProps extends ModuleContextProps {
  schools: School[];
  permissions: EffectivePermissions;
  aiPrivilege: AIPrivilegeRule | null;
  onNavigateTab: (tab: PortalTab) => void;
  moderationLogs?: ModerationLogEntry[];
  systemSettings?: SystemGovernanceSettings | null;
  onSecurityUpdated?: (settings: UserSecuritySettings | null) => void;
  onExportMyData?: () => void;
}

interface OAuthVerifyResult {
  ok: boolean;
  auditedAt: string;
  origin: string;
  projectId: string;
  oAuthClientId: string;
  microsoftRedirectUri: string;
  scorePct: number;
  checks: Array<{
    id: string;
    label: string;
    passed: boolean;
    detail: string;
  }>;
}

export const TrustCenterView: React.FC<TrustCenterViewProps> = ({
  user,
  palette,
  notify,
  schools,
  permissions,
  aiPrivilege,
  onNavigateTab,
  moderationLogs = [],
  systemSettings,
  onSecurityUpdated,
  onExportMyData,
}) => {
  const [acknowledging, setAcknowledging] = useState(false);
  const [savingConsent, setSavingConsent] = useState(false);
  const [savingRetention, setSavingRetention] = useState(false);
  const isManager = user.role === 'MANAGER';
  const isAdmin = isManager || user.role === 'ADMINISTRATOR';

  // Cross-Portal AI Policy Translator & School Rule Assistant
  const [policyLang, setPolicyLang] = useState('English');
  const [policyQuestion, setPolicyQuestion] = useState('');
  const [policyAiBusy, setPolicyAiBusy] = useState(false);
  const [policyAiWritingText, setPolicyAiWritingText] = useState('');
  const [policyAiResult, setPolicyAiResult] = useState<{
    translatedSummary: string;
    keyRules: string[];
    answer: string;
  } | null>(null);

  // Live Google OAuth Compliance Verifier
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyResult, setVerifyResult] = useState<OAuthVerifyResult | null>(null);
  const [scopeTestBusy, setScopeTestBusy] = useState<'all' | 'minimal' | 'tier1' | 'tier2' | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Microsoft Entra ID + Firebase Sign-In Wizard
  const [msMultiTenant, setMsMultiTenant] = useState(true);
  const [msTenantId, setMsTenantId] = useState('');
  const [msDomainsInput, setMsDomainsInput] = useState('');
  const [lastOAuthAuditAt, setLastOAuthAuditAt] = useState('');
  const [savingMsConfig, setSavingMsConfig] = useState(false);
  const [msTestBusy, setMsTestBusy] = useState(false);
  const [msDiagnostic, setMsDiagnostic] = useState<{
    ok: boolean;
    code: string;
    message: string;
    email?: string;
  } | null>(null);
  const [aiDiagBusy, setAiDiagBusy] = useState(false);
  const [aiDiagResult, setAiDiagResult] = useState<{
    ok: boolean;
    model?: string;
    latencyMs?: number;
    error?: string;
  } | null>(null);

  const matchedSchool = permissions.matchedSchool;
  const isPolicyAcknowledged =
    Boolean(matchedSchool) &&
    user.policyAcknowledgedSchoolId === matchedSchool?.id &&
    Boolean(user.policyAcknowledgedAt);

  useEffect(() => {
    let cancelled = false;
    getDoc(doc(db, 'systemSettings', 'governance'))
      .then((snap) => {
        if (cancelled || !snap.exists()) return;
        const data = snap.data() as {
          microsoftMultiTenant?: boolean;
          microsoftTenantId?: string;
          microsoftAllowedDomains?: string[];
          lastOAuthAuditAt?: string;
        };
        setMsMultiTenant(data.microsoftMultiTenant ?? true);
        setMsTenantId(data.microsoftTenantId || '');
        setMsDomainsInput((data.microsoftAllowedDomains || []).join(', '));
        setLastOAuthAuditAt(data.lastOAuthAuditAt || '');
      })
      .catch(() => {});

    fetch('/api/org-policy/verify')
      .then((r) => (r.ok ? r.json() : null))
      .then((data: OAuthVerifyResult | null) => {
        if (!cancelled && data && Array.isArray(data.checks)) {
          setVerifyResult(data);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  const handleCopyText = async (value: string, key: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2200);
      notify(`Copied ${label}.`, 'success');
    } catch {
      notify('Clipboard unavailable in this browser.', 'error');
    }
  };

  const handleAcknowledgeActivePolicy = async () => {
    if (!matchedSchool) return;
    setAcknowledging(true);
    try {
      await connectToSchoolWithPolicy(
        user,
        matchedSchool,
        true,
        user.verificationSource === 'PRIVATE_JOIN_CODE' ? 'PRIVATE_JOIN_CODE' : 'DOMAIN_SSO'
      );
      notify(`Policy v${matchedSchool.policyVersion || '2026.1'} acknowledged for ${matchedSchool.name}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to record policy acknowledgement.', 'error');
    } finally {
      setAcknowledging(false);
    }
  };

  const handleRunPolicyAssistant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!permissions.canUseAiStudio) {
      notify('AI Policy Assistant is disabled by your school policy.', 'error');
      return;
    }
    setPolicyAiBusy(true);
    setPolicyAiWritingText('');
    try {
      const res = await callServerAIStreamWithResult<{
        assistance: { translatedSummary: string; keyRules: string[]; answer: string };
      }>(
        '/api/ai/policy-assist',
        {
          schoolName: matchedSchool?.name || user.schoolName || 'EduPulse Platform',
          privacyFramework: matchedSchool?.privacyFramework || 'GLOBAL_STANDARD',
          policySummary:
            matchedSchool?.policyAgreementSummary ||
            'Zero-trust verified SSO access, owner-only private PII & wellbeing isolation, incremental Workspace consent, and academic integrity AI usage.',
          allowAiStudio: permissions.canUseAiStudio,
          allowExternalMessaging: permissions.allowExternalMessaging,
          allowCrossSchoolSharing: permissions.allowCrossSchoolSharing,
          guardianConsentRequired: matchedSchool?.guardianConsentRequired ?? false,
          targetLanguage: policyLang,
          question:
            policyQuestion.trim() ||
            'Explain what students, teachers, and admins can and cannot do under this school policy.',
        },
        { onWriting: (text) => setPolicyAiWritingText(text) }
      );
      setPolicyAiResult(res.assistance);
      notify(`Translated and explained campus policy in ${policyLang}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'AI Policy Assistant failed.', 'error');
    } finally {
      setPolicyAiBusy(false);
    }
  };

  const handleRunOAuthVerifier = async () => {
    setVerifyBusy(true);
    try {
      const res = await fetch('/api/org-policy/verify');
      if (!res.ok) throw new Error(`Verifier returned HTTP ${res.status}`);
      const data = (await res.json()) as OAuthVerifyResult;
      setVerifyResult(data);
      if (isManager && data.auditedAt) {
        await upsertGovernanceSettings(user, { lastOAuthAuditAt: data.auditedAt }).catch(() => {});
        setLastOAuthAuditAt(data.auditedAt);
      }
      notify(`Live OAuth Verification Audit: ${data.scorePct}% ready.`, data.ok ? 'success' : 'info');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Live OAuth verification failed.', 'error');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleTestScopePopup = async (tier: 'all' | 'minimal' | 'tier1' | 'tier2') => {
    setScopeTestBusy(tier);
    try {
      const targetGroup =
        tier === 'all'
          ? 'all'
          : tier === 'minimal'
          ? 'picker_drive'
          : tier === 'tier1'
          ? 'tier1'
          : 'calendar_gmail';
      await connectWorkspaceScopes(targetGroup);
      const stepDown = getLastWorkspaceStepDownNotice();
      if (stepDown) {
        notify(stepDown, 'info');
      } else {
        notify(
          tier === 'all'
            ? 'Full 11-App Google Workspace Suite synced cleanly!'
            : tier === 'minimal'
            ? 'Minimal Google Picker (drive.file) OAuth consent succeeded!'
            : tier === 'tier1'
            ? 'Tier 1 Core Workspace OAuth consent succeeded!'
            : 'Tier 2 Restricted Gmail/Calendar OAuth consent succeeded!',
          'success'
        );
      }
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Workspace OAuth popup cancelled or blocked.', 'error');
    } finally {
      setScopeTestBusy(null);
    }
  };

  const handleSaveMicrosoftConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isManager) return;
    if (!msMultiTenant && !msTenantId.trim()) {
      notify('Enter an Azure Entra Directory (Tenant) ID when Single-Tenant mode is selected.', 'error');
      return;
    }
    setSavingMsConfig(true);
    try {
      const domains = msDomainsInput
        .split(',')
        .map((d) => d.trim().toLowerCase())
        .filter(Boolean);
      await upsertGovernanceSettings(user, {
        microsoftMultiTenant: msMultiTenant,
        microsoftTenantId: msMultiTenant ? '' : msTenantId.trim(),
        microsoftAllowedDomains: domains,
      });
      await logAuditEvent({
        actorId: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
        action: 'UPDATE_MICROSOFT_ENTRA_CONFIG',
        targetCollection: 'systemSettings',
        targetId: 'governance',
        details: `Microsoft Entra mode: ${msMultiTenant ? 'Multi-tenant' : `Single-tenant (${msTenantId.trim()})`} · Domains: ${domains.join(', ') || 'All verified'}`,
      });
      notify('Microsoft Entra ID configuration saved to campus governance.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save Microsoft Entra config.', 'error');
    } finally {
      setSavingMsConfig(false);
    }
  };

  const handleTestMicrosoftSignIn = async () => {
    setMsTestBusy(true);
    try {
      const result = await testMicrosoftSignInDiagnostic({
        multiTenant: msMultiTenant,
        tenantId: msMultiTenant ? undefined : msTenantId.trim() || undefined,
      });
      setMsDiagnostic(result);
      notify(result.message, result.ok ? 'success' : 'error');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Microsoft Entra diagnostic failed.';
      setMsDiagnostic({ ok: false, code: 'error', message: msg });
      notify(msg, 'error');
    } finally {
      setMsTestBusy(false);
    }
  };

  const handleRunAiDiagnostics = async () => {
    setAiDiagBusy(true);
    try {
      const res = await testServerAIDiagnostics();
      setAiDiagResult({ ok: true, model: res.model, latencyMs: res.latencyMs });
      notify(`Live Gemini AI (${res.model}) responded in ${res.latencyMs}ms.`, 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Live AI diagnostics failed.';
      setAiDiagResult({ ok: false, error: msg });
      notify(msg, 'error');
    } finally {
      setAiDiagBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Trust Center Wide Hero */}
      <TabHeroBanner
        scene="trust"
        eyebrow="Zero-Trust Academic Security & Identity Verification"
        title="EduPulse Trust Center, OAuth Verifier & Entra Wizard"
        subtitle="Inspect campus policy posture, translate school rules with AI, verify live Google OAuth compliance routes, and configure Microsoft Entra ID SSO for Firebase Authentication."
        actions={
          <button
            type="button"
            onClick={() => onNavigateTab('legal')}
            className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
          >
            <FileCheck2 className="h-4 w-4" />
            <span>Privacy, Terms &amp; AUP</span>
          </button>
        }
      />

      {/* Verification & Active Organization Policy Posture */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="glass-card p-5">
          <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
            <UserCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span>Your Identity &amp; Campus Verification Posture</span>
          </h3>
          <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/70 text-xs dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="text-slate-500 dark:text-slate-400">Verified Sign-In Provider</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                {permissions.authProvider === 'microsoft.com' ? 'Microsoft Entra ID' : 'Google Account'} ·{' '}
                {permissions.isManagedOrg ? 'Campus Account' : 'Personal Account'}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="text-slate-500 dark:text-slate-400">Verification Status</span>
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {user.schoolAccountVerified || permissions.isManagedOrg ? 'Campus Verified' : 'Identity Verified'}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="text-slate-500 dark:text-slate-400">Workspace Connections</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                {permissions.canConnectWorkspaceTier2
                  ? 'Full Academic & Comms Enabled'
                  : 'Standard Classroom Tools'}
              </span>
            </div>
            <div className="flex items-center justify-between px-4 py-2.5">
              <span className="text-slate-500 dark:text-slate-400">AI Studio Access</span>
              <span className="font-semibold text-blue-700 dark:text-blue-400">
                {permissions.canUseAiStudio
                  ? aiPrivilege?.priorityTier === 'EXECUTIVE'
                    ? 'Executive Access'
                    : 'Active & Ready'
                  : 'Disabled by Campus'}
              </span>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={aiDiagBusy}
              onClick={() => void handleRunAiDiagnostics()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              <span>{aiDiagBusy ? 'Testing Gemini AI...' : 'Test Live AI Engine'}</span>
            </button>
            {aiDiagResult && (
              <span
                className={`text-[11px] font-mono font-semibold ${
                  aiDiagResult.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {aiDiagResult.ok
                  ? `${aiDiagResult.model} · ${aiDiagResult.latencyMs}ms OK`
                  : aiDiagResult.error}
              </span>
            )}
          </div>
        </div>

        {/* Contacted School Policy & Acknowledgement Card */}
        <div className="glass-card p-5">
          <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
            <GlobeLock className={`h-4 w-4 ${palette.primaryText}`} />
            <span>Active Organization Policy &amp; Compliance</span>
          </h3>
          {matchedSchool ? (
            <div className="mt-4 space-y-3">
              <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <BrandLogo
                  src={resolveSchoolLogo({ school: matchedSchool, schools }).src}
                  alt={matchedSchool.name}
                  schoolName={matchedSchool.name}
                  schoolCode={matchedSchool.code}
                  className="h-11 w-11 shrink-0 rounded-lg border border-slate-200 bg-white p-1 object-contain dark:border-slate-700"
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                    {matchedSchool.name}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {matchedSchool.domain}
                    {matchedSchool.city ? ` · ${matchedSchool.city}` : ''}
                    {matchedSchool.country ? `, ${matchedSchool.country}` : ''}
                  </div>
                </div>
                {isPolicyAcknowledged ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>Signed</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    <span>Pending</span>
                  </span>
                )}
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {matchedSchool.policyAgreementSummary ||
                  'Institutional privacy rules, Socratic AI guardrails, and verified classroom data access apply.'}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {user.role !== 'STUDENT' &&
                user.role !== 'ADMINISTRATOR' &&
                user.role !== 'TEACHER' &&
                user.role !== 'PARENT' ? (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('global_schools')}
                    className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
                  >
                    Change or Connect Another Global School
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                    <Lock className="h-3 w-3" />
                    <span>Locked to your assigned school domain</span>
                  </span>
                )}
                {!isPolicyAcknowledged && (
                  <button
                    type="button"
                    disabled={acknowledging}
                    onClick={handleAcknowledgeActivePolicy}
                    className={`rounded-xl px-3.5 py-2 text-xs font-semibold text-white ${palette.primaryBg} ${palette.primaryHover}`}
                  >
                    {acknowledging ? 'Recording...' : 'Acknowledge School Policy'}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
              {user.role === 'STUDENT'
                ? 'Your campus domain and privacy framework appear here once verified by your school.'
                : user.role === 'ADMINISTRATOR'
                ? 'Your campus domain will appear once assigned by a Primary Administrator or Trusted IT.'
                : 'No partner campus matched yet. Visit Global Schools to search worldwide schools or enter a private join code.'}
            </p>
          )}
        </div>
      </div>

      {/* Two-Factor Authentication (Authenticator App TOTP + Backup Codes) */}
      <TwoFactorAuthPanel
        user={user}
        palette={palette}
        notify={notify}
        systemSettings={systemSettings}
        onSecurityUpdated={onSecurityUpdated}
      />

      {/* GDPR / COPPA Child-Safety & Data Governance */}
      <div className="glass-card space-y-4 p-5 text-xs">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div>
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
              <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span>GDPR, COPPA Minor Safety &amp; Data Portability</span>
            </h3>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Pre-post automated child-safety screening blocks minor PII exposure, off-platform solicitation, and harassment across campus &amp; interschool rooms.
            </p>
          </div>
          {onExportMyData && (
            <button
              type="button"
              onClick={onExportMyData}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-3.5 py-2 font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export My Campus Data (.JSON)</span>
            </button>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="font-bold text-slate-900 dark:text-white">
              Privacy &amp; Guardian Consent Attestation
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-300">
              Current Status:{' '}
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                {user.minorConsentStatus ||
                  (user.role === 'STUDENT' ? 'VERIFIED_GUARDIAN' : 'ADULT_SELF_CONSENT')}
              </span>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={savingConsent}
                onClick={async () => {
                  setSavingConsent(true);
                  try {
                    const nextStatus =
                      user.role === 'STUDENT' ? 'VERIFIED_GUARDIAN' : 'ADULT_SELF_CONSENT';
                    await updateRecord('users', user.uid, { minorConsentStatus: nextStatus });
                    notify('GDPR/COPPA consent attestation updated.', 'success');
                  } catch (err: unknown) {
                    notify(err instanceof Error ? err.message : 'Unable to save consent.', 'error');
                  } finally {
                    setSavingConsent(false);
                  }
                }}
                className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                {savingConsent ? 'Saving...' : 'Confirm Privacy Consent'}
              </button>
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="font-bold text-slate-900 dark:text-white">
              Campus Data Retention Window (GDPR Art. 5)
            </div>
            <div className="text-[11px] text-slate-600 dark:text-slate-300">
              Active policy retention window:{' '}
              <span className="font-mono font-bold tabular-nums">
                {systemSettings?.defaultDataRetentionDays || 365} days
              </span>
            </div>
            {isManager && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {[180, 365, 730].map((days) => (
                  <button
                    key={days}
                    type="button"
                    disabled={savingRetention}
                    onClick={async () => {
                      setSavingRetention(true);
                      try {
                        await setDoc(
                          doc(db, 'systemSettings', 'governance'),
                          {
                            ...(!systemSettings?.schoolName
                              ? { schoolName: (user.schoolName || 'EduPulse Platform').slice(0, 120) }
                              : {}),
                            ...(!systemSettings?.domain
                              ? { domain: (user.orgDomain || user.email.split('@')[1] || 'edupulse.edu').slice(0, 80) }
                              : {}),
                            defaultDataRetentionDays: days,
                            updatedBy: user.uid,
                            updatedAt: serverTimestamp(),
                          },
                          { merge: true }
                        );
                        notify(`Default retention window set to ${days} days.`, 'success');
                      } catch (err: unknown) {
                        notify(err instanceof Error ? err.message : 'Failed updating retention.', 'error');
                      } finally {
                        setSavingRetention(false);
                      }
                    }}
                    className={`rounded-lg px-2.5 py-1 font-semibold tabular-nums ${
                      (systemSettings?.defaultDataRetentionDays || 365) === days
                        ? `${palette.primaryBg} text-white`
                        : 'border border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                    }`}
                  >
                    {days}d
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {isAdmin && (
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between">
              <div className="font-bold text-slate-900 dark:text-white">
                Automated Child-Safety Moderation Audit ({moderationLogs.length})
              </div>
              <span className="text-[11px] text-slate-500">Live campus &amp; interschool scan stream</span>
            </div>
            {moderationLogs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                No child-safety intercepts recorded yet. Messages violating minor PII or anti-harassment guardrails appear here automatically.
              </div>
            ) : (
              <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                {moderationLogs.slice(0, 15).map((m) => (
                  <div
                    key={m.id}
                    className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-950/70"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            m.severity === 'BLOCKED'
                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                          }`}
                        >
                          {m.severity}
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {m.actorName} ({m.actorRole})
                        </span>
                        <span className="text-[10px] text-slate-500">{m.channel}</span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                        {m.reason}
                      </p>
                    </div>
                    <span className="text-[10px] font-mono text-slate-400">
                      {m.categories.join(', ')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* AI Policy Translator & School Rule Assistant */}
      <div className="glass-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div>
              <h3 className="flex items-center gap-2 font-display text-base font-bold text-slate-900 dark:text-white">
                <Languages className={`h-4 w-4 ${palette.primaryText}`} />
                <span>AI Policy Translator &amp; School Rule Assistant</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Translate {matchedSchool?.name || 'EduPulse'} privacy frameworks and ask questions about AI usage, messaging, or guardian rules in your preferred language.
              </p>
            </div>
          </div>
        </div>

        <form onSubmit={handleRunPolicyAssistant} className="mt-4 grid gap-3 text-xs sm:grid-cols-12">
          <select
            value={policyLang}
            onChange={(e) => setPolicyLang(e.target.value)}
            aria-label="Target language for policy translation"
            className="sm:col-span-3 rounded-xl border border-slate-200 bg-white px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="English">English</option>
            <option value="French">French (Français)</option>
            <option value="Kinyarwanda">Kinyarwanda</option>
            <option value="Swahili">Swahili (Kiswahili)</option>
            <option value="Spanish">Spanish (Español)</option>
            <option value="Arabic">Arabic (العربية)</option>
          </select>
          <input
            value={policyQuestion}
            onChange={(e) => setPolicyQuestion(e.target.value)}
            placeholder="Ask a rule question (e.g. Can students message external schools or use AI Studio?)"
            className="sm:col-span-7 rounded-xl border border-slate-200 px-3 py-2.5 dark:border-slate-700 dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={policyAiBusy || !permissions.canUseAiStudio}
            className={`sm:col-span-2 inline-flex min-h-[42px] items-center justify-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{policyAiBusy ? 'Translating...' : 'Ask Policy AI'}</span>
          </button>
        </form>

        {policyAiBusy && (
          <div className="mt-3">
            <AiWritingStatus active={policyAiBusy} writingText={policyAiWritingText} label={`Writing policy guide (${policyLang})`} compact />
          </div>
        )}

        {policyAiResult && (
          <div className="mt-4 space-y-3 rounded-2xl border border-blue-200/80 bg-blue-50/40 p-4 text-xs dark:border-blue-900/50 dark:bg-blue-950/20">
            <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-1.5 font-bold text-slate-900 dark:text-white">
                Policy Summary ({policyLang})
              </div>
              <FormattedAiResponse text={policyAiResult.translatedSummary} compact />
            </div>
            {policyAiResult.answer && (
              <div className="rounded-xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                <div className="mb-1.5 font-bold text-slate-900 dark:text-white">Rule Guidance Answer</div>
                <FormattedAiResponse text={policyAiResult.answer} compact />
              </div>
            )}
            {policyAiResult.keyRules.length > 0 && (
              <div className="grid gap-2 sm:grid-cols-2">
                {policyAiResult.keyRules.map((rule, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span className="text-slate-700 dark:text-slate-300">{cleanAiPlainText(rule)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Live Google OAuth Compliance Verifier + Microsoft Entra ID Wizard */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Live Google OAuth Compliance Verifier */}
        <div className="glass-card space-y-4 p-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <div>
              <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
                <ShieldCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                <span>Live Google OAuth Compliance Verifier</span>
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Probes live verification URLs, Client ID parity, incremental scopes &amp; API readiness.
                {lastOAuthAuditAt ? ` Last admin audit: ${lastOAuthAuditAt.slice(0, 16).replace('T', ' ')}` : ''}
              </p>
            </div>
            <button
              type="button"
              disabled={verifyBusy}
              onClick={handleRunOAuthVerifier}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-3.5 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${verifyBusy ? 'animate-spin' : ''}`} />
              <span>{verifyBusy ? 'Auditing...' : 'Run Live Audit'}</span>
            </button>
          </div>

          {verifyResult && (
            <div className="space-y-2">
              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-950">
                <span className="font-semibold text-slate-900 dark:text-white">
                  OAuth Verification Readiness Score
                </span>
                <span
                  className={`font-mono font-bold ${
                    verifyResult.scorePct >= 90 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600'
                  }`}
                >
                  {verifyResult.scorePct}% ({verifyResult.checks.filter((c) => c.passed).length}/{verifyResult.checks.length})
                </span>
              </div>
              <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                {verifyResult.checks.map((chk) => (
                  <div
                    key={chk.id}
                    className="flex items-start gap-2 rounded-lg border border-slate-200/80 bg-white/80 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    {chk.passed ? (
                      <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    ) : (
                      <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-white">{chk.label}</div>
                      <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">{chk.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={scopeTestBusy !== null}
              onClick={() => handleTestScopePopup('all')}
              className={`rounded-xl px-3.5 py-2 text-[11px] font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
            >
              {scopeTestBusy === 'all' ? 'Syncing All 11 Apps...' : 'Sync Full Workspace (All 11 Apps)'}
            </button>
            <button
              type="button"
              disabled={scopeTestBusy !== null}
              onClick={() => handleTestScopePopup('minimal')}
              className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-900 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-200"
            >
              {scopeTestBusy === 'minimal' ? 'Connecting...' : 'Minimal File Picker (drive.file)'}
            </button>
            <button
              type="button"
              disabled={scopeTestBusy !== null}
              onClick={() => handleTestScopePopup('tier1')}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {scopeTestBusy === 'tier1' ? 'Testing Tier 1...' : 'Tier 1 Workspace Bundle'}
            </button>
            <button
              type="button"
              disabled={scopeTestBusy !== null || !permissions.canConnectWorkspaceTier2}
              onClick={() => handleTestScopePopup('tier2')}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {scopeTestBusy === 'tier2'
                ? 'Testing Tier 2...'
                : permissions.canConnectWorkspaceTier2
                ? 'Tier 2 Gmail & Calendar'
                : 'Tier 2 Locked by School Policy'}
            </button>
          </div>

          <div className="rounded-xl border border-blue-200/80 bg-blue-50/50 p-3 text-[11px] dark:border-blue-900/50 dark:bg-blue-950/30">
            <div className="font-bold text-slate-900 dark:text-white">
              Testing Mode &amp; Full Organization Workspace Sync Guide
            </div>
            <p className="mt-1 leading-relaxed text-slate-600 dark:text-slate-300">
              Any Google Workspace organization domain can sign in and sync all 11 Workspace apps during Testing &amp; Build mode using adaptive scope fallback.
              If a Google Workspace Admin policy blocks unverified third-party restricted scopes, mark this OAuth Client ID as
              Trusted in Google Admin App Access Control (or add test users in Cloud OAuth Audience):
            </p>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-950">
              <code className="truncate font-mono text-[10px] text-blue-700 dark:text-blue-400">
                {verifyResult?.oAuthClientId || GOOGLE_OAUTH_CLIENT_ID}
              </code>
              <button
                type="button"
                onClick={() =>
                  void handleCopyText(
                    verifyResult?.oAuthClientId || GOOGLE_OAUTH_CLIENT_ID,
                    'oauth_client_id',
                    'OAuth Client ID'
                  )
                }
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {copiedKey === 'oauth_client_id' ? (
                  <Check className="h-3 w-3 text-emerald-600" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{copiedKey === 'oauth_client_id' ? 'Copied!' : 'Copy Client ID'}</span>
              </button>
            </div>
            <div className="mt-2 flex flex-wrap gap-3 font-semibold">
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
          </div>
        </div>

        {/* Microsoft Entra ID Tenant Policy */}
        <div className="glass-card space-y-4 p-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <div>
              <h3 className="flex items-center gap-2 font-display text-sm font-bold text-slate-900 dark:text-white">
                <KeyRound className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <span>Microsoft Entra ID Campus Tenant Policy</span>
              </h3>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Manage school Microsoft 365 / Entra ID tenant allowlists and institutional sign-in policy.
              </p>
            </div>
          </div>

          <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
            <div className="font-semibold text-slate-800 dark:text-slate-200">
              Institutional SSO Verification Standard
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Users sign in with least-privilege identity scopes (<span className="font-mono">openid</span>,{' '}
              <span className="font-mono">profile</span>, <span className="font-mono">email</span>,{' '}
              <span className="font-mono">User.Read</span>) and are matched to school policies automatically.
            </div>
          </div>

          <form onSubmit={handleSaveMicrosoftConfig} className="space-y-3">
            <div className="flex flex-wrap gap-3">
              <label className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
                <input
                  type="radio"
                  name="ms_tenant_mode"
                  checked={msMultiTenant}
                  disabled={!isManager}
                  onChange={() => setMsMultiTenant(true)}
                />
                <span>Multi-Tenant (All School M365 Tenants)</span>
              </label>
              <label className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
                <input
                  type="radio"
                  name="ms_tenant_mode"
                  checked={!msMultiTenant}
                  disabled={!isManager}
                  onChange={() => setMsMultiTenant(false)}
                />
                <span>Single-Tenant Directory ID</span>
              </label>
            </div>

            {!msMultiTenant && (
              <input
                value={msTenantId}
                disabled={!isManager}
                onChange={(e) => setMsTenantId(e.target.value)}
                placeholder="Azure Entra Directory (Tenant) ID e.g. 72f988bf-..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono dark:border-slate-700 dark:bg-slate-950"
              />
            )}

            <input
              value={msDomainsInput}
              disabled={!isManager}
              onChange={(e) => setMsDomainsInput(e.target.value)}
              placeholder="Optional allowed Microsoft school domains (comma-separated, e.g. ksa.edu, school.org)"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-950"
            />

            <div className="flex flex-wrap gap-2">
              {isManager && (
                <button
                  type="submit"
                  disabled={savingMsConfig}
                  className={`rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  {savingMsConfig ? 'Saving...' : 'Save Entra Policy'}
                </button>
              )}
              <button
                type="button"
                disabled={msTestBusy}
                onClick={handleTestMicrosoftSignIn}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <KeyRound className="h-3.5 w-3.5 text-blue-600" />
                <span>{msTestBusy ? 'Testing Entra Popup...' : 'Test Microsoft Entra Sign-In'}</span>
              </button>
            </div>
          </form>

          {msDiagnostic && (
            <div
              className={`rounded-xl border p-3 text-[11px] ${
                msDiagnostic.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200'
                  : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200'
              }`}
            >
              <div className="flex items-start gap-2">
                {msDiagnostic.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                )}
                <div>
                  <div className="font-bold">
                    {msDiagnostic.ok ? 'Microsoft Entra Ready' : `Action Required (${msDiagnostic.code})`}
                  </div>
                  <p className="mt-0.5 leading-relaxed">{msDiagnostic.message}</p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Zero-Trust Architecture Guarantees */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {[
          {
            icon: Database,
            title: 'PII Split Isolation',
            body: 'Phone numbers, addresses, and guardian contacts reside in /userPrivate/{uid} and are inaccessible to peers or ordinary faculty.',
          },
          {
            icon: Lock,
            title: 'StudentWell Confidentiality',
            body: 'Personal mood reflections in /wellbeingEntries are strictly owner-only. Counselor tickets isolate to verified counselors and administrators.',
          },
          {
            icon: KeyRound,
            title: 'Zero-Enumeration Join Codes',
            body: 'Private campus codes are hashed via SHA-256 into /schoolJoinCodes/{hash}; non-admins cannot list or enumerate campus invite codes.',
          },
          {
            icon: Sparkles,
            title: 'Server-Verified AI Governance',
            body: 'Every Gemini API request verifies Firebase ID tokens, email_verified status, school AI toggles, and per-email Admin privilege limits server-side.',
          },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.title} className="glass-card p-5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-400">
                <Icon className="h-5 w-5" />
              </div>
              <h4 className="mt-3 font-display text-sm font-bold text-slate-900 dark:text-white">{card.title}</h4>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{card.body}</p>
            </div>
          );
        })}
      </div>

      <div className="glass-card flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
        <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
          <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          <span>
            Google Workspace API data is strictly used for classroom &amp; study workflows in compliance with Google API
            Services User Data Policy (Limited Use). Campus Leaderboard stores display names &amp; scores only—zero email addresses.
          </span>
        </div>
      </div>
    </div>
  );
};
