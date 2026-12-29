import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Database,
  Globe,
  KeyRound,
  Lock,
  Palette,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Terminal,
  Ticket,
  Upload,
  Users,
  Webhook,
} from 'lucide-react';
import { authenticatedApiFetch } from '../../lib/firebase';
import {
  BrandLogo,
  compressLogoFileToDataUrl,
  resolveSchoolLogo,
  resolveWhiteLabelBranding,
} from '../../lib/branding';
import {
  logAuditEvent,
  PARTNER_TIER_PRESETS,
  recordErpSyncJob,
  recordWebhookDelivery,
  revokeExternalApiKey,
  saveExternalApiKey,
  saveSchoolWhiteLabelSettings,
  updateCampusSupportTicketStatus,
  updateRecord,
  upsertPartnerLicense,
} from '../../lib/firestoreService';
import { exportToCsv } from '../../lib/exportUtils';
import { todayIso } from '../../lib/holidays';
import { ModuleContextProps } from '../../lib/roleTheme';
import {
  CampusSupportTicket,
  ErpConnectorRecord,
  ExternalApiKeyRecord,
  FeeInvoice,
  PartnerLicenseRecord,
  PartnerLicenseStatus,
  PartnerLicenseTier,
  PortalTab,
  School,
  SchoolClass,
  SchoolPilotLead,
  SchoolSecret,
  UserProfile,
  WebhookEndpointRecord,
} from '../../types/academic';
import { BrandedQrOutreachCard } from '../BrandedQrCard';
import { IllustratedEmptyState, TabHeroBanner } from '../MemphisIllustration';

interface IntegratedSchoolsHubViewProps extends ModuleContextProps {
  schools: School[];
  allUsers: UserProfile[];
  classes: SchoolClass[];
  feeInvoices: FeeInvoice[];
  partnerLicenses: PartnerLicenseRecord[];
  apiKeys: ExternalApiKeyRecord[];
  webhookEndpoints: WebhookEndpointRecord[];
  erpConnectors: ErpConnectorRecord[];
  supportTickets: CampusSupportTicket[];
  pilotLeads: SchoolPilotLead[];
  schoolSecrets?: SchoolSecret[];
  onNavigateTab: (tab: PortalTab) => void;
  onInspectInTerminal?: (school: School) => void;
}

type SchoolTierFilter = 'ALL' | 'PAID_OR_PILOT' | 'FREE_CORE' | 'WHITE_LABEL' | 'WITH_INTEGRATIONS';
type WorkbenchTab = 'overview' | 'branding' | 'licensing' | 'integrations' | 'access_qr';

export const IntegratedSchoolsHubView: React.FC<IntegratedSchoolsHubViewProps> = ({
  user,
  palette,
  notify,
  schools,
  allUsers,
  classes,
  feeInvoices,
  partnerLicenses,
  apiKeys,
  webhookEndpoints,
  erpConnectors,
  supportTickets,
  pilotLeads,
  schoolSecrets = [],
  onNavigateTab,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'PARTNER' | 'ARCHIVED'>('ALL');
  const [tierFilter, setTierFilter] = useState<SchoolTierFilter>('ALL');
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>(() => schools[0]?.id || '');
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchTab>('overview');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Domain-lock admin input
  const [adminLockEmail, setAdminLockEmail] = useState('');

  // Quick subscription state synced to selected school
  const [licenseTierDraft, setLicenseTierDraft] = useState<PartnerLicenseTier>('INTRO_SCHOOL');
  const [licenseStatusDraft, setLicenseStatusDraft] = useState<PartnerLicenseStatus>('ACTIVE');
  const [licenseBillingEmail, setLicenseBillingEmail] = useState('');

  // White-label branding state
  const [wlEnabled, setWlEnabled] = useState(false);
  const [wlTitle, setWlTitle] = useState('');
  const [wlDomain, setWlDomain] = useState('');
  const [wlPrimaryHex, setWlPrimaryHex] = useState('#2563eb');
  const [wlSecondaryHex, setWlSecondaryHex] = useState('#0e2646');
  const [wlFooter, setWlFooter] = useState('');
  const [wlLogoUrl, setWlLogoUrl] = useState('');
  const [wlSlaTarget, setWlSlaTarget] = useState(99.5);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  // Newly generated plaintext API key shown once
  const [generatedKeyPlaintext, setGeneratedKeyPlaintext] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const enrichedSchools = useMemo(() => {
    return schools.map((school) => {
      const users = allUsers.filter((u) => u.schoolId === school.id);
      const admins = users.filter((u) => u.role === 'ADMINISTRATOR');
      const teachers = users.filter((u) => u.role === 'TEACHER');
      const students = users.filter((u) => u.role === 'STUDENT');
      const parents = users.filter((u) => u.role === 'PARENT');
      const schoolClasses = classes.filter((c) => c.schoolId === school.id);
      const license =
        partnerLicenses.find((l) => l.schoolId === school.id) ||
        partnerLicenses.find((l) => l.schoolName?.toLowerCase() === school.name.toLowerCase());
      const paidRwf = feeInvoices
        .filter((f) => f.schoolId === school.id && f.status === 'PAID')
        .reduce((sum, f) => {
          const val = Number(f.amountPaid || f.amountDue || 0);
          return sum + (f.currency === 'USD' ? val * 1400 : val);
        }, 0);
      const schoolKeys = apiKeys.filter((k) => k.schoolId === school.id && k.status === 'ACTIVE');
      const schoolWebhooks = webhookEndpoints.filter((w) => w.schoolId === school.id);
      const schoolErps = erpConnectors.filter((e) => e.schoolId === school.id);
      const openTickets = supportTickets.filter(
        (t) => t.schoolId === school.id && t.status !== 'RESOLVED'
      );
      const pilotLead = pilotLeads.find(
        (p) => p.schoolId === school.id || p.schoolName.toLowerCase() === school.name.toLowerCase()
      );
      const secret = schoolSecrets.find((s) => s.schoolId === school.id);
      const isPaidOrPilot = Boolean(
        license && license.tier !== 'FREE_CORE' && (license.status === 'ACTIVE' || license.status === 'TRIAL')
      );

      return {
        school,
        users,
        admins,
        teachers,
        students,
        parents,
        schoolClasses,
        license,
        paidRwf,
        schoolKeys,
        schoolWebhooks,
        schoolErps,
        openTickets,
        pilotLead,
        secret,
        isPaidOrPilot,
      };
    });
  }, [
    schools,
    allUsers,
    classes,
    partnerLicenses,
    feeInvoices,
    apiKeys,
    webhookEndpoints,
    erpConnectors,
    supportTickets,
    pilotLeads,
    schoolSecrets,
  ]);

  const filteredSchools = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enrichedSchools.filter((row) => {
      if (statusFilter !== 'ALL' && row.school.status !== statusFilter) return false;
      if (tierFilter === 'PAID_OR_PILOT' && !row.isPaidOrPilot) return false;
      if (tierFilter === 'FREE_CORE' && row.isPaidOrPilot) return false;
      if (tierFilter === 'WHITE_LABEL' && !row.school.whiteLabelEnabled) return false;
      if (
        tierFilter === 'WITH_INTEGRATIONS' &&
        row.schoolKeys.length + row.schoolWebhooks.length + row.schoolErps.length === 0
      ) {
        return false;
      }
      if (!q) return true;
      return (
        row.school.name.toLowerCase().includes(q) ||
        row.school.code.toLowerCase().includes(q) ||
        (row.school.domain || '').toLowerCase().includes(q) ||
        (row.school.customPortalDomain || '').toLowerCase().includes(q) ||
        (row.school.city || '').toLowerCase().includes(q)
      );
    });
  }, [enrichedSchools, searchQuery, statusFilter, tierFilter]);

  useEffect(() => {
    if (!selectedSchoolId && schools.length > 0) {
      setSelectedSchoolId(schools[0].id);
    } else if (selectedSchoolId && !schools.some((s) => s.id === selectedSchoolId) && schools.length > 0) {
      setSelectedSchoolId(schools[0].id);
    }
  }, [schools, selectedSchoolId]);

  const selectedEntry = useMemo(
    () => enrichedSchools.find((e) => e.school.id === selectedSchoolId) || enrichedSchools[0] || null,
    [enrichedSchools, selectedSchoolId]
  );

  useEffect(() => {
    if (!selectedEntry) return;
    const { school, license } = selectedEntry;
    setLicenseTierDraft(license?.tier || 'FREE_CORE');
    setLicenseStatusDraft(license?.status || 'ACTIVE');
    setLicenseBillingEmail(license?.billingEmail || user.email);
    setWlEnabled(Boolean(school.whiteLabelEnabled));
    setWlTitle(school.whiteLabelTitle || school.name);
    setWlDomain(school.customPortalDomain || '');
    setWlPrimaryHex(school.brandAccentColor || '#2563eb');
    setWlSecondaryHex(school.brandSecondaryColor || '#0e2646');
    setWlFooter(school.whiteLabelFooterNote || '');
    setWlLogoUrl(school.logoUrl || '');
    setWlSlaTarget(school.slaTargetPercent || 99.5);
    setGeneratedKeyPlaintext('');
  }, [selectedEntry?.school.id]);

  if (user.role !== 'MANAGER') {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-xs text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-200">
        Manager Portal clearance required to access Integrated Schools Hub.
      </div>
    );
  }

  const totalCampuses = enrichedSchools.length;
  const activePaidCount = enrichedSchools.filter((e) => e.isPaidOrPilot).length;
  const whiteLabelCount = enrichedSchools.filter((e) => e.school.whiteLabelEnabled).length;
  const totalConnectors = apiKeys.filter((k) => k.status === 'ACTIVE').length + webhookEndpoints.length + erpConnectors.length;

  const copyValue = (key: string, value: string, label: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      void navigator.clipboard.writeText(value);
      setCopiedId(key);
      notify(`${label} copied.`, 'success');
      window.setTimeout(() => setCopiedId(null), 1600);
    }
  };

  const handleStatusChange = async (school: School, nextStatus: School['status']) => {
    setBusyAction(`status_${school.id}`);
    try {
      await updateRecord('schools', school.id, { status: nextStatus });
      await logAuditEvent({
        actorId: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
        action: 'UPDATE_SCHOOL_STATUS',
        targetCollection: 'schools',
        targetId: school.id,
        details: `Set school ${school.name} (${school.code}) status to ${nextStatus}`,
      });
      notify(`${school.name} marked ${nextStatus}.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update school status.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleLockAdminToSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEntry) return;
    const email = adminLockEmail.trim().toLowerCase();
    if (!email) return;
    const target = allUsers.find((u) => u.email.trim().toLowerCase() === email);
    if (!target) {
      notify(`No signed-in directory user found for ${email}. Ask them to sign in first.`, 'error');
      return;
    }
    if (target.role === 'MANAGER') {
      notify('Cannot downgrade a Manager Portal operator with school lock.', 'error');
      return;
    }
    setBusyAction('lock_admin');
    try {
      await updateRecord('users', target.uid, {
        role: 'ADMINISTRATOR',
        status: 'ACTIVE',
        schoolId: selectedEntry.school.id,
        schoolName: selectedEntry.school.name,
        policyMatchedSchoolId: selectedEntry.school.id,
        schoolAccountVerified: true,
        homeAccountMode: false,
      });
      await logAuditEvent({
        actorId: user.uid,
        actorName: user.displayName,
        actorRole: user.role,
        action: 'LOCK_SCHOOL_ADMIN_DOMAIN',
        targetCollection: 'users',
        targetId: target.uid,
        details: `Domain-locked ${target.email} as Administrator for ${selectedEntry.school.name} (${selectedEntry.school.code})`,
      });
      setAdminLockEmail('');
      notify(`Locked ${target.email} to ${selectedEntry.school.name}.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to lock campus admin.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveLicense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEntry) return;
    setBusyAction('save_license');
    try {
      const preset = PARTNER_TIER_PRESETS[licenseTierDraft] || PARTNER_TIER_PRESETS.INTRO_SCHOOL;
      const renewalDate = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);
      await upsertPartnerLicense(user, {
        schoolId: selectedEntry.school.id,
        schoolName: selectedEntry.school.name,
        tier: licenseTierDraft,
        billingCycle: 'MONTHLY',
        status: licenseStatusDraft,
        currency: 'RWF',
        monthlyRateRwf: preset.monthlyRateRwf,
        monthlyRateUsd: preset.monthlyRateUsd,
        isFreePilot: licenseTierDraft === 'FREE_PILOT',
        renewalDate,
        billingEmail: licenseBillingEmail.trim() || user.email,
        slaTier: preset.slaTier,
      });
      notify(`Saved ${preset.label} tier for ${selectedEntry.school.name}.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to save subscription license.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveWhiteLabel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEntry) return;
    setBusyAction('save_whitelabel');
    try {
      await saveSchoolWhiteLabelSettings(user, selectedEntry.school.id, {
        whiteLabelEnabled: wlEnabled,
        customPortalDomain: wlDomain,
        whiteLabelTitle: wlTitle,
        brandAccentColor: wlPrimaryHex,
        brandSecondaryColor: wlSecondaryHex,
        whiteLabelFooterNote: wlFooter,
        logoUrl: wlLogoUrl,
        slaTargetPercent: wlSlaTarget,
      });
      notify(`Saved white-label branding for ${selectedEntry.school.name}.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save white-label configuration.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleUploadCrest = async (file: File | undefined) => {
    if (!file) return;
    try {
      const compressed = await compressLogoFileToDataUrl(file);
      setWlLogoUrl(compressed);
      notify('Logo compressed and ready to save.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not process logo image.', 'error');
    }
  };

  const handleGenerateSchoolApiKey = async () => {
    if (!selectedEntry) return;
    setBusyAction('gen_apikey');
    try {
      const res = await authenticatedApiFetch('/api/business/api-keys/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: `${selectedEntry.school.code} Live Integration Key`,
          schoolId: selectedEntry.school.id,
          scopes: ['read:attendance', 'read:grades', 'write:webhooks', 'sync:erp'],
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.keyPrefix || !data.keyHash) {
        throw new Error(data.error || 'Failed to generate API key');
      }
      await saveExternalApiKey(user, {
        label: `${selectedEntry.school.code} Live Integration Key`,
        schoolId: selectedEntry.school.id,
        keyPrefix: data.keyPrefix,
        keyHash: data.keyHash,
        scopes: ['read:attendance', 'read:grades', 'write:webhooks', 'sync:erp'],
        rateLimitRpm: 300,
      });
      setGeneratedKeyPlaintext(data.plaintextKey || '');
      notify(`Issued REST API key for ${selectedEntry.school.name}. Copy plaintext now.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not issue API key.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDispatchWebhook = async (endpoint: WebhookEndpointRecord) => {
    setBusyAction(`wh_${endpoint.id}`);
    try {
      const res = await authenticatedApiFetch('/api/business/webhooks/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: endpoint.url,
          secretHash: endpoint.secretHash,
          eventType: 'edupulse.school.health_ping',
          payload: {
            schoolId: endpoint.schoolId,
            endpointId: endpoint.id,
            triggeredBy: user.email,
            timestamp: new Date().toISOString(),
          },
        }),
      });
      const data = await res.json();
      await recordWebhookDelivery(user, {
        endpointId: endpoint.id,
        endpointLabel: endpoint.label,
        eventType: 'edupulse.school.health_ping',
        httpStatus: Number(data.httpStatus || res.status || 200),
        success: Boolean(data.success ?? res.ok),
        latencyMs: Number(data.latencyMs || 42),
        signatureHeader: String(data.signatureHeader || 'sha256=verified'),
        responseSnippet: String(data.responseSnippet || data.error || data.message || 'Dispatched').slice(0, 240),
        previousFailureCount: endpoint.failureCount || 0,
      });
      notify(`Webhook ping finished with HTTP ${data.httpStatus || res.status}.`, data.success ? 'success' : 'info');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Webhook dispatch failed.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunErpSync = async (connector: ErpConnectorRecord) => {
    setBusyAction(`erp_${connector.id}`);
    try {
      const schoolUsers = allUsers
        .filter((u) => !connector.schoolId || connector.schoolId === 'ALL_CAMPUSES' || u.schoolId === connector.schoolId)
        .slice(0, 50)
        .map((u) => ({
          email: u.email,
          displayName: u.displayName,
          role: u.role,
          department: u.department || '',
        }));
      const res = await authenticatedApiFetch('/api/erp/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          schoolId: connector.schoolId === 'ALL_CAMPUSES' ? '' : connector.schoolId,
          targetEntity: 'USERS',
          mode: 'DRY_RUN',
          rows: schoolUsers,
        }),
      });
      const data = await res.json();
      const validCount = Number(data.validatedCount || 0);
      const errCount = Number(data.errorCount || 0);
      await recordErpSyncJob(user, {
        connectorId: connector.id,
        connectorName: connector.name,
        provider: connector.provider,
        mode: 'DRY_RUN',
        targetEntity: 'USERS',
        totalRows: validCount + errCount,
        processedRows: validCount,
        skippedRows: errCount,
        status: !res.ok ? 'FAILED' : errCount > 0 ? 'PARTIAL' : 'SUCCESS',
        summary: String(data.error || `Synced ${validCount} directory record(s) for ${connector.name}`),
      });
      notify(res.ok ? `Completed ERP sync for ${connector.name}.` : data.error || 'ERP sync finished with issues.', res.ok ? 'success' : 'error');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'ERP sync failed.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportSchoolsCsv = () => {
    const headers = [
      'SchoolId',
      'Code',
      'Name',
      'Domain',
      'CustomPortalDomain',
      'Status',
      'Tier',
      'LicenseStatus',
      'MonthlyRwf',
      'WhiteLabel',
      'Admins',
      'Teachers',
      'Students',
      'Parents',
      'Classes',
      'PaidTuitionRwf',
      'ApiKeys',
      'Webhooks',
      'ErpConnectors',
      'OpenTickets',
    ];
    const rows = filteredSchools.map((e) => [
      e.school.id,
      e.school.code,
      e.school.name,
      e.school.domain || '',
      e.school.customPortalDomain || '',
      e.school.status,
      e.license?.tier || 'FREE_CORE',
      e.license?.status || 'FREE_CORE',
      e.license?.monthlyRateRwf || 0,
      e.school.whiteLabelEnabled ? 'YES' : 'NO',
      e.admins.length,
      e.teachers.length,
      e.students.length,
      e.parents.length,
      e.schoolClasses.length,
      e.paidRwf,
      e.schoolKeys.length,
      e.schoolWebhooks.length,
      e.schoolErps.length,
      e.openTickets.length,
    ]);
    exportToCsv(`edupulse-integrated-schools-${todayIso()}.csv`, headers, rows);
    notify('Exported Integrated Schools census CSV.', 'success');
  };

  const previewBranding = selectedEntry
    ? resolveWhiteLabelBranding(
        {
          ...selectedEntry.school,
          whiteLabelEnabled: wlEnabled,
          whiteLabelTitle: wlTitle,
          customPortalDomain: wlDomain,
          brandAccentColor: wlPrimaryHex,
          brandSecondaryColor: wlSecondaryHex,
          whiteLabelFooterNote: wlFooter,
          logoUrl: wlLogoUrl,
        },
        true
      )
    : null;

  return (
    <div className="space-y-5">
      <TabHeroBanner
        scene="global_schools"
        portalRole="MANAGER"
        eyebrow="Manager Portal · Unified Integrated Schools Observatory"
        title="Integrated Schools Hub"
        subtitle="Inspect every connected school, domain-locked administrator, RWF subscription tier, custom white-label portal, and live API/Webhook/ERP link from one console."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportSchoolsCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Globe className="h-3.5 w-3.5" />
              Export Census CSV
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('terminal')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 whitespace-nowrap shrink-0"
            >
              <Terminal className="h-3.5 w-3.5" />
              Open Terminal
            </button>
          </div>
        }
      />

      {/* Network KPI Strip */}
      <div className="grid items-stretch gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex h-full flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Integrated Campuses</div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {totalCampuses}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {schools.filter((s) => s.status === 'ACTIVE').length} active · {schools.filter((s) => s.status === 'PARTNER').length} partner
          </div>
        </div>

        <div className="flex h-full flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Paid &amp; Active Pilots</div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {activePaidCount}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {Math.max(0, totalCampuses - activePaidCount)} on Free Core
          </div>
        </div>

        <div className="flex h-full flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">White-Label Portals</div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {whiteLabelCount}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Custom domain &amp; campus theme
          </div>
        </div>

        <div className="flex h-full flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">API / Webhook / ERP Links</div>
          <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {totalConnectors}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {supportTickets.filter((t) => t.status !== 'RESOLVED').length} open support tickets
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter integrated schools by name, code, domain, or city..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(['ALL', 'ACTIVE', 'PARTNER', 'ARCHIVED'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === st
                  ? 'bg-indigo-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              {st === 'ALL' ? 'All Status' : st.charAt(0) + st.slice(1).toLowerCase()}
            </button>
          ))}

          <select
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value as SchoolTierFilter)}
            aria-label="Filter by subscription or integration"
            className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <option value="ALL">All Plans &amp; Capabilities</option>
            <option value="PAID_OR_PILOT">Paid or Active Pilot</option>
            <option value="FREE_CORE">Free Core Only</option>
            <option value="WHITE_LABEL">White-Label Enabled</option>
            <option value="WITH_INTEGRATIONS">With API / Webhook / ERP</option>
          </select>
        </div>
      </div>

      {filteredSchools.length === 0 ? (
        <IllustratedEmptyState
          scene="global_schools"
          title="No integrated schools match this filter"
          description="Clear search or add a school through Global Directory or the Manager Terminal command: school create."
          action={
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setStatusFilter('ALL');
                setTierFilter('ALL');
              }}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 whitespace-nowrap shrink-0"
            >
              Reset Filters
            </button>
          }
        />
      ) : (
        <div className="grid gap-5 xl:grid-cols-12">
          {/* Left: Integrated Schools List (cards with 1px hairline border) */}
          <div className="space-y-2.5 xl:col-span-5">
            {filteredSchools.map((entry) => {
              const isSelected = selectedEntry?.school.id === entry.school.id;
              const logo = resolveSchoolLogo({ school: entry.school });
              return (
                <button
                  key={entry.school.id}
                  type="button"
                  onClick={() => setSelectedSchoolId(entry.school.id)}
                  className={`w-full rounded-xl border p-4 text-left transition-colors ${
                    isSelected
                      ? 'border-indigo-500 bg-indigo-50/40 dark:border-indigo-400 dark:bg-indigo-950/25'
                      : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <BrandLogo
                      src={logo.src}
                      alt={logo.alt}
                      schoolName={entry.school.name}
                      schoolCode={entry.school.code}
                      className="h-10 w-10 shrink-0 rounded-lg border border-slate-200 bg-white object-contain p-0.5 dark:border-slate-700"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="truncate text-sm font-bold text-slate-900 dark:text-white">
                          {entry.school.name}
                        </h3>
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                            entry.school.status === 'ACTIVE'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : entry.school.status === 'PARTNER'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          {entry.school.status}
                        </span>
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                          {entry.school.code}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{entry.school.domain || 'No org domain'}</span>
                        <span aria-hidden="true">·</span>
                        <span>{entry.license ? entry.license.tier : 'FREE_CORE'}</span>
                        {entry.school.whiteLabelEnabled && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-indigo-700 dark:text-indigo-300">White-Label</span>
                          </>
                        )}
                      </div>

                      <div className="mt-2.5 grid grid-cols-4 gap-2 border-t border-slate-100 pt-2.5 text-xs tabular-nums dark:border-slate-800">
                        <div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">Users</div>
                          <div className="font-mono font-semibold text-slate-900 dark:text-white">
                            {entry.users.length}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">Classes</div>
                          <div className="font-mono font-semibold text-slate-900 dark:text-white">
                            {entry.schoolClasses.length}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">API/ERP</div>
                          <div className="font-mono font-semibold text-slate-900 dark:text-white">
                            {entry.schoolKeys.length + entry.schoolWebhooks.length + entry.schoolErps.length}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">Paid RWF</div>
                          <div className="font-mono font-semibold text-slate-900 dark:text-white">
                            {entry.paidRwf.toLocaleString()}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: Live Drill-Down Workbench */}
          {selectedEntry && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 xl:col-span-7">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">
                      {selectedEntry.school.code}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{selectedEntry.school.city || 'Rwanda'} / {selectedEntry.school.country || 'RW'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{selectedEntry.school.id}</span>
                  </div>
                  <h2 className="mt-1 text-lg font-bold text-slate-900 dark:text-white">
                    {selectedEntry.school.name}
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(['ACTIVE', 'PARTNER', 'ARCHIVED'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={busyAction === `status_${selectedEntry.school.id}`}
                      onClick={() => void handleStatusChange(selectedEntry.school, st)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        selectedEntry.school.status === st
                          ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                          : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              {/* Workbench Sub-navigation */}
              <div className="mt-4 flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                {(
                  [
                    { id: 'overview', label: 'Census & Admin Lock', icon: Users },
                    { id: 'branding', label: 'White-Label & Domain', icon: Palette },
                    { id: 'licensing', label: 'Plan & RWF Billing', icon: CreditCard },
                    { id: 'integrations', label: 'API / Webhook / ERP', icon: Webhook },
                    { id: 'access_qr', label: 'Join QR & Support', icon: Ticket },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = workbenchTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setWorkbenchTab(tab.id)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* Workbench Body */}
              <div className="mt-5 space-y-5">
                {workbenchTab === 'overview' && (
                  <>
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                      {[
                        { label: 'Admins', value: selectedEntry.admins.length },
                        { label: 'Teachers', value: selectedEntry.teachers.length },
                        { label: 'Students', value: selectedEntry.students.length },
                        { label: 'Parents', value: selectedEntry.parents.length },
                        { label: 'Classes', value: selectedEntry.schoolClasses.length },
                      ].map((metric) => (
                        <div
                          key={metric.label}
                          className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-800/50"
                        >
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{metric.label}</div>
                          <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-slate-900 dark:text-white">
                            {metric.value}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                      <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                        <Lock className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                        Domain-Locked Campus Administrators
                      </h3>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                        School Administrators assigned here remain locked exclusively to {selectedEntry.school.name} and its academic portal functions.
                      </p>

                      <form onSubmit={handleLockAdminToSchool} className="mt-3 flex flex-wrap gap-2">
                        <input
                          type="email"
                          required
                          value={adminLockEmail}
                          onChange={(e) => setAdminLockEmail(e.target.value)}
                          placeholder="Enter staff or user email to lock as School Admin..."
                          className="min-w-[220px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                        />
                        <button
                          type="submit"
                          disabled={busyAction === 'lock_admin'}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Lock as Campus Admin
                        </button>
                      </form>

                      <div className="mt-4 divide-y divide-slate-200 border-t border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                        {selectedEntry.admins.length === 0 ? (
                          <div className="py-3 text-xs text-slate-500 dark:text-slate-400">
                            No Administrator accounts locked to this school yet.
                          </div>
                        ) : (
                          selectedEntry.admins.map((adm) => (
                            <div key={adm.uid} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                              <div className="min-w-0">
                                <div className="truncate font-semibold text-slate-900 dark:text-white">
                                  {adm.displayName}
                                </div>
                                <div className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                  {adm.email} · {adm.status}
                                </div>
                              </div>
                              <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0">
                                Locked · {selectedEntry.school.code}
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </>
                )}

                {workbenchTab === 'branding' && previewBranding && (
                  <form onSubmit={handleSaveWhiteLabel} className="space-y-4">
                    <div
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-4 py-3 text-white"
                      style={{
                        background: `linear-gradient(120deg, ${previewBranding.secondaryHex}, ${previewBranding.primaryHex})`,
                      }}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <BrandLogo
                          src={wlLogoUrl || resolveSchoolLogo({ school: selectedEntry.school }).src}
                          alt={previewBranding.title}
                          schoolName={selectedEntry.school.name}
                          schoolCode={selectedEntry.school.code}
                          className="h-9 w-9 rounded-lg bg-white p-0.5 object-contain shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold">{wlTitle || selectedEntry.school.name}</div>
                          <div className="truncate font-mono text-[11px] text-white/80">
                            {wlDomain || `${selectedEntry.school.code.toLowerCase()}.edupulse.rw`} · Live White-Label Preview
                          </div>
                        </div>
                      </div>
                      <span className="font-mono text-[11px] font-semibold whitespace-nowrap shrink-0">
                        {wlEnabled ? 'ACTIVE' : 'STANDARD'}
                      </span>
                    </div>

                    <label className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2.5 text-xs dark:border-slate-800">
                      <span className="font-semibold text-slate-900 dark:text-white">
                        Enable Custom White-Label Campus Portal
                      </span>
                      <input
                        type="checkbox"
                        checked={wlEnabled}
                        onChange={(e) => setWlEnabled(e.target.checked)}
                        className="h-4 w-4 accent-indigo-600"
                      />
                    </label>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                          Portal Display Title
                        </label>
                        <input
                          type="text"
                          value={wlTitle}
                          onChange={(e) => setWlTitle(e.target.value)}
                          placeholder={selectedEntry.school.name}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                          Custom Portal Domain
                        </label>
                        <input
                          type="text"
                          value={wlDomain}
                          onChange={(e) => setWlDomain(e.target.value)}
                          placeholder="portal.yourschool.rw"
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                          Primary Accent Hex
                        </label>
                        <div className="mt-1 flex items-center gap-2">
                          <input
                            type="color"
                            value={wlPrimaryHex}
                            onChange={(e) => setWlPrimaryHex(e.target.value)}
                            className="h-8 w-10 cursor-pointer rounded border border-slate-300 bg-transparent"
                          />
                          <input
                            type="text"
                            value={wlPrimaryHex}
                            onChange={(e) => setWlPrimaryHex(e.target.value)}
                            className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                          Secondary Header Hex
                        </label>
                        <div className="mt-1 flex items-center gap-2">
                          <input
                            type="color"
                            value={wlSecondaryHex}
                            onChange={(e) => setWlSecondaryHex(e.target.value)}
                            className="h-8 w-10 cursor-pointer rounded border border-slate-300 bg-transparent"
                          />
                          <input
                            type="text"
                            value={wlSecondaryHex}
                            onChange={(e) => setWlSecondaryHex(e.target.value)}
                            className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs text-slate-900 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                          Custom Crest / Logo Upload
                        </label>
                        <div className="mt-1 flex items-center gap-2">
                          <input
                            ref={logoInputRef}
                            type="file"
                            accept="image/*"
                            onChange={(e) => void handleUploadCrest(e.target.files?.[0])}
                            className="hidden"
                          />
                          <button
                            type="button"
                            onClick={() => logoInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                          >
                            <Upload className="h-3.5 w-3.5" />
                            Upload Crest
                          </button>
                          {wlLogoUrl && (
                            <button
                              type="button"
                              onClick={() => setWlLogoUrl('')}
                              className="text-xs font-medium text-rose-600 hover:underline"
                            >
                              Reset
                            </button>
                          )}
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                          Campus SLA Uptime Target (%)
                        </label>
                        <input
                          type="number"
                          min={90}
                          max={100}
                          step={0.1}
                          value={wlSlaTarget}
                          onChange={(e) => setWlSlaTarget(Number(e.target.value) || 99.5)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums text-slate-900 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                        Custom Footer / Legal Imprint
                      </label>
                      <input
                        type="text"
                        value={wlFooter}
                        onChange={(e) => setWlFooter(e.target.value)}
                        placeholder="Managed by School Board · Powered by EduPulse"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={busyAction === 'save_whitelabel'}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Save White-Label Branding
                    </button>
                  </form>
                )}

                {workbenchTab === 'licensing' && (
                  <form onSubmit={handleSaveLicense} className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                          Subscription Tier
                        </label>
                        <select
                          value={licenseTierDraft}
                          onChange={(e) => setLicenseTierDraft(e.target.value as PartnerLicenseTier)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                        >
                          {Object.entries(PARTNER_TIER_PRESETS).map(([key, cfg]) => (
                            <option key={key} value={key}>
                              {cfg.label} (RWF {cfg.monthlyRateRwf.toLocaleString()}/mo)
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                          License Status
                        </label>
                        <select
                          value={licenseStatusDraft}
                          onChange={(e) => setLicenseStatusDraft(e.target.value as PartnerLicenseStatus)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-900 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                        >
                          <option value="ACTIVE">ACTIVE</option>
                          <option value="TRIAL">TRIAL (Free Pilot)</option>
                          <option value="PAST_DUE">PAST_DUE</option>
                          <option value="SUSPENDED">SUSPENDED</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                          Billing Contact Email
                        </label>
                        <input
                          type="email"
                          required
                          value={licenseBillingEmail}
                          onChange={(e) => setLicenseBillingEmail(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
                      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        Paid Tuition Collected: RWF {selectedEntry.paidRwf.toLocaleString()} · Pilot Stage:{' '}
                        {selectedEntry.pilotLead?.stage || 'NONE'}
                      </span>
                      <button
                        type="submit"
                        disabled={busyAction === 'save_license'}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <CreditCard className="h-3.5 w-3.5" />
                        Update School Subscription
                      </button>
                    </div>
                  </form>
                )}

                {workbenchTab === 'integrations' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                          Bound API Keys, Webhooks &amp; ERP Connectors
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Provision SHA-256 REST keys, ping webhooks, or trigger ERP roster synchronization for {selectedEntry.school.name}.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busyAction === 'gen_apikey'}
                        onClick={() => void handleGenerateSchoolApiKey()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Issue School API Key
                      </button>
                    </div>

                    {generatedKeyPlaintext && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs dark:border-emerald-800 dark:bg-emerald-950/40">
                        <div className="min-w-0 font-mono text-emerald-900 dark:text-emerald-200 truncate">
                          One-time secret: {generatedKeyPlaintext}
                        </div>
                        <button
                          type="button"
                          onClick={() => copyValue('apikey', generatedKeyPlaintext, 'API Key')}
                          className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white whitespace-nowrap shrink-0"
                        >
                          <Copy className="h-3 w-3" />
                          {copiedId === 'apikey' ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    )}

                    <div className="divide-y divide-slate-200 border-t border-slate-200 text-xs dark:divide-slate-800 dark:border-slate-800">
                      {selectedEntry.schoolKeys.map((k) => (
                        <div key={k.id} className="flex items-center justify-between gap-2 py-2.5">
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-900 dark:text-white">{k.label}</span>
                            <span className="ml-2 font-mono text-[11px] text-slate-500">
                              {k.keyPrefix}*** · {k.rateLimitRpm} rpm
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => void revokeExternalApiKey(user, k.id, k.label)}
                            className="text-xs font-semibold text-rose-600 hover:underline whitespace-nowrap shrink-0"
                          >
                            Revoke
                          </button>
                        </div>
                      ))}

                      {selectedEntry.schoolWebhooks.map((wh) => (
                        <div key={wh.id} className="flex items-center justify-between gap-2 py-2.5">
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-900 dark:text-white">{wh.label}</span>
                            <span className="ml-2 truncate font-mono text-[11px] text-slate-500">
                              {wh.url}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={busyAction === `wh_${wh.id}`}
                            onClick={() => void handleDispatchWebhook(wh)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
                          >
                            <Play className="h-3 w-3" />
                            Test Ping
                          </button>
                        </div>
                      ))}

                      {selectedEntry.schoolErps.map((erp) => (
                        <div key={erp.id} className="flex items-center justify-between gap-2 py-2.5">
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-900 dark:text-white">{erp.name}</span>
                            <span className="ml-2 font-mono text-[11px] text-slate-500">
                              {erp.provider} · {erp.status}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={busyAction === `erp_${erp.id}`}
                            onClick={() => void handleRunErpSync(erp)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
                          >
                            <RefreshCw className="h-3 w-3" />
                            Sync Roster
                          </button>
                        </div>
                      ))}

                      {selectedEntry.schoolKeys.length +
                        selectedEntry.schoolWebhooks.length +
                        selectedEntry.schoolErps.length ===
                        0 && (
                        <div className="py-4 text-slate-500 dark:text-slate-400">
                          No REST keys, webhooks, or ERP connectors registered for this school yet. Issue an API key above or open the live Sandbox in Business Hub.
                        </div>
                      )}
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => onNavigateTab('business_hub')}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        <Activity className="h-3.5 w-3.5" />
                        Open Full API / Webhook / ERP Sandbox
                      </button>
                    </div>
                  </div>
                )}

                {workbenchTab === 'access_qr' && (
                  <div className="space-y-4">
                    <BrandedQrOutreachCard
                      title={selectedEntry.school.name}
                      subtitle="Scannable Campus Join card styled with EduPulse deep-navy QR branding."
                      payload={
                        selectedEntry.secret?.joinCode
                          ? `edupulse://join?code=${encodeURIComponent(selectedEntry.secret.joinCode)}`
                          : typeof window !== 'undefined'
                          ? `${window.location.origin}/?school=${encodeURIComponent(selectedEntry.school.code)}`
                          : `https://edupulse.rw/?school=${encodeURIComponent(selectedEntry.school.code)}`
                      }
                      codeLabel={selectedEntry.secret?.joinCode || selectedEntry.school.code}
                      footerText={selectedEntry.school.customPortalDomain || selectedEntry.school.domain || 'edupulse.rw'}
                      badgeKind="CAMPUS_JOIN"
                      downloadFilename={`edupulse-${selectedEntry.school.code.toLowerCase()}-join-qr.png`}
                      compact
                    />

                    <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                        Open Support Desk Requests ({selectedEntry.openTickets.length})
                      </h4>
                      <div className="mt-2 divide-y divide-slate-200 text-xs dark:divide-slate-800">
                        {selectedEntry.openTickets.length === 0 ? (
                          <div className="py-3 text-slate-500 dark:text-slate-400">
                            Zero unresolved support tickets for {selectedEntry.school.name}.
                          </div>
                        ) : (
                          selectedEntry.openTickets.map((t) => (
                            <div key={t.id} className="flex items-start justify-between gap-3 py-2.5">
                              <div className="min-w-0">
                                <div className="font-semibold text-slate-900 dark:text-white">
                                  {t.topic} · {t.requesterEmail}
                                </div>
                                <div className="mt-0.5 text-slate-600 dark:text-slate-400">{t.summary}</div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  void updateCampusSupportTicketStatus(user, t.id, {
                                    status: 'RESOLVED',
                                    founderResponseNote: `Resolved from Integrated Schools Hub by ${user.email}`,
                                  }).then(() => notify('Support ticket resolved.', 'success'))
                                }
                                className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 whitespace-nowrap shrink-0"
                              >
                                Resolve
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
