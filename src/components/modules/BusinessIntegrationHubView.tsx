import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Calculator,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  KeyRound,
  Layers,
  MessageSquareText,
  Play,
  Plus,
  RefreshCw,
  Send,
  Server,
  ShieldCheck,
  Trash2,
  Users,
  Wallet,
  Webhook,
  XCircle,
} from 'lucide-react';
import { authenticatedApiFetch, FIREBASE_AUTH_CALLBACK_URI, GOOGLE_OAUTH_CLIENT_ID } from '../../lib/firebase';
import {
  createFeeInvoice,
  createRecord,
  DEFAULT_RWF_PER_USD,
  deleteBusinessLedgerEntry,
  deleteErpConnector,
  deleteExternalApiKey,
  deletePartnerLicense,
  deleteSchoolPilotLead,
  deleteWebhookEndpoint,
  formatBusinessMoney,
  initializeFiveMarketInterviews,
  initializeStartupAndFixedBaseline,
  logAuditEvent,
  PARTNER_TIER_PRESETS,
  recordErpSyncJob,
  recordWebhookDelivery,
  revokeExternalApiKey,
  saveErpConnector,
  saveExternalApiKey,
  saveWebhookEndpoint,
  toggleWebhookEndpoint,
  updateCampusSupportTicketStatus,
  updateErpConnectorStatus,
  upsertBusinessLedgerEntry,
  upsertBusinessSetupConfig,
  upsertMarketInterview,
  upsertParentEnrollment,
  upsertPartnerLicense,
  upsertSchoolPilotLead,
} from '../../lib/firestoreService';
import { exportToCsv } from '../../lib/exportUtils';
import { todayIso } from '../../lib/holidays';
import { ModuleContextProps } from '../../lib/roleTheme';
import {
  BusinessLedgerEntry,
  BusinessLedgerKind,
  BusinessSetupConfig,
  CampusEntitlements,
  CampusSupportTicket,
  ChecklistComplianceStatus,
  ErpConnectorRecord,
  ErpProviderKind,
  ErpSyncJobRecord,
  ExternalApiKeyRecord,
  FeeInvoice,
  MarketInterviewRecord,
  PartnerLicenseRecord,
  PartnerLicenseStatus,
  PartnerLicenseTier,
  PaymentGatewayProvider,
  PortalTab,
  RdbLegalFormPreference,
  School,
  SchoolClass,
  SchoolPilotLead,
  SchoolPilotStage,
  SystemGovernanceSettings,
  UserProfile,
  WebhookDeliveryRecord,
  WebhookEndpointRecord,
} from '../../types/academic';
import { TabHeroBanner } from '../MemphisIllustration';
import { PaidFeaturePreviewGate } from '../PaidFeaturePreviewGate';
import { BrandedQrOutreachCard } from '../BrandedQrCard';

type HubSection =
  | 'wizard'
  | 'readiness'
  | 'finance'
  | 'pilots'
  | 'licensing'
  | 'payments'
  | 'api_webhooks'
  | 'erp';

interface PublicPilotInboxEntry {
  id: string;
  schoolName: string;
  contactName: string;
  contactRole: string;
  contactPhoneOrWhatsApp: string;
  contactEmail: string;
  districtCountry: string;
  estimatedUsers: number;
  requestedTier: 'FREE_PILOT' | 'INTRO_SCHOOL' | 'GROWTH';
  paymentPreference: 'MOBILE_MONEY' | 'BANK_TRANSFER' | 'CASH_RECEIPT' | 'PILOT_FREE';
  notes?: string;
  submittedAt: string;
}

interface ServerReadinessResponse {
  ok: boolean;
  checkedAt: string;
  origin: string;
  aiConfigured: boolean;
  stripeConfigured: boolean;
  stripeWebhookConfigured?: boolean;
  flutterwaveConfigured: boolean;
  flutterwaveWebhookConfigured?: boolean;
  webhookSecretConfigured: boolean;
  webhookSecretPersistent?: boolean;
  sandboxCheckoutReady: boolean;
  settledReceiptsCount?: number;
  recentWebhookDeliveriesCount?: number;
  googleWorkspaceOAuthClientId: string;
  microsoftRedirectUri: string;
  runtimeApiKeysCount: number;
  runtimeCampusesCount: number;
  paidServicesStatus?: {
    coreFreeTierActive: boolean;
    livePaymentsReady: boolean;
    webhookVerificationReady: boolean;
    premiumAiMode: string;
  };
}

interface BusinessIntegrationHubViewProps extends ModuleContextProps {
  schools: School[];
  allUsers: UserProfile[];
  classes: SchoolClass[];
  invoices: FeeInvoice[];
  systemSettings?: SystemGovernanceSettings | null;
  businessConfig: BusinessSetupConfig | null;
  partnerLicenses: PartnerLicenseRecord[];
  apiKeys: ExternalApiKeyRecord[];
  webhookEndpoints: WebhookEndpointRecord[];
  webhookDeliveries: WebhookDeliveryRecord[];
  erpConnectors: ErpConnectorRecord[];
  erpSyncJobs: ErpSyncJobRecord[];
  entitlements?: CampusEntitlements;
  onRequestUpgrade?: (requestedTier: 'FREE_PILOT' | 'INTRO_SCHOOL', featureName: string) => Promise<void> | void;
  onOpenSubscription?: () => void;
  ledgerEntries?: BusinessLedgerEntry[];
  pilotLeads?: SchoolPilotLead[];
  marketInterviews?: MarketInterviewRecord[];
  supportTickets?: CampusSupportTicket[];
  onNavigateTab: (tab: PortalTab) => void;
}

const API_SCOPE_OPTIONS = [
  { id: 'schools:read', label: 'Read Partner Schools' },
  { id: 'licenses:read', label: 'Read SaaS Licenses' },
  { id: 'invoices:read', label: 'Read Tuition Invoices' },
  { id: 'erp:sync', label: 'Trigger ERP Roster Sync' },
];

const WEBHOOK_EVENT_OPTIONS = [
  'school.onboarded',
  'license.updated',
  'invoice.created',
  'invoice.paid',
  'erp.sync_completed',
  'user.role_approved',
  'business.test_ping',
];

const ERP_PROVIDERS: Array<{ id: ErpProviderKind; label: string; defaultMapping: string }> = [
  {
    id: 'ONEROSTER_REST',
    label: 'IMS OneRoster / SIS Sync',
    defaultMapping: 'sourcedId -> uid, givenName+familyName -> displayName, role -> role, email -> email',
  },
  {
    id: 'ODOO_ERP',
    label: 'Odoo School ERP',
    defaultMapping: 'partner_email -> parentEmail, student_name -> studentName, amount_total -> amountDue',
  },
  {
    id: 'QUICKBOOKS_FINANCE',
    label: 'QuickBooks Online Finance',
    defaultMapping: 'CustomerRef -> parentEmail, Line.Amount -> amountDue, CurrencyRef -> currency, DocNumber -> receiptNumber',
  },
  {
    id: 'HR_ROSTER_SYNC',
    label: 'HR / Staff Directory CSV & JSON',
    defaultMapping: 'staff_email -> email, full_name -> displayName, department -> department, role -> TEACHER',
  },
  {
    id: 'GOOGLE_SHEETS_SYNC',
    label: 'Google Sheets Ledger & Roster',
    defaultMapping: 'Spreadsheet Columns A-E mapped cleanly to Student, Parent Email, Campus, and Amount',
  },
];

export const BusinessIntegrationHubView: React.FC<BusinessIntegrationHubViewProps> = ({
  user,
  palette,
  notify,
  askConfirm,
  schools,
  allUsers,
  classes,
  invoices,
  systemSettings,
  businessConfig,
  partnerLicenses,
  apiKeys,
  webhookEndpoints,
  webhookDeliveries,
  erpConnectors,
  erpSyncJobs,
  entitlements,
  onRequestUpgrade,
  onOpenSubscription,
  ledgerEntries = [],
  pilotLeads = [],
  marketInterviews = [],
  supportTickets = [],
  onNavigateTab,
}) => {
  const [activeSection, setActiveSection] = useState<HubSection>(
    businessConfig?.setupCompleted ? 'readiness' : 'wizard'
  );
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3 | 4 | 5>(() => {
    const step = businessConfig?.currentWizardStep || 1;
    return (step >= 1 && step <= 5 ? step : 1) as 1 | 2 | 3 | 4 | 5;
  });
  const [displayCurrency, setDisplayCurrency] = useState<'RWF' | 'USD'>(
    businessConfig?.defaultCurrency === 'USD' ? 'USD' : 'RWF'
  );
  const rwfPerUsd = businessConfig?.rwfPerUsdRate || DEFAULT_RWF_PER_USD;

  // Live Server Readiness Probe & Public Pilot Requests Inbox
  const [serverReadiness, setServerReadiness] = useState<ServerReadinessResponse | null>(null);
  const [checkingReadiness, setCheckingReadiness] = useState(false);
  const [publicPilotInbox, setPublicPilotInbox] = useState<PublicPilotInboxEntry[]>([]);
  const [loadingPilotInbox, setLoadingPilotInbox] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');
  const [syncingAllBusiness, setSyncingAllBusiness] = useState(false);
  const [syncingDefaults, setSyncingDefaults] = useState(false);
  const [pilotQrSchoolLabel, setPilotQrSchoolLabel] = useState('');

  // Step 1 Organization & Optional First Campus
  const [operatorName, setOperatorName] = useState(
    businessConfig?.operatorName || 'EduPulse – Interschool Workspace'
  );
  const [legalEntityName, setLegalEntityName] = useState(
    businessConfig?.legalEntityName || 'EduPulse Rwanda (Student Venture)'
  );
  const [supportEmail, setSupportEmail] = useState(businessConfig?.supportEmail || user.email);
  const [defaultCurrency, setDefaultCurrency] = useState(businessConfig?.defaultCurrency || 'RWF');
  const [country, setCountry] = useState(businessConfig?.country || 'Rwanda');
  const [privacyFramework, setPrivacyFramework] = useState(
    businessConfig?.privacyFramework || 'RW_DATA_PROTECTION'
  );
  const [firstSchoolName, setFirstSchoolName] = useState('');
  const [firstSchoolDomain, setFirstSchoolDomain] = useState('');
  const [firstSchoolCity, setFirstSchoolCity] = useState('');
  const [savingWizardStep, setSavingWizardStep] = useState(false);

  // Step 2 SSO Check (Google Workspace + Microsoft Entra Only)
  const [ssoAuditBusy, setSsoAuditBusy] = useState(false);
  const [ssoAuditReport, setSsoAuditReport] = useState<{
    scorePct: number;
    checks: Array<{ id: string; label: string; passed: boolean; detail: string }>;
  } | null>(null);

  // Step 3 & Licensing Tab
  const [defaultPlanTier, setDefaultPlanTier] = useState<PartnerLicenseTier>(
    businessConfig?.defaultPlanTier || 'INTRO_SCHOOL'
  );
  const [taxRatePct, setTaxRatePct] = useState(String(businessConfig?.taxRatePct ?? 0));
  const [invoicePrefix, setInvoicePrefix] = useState(businessConfig?.invoicePrefix || 'INV-EP');

  const [licSchoolId, setLicSchoolId] = useState(schools[0]?.id || '');
  const [licTier, setLicTier] = useState<PartnerLicenseTier>('INTRO_SCHOOL');
  const [licCycle, setLicCycle] = useState<'MONTHLY' | 'ANNUAL'>('MONTHLY');
  const [licStatus, setLicStatus] = useState<PartnerLicenseStatus>('ACTIVE');
  const [licBillingEmail, setLicBillingEmail] = useState(user.email);
  const [licRenewalDate, setLicRenewalDate] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 1);
    return d.toISOString().slice(0, 10);
  });
  const [licRateRwfOverride, setLicRateRwfOverride] = useState('50000');
  const [licPaymentMethod, setLicPaymentMethod] = useState<PaymentGatewayProvider>('MOBILE_MONEY');
  const [licAgreementRef, setLicAgreementRef] = useState('');
  const [licNamedContact, setLicNamedContact] = useState(user.displayName || '');
  const [licContactPhone, setLicContactPhone] = useState('');
  const [licReceiptNumber, setLicReceiptNumber] = useState('');
  const [licNotes, setLicNotes] = useState('');
  const [savingLicense, setSavingLicense] = useState(false);

  // Step 4 & Payment Gateway Tab
  const [paymentGatewayMode, setPaymentGatewayMode] = useState<PaymentGatewayProvider>(
    businessConfig?.paymentGatewayMode || 'MOBILE_MONEY'
  );
  const [merchantDisplayName, setMerchantDisplayName] = useState(
    businessConfig?.merchantDisplayName || 'EduPulse Institutional Support & Tuition'
  );
  const [paymentCheckoutBaseUrl, setPaymentCheckoutBaseUrl] = useState(
    businessConfig?.paymentCheckoutBaseUrl || ''
  );

  // Finance & Break-Even Calculator State
  const [calcMonthlyPriceRwf, setCalcMonthlyPriceRwf] = useState(
    String(businessConfig?.introMonthlyRateRwf ?? 50000)
  );
  const [calcVariableCostRwf, setCalcVariableCostRwf] = useState(
    String(businessConfig?.variableCostPerSchoolRwf ?? 15000)
  );
  const [calcFixedCostRwf, setCalcFixedCostRwf] = useState(
    String(businessConfig?.monthlyFixedCostRwf ?? 50000)
  );
  const [calcReinvestPct, setCalcReinvestPct] = useState(
    String(businessConfig?.profitReinvestmentPct ?? 50)
  );
  const [savingFinanceModel, setSavingFinanceModel] = useState(false);
  const [initializingBaseline, setInitializingBaseline] = useState(false);

  // Business-Only Weekly Ledger Form State
  const [ledgerKind, setLedgerKind] = useState<BusinessLedgerKind>('SUBSCRIPTION_REVENUE');
  const [ledgerCategory, setLedgerCategory] = useState('School Institutional Subscription');
  const [ledgerDescription, setLedgerDescription] = useState('');
  const [ledgerAmountRwf, setLedgerAmountRwf] = useState('50000');
  const [ledgerPaymentMethod, setLedgerPaymentMethod] =
    useState<BusinessLedgerEntry['paymentMethod']>('MOBILE_MONEY');
  const [ledgerReceiptRef, setLedgerReceiptRef] = useState('');
  const [ledgerDate, setLedgerDate] = useState(() => todayIso());
  const [ledgerWalletConfirmed, setLedgerWalletConfirmed] = useState(true);
  const [ledgerSecuredStatus, setLedgerSecuredStatus] =
    useState<NonNullable<BusinessLedgerEntry['securedStatus']>>('PENDING');
  const [savingLedger, setSavingLedger] = useState(false);

  // RDB Legal & Founder Capacity Checklist State
  const [legalFormPref, setLegalFormPref] = useState<RdbLegalFormPreference>(
    businessConfig?.legalFormPreference || 'NOT_DECIDED'
  );
  const [rdbStatus, setRdbStatus] = useState<ChecklistComplianceStatus>(
    businessConfig?.rdbRegistrationStatus || 'IN_PROGRESS'
  );
  const [localAuthStatus, setLocalAuthStatus] = useState<ChecklistComplianceStatus>(
    businessConfig?.localAuthorityStatus || 'PENDING'
  );
  const [taxStatus, setTaxStatus] = useState<ChecklistComplianceStatus>(
    businessConfig?.taxComplianceStatus || 'PENDING'
  );
  const [dpStatus, setDpStatus] = useState<ChecklistComplianceStatus>(
    businessConfig?.dataProtectionStatus || 'IN_PROGRESS'
  );
  const [agreementReady, setAgreementReady] = useState(
    businessConfig?.schoolAgreementTemplateReady ?? true
  );
  const [privacyReady, setPrivacyReady] = useState(businessConfig?.privacyTermsReady ?? true);
  const [noInformalCredit, setNoInformalCredit] = useState(businessConfig?.noInformalCredit ?? true);
  const [founderHours, setFounderHours] = useState(
    businessConfig?.founderWeeklyHours || '12-15 hours/week (school terms)'
  );
  const [outsideHoursPlan, setOutsideHoursPlan] = useState(
    businessConfig?.supportOutsideClassHours ||
      'Maintenance and onboarding scheduled outside class hours (evenings & weekends).'
  );
  const [examPlan, setExamPlan] = useState(
    businessConfig?.examPeriodPlan ||
      'Reduced new feature work during exams; urgent pilot communication via trained backup mentor.'
  );
  const [backupMentor, setBackupMentor] = useState(
    businessConfig?.backupMentorContact || 'Leadership Institute Teacher Mentor'
  );
  const [savingRdbChecklist, setSavingRdbChecklist] = useState(false);

  // Pilot Pipeline & Market Interviews State
  const [leadSchoolName, setLeadSchoolName] = useState('');
  const [leadContactName, setLeadContactName] = useState('');
  const [leadContactRole, setLeadContactRole] = useState('Head Teacher / Principal');
  const [leadPhone, setLeadPhone] = useState('');
  const [leadEmail, setLeadEmail] = useState('');
  const [leadLocation, setLeadLocation] = useState('Kigali, Rwanda');
  const [leadEstUsers, setLeadEstUsers] = useState('250');
  const [leadStage, setLeadStage] = useState<SchoolPilotStage>('REQUESTED_DEMO');
  const [leadIsFreePilot, setLeadIsFreePilot] = useState(true);
  const [leadTier, setLeadTier] = useState<SchoolPilotLead['requestedTier']>('FREE_PILOT');
  const [leadPayPref, setLeadPayPref] = useState<SchoolPilotLead['paymentPreference']>('PILOT_FREE');
  const [leadAgreementRef, setLeadAgreementRef] = useState('');
  const [leadDueDate, setLeadDueDate] = useState('');
  const [leadNotes, setLeadNotes] = useState('');
  const [savingLead, setSavingLead] = useState(false);
  const [initializingInterviews, setInitializingInterviews] = useState(false);
  const [editingInterviewId, setEditingInterviewId] = useState<string | null>(null);
  const [intName, setIntName] = useState('');
  const [intWouldBuy, setIntWouldBuy] = useState<'yes' | 'no'>('yes');
  const [intPriceRwf, setIntPriceRwf] = useState('50000');
  const [intBuyMore, setIntBuyMore] = useState('');
  const [intPriority, setIntPriority] = useState('');
  const [intPrivacy, setIntPrivacy] = useState('');
  const [savingInterview, setSavingInterview] = useState(false);
  const [ticketReplyDrafts, setTicketReplyDrafts] = useState<Record<string, string>>({});

  // API Keys State
  const [keyLabel, setKeyLabel] = useState('');
  const [keySchoolId, setKeySchoolId] = useState('ALL_CAMPUSES');
  const [keyScopes, setKeyScopes] = useState<string[]>([
    'schools:read',
    'licenses:read',
    'invoices:read',
  ]);
  const [keyRpm, setKeyRpm] = useState('120');
  const [creatingKey, setCreatingKey] = useState(false);
  const [newlyIssuedRawKey, setNewlyIssuedRawKey] = useState<string | null>(null);
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);

  // Webhooks State
  const [hookLabel, setHookLabel] = useState('');
  const [hookUrl, setHookUrl] = useState('');
  const [hookSchoolId, setHookSchoolId] = useState('ALL_CAMPUSES');
  const [hookEvents, setHookEvents] = useState<string[]>([
    'invoice.paid',
    'school.onboarded',
    'business.test_ping',
  ]);
  const [creatingHook, setCreatingHook] = useState(false);
  const [newlyIssuedWebhookSecret, setNewlyIssuedWebhookSecret] = useState<string | null>(null);
  const [dispatchingHookId, setDispatchingHookId] = useState<string | null>(null);

  // ERP Connectors & Sync Runner State
  const [erpName, setErpName] = useState('');
  const [erpProvider, setErpProvider] = useState<ErpProviderKind>('ONEROSTER_REST');
  const [erpSchoolId, setErpSchoolId] = useState('ALL_CAMPUSES');
  const [erpDirection, setErpDirection] = useState<'IMPORT' | 'EXPORT' | 'BIDIRECTIONAL'>('BIDIRECTIONAL');
  const [erpEndpointRef, setErpEndpointRef] = useState('');
  const [erpMappingSummary, setErpMappingSummary] = useState(ERP_PROVIDERS[0].defaultMapping);
  const [savingConnector, setSavingConnector] = useState(false);

  const [syncConnectorId, setSyncConnectorId] = useState<string>('adhoc_sync');
  const [syncTargetEntity, setSyncTargetEntity] = useState<'USERS' | 'SCHOOLS' | 'INVOICES' | 'CLASSES'>(
    'USERS'
  );
  const [syncPayloadText, setSyncPayloadText] = useState(
    'email,displayName,role,department\nteacher.demo@campus.edu,Grace Uwimana,TEACHER,STEM\nparent.demo@family.org,Jean Bosco,PARENT,Guardian'
  );
  const [syncPreview, setSyncPreview] = useState<{
    totalRows: number;
    validRows: number;
    skippedRows: number;
    normalizedRecords: Array<Record<string, unknown>>;
    errors: string[];
  } | null>(null);
  const [syncBusy, setSyncBusy] = useState(false);

  // Sync runtime catalog to server so /api/v1/* stays up-to-date
  useEffect(() => {
    authenticatedApiFetch('/api/business/sync-runtime', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apiKeys: apiKeys.map((k) => ({
          id: k.id,
          label: k.label,
          schoolId: k.schoolId,
          keyPrefix: k.keyPrefix,
          keyHash: k.keyHash,
          scopes: k.scopes,
          status: k.status,
          rateLimitRpm: k.rateLimitRpm,
          lastUsedAt: k.lastUsedAt || '',
        })),
        licenses: partnerLicenses,
        invoices: invoices.map((inv) => ({
          id: inv.id,
          schoolId: inv.schoolId,
          schoolName: inv.schoolName,
          studentName: inv.studentName,
          title: inv.title,
          currency: inv.currency,
          amountDue: inv.amountDue,
          amountPaid: inv.amountPaid,
          status: inv.status,
          dueDate: inv.dueDate,
          receiptNumber: inv.receiptNumber || '',
        })),
      }),
    }).catch(() => {});
  }, [apiKeys, partnerLicenses, invoices]);

  useEffect(() => {
    if (!licSchoolId && schools[0]?.id) {
      setLicSchoolId(schools[0].id);
    }
  }, [licSchoolId, schools]);

  useEffect(() => {
    if (!businessConfig) return;
    setOperatorName(businessConfig.operatorName);
    setLegalEntityName(businessConfig.legalEntityName);
    setSupportEmail(businessConfig.supportEmail);
    setDefaultCurrency(businessConfig.defaultCurrency);
    setCountry(businessConfig.country);
    setPrivacyFramework(businessConfig.privacyFramework);
    setDefaultPlanTier(businessConfig.defaultPlanTier);
    setPaymentGatewayMode(businessConfig.paymentGatewayMode);
    setMerchantDisplayName(businessConfig.merchantDisplayName);
    setPaymentCheckoutBaseUrl(businessConfig.paymentCheckoutBaseUrl || '');
    setTaxRatePct(String(businessConfig.taxRatePct ?? 0));
    setInvoicePrefix(businessConfig.invoicePrefix || 'INV-EP');
    if (typeof businessConfig.introMonthlyRateRwf === 'number') {
      setCalcMonthlyPriceRwf(String(businessConfig.introMonthlyRateRwf));
    }
    if (typeof businessConfig.variableCostPerSchoolRwf === 'number') {
      setCalcVariableCostRwf(String(businessConfig.variableCostPerSchoolRwf));
    }
    if (typeof businessConfig.monthlyFixedCostRwf === 'number') {
      setCalcFixedCostRwf(String(businessConfig.monthlyFixedCostRwf));
    }
    if (typeof businessConfig.profitReinvestmentPct === 'number') {
      setCalcReinvestPct(String(businessConfig.profitReinvestmentPct));
    }
    if (businessConfig.legalFormPreference) setLegalFormPref(businessConfig.legalFormPreference);
    if (businessConfig.rdbRegistrationStatus) setRdbStatus(businessConfig.rdbRegistrationStatus);
    if (businessConfig.localAuthorityStatus) setLocalAuthStatus(businessConfig.localAuthorityStatus);
    if (businessConfig.taxComplianceStatus) setTaxStatus(businessConfig.taxComplianceStatus);
    if (businessConfig.dataProtectionStatus) setDpStatus(businessConfig.dataProtectionStatus);
    if (typeof businessConfig.schoolAgreementTemplateReady === 'boolean') {
      setAgreementReady(businessConfig.schoolAgreementTemplateReady);
    }
    if (typeof businessConfig.privacyTermsReady === 'boolean') {
      setPrivacyReady(businessConfig.privacyTermsReady);
    }
    if (typeof businessConfig.noInformalCredit === 'boolean') {
      setNoInformalCredit(businessConfig.noInformalCredit);
    }
    if (businessConfig.founderWeeklyHours) setFounderHours(businessConfig.founderWeeklyHours);
    if (businessConfig.supportOutsideClassHours) setOutsideHoursPlan(businessConfig.supportOutsideClassHours);
    if (businessConfig.examPeriodPlan) setExamPlan(businessConfig.examPeriodPlan);
    if (businessConfig.backupMentorContact) setBackupMentor(businessConfig.backupMentorContact);
  }, [businessConfig]);

  const fetchPublicPilotInbox = useCallback(async () => {
    setLoadingPilotInbox(true);
    try {
      const res = await authenticatedApiFetch('/api/business/pilot-requests');
      const data = (await res.json()) as { ok?: boolean; requests?: PublicPilotInboxEntry[] };
      if (res.ok && Array.isArray(data.requests)) {
        setPublicPilotInbox(data.requests);
      }
    } catch {
      // Ignore silent background probe errors
    } finally {
      setLoadingPilotInbox(false);
    }
  }, []);

  const runServerReadinessProbe = useCallback(async () => {
    setCheckingReadiness(true);
    try {
      const res = await authenticatedApiFetch('/api/business/readiness-check');
      const data = (await res.json()) as ServerReadinessResponse & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Readiness check failed.');
      setServerReadiness(data);
      setLastSyncedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to probe server readiness.', 'error');
    } finally {
      setCheckingReadiness(false);
    }
  }, [notify]);

  const handleRefreshAndSyncAll = useCallback(async () => {
    setSyncingAllBusiness(true);
    try {
      await Promise.allSettled([
        runServerReadinessProbe(),
        fetchPublicPilotInbox(),
        authenticatedApiFetch('/api/org-policy/verify')
          .then(async (res) => {
            if (!res.ok) return;
            const data = (await res.json()) as {
              scorePct?: number;
              checks?: Array<{ id: string; label: string; passed: boolean; detail: string }>;
            };
            if (Array.isArray(data.checks)) {
              setSsoAuditReport({ scorePct: Number(data.scorePct || 0), checks: data.checks });
            }
          })
          .catch(() => {}),
      ]);
      setLastSyncedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
      notify('All business telemetry, readiness checks, and pilot leads synced.', 'success');
    } finally {
      setSyncingAllBusiness(false);
    }
  }, [runServerReadinessProbe, fetchPublicPilotInbox, notify]);

  const handleSyncMissingRwfDefaults = async () => {
    setSyncingDefaults(true);
    try {
      const nextPatch: Partial<BusinessSetupConfig> = {
        defaultCurrency: businessConfig?.defaultCurrency || 'RWF',
        rwfPerUsdRate: businessConfig?.rwfPerUsdRate || DEFAULT_RWF_PER_USD,
        introMonthlyRateRwf: businessConfig?.introMonthlyRateRwf || 50000,
        variableCostPerSchoolRwf: businessConfig?.variableCostPerSchoolRwf ?? 15000,
        monthlyFixedCostRwf: businessConfig?.monthlyFixedCostRwf || 50000,
        startupCapitalGoalRwf: businessConfig?.startupCapitalGoalRwf || 150000,
        profitReinvestmentPct: businessConfig?.profitReinvestmentPct ?? 50,
        freePilotSlotsLimit: businessConfig?.freePilotSlotsLimit || 2,
        noInformalCredit: businessConfig?.noInformalCredit ?? true,
      };
      await upsertBusinessSetupConfig(user, nextPatch);
      setCalcMonthlyPriceRwf(String(nextPatch.introMonthlyRateRwf));
      setCalcVariableCostRwf(String(nextPatch.variableCostPerSchoolRwf));
      setCalcFixedCostRwf(String(nextPatch.monthlyFixedCostRwf));
      setCalcReinvestPct(String(nextPatch.profitReinvestmentPct));
      notify('Synced RWF 50,000/mo pricing & break-even defaults without altering saved records.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to sync RWF defaults.', 'error');
    } finally {
      setSyncingDefaults(false);
    }
  };

  useEffect(() => {
    void runServerReadinessProbe();
    void fetchPublicPilotInbox();
  }, [runServerReadinessProbe, fetchPublicPilotInbox]);

  const completedStepsSet = useMemo(
    () => new Set(businessConfig?.completedSteps || []),
    [businessConfig?.completedSteps]
  );

  const handleCopy = async (text: string, id: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKeyId(id);
      notify(`${label} copied to clipboard.`, 'success');
      window.setTimeout(() => setCopiedKeyId(null), 1800);
    } catch {
      notify('Clipboard access blocked by browser.', 'error');
    }
  };

  const handleWizardSaveStep1 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!operatorName.trim() || !legalEntityName.trim() || !supportEmail.trim()) {
      notify('Operator name, legal entity, and support email are required.', 'error');
      return;
    }
    setSavingWizardStep(true);
    try {
      if (schools.length === 0 && firstSchoolName.trim() && firstSchoolDomain.trim()) {
        const cleanDom = firstSchoolDomain.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0];
        const code = firstSchoolName
          .trim()
          .split(/\s+/)
          .map((w) => w[0])
          .join('')
          .toUpperCase()
          .slice(0, 6) || 'CAMPUS';
        const schId = await createRecord('schools', {
          name: firstSchoolName.trim().slice(0, 120),
          code,
          domain: cleanDom.slice(0, 120),
          verifiedDomains: [cleanDom.slice(0, 120)],
          city: firstSchoolCity.trim().slice(0, 80) || 'Kigali',
          country: country.trim().slice(0, 80),
          status: 'ACTIVE',
          policyMode: 'ORG_WORKSPACE_TIERED',
          visibilityMode: 'PUBLIC_PARTNER',
          verificationMethod: 'DOMAIN_AND_JOIN_CODE',
          privacyFramework,
          guardianConsentRequired: true,
          allowExternalMessaging: false,
          allowCrossSchoolSharing: true,
          allowAiStudio: true,
          allowWorkspaceSync: true,
          allowRestrictedScopes: true,
          microsoftEnabled: true,
          microsoftTenantId: 'common',
          microsoftMultiTenant: true,
          microsoftAllowedDomains: [cleanDom.slice(0, 120)],
          createdBy: user.uid,
        });
        await upsertPartnerLicense(user, {
          schoolId: schId,
          schoolName: firstSchoolName.trim(),
          tier: defaultPlanTier,
          billingCycle: 'ANNUAL',
          status: 'ACTIVE',
          renewalDate: licRenewalDate,
          billingEmail: supportEmail,
        });
      }

      const nextCompleted = Array.from(new Set([...(businessConfig?.completedSteps || []), 'ORG_BASELINE']));
      await upsertBusinessSetupConfig(user, {
        operatorName,
        legalEntityName,
        supportEmail,
        defaultCurrency,
        country,
        privacyFramework,
        currentWizardStep: 2,
        completedSteps: nextCompleted,
      });
      notify('Organization & operational baseline saved.', 'success');
      setWizardStep(2);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save Step 1.', 'error');
    } finally {
      setSavingWizardStep(false);
    }
  };

  const handleVerifyEnterpriseSso = async () => {
    setSsoAuditBusy(true);
    try {
      const res = await authenticatedApiFetch('/api/org-policy/verify');
      const data = (await res.json()) as {
        ok?: boolean;
        scorePct?: number;
        checks?: Array<{ id: string; label: string; passed: boolean; detail: string }>;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'SSO verification audit failed.');
      const checks = Array.isArray(data.checks) ? data.checks : [];
      const scorePct = Number(data.scorePct || 0);
      setSsoAuditReport({ scorePct, checks });

      const googleOk = scorePct >= 80;
      const msOk =
        Boolean(systemSettings?.microsoftMultiTenant ?? true) ||
        Boolean(systemSettings?.microsoftTenantId) ||
        (systemSettings?.microsoftAllowedDomains?.length || 0) > 0;

      const nextCompleted = Array.from(new Set([...(businessConfig?.completedSteps || []), 'SSO_LAUNCH']));
      await upsertBusinessSetupConfig(user, {
        googleWorkspaceVerified: googleOk,
        microsoftEntraVerified: msOk,
        lastSsoCheckAt: new Date().toISOString().slice(0, 40),
        currentWizardStep: 3,
        completedSteps: nextCompleted,
      });
      notify(`Enterprise SSO checked (${scorePct}% Google Workspace · Microsoft Entra ready).`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to verify Enterprise SSO.', 'error');
    } finally {
      setSsoAuditBusy(false);
    }
  };

  const handleWizardSaveStep3 = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingWizardStep(true);
    try {
      const nextCompleted = Array.from(new Set([...(businessConfig?.completedSteps || []), 'LICENSING']));
      await upsertBusinessSetupConfig(user, {
        defaultPlanTier,
        taxRatePct: Number(taxRatePct) || 0,
        invoicePrefix,
        currentWizardStep: 4,
        completedSteps: nextCompleted,
      });
      notify('Commercial SaaS tier & billing defaults saved.', 'success');
      setWizardStep(4);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save licensing defaults.', 'error');
    } finally {
      setSavingWizardStep(false);
    }
  };

  const handleWizardSaveStep4 = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingWizardStep(true);
    try {
      const nextCompleted = Array.from(new Set([...(businessConfig?.completedSteps || []), 'PAYMENT_GATEWAY']));
      await upsertBusinessSetupConfig(user, {
        paymentGatewayMode,
        merchantDisplayName,
        paymentCheckoutBaseUrl,
        currentWizardStep: 5,
        completedSteps: nextCompleted,
      });
      notify(`Payment gateway mode (${paymentGatewayMode}) saved.`, 'success');
      if (activeSection === 'wizard') setWizardStep(5);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save payment gateway config.', 'error');
    } finally {
      setSavingWizardStep(false);
    }
  };

  const handleCompleteLaunchReadiness = async () => {
    setSavingWizardStep(true);
    try {
      const nowIso = new Date().toISOString().slice(0, 40);
      const nextCompleted = Array.from(
        new Set([
          ...(businessConfig?.completedSteps || []),
          'ORG_BASELINE',
          'SSO_LAUNCH',
          'LICENSING',
          'PAYMENT_GATEWAY',
          'INTEGRATIONS_READY',
        ])
      );
      await upsertBusinessSetupConfig(user, {
        operatorName,
        legalEntityName,
        supportEmail,
        defaultCurrency,
        country,
        privacyFramework,
        defaultPlanTier,
        paymentGatewayMode,
        merchantDisplayName,
        paymentCheckoutBaseUrl,
        taxRatePct: Number(taxRatePct) || 0,
        invoicePrefix,
        setupCompleted: true,
        currentWizardStep: 5,
        completedSteps: nextCompleted,
        readyForWorkAt: nowIso,
      });
      await logAuditEvent({
        actorId: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
        action: 'COMPLETE_BUSINESS_LAUNCH_SETUP',
        targetCollection: 'businessConfig',
        targetId: 'business_readiness',
        details: `Platform marked ready for business work (${paymentGatewayMode}, ${defaultPlanTier}, Google+Microsoft SSO)`,
      }).catch(() => {});
      notify('Business integration setup complete. Platform is now Ready for Work.', 'success');
      setActiveSection('readiness');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to mark business launch complete.', 'error');
    } finally {
      setSavingWizardStep(false);
    }
  };

  const handleSavePartnerLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetSchool = schools.find((s) => s.id === licSchoolId);
    if (!targetSchool) {
      notify('Register or select a Partner School first.', 'error');
      return;
    }
    const isFreeTier = licTier === 'FREE_CORE' || licTier === 'FREE_PILOT';
    if (!isFreeTier && (!licAgreementRef.trim() || !licNamedContact.trim())) {
      notify(
        'No informal credit policy: enter a Written Agreement Reference and Named School Contact for paid school plans.',
        'error'
      );
      return;
    }
    if (licPaymentMethod === 'CASH_RECEIPT' && !isFreeTier && !licReceiptNumber.trim()) {
      notify('Cash subscriptions require an official receipt number (e.g. RCP-...)', 'error');
      return;
    }
    setSavingLicense(true);
    try {
      const preset = PARTNER_TIER_PRESETS[licTier];
      const rateRwf = isFreeTier ? 0 : Math.max(0, Math.round(Number(licRateRwfOverride) || preset.monthlyRateRwf));
      await upsertPartnerLicense(user, {
        schoolId: targetSchool.id,
        schoolName: targetSchool.name,
        tier: licTier,
        billingCycle: licCycle,
        status: licStatus,
        currency: displayCurrency,
        monthlyRateRwf: rateRwf,
        monthlyRateUsd: Math.round((rateRwf / rwfPerUsd) * 100) / 100,
        isFreePilot: licTier === 'FREE_PILOT',
        paymentMethod: licPaymentMethod,
        writtenAgreementRef: licAgreementRef,
        namedSchoolContact: licNamedContact,
        namedContactPhone: licContactPhone,
        receiptNumber: licReceiptNumber,
        paymentDueDate: licRenewalDate,
        maxStudents: preset.maxStudents,
        maxTeachers: preset.maxTeachers,
        monthlyAiQuota: preset.monthlyAiQuota,
        renewalDate: licRenewalDate,
        billingEmail: licBillingEmail || user.email,
        slaTier: preset.slaTier,
        contractNotes: licNotes,
      });
      notify(`Saved ${preset.label} license for ${targetSchool.name}.`, 'success');
      setLicNotes('');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save partner license.', 'error');
    } finally {
      setSavingLicense(false);
    }
  };

  const handleSaveFinanceModel = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingFinanceModel(true);
    try {
      await upsertBusinessSetupConfig(user, {
        introMonthlyRateRwf: Math.max(0, Math.round(Number(calcMonthlyPriceRwf) || 50000)),
        variableCostPerSchoolRwf: Math.max(0, Math.round(Number(calcVariableCostRwf) || 15000)),
        monthlyFixedCostRwf: Math.max(0, Math.round(Number(calcFixedCostRwf) || 50000)),
        profitReinvestmentPct: Math.min(100, Math.max(0, Math.round(Number(calcReinvestPct) || 50))),
      });
      notify('Unit economics & break-even targets saved.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save financial model.', 'error');
    } finally {
      setSavingFinanceModel(false);
    }
  };

  const handleInitBaselineLedger = async () => {
    setInitializingBaseline(true);
    try {
      await initializeStartupAndFixedBaseline(user);
      notify('Loaded RWF 150,000 start-up, funding & RWF 50,000/mo fixed cost baseline.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to initialize baseline items.', 'error');
    } finally {
      setInitializingBaseline(false);
    }
  };

  const handleSaveLedgerEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ledgerWalletConfirmed) {
      notify('Confirm business-only wallet separation before recording entries.', 'error');
      return;
    }
    if (!ledgerCategory.trim() || !ledgerDescription.trim()) {
      notify('Enter category and description for the ledger entry.', 'error');
      return;
    }
    setSavingLedger(true);
    try {
      await upsertBusinessLedgerEntry(user, {
        kind: ledgerKind,
        category: ledgerCategory,
        description: ledgerDescription,
        amountRwf: Number(ledgerAmountRwf) || 0,
        paymentMethod: ledgerPaymentMethod,
        receiptRef: ledgerReceiptRef,
        entryDate: ledgerDate,
        isBusinessWalletConfirmed: ledgerWalletConfirmed,
        securedStatus: ledgerKind === 'FUNDING_SOURCE' ? ledgerSecuredStatus : undefined,
      });
      setLedgerDescription('');
      setLedgerReceiptRef('');
      notify('Weekly business ledger entry saved.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save ledger entry.', 'error');
    } finally {
      setSavingLedger(false);
    }
  };

  const handleSaveRdbChecklist = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRdbChecklist(true);
    try {
      await upsertBusinessSetupConfig(user, {
        legalFormPreference: legalFormPref,
        rdbRegistrationStatus: rdbStatus,
        localAuthorityStatus: localAuthStatus,
        taxComplianceStatus: taxStatus,
        dataProtectionStatus: dpStatus,
        schoolAgreementTemplateReady: agreementReady,
        privacyTermsReady: privacyReady,
        noInformalCredit,
        founderWeeklyHours: founderHours,
        supportOutsideClassHours: outsideHoursPlan,
        examPeriodPlan: examPlan,
        backupMentorContact: backupMentor,
      });
      notify('RDB legal checklist & 12–15 hr/wk founder schedule saved.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save compliance checklist.', 'error');
    } finally {
      setSavingRdbChecklist(false);
    }
  };

  const handleSavePilotLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadSchoolName.trim() || !leadContactName.trim() || !leadEmail.trim()) {
      notify('School name, contact person, and email are required.', 'error');
      return;
    }
    if (leadStage === 'PAID_SUBSCRIPTION' && !leadIsFreePilot && (!leadAgreementRef.trim() || !leadDueDate.trim())) {
      notify('Paid subscriptions require a Written Agreement Reference and Invoice Due Date (no informal credit).', 'error');
      return;
    }
    setSavingLead(true);
    try {
      await upsertSchoolPilotLead(user, {
        schoolName: leadSchoolName,
        contactName: leadContactName,
        contactRole: leadContactRole,
        contactPhoneOrWhatsApp: leadPhone || 'Pending WhatsApp',
        contactEmail: leadEmail,
        districtCountry: leadLocation,
        estimatedUsers: Number(leadEstUsers) || 200,
        stage: leadStage,
        isFreePilotSlot: leadIsFreePilot,
        requestedTier: leadTier,
        paymentPreference: leadPayPref,
        writtenAgreementRef: leadAgreementRef,
        dueDate: leadDueDate,
        notes: leadNotes,
        source: 'MANUAL_OUTREACH',
      });
      setLeadSchoolName('');
      setLeadContactName('');
      setLeadEmail('');
      setLeadPhone('');
      setLeadAgreementRef('');
      setLeadNotes('');
      notify('School pilot lead added to 7-step funnel.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save pilot lead.', 'error');
    } finally {
      setSavingLead(false);
    }
  };

  const handleImportPublicPilot = async (item: PublicPilotInboxEntry) => {
    try {
      await upsertSchoolPilotLead(user, {
        schoolName: item.schoolName,
        contactName: item.contactName,
        contactRole: item.contactRole,
        contactPhoneOrWhatsApp: item.contactPhoneOrWhatsApp,
        contactEmail: item.contactEmail,
        districtCountry: item.districtCountry,
        estimatedUsers: item.estimatedUsers,
        stage: 'REQUESTED_DEMO',
        isFreePilotSlot: item.requestedTier === 'FREE_PILOT',
        requestedTier: item.requestedTier,
        paymentPreference: item.paymentPreference,
        notes: item.notes,
        source: 'PUBLIC_LANDING',
      });
      await authenticatedApiFetch('/api/business/pilot-requests/ack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [item.id] }),
      }).catch(() => {});
      setPublicPilotInbox((prev) => prev.filter((x) => x.id !== item.id));
      notify(`Imported ${item.schoolName} into the 7-Step Pilot Funnel.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to import public pilot inquiry.', 'error');
    }
  };

  const handleConvertLeadToLicense = async (lead: SchoolPilotLead, targetTier: 'FREE_PILOT' | 'INTRO_SCHOOL') => {
    try {
      const targetSchoolId = lead.schoolId || `sch_${lead.id.slice(0, 12)}`;
      const matchingSchool = schools.find((s) => s.id === lead.schoolId || s.name.toLowerCase() === lead.schoolName.toLowerCase());
      const finalSchoolId = matchingSchool?.id || targetSchoolId;
      const preset = PARTNER_TIER_PRESETS[targetTier];
      const nextRenewal = new Date();
      nextRenewal.setMonth(nextRenewal.getMonth() + 1);
      const dueStr = lead.dueDate || nextRenewal.toISOString().slice(0, 10);
      await upsertPartnerLicense(user, {
        schoolId: finalSchoolId,
        schoolName: lead.schoolName,
        tier: targetTier,
        billingCycle: 'MONTHLY',
        status: targetTier === 'FREE_PILOT' ? 'TRIAL' : 'ACTIVE',
        currency: 'RWF',
        monthlyRateRwf: preset.monthlyRateRwf,
        monthlyRateUsd: preset.monthlyRateUsd,
        isFreePilot: targetTier === 'FREE_PILOT',
        paymentMethod: lead.paymentPreference === 'PILOT_FREE' ? 'SANDBOX' : lead.paymentPreference,
        writtenAgreementRef: lead.writtenAgreementRef || `AGR-${lead.schoolName.slice(0, 4).toUpperCase()}-2026`,
        namedSchoolContact: lead.contactName,
        namedContactPhone: lead.contactPhoneOrWhatsApp,
        paymentDueDate: dueStr,
        renewalDate: dueStr,
        billingEmail: lead.contactEmail,
      });
      await upsertSchoolPilotLead(user, {
        ...lead,
        id: lead.id,
        schoolId: finalSchoolId,
        stage: targetTier === 'FREE_PILOT' ? 'ONBOARDED_ROLES' : 'PAID_SUBSCRIPTION',
        isFreePilotSlot: targetTier === 'FREE_PILOT',
        requestedTier: targetTier,
      });
      notify(`Activated ${preset.label} license for ${lead.schoolName}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to convert lead to license.', 'error');
    }
  };

  const handleInitFiveInterviews = async () => {
    setInitializingInterviews(true);
    try {
      await initializeFiveMarketInterviews(user);
      notify('Initialized 5 market-test customer interview slots.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to initialize interview slots.', 'error');
    } finally {
      setInitializingInterviews(false);
    }
  };

  const handleSaveInterview = async (slot: MarketInterviewRecord) => {
    setSavingInterview(true);
    try {
      await upsertMarketInterview(user, {
        id: slot.id,
        slotKey: slot.slotKey,
        participantLabel: slot.participantLabel,
        roleType: slot.roleType,
        intervieweeName: intName,
        status: 'COMPLETED',
        wouldBuy: intWouldBuy === 'yes',
        priceWillingRwf: Number(intPriceRwf) || 0,
        whatMakesBuyMore: intBuyMore,
        priorityNeed: intPriority,
        privacyConcern: intPrivacy,
        interviewDate: todayIso(),
      });
      setEditingInterviewId(null);
      notify(`Saved interview feedback for ${slot.participantLabel}.`, 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save interview notes.', 'error');
    } finally {
      setSavingInterview(false);
    }
  };

  const handleGenerateApiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyLabel.trim()) {
      notify('Enter an application or partner label for this API key.', 'error');
      return;
    }
    if (keyScopes.length === 0) {
      notify('Select at least one API permission scope.', 'error');
      return;
    }
    setCreatingKey(true);
    try {
      const res = await authenticatedApiFetch('/api/business/api-keys/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: keyLabel.trim(),
          schoolId: keySchoolId,
          scopes: keyScopes,
          rateLimitRpm: Number(keyRpm) || 120,
        }),
      });
      const data = (await res.json()) as {
        rawKey?: string;
        keyPrefix?: string;
        keyHash?: string;
        error?: string;
      };
      if (!res.ok || !data.rawKey || !data.keyPrefix || !data.keyHash) {
        throw new Error(data.error || 'Failed to generate API key.');
      }

      await saveExternalApiKey(user, {
        label: keyLabel.trim(),
        schoolId: keySchoolId,
        keyPrefix: data.keyPrefix,
        keyHash: data.keyHash,
        scopes: keyScopes,
        rateLimitRpm: Number(keyRpm) || 120,
      });

      setNewlyIssuedRawKey(data.rawKey);
      setKeyLabel('');
      notify('API key issued. Copy the plaintext token now — it will not be shown again.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to issue API key.', 'error');
    } finally {
      setCreatingKey(false);
    }
  };

  const handleCreateWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hookLabel.trim() || !hookUrl.trim().toLowerCase().startsWith('https://')) {
      notify('Enter a label and a valid public https:// webhook URL.', 'error');
      return;
    }
    if (hookEvents.length === 0) {
      notify('Select at least one webhook event.', 'error');
      return;
    }
    setCreatingHook(true);
    try {
      const secRes = await authenticatedApiFetch('/api/business/webhooks/generate-secret', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const secData = (await secRes.json()) as {
        rawSecret?: string;
        secretSuffix?: string;
        secretHash?: string;
        error?: string;
      };
      if (!secRes.ok || !secData.rawSecret || !secData.secretHash || !secData.secretSuffix) {
        throw new Error(secData.error || 'Failed to generate webhook signing secret.');
      }

      await saveWebhookEndpoint(user, {
        label: hookLabel.trim(),
        url: hookUrl.trim(),
        schoolId: hookSchoolId,
        events: hookEvents,
        secretSuffix: secData.secretSuffix,
        secretHash: secData.secretHash,
      });

      setNewlyIssuedWebhookSecret(secData.rawSecret);
      setHookLabel('');
      setHookUrl('');
      notify('HTTPS webhook endpoint subscribed with HMAC-SHA256 signing.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to create webhook endpoint.', 'error');
    } finally {
      setCreatingHook(false);
    }
  };

  const handleSendTestWebhook = async (ep: WebhookEndpointRecord) => {
    setDispatchingHookId(ep.id);
    try {
      const res = await authenticatedApiFetch('/api/business/webhooks/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: ep.url,
          eventType: 'business.test_ping',
          secretHash: ep.secretHash,
          payload: {
            endpointId: ep.id,
            schoolId: ep.schoolId,
            operator: operatorName,
            verifiedAt: new Date().toISOString(),
          },
        }),
      });
      const data = (await res.json()) as {
        httpStatus?: number;
        success?: boolean;
        latencyMs?: number;
        signatureHeader?: string;
        responseSnippet?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Webhook dispatch failed.');

      await recordWebhookDelivery(user, {
        endpointId: ep.id,
        endpointLabel: ep.label,
        eventType: 'business.test_ping',
        httpStatus: data.httpStatus ?? 0,
        success: Boolean(data.success),
        latencyMs: data.latencyMs ?? 0,
        signatureHeader: data.signatureHeader || 't=0,v1=none',
        responseSnippet: data.responseSnippet,
        previousFailureCount: ep.failureCount,
      });

      notify(
        data.success
          ? `Webhook delivered cleanly (HTTP ${data.httpStatus} in ${data.latencyMs}ms).`
          : `Webhook attempt finished with HTTP ${data.httpStatus}: ${data.responseSnippet || 'Unreachable'}`,
        data.success ? 'success' : 'info'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to dispatch webhook.', 'error');
    } finally {
      setDispatchingHookId(null);
    }
  };

  const handleSaveErpConnector = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!erpName.trim()) {
      notify('Enter a name for this ERP / HR / CRM connector.', 'error');
      return;
    }
    setSavingConnector(true);
    try {
      await saveErpConnector(user, {
        name: erpName.trim(),
        provider: erpProvider,
        schoolId: erpSchoolId,
        syncDirection: erpDirection,
        endpointOrSheetRef: erpEndpointRef,
        fieldMappingSummary: erpMappingSummary,
      });
      setErpName('');
      setErpEndpointRef('');
      notify('ERP / CRM connector registered.', 'success');
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to save ERP connector.', 'error');
    } finally {
      setSavingConnector(false);
    }
  };

  const handleRunErpDryRun = async () => {
    setSyncBusy(true);
    try {
      const res = await authenticatedApiFetch('/api/erp/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'DRY_RUN',
          targetEntity: syncTargetEntity,
          payloadText: syncPayloadText,
        }),
      });
      const data = (await res.json()) as {
        totalRows?: number;
        validRows?: number;
        skippedRows?: number;
        normalizedRecords?: Array<Record<string, unknown>>;
        errors?: string[];
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Dry-run validation failed.');
      setSyncPreview({
        totalRows: data.totalRows || 0,
        validRows: data.validRows || 0,
        skippedRows: data.skippedRows || 0,
        normalizedRecords: data.normalizedRecords || [],
        errors: data.errors || [],
      });
      notify(
        `Dry-run validated ${data.validRows || 0} of ${data.totalRows || 0} ${syncTargetEntity} rows.`,
        'success'
      );
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to parse ERP batch.', 'error');
    } finally {
      setSyncBusy(false);
    }
  };

  const handleCommitErpSync = async () => {
    if (!syncPreview || syncPreview.normalizedRecords.length === 0) {
      notify('Run Dry-Run Preview first with at least one valid row.', 'error');
      return;
    }
    setSyncBusy(true);
    let processed = 0;
    let skipped = syncPreview.skippedRows;
    const defaultSchool = schools[0];
    try {
      for (const rec of syncPreview.normalizedRecords.slice(0, 100)) {
        try {
          if (syncTargetEntity === 'SCHOOLS') {
            await createRecord('schools', {
              name: String(rec.name || 'Imported Partner School').trim().slice(0, 120),
              code: String(rec.code || 'SCH').trim().toUpperCase().slice(0, 24),
              domain: String(rec.domain || '').trim().toLowerCase().slice(0, 120),
              verifiedDomains: rec.domain ? [String(rec.domain).trim().toLowerCase().slice(0, 120)] : [],
              country: String(rec.country || country).trim().slice(0, 80),
              city: 'Main Campus',
              status: 'PARTNER',
              policyMode: 'ORG_WORKSPACE_TIERED',
              visibilityMode: 'PUBLIC_PARTNER',
              verificationMethod: 'DOMAIN_AND_JOIN_CODE',
              privacyFramework,
              guardianConsentRequired: true,
              allowExternalMessaging: false,
              allowCrossSchoolSharing: true,
              allowWorkspaceSync: true,
              allowRestrictedScopes: false,
              allowAiStudio: true,
              microsoftEnabled: true,
              microsoftTenantId: 'common',
              microsoftMultiTenant: true,
              createdBy: user.uid,
            });
            processed += 1;
          } else if (syncTargetEntity === 'USERS') {
            const roleStr = String(rec.role || 'STUDENT');
            if (roleStr === 'PARENT' && defaultSchool) {
              await upsertParentEnrollment(user, {
                parentEmail: String(rec.email || ''),
                parentDisplayName: String(rec.displayName || ''),
                schoolId: defaultSchool.id,
                schoolName: defaultSchool.name,
                linkedStudents: [],
              });
              processed += 1;
            } else {
              await createRecord('roleUpgradeRequests', {
                requesterUid: user.uid,
                requesterEmail: String(rec.email || '').toLowerCase(),
                requesterName: String(rec.displayName || rec.email || ''),
                currentRole: 'STUDENT',
                requestedRole: roleStr === 'TEACHER' ? 'TEACHER' : 'STUDENT',
                targetSchoolId: defaultSchool?.id || '',
                targetSchoolName: defaultSchool?.name || operatorName,
                justification: 'ERP / HR batch roster pre-onboarding',
                status: 'PENDING',
              });
              processed += 1;
            }
          } else if (syncTargetEntity === 'INVOICES') {
            if (!defaultSchool) {
              skipped += 1;
              continue;
            }
            await createFeeInvoice(user, {
              schoolId: defaultSchool.id,
              schoolName: defaultSchool.name,
              studentId: `erp_${processed + 1}`,
              studentName: String(rec.studentName || 'Student'),
              parentEmail: String(rec.parentEmail || ''),
              termLabel: 'ERP Sync Batch',
              title: String(rec.title || 'Tuition Fee'),
              category: 'TUITION',
              currency: String(rec.currency || defaultCurrency),
              amountDue: Number(rec.amountDue || 0),
              amountPaid: 0,
              dueDate: String(rec.dueDate || licRenewalDate),
              notes: 'Imported via Business Hub ERP Connector',
            });
            processed += 1;
          } else {
            await createRecord('classes', {
              name: String(rec.name || 'Imported Class'),
              gradeLevel: String(rec.gradeLevel || 'Grade 10'),
              subject: String(rec.subject || 'General'),
              schoolId: defaultSchool?.id || '',
              schoolName: defaultSchool?.name || operatorName,
              teacherId: user.uid,
              teacherName: user.displayName,
              joinCode: Math.random().toString(36).slice(2, 8).toUpperCase(),
              studentCount: 0,
              createdBy: user.uid,
            });
            processed += 1;
          }
        } catch {
          skipped += 1;
        }
      }

      const connector = erpConnectors.find((c) => c.id === syncConnectorId);
      await recordErpSyncJob(user, {
        connectorId: connector?.id || 'adhoc_sync',
        connectorName: connector?.name || 'Manual Batch ERP Sync',
        provider: connector?.provider || erpProvider,
        mode: 'LIVE_COMMIT',
        targetEntity: syncTargetEntity,
        totalRows: syncPreview.totalRows,
        processedRows: processed,
        skippedRows: skipped,
        status: skipped > 0 && processed === 0 ? 'FAILED' : skipped > 0 ? 'PARTIAL' : 'SUCCESS',
        summary: `Committed ${processed} ${syncTargetEntity} record(s); ${skipped} skipped.`,
      });
      notify(`ERP Sync committed ${processed} ${syncTargetEntity} record(s).`, 'success');
      setSyncPreview(null);
    } catch (err: unknown) {
      notify(err instanceof Error ? err.message : 'Unable to commit ERP sync.', 'error');
    } finally {
      setSyncBusy(false);
    }
  };

  const readinessChecks = useMemo(() => {
    const activeLicenses = partnerLicenses.filter((l) => l.status === 'ACTIVE').length;
    const activeKeys = apiKeys.filter((k) => k.status === 'ACTIVE').length;
    const activeHooks = webhookEndpoints.filter((w) => w.active).length;
    return [
      {
        id: 'org',
        label: 'Organization & Legal Profile Configured',
        done: Boolean(businessConfig?.operatorName && businessConfig?.supportEmail),
        detail: businessConfig?.legalEntityName
          ? `${businessConfig.legalEntityName} · ${businessConfig.defaultCurrency}`
          : 'Complete Step 1 in Setup Wizard',
        actionLabel: 'Configure',
        onAction: () => {
          setActiveSection('wizard');
          setWizardStep(1);
        },
      },
      {
        id: 'sso',
        label: 'Google Workspace & Microsoft Entra SSO Verified',
        done: Boolean(businessConfig?.googleWorkspaceVerified && businessConfig?.microsoftEntraVerified),
        detail: businessConfig?.lastSsoCheckAt
          ? `Last verified ${businessConfig.lastSsoCheckAt.slice(0, 16).replace('T', ' ')}`
          : 'Run live SSO check in Step 2',
        actionLabel: 'Verify SSO',
        onAction: () => {
          setActiveSection('wizard');
          setWizardStep(2);
        },
      },
      {
        id: 'schools',
        label: 'Partner Schools & Commercial Licenses',
        done: schools.length > 0 && activeLicenses > 0,
        detail: `${schools.length} partner campus(es) · ${activeLicenses} active B2B license(s)`,
        actionLabel: 'Manage Licenses',
        onAction: () => setActiveSection('licensing'),
      },
      {
        id: 'gateway',
        label: 'Tuition Payment Gateway Ready',
        done: Boolean(businessConfig?.paymentGatewayMode) && Boolean(serverReadiness?.sandboxCheckoutReady),
        detail: `Active mode: ${businessConfig?.paymentGatewayMode || 'SANDBOX'} · Live Stripe: ${
          serverReadiness?.stripeConfigured ? 'Yes' : 'Env not set (Sandbox active)'
        }`,
        actionLabel: 'Configure Gateway',
        onAction: () => setActiveSection('payments'),
      },
      {
        id: 'api',
        label: 'External REST API Keys & Webhooks',
        done: activeKeys > 0 || activeHooks > 0,
        detail: `${activeKeys} active API key(s) · ${activeHooks} active webhook endpoint(s)`,
        actionLabel: 'Open API Console',
        onAction: () => setActiveSection('api_webhooks'),
      },
      {
        id: 'erp',
        label: 'ERP / HR / CRM Connectors Ready',
        done: erpConnectors.length > 0 || erpSyncJobs.length > 0,
        detail: `${erpConnectors.length} connector(s) · ${erpSyncJobs.length} sync run(s)`,
        actionLabel: 'Open ERP Sync',
        onAction: () => setActiveSection('erp'),
      },
      {
        id: 'rdb',
        label: 'RDB Registration, Safeguarding & Founder Schedule',
        done: rdbStatus === 'VERIFIED' || (agreementReady && privacyReady && noInformalCredit),
        detail: `${legalFormPref.replace(/_/g, ' ')} · RDB: ${rdbStatus} · ${founderHours}`,
        actionLabel: 'Review RDB & Terms',
        onAction: () => setActiveSection('readiness'),
      },
      {
        id: 'interviews',
        label: 'Five Market-Test Customer Interviews (Part D)',
        done: marketInterviews.filter((i) => i.status === 'COMPLETED').length >= 5,
        detail: `${marketInterviews.filter((i) => i.status === 'COMPLETED').length}/5 completed (2 students, teacher, parent, school admin)`,
        actionLabel: 'Open Interviews',
        onAction: () => setActiveSection('pilots'),
      },
    ];
  }, [
    businessConfig,
    partnerLicenses,
    apiKeys,
    webhookEndpoints,
    schools.length,
    serverReadiness,
    erpConnectors.length,
    erpSyncJobs.length,
    rdbStatus,
    agreementReady,
    privacyReady,
    noInformalCredit,
    legalFormPref,
    founderHours,
    marketInterviews,
  ]);

  const passedCount = readinessChecks.filter((c) => c.done).length;

  return (
    <div className="space-y-6">
      <TabHeroBanner
        scene="governance"
        eyebrow="Commercial Launch · Rwanda Financial & B2B Readiness"
        title="Business Integration & Launch Readiness Hub"
        subtitle="Manage Free Core sustainability, RWF 50,000/mo institutional plans, MoMo/Bank/Cash receipts, RWF 150k startup bookkeeping, 2-school break-even, 7-step school pilots, market interviews, SSO, REST APIs, and ERP sync"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900"
              role="group"
              aria-label="Business Hub Display Currency"
            >
              {(['RWF', 'USD'] as const).map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => setDisplayCurrency(cur)}
                  className={`rounded-lg px-2.5 py-1 font-mono text-[11px] font-bold transition-colors ${
                    displayCurrency === cur
                      ? `${palette.primaryBg} text-white`
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                  }`}
                >
                  {cur}
                </button>
              ))}
            </div>
            <span className="font-mono text-xs text-slate-600 tabular-nums dark:text-slate-300">
              {businessConfig?.setupCompleted ? 'Ready for Work' : `Setup ${passedCount}/${readinessChecks.length}`}
              {lastSyncedAt ? ` · Synced ${lastSyncedAt}` : ''}
            </span>
            <button
              type="button"
              disabled={checkingReadiness || syncingAllBusiness}
              onClick={() => void handleRefreshAndSyncAll()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 dark:bg-blue-600 dark:hover:bg-blue-700 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checkingReadiness || syncingAllBusiness ? 'animate-spin' : ''}`} />
              <span>{syncingAllBusiness ? 'Syncing All...' : 'Sync & Refresh All'}</span>
            </button>
          </div>
        }
      />

      {/* Segmented Section Controls */}
      <div className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-100/80 p-1.5 dark:border-slate-800 dark:bg-slate-900">
        {(
          [
            { id: 'wizard', label: 'Setup Wizard', icon: Play },
            { id: 'readiness', label: 'Launch Readiness', icon: ShieldCheck },
            { id: 'finance', label: 'Finance & Break-Even', icon: Calculator },
            { id: 'pilots', label: 'Pilots & Interviews', icon: Users },
            { id: 'licensing', label: 'B2B Licensing', icon: Layers },
            { id: 'payments', label: 'Payment Gateway', icon: CreditCard },
            { id: 'api_webhooks', label: 'API Keys & Webhooks', icon: Webhook },
            { id: 'erp', label: 'ERP & CRM Sync', icon: FileSpreadsheet },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSection(tab.id)}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                active
                  ? `${palette.primaryBg} text-white`
                  : 'text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* SECTION 1: GUIDED FIRST-RUN BUSINESS SETUP WIZARD */}
      {activeSection === 'wizard' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Step {wizardStep} of 5 · Guided Business Setup
              </p>
              <h3 className="mt-0.5 font-display text-lg font-bold text-slate-900 dark:text-white">
                {wizardStep === 1 && 'Organization & Initial Partner Campus Baseline'}
                {wizardStep === 2 && 'Enterprise SSO Verification (Google Workspace & Microsoft Entra)'}
                {wizardStep === 3 && 'Commercial SaaS Licensing & Billing Terms'}
                {wizardStep === 4 && 'Payment Gateway & Tuition Checkout Configuration'}
                {wizardStep === 5 && 'API, Webhooks, ERP Check & Final Launch'}
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {([1, 2, 3, 4, 5] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setWizardStep(s)}
                  className={`h-8 w-8 rounded-lg font-mono text-xs font-bold tabular-nums transition-colors ${
                    wizardStep === s
                      ? `${palette.primaryBg} text-white`
                      : s < wizardStep || completedStepsSet.size >= s
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>

          {wizardStep === 1 && (
            <form onSubmit={handleWizardSaveStep1} className="mt-5 space-y-4 text-xs">
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                    Platform Operator Name
                  </label>
                  <input
                    value={operatorName}
                    onChange={(e) => setOperatorName(e.target.value)}
                    placeholder="EduPulse Education Network"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                    Legal Business Entity
                  </label>
                  <input
                    value={legalEntityName}
                    onChange={(e) => setLegalEntityName(e.target.value)}
                    placeholder="EduPulse Global Learning Ltd"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                    Commercial Support &amp; Billing Email
                  </label>
                  <input
                    type="email"
                    value={supportEmail}
                    onChange={(e) => setSupportEmail(e.target.value)}
                    placeholder="billing@yourdomain.org"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                      Currency
                    </label>
                    <select
                      value={defaultCurrency}
                      onChange={(e) => setDefaultCurrency(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="RWF">RWF</option>
                      <option value="USD">USD</option>
                      <option value="EUR">EUR</option>
                      <option value="GBP">GBP</option>
                      <option value="KES">KES</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                      Country
                    </label>
                    <input
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                      Privacy Rule
                    </label>
                    <select
                      value={privacyFramework}
                      onChange={(e) => setPrivacyFramework(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="RW_DATA_PROTECTION">Rwanda DPL</option>
                      <option value="GDPR">EU GDPR</option>
                      <option value="FERPA">US FERPA</option>
                      <option value="GLOBAL_STANDARD">Global ISO</option>
                    </select>
                  </div>
                </div>
              </div>

              {schools.length === 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
                  <p className="font-semibold text-slate-900 dark:text-white">
                    Optional: Onboard First B2B Partner School Now
                  </p>
                  <p className="mt-0.5 text-slate-500 dark:text-slate-400">
                    Leave blank to stay in clean platform mode, or enter details to register your first paying school and assign a commercial license immediately.
                  </p>
                  <div className="mt-3 grid gap-3 md:grid-cols-3">
                    <input
                      value={firstSchoolName}
                      onChange={(e) => setFirstSchoolName(e.target.value)}
                      placeholder="School Name (e.g. Kigali STEM Academy)"
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                    />
                    <input
                      value={firstSchoolDomain}
                      onChange={(e) => setFirstSchoolDomain(e.target.value)}
                      placeholder="Domain (e.g. kigalistemschool.rw)"
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                    />
                    <input
                      value={firstSchoolCity}
                      onChange={(e) => setFirstSchoolCity(e.target.value)}
                      placeholder="City"
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="submit"
                  disabled={savingWizardStep}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2.5 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  <span>{savingWizardStep ? 'Saving...' : 'Save & Continue to SSO'}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </form>
          )}

          {wizardStep === 2 && (
            <div className="mt-5 space-y-4 text-xs">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      Priority Enterprise Sign-In: Google Workspace &amp; Microsoft Entra ID Only
                    </p>
                    <p className="mt-0.5 text-slate-600 dark:text-slate-300">
                      Verify OAuth Client parity, domain allowlists, and Microsoft Entra redirect endpoints before activating business sign-in.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={ssoAuditBusy}
                    onClick={() => void handleVerifyEnterpriseSso()}
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${ssoAuditBusy ? 'animate-spin' : ''}`} />
                    <span>{ssoAuditBusy ? 'Verifying SSO...' : 'Run Enterprise SSO Verification'}</span>
                  </button>
                </div>

                <div className="mt-4 grid gap-3 md:grid-cols-2">
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                    <p className="font-semibold text-slate-900 dark:text-white">
                      Google Workspace OAuth Client
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-slate-600 break-all dark:text-slate-300">
                      {serverReadiness?.googleWorkspaceOAuthClientId || GOOGLE_OAUTH_CLIENT_ID}
                    </p>
                    <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Status: {businessConfig?.googleWorkspaceVerified ? 'Verified Ready' : 'Run audit to verify'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                    <p className="font-semibold text-slate-900 dark:text-white">
                      Microsoft Entra ID Callback URI
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-slate-600 break-all dark:text-slate-300">
                      {serverReadiness?.microsoftRedirectUri || FIREBASE_AUTH_CALLBACK_URI}
                    </p>
                    <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                      Multi-Tenant: {systemSettings?.microsoftMultiTenant !== false ? 'Enabled' : 'Restricted'} · Domains:{' '}
                      {(systemSettings?.microsoftAllowedDomains || []).join(', ') || 'All verified campuses'}
                    </p>
                  </div>
                </div>

                {ssoAuditReport && (
                  <div className="mt-3 space-y-1.5">
                    <p className="font-mono text-[11px] font-bold text-slate-800 dark:text-slate-200">
                      Live Audit Score: {ssoAuditReport.scorePct}% ({ssoAuditReport.checks.filter((c) => c.passed).length}/{ssoAuditReport.checks.length} checks passed)
                    </p>
                    <div className="grid gap-2 md:grid-cols-2">
                      {ssoAuditReport.checks.map((chk) => (
                        <div
                          key={chk.id}
                          className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900"
                        >
                          {chk.passed ? (
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          ) : (
                            <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 dark:text-white">{chk.label}</p>
                            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">{chk.detail}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setWizardStep(1)}
                    className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('trust_center')}
                    className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Open Trust Center SSO</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setWizardStep(3)}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 font-semibold text-white ${palette.primaryBg}`}
                >
                  <span>Continue to Licensing</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {wizardStep === 3 && (
            <form onSubmit={handleWizardSaveStep3} className="mt-5 space-y-4 text-xs">
              <div className="grid gap-3 md:grid-cols-3">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                    Default Partner SaaS Tier
                  </label>
                  <select
                    value={defaultPlanTier}
                    onChange={(e) => setDefaultPlanTier(e.target.value as PartnerLicenseTier)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    {(Object.keys(PARTNER_TIER_PRESETS) as PartnerLicenseTier[]).map((tier) => (
                      <option key={tier} value={tier}>
                        {PARTNER_TIER_PRESETS[tier].label} ({formatBusinessMoney(PARTNER_TIER_PRESETS[tier].monthlyRateRwf, displayCurrency, rwfPerUsd)}/mo)
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                    Invoice Number Prefix
                  </label>
                  <input
                    value={invoicePrefix}
                    onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
                    placeholder="INV-EP"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                    Default Tax / VAT (%)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    step="0.5"
                    value={taxRatePct}
                    onChange={(e) => setTaxRatePct(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 font-mono text-sm tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="flex justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setWizardStep(2)}
                  className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={savingWizardStep}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  <span>{savingWizardStep ? 'Saving...' : 'Save & Configure Payment Gateway'}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </form>
          )}

          {wizardStep === 4 && (
            <form onSubmit={handleWizardSaveStep4} className="mt-5 space-y-4 text-xs">
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                    Active Tuition &amp; Billing Gateway
                  </label>
                  <select
                    value={paymentGatewayMode}
                    onChange={(e) => setPaymentGatewayMode(e.target.value as PaymentGatewayProvider)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="MOBILE_MONEY">Mobile Money (MTN MoMo / Airtel Money)</option>
                    <option value="CASH_RECEIPT">Cash with Official Receipt Number</option>
                    <option value="BANK_TRANSFER">Bank Transfer &amp; Invoice Reference</option>
                    <option value="SANDBOX">Signed Sandbox Checkout (Instant Demo)</option>
                    <option value="STRIPE">Stripe Checkout (Live / Sandbox Fallback)</option>
                    <option value="FLUTTERWAVE">Flutterwave Cards &amp; Mobile Money</option>
                    <option value="MANUAL_BANK">Manual Bank / Slip Reference Only</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                    Merchant Display Name on Receipts
                  </label>
                  <input
                    value={merchantDisplayName}
                    onChange={(e) => setMerchantDisplayName(e.target.value)}
                    placeholder="EduPulse Tuition & Billing"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-300">
                <div>
                  Optional Live Processors: Stripe ({serverReadiness?.stripeConfigured ? 'Live Key Active' : 'Free Core / Sandbox active'}) · Flutterwave ({serverReadiness?.flutterwaveConfigured ? 'Live Key Active' : 'Free Core / Sandbox active'}).
                </div>
                <div>
                  Webhook Signing Secret: {serverReadiness?.webhookSecretPersistent ? 'Persistent server secret active' : 'Ephemeral session key (add WEBHOOK_SIGNING_SECRET in Settings > Secrets for live webhooks)'}.
                </div>
              </div>

              <div className="flex justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setWizardStep(3)}
                  className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={savingWizardStep}
                  className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  <span>{savingWizardStep ? 'Saving...' : 'Save & Final Review'}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </form>
          )}

          {wizardStep === 5 && (
            <div className="mt-5 space-y-4 text-xs">
              <div className="grid gap-3 md:grid-cols-3">
                <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
                  <p className="font-semibold text-slate-900 dark:text-white">External REST API Keys</p>
                  <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white">
                    {apiKeys.filter((k) => k.status === 'ACTIVE').length} active
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveSection('api_webhooks')}
                    className="mt-2 font-semibold text-blue-700 hover:underline dark:text-blue-400"
                  >
                    Manage API Keys &amp; Webhooks
                  </button>
                </div>
                <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
                  <p className="font-semibold text-slate-900 dark:text-white">ERP / HR / CRM Sync</p>
                  <p className="mt-1 font-mono text-base font-bold tabular-nums text-slate-900 dark:text-white">
                    {erpConnectors.length} connectors
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveSection('erp')}
                    className="mt-2 font-semibold text-blue-700 hover:underline dark:text-blue-400"
                  >
                    Open ERP Roster &amp; Finance Sync
                  </button>
                </div>
                <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
                  <p className="font-semibold text-slate-900 dark:text-white">Tuition &amp; Fee Checkout</p>
                  <p className="mt-1 font-mono text-base font-bold text-slate-900 dark:text-white">
                    {paymentGatewayMode}
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigateTab('fees')}
                    className="mt-2 font-semibold text-blue-700 hover:underline dark:text-blue-400"
                  >
                    Open Tuition &amp; Fees Module
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setWizardStep(4)}
                  className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={savingWizardStep}
                  onClick={() => void handleCompleteLaunchReadiness()}
                  className="inline-flex items-center gap-2 whitespace-nowrap shrink-0 rounded-xl bg-emerald-600 px-5 py-2.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{savingWizardStep ? 'Finalizing...' : 'Complete Setup & Mark Ready for Work'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SECTION 2: LAUNCH READINESS, RDB LEGAL & FOUNDER SCHEDULE */}
      {activeSection === 'readiness' && (
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs text-slate-500 dark:text-slate-400">Launch Status</p>
              <p className="mt-1 font-display text-xl font-bold text-slate-900 dark:text-white">
                {businessConfig?.setupCompleted ? 'Ready for Work' : 'Setup Pending'}
              </p>
              <p className="mt-1 font-mono text-[11px] tabular-nums text-slate-500">
                {passedCount}/{readinessChecks.length} checks verified
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs text-slate-500 dark:text-slate-400">Partner Schools · Licenses</p>
              <p className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                {schools.length} · {partnerLicenses.filter((l) => l.status === 'ACTIVE').length}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">Target: 2–3 schools / 300–600 users</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs text-slate-500 dark:text-slate-400">Market Interviews · Pilot Leads</p>
              <p className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                {marketInterviews.filter((i) => i.status === 'COMPLETED').length}/5 · {pilotLeads.length}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">Part D Interviews · Funnel Leads</p>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <p className="text-xs text-slate-500 dark:text-slate-400">Monthly Recurring SaaS</p>
              <p className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                {formatBusinessMoney(
                  partnerLicenses
                    .filter((l) => l.status === 'ACTIVE' && !l.isFreePilot)
                    .reduce((a, b) => a + (b.monthlyRateRwf || Math.round((b.monthlyRateUsd || 0) * rwfPerUsd)), 0),
                  displayCurrency,
                  rwfPerUsd
                )}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">B2B Commercial Run Rate</p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Production Launch Pre-Flight Checklist
              </h3>
              <button
                type="button"
                onClick={() => setActiveSection('wizard')}
                className="text-xs font-semibold text-blue-700 hover:underline dark:text-blue-400"
              >
                Re-open Setup Wizard
              </button>
            </div>
            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
              {readinessChecks.map((item) => (
                <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
                  <div className="flex items-start gap-2.5">
                    {item.done ? (
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    )}
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-white">{item.label}</p>
                      <p className="mt-0.5 text-slate-500 dark:text-slate-400">{item.detail}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={item.onAction}
                    className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    {item.actionLabel}
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Part G & Part J: RDB Registration, Safeguarding & 12-15 hr/wk Founder Schedule */}
          <form
            onSubmit={handleSaveRdbChecklist}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <CalendarClock className={`h-4 w-4 ${palette.primaryText}`} />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  RDB Registration, Safeguarding &amp; Founder Schedule (Parts G &amp; J)
                </h3>
              </div>
              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                No 24/7 promises before a team exists
              </span>
            </div>

            <div className="grid gap-3 md:grid-cols-3 lg:grid-cols-5">
              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                  Preferred Legal Form
                </label>
                <select
                  value={legalFormPref}
                  onChange={(e) => setLegalFormPref(e.target.value as RdbLegalFormPreference)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="NOT_DECIDED">Not Yet Decided</option>
                  <option value="SOLE_TRADER">Sole Trader (Investigating)</option>
                  <option value="PARTNERSHIP">Partnership</option>
                  <option value="COOPERATIVE">Cooperative</option>
                  <option value="COMPANY">Company Ltd</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                  RDB Registration
                </label>
                <select
                  value={rdbStatus}
                  onChange={(e) => setRdbStatus(e.target.value as ChecklistComplianceStatus)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="PENDING">Pending Verification</option>
                  <option value="IN_PROGRESS">In Progress (With Mentor)</option>
                  <option value="VERIFIED">Verified with RDB</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                  Local Authority Permit
                </label>
                <select
                  value={localAuthStatus}
                  onChange={(e) => setLocalAuthStatus(e.target.value as ChecklistComplianceStatus)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="PENDING">Pending Sector Check</option>
                  <option value="IN_PROGRESS">In Progress</option>
                  <option value="VERIFIED">Verified</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                  Tax Obligations (RRA)
                </label>
                <select
                  value={taxStatus}
                  onChange={(e) => setTaxStatus(e.target.value as ChecklistComplianceStatus)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="PENDING">To Confirm with RRA</option>
                  <option value="IN_PROGRESS">In Progress</option>
                  <option value="VERIFIED">Confirmed</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                  Rwanda DPL / Safeguarding
                </label>
                <select
                  value={dpStatus}
                  onChange={(e) => setDpStatus(e.target.value as ChecklistComplianceStatus)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="PENDING">Pending</option>
                  <option value="IN_PROGRESS">Drafting School Terms</option>
                  <option value="VERIFIED">DPL &amp; Consent Verified</option>
                </select>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950">
                <input
                  type="checkbox"
                  checked={agreementReady}
                  onChange={(e) => setAgreementReady(e.target.checked)}
                />
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  Written School Agreement &amp; Invoice Due Date Required
                </span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950">
                <input
                  type="checkbox"
                  checked={privacyReady}
                  onChange={(e) => setPrivacyReady(e.target.checked)}
                />
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  Privacy Policy &amp; Student Safeguarding Active
                </span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950">
                <input
                  type="checkbox"
                  checked={noInformalCredit}
                  onChange={(e) => setNoInformalCredit(e.target.checked)}
                />
                <span className="font-semibold text-slate-800 dark:text-slate-200">
                  Strict No-Informal-Credit Policy Enforced
                </span>
              </label>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                  Weekly Founder Time Budget
                </label>
                <input
                  value={founderHours}
                  onChange={(e) => setFounderHours(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                  Backup Mentor / Trusted Helper During Exams
                </label>
                <input
                  value={backupMentor}
                  onChange={(e) => setBackupMentor(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                  Maintenance &amp; Support Outside Class Hours
                </label>
                <input
                  value={outsideHoursPlan}
                  onChange={(e) => setOutsideHoursPlan(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                  Exam Period Coverage &amp; Support SLA
                </label>
                <input
                  value={examPlan}
                  onChange={(e) => setExamPlan(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingRdbChecklist}
                className={`whitespace-nowrap shrink-0 rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
              >
                {savingRdbChecklist ? 'Saving...' : 'Save RDB Legal & Founder Schedule'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SECTION 2B: RWF FINANCIAL MODEL, 2-SCHOOL BREAK-EVEN & WEEKLY BOOKKEEPING */}
      {activeSection === 'finance' && (() => {
        const priceRwf = Math.max(0, Number(calcMonthlyPriceRwf) || 0);
        const varRwf = Math.max(0, Number(calcVariableCostRwf) || 0);
        const fixedRwf = Math.max(0, Number(calcFixedCostRwf) || 0);
        const marginRwf = Math.max(0, priceRwf - varRwf);
        const breakEvenSchools = marginRwf > 0 ? Math.ceil(fixedRwf / marginRwf) : 0;
        const profit3Schools = marginRwf * 3 - fixedRwf;
        const reserve2MoTarget = fixedRwf * 2;
        const startupTotal = ledgerEntries
          .filter((e) => e.kind === 'STARTUP_COST')
          .reduce((a, b) => a + b.amountRwf, 0);
        const fundingConfirmed = ledgerEntries
          .filter((e) => e.kind === 'FUNDING_SOURCE' && e.securedStatus === 'CONFIRMED')
          .reduce((a, b) => a + b.amountRwf, 0);
        const fundingPending = ledgerEntries
          .filter((e) => e.kind === 'FUNDING_SOURCE' && e.securedStatus !== 'CONFIRMED')
          .reduce((a, b) => a + b.amountRwf, 0);
        const salesTotal = ledgerEntries
          .filter((e) => e.kind === 'SUBSCRIPTION_REVENUE')
          .reduce((a, b) => a + b.amountRwf, 0);
        const expenseTotal = ledgerEntries
          .filter((e) => e.kind === 'VARIABLE_COST' || e.kind === 'FIXED_COST')
          .reduce((a, b) => a + b.amountRwf, 0);
        const reserveActual = ledgerEntries
          .filter((e) => e.kind === 'RESERVE_REINVESTMENT')
          .reduce((a, b) => a + b.amountRwf, 0);

        return (
          <div className="space-y-5">
            {/* Unit Economics & 2-School Break-Even Calculator */}
            <div className="grid gap-5 lg:grid-cols-12">
              <form
                onSubmit={handleSaveFinanceModel}
                className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Calculator className={`h-4 w-4 ${palette.primaryText}`} />
                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      Unit Economics &amp; Break-Even Model
                    </h3>
                  </div>
                  <button
                    type="button"
                    disabled={syncingDefaults}
                    onClick={() => void handleSyncMissingRwfDefaults()}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-blue-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-sky-300 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {syncingDefaults ? 'Syncing...' : 'Sync RWF Defaults'}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                      School Price / mo (RWF)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={calcMonthlyPriceRwf}
                      onChange={(e) => setCalcMonthlyPriceRwf(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm tabular-nums dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                      Variable Cost / School (RWF)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={calcVariableCostRwf}
                      onChange={(e) => setCalcVariableCostRwf(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm tabular-nums dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                      Fixed Monthly Costs (RWF)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={calcFixedCostRwf}
                      onChange={(e) => setCalcFixedCostRwf(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm tabular-nums dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                      Net Profit Reinvestment (%)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={calcReinvestPct}
                      onChange={(e) => setCalcReinvestPct(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm tabular-nums dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={savingFinanceModel}
                  className={`w-full rounded-xl px-4 py-2.5 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  {savingFinanceModel ? 'Saving...' : 'Save Unit Economics'}
                </button>
              </form>

              <div className="grid gap-3 sm:grid-cols-2 lg:col-span-7">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-slate-500 dark:text-slate-400">Profit Margin per Subscribed School</p>
                  <p className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatBusinessMoney(marginRwf, displayCurrency, rwfPerUsd)}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    {formatBusinessMoney(priceRwf, displayCurrency, rwfPerUsd)} price minus {formatBusinessMoney(varRwf, displayCurrency, rwfPerUsd)} variable cost
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-slate-500 dark:text-slate-400">Break-Even Active Schools / Month</p>
                  <p className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                    {breakEvenSchools} active schools
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Fixed {formatBusinessMoney(fixedRwf, displayCurrency, rwfPerUsd)} / Margin {formatBusinessMoney(marginRwf, displayCurrency, rwfPerUsd)}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-slate-500 dark:text-slate-400">Projected Monthly Profit (3 Schools)</p>
                  <p className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatBusinessMoney(profit3Schools, displayCurrency, rwfPerUsd)}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Before tax &amp; salary · Recovery Month 6 · {calcReinvestPct}% reinvested
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
                  <p className="text-slate-500 dark:text-slate-400">Months 1–3 Targets &amp; Zero-Sales Reserve</p>
                  <p className="mt-1 font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatBusinessMoney(priceRwf * 6, displayCurrency, rwfPerUsd)} (6 school-mo)
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Reserve target: {formatBusinessMoney(reserve2MoTarget, displayCurrency, rwfPerUsd)} · Held: {formatBusinessMoney(reserveActual, displayCurrency, rwfPerUsd)}
                  </p>
                </div>
              </div>
            </div>

            {/* Baseline Summary + Business-Only Weekly Ledger */}
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
                <p className="text-slate-500 dark:text-slate-400">Start-Up Budget Logged</p>
                <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                  {formatBusinessMoney(startupTotal, displayCurrency, rwfPerUsd)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">Form Plan: 150,000 RWF one-time</p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
                <p className="text-slate-500 dark:text-slate-400">Funding (Secured / Pending)</p>
                <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                  {formatBusinessMoney(fundingConfirmed, displayCurrency, rwfPerUsd)} / {formatBusinessMoney(fundingPending, displayCurrency, rwfPerUsd)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">Debt / SACCO loan: RWF 0 (avoiding debt)</p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
                <p className="text-slate-500 dark:text-slate-400">Recorded School Sales</p>
                <p className="mt-1 font-mono text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatBusinessMoney(salesTotal, displayCurrency, rwfPerUsd)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">Separate business wallet receipts</p>
              </div>
              <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900">
                <p className="text-slate-500 dark:text-slate-400">Recorded Operating Expenses</p>
                <p className="mt-1 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                  {formatBusinessMoney(expenseTotal, displayCurrency, rwfPerUsd)}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">Net Profit/Loss updates weekly</p>
              </div>
            </div>

            <div className="grid gap-5 lg:grid-cols-12">
              <form
                onSubmit={handleSaveLedgerEntry}
                className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Wallet className={`h-4 w-4 ${palette.primaryText}`} />
                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      Weekly Business Bookkeeping
                    </h3>
                  </div>
                  <button
                    type="button"
                    disabled={initializingBaseline}
                    onClick={() => void handleInitBaselineLedger()}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200"
                  >
                    {initializingBaseline ? 'Loading...' : 'Initialize RWF 150k Baseline'}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <select
                    value={ledgerKind}
                    onChange={(e) => setLedgerKind(e.target.value as BusinessLedgerKind)}
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="SUBSCRIPTION_REVENUE">Sale (School Subscription)</option>
                    <option value="VARIABLE_COST">Variable Cost / Direct Expense</option>
                    <option value="FIXED_COST">Monthly Fixed Cost</option>
                    <option value="STARTUP_COST">One-Time Start-Up Cost</option>
                    <option value="FUNDING_SOURCE">Start-Up Funding Source</option>
                    <option value="RESERVE_REINVESTMENT">2-Month Reserve / Reinvestment</option>
                  </select>
                  <select
                    value={ledgerPaymentMethod}
                    onChange={(e) =>
                      setLedgerPaymentMethod(e.target.value as BusinessLedgerEntry['paymentMethod'])
                    }
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="MOBILE_MONEY">Mobile Money</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="CASH_RECEIPT">Cash (With Receipt)</option>
                    <option value="INTERNAL_RESERVE">Internal Reserve</option>
                  </select>
                </div>

                <input
                  value={ledgerCategory}
                  onChange={(e) => setLedgerCategory(e.target.value)}
                  placeholder="Category (e.g. Hosting, Internet/data, School Subscription)"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  value={ledgerDescription}
                  onChange={(e) => setLedgerDescription(e.target.value)}
                  placeholder="Description & partner/supplier..."
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="number"
                    min={0}
                    value={ledgerAmountRwf}
                    onChange={(e) => setLedgerAmountRwf(e.target.value)}
                    placeholder="Amount RWF"
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    value={ledgerReceiptRef}
                    onChange={(e) => setLedgerReceiptRef(e.target.value)}
                    placeholder="Receipt / MoMo Ref"
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    type="date"
                    value={ledgerDate}
                    onChange={(e) => setLedgerDate(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>

                {ledgerKind === 'FUNDING_SOURCE' && (
                  <select
                    value={ledgerSecuredStatus}
                    onChange={(e) =>
                      setLedgerSecuredStatus(e.target.value as NonNullable<BusinessLedgerEntry['securedStatus']>)
                    }
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="PENDING">Status: Pending Confirmation</option>
                    <option value="CONFIRMED">Status: Secured &amp; Confirmed</option>
                    <option value="AVOIDING_DEBT">Status: Avoiding Debt / RWF 0</option>
                  </select>
                )}

                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950">
                  <input
                    type="checkbox"
                    checked={ledgerWalletConfirmed}
                    onChange={(e) => setLedgerWalletConfirmed(e.target.checked)}
                  />
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    Business-Only Wallet Confirmed (No personal spending)
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={savingLedger}
                  className={`w-full rounded-xl px-4 py-2.5 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  {savingLedger ? 'Recording...' : 'Record Business Entry'}
                </button>
              </form>

              <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Business Bookkeeping Ledger ({ledgerEntries.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      exportToCsv(
                        `edupulse-business-ledger-${todayIso()}.csv`,
                        ['Date', 'Type', 'Category', 'Description', 'AmountRwf', 'Method', 'ReceiptRef', 'Status'],
                        ledgerEntries.map((row) => [
                          row.entryDate,
                          row.kind,
                          row.category,
                          row.description,
                          row.amountRwf,
                          row.paymentMethod,
                          row.receiptRef || '',
                          row.securedStatus || 'RECORDED',
                        ])
                      );
                      notify('Exported business bookkeeping ledger CSV.', 'success');
                    }}
                    className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                  >
                    <Download className="h-3 w-3" />
                    <span>Export CSV</span>
                  </button>
                </div>

                {ledgerEntries.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    No ledger entries yet. Click &ldquo;Initialize RWF 150k Baseline&rdquo; to load the form&apos;s start-up, funding, and fixed monthly cost estimates.
                  </div>
                ) : (
                  <div className="max-h-96 overflow-x-auto overflow-y-auto">
                    <table className="w-full min-w-[560px] text-left">
                      <thead className="sticky top-0 border-b border-slate-200 bg-white text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                        <tr>
                          <th className="py-2 pr-2 font-semibold">Date · Kind</th>
                          <th className="py-2 pr-2 font-semibold">Item &amp; Receipt</th>
                          <th className="py-2 pr-2 text-right font-semibold">Amount</th>
                          <th className="py-2 text-right font-semibold">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {ledgerEntries.map((item) => (
                          <tr key={item.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                            <td className="py-2 pr-2 font-mono text-[11px]">
                              <p className="font-semibold text-slate-800 dark:text-slate-200">{item.entryDate}</p>
                              <p className="text-[10px] text-slate-500">{item.kind}</p>
                            </td>
                            <td className="py-2 pr-2">
                              <p className="font-semibold text-slate-900 dark:text-white">{item.category}</p>
                              <p className="text-[11px] text-slate-500">
                                {item.description} · {item.paymentMethod}
                                {item.receiptRef ? ` (${item.receiptRef})` : ''}
                                {item.securedStatus ? ` [${item.securedStatus}]` : ''}
                              </p>
                            </td>
                            <td className="py-2 pr-2 text-right font-mono font-bold tabular-nums">
                              {formatBusinessMoney(item.amountRwf, displayCurrency, rwfPerUsd)}
                            </td>
                            <td className="py-2 text-right">
                              <button
                                type="button"
                                onClick={() => void deleteBusinessLedgerEntry(item.id)}
                                className="rounded-lg p-1 text-slate-400 hover:text-rose-600"
                                aria-label="Delete ledger entry"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* SECTION 2C: 7-STEP SCHOOL PILOTS, 5 MARKET INTERVIEWS & SUPPORT TICKETS */}
      {activeSection === 'pilots' && (() => {
        const freePilotUsed =
          pilotLeads.filter((l) => l.isFreePilotSlot).length +
          partnerLicenses.filter((l) => l.isFreePilot).length;
        const stageLabels: Array<{ id: SchoolPilotStage; label: string }> = [
          { id: 'LEARNED_ABOUT', label: '1. Learns' },
          { id: 'REQUESTED_DEMO', label: '2. Demo Req' },
          { id: 'NEEDS_AND_APPROVAL', label: '3. Approved' },
          { id: 'ONBOARDED_ROLES', label: '4. Roles Set' },
          { id: 'GUIDED_SIGNIN', label: '5. Signed In' },
          { id: 'PILOT_FEEDBACK', label: '6. Feedback' },
          { id: 'PAID_SUBSCRIPTION', label: '7. Paid Plan' },
        ];

        return (
          <div className="space-y-5">
            {/* Funnel Summary */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    7-Step School Pilot &amp; Onboarding Funnel
                  </h3>
                  <p className="text-slate-500 dark:text-slate-400">
                    6-Month Target: 2–3 schools · 300–600 users · Free 1-Month Pilot Slots Used: {freePilotUsed}/2
                  </p>
                </div>
                <button
                  type="button"
                  disabled={loadingPilotInbox}
                  onClick={() => void fetchPublicPilotInbox()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingPilotInbox ? 'animate-spin' : ''}`} />
                  <span>Check Public Pilot Inbox ({publicPilotInbox.length})</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                {stageLabels.map((st) => (
                  <div
                    key={st.id}
                    className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-center dark:border-slate-800 dark:bg-slate-950"
                  >
                    <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">{st.label}</p>
                    <p className="mt-0.5 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                      {pilotLeads.filter((l) => l.stage === st.id).length}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* In-Person School Visit Branded Pilot Demo QR Card */}
            <div className="rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    In-Person School Outreach QR Flyer (Branded EduPulse QR)
                  </h3>
                  <p className="text-slate-500 dark:text-slate-400">
                    Customize and download a crisp PNG QR card for school visits, head-teacher meetings, or ICT club demos.
                  </p>
                </div>
                <input
                  value={pilotQrSchoolLabel}
                  onChange={(e) => setPilotQrSchoolLabel(e.target.value)}
                  placeholder="Optional school label (e.g. Kigali Stem Demo)"
                  className="w-full sm:w-64 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <BrandedQrOutreachCard
                title={pilotQrSchoolLabel.trim() || 'EduPulse School Pilot & Demo'}
                subtitle="Scan with any phone camera to request a 1-month free school pilot or live demonstration."
                payload={`${typeof window !== 'undefined' ? window.location.origin : 'https://edupulse.rw'}/#pilot-request-form`}
                codeLabel="RWF 50,000/MO · FREE CORE"
                badgeKind="PILOT_DEMO"
                downloadFilename={`edupulse-pilot-qr-${(pilotQrSchoolLabel.trim() || 'school-demo')
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, '-')}.png`}
                qrSize={152}
                compact
                onDownloaded={() => notify('School Pilot QR outreach card PNG downloaded.', 'success')}
              />
            </div>

            {/* Public Landing Demo/Pilot Inbox */}
            {publicPilotInbox.length > 0 && (
              <div className="space-y-2 rounded-2xl border border-blue-200 bg-blue-50/60 p-4 text-xs dark:border-blue-900/60 dark:bg-blue-950/20">
                <p className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  New Landing Page School Demo / Pilot Requests ({publicPilotInbox.length})
                </p>
                <div className="grid gap-2.5 md:grid-cols-2">
                  {publicPilotInbox.map((req) => (
                    <div
                      key={req.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {req.schoolName} ({req.requestedTier})
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {req.contactName} ({req.contactRole}) · {req.contactPhoneOrWhatsApp} · {req.contactEmail}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleImportPublicPilot(req)}
                        className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 font-semibold text-white ${palette.primaryBg}`}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Import to Funnel</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Add School Lead + Active Pipeline */}
            <div className="grid gap-5 lg:grid-cols-12">
              <form
                onSubmit={handleSavePilotLead}
                className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center gap-2">
                  <Building2 className={`h-4 w-4 ${palette.primaryText}`} />
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Log School Pilot or Subscription Lead
                  </h3>
                </div>
                <input
                  value={leadSchoolName}
                  onChange={(e) => setLeadSchoolName(e.target.value)}
                  placeholder="School Name (e.g. Kigali Christian School)"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={leadContactName}
                    onChange={(e) => setLeadContactName(e.target.value)}
                    placeholder="Named School Contact"
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    value={leadContactRole}
                    onChange={(e) => setLeadContactRole(e.target.value)}
                    placeholder="Role (Head Teacher / Bursar)"
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    value={leadPhone}
                    onChange={(e) => setLeadPhone(e.target.value)}
                    placeholder="Phone or WhatsApp"
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    type="email"
                    value={leadEmail}
                    onChange={(e) => setLeadEmail(e.target.value)}
                    placeholder="School Email"
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    value={leadLocation}
                    onChange={(e) => setLeadLocation(e.target.value)}
                    placeholder="District / Country"
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    type="number"
                    min={1}
                    value={leadEstUsers}
                    onChange={(e) => setLeadEstUsers(e.target.value)}
                    placeholder="Est. Users"
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={leadStage}
                    onChange={(e) => setLeadStage(e.target.value as SchoolPilotStage)}
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    {stageLabels.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={leadTier}
                    onChange={(e) => {
                      const t = e.target.value as SchoolPilotLead['requestedTier'];
                      setLeadTier(t);
                      setLeadIsFreePilot(t === 'FREE_PILOT');
                    }}
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="FREE_PILOT">1-Month Free Pilot (RWF 0)</option>
                    <option value="INTRO_SCHOOL">Institutional Plan (RWF 50,000/mo)</option>
                    <option value="GROWTH">Growth Multi-Campus (RWF 120,000/mo)</option>
                  </select>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <select
                    value={leadPayPref}
                    onChange={(e) => setLeadPayPref(e.target.value as SchoolPilotLead['paymentPreference'])}
                    className="rounded-xl border border-slate-200 bg-white px-2 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="PILOT_FREE">Free Pilot</option>
                    <option value="MOBILE_MONEY">Mobile Money</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="CASH_RECEIPT">Cash Receipt</option>
                  </select>
                  <input
                    value={leadAgreementRef}
                    onChange={(e) => setLeadAgreementRef(e.target.value)}
                    placeholder="Agreement Ref (No Credit)"
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <input
                    type="date"
                    value={leadDueDate}
                    onChange={(e) => setLeadDueDate(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-2 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <input
                  value={leadNotes}
                  onChange={(e) => setLeadNotes(e.target.value)}
                  placeholder="Demo notes or next step..."
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <button
                  type="submit"
                  disabled={savingLead}
                  className={`w-full rounded-xl px-4 py-2.5 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  {savingLead ? 'Saving Lead...' : 'Add School to Pipeline'}
                </button>
              </form>

              <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Active School Pipeline ({pilotLeads.length})
                </h3>
                {pilotLeads.length === 0 ? (
                  <p className="py-6 text-center text-slate-500">
                    No school leads logged yet. Import from the Landing Form inbox or log a school visit.
                  </p>
                ) : (
                  <div className="max-h-96 space-y-2.5 overflow-y-auto">
                    {pilotLeads.map((lead) => (
                      <div
                        key={lead.id}
                        className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-white">
                              {lead.schoolName} · <span className="font-mono text-[11px]">{lead.stage}</span>
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {lead.contactName} ({lead.contactRole}) · {lead.contactPhoneOrWhatsApp} ·{' '}
                              {lead.estimatedUsers} users · {lead.paymentPreference}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleConvertLeadToLicense(lead, 'FREE_PILOT')}
                              className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                            >
                              Activate Pilot
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleConvertLeadToLicense(lead, 'INTRO_SCHOOL')}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white ${palette.primaryBg}`}
                            >
                              Activate RWF 50k/mo
                            </button>
                            <button
                              type="button"
                              onClick={() => void deleteSchoolPilotLead(lead.id)}
                              className="rounded-lg p-1 text-slate-400 hover:text-rose-600"
                              aria-label="Delete pilot lead"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Five Market-Test Interviews (Part D) */}
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Market Test: Five Potential Customer Interviews (Part D)
                  </h3>
                  <p className="text-slate-500 dark:text-slate-400">
                    Validate willingness to pay, priority features, accessibility needs, and data privacy concerns before finalizing pricing.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={initializingInterviews}
                  onClick={() => void handleInitFiveInterviews()}
                  className={`rounded-xl px-3.5 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                >
                  {initializingInterviews ? 'Creating...' : 'Initialize 5 Interview Slots'}
                </button>
              </div>

              {marketInterviews.length === 0 ? (
                <p className="py-4 text-center text-slate-500">
                  No interview slots initialized yet. Click &ldquo;Initialize 5 Interview Slots&rdquo; to create Student 1, Student 2, Teacher 1, Parent 1, and School Administrator records.
                </p>
              ) : (
                <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {marketInterviews.map((slot) => {
                    const editing = editingInterviewId === slot.id;
                    return (
                      <div
                        key={slot.id}
                        className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-950"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {slot.participantLabel}
                          </span>
                          <span className="font-mono text-[10px] font-bold text-slate-500">
                            {slot.status}
                          </span>
                        </div>
                        {!editing ? (
                          <>
                            <p className="text-[11px] text-slate-600 dark:text-slate-300">
                              Interviewee: {slot.intervieweeName || 'Pending interview'}
                            </p>
                            <p className="font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-300">
                              Would Buy: {slot.wouldBuy === undefined ? 'Pending' : slot.wouldBuy ? 'Yes' : 'No'} · Price:{' '}
                              {typeof slot.priceWillingRwf === 'number'
                                ? formatBusinessMoney(slot.priceWillingRwf, displayCurrency, rwfPerUsd)
                                : 'TBD'}
                            </p>
                            {slot.whatMakesBuyMore && (
                              <p className="text-[11px] text-slate-500">Feedback: {slot.whatMakesBuyMore}</p>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setEditingInterviewId(slot.id);
                                setIntName(slot.intervieweeName || '');
                                setIntWouldBuy(slot.wouldBuy === false ? 'no' : 'yes');
                                setIntPriceRwf(String(slot.priceWillingRwf ?? 50000));
                                setIntBuyMore(slot.whatMakesBuyMore || '');
                                setIntPriority(slot.priorityNeed || '');
                                setIntPrivacy(slot.privacyConcern || '');
                              }}
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                            >
                              {slot.status === 'COMPLETED' ? 'Edit Notes' : 'Record Interview'}
                            </button>
                          </>
                        ) : (
                          <div className="space-y-2">
                            <input
                              value={intName}
                              onChange={(e) => setIntName(e.target.value)}
                              placeholder="Person interviewed (initials/name)"
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                            />
                            <div className="grid grid-cols-2 gap-1.5">
                              <select
                                value={intWouldBuy}
                                onChange={(e) => setIntWouldBuy(e.target.value as 'yes' | 'no')}
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                              >
                                <option value="yes">Would Buy: Yes</option>
                                <option value="no">Would Buy: No</option>
                              </select>
                              <input
                                type="number"
                                min={0}
                                value={intPriceRwf}
                                onChange={(e) => setIntPriceRwf(e.target.value)}
                                placeholder="Willing RWF"
                                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
                              />
                            </div>
                            <input
                              value={intBuyMore}
                              onChange={(e) => setIntBuyMore(e.target.value)}
                              placeholder="What would make them buy more?"
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                            />
                            <input
                              value={intPrivacy}
                              onChange={(e) => setIntPrivacy(e.target.value)}
                              placeholder="Privacy or connectivity concerns"
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                            />
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => setEditingInterviewId(null)}
                                className="flex-1 rounded-lg border border-slate-200 px-2 py-1 font-semibold dark:border-slate-700"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={savingInterview}
                                onClick={() => void handleSaveInterview(slot)}
                                className={`flex-1 rounded-lg px-2 py-1 font-semibold text-white ${palette.primaryBg}`}
                              >
                                Save
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Campus Support & Staff Training Tickets Queue */}
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-2">
                <MessageSquareText className={`h-4 w-4 ${palette.primaryText}`} />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Campus Support, Onboarding &amp; Training Desk ({supportTickets.length})
                </h3>
              </div>
              {supportTickets.length === 0 ? (
                <p className="py-4 text-center text-slate-500">
                  No campus onboarding, training, or upgrade requests submitted yet.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {supportTickets.map((tkt) => (
                    <div
                      key={tkt.id}
                      className="rounded-xl border border-slate-200 p-3 dark:border-slate-800"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-slate-900 dark:text-white">
                            {tkt.schoolName} · {tkt.topic} · <span className="font-mono text-[11px]">{tkt.status}</span>
                          </p>
                          <p className="text-[11px] text-slate-500">
                            Requested by {tkt.requesterName} ({tkt.requesterEmail}) · Slot: {tkt.preferredSlot}
                          </p>
                          <p className="mt-1 text-slate-700 dark:text-slate-200">{tkt.summary}</p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <input
                            value={ticketReplyDrafts[tkt.id] ?? tkt.founderResponseNote ?? ''}
                            onChange={(e) =>
                              setTicketReplyDrafts((prev) => ({ ...prev, [tkt.id]: e.target.value }))
                            }
                            placeholder="Outside-class reply note..."
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              await updateCampusSupportTicketStatus(user, tkt.id, {
                                status: 'SCHEDULED',
                                founderResponseNote: ticketReplyDrafts[tkt.id] || 'Scheduled outside school hours.',
                              });
                              notify('Ticket marked SCHEDULED.', 'success');
                            }}
                            className="rounded-lg border border-slate-200 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                          >
                            Schedule
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await updateCampusSupportTicketStatus(user, tkt.id, {
                                status: 'RESOLVED',
                                founderResponseNote: ticketReplyDrafts[tkt.id] || 'Resolved by EduPulse support.',
                              });
                              notify('Ticket marked RESOLVED.', 'success');
                            }}
                            className="rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white"
                          >
                            Resolve
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* SECTION 3: COMMERCIAL PARTNER BILLING & SAAS LICENSING TIERS */}
      {activeSection === 'licensing' && (
        <div className="space-y-5">
          {/* Tier Comparison Matrix */}
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {(Object.keys(PARTNER_TIER_PRESETS) as PartnerLicenseTier[]).map((tierKey) => {
              const tier = PARTNER_TIER_PRESETS[tierKey];
              return (
                <div
                  key={tierKey}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900"
                >
                  <div>
                    <p className="font-display text-sm font-bold text-slate-900 dark:text-white">
                      {tier.label}
                    </p>
                    <p className="mt-1 text-slate-500 dark:text-slate-400">{tier.audience}</p>
                    <p className="mt-3 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                      {formatBusinessMoney(tier.monthlyRateRwf, displayCurrency, rwfPerUsd)}
                      <span className="text-xs font-normal text-slate-500"> / mo</span>
                    </p>
                  </div>
                  <div className="mt-3 space-y-1 border-t border-slate-100 pt-3 font-mono text-[11px] tabular-nums text-slate-600 dark:border-slate-800 dark:text-slate-300">
                    <p>Students: up to {tier.maxStudents.toLocaleString()}</p>
                    <p>Teachers: up to {tier.maxTeachers.toLocaleString()}</p>
                    <p>AI Requests: {tier.monthlyAiQuota.toLocaleString()} / mo</p>
                    <p>SLA: {tier.slaTier.replace(/_/g, ' ')}</p>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid gap-5 lg:grid-cols-12">
            <form
              onSubmit={handleSavePartnerLicense}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Assign or Update Partner School License
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                No informal credit: paid plans require a written agreement reference, due date, and named school contact.
              </p>
              {schools.length === 0 ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                  No partner schools registered yet. Register a school in Users &amp; Schools or Step 1 of the Setup Wizard first.
                </div>
              ) : (
                <>
                  <div>
                    <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                      Partner School
                    </label>
                    <select
                      value={licSchoolId}
                      onChange={(e) => setLicSchoolId(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    >
                      {schools.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.code})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                        Plan Tier
                      </label>
                      <select
                        value={licTier}
                        onChange={(e) => {
                          const next = e.target.value as PartnerLicenseTier;
                          setLicTier(next);
                          setLicRateRwfOverride(String(PARTNER_TIER_PRESETS[next].monthlyRateRwf));
                        }}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                      >
                        {(Object.keys(PARTNER_TIER_PRESETS) as PartnerLicenseTier[]).map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                        Status
                      </label>
                      <select
                        value={licStatus}
                        onChange={(e) => setLicStatus(e.target.value as PartnerLicenseStatus)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value="ACTIVE">ACTIVE</option>
                        <option value="TRIAL">TRIAL (1-Mo Pilot)</option>
                        <option value="PAST_DUE">PAST_DUE</option>
                        <option value="SUSPENDED">SUSPENDED</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                        Billing Cycle
                      </label>
                      <select
                        value={licCycle}
                        onChange={(e) => setLicCycle(e.target.value as 'MONTHLY' | 'ANNUAL')}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value="MONTHLY">MONTHLY</option>
                        <option value="ANNUAL">ANNUAL</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                        Monthly Rate (RWF)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={licRateRwfOverride}
                        onChange={(e) => setLicRateRwfOverride(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm tabular-nums dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                        Payment Channel
                      </label>
                      <select
                        value={licPaymentMethod}
                        onChange={(e) => setLicPaymentMethod(e.target.value as PaymentGatewayProvider)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value="MOBILE_MONEY">Mobile Money</option>
                        <option value="BANK_TRANSFER">Bank Transfer</option>
                        <option value="CASH_RECEIPT">Cash (Receipt Required)</option>
                        <option value="SANDBOX">Sandbox Checkout</option>
                        <option value="FLUTTERWAVE">Flutterwave</option>
                        <option value="STRIPE">Stripe</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                        Written Agreement Ref
                      </label>
                      <input
                        value={licAgreementRef}
                        onChange={(e) => setLicAgreementRef(e.target.value)}
                        placeholder="AGR-2026-001"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                        Named School Contact
                      </label>
                      <input
                        value={licNamedContact}
                        onChange={(e) => setLicNamedContact(e.target.value)}
                        placeholder="Head Teacher / Bursar"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                        Contact Phone / Receipt #
                      </label>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          value={licContactPhone}
                          onChange={(e) => setLicContactPhone(e.target.value)}
                          placeholder="+250..."
                          className="rounded-xl border border-slate-200 bg-white px-2 py-2 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                        />
                        <input
                          value={licReceiptNumber}
                          onChange={(e) => setLicReceiptNumber(e.target.value)}
                          placeholder="RCP-..."
                          className="rounded-xl border border-slate-200 bg-white px-2 py-2 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                        />
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                        Billing Contact Email
                      </label>
                      <input
                        type="email"
                        value={licBillingEmail}
                        onChange={(e) => setLicBillingEmail(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                        Due / Renewal Date
                      </label>
                      <input
                        type="date"
                        value={licRenewalDate}
                        onChange={(e) => setLicRenewalDate(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                  </div>
                  <textarea
                    rows={2}
                    value={licNotes}
                    onChange={(e) => setLicNotes(e.target.value)}
                    placeholder="Written agreement terms or follow-up notes..."
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="submit"
                    disabled={savingLicense}
                    className={`w-full rounded-xl px-4 py-2.5 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
                  >
                    {savingLicense ? 'Saving License...' : 'Save Partner License'}
                  </button>
                </>
              )}
            </form>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between gap-2 pb-3">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Active Commercial Subscriptions ({partnerLicenses.length})
                </h3>
              </div>
              {partnerLicenses.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  No commercial partner licenses created yet. Assign a tier on the left once a Partner School is registered.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left">
                    <thead className="border-b border-slate-200 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <tr>
                        <th className="py-2 pr-3 font-semibold">Partner Campus</th>
                        <th className="py-2 pr-3 font-semibold">Tier · Status</th>
                        <th className="py-2 pr-3 text-right font-semibold">Seats</th>
                        <th className="py-2 pr-3 text-right font-semibold">Rate</th>
                        <th className="py-2 text-right font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {partnerLicenses.map((lic) => {
                        const studentCount = allUsers.filter(
                          (u) => u.role === 'STUDENT' && u.schoolId === lic.schoolId
                        ).length;
                        const rwfRate = lic.monthlyRateRwf ?? Math.round((lic.monthlyRateUsd || 0) * rwfPerUsd);
                        return (
                          <tr key={lic.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                            <td className="py-2.5 pr-3">
                              <p className="font-semibold text-slate-900 dark:text-white">{lic.schoolName}</p>
                              <p className="text-[11px] text-slate-500">
                                {lic.namedSchoolContact || lic.billingEmail} · Due {lic.renewalDate}
                                {lic.writtenAgreementRef ? ` · ${lic.writtenAgreementRef}` : ''}
                              </p>
                            </td>
                            <td className="py-2.5 pr-3 font-mono text-[11px]">
                              {lic.tier} · {lic.status}
                            </td>
                            <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                              {studentCount}/{lic.maxStudents}
                            </td>
                            <td className="py-2.5 pr-3 text-right font-mono font-bold tabular-nums">
                              {formatBusinessMoney(rwfRate, displayCurrency, rwfPerUsd)}/mo
                            </td>
                            <td className="py-2.5 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  askConfirm({
                                    title: 'Remove Partner License',
                                    description: `Delete commercial license record for ${lic.schoolName}?`,
                                    confirmLabel: 'Remove',
                                    variant: 'danger',
                                    onConfirm: async () => {
                                      await deletePartnerLicense(lic.id);
                                      notify('Partner license removed.', 'info');
                                    },
                                  })
                                }
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/30"
                                aria-label="Delete license"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 4: PAYMENT GATEWAY INTEGRATION */}
      {activeSection === 'payments' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <form
            onSubmit={handleWizardSaveStep4}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900"
          >
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Tuition, MoMo, Bank &amp; Cash Receipt Gateway Settings
            </h3>
            <div>
              <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                Checkout Provider Mode
              </label>
              <select
                value={paymentGatewayMode}
                onChange={(e) => setPaymentGatewayMode(e.target.value as PaymentGatewayProvider)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="MOBILE_MONEY">Mobile Money (MTN MoMo / Airtel Money)</option>
                <option value="CASH_RECEIPT">Cash with Official Receipt (RCP-...)</option>
                <option value="BANK_TRANSFER">Bank Transfer &amp; Written Invoice</option>
                <option value="SANDBOX">Signed Sandbox Checkout</option>
                <option value="STRIPE">Stripe Checkout</option>
                <option value="FLUTTERWAVE">Flutterwave (Cards &amp; Mobile Money)</option>
                <option value="MANUAL_BANK">Manual Bank / Slip Reference Only</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                Merchant Receipt Name
              </label>
              <input
                value={merchantDisplayName}
                onChange={(e) => setMerchantDisplayName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold text-slate-700 dark:text-slate-200">
                Optional External Hosted Payment Page URL
              </label>
              <input
                value={paymentCheckoutBaseUrl}
                onChange={(e) => setPaymentCheckoutBaseUrl(e.target.value)}
                placeholder="https://pay.yourschool.org"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => onNavigateTab('fees')}
                className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
              >
                Open Tuition &amp; Fees
              </button>
              <button
                type="submit"
                disabled={savingWizardStep}
                className={`whitespace-nowrap shrink-0 rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
              >
                {savingWizardStep ? 'Saving...' : 'Save Payment Gateway'}
              </button>
            </div>
          </form>

          <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Rwanda Channels &amp; No-Informal-Credit Policy
            </h3>
            <div className="space-y-2">
              <div className="flex items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
                <span>Mobile Money (MTN MoMo / Airtel Money)</span>
                <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                  Active
                </span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
                <span>Cash with Receipt (RCP-...) &amp; Bank Slip</span>
                <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                  Active
                </span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
                <span>Stripe / Flutterwave Server Processors</span>
                <span className="font-mono font-semibold">
                  {serverReadiness?.stripeConfigured || serverReadiness?.flutterwaveConfigured ? 'Live Key Active' : 'Sandbox Ready'}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
                <span>Webhook Signature Verification</span>
                <span
                  className={`font-mono font-semibold ${
                    serverReadiness?.webhookSecretPersistent
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {serverReadiness?.webhookSecretPersistent ? 'Persistent Secret' : 'Ephemeral Fallback'}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-slate-200 px-3.5 py-2.5 dark:border-slate-800">
                <span>Free Core &amp; Optional Premium AI</span>
                <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                  {serverReadiness?.aiConfigured ? 'Free Core + AI Ready' : 'Core Offline Ready'}
                </span>
              </div>
            </div>
            <p className="leading-relaxed text-slate-500 dark:text-slate-400">
              Strict Financial Discipline: EduPulse avoids informal credit. Every paid school invoice requires a written agreement reference, due date, and named school contact, and business funds remain isolated from personal spending.
            </p>
          </div>
        </div>
      )}

      {/* SECTION 5: EXTERNAL REST API KEYS & OUTBOUND WEBHOOKS */}
      {activeSection === 'api_webhooks' && (
        <PaidFeaturePreviewGate
          unlocked={!entitlements || entitlements.erpApiWebhooks}
          entitlements={entitlements}
          featureTitle="External REST API Keys & Outbound Signed Webhooks"
          featureDescription="Connect campus SIS/ERP tools, issue SHA-256 scoped B2B API keys, and stream HMAC-SHA256 invoice and enrollment webhooks on the RWF 50,000/mo Institutional Support Plan."
          onRequestUpgrade={
            onRequestUpgrade
              ? () => void onRequestUpgrade('INTRO_SCHOOL', 'External REST API Keys & Outbound Webhooks')
              : undefined
          }
          onOpenSubscription={onOpenSubscription}
        >
        <div className="space-y-5">
          {/* API Keys */}
          <div className="grid gap-5 lg:grid-cols-12">
            <form
              onSubmit={handleGenerateApiKey}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center gap-2">
                <KeyRound className={`h-4 w-4 ${palette.primaryText}`} />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Issue External B2B REST API Key
                </h3>
              </div>
              <input
                value={keyLabel}
                onChange={(e) => setKeyLabel(e.target.value)}
                placeholder="Application Name (e.g. District Accounting ERP)"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <div className="grid grid-cols-2 gap-2.5">
                <select
                  value={keySchoolId}
                  onChange={(e) => setKeySchoolId(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="ALL_CAMPUSES">All Partner Campuses</option>
                  {schools.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={5}
                  max={5000}
                  value={keyRpm}
                  onChange={(e) => setKeyRpm(e.target.value)}
                  placeholder="RPM Limit"
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div className="space-y-1.5">
                <p className="font-semibold text-slate-700 dark:text-slate-200">Permission Scopes</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {API_SCOPE_OPTIONS.map((sc) => (
                    <label
                      key={sc.id}
                      className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 dark:border-slate-800"
                    >
                      <input
                        type="checkbox"
                        checked={keyScopes.includes(sc.id)}
                        onChange={(e) =>
                          setKeyScopes((prev) =>
                            e.target.checked ? [...prev, sc.id] : prev.filter((x) => x !== sc.id)
                          )
                        }
                      />
                      <span className="font-mono text-[11px]">{sc.id}</span>
                    </label>
                  ))}
                </div>
              </div>
              <button
                type="submit"
                disabled={creatingKey}
                className={`w-full rounded-xl px-4 py-2.5 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
              >
                {creatingKey ? 'Generating...' : 'Issue API Key'}
              </button>
            </form>

            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Issued REST API Keys ({apiKeys.length})
              </h3>
              {newlyIssuedRawKey && (
                <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3.5 dark:border-emerald-800 dark:bg-emerald-950/30">
                  <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                    Copy API Key Now (Shown Once — Stored as SHA-256 Hash Only)
                  </p>
                  <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 dark:border-emerald-800 dark:bg-slate-950">
                    <code className="truncate font-mono text-[11px] text-slate-900 dark:text-slate-100">
                      {newlyIssuedRawKey}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopy(newlyIssuedRawKey, 'raw_api_key', 'API Key')}
                      className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                    >
                      {copiedKeyId === 'raw_api_key' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      <span>Copy</span>
                    </button>
                  </div>
                  <p className="mt-2 font-mono text-[10px] text-slate-600 dark:text-slate-300">
                    Endpoints: GET /api/v1/schools · GET /api/v1/licenses · GET /api/v1/invoices (Header: X-API-Key)
                  </p>
                </div>
              )}

              {apiKeys.length === 0 ? (
                <p className="py-6 text-center text-slate-500">
                  No external REST API keys issued yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {apiKeys.map((k) => (
                    <div key={k.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {k.label} · <span className="font-mono text-[11px]">{k.keyPrefix}...</span>
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {k.status} · {k.rateLimitRpm} RPM · {k.scopes.join(', ')}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {k.status === 'ACTIVE' && (
                          <button
                            type="button"
                            onClick={async () => {
                              await authenticatedApiFetch('/api/business/api-keys/revoke', {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ keyHash: k.keyHash }),
                              }).catch(() => {});
                              await revokeExternalApiKey(user, k.id, k.label);
                              notify(`Revoked API key ${k.label}.`, 'info');
                            }}
                            className="rounded-lg border border-amber-300 px-2.5 py-1 text-[11px] font-semibold text-amber-700 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-300"
                          >
                            Revoke
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteExternalApiKey(k.id);
                            notify('Deleted API key record.', 'info');
                          }}
                          className="rounded-lg p-1.5 text-slate-400 hover:text-rose-600"
                          aria-label="Delete key"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Outbound Webhooks */}
          <div className="grid gap-5 lg:grid-cols-12">
            <form
              onSubmit={handleCreateWebhook}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center gap-2">
                <Webhook className={`h-4 w-4 ${palette.primaryText}`} />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Add Outbound HTTPS Webhook
                </h3>
              </div>
              <input
                value={hookLabel}
                onChange={(e) => setHookLabel(e.target.value)}
                placeholder="Webhook Label (e.g. Finance ERP Receiver)"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <input
                type="url"
                value={hookUrl}
                onChange={(e) => setHookUrl(e.target.value)}
                placeholder="https://hooks.partner-erp.org/edupulse"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <select
                value={hookSchoolId}
                onChange={(e) => setHookSchoolId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="ALL_CAMPUSES">All Partner Campuses</option>
                {schools.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-1.5">
                {WEBHOOK_EVENT_OPTIONS.map((ev) => (
                  <label
                    key={ev}
                    className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-2 py-1 dark:border-slate-800"
                  >
                    <input
                      type="checkbox"
                      checked={hookEvents.includes(ev)}
                      onChange={(e) =>
                        setHookEvents((prev) =>
                          e.target.checked ? [...prev, ev] : prev.filter((x) => x !== ev)
                        )
                      }
                    />
                    <span className="truncate font-mono text-[10px]">{ev}</span>
                  </label>
                ))}
              </div>
              <button
                type="submit"
                disabled={creatingHook}
                className={`w-full rounded-xl px-4 py-2.5 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
              >
                {creatingHook ? 'Creating...' : 'Subscribe Webhook'}
              </button>
            </form>

            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Subscribed Endpoints &amp; Recent Deliveries ({webhookEndpoints.length})
              </h3>
              {newlyIssuedWebhookSecret && (
                <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 dark:border-blue-900/50 dark:bg-blue-950/30">
                  <p className="font-semibold text-blue-900 dark:text-blue-200">
                    Webhook HMAC Signing Secret (Shown Once):{' '}
                    <code className="font-mono">{newlyIssuedWebhookSecret}</code>
                  </p>
                </div>
              )}

              {webhookEndpoints.length === 0 ? (
                <p className="py-4 text-center text-slate-500">No outbound webhooks subscribed yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {webhookEndpoints.map((ep) => (
                    <div key={ep.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {ep.label} · {ep.active ? 'Active' : 'Paused'}
                        </p>
                        <p className="truncate font-mono text-[11px] text-slate-500">{ep.url}</p>
                        <p className="font-mono text-[10px] text-slate-400">
                          Events: {ep.events.join(', ')} · Secret *...{ep.secretSuffix}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={dispatchingHookId === ep.id}
                          onClick={() => void handleSendTestWebhook(ep)}
                          className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45 dark:border-slate-700 dark:text-slate-200"
                        >
                          <Send className="h-3 w-3" />
                          <span>{dispatchingHookId === ep.id ? 'Sending...' : 'Send Test Event'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleWebhookEndpoint(ep.id, !ep.active)}
                          className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
                        >
                          {ep.active ? 'Pause' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteWebhookEndpoint(ep.id)}
                          className="rounded-lg p-1.5 text-slate-400 hover:text-rose-600"
                          aria-label="Delete webhook"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {webhookDeliveries.length > 0 && (
                <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                  <p className="mb-2 font-semibold text-slate-700 dark:text-slate-200">
                    Recent Webhook Deliveries
                  </p>
                  <div className="max-h-40 space-y-1 overflow-y-auto font-mono text-[11px]">
                    {webhookDeliveries.slice(0, 12).map((d) => (
                      <div
                        key={d.id}
                        className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 dark:bg-slate-950"
                      >
                        <span className="truncate">
                          {d.endpointLabel} · {d.eventType}
                        </span>
                        <span
                          className={`shrink-0 tabular-nums font-bold ${
                            d.success ? 'text-emerald-600' : 'text-rose-600'
                          }`}
                        >
                          HTTP {d.httpStatus} · {d.latencyMs}ms
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
        </PaidFeaturePreviewGate>
      )}

      {/* SECTION 6: ERP, HR & CRM DATA SYNC CONNECTORS */}
      {activeSection === 'erp' && (
        <PaidFeaturePreviewGate
          unlocked={!entitlements || entitlements.erpApiWebhooks}
          entitlements={entitlements}
          featureTitle="ERP, HR & SIS Bulk Data Sync Connectors"
          featureDescription="Dry-run and commit Odoo, QuickBooks, OneRoster, and Google Sheets bulk rosters and invoices on an active RWF 50,000/mo Institutional Support Plan or 1-Month Pilot."
          onRequestUpgrade={
            onRequestUpgrade
              ? () => void onRequestUpgrade('INTRO_SCHOOL', 'ERP, HR & SIS Bulk Data Sync Connectors')
              : undefined
          }
          onOpenSubscription={onOpenSubscription}
        >
        <div className="space-y-5">
          <div className="grid gap-5 lg:grid-cols-12">
            <form
              onSubmit={handleSaveErpConnector}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-5 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center gap-2">
                <Server className={`h-4 w-4 ${palette.primaryText}`} />
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Register ERP, HR or CRM Connector
                </h3>
              </div>
              <input
                value={erpName}
                onChange={(e) => setErpName(e.target.value)}
                placeholder="Connector Name (e.g. Campus Odoo ERP)"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={erpProvider}
                  onChange={(e) => {
                    const p = e.target.value as ErpProviderKind;
                    setErpProvider(p);
                    const found = ERP_PROVIDERS.find((x) => x.id === p);
                    if (found) setErpMappingSummary(found.defaultMapping);
                  }}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  {ERP_PROVIDERS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <select
                  value={erpDirection}
                  onChange={(e) =>
                    setErpDirection(e.target.value as 'IMPORT' | 'EXPORT' | 'BIDIRECTIONAL')
                  }
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="BIDIRECTIONAL">Bidirectional</option>
                  <option value="IMPORT">Import Only</option>
                  <option value="EXPORT">Export Only</option>
                </select>
              </div>
              <select
                value={erpSchoolId}
                onChange={(e) => setErpSchoolId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="ALL_CAMPUSES">All Partner Campuses</option>
                {schools.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <input
                value={erpEndpointRef}
                onChange={(e) => setErpEndpointRef(e.target.value)}
                placeholder="Optional API URL or Sheet ID"
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
              />
              <textarea
                rows={2}
                value={erpMappingSummary}
                onChange={(e) => setErpMappingSummary(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
              />
              <button
                type="submit"
                disabled={savingConnector}
                className={`w-full rounded-xl px-4 py-2.5 font-semibold text-white disabled:opacity-50 ${palette.primaryBg}`}
              >
                {savingConnector ? 'Saving...' : 'Save ERP Connector'}
              </button>
            </form>

            {/* Batch Dry-Run & Export Runner */}
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 text-xs lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Data Sync &amp; Bulk ERP Export / Import Runner
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      exportToCsv(
                        `edupulse-erp-invoices-${new Date().toISOString().slice(0, 10)}.csv`,
                        ['id', 'schoolName', 'studentName', 'parentEmail', 'currency', 'amountDue', 'amountPaid', 'status', 'receiptNumber'],
                        invoices.map((inv) => [
                          inv.id,
                          inv.schoolName,
                          inv.studentName,
                          inv.parentEmail,
                          inv.currency,
                          inv.amountDue,
                          inv.amountPaid,
                          inv.status,
                          inv.receiptNumber || '',
                        ])
                      );
                      notify('Exported invoices CSV for ERP finance.', 'success');
                    }}
                    className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                  >
                    <Download className="h-3 w-3" />
                    <span>Export Invoices CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      exportToCsv(
                        `edupulse-erp-users-${new Date().toISOString().slice(0, 10)}.csv`,
                        ['uid', 'email', 'displayName', 'role', 'schoolName', 'status'],
                        allUsers.map((u) => [
                          u.uid,
                          u.email,
                          u.displayName,
                          u.role,
                          u.schoolName || '',
                          u.status,
                        ])
                      );
                      notify('Exported directory CSV for HR / SIS.', 'success');
                    }}
                    className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                  >
                    <Download className="h-3 w-3" />
                    <span>Export Directory CSV</span>
                  </button>
                </div>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2">
                <select
                  value={syncConnectorId}
                  onChange={(e) => setSyncConnectorId(e.target.value)}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="adhoc_sync">Manual CSV / JSON Batch Sync</option>
                  {erpConnectors.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.provider})
                    </option>
                  ))}
                </select>
                <select
                  value={syncTargetEntity}
                  onChange={(e) => {
                    const target = e.target.value as 'USERS' | 'SCHOOLS' | 'INVOICES' | 'CLASSES';
                    setSyncTargetEntity(target);
                    setSyncPreview(null);
                    if (target === 'SCHOOLS') {
                      setSyncPayloadText('name,domain,code,country\nKigali STEM High,kigalistemschool.rw,KSH,Rwanda');
                    } else if (target === 'INVOICES') {
                      setSyncPayloadText('parentEmail,studentName,title,currency,amountDue,dueDate\nparent@family.org,Aline Mukamana,Term 1 Tuition,USD,450,2027-02-01');
                    } else if (target === 'CLASSES') {
                      setSyncPayloadText('name,gradeLevel,subject\nPhysics S5 A,Grade 11,Physics');
                    } else {
                      setSyncPayloadText('email,displayName,role,department\nteacher.demo@campus.edu,Grace Uwimana,TEACHER,STEM');
                    }
                  }}
                  className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="USERS">Target: Staff / Parents / Users</option>
                  <option value="SCHOOLS">Target: Partner Schools</option>
                  <option value="INVOICES">Target: Tuition Fee Invoices</option>
                  <option value="CLASSES">Target: Academic Classes</option>
                </select>
              </div>

              <textarea
                rows={4}
                value={syncPayloadText}
                onChange={(e) => {
                  setSyncPayloadText(e.target.value);
                  setSyncPreview(null);
                }}
                placeholder="Paste CSV (with headers) or JSON array..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
              />

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={syncBusy}
                  onClick={() => void handleRunErpDryRun()}
                  className="whitespace-nowrap shrink-0 rounded-xl border border-slate-200 px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-45 dark:border-slate-700 dark:text-slate-200"
                >
                  {syncBusy ? 'Validating...' : 'Run Dry-Run Preview'}
                </button>
                <button
                  type="button"
                  disabled={syncBusy || !syncPreview || syncPreview.validRows === 0}
                  onClick={() => void handleCommitErpSync()}
                  className={`whitespace-nowrap shrink-0 rounded-xl px-4 py-2 font-semibold text-white disabled:opacity-45 ${palette.primaryBg}`}
                >
                  Commit {syncPreview ? `${syncPreview.validRows} Valid Rows` : 'Sync'}
                </button>
              </div>

              {syncPreview && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11px] dark:border-slate-800 dark:bg-slate-950">
                  <p className="font-semibold text-slate-800 dark:text-slate-100">
                    Dry-Run Result: {syncPreview.validRows} valid · {syncPreview.skippedRows} skipped · {syncPreview.totalRows} total
                  </p>
                  {syncPreview.errors.length > 0 && (
                    <p className="mt-1 text-rose-600 dark:text-rose-400">
                      {syncPreview.errors.slice(0, 3).join(' | ')}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Registered Connectors & Job Audit */}
          <div className="grid gap-5 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Configured Connectors ({erpConnectors.length})
              </h3>
              {erpConnectors.length === 0 ? (
                <p className="py-4 text-slate-500">No ERP / HR / CRM connectors saved yet.</p>
              ) : (
                <div className="mt-2 divide-y divide-slate-100 dark:divide-slate-800">
                  {erpConnectors.map((c) => (
                    <div key={c.id} className="flex items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0">
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {c.name} · {c.provider}
                        </p>
                        <p className="truncate font-mono text-[10px] text-slate-500">
                          {c.syncDirection} · {c.status}
                          {c.lastSyncSummary ? ` · ${c.lastSyncSummary}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            void updateErpConnectorStatus(
                              c.id,
                              c.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE'
                            )
                          }
                          className="rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
                        >
                          {c.status === 'ACTIVE' ? 'Pause' : 'Activate'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteErpConnector(c.id)}
                          className="rounded-lg p-1 text-slate-400 hover:text-rose-600"
                          aria-label="Delete connector"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 text-xs dark:border-slate-800 dark:bg-slate-900">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Sync Audit History ({erpSyncJobs.length})
              </h3>
              {erpSyncJobs.length === 0 ? (
                <p className="py-4 text-slate-500">No synchronization runs executed yet.</p>
              ) : (
                <div className="mt-2 max-h-48 space-y-1.5 overflow-y-auto font-mono text-[11px]">
                  {erpSyncJobs.slice(0, 15).map((job) => (
                    <div
                      key={job.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2 dark:border-slate-800"
                    >
                      <span className="truncate">
                        {job.connectorName} · {job.targetEntity} · {job.summary}
                      </span>
                      <span className="shrink-0 font-bold tabular-nums">{job.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
        </PaidFeaturePreviewGate>
      )}
    </div>
  );
};
