import React, { useMemo, useState } from 'react';
import {
  ShieldCheck,
  Sparkles,
  Headphones,
  CheckCircle2,
  Lock,
  CalendarClock,
  FileText,
  CreditCard,
  Send,
  SlidersHorizontal,
} from 'lucide-react';
import type {
  BusinessSetupConfig,
  CampusEntitlements,
  CampusSupportTicket,
  CampusSupportTopic,
  PartnerLicenseRecord,
  PortalTab,
  School,
  UserProfile,
} from '../../types/academic';
import {
  DEFAULT_RWF_PER_USD,
  PARTNER_TIER_PRESETS,
  formatBusinessMoney,
  updateCampusSupportTicketStatus,
  upsertBusinessSetupConfig,
  upsertCampusSupportTicket,
} from '../../lib/firestoreService';

interface CampusSubscriptionSupportViewProps {
  currentUser: UserProfile;
  activeSchool?: School | null;
  entitlements: CampusEntitlements;
  partnerLicenses: PartnerLicenseRecord[];
  businessConfig: BusinessSetupConfig | null;
  supportTickets: CampusSupportTicket[];
  onRequestUpgrade: (requestedTier: 'FREE_PILOT' | 'INTRO_SCHOOL', featureName: string) => Promise<void>;
  onNavigateTab: (tab: PortalTab) => void;
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

const TOPIC_OPTIONS: Array<{ value: CampusSupportTopic; label: string }> = [
  { value: 'ONBOARDING_SETUP', label: 'Campus Onboarding & Role Setup' },
  { value: 'STAFF_TRAINING', label: 'Teacher & Admin Staff Training Session' },
  { value: 'CUSTOM_BRANDING', label: 'Custom School Logo & Portal Branding' },
  { value: 'BILLING_RECEIPT', label: 'Subscription Invoice, MoMo, Bank or Cash Receipt' },
  { value: 'ERP_API_WEBHOOK', label: 'External REST API, Webhooks & ERP Sync' },
  { value: 'TECHNICAL_ISSUE', label: 'Technical Support & Bug Fix' },
];

export const CampusSubscriptionSupportView: React.FC<CampusSubscriptionSupportViewProps> = ({
  currentUser,
  activeSchool,
  entitlements,
  partnerLicenses,
  businessConfig,
  supportTickets,
  onRequestUpgrade,
  onNavigateTab,
  notify,
}) => {
  const [currency, setCurrency] = useState<'RWF' | 'USD'>(
    businessConfig?.defaultCurrency === 'USD' ? 'USD' : 'RWF'
  );
  const [topic, setTopic] = useState<CampusSupportTopic>('ONBOARDING_SETUP');
  const [preferredSlot, setPreferredSlot] = useState('Weekday after class (16:00–18:00 CAT) or Saturday morning');
  const [summary, setSummary] = useState('');
  const [submittingTicket, setSubmittingTicket] = useState(false);
  const [requestingTier, setRequestingTier] = useState<'FREE_PILOT' | 'INTRO_SCHOOL' | null>(null);
  const [togglingSim, setTogglingSim] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const rwfRate = businessConfig?.rwfPerUsdRate || DEFAULT_RWF_PER_USD;
  const schoolId = activeSchool?.id || currentUser.schoolId || 'PRIMARY_CAMPUS';
  const schoolName = activeSchool?.name || currentUser.schoolName || 'EduPulse Workspace Campus';

  const matchedLicense = useMemo(
    () =>
      partnerLicenses.find((l) => l.schoolId === schoolId) ||
      partnerLicenses.find((l) => l.schoolId === 'ALL_CAMPUSES') ||
      null,
    [partnerLicenses, schoolId]
  );

  const isManager = currentUser.role === 'MANAGER';

  const visibleTickets = useMemo(
    () =>
      supportTickets
        .filter((t) => isManager || !schoolId || t.schoolId === schoolId || t.requesterUid === currentUser.uid)
        .slice(0, 30),
    [supportTickets, isManager, schoolId, currentUser.uid]
  );

  const handleTogglePreviewSimulation = async () => {
    setTogglingSim(true);
    try {
      const nextVal = !Boolean(businessConfig?.simulateFreeCorePreview);
      await upsertBusinessSetupConfig(currentUser, { simulateFreeCorePreview: nextVal });
      notify(
        nextVal
          ? 'Free Core Preview Simulator enabled: institutional modules now show subscriber lock previews.'
          : 'Free Core Preview Simulator disabled: normal license entitlements restored.',
        'info'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update preview mode.', 'error');
    } finally {
      setTogglingSim(false);
    }
  };

  const handleRequestPlan = async (tier: 'FREE_PILOT' | 'INTRO_SCHOOL') => {
    setRequestingTier(tier);
    try {
      await onRequestUpgrade(tier, 'My School Subscription & Support');
      notify(
        tier === 'FREE_PILOT'
          ? '1-Month Free Pilot request registered in School Pilot Pipeline.'
          : 'Institutional Support Plan (RWF 50,000/mo) request registered.',
        'success'
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to submit upgrade request.', 'error');
    } finally {
      setRequestingTier(null);
    }
  };

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (summary.trim().length < 5) {
      notify('Describe your onboarding, training, or support request (at least 5 characters).', 'error');
      return;
    }
    setSubmittingTicket(true);
    try {
      await upsertCampusSupportTicket(currentUser, {
        schoolId,
        schoolName,
        topic,
        preferredSlot,
        summary,
      });
      setSummary('');
      notify('Support & onboarding request logged for the EduPulse founder/mentor desk.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to submit support ticket.', 'error');
    } finally {
      setSubmittingTicket(false);
    }
  };

  const handleUpdateTicket = async (ticketId: string, status: CampusSupportTicket['status']) => {
    try {
      await updateCampusSupportTicketStatus(currentUser, ticketId, {
        status,
        founderResponseNote: replyDrafts[ticketId] || undefined,
      });
      notify(`Support ticket updated to ${status}.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update ticket.', 'error');
    }
  };

  const featureMatrix = [
    {
      name: '1. Custom School Branding & White-Label Portal',
      freeCore: 'EduPulse Default Seal & Colors',
      paidLimit: 'Custom Crest Logo + Campus Accent + White-Label Header',
      unlocked: entitlements.customBranding,
      tab: (isManager ? 'users' : 'academics') as PortalTab,
    },
    {
      name: '2. Bulk CSV/PDF Analytics & Official Transcript Lock',
      freeCore: 'Standard Single-Student View Only',
      paidLimit: 'Unlimited Bulk CSV/PDF Governance Exports + SHA-256 Locking',
      unlocked: entitlements.bulkAnalyticsAndTranscriptLock,
      tab: 'reports' as PortalTab,
    },
    {
      name: '3. Tuition Billing (MTN MoMo, Bank & Cash Receipts)',
      freeCore: 'Fee Transparency Read-Only Preview',
      paidLimit: 'Unlimited Invoices · MoMo/Bank/Cash Official RCP Receipts',
      unlocked: entitlements.tuitionMoMoBilling,
      tab: 'fees' as PortalTab,
    },
    {
      name: '4. External ERP, REST API & Signed Webhooks',
      freeCore: 'Blocked (Internal Workspace Only)',
      paidLimit: 'Scoped /api/v1/* Keys + HMAC Webhooks + OneRoster/Odoo Sync',
      unlocked: entitlements.erpApiWebhooks,
      tab: (isManager ? 'business_hub' : 'subscription') as PortalTab,
    },
    {
      name: '5. Onboarding, Staff Training & Priority Support Desk',
      freeCore: 'Self-Service Guides Only',
      paidLimit: 'Guided Campus Onboarding + Staff Workshop + Direct Desk',
      unlocked: entitlements.onboardingAndSupportDesk,
      tab: 'subscription' as PortalTab,
    },
    {
      name: '6. Elevated Campus AI Quotas & Batch Assessment Tools',
      freeCore: '500 AI Study Runs / Month · Personal Study Tools',
      paidLimit: `${entitlements.monthlyAiQuotaLimit.toLocaleString()} AI Runs / Month + Batch Quiz & Lesson Builder`,
      unlocked: entitlements.elevatedAiQuotaAndBatchQuiz,
      tab: 'ai_studio' as PortalTab,
    },
  ];

  const introPreset = PARTNER_TIER_PRESETS.INTRO_SCHOOL;

  return (
    <div className="space-y-6">
      {/* Header & Currency Switcher */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
              <ShieldCheck className="w-4 h-4" />
              <span>Campus Subscription, Entitlements & Support Desk</span>
            </div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">
              {schoolName} — {entitlements.planLabel}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Core portals stay {formatBusinessMoney(0, currency, rwfRate)} permanently for students, teachers, and parents. Optional institutional tools sustain hosting, training, and reliable school support.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setCurrency('RWF')}
                className={`px-3 py-1.5 rounded-md transition-colors ${
                  currency === 'RWF'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                RWF
              </button>
              <button
                type="button"
                onClick={() => setCurrency('USD')}
                className={`px-3 py-1.5 rounded-md transition-colors ${
                  currency === 'USD'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                USD
              </button>
            </div>

            <button
              type="button"
              disabled={togglingSim}
              onClick={() => void handleTogglePreviewSimulation()}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold transition-colors ${
                businessConfig?.simulateFreeCorePreview
                  ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>
                {businessConfig?.simulateFreeCorePreview ? 'Exit Free Core Preview' : 'Simulate Free Core Preview'}
              </span>
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Active Plan Rate
            </div>
            <div className="mt-1 text-lg font-bold text-slate-900 dark:text-white tabular-nums">
              {entitlements.isSubscribedOrPilot
                ? matchedLicense
                  ? formatBusinessMoney(matchedLicense.monthlyRateRwf ?? PARTNER_TIER_PRESETS[matchedLicense.tier]?.monthlyRateRwf ?? 50000, currency, rwfRate)
                  : formatBusinessMoney(introPreset.monthlyRateRwf, currency, rwfRate)
                : formatBusinessMoney(0, currency, rwfRate)}
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400"> / school / mo</span>
            </div>
            <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Status: {entitlements.statusLabel}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Monthly Campus AI Quota
            </div>
            <div className="mt-1 text-lg font-bold text-slate-900 dark:text-white tabular-nums">
              {entitlements.monthlyAiQuotaLimit.toLocaleString()} runs
            </div>
            <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Capacity: up to {entitlements.maxStudentsLimit.toLocaleString()} learners
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Accepted Settlement Channels
            </div>
            <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">
              Mobile Money · Bank · Cash
            </div>
            <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              Official receipt required · No informal credit
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Agreement & Receipt Ref
            </div>
            <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
              {matchedLicense?.writtenAgreementRef || 'Written Terms Template Ready'}
            </div>
            <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
              {matchedLicense?.receiptNumber
                ? `Receipt: ${matchedLicense.receiptNumber}`
                : matchedLicense?.renewalDate
                ? `Renewal: ${matchedLicense.renewalDate}`
                : 'Pilot slots: limited to 1–2 schools'}
            </div>
          </div>
        </div>

        {/* Action Strip when unsubscribed */}
        {!entitlements.isSubscribedOrPilot && (
          <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-slate-600 dark:text-slate-300">
              Upgrade this campus to unlock all 6 optional institutional modules or claim one of the limited 1st-month Free Pilot slots.
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={requestingTier !== null}
                onClick={() => void handleRequestPlan('FREE_PILOT')}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
              >
                {requestingTier === 'FREE_PILOT' ? 'Sending...' : 'Request 1-Month Free Pilot'}
              </button>
              <button
                type="button"
                disabled={requestingTier !== null}
                onClick={() => void handleRequestPlan('INTRO_SCHOOL')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors tabular-nums"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {requestingTier === 'INTRO_SCHOOL'
                    ? 'Submitting...'
                    : `Upgrade to Institutional Plan (${formatBusinessMoney(50000, currency, rwfRate)}/mo)`}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 6 Optional Institutional Feature Entitlement Matrix */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Institutional Entitlement Matrix (6 Optional Paid Capabilities)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              All core academic portals remain RWF 0 permanently. Compare Free Core vs. Institutional Support ({formatBusinessMoney(50000, currency, rwfRate)}/mo).
            </p>
          </div>
          <CreditCard className="w-4 h-4 text-slate-400 shrink-0" />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              <tr>
                <th className="px-4 py-3 font-semibold">Institutional Capability</th>
                <th className="px-4 py-3 font-semibold">Free Core (RWF 0)</th>
                <th className="px-4 py-3 font-semibold">Pilot / Institutional ({formatBusinessMoney(50000, currency, rwfRate)}/mo)</th>
                <th className="px-4 py-3 font-semibold text-right">Campus Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {featureMatrix.map((row) => (
                <tr key={row.name} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                  <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                    <button
                      type="button"
                      onClick={() => onNavigateTab(row.tab)}
                      className="text-left hover:text-blue-600 dark:hover:text-blue-400 transition-colors"
                    >
                      {row.name}
                    </button>
                  </td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{row.freeCore}</td>
                  <td className="px-4 py-3 text-slate-700 dark:text-slate-200 font-medium">{row.paidLimit}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    {row.unlocked ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 font-semibold">
                        <CheckCircle2 className="w-3 h-3" />
                        Unlocked
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 font-semibold">
                        <Lock className="w-3 h-3" />
                        Preview Lock
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Onboarding, Staff Training & Support Desk */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400">
              <Headphones className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Onboarding, Training & Support Desk
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Schedule guided role setup, teacher workshops, or billing receipt assistance.
              </p>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 p-3 text-xs text-slate-600 dark:text-slate-300 space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
              <CalendarClock className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
              <span>Published Coordinator Hours & Coverage Policy</span>
            </div>
            <p>
              {businessConfig?.supportOutsideClassHours ||
                'Active support & campus visits run outside class hours (12–15 hrs/week during school terms), with trained backup mentor coverage during exam weeks.'}
            </p>
          </div>

          <form onSubmit={(e) => void handleSubmitTicket(e)} className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Request Topic
              </label>
              <select
                value={topic}
                onChange={(e) => setTopic(e.target.value as CampusSupportTopic)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
              >
                {TOPIC_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Preferred Session Window
              </label>
              <input
                type="text"
                value={preferredSlot}
                onChange={(e) => setPreferredSlot(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Campus Request Details
              </label>
              <textarea
                rows={3}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                placeholder="Describe staff training needs, onboarding roster count, or payment receipt questions..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
            </div>

            <button
              type="submit"
              disabled={submittingTicket}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors disabled:opacity-60"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{submittingTicket ? 'Submitting Request...' : 'Submit Onboarding / Support Request'}</span>
            </button>
          </form>
        </div>

        <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-slate-500" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Campus Onboarding & Support Queue ({visibleTickets.length})
              </h3>
            </div>
            {isManager && (
              <button
                type="button"
                onClick={() => onNavigateTab('business_hub')}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
              >
                Open Founder Business Hub
              </button>
            )}
          </div>

          {visibleTickets.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              No onboarding or support requests filed yet. Use the form to book a training session or request assistance.
            </div>
          ) : (
            <div className="space-y-3 max-h-[420px] overflow-y-auto pr-1">
              {visibleTickets.map((t) => (
                <div
                  key={t.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/30 p-3.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-slate-900 dark:text-white">
                      {t.schoolName} · {TOPIC_OPTIONS.find((o) => o.value === t.topic)?.label || t.topic}
                    </div>
                    <span className="px-2 py-0.5 rounded-md border border-slate-300 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      {t.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{t.summary}</p>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Preferred Slot: {t.preferredSlot} · Contact: {t.requesterName} ({t.requesterEmail})
                  </div>
                  {t.founderResponseNote && (
                    <div className="rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 px-2.5 py-1.5 text-xs text-blue-900 dark:text-blue-200">
                      Coordinator Note: {t.founderResponseNote}
                    </div>
                  )}
                  {isManager && (
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={replyDrafts[t.id] ?? t.founderResponseNote ?? ''}
                        onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))}
                        placeholder="Add session confirmation or response note..."
                        className="flex-1 min-w-[180px] rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1 text-xs text-slate-900 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => void handleUpdateTicket(t.id, 'SCHEDULED')}
                        className="px-2.5 py-1 rounded-md border border-blue-300 dark:border-blue-700 text-blue-700 dark:text-blue-300 text-[11px] font-semibold hover:bg-blue-50 dark:hover:bg-blue-950/40"
                      >
                        Mark Scheduled
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleUpdateTicket(t.id, 'RESOLVED')}
                        className="px-2.5 py-1 rounded-md border border-emerald-300 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                      >
                        Resolve
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
